import { useSyncExternalStore } from 'react';
import { ENGINE_CONSTANT_SPECS, STAT_CALIBRATIONS } from '@/engine';
import type {
  AgentInvestment,
  CalibrationOverrides,
  Character,
  EffectBlock,
  EngineConstantKey,
  EngineOverrides,
  StatEffectKey,
} from '@/types';
import {
  AB_DIFF_SCENARIO_IDS,
  sanitizeLabDraftTierListOverrides,
  updateDraftCharacterFieldInMap,
  type AbDiffScenarioId,
  type LabCharEditorTab,
  type LabDraftCharacterPatches,
  type LabDraftTierListOverrideKey,
  type LabDraftTierListOverrides,
  type LabSubMode,
} from './labHelpers';

export const LAB_SESSION_STORAGE_KEY = 'zzz_lab_session_draft_v1';

export interface FormulaSandboxSessionState {
  slotIds: [string, string, string] | null;
  effects: EffectBlock[];
  slotInvestments: Record<string, AgentInvestment>;
  preserveSlotOrder: boolean;
  varQuery: string;
  varScope: 'all' | 'team' | 'perChar';
}

export interface AbBalanceDiffSessionState {
  selectedCharId: string | null;
  activeEditorTab: LabCharEditorTab;
  draftPatches: LabDraftCharacterPatches;
  calibrationOverrides: CalibrationOverrides;
  engineOverrides: EngineOverrides;
  tierListOverrides: LabDraftTierListOverrides;
  scenarioId: AbDiffScenarioId;
  onlyIncludeBuilt: boolean | null;
  onlyIncludeReleased: boolean | null;
  selectedPresetId: string | null;
}

export interface LabSessionState {
  version: 1;
  mode: LabSubMode;
  sandbox: FormulaSandboxSessionState;
  abDiff: AbBalanceDiffSessionState;
}

const VALID_EDITOR_TABS: ReadonlySet<LabCharEditorTab> = new Set([
  'core',
  'damage-focus',
  'benefits',
  'synergy',
  'investments',
]);

export function createDefaultLabSessionState(): LabSessionState {
  return {
    version: 1,
    mode: 'sandbox',
    sandbox: {
      slotIds: null,
      effects: [],
      slotInvestments: {},
      preserveSlotOrder: false,
      varQuery: '',
      varScope: 'all',
    },
    abDiff: {
      selectedCharId: null,
      activeEditorTab: 'core',
      draftPatches: {},
      calibrationOverrides: {},
      engineOverrides: {},
      tierListOverrides: {},
      scenarioId: 'custom',
      onlyIncludeBuilt: null,
      onlyIncludeReleased: null,
      selectedPresetId: null,
    },
  };
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function sanitizeStoredState(raw: unknown): LabSessionState {
  const defaults = createDefaultLabSessionState();
  if (!isPlainRecord(raw) || raw.version !== 1) {
    return defaults;
  }

  const mode: LabSubMode =
    raw.mode === 'sandbox' || raw.mode === 'ab-diff' ? raw.mode : 'sandbox';

  const rawSandbox = isPlainRecord(raw.sandbox) ? raw.sandbox : {};
  const slotIds =
    Array.isArray(rawSandbox.slotIds) &&
    rawSandbox.slotIds.length === 3 &&
    rawSandbox.slotIds.every((id) => typeof id === 'string')
      ? ([
          rawSandbox.slotIds[0],
          rawSandbox.slotIds[1],
          rawSandbox.slotIds[2],
        ] as [string, string, string])
      : null;

  const effects = Array.isArray(rawSandbox.effects)
    ? (rawSandbox.effects.filter(isPlainRecord) as unknown as EffectBlock[])
    : [];

  const slotInvestments: Record<string, AgentInvestment> = {};
  if (isPlainRecord(rawSandbox.slotInvestments)) {
    for (const [charId, inv] of Object.entries(rawSandbox.slotInvestments)) {
      if (isPlainRecord(inv)) {
        slotInvestments[charId] = inv as AgentInvestment;
      }
    }
  }

  const varScope =
    rawSandbox.varScope === 'all' ||
    rawSandbox.varScope === 'team' ||
    rawSandbox.varScope === 'perChar'
      ? rawSandbox.varScope
      : 'all';

  const rawAb = isPlainRecord(raw.abDiff) ? raw.abDiff : {};
  const draftPatches: LabDraftCharacterPatches = {};
  if (isPlainRecord(rawAb.draftPatches)) {
    for (const [charId, charPatch] of Object.entries(rawAb.draftPatches)) {
      if (isPlainRecord(charPatch) && Object.keys(charPatch).length > 0) {
        draftPatches[charId] = { ...charPatch };
      }
    }
  }

  const calibrationOverrides: CalibrationOverrides = {};
  if (isPlainRecord(rawAb.calibrationOverrides)) {
    for (const [k, v] of Object.entries(rawAb.calibrationOverrides)) {
      if (
        Object.hasOwn(STAT_CALIBRATIONS, k) &&
        typeof v === 'number' &&
        Number.isFinite(v)
      ) {
        calibrationOverrides[k as StatEffectKey] = v;
      }
    }
  }

  const engineOverrides: EngineOverrides = {};
  if (isPlainRecord(rawAb.engineOverrides)) {
    for (const [k, v] of Object.entries(rawAb.engineOverrides)) {
      if (
        Object.hasOwn(ENGINE_CONSTANT_SPECS, k) &&
        typeof v === 'number' &&
        Number.isFinite(v)
      ) {
        engineOverrides[k as EngineConstantKey] = v;
      }
    }
  }

  const tierListOverrides = sanitizeLabDraftTierListOverrides(
    rawAb.tierListOverrides
  );

  const scenarioId: AbDiffScenarioId =
    typeof rawAb.scenarioId === 'string' &&
    AB_DIFF_SCENARIO_IDS.has(rawAb.scenarioId as AbDiffScenarioId)
      ? (rawAb.scenarioId as AbDiffScenarioId)
      : 'custom';

  const activeEditorTab: LabCharEditorTab =
    typeof rawAb.activeEditorTab === 'string' &&
    VALID_EDITOR_TABS.has(rawAb.activeEditorTab as LabCharEditorTab)
      ? (rawAb.activeEditorTab as LabCharEditorTab)
      : 'core';

  return {
    version: 1,
    mode,
    sandbox: {
      slotIds,
      effects,
      slotInvestments,
      preserveSlotOrder: Boolean(rawSandbox.preserveSlotOrder),
      varQuery: typeof rawSandbox.varQuery === 'string' ? rawSandbox.varQuery : '',
      varScope,
    },
    abDiff: {
      selectedCharId:
        typeof rawAb.selectedCharId === 'string' ? rawAb.selectedCharId : null,
      activeEditorTab,
      draftPatches,
      calibrationOverrides,
      engineOverrides,
      tierListOverrides,
      scenarioId,
      onlyIncludeBuilt:
        typeof rawAb.onlyIncludeBuilt === 'boolean' ? rawAb.onlyIncludeBuilt : null,
      onlyIncludeReleased:
        typeof rawAb.onlyIncludeReleased === 'boolean'
          ? rawAb.onlyIncludeReleased
          : null,
      selectedPresetId:
        typeof rawAb.selectedPresetId === 'string' ? rawAb.selectedPresetId : null,
    },
  };
}

function readFromSessionStorage(): LabSessionState {
  if (typeof window === 'undefined' || !window.sessionStorage) {
    return createDefaultLabSessionState();
  }
  try {
    const stored = window.sessionStorage.getItem(LAB_SESSION_STORAGE_KEY);
    if (!stored) return createDefaultLabSessionState();
    return sanitizeStoredState(JSON.parse(stored));
  } catch {
    return createDefaultLabSessionState();
  }
}

function writeToSessionStorage(state: LabSessionState): void {
  if (typeof window === 'undefined' || !window.sessionStorage) {
    return;
  }
  try {
    window.sessionStorage.setItem(LAB_SESSION_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota or privacy-mode storage errors gracefully
  }
}

let hydrated = false;
let currentState: LabSessionState = createDefaultLabSessionState();
const listeners = new Set<() => void>();

function ensureHydrated(): void {
  if (hydrated) return;
  hydrated = true;
  currentState = readFromSessionStorage();
}

function commitState(next: LabSessionState): void {
  hydrated = true;
  currentState = next;
  writeToSessionStorage(next);
  for (const listener of listeners) {
    listener();
  }
}

export function getLabSessionState(): LabSessionState {
  ensureHydrated();
  return currentState;
}

export function subscribeLabSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLabSessionState(): LabSessionState {
  return useSyncExternalStore(
    subscribeLabSession,
    getLabSessionState,
    createDefaultLabSessionState
  );
}

export function setLabMode(mode: LabSubMode): void {
  const prev = getLabSessionState();
  if (prev.mode === mode) return;
  commitState({ ...prev, mode });
}

export function updateSandboxSession(
  updater: (prev: FormulaSandboxSessionState) => FormulaSandboxSessionState
): void {
  const prev = getLabSessionState();
  const nextSandbox = updater(prev.sandbox);
  if (nextSandbox === prev.sandbox) return;
  commitState({ ...prev, sandbox: nextSandbox });
}

export function resetSandboxSession(
  defaultTrio: [string, string, string] | null = null
): void {
  const prev = getLabSessionState();
  commitState({
    ...prev,
    sandbox: {
      slotIds: defaultTrio,
      effects: [],
      slotInvestments: {},
      preserveSlotOrder: false,
      varQuery: '',
      varScope: 'all',
    },
  });
}

export function updateAbDiffSession(
  updater: (prev: AbBalanceDiffSessionState) => AbBalanceDiffSessionState
): void {
  const prev = getLabSessionState();
  const nextAb = updater(prev.abDiff);
  if (nextAb === prev.abDiff) return;
  commitState({ ...prev, abDiff: nextAb });
}

export function setLabDraftCharacterField(
  characterId: string,
  fieldPath: string,
  nextValue: unknown,
  baseCharacter: Character
): void {
  updateAbDiffSession((prev) => ({
    ...prev,
    draftPatches: updateDraftCharacterFieldInMap(
      prev.draftPatches,
      characterId,
      fieldPath,
      nextValue,
      baseCharacter
    ),
  }));
}

export function resetLabDraftCharacterField(
  characterId: string,
  fieldPath: string
): void {
  updateAbDiffSession((prev) => {
    const charPatch = prev.draftPatches[characterId];
    if (!charPatch || !Object.hasOwn(charPatch, fieldPath)) return prev;
    const nextCharPatch = { ...charPatch };
    delete nextCharPatch[fieldPath];
    const nextPatches = { ...prev.draftPatches };
    if (Object.keys(nextCharPatch).length === 0) {
      delete nextPatches[characterId];
    } else {
      nextPatches[characterId] = nextCharPatch;
    }
    return { ...prev, draftPatches: nextPatches };
  });
}

export function resetLabDraftCharacter(characterId: string): void {
  updateAbDiffSession((prev) => {
    if (!Object.hasOwn(prev.draftPatches, characterId)) return prev;
    const nextPatches = { ...prev.draftPatches };
    delete nextPatches[characterId];
    return { ...prev, draftPatches: nextPatches };
  });
}

export function setLabCalibrationOverride(
  stat: StatEffectKey,
  multiplier: number
): void {
  if (!Number.isFinite(multiplier)) return;
  const defaultMult = STAT_CALIBRATIONS[stat].multiplier;
  updateAbDiffSession((prev) => {
    if (Math.abs(multiplier - defaultMult) < 1e-9) {
      if (!Object.hasOwn(prev.calibrationOverrides, stat)) return prev;
      const next = { ...prev.calibrationOverrides };
      delete next[stat];
      return { ...prev, calibrationOverrides: next };
    }
    return {
      ...prev,
      calibrationOverrides: {
        ...prev.calibrationOverrides,
        [stat]: multiplier,
      },
    };
  });
}

export function resetLabCalibrationOverride(stat: StatEffectKey): void {
  updateAbDiffSession((prev) => {
    if (!Object.hasOwn(prev.calibrationOverrides, stat)) return prev;
    const next = { ...prev.calibrationOverrides };
    delete next[stat];
    return { ...prev, calibrationOverrides: next };
  });
}

export function resetAllLabCalibrationOverrides(): void {
  updateAbDiffSession((prev) => {
    if (Object.keys(prev.calibrationOverrides).length === 0) return prev;
    return { ...prev, calibrationOverrides: {} };
  });
}

export function setLabEngineOverride(
  key: EngineConstantKey,
  value: number
): void {
  if (!Number.isFinite(value)) return;
  const defaultVal = ENGINE_CONSTANT_SPECS[key].defaultValue;
  updateAbDiffSession((prev) => {
    if (Math.abs(value - defaultVal) < 1e-9) {
      if (!Object.hasOwn(prev.engineOverrides, key)) return prev;
      const next = { ...prev.engineOverrides };
      delete next[key];
      return { ...prev, engineOverrides: next };
    }
    return {
      ...prev,
      engineOverrides: {
        ...prev.engineOverrides,
        [key]: value,
      },
    };
  });
}

export function resetLabEngineOverride(key: EngineConstantKey): void {
  updateAbDiffSession((prev) => {
    if (!Object.hasOwn(prev.engineOverrides, key)) return prev;
    const next = { ...prev.engineOverrides };
    delete next[key];
    return { ...prev, engineOverrides: next };
  });
}

export function resetAllLabEngineOverrides(): void {
  updateAbDiffSession((prev) => {
    if (Object.keys(prev.engineOverrides).length === 0) return prev;
    return { ...prev, engineOverrides: {} };
  });
}

export function setLabTierListOverride<K extends LabDraftTierListOverrideKey>(
  key: K,
  value: LabDraftTierListOverrides[K],
  baselineValue?: LabDraftTierListOverrides[K]
): void {
  updateAbDiffSession((prev) => {
    const matchesBaseline =
      baselineValue !== undefined &&
      (typeof value === 'number' && typeof baselineValue === 'number'
        ? Math.abs(value - baselineValue) < 1e-9
        : JSON.stringify(value) === JSON.stringify(baselineValue));
    if (value === undefined || matchesBaseline) {
      if (!Object.hasOwn(prev.tierListOverrides, key)) return prev;
      const next = { ...prev.tierListOverrides };
      delete next[key];
      return { ...prev, tierListOverrides: next };
    }
    return {
      ...prev,
      tierListOverrides: {
        ...prev.tierListOverrides,
        [key]: value,
      },
    };
  });
}

export function resetLabTierListOverride(key: LabDraftTierListOverrideKey): void {
  updateAbDiffSession((prev) => {
    if (!Object.hasOwn(prev.tierListOverrides, key)) return prev;
    const next = { ...prev.tierListOverrides };
    delete next[key];
    return { ...prev, tierListOverrides: next };
  });
}

export function resetAllLabTierListOverrides(): void {
  updateAbDiffSession((prev) => {
    if (Object.keys(prev.tierListOverrides).length === 0) return prev;
    return { ...prev, tierListOverrides: {} };
  });
}

export function resetAllAbDiffDrafts(): void {
  updateAbDiffSession((prev) => ({
    ...prev,
    draftPatches: {},
    calibrationOverrides: {},
    engineOverrides: {},
    tierListOverrides: {},
    scenarioId: 'custom',
  }));
}

export function resetLabSession(): void {
  hydrated = true;
  currentState = createDefaultLabSessionState();
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      window.sessionStorage.removeItem(LAB_SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  for (const listener of listeners) {
    listener();
  }
}

export function rehydrateLabSessionFromStorage(): LabSessionState {
  hydrated = false;
  ensureHydrated();
  for (const listener of listeners) {
    listener();
  }
  return currentState;
}
