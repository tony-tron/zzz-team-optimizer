import { useSyncExternalStore } from 'react';
import { CANONICAL_EVENTS, CANONICAL_ROTATIONS } from '@/data';
import { validateEffectBlockArray } from '@/schema';
import type {
  EndgameMode,
  EndgamePreset,
  EndgameStageSlot,
  RotationsCatalog,
} from '@/types';
import {
  cloneEndgamePreset,
  createDefaultCustomPreset,
  getCanonicalPresetForMode,
  isPresetModified,
} from './endgameHelpers';

export const ENDGAME_SESSION_STORAGE_KEY = 'zzz_endgame_stage_overrides_v1';

export type CoreRotationMode =
  | 'shiyu-frontier-4'
  | 'shiyu-frontier-5'
  | 'deadly-assault';

const CANONICAL_ENDGAME_MODES: readonly CoreRotationMode[] = [
  'shiyu-frontier-4',
  'shiyu-frontier-5',
  'deadly-assault',
];

export interface EndgameSessionState {
  version: 1;
  presetsByMode: Record<CoreRotationMode | 'custom', EndgamePreset>;
  baseSignatures: Record<CoreRotationMode, string>;
  presetsById: Record<string, EndgamePreset>;
  baseSignaturesById: Record<string, string>;
  seenEventIds: string[];
}

export interface CanonicalRotationsDiff {
  modifiedModes: CoreRotationMode[];
  modifiedPresetIds: string[];
  modifiedPresets: EndgamePreset[];
  hasChanges: boolean;
}

function computeBaseSignature(preset: EndgamePreset): string {
  return `${preset.id}:${preset.version ?? ''}:${preset.updatedAt ?? ''}`;
}

function getAllCanonicalPresets(
  rotations: readonly EndgamePreset[] = CANONICAL_ROTATIONS.rotations
): EndgamePreset[] {
  const eventStages = CANONICAL_EVENTS.events.flatMap((e) => e.stages);
  return [...rotations, ...eventStages];
}

function getCanonicalMap(
  rotations: readonly EndgamePreset[] = CANONICAL_ROTATIONS.rotations
): Record<CoreRotationMode, EndgamePreset> {
  return {
    'shiyu-frontier-4': getCanonicalPresetForMode('shiyu-frontier-4', rotations),
    'shiyu-frontier-5': getCanonicalPresetForMode('shiyu-frontier-5', rotations),
    'deadly-assault': getCanonicalPresetForMode('deadly-assault', rotations),
  };
}

function createDefaultEndgameSessionState(
  rotations: readonly EndgamePreset[] = CANONICAL_ROTATIONS.rotations
): EndgameSessionState {
  const canonical = getCanonicalMap(rotations);
  const presetsById: Record<string, EndgamePreset> = {};
  const baseSignaturesById: Record<string, string> = {};

  for (const preset of getAllCanonicalPresets(rotations)) {
    presetsById[preset.id] = cloneEndgamePreset(preset);
    baseSignaturesById[preset.id] = computeBaseSignature(preset);
  }

  return {
    version: 1,
    presetsByMode: {
      'shiyu-frontier-4': cloneEndgamePreset(canonical['shiyu-frontier-4']),
      'shiyu-frontier-5': cloneEndgamePreset(canonical['shiyu-frontier-5']),
      'deadly-assault': cloneEndgamePreset(canonical['deadly-assault']),
      custom: createDefaultCustomPreset(3),
    },
    baseSignatures: {
      'shiyu-frontier-4': computeBaseSignature(canonical['shiyu-frontier-4']),
      'shiyu-frontier-5': computeBaseSignature(canonical['shiyu-frontier-5']),
      'deadly-assault': computeBaseSignature(canonical['deadly-assault']),
    },
    presetsById,
    baseSignaturesById,
    seenEventIds: [],
  };
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isValidStoredPreset(
  val: unknown,
  expectedMode?: EndgameMode
): val is EndgamePreset {
  if (!isPlainRecord(val)) return false;
  if (expectedMode !== undefined && val.mode !== expectedMode) return false;
  return (
    typeof val.id === 'string' &&
    typeof val.mode === 'string' &&
    typeof val.name === 'string' &&
    Array.isArray(val.slots) &&
    val.slots.length > 0 &&
    val.slots.every(
      (s) =>
        isPlainRecord(s) &&
        typeof s.id === 'string' &&
        typeof s.name === 'string' &&
        Array.isArray(s.weak) &&
        Array.isArray(s.resistant) &&
        Array.isArray(s.effects)
    )
  );
}

function sanitizeStoredState(
  raw: unknown,
  rotations: readonly EndgamePreset[] = CANONICAL_ROTATIONS.rotations
): EndgameSessionState {
  const defaults = createDefaultEndgameSessionState(rotations);
  if (!isPlainRecord(raw) || raw.version !== 1) {
    return defaults;
  }

  const rawPresets = isPlainRecord(raw.presetsByMode) ? raw.presetsByMode : {};
  const rawSigs = isPlainRecord(raw.baseSignatures) ? raw.baseSignatures : {};

  for (const mode of CANONICAL_ENDGAME_MODES) {
    const expectedSig = defaults.baseSignatures[mode];
    const storedSig = typeof rawSigs[mode] === 'string' ? rawSigs[mode] : null;
    if (storedSig !== expectedSig) {
      continue;
    }
    const storedPreset = rawPresets[mode];
    if (isValidStoredPreset(storedPreset, mode)) {
      const cloned = cloneEndgamePreset(storedPreset);
      defaults.presetsByMode[mode] = cloned;
      defaults.presetsById[cloned.id] = cloneEndgamePreset(cloned);
    }
  }

  const storedCustom = rawPresets.custom;
  if (isValidStoredPreset(storedCustom, 'custom')) {
    defaults.presetsByMode.custom = cloneEndgamePreset(storedCustom);
  }

  const rawById = isPlainRecord(raw.presetsById) ? raw.presetsById : {};
  const rawSigsById = isPlainRecord(raw.baseSignaturesById)
    ? raw.baseSignaturesById
    : {};
  for (const [id, expectedSig] of Object.entries(defaults.baseSignaturesById)) {
    const storedSig =
      typeof rawSigsById[id] === 'string' ? rawSigsById[id] : null;
    if (storedSig !== expectedSig) continue;
    const storedPreset = rawById[id];
    if (isValidStoredPreset(storedPreset) && storedPreset.id === id) {
      const cloned = cloneEndgamePreset(storedPreset);
      defaults.presetsById[id] = cloned;
      if (
        cloned.mode === 'shiyu-frontier-4' ||
        cloned.mode === 'shiyu-frontier-5' ||
        cloned.mode === 'deadly-assault'
      ) {
        if (defaults.presetsByMode[cloned.mode].id === id) {
          defaults.presetsByMode[cloned.mode] = cloneEndgamePreset(cloned);
        }
      }
    }
  }

  if (Array.isArray(raw.seenEventIds)) {
    const seen = new Set<string>();
    for (const id of raw.seenEventIds) {
      if (typeof id === 'string') {
        const trimmed = id.trim();
        if (trimmed.length > 0) seen.add(trimmed);
      }
    }
    defaults.seenEventIds = Array.from(seen);
  }

  return defaults;
}

function readFromLocalStorage(): EndgameSessionState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultEndgameSessionState();
  }
  try {
    const stored = window.localStorage.getItem(ENDGAME_SESSION_STORAGE_KEY);
    if (!stored) return createDefaultEndgameSessionState();
    return sanitizeStoredState(JSON.parse(stored));
  } catch {
    return createDefaultEndgameSessionState();
  }
}

function writeToLocalStorage(state: EndgameSessionState): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(ENDGAME_SESSION_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota or privacy-mode storage errors gracefully
  }
}

let hydrated = false;
let currentState: EndgameSessionState = createDefaultEndgameSessionState();
const listeners = new Set<() => void>();

function ensureHydrated(): void {
  if (hydrated) return;
  hydrated = true;
  currentState = readFromLocalStorage();
}

function emitChange(): void {
  writeToLocalStorage(currentState);
  for (const listener of listeners) {
    listener();
  }
}

export function getEndgameSessionState(): EndgameSessionState {
  ensureHydrated();
  return currentState;
}

export function rehydrateEndgameSessionFromStorage(): EndgameSessionState {
  hydrated = true;
  currentState = readFromLocalStorage();
  for (const listener of listeners) {
    listener();
  }
  return currentState;
}

export function subscribeEndgameSession(listener: () => void): () => void {
  ensureHydrated();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useEndgameSessionState(): EndgameSessionState {
  return useSyncExternalStore(
    subscribeEndgameSession,
    getEndgameSessionState,
    createDefaultEndgameSessionState
  );
}

export function setEndgameSessionPreset(
  mode: CoreRotationMode | 'custom',
  preset: EndgamePreset
): void {
  ensureHydrated();
  const cloned = cloneEndgamePreset(preset);
  const nextById =
    mode === 'custom'
      ? currentState.presetsById
      : { ...currentState.presetsById, [cloned.id]: cloneEndgamePreset(cloned) };
  currentState = {
    ...currentState,
    presetsByMode: {
      ...currentState.presetsByMode,
      [mode]: cloned,
    },
    presetsById: nextById,
  };
  emitChange();
}

export function updateEndgameSessionPreset(
  mode: CoreRotationMode | 'custom',
  updater: (prev: EndgamePreset) => EndgamePreset
): void {
  ensureHydrated();
  const next = updater(currentState.presetsByMode[mode]);
  setEndgameSessionPreset(mode, next);
}

export function resetEndgameSessionMode(mode: CoreRotationMode | 'custom'): void {
  ensureHydrated();
  const nextPreset =
    mode === 'custom'
      ? createDefaultCustomPreset(3)
      : getCanonicalPresetForMode(mode, CANONICAL_ROTATIONS.rotations);
  setEndgameSessionPreset(mode, nextPreset);
}

export function getEndgameSessionPresetById(
  presetId: string,
  fallback: EndgamePreset
): EndgamePreset {
  ensureHydrated();
  return currentState.presetsById[presetId] ?? fallback;
}

export function setEndgameSessionPresetById(
  presetId: string,
  preset: EndgamePreset
): void {
  ensureHydrated();
  const cloned = cloneEndgamePreset(preset);
  const nextByMode = { ...currentState.presetsByMode };
  if (
    cloned.mode === 'shiyu-frontier-4' ||
    cloned.mode === 'shiyu-frontier-5' ||
    cloned.mode === 'deadly-assault'
  ) {
    if (currentState.presetsByMode[cloned.mode].id === presetId) {
      nextByMode[cloned.mode] = cloneEndgamePreset(cloned);
    }
  }
  currentState = {
    ...currentState,
    presetsByMode: nextByMode,
    presetsById: {
      ...currentState.presetsById,
      [presetId]: cloned,
    },
    baseSignaturesById: {
      ...currentState.baseSignaturesById,
      [presetId]:
        currentState.baseSignaturesById[presetId] ?? computeBaseSignature(cloned),
    },
  };
  emitChange();
}

export function updateEndgameSessionPresetById(
  presetId: string,
  fallback: EndgamePreset,
  updater: (prev: EndgamePreset) => EndgamePreset
): void {
  ensureHydrated();
  const prev = currentState.presetsById[presetId] ?? fallback;
  setEndgameSessionPresetById(presetId, updater(prev));
}

export function resetEndgameSessionPresetById(
  presetId: string,
  canonicalBaseline: EndgamePreset
): void {
  setEndgameSessionPresetById(presetId, cloneEndgamePreset(canonicalBaseline));
}

export function markEventSeen(eventId: string): void {
  const trimmed = eventId.trim();
  if (!trimmed) return;
  ensureHydrated();
  if (currentState.seenEventIds.includes(trimmed)) return;
  currentState = {
    ...currentState,
    seenEventIds: [...currentState.seenEventIds, trimmed],
  };
  emitChange();
}

export function hasUnseenActiveEvent(
  activeEvents: readonly { id: string }[],
  seenEventIds: readonly string[]
): boolean {
  if (activeEvents.length === 0) return false;
  const seenSet = new Set(seenEventIds);
  return activeEvents.some((ev) => !seenSet.has(ev.id));
}

export function resetAllEndgameSessionModes(): void {
  hydrated = true;
  const prevSeen = currentState.seenEventIds;
  currentState = {
    ...createDefaultEndgameSessionState(),
    seenEventIds: prevSeen,
  };
  emitChange();
}

function sanitizeSlotForCanonicalExport(slot: EndgameStageSlot): EndgameStageSlot {
  const cloned = cloneEndgamePreset({
    id: 'tmp',
    mode: 'custom',
    name: 'tmp',
    active: false,
    teamCount: 1,
    slots: [slot],
  }).slots[0]!;
  delete cloned.pinnedCharacterIds;
  delete cloned.bannedCharacterIds;
  if (cloned.dazeBarPct === 100) {
    delete cloned.dazeBarPct;
  }
  if (cloned.resistant.length === 0) {
    delete cloned.resistantDmgPct;
  }
  return cloned;
}

/**
 * Strips ephemeral per-user pin/ban state and normalizes default Boss Daze %
 * so exported JSON can be pasted cleanly into `data/rotations.json`.
 */
export function sanitizePresetForCanonicalExport(
  preset: EndgamePreset
): EndgamePreset {
  const cloned = cloneEndgamePreset(preset);
  return {
    ...cloned,
    slots: cloned.slots.map(sanitizeSlotForCanonicalExport),
  };
}

export function validateEndgamePresetForExport(preset: EndgamePreset): string[] {
  const errors: string[] = [];
  for (const slot of preset.slots) {
    if (
      slot.dazeBarPct !== undefined &&
      (!Number.isFinite(slot.dazeBarPct) ||
        slot.dazeBarPct < 25 ||
        slot.dazeBarPct > 300)
    ) {
      errors.push(`${slot.name || slot.id}: dazeBarPct must be between 25 and 300.`);
    }
    errors.push(
      ...validateEffectBlockArray(
        slot.effects,
        `${preset.id}.slots[${slot.id}].effects`
      )
    );
  }
  for (const opt of preset.buffOptions ?? []) {
    errors.push(
      ...validateEffectBlockArray(
        opt.effects,
        `${preset.id}.buffOptions[${opt.id}].effects`
      )
    );
  }
  return errors;
}

export function diffCanonicalRotations(
  canonicalCatalog: RotationsCatalog,
  presetsByMode: Record<CoreRotationMode | 'custom', EndgamePreset>,
  presetsById?: Readonly<Record<string, EndgamePreset>>
): CanonicalRotationsDiff {
  const modifiedModes: CoreRotationMode[] = [];
  const modifiedPresetIds: string[] = [];
  const modifiedPresets: EndgamePreset[] = [];
  const seenIds = new Set<string>();

  for (const mode of CANONICAL_ENDGAME_MODES) {
    const baseline = sanitizePresetForCanonicalExport(
      getCanonicalPresetForMode(mode, canonicalCatalog.rotations)
    );
    const candidateRaw = presetsByMode[mode];
    const candidate = sanitizePresetForCanonicalExport(candidateRaw);
    if (isPresetModified(candidate, baseline)) {
      modifiedModes.push(mode);
      modifiedPresetIds.push(baseline.id);
      modifiedPresets.push(candidate);
      seenIds.add(baseline.id);
    }
  }

  if (presetsById) {
    for (const entry of canonicalCatalog.rotations) {
      if (seenIds.has(entry.id) || entry.mode === 'custom') continue;
      const rawCand = presetsById[entry.id];
      if (!rawCand) continue;
      const baseline = sanitizePresetForCanonicalExport(entry);
      const candidate = sanitizePresetForCanonicalExport(rawCand);
      if (isPresetModified(candidate, baseline)) {
        modifiedPresetIds.push(entry.id);
        modifiedPresets.push(candidate);
        seenIds.add(entry.id);
      }
    }
  }

  return {
    modifiedModes,
    modifiedPresetIds,
    modifiedPresets,
    hasChanges: modifiedPresets.length > 0,
  };
}

export function exportMergedRotationsJson(
  canonicalCatalog: RotationsCatalog,
  presetsByMode: Record<CoreRotationMode | 'custom', EndgamePreset>,
  updatedAt?: string,
  presetsById?: Readonly<Record<string, EndgamePreset>>
): string {
  const diff = diffCanonicalRotations(canonicalCatalog, presetsByMode, presetsById);
  const dateStamp = updatedAt ?? new Date().toISOString().slice(0, 10);
  const modifiedModeSet = new Set(diff.modifiedModes);
  const modifiedIdSet = new Set(diff.modifiedPresetIds);

  const nextRotations = canonicalCatalog.rotations.map((entry) => {
    if (
      entry.active &&
      (entry.mode === 'shiyu-frontier-4' ||
        entry.mode === 'shiyu-frontier-5' ||
        entry.mode === 'deadly-assault') &&
      presetsByMode[entry.mode].id === entry.id &&
      modifiedModeSet.has(entry.mode)
    ) {
      const sanitized = sanitizePresetForCanonicalExport(
        presetsByMode[entry.mode]
      );
      return {
        ...sanitized,
        updatedAt: dateStamp,
      };
    }
    if (modifiedIdSet.has(entry.id) && presetsById?.[entry.id]) {
      const sanitized = sanitizePresetForCanonicalExport(presetsById[entry.id]!);
      return {
        ...sanitized,
        updatedAt: dateStamp,
      };
    }
    return entry;
  });

  const payload: RotationsCatalog = {
    schemaVersion: 1,
    updatedAt: diff.hasChanges ? dateStamp : canonicalCatalog.updatedAt,
    rotations: nextRotations,
  };

  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function exportSingleEndgamePresetJson(preset: EndgamePreset): string {
  return `${JSON.stringify(sanitizePresetForCanonicalExport(preset), null, 2)}\n`;
}
