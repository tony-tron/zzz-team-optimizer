import {
  defaultInvestmentForCharacter,
  ENGINE_CONSTANT_SPECS,
  hasAwakenedPotential,
  STAT_CALIBRATIONS,
} from '@/engine';
import {
  areCharacterFieldValuesEqual,
  cloneValue,
  deleteCharacterFieldValue,
  getCharacterFieldValue,
  isValidCharacterFieldPath,
  setCharacterFieldValue,
  validateCharacterOverrideValue,
} from '@/schema';
import type {
  AgentInvestment,
  CalibrationOverrides,
  Character,
  EffectBlock,
  EngineConstantKey,
  EngineOverrides,
  MetaFlexibilityCurve,
  MetaThresholdMode,
  MindscapeLevel,
  StatEffectKey,
  TierListBreakpoint,
  TierListParams,
  TopTeamAggregationMode,
  TopTeamSelectionMode,
  WEnginePhase,
} from '@/types';

export type LabSubMode = 'sandbox' | 'ab-diff';

export type LabCharEditorTab =
  | 'core'
  | 'damage-focus'
  | 'benefits'
  | 'synergy'
  | 'investments';

export type AbDiffScenarioId =
  | 'custom'
  | 'saved-investments'
  | 's-rank-m0w1'
  | 's-rank-m1w1'
  | 's-rank-m2w1'
  | 's-rank-m6w1'
  | 'a-rank-m0'
  | 'awakened-potential-p0';

/**
 * Sparse dot-path draft patch map per character ID.
 * Uses canonical dot-paths (e.g. `baseStrength`, `focus.aftershock`, `benefits.damageBonus`,
 * `teamSynergy`, `investmentModifiers.mindscapes.2`, `investmentModifiers.potentials.1`).
 * `null` on optional fields clears them.
 */
export type LabDraftCharacterPatch = Record<string, unknown>;
export type LabDraftCharacterPatches = Record<string, LabDraftCharacterPatch>;

export interface AbDiffScenarioMeta {
  readonly id: AbDiffScenarioId;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
}

export const AB_DIFF_SCENARIOS: readonly AbDiffScenarioMeta[] = [
  {
    id: 'custom',
    label: 'Custom Balance Draft',
    shortLabel: 'Custom Draft',
    description:
      'Compare your draft character edits and calibration weights against the live baseline.',
  },
  {
    id: 'saved-investments',
    label: 'Saved Investments vs Baseline',
    shortLabel: 'Saved Inv',
    description:
      'Compare your saved Mindscapes, Awakened Potentials, and Signature W-Engines against baseline.',
  },
  {
    id: 's-rank-m0w1',
    label: 'All S-Rank M0W1 vs Baseline',
    shortLabel: 'S-Rank M0W1',
    description:
      'Equip Signature W-Engines (W1) on all S-Rank agents and diff against baseline.',
  },
  {
    id: 's-rank-m1w1',
    label: 'All S-Rank M1W1 vs Baseline',
    shortLabel: 'S-Rank M1W1',
    description:
      'Simulate all S-Rank agents at M1W1 against the M0 / A-Rank M6W5 baseline.',
  },
  {
    id: 's-rank-m2w1',
    label: 'All S-Rank M2W1 vs Baseline',
    shortLabel: 'S-Rank M2W1',
    description:
      'Simulate all S-Rank agents at M2W1 against the M0 / A-Rank M6W5 baseline.',
  },
  {
    id: 's-rank-m6w1',
    label: 'All S-Rank M6W1 vs Baseline',
    shortLabel: 'S-Rank M6W1',
    description:
      'Simulate maxed S-Rank agents (M6W1) against the M0 / A-Rank M6W5 baseline.',
  },
  {
    id: 'a-rank-m0',
    label: 'All A-Rank M0 vs M6W5 Baseline',
    shortLabel: 'A-Rank M0',
    description:
      'Drop all A-Rank agents from their M6W5 baseline down to M0 W0 to measure Mindscape & W-Engine reliance.',
  },
  {
    id: 'awakened-potential-p0',
    label: 'All Awakened Potential P0 vs P6 Baseline',
    shortLabel: 'Potential P0',
    description:
      'Drop all Awakened Potential agents from their free P6 baseline down to P0 to measure Potential power impact.',
  },
] as const;

export const AB_DIFF_SCENARIO_IDS: ReadonlySet<AbDiffScenarioId> = new Set(
  AB_DIFF_SCENARIOS.map((s) => s.id)
);

export interface AbScenarioInvestmentConfig {
  baselineInvestments?: Record<string, AgentInvestment>;
  baselineApplyInvestments?: boolean;
  draftInvestments?: Record<string, AgentInvestment>;
  draftApplyInvestments?: boolean;
}

/**
 * Resolves baseline and draft investment overrides for an A/B Balance Diff comparison scenario.
 */
export function buildAbDiffScenarioInvestments(
  scenarioId: AbDiffScenarioId,
  characters: readonly Character[],
  savedInvestments: Readonly<Record<string, AgentInvestment>> = {}
): AbScenarioInvestmentConfig {
  switch (scenarioId) {
    case 'custom':
      return {};

    case 'saved-investments':
      return {
        baselineInvestments: {},
        baselineApplyInvestments: false,
        draftInvestments: { ...savedInvestments },
        draftApplyInvestments: true,
      };

    case 's-rank-m0w1':
    case 's-rank-m1w1':
    case 's-rank-m2w1':
    case 's-rank-m6w1': {
      const mindscape: MindscapeLevel =
        scenarioId === 's-rank-m0w1'
          ? 0
          : scenarioId === 's-rank-m1w1'
            ? 1
            : scenarioId === 's-rank-m2w1'
              ? 2
              : 6;
      const draftInvestments: Record<string, AgentInvestment> = {};
      for (const char of characters) {
        if (char.rank === 'S') {
          const base = defaultInvestmentForCharacter(char);
          const wEnginePhase = Math.max(base.wEnginePhase, 1) as WEnginePhase;
          draftInvestments[char.id] = {
            mindscape: Math.max(base.mindscape, mindscape) as MindscapeLevel,
            wEnginePhase,
            hasSigWEngine: wEnginePhase >= 1,
            ...(base.potential !== undefined ? { potential: base.potential } : {}),
          };
        }
      }
      return {
        baselineInvestments: {},
        baselineApplyInvestments: false,
        draftInvestments,
        draftApplyInvestments: true,
      };
    }

    case 'a-rank-m0': {
      const draftInvestments: Record<string, AgentInvestment> = {};
      for (const char of characters) {
        if (char.rank === 'A') {
          const base = defaultInvestmentForCharacter(char);
          draftInvestments[char.id] = {
            mindscape: Math.min(base.mindscape, 0) as MindscapeLevel,
            wEnginePhase: 0,
            hasSigWEngine: false,
            ...(base.potential !== undefined ? { potential: base.potential } : {}),
          };
        }
      }
      return {
        baselineInvestments: {},
        baselineApplyInvestments: false,
        draftInvestments,
        draftApplyInvestments: true,
      };
    }

    case 'awakened-potential-p0': {
      const draftInvestments: Record<string, AgentInvestment> = {};
      for (const char of characters) {
        if (hasAwakenedPotential(char)) {
          const base = defaultInvestmentForCharacter(char);
          draftInvestments[char.id] = {
            mindscape: base.mindscape,
            wEnginePhase: base.wEnginePhase,
            hasSigWEngine: base.hasSigWEngine,
            potential: 0,
          };
        }
      }
      return {
        baselineInvestments: {},
        baselineApplyInvestments: false,
        draftInvestments,
        draftApplyInvestments: true,
      };
    }
  }
}

export interface CalibrationDisplayMeta {
  readonly key: StatEffectKey;
  readonly referenceAmount: number;
  readonly referenceUnitText: string;
  readonly inputStep: number;
}

export const CALIBRATION_DISPLAY_SPECS: Readonly<
  Record<StatEffectKey, CalibrationDisplayMeta>
> = {
  dmgBonusPct: {
    key: 'dmgBonusPct',
    referenceAmount: 100,
    referenceUnitText: 'Per +100% DMG Bonus',
    inputStep: 0.05,
  },
  atkPct: {
    key: 'atkPct',
    referenceAmount: 10,
    referenceUnitText: 'Per +10% ATK',
    inputStep: 0.05,
  },
  defPct: {
    key: 'defPct',
    referenceAmount: 10,
    referenceUnitText: 'Per +10% DEF',
    inputStep: 0.05,
  },
  hpPct: {
    key: 'hpPct',
    referenceAmount: 10,
    referenceUnitText: 'Per +10% HP',
    inputStep: 0.05,
  },
  flatAtk: {
    key: 'flatAtk',
    referenceAmount: 1000,
    referenceUnitText: 'Per +1000 Flat ATK',
    inputStep: 0.05,
  },
  critRatePct: {
    key: 'critRatePct',
    referenceAmount: 100,
    referenceUnitText: 'Per +100% CRIT Rate',
    inputStep: 0.05,
  },
  critDmgPct: {
    key: 'critDmgPct',
    referenceAmount: 100,
    referenceUnitText: 'Per +100% CRIT DMG',
    inputStep: 0.05,
  },
  defShredPct: {
    key: 'defShredPct',
    referenceAmount: 100,
    referenceUnitText: 'Per 100% DEF Shred',
    inputStep: 0.05,
  },
  resShredPct: {
    key: 'resShredPct',
    referenceAmount: 100,
    referenceUnitText: 'Per 100% RES Shred',
    inputStep: 0.05,
  },
  sheerDmgPct: {
    key: 'sheerDmgPct',
    referenceAmount: 100,
    referenceUnitText: 'Per +100% Sheer DMG',
    inputStep: 0.05,
  },
  anomalyDmgPct: {
    key: 'anomalyDmgPct',
    referenceAmount: 100,
    referenceUnitText: 'Per +100% Anomaly DMG',
    inputStep: 0.05,
  },
  anomalyProficiency: {
    key: 'anomalyProficiency',
    referenceAmount: 300,
    referenceUnitText: 'Per +300 AP',
    inputStep: 0.05,
  },
  anomalyBuildupPct: {
    key: 'anomalyBuildupPct',
    referenceAmount: 100,
    referenceUnitText: 'Per +100% Buildup',
    inputStep: 0.05,
  },
  abloomDmgPct: {
    key: 'abloomDmgPct',
    referenceAmount: 100,
    referenceUnitText: 'Per +100% Abloom DMG',
    inputStep: 0.05,
  },
  stunDmgMultPct: {
    key: 'stunDmgMultPct',
    referenceAmount: 100,
    referenceUnitText: 'Per +100% Stun DMG Mult',
    inputStep: 0.05,
  },
  stunRecoveryReductionPct: {
    key: 'stunRecoveryReductionPct',
    referenceAmount: 100,
    referenceUnitText: 'Per -100% Stun Recovery',
    inputStep: 0.05,
  },
  stunBuildupPct: {
    key: 'stunBuildupPct',
    referenceAmount: 100,
    referenceUnitText: 'Per +100% Stun Buildup',
    inputStep: 0.05,
  },
  flatDazePct: {
    key: 'flatDazePct',
    referenceAmount: 100,
    referenceUnitText: 'Per +100% Boss Daze',
    inputStep: 0.01,
  },
  decibels: {
    key: 'decibels',
    referenceAmount: 3000,
    referenceUnitText: 'Per +3000 Decibels',
    inputStep: 0.05,
  },
  energyRegen: {
    key: 'energyRegen',
    referenceAmount: 1,
    referenceUnitText: 'Per +1.0 Energy Regen',
    inputStep: 0.05,
  },
  lacerationDmgPct: {
    key: 'lacerationDmgPct',
    referenceAmount: 100,
    referenceUnitText: 'Per +100% Laceration DMG',
    inputStep: 0.05,
  },
  sharpDmgPct: {
    key: 'sharpDmgPct',
    referenceAmount: 100,
    referenceUnitText: 'Per +100% Sharp DMG',
    inputStep: 0.05,
  },
  flatScore: {
    key: 'flatScore',
    referenceAmount: 1,
    referenceUnitText: 'Per +1.0 Flat Score',
    inputStep: 0.05,
  },
};

export function getReferenceStrengthValue(
  stat: StatEffectKey,
  unitMultiplier: number
): number {
  const meta = CALIBRATION_DISPLAY_SPECS[stat];
  const raw = unitMultiplier * meta.referenceAmount;
  const rounded = Math.round(raw * 10000) / 10000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function unitMultiplierFromReferenceStrength(
  stat: StatEffectKey,
  referenceStrength: number
): number {
  const meta = CALIBRATION_DISPLAY_SPECS[stat];
  return referenceStrength / meta.referenceAmount;
}

export function formatCalibrationPercentDelta(
  stat: StatEffectKey,
  overrideMultiplier?: number
): { label: string; deltaPct: number; isChanged: boolean } {
  const defaultMult = STAT_CALIBRATIONS[stat].multiplier;
  if (
    overrideMultiplier === undefined ||
    !Number.isFinite(overrideMultiplier) ||
    Math.abs(overrideMultiplier - defaultMult) < 1e-9
  ) {
    return { label: 'Default', deltaPct: 0, isChanged: false };
  }
  if (Math.abs(defaultMult) < 1e-12) {
    return { label: 'Custom', deltaPct: 0, isChanged: true };
  }
  const pct = Math.round(((overrideMultiplier - defaultMult) / defaultMult) * 100);
  const sign = pct > 0 ? '+' : '';
  return {
    label: `${sign}${pct}%`,
    deltaPct: pct,
    isChanged: true,
  };
}

export function formatUnitMultiplier(mult: number): string {
  if (!Number.isFinite(mult)) return '0';
  const rounded = Number(mult.toFixed(6));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

/**
 * Applies a sparse dot-path draft patch onto a base Character without mutating inputs.
 */
export function applySingleCharacterDraftPatch(
  baseCharacter: Character,
  patch?: LabDraftCharacterPatch
): Character {
  if (!patch) return baseCharacter;
  const entries = Object.entries(patch);
  if (entries.length === 0) return baseCharacter;

  let draft = baseCharacter;
  for (const [fieldPath, value] of entries) {
    if (!isValidCharacterFieldPath(fieldPath)) continue;
    if (value === undefined || value === null) {
      draft = deleteCharacterFieldValue(draft, fieldPath);
    } else {
      draft = setCharacterFieldValue(draft, fieldPath, value);
    }
  }
  return draft;
}

/**
 * Applies all sparse character draft patches onto the merged roster.
 */
export function applyLabDraftPatches(
  characters: readonly Character[],
  draftPatches: LabDraftCharacterPatches
): Character[] {
  return characters.map((char) =>
    applySingleCharacterDraftPatch(char, draftPatches[char.id])
  );
}

/**
 * Updates a single character field in `draftPatches`, automatically pruning the entry
 * when the edited value matches the base character's value.
 */
export function updateDraftCharacterFieldInMap(
  prevPatches: LabDraftCharacterPatches,
  characterId: string,
  fieldPath: string,
  nextValue: unknown,
  baseCharacter: Character
): LabDraftCharacterPatches {
  if (!isValidCharacterFieldPath(fieldPath)) {
    return prevPatches;
  }
  const baseVal = getCharacterFieldValue(baseCharacter, fieldPath);
  const effectiveNext =
    nextValue === null && baseVal === undefined ? undefined : nextValue;
  const equalsBase = areCharacterFieldValuesEqual(baseVal, effectiveNext);

  const existingCharPatch = prevPatches[characterId] ?? {};
  if (equalsBase) {
    if (!Object.hasOwn(existingCharPatch, fieldPath)) {
      return prevPatches;
    }
    const nextCharPatch = { ...existingCharPatch };
    delete nextCharPatch[fieldPath];
    const nextMap = { ...prevPatches };
    if (Object.keys(nextCharPatch).length === 0) {
      delete nextMap[characterId];
    } else {
      nextMap[characterId] = nextCharPatch;
    }
    return nextMap;
  }

  return {
    ...prevPatches,
    [characterId]: {
      ...existingCharPatch,
      [fieldPath]: nextValue === null ? null : cloneValue(nextValue),
    },
  };
}

export function classifyDraftFieldTab(fieldPath: string): LabCharEditorTab {
  if (
    fieldPath.startsWith('damageBreakdown.') ||
    fieldPath === 'damageBreakdown' ||
    fieldPath.startsWith('focus.') ||
    fieldPath === 'focus'
  ) {
    return 'damage-focus';
  }
  if (fieldPath.startsWith('benefits.') || fieldPath === 'benefits') {
    return 'benefits';
  }
  if (fieldPath === 'synergyBonus' || fieldPath === 'teamSynergy') {
    return 'synergy';
  }
  if (
    fieldPath === 'investmentModifiers' ||
    fieldPath.startsWith('investmentModifiers.')
  ) {
    return 'investments';
  }
  return 'core';
}

export function countDraftFieldsByTab(
  patch?: LabDraftCharacterPatch
): Record<LabCharEditorTab, number> {
  const counts: Record<LabCharEditorTab, number> = {
    core: 0,
    'damage-focus': 0,
    benefits: 0,
    synergy: 0,
    investments: 0,
  };
  if (!patch) return counts;
  for (const fieldPath of Object.keys(patch)) {
    const tab = classifyDraftFieldTab(fieldPath);
    counts[tab] += 1;
  }
  return counts;
}

export type LabDraftTierListOverrides = Partial<
  Pick<
    TierListParams,
    | 'metaThresholdMode'
    | 'metaAutoTopPercent'
    | 'metaStrengthThreshold'
    | 'tierScoreStrongerWeight'
    | 'topTeamMode'
    | 'topTeamRank'
    | 'topTeamAggregation'
    | 'topXPercentStrongestTeam'
    | 'metaFlexibilityCurve'
    | 'wheelchairPenaltyWeight'
    | 'wheelchairPenaltyTolerance'
    | 'breakpoints'
  >
>;

export type LabDraftTierListOverrideKey = keyof LabDraftTierListOverrides;

export function sanitizeLabDraftTierListOverrides(
  raw: unknown,
  warnings?: string[]
): LabDraftTierListOverrides {
  const out: LabDraftTierListOverrides = {};
  if (!isPlainRecord(raw)) return out;

  if (Object.hasOwn(raw, 'metaThresholdMode')) {
    const v = raw.metaThresholdMode;
    if (v === 'auto' || v === 'custom') {
      out.metaThresholdMode = v as MetaThresholdMode;
    } else {
      warnings?.push('Ignored invalid draftTierListOverrides.metaThresholdMode.');
    }
  }
  if (Object.hasOwn(raw, 'metaAutoTopPercent')) {
    const v = raw.metaAutoTopPercent;
    if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1) {
      out.metaAutoTopPercent = v;
    } else {
      warnings?.push('Ignored invalid draftTierListOverrides.metaAutoTopPercent.');
    }
  }
  if (Object.hasOwn(raw, 'metaStrengthThreshold')) {
    const v = raw.metaStrengthThreshold;
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100) {
      out.metaStrengthThreshold = v;
    } else {
      warnings?.push(
        'Ignored invalid draftTierListOverrides.metaStrengthThreshold.'
      );
    }
  }
  if (Object.hasOwn(raw, 'tierScoreStrongerWeight')) {
    const v = raw.tierScoreStrongerWeight;
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1) {
      out.tierScoreStrongerWeight = v;
    } else {
      warnings?.push(
        'Ignored invalid draftTierListOverrides.tierScoreStrongerWeight.'
      );
    }
  }
  if (Object.hasOwn(raw, 'topTeamMode')) {
    const v = raw.topTeamMode;
    if (v === 'rank' || v === 'percent') {
      out.topTeamMode = v as TopTeamSelectionMode;
    } else {
      warnings?.push('Ignored invalid draftTierListOverrides.topTeamMode.');
    }
  }
  if (Object.hasOwn(raw, 'topTeamRank')) {
    const v = raw.topTeamRank;
    if (typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 100) {
      out.topTeamRank = Math.round(v);
    } else {
      warnings?.push('Ignored invalid draftTierListOverrides.topTeamRank.');
    }
  }
  if (Object.hasOwn(raw, 'topTeamAggregation')) {
    const v = raw.topTeamAggregation;
    if (v === 'nth' || v === 'mean' || v === 'weightedMean') {
      out.topTeamAggregation = v as TopTeamAggregationMode;
    } else {
      warnings?.push('Ignored invalid draftTierListOverrides.topTeamAggregation.');
    }
  }
  if (Object.hasOwn(raw, 'topXPercentStrongestTeam')) {
    const v = raw.topXPercentStrongestTeam;
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1) {
      out.topXPercentStrongestTeam = v;
    } else {
      warnings?.push(
        'Ignored invalid draftTierListOverrides.topXPercentStrongestTeam.'
      );
    }
  }
  if (Object.hasOwn(raw, 'metaFlexibilityCurve')) {
    const v = raw.metaFlexibilityCurve;
    if (v === 'linear' || v === 'sqrt') {
      out.metaFlexibilityCurve = v as MetaFlexibilityCurve;
    } else {
      warnings?.push(
        'Ignored invalid draftTierListOverrides.metaFlexibilityCurve.'
      );
    }
  }
  if (Object.hasOwn(raw, 'wheelchairPenaltyWeight')) {
    const v = raw.wheelchairPenaltyWeight;
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1) {
      out.wheelchairPenaltyWeight = v;
    } else {
      warnings?.push(
        'Ignored invalid draftTierListOverrides.wheelchairPenaltyWeight.'
      );
    }
  }
  if (Object.hasOwn(raw, 'wheelchairPenaltyTolerance')) {
    const v = raw.wheelchairPenaltyTolerance;
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 10) {
      out.wheelchairPenaltyTolerance = v;
    } else {
      warnings?.push(
        'Ignored invalid draftTierListOverrides.wheelchairPenaltyTolerance.'
      );
    }
  }
  if (Object.hasOwn(raw, 'breakpoints')) {
    const v = raw.breakpoints;
    if (
      Array.isArray(v) &&
      v.length > 0 &&
      v.every(
        (bp): bp is TierListBreakpoint =>
          isPlainRecord(bp) &&
          typeof bp.tier === 'string' &&
          bp.tier.trim().length > 0 &&
          typeof bp.minScore === 'number' &&
          Number.isFinite(bp.minScore) &&
          bp.minScore >= 0 &&
          bp.minScore <= 1
      )
    ) {
      out.breakpoints = v.map((bp) => ({
        tier: bp.tier.trim(),
        minScore: bp.minScore,
      }));
    } else {
      warnings?.push('Ignored invalid draftTierListOverrides.breakpoints.');
    }
  }

  return out;
}

export function applyLabDraftTierListOverrides(
  base: TierListParams,
  overrides: LabDraftTierListOverrides
): TierListParams {
  if (Object.keys(overrides).length === 0) return base;
  return {
    ...base,
    ...overrides,
    ...(overrides.breakpoints
      ? { breakpoints: overrides.breakpoints.map((bp) => ({ ...bp })) }
      : {}),
  };
}

export interface LabDraftExportPayload {
  version: 1;
  scenarioId?: AbDiffScenarioId;
  draftCharacterPatches: LabDraftCharacterPatches;
  draftCalibrationOverrides: CalibrationOverrides;
  draftEngineOverrides?: EngineOverrides;
  draftTierListOverrides?: LabDraftTierListOverrides;
}

export function serializeLabDraftJson(params: {
  draftPatches: LabDraftCharacterPatches;
  calibrationOverrides: CalibrationOverrides;
  engineOverrides?: EngineOverrides;
  tierListOverrides?: LabDraftTierListOverrides;
  scenarioId?: AbDiffScenarioId;
}): string {
  const payload: LabDraftExportPayload = {
    version: 1,
    ...(params.scenarioId && params.scenarioId !== 'custom'
      ? { scenarioId: params.scenarioId }
      : {}),
    draftCharacterPatches: params.draftPatches,
    draftCalibrationOverrides: params.calibrationOverrides,
    ...(params.engineOverrides && Object.keys(params.engineOverrides).length > 0
      ? { draftEngineOverrides: params.engineOverrides }
      : {}),
    ...(params.tierListOverrides &&
    Object.keys(params.tierListOverrides).length > 0
      ? { draftTierListOverrides: params.tierListOverrides }
      : {}),
  };
  return JSON.stringify(payload, null, 2);
}

export interface ParseLabDraftImportResult {
  draftPatches: LabDraftCharacterPatches;
  calibrationOverrides: CalibrationOverrides;
  engineOverrides: EngineOverrides;
  tierListOverrides: LabDraftTierListOverrides;
  scenarioId?: AbDiffScenarioId;
  appliedPatchCount: number;
  appliedCalibrationCount: number;
  appliedEngineCount: number;
  appliedTierListCount: number;
  warnings: string[];
  error?: string;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unwrapOverrideEntry(value: unknown): unknown {
  if (
    isPlainRecord(value) &&
    Object.hasOwn(value, 'value') &&
    (Object.hasOwn(value, 'baseAtEdit') || Object.hasOwn(value, 'editedAt'))
  ) {
    return value.value;
  }
  return value;
}

const FLATTENABLE_CONTAINERS = new Set([
  'damageBreakdown',
  'focus',
  'benefits',
  'traits',
]);

function flattenCharacterPatchObject(
  rawPatch: Record<string, unknown>,
  warnings: string[],
  charId: string
): LabDraftCharacterPatch {
  const out: LabDraftCharacterPatch = {};

  for (const [key, rawVal] of Object.entries(rawPatch)) {
    const val = unwrapOverrideEntry(rawVal);

    // Flatten nested containers like { benefits: { atk: 1.5 } } into dot-paths
    if (FLATTENABLE_CONTAINERS.has(key) && isPlainRecord(val)) {
      for (const [subKey, subVal] of Object.entries(val)) {
        const dotPath = `${key}.${subKey}`;
        if (!isValidCharacterFieldPath(dotPath)) {
          warnings.push(`Ignored unknown field "${charId}.${dotPath}".`);
          continue;
        }
        const errs = validateCharacterOverrideValue(dotPath, subVal);
        if (errs.length > 0) {
          warnings.push(`Skipped invalid "${charId}.${dotPath}": ${errs[0]}`);
          continue;
        }
        out[dotPath] = subVal === null ? null : cloneValue(subVal);
      }
      continue;
    }

    // Flatten nested investmentModifiers object cleanly into sub-paths when partial
    if (key === 'investmentModifiers' && isPlainRecord(val)) {
      if (Object.hasOwn(val, 'sigWEngineName')) {
        const p = 'investmentModifiers.sigWEngineName';
        const errs = validateCharacterOverrideValue(p, val.sigWEngineName);
        if (errs.length === 0) {
          out[p] =
            val.sigWEngineName === null ? null : cloneValue(val.sigWEngineName);
        } else {
          warnings.push(`Skipped invalid "${charId}.${p}": ${errs[0]}`);
        }
      }
      if (Object.hasOwn(val, 'baselineInvestment')) {
        const p = 'investmentModifiers.baselineInvestment';
        const errs = validateCharacterOverrideValue(p, val.baselineInvestment);
        if (errs.length === 0) {
          out[p] =
            val.baselineInvestment === null
              ? null
              : cloneValue(val.baselineInvestment);
        } else {
          warnings.push(`Skipped invalid "${charId}.${p}": ${errs[0]}`);
        }
      }
      if (Object.hasOwn(val, 'isFreeInvestment')) {
        const p = 'investmentModifiers.isFreeInvestment';
        const errs = validateCharacterOverrideValue(p, val.isFreeInvestment);
        if (errs.length === 0) {
          out[p] =
            val.isFreeInvestment === null
              ? null
              : cloneValue(val.isFreeInvestment);
        } else {
          warnings.push(`Skipped invalid "${charId}.${p}": ${errs[0]}`);
        }
      }
      if (Object.hasOwn(val, 'sigWEngine')) {
        const p = 'investmentModifiers.sigWEngine';
        const errs = validateCharacterOverrideValue(p, val.sigWEngine);
        if (errs.length === 0) {
          out[p] = val.sigWEngine === null ? null : cloneValue(val.sigWEngine);
        } else {
          warnings.push(`Skipped invalid "${charId}.${p}": ${errs[0]}`);
        }
      }
      if (Object.hasOwn(val, 'wEnginePhases')) {
        if (val.wEnginePhases === null) {
          out['investmentModifiers.wEnginePhases'] = null;
        } else if (isPlainRecord(val.wEnginePhases)) {
          for (const [phaseKey, phaseVal] of Object.entries(val.wEnginePhases)) {
            const p = `investmentModifiers.wEnginePhases.${phaseKey}`;
            if (!isValidCharacterFieldPath(p)) {
              warnings.push(`Ignored unknown field "${charId}.${p}".`);
              continue;
            }
            const errs = validateCharacterOverrideValue(p, phaseVal);
            if (errs.length > 0) {
              warnings.push(`Skipped invalid "${charId}.${p}": ${errs[0]}`);
              continue;
            }
            out[p] = phaseVal === null ? null : cloneValue(phaseVal);
          }
        } else {
          warnings.push(
            `Skipped invalid "${charId}.investmentModifiers.wEnginePhases": must be an object.`
          );
        }
      }
      if (Object.hasOwn(val, 'mindscapes')) {
        if (val.mindscapes === null) {
          out['investmentModifiers.mindscapes'] = null;
        } else if (isPlainRecord(val.mindscapes)) {
          for (const [tierKey, tierVal] of Object.entries(val.mindscapes)) {
            const p = `investmentModifiers.mindscapes.${tierKey}`;
            if (!isValidCharacterFieldPath(p)) {
              warnings.push(`Ignored unknown field "${charId}.${p}".`);
              continue;
            }
            const errs = validateCharacterOverrideValue(p, tierVal);
            if (errs.length > 0) {
              warnings.push(`Skipped invalid "${charId}.${p}": ${errs[0]}`);
              continue;
            }
            out[p] = tierVal === null ? null : cloneValue(tierVal);
          }
        } else {
          warnings.push(
            `Skipped invalid "${charId}.investmentModifiers.mindscapes": expected object.`
          );
        }
      }
      if (Object.hasOwn(val, 'potentials')) {
        if (val.potentials === null) {
          out['investmentModifiers.potentials'] = null;
        } else if (isPlainRecord(val.potentials)) {
          for (const [tierKey, tierVal] of Object.entries(val.potentials)) {
            const p = `investmentModifiers.potentials.${tierKey}`;
            if (!isValidCharacterFieldPath(p)) {
              warnings.push(`Ignored unknown field "${charId}.${p}".`);
              continue;
            }
            const errs = validateCharacterOverrideValue(p, tierVal);
            if (errs.length > 0) {
              warnings.push(`Skipped invalid "${charId}.${p}": ${errs[0]}`);
              continue;
            }
            out[p] = tierVal === null ? null : cloneValue(tierVal);
          }
        } else {
          warnings.push(
            `Skipped invalid "${charId}.investmentModifiers.potentials": expected object.`
          );
        }
      }
      continue;
    }

    if (!isValidCharacterFieldPath(key)) {
      warnings.push(`Ignored unknown field "${charId}.${key}".`);
      continue;
    }

    const errs = validateCharacterOverrideValue(key, val);
    if (errs.length > 0) {
      warnings.push(`Skipped invalid "${charId}.${key}": ${errs[0]}`);
      continue;
    }
    out[key] = val === null ? null : cloneValue(val);
  }

  return out;
}

/**
 * Safely parses and validates imported Lab Draft JSON (also accepting Maintainer Overrides JSON
 * and partial nested character objects). Never executes arbitrary code.
 */
export function parseLabDraftImportJson(
  rawText: string,
  charactersById: ReadonlyMap<string, Character>
): ParseLabDraftImportResult {
  const empty: ParseLabDraftImportResult = {
    draftPatches: {},
    calibrationOverrides: {},
    engineOverrides: {},
    tierListOverrides: {},
    appliedPatchCount: 0,
    appliedCalibrationCount: 0,
    appliedEngineCount: 0,
    appliedTierListCount: 0,
    warnings: [],
  };

  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ...empty, error: 'Paste Draft JSON or choose a .json file first.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      ...empty,
      error: `Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!isPlainRecord(parsed)) {
    return { ...empty, error: 'Draft JSON root must be a JSON object.' };
  }

  const warnings: string[] = [];
  const draftPatches: LabDraftCharacterPatches = {};
  const calibrationOverrides: CalibrationOverrides = {};
  const engineOverrides: EngineOverrides = {};
  let scenarioId: AbDiffScenarioId | undefined;

  if (typeof parsed.scenarioId === 'string') {
    if (AB_DIFF_SCENARIO_IDS.has(parsed.scenarioId as AbDiffScenarioId)) {
      scenarioId = parsed.scenarioId as AbDiffScenarioId;
    } else {
      warnings.push(`Ignored unknown scenarioId "${parsed.scenarioId}".`);
    }
  }

  const hasEnvelope =
    Object.hasOwn(parsed, 'draftCharacterPatches') ||
    Object.hasOwn(parsed, 'draftCalibrationOverrides') ||
    Object.hasOwn(parsed, 'draftEngineOverrides') ||
    Object.hasOwn(parsed, 'draftTierListOverrides') ||
    Object.hasOwn(parsed, 'overrides') ||
    Object.hasOwn(parsed, 'characters') ||
    Object.hasOwn(parsed, 'scenarioId');

  let rawCharMap: Record<string, unknown> | null = null;
  if (isPlainRecord(parsed.draftCharacterPatches)) {
    rawCharMap = parsed.draftCharacterPatches;
  } else if (
    isPlainRecord(parsed.overrides) &&
    isPlainRecord(parsed.overrides.characters)
  ) {
    rawCharMap = parsed.overrides.characters;
  } else if (isPlainRecord(parsed.characters)) {
    rawCharMap = parsed.characters;
  } else if (!hasEnvelope) {
    const keys = Object.keys(parsed);
    if (keys.some((k) => charactersById.has(k))) {
      rawCharMap = parsed;
    }
  }

  let appliedPatchCount = 0;
  if (rawCharMap) {
    for (const [charId, rawCharPatch] of Object.entries(rawCharMap)) {
      const baseChar = charactersById.get(charId);
      if (!baseChar) {
        warnings.push(`Ignored unknown character ID "${charId}".`);
        continue;
      }
      if (!isPlainRecord(rawCharPatch)) {
        warnings.push(`Ignored non-object patch for "${charId}".`);
        continue;
      }
      const normalized = flattenCharacterPatchObject(
        rawCharPatch,
        warnings,
        charId
      );
      let cleaned: LabDraftCharacterPatch = {};
      for (const [fieldPath, val] of Object.entries(normalized)) {
        const baseVal = getCharacterFieldValue(baseChar, fieldPath);
        const effVal = val === null && baseVal === undefined ? undefined : val;
        if (!areCharacterFieldValuesEqual(baseVal, effVal)) {
          cleaned = { ...cleaned, [fieldPath]: val };
        }
      }
      if (Object.keys(cleaned).length > 0) {
        draftPatches[charId] = cleaned;
        appliedPatchCount += Object.keys(cleaned).length;
      }
    }
  }

  let appliedCalibrationCount = 0;
  const rawCalib = parsed.draftCalibrationOverrides;
  if (isPlainRecord(rawCalib)) {
    for (const [statKey, rawMult] of Object.entries(rawCalib)) {
      if (!Object.hasOwn(STAT_CALIBRATIONS, statKey)) {
        warnings.push(`Ignored unknown calibration key "${statKey}".`);
        continue;
      }
      if (typeof rawMult !== 'number' || !Number.isFinite(rawMult)) {
        warnings.push(`Ignored non-numeric calibration value for "${statKey}".`);
        continue;
      }
      const typedKey = statKey as StatEffectKey;
      const defaultMult = STAT_CALIBRATIONS[typedKey].multiplier;
      if (Math.abs(rawMult - defaultMult) >= 1e-9) {
        calibrationOverrides[typedKey] = rawMult;
        appliedCalibrationCount += 1;
      }
    }
  }

  let appliedEngineCount = 0;
  const rawEngine = parsed.draftEngineOverrides;
  if (isPlainRecord(rawEngine)) {
    for (const [engKey, rawVal] of Object.entries(rawEngine)) {
      if (!Object.hasOwn(ENGINE_CONSTANT_SPECS, engKey)) {
        warnings.push(`Ignored unknown engine constant key "${engKey}".`);
        continue;
      }
      if (typeof rawVal !== 'number' || !Number.isFinite(rawVal)) {
        warnings.push(`Ignored non-numeric engine constant value for "${engKey}".`);
        continue;
      }
      const typedKey = engKey as EngineConstantKey;
      const defaultVal = ENGINE_CONSTANT_SPECS[typedKey].defaultValue;
      if (Math.abs(rawVal - defaultVal) >= 1e-9) {
        engineOverrides[typedKey] = rawVal;
        appliedEngineCount += 1;
      }
    }
  }

  const tierListOverrides = Object.hasOwn(parsed, 'draftTierListOverrides')
    ? sanitizeLabDraftTierListOverrides(parsed.draftTierListOverrides, warnings)
    : {};
  const appliedTierListCount = Object.keys(tierListOverrides).length;

  if (
    !hasEnvelope &&
    appliedPatchCount === 0 &&
    appliedCalibrationCount === 0 &&
    appliedEngineCount === 0 &&
    appliedTierListCount === 0 &&
    warnings.length === 0
  ) {
    return {
      ...empty,
      error:
        'Unrecognized Draft JSON structure. Expected draftCharacterPatches, draftCalibrationOverrides, draftEngineOverrides, draftTierListOverrides, or character IDs.',
    };
  }

  return {
    draftPatches,
    calibrationOverrides,
    engineOverrides,
    tierListOverrides,
    ...(scenarioId ? { scenarioId } : {}),
    appliedPatchCount,
    appliedCalibrationCount,
    appliedEngineCount,
    appliedTierListCount,
    warnings,
  };
}

export interface SandboxQuickPreset {
  readonly id: string;
  readonly label: string;
  readonly createBlock: () => EffectBlock;
}

export const SANDBOX_QUICK_PRESETS: readonly SandboxQuickPreset[] = [
  {
    id: 'quick-dmg-25',
    label: '+25% Squad DMG',
    createBlock: () => ({
      type: 'statEffect',
      id: `sandbox-quick-dmg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: 'Squad DMG +25%',
      scope: 'team',
      stat: 'dmgBonusPct',
      amount: 25,
    }),
  },
  {
    id: 'quick-cdmg-30',
    label: '+30% CRIT DMG',
    createBlock: () => ({
      type: 'statEffect',
      id: `sandbox-quick-cdmg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: 'Squad CRIT DMG +30%',
      scope: 'team',
      stat: 'critDmgPct',
      amount: 30,
    }),
  },
  {
    id: 'quick-def-20',
    label: '20% DEF Shred',
    createBlock: () => ({
      type: 'statEffect',
      id: `sandbox-quick-def-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: 'Enemy DEF -20%',
      scope: 'team',
      stat: 'defShredPct',
      amount: 20,
    }),
  },
  {
    id: 'quick-anom-25',
    label: '+25% Anomaly DMG',
    createBlock: () => ({
      type: 'statEffect',
      id: `sandbox-quick-anom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: 'Anomaly DMG +25%',
      scope: 'team',
      stat: 'anomalyDmgPct',
      amount: 25,
    }),
  },
] as const;
