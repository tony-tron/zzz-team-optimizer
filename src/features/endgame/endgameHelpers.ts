import { cloneEffectBlocksWithIds, sanitizeElementModifiers, type SampleBuffApplyMeta } from '@/components/effects';
import { CANONICAL_ROTATIONS } from '@/data';
import type {
  Attribute,
  Character,
  EffectBlock,
  ElementModEffectBlock,
  EndgameMode,
  EndgamePreset,
  EndgameStageSlot,
  LimitedEventDefinition,
  LimitedEventStagePreset,
  ResistantDmgPct,
  SampleBuffPreset,
  SelectableBuffOption,
} from '@/types';

export type EndgameTopTabId =
  | 'shiyu-defense'
  | 'deadly-assault'
  | 'threshold-simulation'
  | 'annihilation-simulacrum'
  | 'event'
  | 'custom';

export interface EndgameModeMeta {
  id: EndgameMode;
  label: string;
  shortLabel: string;
  description: string;
  defaultTeamCount: 1 | 2 | 3 | 4 | 5;
  supportsBuffOptions: boolean;
}

export const ENDGAME_MODE_METAS: readonly EndgameModeMeta[] = [
  {
    id: 'shiyu-frontier-4',
    label: 'Shiyu Frontier 4',
    shortLabel: 'Shiyu F4',
    description: '2-Team Non-Overlapping Clear',
    defaultTeamCount: 2,
    supportsBuffOptions: false,
  },
  {
    id: 'shiyu-frontier-5',
    label: 'Shiyu Frontier 5',
    shortLabel: 'Shiyu F5',
    description: '3-Team Non-Overlapping Clear',
    defaultTeamCount: 3,
    supportsBuffOptions: false,
  },
  {
    id: 'deadly-assault',
    label: 'Deadly Assault',
    shortLabel: 'Deadly',
    description: '3 Bosses + Selectable Stage Buffs',
    defaultTeamCount: 3,
    supportsBuffOptions: true,
  },
  {
    id: 'custom',
    label: 'Custom (1–5 Teams)',
    shortLabel: 'Custom',
    description: '1–5 Teams · Sandbox & Saved Presets',
    defaultTeamCount: 3,
    supportsBuffOptions: true,
  },
] as const;

export const CUSTOM_TEAM_COUNTS: readonly (1 | 2 | 3 | 4 | 5)[] = [1, 2, 3, 4, 5];
export const MAX_COMBINATIONS_OPTIONS: readonly (10 | 25 | 50)[] = [10, 25, 50];
export const MAX_PINS_PER_STAGE = 3;

export type DeadlyAssaultSubMode = 'trial' | 'adversity';

export function getShiyuPreset(
  subMode: 'frontier-5' | 'frontier-4' = 'frontier-5',
  rotations: readonly EndgamePreset[] = CANONICAL_ROTATIONS.rotations
): EndgamePreset {
  return getCanonicalPresetForMode(
    subMode === 'frontier-4' ? 'shiyu-frontier-4' : 'shiyu-frontier-5',
    rotations
  );
}

export function getDeadlyAssaultPreset(
  subMode: DeadlyAssaultSubMode = 'trial',
  rotations: readonly EndgamePreset[] = CANONICAL_ROTATIONS.rotations
): EndgamePreset | null {
  if (subMode === 'adversity') {
    const match =
      rotations.find(
        (r) =>
          r.mode === 'deadly-assault' &&
          r.subMode === 'adversity' &&
          r.active
      ) ??
      rotations.find(
        (r) => r.mode === 'deadly-assault' && r.subMode === 'adversity'
      );
    return match ? cloneEndgamePreset(match) : null;
  }
  const trialMatch =
    rotations.find(
      (r) =>
        r.mode === 'deadly-assault' &&
        r.subMode !== 'adversity' &&
        r.active
    ) ??
    rotations.find(
      (r) => r.mode === 'deadly-assault' && r.subMode !== 'adversity'
    );
  return trialMatch
    ? cloneEndgamePreset(trialMatch)
    : getCanonicalPresetForMode('deadly-assault', rotations);
}

export function getThresholdSimulationNodes(
  difficulty: 'easy' | 'hard' = 'easy',
  rotations: readonly EndgamePreset[] = CANONICAL_ROTATIONS.rotations
): EndgamePreset[] {
  return rotations
    .filter((r) => r.mode === 'threshold-simulation' && r.subMode === difficulty)
    .sort((a, b) => (a.nodeIndex ?? 0) - (b.nodeIndex ?? 0))
    .map(cloneEndgamePreset);
}

export function getAnnihilationSimulacrumPreset(
  difficulty: 'standard' | 'extreme' = 'standard',
  rotations: readonly EndgamePreset[] = CANONICAL_ROTATIONS.rotations
): EndgamePreset | null {
  const match = rotations.find(
    (r) => r.mode === 'annihilation-simulacrum' && r.subMode === difficulty
  );
  return match ? cloneEndgamePreset(match) : null;
}

export interface EventActGroup {
  actIndex: number;
  actName: string;
  stages: LimitedEventStagePreset[];
}

export function getEventActs(event: LimitedEventDefinition): EventActGroup[] {
  const byAct = new Map<number, EventActGroup>();
  for (const stage of event.stages) {
    const existing = byAct.get(stage.actIndex);
    if (existing) {
      existing.stages.push(stage);
    } else {
      byAct.set(stage.actIndex, {
        actIndex: stage.actIndex,
        actName: stage.actName,
        stages: [stage],
      });
    }
  }
  return Array.from(byAct.values()).sort((a, b) => a.actIndex - b.actIndex);
}

export function cloneEffectBlock(block: EffectBlock): EffectBlock {
  if (block.type === 'elementMod') {
    const sanitized = sanitizeElementModifiers(block.weak, block.resistant);
    const cloned: ElementModEffectBlock = {
      type: 'elementMod',
      ...(block.id !== undefined ? { id: block.id } : {}),
      ...(block.label !== undefined ? { label: block.label } : {}),
      ...(block.enabled !== undefined ? { enabled: block.enabled } : {}),
      weak: [...sanitized.weak],
      resistant: [...sanitized.resistant],
      ...(sanitized.resistant.length > 0 &&
      (block.resistantDmgPct === 20 || block.resistantDmgPct === 40)
        ? { resistantDmgPct: block.resistantDmgPct }
        : {}),
    };
    return cloned;
  }
  if (block.type === 'statEffect') {
    return {
      ...block,
      filter: block.filter
        ? {
            ...(block.filter.specialties
              ? { specialties: [...block.filter.specialties] }
              : {}),
            ...(block.filter.attributes
              ? { attributes: [...block.filter.attributes] }
              : {}),
            ...(block.filter.actions
              ? { actions: [...block.filter.actions] }
              : {}),
            ...(block.filter.tags ? { tags: [...block.filter.tags] } : {}),
            ...(block.filter.assistTypes
              ? { assistTypes: [...block.filter.assistTypes] }
              : {}),
            ...(block.filter.characterNames
              ? { characterNames: [...block.filter.characterNames] }
              : {}),
          }
        : undefined,
      trigger: block.trigger
        ? block.trigger.kind === 'squadCountTable'
          ? {
              ...block.trigger,
              values: [...block.trigger.values] as [number, number, number, number],
            }
          : block.trigger.kind === 'uptime' && block.trigger.additionalSources
            ? {
                ...block.trigger,
                additionalSources: block.trigger.additionalSources.map((s) => ({
                  ...s,
                })),
              }
            : { ...block.trigger }
        : undefined,
      ...(block.additionalBonuses && block.additionalBonuses.length > 0
        ? {
            additionalBonuses: block.additionalBonuses.map((b) => ({
              ...b,
              ...(b.filter !== undefined
                ? {
                    filter: {
                      ...(b.filter.specialties
                        ? { specialties: [...b.filter.specialties] }
                        : {}),
                      ...(b.filter.attributes
                        ? { attributes: [...b.filter.attributes] }
                        : {}),
                      ...(b.filter.actions
                        ? { actions: [...b.filter.actions] }
                        : {}),
                      ...(b.filter.tags ? { tags: [...b.filter.tags] } : {}),
                      ...(b.filter.assistTypes
                        ? { assistTypes: [...b.filter.assistTypes] }
                        : {}),
                      ...(b.filter.characterNames
                        ? { characterNames: [...b.filter.characterNames] }
                        : {}),
                    },
                  }
                : {}),
            })),
          }
        : {}),
    };
  }
  return { ...block };
}

export function cloneStageSlot(slot: EndgameStageSlot): EndgameStageSlot {
  const sanitized = sanitizeElementModifiers(slot.weak, slot.resistant);
  return {
    id: slot.id,
    name: slot.name,
    ...(slot.bossName !== undefined ? { bossName: slot.bossName } : {}),
    weak: [...sanitized.weak],
    resistant: [...sanitized.resistant],
    ...(sanitized.resistant.length > 0 &&
    (slot.resistantDmgPct === 20 || slot.resistantDmgPct === 40)
      ? { resistantDmgPct: slot.resistantDmgPct }
      : {}),
    ...(typeof slot.stunDurationSec === 'number' &&
    Number.isFinite(slot.stunDurationSec)
      ? { stunDurationSec: slot.stunDurationSec }
      : {}),
    ...(typeof slot.stunDmgMultPct === 'number' &&
    Number.isFinite(slot.stunDmgMultPct)
      ? { stunDmgMultPct: slot.stunDmgMultPct }
      : {}),
    ...(typeof slot.dazeBarPct === 'number' && Number.isFinite(slot.dazeBarPct)
      ? { dazeBarPct: slot.dazeBarPct }
      : {}),
    effects: slot.effects.map(cloneEffectBlock),
    ...(slot.pinnedCharacterIds && slot.pinnedCharacterIds.length > 0
      ? { pinnedCharacterIds: [...slot.pinnedCharacterIds] }
      : {}),
    ...(slot.bannedCharacterIds && slot.bannedCharacterIds.length > 0
      ? { bannedCharacterIds: [...slot.bannedCharacterIds] }
      : {}),
  };
}

export function cloneBuffOption(opt: SelectableBuffOption): SelectableBuffOption {
  return {
    id: opt.id,
    name: opt.name,
    ...(opt.description !== undefined ? { description: opt.description } : {}),
    effects: opt.effects.map(cloneEffectBlock),
  };
}

export function cloneEndgamePreset(preset: EndgamePreset): EndgamePreset {
  return {
    id: preset.id,
    mode: preset.mode,
    name: preset.name,
    ...(preset.version !== undefined ? { version: preset.version } : {}),
    ...(preset.updatedAt !== undefined ? { updatedAt: preset.updatedAt } : {}),
    active: preset.active,
    teamCount: preset.teamCount,
    slots: preset.slots.map(cloneStageSlot),
    ...(preset.buffOptions
      ? { buffOptions: preset.buffOptions.map(cloneBuffOption) }
      : {}),
    ...(preset.allowDuplicateBuffOptions !== undefined
      ? { allowDuplicateBuffOptions: preset.allowDuplicateBuffOptions }
      : {}),
    ...(preset.subMode !== undefined ? { subMode: preset.subMode } : {}),
    ...(preset.nodeIndex !== undefined ? { nodeIndex: preset.nodeIndex } : {}),
    ...(preset.nodeLabel !== undefined ? { nodeLabel: preset.nodeLabel } : {}),
    ...(preset.subtitle !== undefined ? { subtitle: preset.subtitle } : {}),
    ...(preset.startDate !== undefined ? { startDate: preset.startDate } : {}),
    ...(preset.endDate !== undefined ? { endDate: preset.endDate } : {}),
    ...(preset.allowedCharacterIds
      ? { allowedCharacterIds: [...preset.allowedCharacterIds] }
      : {}),
    ...(preset.allowAgentReuseAcrossSlots !== undefined
      ? { allowAgentReuseAcrossSlots: preset.allowAgentReuseAcrossSlots }
      : {}),
    ...(preset.trialInvestmentMode !== undefined
      ? { trialInvestmentMode: preset.trialInvestmentMode }
      : {}),
    ...(preset.trialAgentBuffs
      ? {
          trialAgentBuffs: preset.trialAgentBuffs.map((tb) => ({
            ...tb,
            effects: tb.effects.map(cloneEffectBlock),
          })),
        }
      : {}),
  };
}

export function createEmptyStageSlot(
  index: number,
  existingIds?: ReadonlySet<string>
): EndgameStageSlot {
  let candidateNum = index + 1;
  let id = `slot-${candidateNum}`;
  if (existingIds) {
    while (existingIds.has(id)) {
      candidateNum += 1;
      id = `slot-${candidateNum}`;
    }
  }
  return {
    id,
    name: `Stage ${index + 1}`,
    weak: [],
    resistant: [],
    effects: [],
  };
}

export function getCanonicalPresetForMode(
  mode: Exclude<EndgameMode, 'custom'>,
  rotations: readonly EndgamePreset[] = CANONICAL_ROTATIONS.rotations
): EndgamePreset {
  const activeMatch =
    mode === 'deadly-assault'
      ? (rotations.find(
          (r) =>
            r.mode === mode && r.subMode !== 'adversity' && r.active
        ) ?? rotations.find((r) => r.mode === mode && r.active))
      : rotations.find((r) => r.mode === mode && r.active);
  const fallbackMatch =
    activeMatch ??
    (mode === 'deadly-assault'
      ? (rotations.find(
          (r) => r.mode === mode && r.subMode !== 'adversity'
        ) ?? rotations.find((r) => r.mode === mode))
      : rotations.find((r) => r.mode === mode));
  if (fallbackMatch) {
    return cloneEndgamePreset(fallbackMatch);
  }
  const meta = ENDGAME_MODE_METAS.find((m) => m.id === mode);
  const defaultTeamCount = meta?.defaultTeamCount ?? 3;
  return {
    id: `${mode}-default`,
    mode,
    name: meta?.label ?? mode,
    active: true,
    teamCount: defaultTeamCount,
    slots: Array.from({ length: defaultTeamCount }, (_, i) =>
      createEmptyStageSlot(i)
    ),
    ...(meta?.supportsBuffOptions
      ? { buffOptions: [], allowDuplicateBuffOptions: true }
      : {}),
  };
}

export function getLatestEndgameMode(
  rotations: readonly EndgamePreset[] = CANONICAL_ROTATIONS.rotations
): 'shiyu-frontier-5' | 'deadly-assault' {
  const shiyuF5 =
    rotations.find((r) => r.mode === 'shiyu-frontier-5' && r.active) ??
    rotations.find((r) => r.mode === 'shiyu-frontier-5');
  const deadly =
    rotations.find(
      (r) =>
        r.mode === 'deadly-assault' && r.subMode !== 'adversity' && r.active
    ) ??
    rotations.find(
      (r) => r.mode === 'deadly-assault' && r.subMode !== 'adversity'
    ) ??
    rotations.find((r) => r.mode === 'deadly-assault' && r.active) ??
    rotations.find((r) => r.mode === 'deadly-assault');

  const shiyuDate = shiyuF5?.updatedAt ?? '';
  const deadlyDate = deadly?.updatedAt ?? '';

  if (shiyuDate && (!deadlyDate || shiyuDate > deadlyDate)) {
    return 'shiyu-frontier-5';
  }
  return 'deadly-assault';
}

export function getThresholdSimulationPreset(
  rotations: readonly EndgamePreset[] = CANONICAL_ROTATIONS.rotations
): EndgamePreset {
  const match =
    rotations.find((r) => r.id === 'threshold-sim-5-teams') ??
    rotations.find((r) => r.mode === 'custom' && r.teamCount === 5);
  if (match) {
    const cloned = cloneEndgamePreset(match);
    return {
      ...cloned,
      allowDuplicateBuffOptions: cloned.allowDuplicateBuffOptions ?? true,
    };
  }
  return createDefaultCustomPreset(5);
}

export function createDefaultCustomPreset(
  teamCount: 1 | 2 | 3 | 4 | 5 = 3
): EndgamePreset {
  return {
    id: 'custom-working',
    mode: 'custom',
    name: `Custom ${teamCount}-Team Setup`,
    active: false,
    teamCount,
    slots: Array.from({ length: teamCount }, (_, i) => createEmptyStageSlot(i)),
    buffOptions: [],
    allowDuplicateBuffOptions: true,
  };
}

export function clampTeamCount(count: number): 1 | 2 | 3 | 4 | 5 {
  const rounded = Math.round(Number.isFinite(count) ? count : 3);
  if (rounded <= 1) return 1;
  if (rounded === 2) return 2;
  if (rounded === 3) return 3;
  if (rounded === 4) return 4;
  return 5;
}

export function resizePresetSlots(
  preset: EndgamePreset,
  nextCountRaw: number
): EndgamePreset {
  const nextCount = clampTeamCount(nextCountRaw);
  const currentSlots = preset.slots.map(cloneStageSlot);

  if (nextCount <= currentSlots.length) {
    return {
      ...cloneEndgamePreset(preset),
      teamCount: nextCount,
      slots: currentSlots.slice(0, nextCount),
    };
  }

  const usedIds = new Set(currentSlots.map((s) => s.id));
  const nextSlots = [...currentSlots];
  while (nextSlots.length < nextCount) {
    const newSlot = createEmptyStageSlot(nextSlots.length, usedIds);
    usedIds.add(newSlot.id);
    nextSlots.push(newSlot);
  }

  return {
    ...cloneEndgamePreset(preset),
    teamCount: nextCount,
    slots: nextSlots,
  };
}

function normalizeEffectBlockForCompare(block: EffectBlock): Record<string, unknown> {
  if (block.type === 'flat') {
    return {
      type: 'flat',
      label: block.label ?? '',
      enabled: block.enabled !== false,
      value: block.value,
    };
  }
  if (block.type === 'elementMod') {
    const clean = sanitizeElementModifiers(block.weak, block.resistant);
    return {
      type: 'elementMod',
      label: block.label ?? '',
      enabled: block.enabled !== false,
      weak: clean.weak,
      resistant: clean.resistant,
      resistantDmgPct: clean.resistant.length > 0 ? (block.resistantDmgPct ?? 20) : 20,
    };
  }
  if (block.type === 'formula') {
    return {
      type: 'formula',
      label: block.label ?? '',
      enabled: block.enabled !== false,
      expression: block.expression,
    };
  }
  return {
    type: 'statEffect',
    label: block.label ?? '',
    enabled: block.enabled !== false,
    scope: block.scope,
    filter: block.filter ?? null,
    trigger:
      block.trigger?.kind === 'stunWindow'
        ? {
            kind: 'stunWindow',
            outsideWindow: Boolean(block.trigger.outsideWindow),
            includeRecoveryReductionBonus: Boolean(
              block.trigger.includeRecoveryReductionBonus
            ),
            windowDurationSec: block.trigger.outsideWindow
              ? 12
              : (block.trigger.windowDurationSec ?? 12),
          }
        : (block.trigger ?? { kind: 'always' }),
    stat: block.stat,
    amount: block.amount,
    additionalBonuses: (block.additionalBonuses ?? []).map((b) => ({
      stat: b.stat,
      amount: b.amount,
      scope: b.scope ?? block.scope,
      filter: b.filter !== undefined ? b.filter : (block.filter ?? null),
    })),
  };
}

function normalizeSlotForCompare(slot: EndgameStageSlot): Record<string, unknown> {
  const clean = sanitizeElementModifiers(slot.weak, slot.resistant);
  return {
    id: slot.id,
    name: slot.name,
    bossName: slot.bossName ?? '',
    weak: clean.weak,
    resistant: clean.resistant,
    resistantDmgPct: clean.resistant.length > 0 ? (slot.resistantDmgPct ?? 20) : 20,
    stunDurationSec: slot.stunDurationSec ?? 12,
    stunDmgMultPct: slot.stunDmgMultPct ?? 150,
    dazeBarPct: slot.dazeBarPct ?? 100,
    effects: slot.effects.map(normalizeEffectBlockForCompare),
    pinned: [...(slot.pinnedCharacterIds ?? [])],
    banned: [...(slot.bannedCharacterIds ?? [])],
  };
}

function normalizePresetForCompare(preset: EndgamePreset): string {
  return JSON.stringify({
    teamCount: preset.teamCount,
    allowDuplicateBuffOptions: preset.allowDuplicateBuffOptions !== false,
    slots: preset.slots.map(normalizeSlotForCompare),
    buffOptions: (preset.buffOptions ?? []).map((opt) => ({
      id: opt.id,
      name: opt.name,
      description: opt.description ?? '',
      effects: opt.effects.map(normalizeEffectBlockForCompare),
    })),
  });
}

export function isStageSlotModified(
  slot: EndgameStageSlot,
  baselineSlot: EndgameStageSlot | null | undefined
): boolean {
  if (!baselineSlot) return false;
  return (
    JSON.stringify(normalizeSlotForCompare(slot)) !==
    JSON.stringify(normalizeSlotForCompare(baselineSlot))
  );
}

export function isPresetModified(
  current: EndgamePreset,
  baseline: EndgamePreset | null
): boolean {
  if (!baseline) return false;
  return normalizePresetForCompare(current) !== normalizePresetForCompare(baseline);
}

// --- Pin & Ban Mutual Exclusion Helpers ---

export function toggleSlotPin(
  slot: EndgameStageSlot,
  characterId: string
): EndgameStageSlot {
  const currentPinned = slot.pinnedCharacterIds ?? [];
  const currentBanned = slot.bannedCharacterIds ?? [];

  if (currentPinned.includes(characterId)) {
    const nextPinned = currentPinned.filter((id) => id !== characterId);
    return {
      ...slot,
      pinnedCharacterIds: nextPinned.length > 0 ? nextPinned : undefined,
    };
  }

  if (currentPinned.length >= MAX_PINS_PER_STAGE) {
    return slot;
  }

  const nextPinned = [...currentPinned, characterId];
  const nextBanned = currentBanned.filter((id) => id !== characterId);

  return {
    ...slot,
    pinnedCharacterIds: nextPinned,
    bannedCharacterIds: nextBanned.length > 0 ? nextBanned : undefined,
  };
}

export function toggleSlotBan(
  slot: EndgameStageSlot,
  characterId: string
): EndgameStageSlot {
  const currentPinned = slot.pinnedCharacterIds ?? [];
  const currentBanned = slot.bannedCharacterIds ?? [];

  if (currentBanned.includes(characterId)) {
    const nextBanned = currentBanned.filter((id) => id !== characterId);
    return {
      ...slot,
      bannedCharacterIds: nextBanned.length > 0 ? nextBanned : undefined,
    };
  }

  const nextBanned = [...currentBanned, characterId];
  const nextPinned = currentPinned.filter((id) => id !== characterId);

  return {
    ...slot,
    pinnedCharacterIds: nextPinned.length > 0 ? nextPinned : undefined,
    bannedCharacterIds: nextBanned,
  };
}

export function clearSlotPinAndBan(slot: EndgameStageSlot): EndgameStageSlot {
  const next = { ...slot };
  delete next.pinnedCharacterIds;
  delete next.bannedCharacterIds;
  return next;
}

export function findCrossStagePinConflicts(
  slots: readonly EndgameStageSlot[]
): Map<string, number[]> {
  const byChar = new Map<string, number[]>();
  slots.forEach((slot, idx) => {
    for (const pid of slot.pinnedCharacterIds ?? []) {
      const list = byChar.get(pid);
      if (list) {
        if (!list.includes(idx)) list.push(idx);
      } else {
        byChar.set(pid, [idx]);
      }
    }
  });

  const conflicts = new Map<string, number[]>();
  for (const [charId, indices] of byChar.entries()) {
    if (indices.length > 1) {
      conflicts.set(charId, indices);
    }
  }
  return conflicts;
}

// --- SampleBuffPicker Integration Helpers ---

/**
 * Applies a SampleBuffPicker selection onto an EndgameStageSlot without
 * duplicating elementMod inside `slot.effects`, since `distinctTeams.ts`
 * already compiles `slot.weak` and `slot.resistant` automatically.
 */
export function applySampleBuffToSlot(
  slot: EndgameStageSlot,
  appliedEffects: readonly EffectBlock[],
  meta: SampleBuffApplyMeta
): EndgameStageSlot {
  const collectedWeak: Attribute[] = [];
  const collectedResistant: Attribute[] = [];
  const nonElementEffects: EffectBlock[] = [];
  let hadElementMod = false;
  let elemResPct: ResistantDmgPct | undefined;

  for (const eff of appliedEffects) {
    if (eff.type === 'elementMod') {
      hadElementMod = true;
      for (const w of eff.weak) {
        if (!collectedWeak.includes(w)) collectedWeak.push(w);
      }
      for (const r of eff.resistant) {
        if (!collectedResistant.includes(r)) collectedResistant.push(r);
      }
      if (eff.resistantDmgPct === 40) {
        elemResPct = 40;
      } else if (eff.resistantDmgPct === 20 && elemResPct === undefined) {
        elemResPct = 20;
      }
    } else {
      nonElementEffects.push(cloneEffectBlock(eff));
    }
  }

  const metaWeak = meta.weak ?? collectedWeak;
  const metaResistant = meta.resistant ?? collectedResistant;
  const hasMetaElements =
    hadElementMod || metaWeak.length > 0 || metaResistant.length > 0;
  const metaResPct = meta.resistantDmgPct ?? elemResPct;
  const metaStunDur = meta.stunDurationSec;
  const metaStunMult = meta.stunDmgMultPct;
  const metaDazeBar = meta.dazeBarPct;
  const {
    resistantDmgPct: _prevResPct,
    stunDurationSec: _prevStunDur,
    stunDmgMultPct: _prevStunMult,
    dazeBarPct: _prevDazeBar,
    ...restSlot
  } = slot;

  if (meta.mode === 'fullBoss') {
    const clean = sanitizeElementModifiers(metaWeak, metaResistant);
    return {
      ...restSlot,
      name: meta.label,
      bossName: meta.label,
      weak: clean.weak,
      resistant: clean.resistant,
      ...(clean.resistant.length > 0 && metaResPct !== undefined
        ? { resistantDmgPct: metaResPct }
        : {}),
      ...(metaStunDur !== undefined ? { stunDurationSec: metaStunDur } : {}),
      ...(metaStunMult !== undefined ? { stunDmgMultPct: metaStunMult } : {}),
      ...(metaDazeBar !== undefined ? { dazeBarPct: metaDazeBar } : {}),
      effects: nonElementEffects,
    };
  }

  const cleanNext = hasMetaElements
    ? sanitizeElementModifiers(metaWeak, metaResistant)
    : { weak: slot.weak, resistant: slot.resistant };
  const nextWeak = cleanNext.weak;
  const nextResistant = cleanNext.resistant;
  const nextResPct =
    nextResistant.length > 0
      ? (metaResPct ?? slot.resistantDmgPct)
      : undefined;
  const nextStunDur = metaStunDur ?? slot.stunDurationSec;
  const nextStunMult = metaStunMult ?? slot.stunDmgMultPct;
  const nextDazeBar = metaDazeBar ?? slot.dazeBarPct;

  const isBossElementsOnly =
    meta.presets.some((p) => p.category === 'bossMechanic') &&
    hasMetaElements &&
    nonElementEffects.length === 0;

  return {
    ...restSlot,
    ...(meta.bossGroup && !slot.bossName ? { bossName: meta.label } : {}),
    weak: nextWeak,
    resistant: nextResistant,
    ...(nextResPct !== undefined ? { resistantDmgPct: nextResPct } : {}),
    ...(nextStunDur !== undefined ? { stunDurationSec: nextStunDur } : {}),
    ...(nextStunMult !== undefined ? { stunDmgMultPct: nextStunMult } : {}),
    ...(nextDazeBar !== undefined ? { dazeBarPct: nextDazeBar } : {}),
    effects: isBossElementsOnly
      ? slot.effects
      : [...slot.effects, ...nonElementEffects],
  };
}

let buffOptCounter = 0;

export function createBuffOptionFromSample(
  preset: SampleBuffPreset
): SelectableBuffOption {
  buffOptCounter += 1;
  return {
    id: `${preset.id}-${buffOptCounter}`,
    name: preset.name,
    ...(preset.subtitle ? { description: preset.subtitle } : {}),
    effects: cloneEffectBlocksWithIds(
      preset.effects.filter((e) => e.type !== 'elementMod'),
      preset.id
    ),
  };
}

export function createBuffOptionFromApplyMeta(
  appliedEffects: readonly EffectBlock[],
  meta: SampleBuffApplyMeta
): SelectableBuffOption {
  buffOptCounter += 1;
  const nonElem = appliedEffects.filter((e) => e.type !== 'elementMod');
  const sourceEffects = nonElem.length > 0 ? nonElem : appliedEffects;
  const subtitle =
    meta.presets.length === 1 ? meta.presets[0]?.subtitle : undefined;
  return {
    id: `${meta.presetIds[0] ?? 'buff'}-${buffOptCounter}`,
    name: meta.label,
    ...(subtitle ? { description: subtitle } : {}),
    effects: cloneEffectBlocksWithIds(sourceEffects, meta.presetIds[0] ?? 'buff'),
  };
}

export function createBlankBuffOption(existingCount: number): SelectableBuffOption {
  buffOptCounter += 1;
  return {
    id: `custom-buff-${Date.now().toString(36)}-${buffOptCounter}`,
    name: `Buff Option ${existingCount + 1}`,
    effects: [
      {
        type: 'formula',
        id: `buff-formula-${buffOptCounter}`,
        expression: 'DamageBonusBenefit * 0.25',
      },
    ],
  };
}

export function buildUserCustomPresetForSave(
  preset: EndgamePreset,
  name: string,
  existingId?: string | null
): EndgamePreset {
  const trimmedName = name.trim() || `Custom ${preset.teamCount}-Team Setup`;
  const slug = trimmedName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const id =
    existingId && existingId.startsWith('user-preset-')
      ? existingId
      : `user-preset-${slug || 'setup'}-${Date.now().toString(36)}`;

  return {
    ...cloneEndgamePreset(preset),
    id,
    mode: 'custom',
    name: trimmedName,
    active: false,
    updatedAt: new Date().toISOString(),
  };
}

export function formatSignedNumber(value: number, decimals = 2): string {
  const fixed = Math.abs(value).toFixed(decimals);
  if (value < -1e-9) return `-${fixed}`;
  if (value > 1e-9) return `+${fixed}`;
  return `+${(0).toFixed(decimals)}`;
}

// --- Empty-State Diagnostic Helper ---

export interface EmptySolveDiagnosis {
  headline: string;
  reasons: string[];
  canPreviewAllAgents: boolean;
  canIncludeUnreleased: boolean;
  canClearMinStrength: boolean;
  hasPinBanIssues: boolean;
}

export function diagnoseEmptySolveResult(params: {
  slots: readonly EndgameStageSlot[];
  characters: readonly Character[];
  builtIdSet: ReadonlySet<string>;
  onlyIncludeBuilt: boolean;
  onlyIncludeReleased: boolean;
  minTeamStrength?: number;
  candidateTeamsEvaluated: number;
  allowedCharacterIds?: readonly string[];
  allowAgentReuseAcrossSlots?: boolean;
}): EmptySolveDiagnosis {
  const {
    slots,
    characters,
    builtIdSet,
    onlyIncludeBuilt,
    onlyIncludeReleased,
    minTeamStrength,
    candidateTeamsEvaluated,
    allowedCharacterIds,
    allowAgentReuseAcrossSlots,
  } = params;

  const k = slots.length;
  const requiredAgents = allowAgentReuseAcrossSlots ? 3 : k * 3;
  const allowedIdSet =
    allowedCharacterIds && allowedCharacterIds.length > 0
      ? new Set(allowedCharacterIds)
      : null;
  const charById = new Map(characters.map((c) => [c.id, c]));
  const reasons: string[] = [];
  let hasPinBanIssues = false;

  const eligibleAgents = characters.filter((c) => {
    if (allowedIdSet && !allowedIdSet.has(c.id)) return false;
    if (onlyIncludeBuilt && !builtIdSet.has(c.id)) return false;
    if (onlyIncludeReleased && !c.released) return false;
    return true;
  });

  if (eligibleAgents.length < requiredAgents) {
    if (allowedIdSet) {
      reasons.push(
        `Only ${eligibleAgents.length} eligible agents remain in the ${allowedIdSet.size}-agent trial pool — at least ${requiredAgents} agents are required.`
      );
    } else if (onlyIncludeBuilt) {
      reasons.push(
        `Only Built is enabled, with ${eligibleAgents.length} eligible built agent${
          eligibleAgents.length === 1 ? '' : 's'
        } available — ${k} ${allowAgentReuseAcrossSlots ? '' : 'non-overlapping '}stage${k === 1 ? '' : 's'} require at least ${requiredAgents} distinct agents.`
      );
    } else if (onlyIncludeReleased) {
      reasons.push(
        `Only ${eligibleAgents.length} released agents are available, which is fewer than the ${requiredAgents} required for ${allowAgentReuseAcrossSlots ? 'a team' : `${k} teams`}.`
      );
    }
  }

  // Check cross-stage pin collisions only when agent reuse is disallowed
  const crossConflicts = allowAgentReuseAcrossSlots
    ? new Map<string, number[]>()
    : findCrossStagePinConflicts(slots);
  for (const [charId, slotIndices] of crossConflicts.entries()) {
    hasPinBanIssues = true;
    const name = charById.get(charId)?.name ?? charId;
    const stageLabels = slotIndices.map((idx) => `Stage ${idx + 1}`).join(' & ');
    reasons.push(
      `${name} is pinned in multiple stages (${stageLabels}), which violates the non-overlapping team rule.`
    );
  }

  // Check per-stage pins against built/released/bans/count
  slots.forEach((slot, idx) => {
    const pinned = slot.pinnedCharacterIds ?? [];
    const banned = new Set(slot.bannedCharacterIds ?? []);

    if (pinned.length > 3) {
      hasPinBanIssues = true;
      reasons.push(`Stage ${idx + 1} has ${pinned.length} pinned agents (maximum is 3).`);
    }

    for (const pid of pinned) {
      const char = charById.get(pid);
      const name = char?.name ?? pid;
      if (banned.has(pid)) {
        hasPinBanIssues = true;
        reasons.push(`${name} is both pinned and banned in Stage ${idx + 1}.`);
      }
      if (allowedIdSet && !allowedIdSet.has(pid)) {
        hasPinBanIssues = true;
        reasons.push(`${name} is pinned in Stage ${idx + 1} but is outside the trial agent pool.`);
      }
      if (onlyIncludeBuilt && !builtIdSet.has(pid)) {
        hasPinBanIssues = true;
        reasons.push(
          `${name} is pinned in Stage ${idx + 1} but is not marked as Built.`
        );
      }
      if (onlyIncludeReleased && char && !char.released) {
        hasPinBanIssues = true;
        reasons.push(
          `${name} is pinned in Stage ${idx + 1} but is marked Unreleased.`
        );
      }
    }
  });

  if (
    reasons.length === 0 &&
    typeof minTeamStrength === 'number' &&
    minTeamStrength > 3
  ) {
    reasons.push(
      candidateTeamsEvaluated < (allowAgentReuseAcrossSlots ? 1 : k)
        ? `Fewer than ${allowAgentReuseAcrossSlots ? 1 : k} valid teams meet Min Team Strength ≥ ${minTeamStrength} (${candidateTeamsEvaluated} candidate teams found).`
        : `No valid combinations could be formed from the ${candidateTeamsEvaluated} teams meeting Min Team Strength ≥ ${minTeamStrength}.`
    );
  }

  if (reasons.length === 0) {
    reasons.push(
      candidateTeamsEvaluated === 0
        ? 'No valid 3-agent teams pass the current roster and strength filters.'
        : allowAgentReuseAcrossSlots
          ? 'Current Pin/Ban constraints leave no eligible team for one or more bosses.'
          : 'Current Pin/Ban stage constraints leave no valid non-overlapping k-team combination.'
    );
  }

  const headline =
    onlyIncludeBuilt && eligibleAgents.length < requiredAgents
      ? `Need ${requiredAgents} Built Agents (Have ${eligibleAgents.length})`
      : crossConflicts.size > 0 || hasPinBanIssues
        ? 'Conflicting Stage Pin / Ban Constraints'
        : allowAgentReuseAcrossSlots
          ? 'No Valid Teams Found'
          : 'No Non-Overlapping Combinations Found';

  return {
    headline,
    reasons,
    canPreviewAllAgents: onlyIncludeBuilt,
    canIncludeUnreleased: onlyIncludeReleased,
    canClearMinStrength: typeof minTeamStrength === 'number' && minTeamStrength > 3,
    hasPinBanIssues,
  };
}
