import { useSyncExternalStore } from 'react';
import { CANONICAL_ROTATIONS } from '@/data';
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

const CANONICAL_ENDGAME_MODES: readonly Exclude<EndgameMode, 'custom'>[] = [
  'shiyu-frontier-4',
  'shiyu-frontier-5',
  'deadly-assault',
];

export interface EndgameSessionState {
  version: 1;
  presetsByMode: Record<EndgameMode, EndgamePreset>;
  baseSignatures: Record<Exclude<EndgameMode, 'custom'>, string>;
}

export interface CanonicalRotationsDiff {
  modifiedModes: Exclude<EndgameMode, 'custom'>[];
  modifiedPresets: EndgamePreset[];
  hasChanges: boolean;
}

function computeBaseSignature(preset: EndgamePreset): string {
  return `${preset.id}:${preset.version ?? ''}:${preset.updatedAt ?? ''}`;
}

function getCanonicalMap(
  rotations: readonly EndgamePreset[] = CANONICAL_ROTATIONS.rotations
): Record<Exclude<EndgameMode, 'custom'>, EndgamePreset> {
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
  };
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isValidStoredPreset(val: unknown, mode: EndgameMode): val is EndgamePreset {
  if (!isPlainRecord(val)) return false;
  return (
    val.mode === mode &&
    typeof val.id === 'string' &&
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
    // Auto-invalidate stale overrides whenever canonical rotation id/version/updatedAt changes.
    if (storedSig !== expectedSig) {
      continue;
    }
    const storedPreset = rawPresets[mode];
    if (isValidStoredPreset(storedPreset, mode)) {
      defaults.presetsByMode[mode] = cloneEndgamePreset(storedPreset);
    }
  }

  const storedCustom = rawPresets.custom;
  if (isValidStoredPreset(storedCustom, 'custom')) {
    defaults.presetsByMode.custom = cloneEndgamePreset(storedCustom);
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
  mode: EndgameMode,
  preset: EndgamePreset
): void {
  ensureHydrated();
  currentState = {
    ...currentState,
    presetsByMode: {
      ...currentState.presetsByMode,
      [mode]: cloneEndgamePreset(preset),
    },
  };
  emitChange();
}

export function updateEndgameSessionPreset(
  mode: EndgameMode,
  updater: (prev: EndgamePreset) => EndgamePreset
): void {
  ensureHydrated();
  const next = updater(currentState.presetsByMode[mode]);
  setEndgameSessionPreset(mode, next);
}

export function resetEndgameSessionMode(mode: EndgameMode): void {
  ensureHydrated();
  const nextPreset =
    mode === 'custom'
      ? createDefaultCustomPreset(3)
      : getCanonicalPresetForMode(mode, CANONICAL_ROTATIONS.rotations);
  setEndgameSessionPreset(mode, nextPreset);
}

export function resetAllEndgameSessionModes(): void {
  hydrated = true;
  currentState = createDefaultEndgameSessionState();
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
  presetsByMode: Record<EndgameMode, EndgamePreset>
): CanonicalRotationsDiff {
  const modifiedModes: Exclude<EndgameMode, 'custom'>[] = [];
  const modifiedPresets: EndgamePreset[] = [];

  for (const mode of CANONICAL_ENDGAME_MODES) {
    const baseline = sanitizePresetForCanonicalExport(
      getCanonicalPresetForMode(mode, canonicalCatalog.rotations)
    );
    const candidate = sanitizePresetForCanonicalExport(presetsByMode[mode]);
    if (isPresetModified(candidate, baseline)) {
      modifiedModes.push(mode);
      modifiedPresets.push(candidate);
    }
  }

  return {
    modifiedModes,
    modifiedPresets,
    hasChanges: modifiedModes.length > 0,
  };
}

export function exportMergedRotationsJson(
  canonicalCatalog: RotationsCatalog,
  presetsByMode: Record<EndgameMode, EndgamePreset>,
  updatedAt?: string
): string {
  const diff = diffCanonicalRotations(canonicalCatalog, presetsByMode);
  const dateStamp = updatedAt ?? new Date().toISOString().slice(0, 10);
  const modifiedSet = new Set(diff.modifiedModes);

  const nextRotations = canonicalCatalog.rotations.map((entry) => {
    if (
      entry.active &&
      entry.mode !== 'custom' &&
      modifiedSet.has(entry.mode)
    ) {
      const sanitized = sanitizePresetForCanonicalExport(
        presetsByMode[entry.mode]
      );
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
