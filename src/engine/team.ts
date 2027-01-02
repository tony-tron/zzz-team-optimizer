import {
  getDerivedDamageFocus,
  getEffectiveDamageBonusBenefit,
  type ActiveInvestmentEntry,
  type AgentInvestment,
  type AgentNumericField,
  type AgentPredicate,
  type AgentRank,
  type AnomalySubtype,
  type Attribute,
  type Character,
  type DynamicAttributeMode,
  type EffectBlock,
  type EngineOverrides,
  type InvestmentEntryKey,
  type InvestmentModifiers,
  type InvestmentTierModifier,
  type MindscapeLevel,
  type MindscapeTierKey,
  type PotentialLevel,
  type PotentialTierKey,
  type ResolvedAgentInvestment,
  type TeamAgentInvestmentEntryBreakdown,
  type WEngineBuildEaseLevel,
  type WEnginePhase,
  type WEngineRefinementEntryKey,
  type WEngineTierKey,
} from '@/types';
import {
  resolveEngineConstant,
  type CalibrationOverrides,
} from './calibration';
import { compileEffectBlocks } from './effectCompiler';
import {
  attributeListToBitmask,
  attributeStringToBit,
  compileFormula,
  type CompiledFormula,
  type PerCharRuntimeContext,
  type TeamRuntimeContext,
} from './expression/evaluator';

export type { ActiveInvestmentEntry };

function roundToCentValue(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function clampMindscapeLevel(
  raw: number | undefined,
  fallback: MindscapeLevel
): MindscapeLevel {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return fallback;
  }
  return Math.max(0, Math.min(6, Math.round(raw))) as MindscapeLevel;
}

export function clampWEnginePhase(
  raw: number | undefined,
  fallback: WEnginePhase
): WEnginePhase {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return fallback;
  }
  return Math.max(0, Math.min(5, Math.round(raw))) as WEnginePhase;
}

export function resolveWEnginePhase(
  raw: Pick<AgentInvestment, 'wEnginePhase' | 'hasSigWEngine'> | undefined,
  fallback: WEnginePhase
): WEnginePhase {
  if (typeof raw?.wEnginePhase === 'number' && Number.isFinite(raw.wEnginePhase)) {
    return clampWEnginePhase(raw.wEnginePhase, fallback);
  }
  if (typeof raw?.hasSigWEngine === 'boolean') {
    if (!raw.hasSigWEngine) return 0;
    return fallback >= 1 ? fallback : 1;
  }
  return fallback;
}

export function getWEnginePhaseModifierEntry(
  mods: InvestmentModifiers | undefined,
  phase: WEngineTierKey
): InvestmentTierModifier | EffectBlock[] | undefined {
  if (!mods) return undefined;
  if (phase === 1) {
    return mods.wEnginePhases?.[1] ?? mods.sigWEngine;
  }
  return mods.wEnginePhases?.[phase];
}

export function wEnginePhaseEntryKey(
  phase: WEngineTierKey
): 'sigWEngine' | WEngineRefinementEntryKey {
  return phase === 1
    ? 'sigWEngine'
    : (`W${phase}` as WEngineRefinementEntryKey);
}

function clampPotentialLevel(
  raw: number | undefined,
  fallback: PotentialLevel
): PotentialLevel {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return fallback;
  }
  return Math.max(0, Math.min(6, Math.round(raw))) as PotentialLevel;
}

function isNonEmptyInvestmentTier(
  entry?: InvestmentTierModifier | readonly EffectBlock[]
): boolean {
  if (!entry) return false;
  const norm = normalizeInvestmentTierModifier(entry);
  if (typeof norm.summary === 'string' && norm.summary.trim().length > 0) {
    return true;
  }
  if (
    typeof norm.baseStrengthDelta === 'number' &&
    Number.isFinite(norm.baseStrengthDelta) &&
    norm.baseStrengthDelta !== 0
  ) {
    return true;
  }
  if (norm.tagsToAdd && norm.tagsToAdd.length > 0) {
    return true;
  }
  if (norm.effects && norm.effects.length > 0) {
    return true;
  }
  return false;
}

export function hasAwakenedPotential(
  character: Pick<Character, 'investmentModifiers'>
): boolean {
  const potentials = character.investmentModifiers?.potentials;
  if (!potentials) return false;
  for (let p = 1; p <= 6; p++) {
    if (isNonEmptyInvestmentTier(potentials[p as PotentialTierKey])) {
      return true;
    }
  }
  return false;
}

export function defaultInvestmentForRank(
  rank: AgentRank
): ResolvedAgentInvestment {
  return rank === 'A'
    ? { mindscape: 6, wEnginePhase: 5, hasSigWEngine: true }
    : { mindscape: 0, wEnginePhase: 0, hasSigWEngine: false };
}

export function defaultInvestmentForCharacter(
  character: Pick<Character, 'rank' | 'investmentModifiers'>
): ResolvedAgentInvestment {
  const rankDefault = defaultInvestmentForRank(character.rank);
  const customBaseline = character.investmentModifiers?.baselineInvestment;
  const hasPot = hasAwakenedPotential(character);
  const wEnginePhase = customBaseline
    ? resolveWEnginePhase(customBaseline, rankDefault.wEnginePhase)
    : rankDefault.wEnginePhase;
  const base: ResolvedAgentInvestment = customBaseline
    ? {
        mindscape: clampMindscapeLevel(
          customBaseline.mindscape,
          rankDefault.mindscape
        ),
        wEnginePhase,
        hasSigWEngine: wEnginePhase >= 1,
      }
    : { ...rankDefault };
  if (hasPot) {
    base.potential = clampPotentialLevel(customBaseline?.potential, 6);
  }
  return base;
}

export function isFreeInvestmentCharacter(
  character: Pick<Character, 'rank' | 'investmentModifiers'>
): boolean {
  const mods = character.investmentModifiers;
  if (!mods) return false;
  if (mods.isFreeInvestment === true) return true;
  const baseline = defaultInvestmentForCharacter(character);
  return (
    character.rank === 'S' &&
    baseline.mindscape === 6 &&
    baseline.hasSigWEngine === true
  );
}

export function isStandardSRankBaseline(
  character: Pick<Character, 'rank' | 'investmentModifiers'>
): boolean {
  if (character.rank !== 'S' || isFreeInvestmentCharacter(character)) {
    return false;
  }
  const baseline = defaultInvestmentForCharacter(character);
  return baseline.mindscape > 0 && baseline.mindscape < 6;
}

export function getEffectiveAgentInvestment(
  character: Pick<Character, 'id' | 'rank' | 'investmentModifiers'>,
  investments?: Readonly<Record<string, AgentInvestment>>,
  applyInvestments = true
): ResolvedAgentInvestment {
  const baseline = defaultInvestmentForCharacter(character);
  if (!applyInvestments) {
    return baseline;
  }
  const raw = investments?.[character.id];
  const wEnginePhase = resolveWEnginePhase(raw, baseline.wEnginePhase);
  const resolved: ResolvedAgentInvestment = {
    mindscape: clampMindscapeLevel(raw?.mindscape, baseline.mindscape),
    wEnginePhase,
    hasSigWEngine: wEnginePhase >= 1,
  };
  if (baseline.potential !== undefined) {
    resolved.potential = clampPotentialLevel(raw?.potential, baseline.potential);
  }
  return resolved;
}

/**
 * Formats a concise human-readable investment summary relative to character/rank baseline:
 * - S-Rank (M0 W0 baseline): "M0 Baseline", "M1", "M1–M2", "W1", "W1–W5", "M1–M2 + W1–W5"
 * - A-Rank / Free S-Rank (M6 W5 baseline): "M6W5 Baseline", "Missing W5", "Missing W2–W5", "Missing M6 + Missing W1–W5"
 * - Awakened Potential (free P6 baseline): "Missing P6", "Missing P4–P6", "M1–M2 + W1 + Missing P4–P6"
 */
export function formatInvestmentSummaryLabel(
  rank: AgentRank,
  effective: Omit<ResolvedAgentInvestment, 'wEnginePhase'> & { wEnginePhase?: WEnginePhase },
  baseline?: Omit<ResolvedAgentInvestment, 'wEnginePhase'> & { wEnginePhase?: WEnginePhase }
): string {
  const rankDefault = defaultInvestmentForRank(rank);
  const baseWPhase = baseline
    ? resolveWEnginePhase(baseline, rank === 'S' ? 0 : rankDefault.wEnginePhase)
    : rankDefault.wEnginePhase;
  const effWPhase = resolveWEnginePhase(effective, baseWPhase);
  const base: ResolvedAgentInvestment = {
    mindscape: baseline?.mindscape ?? rankDefault.mindscape,
    wEnginePhase: baseWPhase,
    hasSigWEngine: baseWPhase >= 1,
    ...(baseline?.potential !== undefined ? { potential: baseline.potential } : {}),
  };

  const parts: string[] = [];

  if (effective.mindscape < base.mindscape) {
    const start = effective.mindscape + 1;
    parts.push(
      start === base.mindscape
        ? `Missing M${base.mindscape}`
        : `Missing M${start}–M${base.mindscape}`
    );
  } else if (effective.mindscape > base.mindscape) {
    const start = base.mindscape + 1;
    parts.push(
      start === effective.mindscape
        ? `M${effective.mindscape}`
        : `M${start}–M${effective.mindscape}`
    );
  }

  if (effWPhase > base.wEnginePhase) {
    const start = base.wEnginePhase + 1;
    parts.push(start === effWPhase ? `W${effWPhase}` : `W${start}–W${effWPhase}`);
  } else if (effWPhase < base.wEnginePhase) {
    const start = effWPhase + 1;
    parts.push(
      start === base.wEnginePhase
        ? `Missing W${base.wEnginePhase}`
        : `Missing W${start}–W${base.wEnginePhase}`
    );
  }

  if (base.potential !== undefined && effective.potential !== undefined) {
    if (effective.potential < base.potential) {
      const start = effective.potential + 1;
      parts.push(
        start === base.potential
          ? `Missing P${base.potential}`
          : `Missing P${start}–P${base.potential}`
      );
    } else if (effective.potential > base.potential) {
      const start = base.potential + 1;
      parts.push(
        start === effective.potential
          ? `P${effective.potential}`
          : `P${start}–P${effective.potential}`
      );
    }
  }

  if (parts.length === 0) {
    const potSuffix = base.potential !== undefined ? `P${base.potential}` : '';
    const wSuffix = base.wEnginePhase > 0 ? `W${base.wEnginePhase}` : '';
    return `M${base.mindscape}${wSuffix}${potSuffix} Baseline`;
  }
  return parts.join(' + ');
}

export function normalizeInvestmentTierModifier(
  entry?: InvestmentTierModifier | readonly EffectBlock[]
): InvestmentTierModifier {
  if (!entry) return {};
  if (Array.isArray(entry)) {
    return { effects: entry as EffectBlock[] };
  }
  return entry as InvestmentTierModifier;
}

export interface SigWEngineBuildEaseInfo {
  level: WEngineBuildEaseLevel;
  label: string;
  note: string;
}

export function getSigWEngineBuildEase(
  character: Pick<Character, 'investmentModifiers'>
): SigWEngineBuildEaseInfo | null {
  const mod = normalizeInvestmentTierModifier(
    getWEnginePhaseModifierEntry(character.investmentModifiers, 1)
  );
  if (mod.buildEase !== 'high' && mod.buildEase !== 'moderate') {
    return null;
  }
  const trimmedNote = mod.buildEaseNote?.trim();
  return {
    level: mod.buildEase,
    label: mod.buildEase === 'high' ? 'High Build Ease' : 'Eases Build',
    note:
      trimmedNote ||
      (mod.buildEase === 'high'
        ? 'Significantly reduces Drive Disc substat/cap requirements'
        : 'Eases Drive Disc substat tuning'),
  };
}

export interface ResolvedActiveInvestment {
  rank: AgentRank;
  baseline: ResolvedAgentInvestment;
  effective: ResolvedAgentInvestment;
  /** Net signed baseStrengthDelta (positive bonuses minus missing baseline tiers). */
  baseStrengthDelta: number;
  /** Sum of baseStrengthDelta from positive-sign tiers (above baseline). */
  positiveBaseStrengthDelta: number;
  /** Positive magnitude of baseStrengthDelta from missing baseline tiers (subtracted from baseline). */
  missingBaseStrengthDelta: number;
  /** Tags added ONLY by positive-sign active tiers (never by missing baseline tiers). */
  tagsToAdd: string[];
  /** Positive-sign EffectBlocks (above character baseline). */
  effects: EffectBlock[];
  /** EffectBlocks from missing baseline tiers (evaluated with sign -1). */
  missingEffects: EffectBlock[];
  activeEntries: ActiveInvestmentEntry[];
  hasActiveEffects: boolean;
}

export function resolveActiveInvestmentModifiers(
  character: Character,
  investment?: AgentInvestment,
  applyInvestments = true
): ResolvedActiveInvestment {
  const baseline = defaultInvestmentForCharacter(character);
  const wEnginePhase = applyInvestments
    ? resolveWEnginePhase(investment, baseline.wEnginePhase)
    : baseline.wEnginePhase;
  const effective: ResolvedAgentInvestment = applyInvestments
    ? {
        mindscape: clampMindscapeLevel(investment?.mindscape, baseline.mindscape),
        wEnginePhase,
        hasSigWEngine: wEnginePhase >= 1,
        ...(baseline.potential !== undefined
          ? {
              potential: clampPotentialLevel(
                investment?.potential,
                baseline.potential
              ),
            }
          : {}),
      }
    : { ...baseline };

  if (!applyInvestments || !character.investmentModifiers) {
    return {
      rank: character.rank,
      baseline,
      effective,
      baseStrengthDelta: 0,
      positiveBaseStrengthDelta: 0,
      missingBaseStrengthDelta: 0,
      tagsToAdd: [],
      effects: [],
      missingEffects: [],
      activeEntries: [],
      hasActiveEffects: false,
    };
  }

  const mods = character.investmentModifiers;
  const activeEntries: ActiveInvestmentEntry[] = [];
  let positiveBaseStrengthDelta = 0;
  let missingBaseStrengthDelta = 0;
  const tagsToAdd: string[] = [];
  const effects: EffectBlock[] = [];
  const missingEffects: EffectBlock[] = [];

  if (mods.mindscapes) {
    if (effective.mindscape > baseline.mindscape) {
      // Unlocked Mindscapes above baseline stack positively (+1).
      for (let m = baseline.mindscape + 1; m <= effective.mindscape; m++) {
        const tierKey = m as MindscapeTierKey;
        const rawEntry = mods.mindscapes[tierKey];
        if (!rawEntry) continue;
        const norm = normalizeInvestmentTierModifier(rawEntry);
        activeEntries.push({
          key: tierKey,
          label: `M${m}`,
          sign: 1,
          mode: 'bonus',
          modifier: norm,
        });
        if (
          typeof norm.baseStrengthDelta === 'number' &&
          Number.isFinite(norm.baseStrengthDelta)
        ) {
          positiveBaseStrengthDelta += norm.baseStrengthDelta;
        }
        if (norm.tagsToAdd) {
          for (const t of norm.tagsToAdd) {
            if (t && !tagsToAdd.includes(t)) tagsToAdd.push(t);
          }
        }
        if (norm.effects) {
          effects.push(...norm.effects);
        }
      }
    } else if (effective.mindscape < baseline.mindscape) {
      // Missing Mindscapes below baseline are subtracted (-1); never inject tagsToAdd.
      for (let m = effective.mindscape + 1; m <= baseline.mindscape; m++) {
        const tierKey = m as MindscapeTierKey;
        const rawEntry = mods.mindscapes[tierKey];
        if (!rawEntry) continue;
        const norm = normalizeInvestmentTierModifier(rawEntry);
        activeEntries.push({
          key: tierKey,
          label: `Missing M${m}`,
          sign: -1,
          mode: 'missing-penalty',
          modifier: norm,
        });
        if (
          typeof norm.baseStrengthDelta === 'number' &&
          Number.isFinite(norm.baseStrengthDelta)
        ) {
          missingBaseStrengthDelta += norm.baseStrengthDelta;
        }
        if (norm.effects) {
          missingEffects.push(...norm.effects);
        }
      }
    }
  }

  // Signature W-Engine Overclock W1..W5 compares effective.wEnginePhase against baseline.wEnginePhase.
  if (effective.wEnginePhase > baseline.wEnginePhase) {
    for (let w = baseline.wEnginePhase + 1; w <= effective.wEnginePhase; w++) {
      const phaseKey = w as WEngineTierKey;
      const rawEntry = getWEnginePhaseModifierEntry(mods, phaseKey);
      if (!rawEntry) continue;
      const norm = normalizeInvestmentTierModifier(rawEntry);
      activeEntries.push({
        key: wEnginePhaseEntryKey(phaseKey),
        label:
          phaseKey === 1 && mods.sigWEngineName
            ? `W1 (${mods.sigWEngineName})`
            : `W${phaseKey}`,
        sign: 1,
        mode: 'bonus',
        modifier: norm,
      });
      if (
        typeof norm.baseStrengthDelta === 'number' &&
        Number.isFinite(norm.baseStrengthDelta)
      ) {
        positiveBaseStrengthDelta += norm.baseStrengthDelta;
      }
      if (norm.tagsToAdd) {
        for (const t of norm.tagsToAdd) {
          if (t && !tagsToAdd.includes(t)) tagsToAdd.push(t);
        }
      }
      if (norm.effects) {
        effects.push(...norm.effects);
      }
    }
  } else if (effective.wEnginePhase < baseline.wEnginePhase) {
    // Missing W-Engine phases below baseline (e.g. A-rank / Pyrois below W5): subtract without injecting tagsToAdd.
    for (let w = effective.wEnginePhase + 1; w <= baseline.wEnginePhase; w++) {
      const phaseKey = w as WEngineTierKey;
      const rawEntry = getWEnginePhaseModifierEntry(mods, phaseKey);
      if (!rawEntry) continue;
      const norm = normalizeInvestmentTierModifier(rawEntry);
      activeEntries.push({
        key: wEnginePhaseEntryKey(phaseKey),
        label:
          phaseKey === 1 && mods.sigWEngineName
            ? `Missing W1 (${mods.sigWEngineName})`
            : `Missing W${phaseKey}`,
        sign: -1,
        mode: 'missing-penalty',
        modifier: norm,
      });
      if (
        typeof norm.baseStrengthDelta === 'number' &&
        Number.isFinite(norm.baseStrengthDelta)
      ) {
        missingBaseStrengthDelta += norm.baseStrengthDelta;
      }
      if (norm.effects) {
        missingEffects.push(...norm.effects);
      }
    }
  }

  // Awakened Potential (free P6 = 0.00 baseline; P0..P5 subtract missing tiers without injecting tagsToAdd).
  if (
    mods.potentials &&
    baseline.potential !== undefined &&
    effective.potential !== undefined
  ) {
    if (effective.potential < baseline.potential) {
      for (let p = effective.potential + 1; p <= baseline.potential; p++) {
        const tierKey = p as PotentialTierKey;
        const rawEntry = mods.potentials[tierKey];
        if (!rawEntry) continue;
        const norm = normalizeInvestmentTierModifier(rawEntry);
        activeEntries.push({
          key: `P${tierKey}`,
          label: `P${p}`,
          sign: -1,
          mode: 'missing-penalty',
          modifier: norm,
        });
        if (
          typeof norm.baseStrengthDelta === 'number' &&
          Number.isFinite(norm.baseStrengthDelta)
        ) {
          missingBaseStrengthDelta += norm.baseStrengthDelta;
        }
        if (norm.effects) {
          missingEffects.push(...norm.effects);
        }
      }
    } else if (effective.potential > baseline.potential) {
      for (let p = baseline.potential + 1; p <= effective.potential; p++) {
        const tierKey = p as PotentialTierKey;
        const rawEntry = mods.potentials[tierKey];
        if (!rawEntry) continue;
        const norm = normalizeInvestmentTierModifier(rawEntry);
        activeEntries.push({
          key: `P${tierKey}`,
          label: `P${p}`,
          sign: 1,
          mode: 'bonus',
          modifier: norm,
        });
        if (
          typeof norm.baseStrengthDelta === 'number' &&
          Number.isFinite(norm.baseStrengthDelta)
        ) {
          positiveBaseStrengthDelta += norm.baseStrengthDelta;
        }
        if (norm.tagsToAdd) {
          for (const t of norm.tagsToAdd) {
            if (t && !tagsToAdd.includes(t)) tagsToAdd.push(t);
          }
        }
        if (norm.effects) {
          effects.push(...norm.effects);
        }
      }
    }
  }

  const rawNetBase = positiveBaseStrengthDelta - missingBaseStrengthDelta;
  const baseStrengthDelta = Object.is(rawNetBase, -0) ? 0 : rawNetBase;
  const hasActiveEffects =
    positiveBaseStrengthDelta !== 0 ||
    missingBaseStrengthDelta !== 0 ||
    tagsToAdd.length > 0 ||
    effects.length > 0 ||
    missingEffects.length > 0;

  return {
    rank: character.rank,
    baseline,
    effective,
    baseStrengthDelta,
    positiveBaseStrengthDelta,
    missingBaseStrengthDelta,
    tagsToAdd,
    effects,
    missingEffects,
    activeEntries,
    hasActiveEffects,
  };
}

export interface FormulaCacheContext {
  perCharValCache: Map<string, Float64Array>;
  maxCharValCache: Map<string, Float64Array>;
}

export function createFormulaCacheContext(): FormulaCacheContext {
  return {
    perCharValCache: new Map(),
    maxCharValCache: new Map(),
  };
}

export function clearFormulaCacheContext(ctx: FormulaCacheContext): void {
  ctx.perCharValCache.clear();
  ctx.maxCharValCache.clear();
}

interface DynamicAttributeTargetShare {
  readonly attribute: Attribute;
  readonly subtype?: AnomalySubtype;
  readonly ratio: number;
}

export interface CharRuntimeParams extends PerCharRuntimeContext {
  readonly character: Character;
  readonly effectiveCharacter: Character;
  readonly effectiveTags: readonly string[];
  readonly _cid: number;
  readonly _cloned: boolean;
  readonly _isDynamicChar: boolean;
  readonly anomalySubtype?: AnomalySubtype;
  readonly dynamicAttributeMode?: DynamicAttributeMode;
  readonly ignoreStunWindowForMultiplier: boolean;
  readonly _polarDisorder: number;
  readonly _attrLower: string;
  readonly _attrBit: number;
  readonly _isLumiflux: boolean;
  readonly hasActiveInvestment: boolean;
  readonly resolvedInvestment: ResolvedActiveInvestment;
  _dynamicTargetShares?: DynamicAttributeTargetShare[];

  // Mutable copies needed for DamageCrowding / Sunna / Yuzuha cloning
  physical: number;
  ether: number;
  fire: number;
  ice: number;
  electric: number;
  wind: number;
  lumiflux: number;

  physicalAnomalyBuildup: number;
  honedEdgeAnomalyBuildup: number;
  etherAnomalyBuildup: number;
  auricInkAnomalyBuildup: number;
  fireAnomalyBuildup: number;
  iceAnomalyBuildup: number;
  frostAnomalyBuildup: number;
  electricAnomalyBuildup: number;
  windAnomalyBuildup: number;
  lumifluxAnomalyBuildup: number;

  damageFocus: number;
  offFieldDamage: number;
  onFieldDamage: number;
  physicalDamage: number;
  etherDamage: number;
  fireDamage: number;
  iceDamage: number;
  electricDamage: number;
  windDamage: number;
  lumifluxDamage: number;
  sheerDamage: number;
  basicAttack: number;
  dashAttack: number;
  dodgeCounter: number;
  assistFollowup: number;
  specialAttack: number;
  exSpecialAttack: number;
  chainAttack: number;
  ultimate: number;

  anomalyDamage: number;
  physicalAnomalyDamage: number;
  etherAnomalyDamage: number;
  fireAnomalyDamage: number;
  iceAnomalyDamage: number;
  electricAnomalyDamage: number;
  windAnomalyDamage: number;
  lumifluxAnomalyDamage: number;

  aftershockDamage: number;
  abloomDamage: number;

  hpBenefit: number;
  atkBenefit: number;
  defBenefit: number;
  resShredBenefit: number;
  defShredBenefit: number;
  damageBonusBenefit: number;
  lacerationDamageBonusBenefit: number;
  sharpDamageBonusBenefit: number;
  critRateBenefit: number;
  critDamageBenefit: number;

  readonly evalSynergyBonus: (team: TeamRuntimeContext) => number;
  readonly evalTeamSynergy: (team: TeamRuntimeContext) => number;
  readonly evalInvestment: (team: TeamRuntimeContext) => number;
  readonly evalInvestmentEntries: (
    team: TeamRuntimeContext
  ) => TeamAgentInvestmentEntryBreakdown[];
}

export interface BuildCharRuntimeParamsOptions {
  investment?: AgentInvestment;
  applyInvestments?: boolean;
  calibrationOverrides?: CalibrationOverrides;
  engineOverrides?: EngineOverrides;
}

export function buildCharRuntimeParams(
  character: Character,
  cid: number,
  options?: BuildCharRuntimeParamsOptions
): CharRuntimeParams {
  const specialty = character.specialty;
  const attribute = character.attribute;
  const assistType = character.assistType;
  const anomalyBuildup = Number(character.anomalyBuildup || 0);
  const fieldTime = Number(character.fieldTime || 0);
  const damageFocus = getDerivedDamageFocus(character.damageBreakdown);
  const anomalyDamage = Number(character.damageBreakdown.anomalyDamage || 0);
  const aftershockFocus = Number(character.focus.aftershock || 0);
  const abloomFocus = Number(character.focus.abloom || 0);
  const stunBuildup = Number(character.stunBuildup || 0);

  const resolvedInvestment = resolveActiveInvestmentModifiers(
    character,
    options?.investment,
    options?.applyInvestments ?? true
  );
  const effectiveTags =
    resolvedInvestment.tagsToAdd.length > 0
      ? Array.from(new Set([...character.tags, ...resolvedInvestment.tagsToAdd]))
      : character.tags;
  const effectiveCharacter =
    resolvedInvestment.tagsToAdd.length > 0
      ? { ...character, tags: effectiveTags }
      : character;

  const tagsStr = effectiveTags.join(',');
  const attrLower = String(attribute).toLowerCase();
  const subtype = character.traits?.anomalySubtype;
  const damageBonusBenefit = getEffectiveDamageBonusBenefit(character);
  const isArmorer = specialty === 'Armorer' ? 1 : 0;
  const lacerationMultiplier = resolveEngineConstant(
    'lacerationMultiplier',
    options?.engineOverrides
  );
  const sharpMultiplier = resolveEngineConstant(
    'sharpMultiplier',
    options?.engineOverrides
  );

  const compileOpts = {
    selfCharacterName: character.name,
    calibrationOverrides: options?.calibrationOverrides,
  };
  const evalSynergyBonus = compileEffectBlocks(character.synergyBonus, compileOpts);
  const evalTeamSynergy = compileEffectBlocks(character.teamSynergy, compileOpts);

  const hasActiveInvestment =
    resolvedInvestment.baseStrengthDelta !== 0 ||
    resolvedInvestment.effects.length > 0 ||
    resolvedInvestment.missingEffects.length > 0;
  const evalPositiveBlocks =
    resolvedInvestment.effects.length > 0
      ? compileEffectBlocks(resolvedInvestment.effects, compileOpts)
      : null;
  const evalMissingBlocks =
    resolvedInvestment.missingEffects.length > 0
      ? compileEffectBlocks(resolvedInvestment.missingEffects, compileOpts)
      : null;
  const invBaseDelta = resolvedInvestment.baseStrengthDelta;
  const evalInvestment = hasActiveInvestment
    ? (team: TeamRuntimeContext): number =>
        invBaseDelta +
        (evalPositiveBlocks ? evalPositiveBlocks(team) : 0) -
        (evalMissingBlocks ? evalMissingBlocks(team) : 0)
    : (): number => 0;

  let compiledEntryEvaluators: Array<{
    entry: ActiveInvestmentEntry;
    baseDelta: number;
    evalEffects: ((team: TeamRuntimeContext) => number) | null;
  }> | null = null;
  const evalInvestmentEntries = (
    team: TeamRuntimeContext
  ): TeamAgentInvestmentEntryBreakdown[] => {
    if (resolvedInvestment.activeEntries.length === 0) return [];
    if (!compiledEntryEvaluators) {
      compiledEntryEvaluators = resolvedInvestment.activeEntries.map((entry) => ({
        entry,
        baseDelta:
          typeof entry.modifier.baseStrengthDelta === 'number' &&
          Number.isFinite(entry.modifier.baseStrengthDelta)
            ? entry.modifier.baseStrengthDelta
            : 0,
        evalEffects:
          entry.modifier.effects && entry.modifier.effects.length > 0
            ? compileEffectBlocks(entry.modifier.effects, compileOpts)
            : null,
      }));
    }
    return compiledEntryEvaluators.map(({ entry, baseDelta, evalEffects }) => {
      const raw = baseDelta + (evalEffects ? evalEffects(team) : 0);
      return {
        key: entry.key,
        label: entry.label,
        sign: entry.sign,
        mode: entry.mode,
        delta: roundToCentValue(entry.sign * raw),
        ...(entry.modifier.summary ? { summary: entry.modifier.summary } : {}),
      };
    });
  };

  return {
    character,
    effectiveCharacter,
    effectiveTags,
    _cid: cid,
    _cloned: false,
    _isDynamicChar:
      character.traits?.dynamicAttributeMode === 'sunna' ||
      character.traits?.dynamicAttributeMode === 'yuzuha',
    anomalySubtype: subtype,
    dynamicAttributeMode: character.traits?.dynamicAttributeMode,
    ignoreStunWindowForMultiplier:
      character.traits?.ignoreStunWindowForMultiplier === true,
    _polarDisorder: effectiveTags.some((t) => t.includes('PolarDisorder'))
      ? 1
      : 0,
    _attrLower: attrLower,
    _attrBit: attributeStringToBit(attrLower),
    _isLumiflux: attrLower === 'lumiflux',
    hasActiveInvestment,
    resolvedInvestment,

    name: character.name,
    specialty,
    support: specialty === 'Support' ? 1 : 0,
    stun: specialty === 'Stun' ? 1 : 0,
    attack: specialty === 'Attack' ? 1 : 0,
    anomaly: specialty === 'Anomaly' ? 1 : 0,
    defense: specialty === 'Defense' ? 1 : 0,
    rupture: specialty === 'Rupture' ? 1 : 0,
    armorer: isArmorer,

    attribute,
    physical: attribute === 'Physical' ? 1 : 0,
    ether: attribute === 'Ether' ? 1 : 0,
    fire: attribute === 'Fire' ? 1 : 0,
    ice: attribute === 'Ice' ? 1 : 0,
    electric: attribute === 'Electric' ? 1 : 0,
    wind: attribute === 'Wind' ? 1 : 0,
    lumiflux: attribute === 'Lumiflux' ? 1 : 0,

    defensiveAssist: assistType === 'Defensive' ? 1 : 0,
    evasiveAssist: assistType === 'Evasive' ? 1 : 0,
    tags: tagsStr,

    fieldTime,
    stunBuildup,
    stunExtension: Number(character.stunExtension || 0),

    anomalyBuildup,
    physicalAnomalyBuildup:
      attribute === 'Physical' && subtype !== 'honedEdge' ? anomalyBuildup : 0,
    honedEdgeAnomalyBuildup: subtype === 'honedEdge' ? anomalyBuildup : 0,
    etherAnomalyBuildup:
      attribute === 'Ether' && subtype !== 'auricInk' ? anomalyBuildup : 0,
    auricInkAnomalyBuildup: subtype === 'auricInk' ? anomalyBuildup : 0,
    fireAnomalyBuildup:
      attribute === 'Fire' || subtype === 'genesisFlare' ? anomalyBuildup : 0,
    iceAnomalyBuildup:
      attribute === 'Ice' && subtype !== 'frost' ? anomalyBuildup : 0,
    frostAnomalyBuildup: subtype === 'frost' ? anomalyBuildup : 0,
    electricAnomalyBuildup: attribute === 'Electric' ? anomalyBuildup : 0,
    windAnomalyBuildup: attribute === 'Wind' ? anomalyBuildup : 0,
    lumifluxAnomalyBuildup: attribute === 'Lumiflux' ? anomalyBuildup : 0,

    damageFocus,
    offFieldDamage: fieldTime <= 0 ? damageFocus : 0,
    onFieldDamage: fieldTime > 0 ? damageFocus : 0,
    physicalDamage: attribute === 'Physical' ? damageFocus : 0,
    etherDamage: attribute === 'Ether' ? damageFocus : 0,
    fireDamage: attribute === 'Fire' ? damageFocus : 0,
    iceDamage: attribute === 'Ice' ? damageFocus : 0,
    electricDamage: attribute === 'Electric' ? damageFocus : 0,
    windDamage: attribute === 'Wind' ? damageFocus : 0,
    lumifluxDamage: attribute === 'Lumiflux' ? damageFocus : 0,
    sheerDamage: specialty === 'Rupture' ? damageFocus : 0,
    basicAttack: Number(character.damageBreakdown.basicAttack || 0),
    dashAttack: Number(character.damageBreakdown.dashAttack || 0),
    dodgeCounter: Number(character.damageBreakdown.dodgeCounter || 0),
    assistFollowup: Number(character.damageBreakdown.assistFollowup || 0),
    specialAttack: Number(character.damageBreakdown.specialAttack || 0),
    exSpecialAttack: Number(character.damageBreakdown.exSpecialAttack || 0),
    chainAttack: Number(character.damageBreakdown.chainAttack || 0),
    ultimate: Number(character.damageBreakdown.ultimate || 0),

    anomalyDamage,
    physicalAnomalyDamage: attribute === 'Physical' ? anomalyDamage : 0,
    etherAnomalyDamage: attribute === 'Ether' ? anomalyDamage : 0,
    fireAnomalyDamage: attribute === 'Fire' ? anomalyDamage : 0,
    iceAnomalyDamage: attribute === 'Ice' ? anomalyDamage : 0,
    electricAnomalyDamage: attribute === 'Electric' ? anomalyDamage : 0,
    windAnomalyDamage: attribute === 'Wind' ? anomalyDamage : 0,
    lumifluxAnomalyDamage: attribute === 'Lumiflux' ? anomalyDamage : 0,

    shieldFocus: Number(character.focus.shield || 0),
    healingFocus: Number(character.focus.healing || 0),
    quickAssistFocus: Number(character.focus.quickAssist || 0),

    chainFocus: Number(character.focus.chain || 0),
    chainEnablement: Number(character.focus.chainEnablement || 0),
    aftershockFocus,
    aftershockDamage: (aftershockFocus * damageFocus) / 2,
    exSpecialFocus: Number(character.focus.exSpecial || 0),
    exSpecialBuffUptime(uptimeSeconds: number) {
      return Math.min(1, (this.exSpecialFocus * uptimeSeconds) / 10);
    },
    energyRegenBenefit: Number(character.benefits.energyRegen || 0),
    sharpnessRegenBenefit: Number(character.benefits.sharpnessRegen || 0),
    ultimateFocus: Number(character.focus.ultimate || 0),
    ultimateBuffUptime(uptimeSeconds: number) {
      return Math.min(1, (this.ultimateFocus * uptimeSeconds) / 60);
    },
    ultimateEnablement: Number(character.focus.ultimateEnablement || 0),

    hpBenefit: Number(character.benefits.hp || 0),
    atkBenefit: Number(character.benefits.atk || 0),
    defBenefit: Number(character.benefits.def || 0),
    resShredBenefit: Number(character.benefits.resShred || 0),
    defShredBenefit: Number(character.benefits.defShred || 0),
    damageBonusBenefit,
    lacerationDamageBonusBenefit:
      isArmorer * damageBonusBenefit * lacerationMultiplier,
    sharpDamageBonusBenefit: isArmorer * damageBonusBenefit * sharpMultiplier,
    impactBenefit: Number(character.benefits.impact || 0),
    critRateBenefit: Number(character.benefits.critRate || 0),
    critDamageBenefit: Number(character.benefits.critDamage || 0),
    critRateFocus: Number(character.focus.critRate || 0),
    etherVeilFocus: Number(character.focus.etherVeil || 0),
    abloomFocus,
    abloomDamage: abloomFocus * damageFocus,
    teamSheerForce: Number(character.focus.teamSheerForce || 0),
    gashBuildup: Number(character.focus.gashBuildup || 0),

    evalSynergyBonus,
    evalTeamSynergy,
    evalInvestment,
    evalInvestmentEntries,
  };
}

function cloneCharRuntimeParams(p: CharRuntimeParams): CharRuntimeParams {
  if (p._cloned) return p;
  return { ...p, _cloned: true };
}

export function applyDamageCrowding(
  charParams: CharRuntimeParams,
  factor: number
): CharRuntimeParams {
  if (factor >= 1 || charParams.onFieldDamage <= 0) {
    return charParams;
  }

  const p = cloneCharRuntimeParams(charParams);

  p.damageFocus *= factor;
  p.onFieldDamage *= factor;
  p.physicalDamage *= factor;
  p.etherDamage *= factor;
  p.fireDamage *= factor;
  p.iceDamage *= factor;
  p.electricDamage *= factor;
  p.windDamage *= factor;
  p.lumifluxDamage *= factor;
  p.sheerDamage *= factor;

  p.basicAttack *= factor;
  p.dashAttack *= factor;
  p.dodgeCounter *= factor;
  p.assistFollowup *= factor;
  p.specialAttack *= factor;
  p.exSpecialAttack *= factor;
  p.chainAttack *= factor;
  p.ultimate *= factor;

  p.anomalyDamage *= factor;
  p.physicalAnomalyDamage *= factor;
  p.etherAnomalyDamage *= factor;
  p.fireAnomalyDamage *= factor;
  p.iceAnomalyDamage *= factor;
  p.electricAnomalyDamage *= factor;
  p.windAnomalyDamage *= factor;
  p.lumifluxAnomalyDamage *= factor;

  p.aftershockDamage *= factor;
  p.abloomDamage *= factor;

  p.hpBenefit *= factor;
  p.atkBenefit *= factor;
  p.defBenefit *= factor;
  p.resShredBenefit *= factor;
  p.defShredBenefit *= factor;
  p.damageBonusBenefit *= factor;
  p.lacerationDamageBonusBenefit *= factor;
  p.sharpDamageBonusBenefit *= factor;
  p.critRateBenefit *= factor;
  p.critDamageBenefit *= factor;

  return p;
}

export function evalElementalMaskDirect(
  p1: CharRuntimeParams,
  p2: CharRuntimeParams,
  p3: CharRuntimeParams,
  f1: number,
  f2: number,
  f3: number,
  attrMask: number,
  isNerf: boolean,
  dmgRatio: number,
  elementalModWeight: number
): number {
  if (attrMask === 0) return 0;

  const c1 = (attrMask & p1._attrBit) !== 0;
  const c2 = (attrMask & p2._attrBit) !== 0;
  const c3 = (attrMask & p3._attrBit) !== 0;

  const m1 = isNerf
    ? c1 && (!p1._isLumiflux || (c2 && c3))
    : c1 || (p1._isLumiflux && (c2 || c3));
  const m2 = isNerf
    ? c2 && (!p2._isLumiflux || (c1 && c3))
    : c2 || (p2._isLumiflux && (c1 || c3));
  const m3 = isNerf
    ? c3 && (!p3._isLumiflux || (c1 && c2))
    : c3 || (p3._isLumiflux && (c1 || c2));

  if (!m1 && !m2 && !m3) return 0;

  let dmgSum = 0;
  let offStun = 0;
  let onStun = 0;
  let ftStun = 0;
  let offAnom = 0;
  let onAnom = 0;
  let ftAnom = 0;

  if (m1) {
    dmgSum += p1.damageFocus * f1;
    if (p1.fieldTime > 0) {
      if (p1.stunBuildup > 0) {
        onStun += p1.stunBuildup;
        ftStun += p1.fieldTime;
      }
      if (p1.anomalyBuildup > 0) {
        onAnom += p1.anomalyBuildup;
        ftAnom += p1.fieldTime;
      }
    } else {
      offStun += p1.stunBuildup;
      offAnom += p1.anomalyBuildup;
    }
  }
  if (m2) {
    dmgSum += p2.damageFocus * f2;
    if (p2.fieldTime > 0) {
      if (p2.stunBuildup > 0) {
        onStun += p2.stunBuildup;
        ftStun += p2.fieldTime;
      }
      if (p2.anomalyBuildup > 0) {
        onAnom += p2.anomalyBuildup;
        ftAnom += p2.fieldTime;
      }
    } else {
      offStun += p2.stunBuildup;
      offAnom += p2.anomalyBuildup;
    }
  }
  if (m3) {
    dmgSum += p3.damageFocus * f3;
    if (p3.fieldTime > 0) {
      if (p3.stunBuildup > 0) {
        onStun += p3.stunBuildup;
        ftStun += p3.fieldTime;
      }
      if (p3.anomalyBuildup > 0) {
        onAnom += p3.anomalyBuildup;
        ftAnom += p3.fieldTime;
      }
    } else {
      offStun += p3.stunBuildup;
      offAnom += p3.anomalyBuildup;
    }
  }

  const stunEff = offStun + (ftStun > 2 ? (onStun * 2) / ftStun : onStun);
  const anomEff = offAnom + (ftAnom > 2 ? (onAnom * 2) / ftAnom : onAnom);
  const raw = (dmgSum * dmgRatio + stunEff + anomEff) * elementalModWeight;
  return isNerf ? -raw : raw;
}

export class TeamInstance implements TeamRuntimeContext {
  get characters(): readonly [string, string, string] {
    return [this.p1.name, this.p2.name, this.p3.name];
  }
  readonly p1: CharRuntimeParams;
  readonly p2: CharRuntimeParams;
  readonly p3: CharRuntimeParams;
  readonly DamageCrowdingFactor: number;

  readonly NumSupport: number;
  readonly NumStun: number;
  readonly NumAttack: number;
  readonly NumAnomaly: number;
  readonly NumDefense: number;
  readonly NumRupture: number;
  readonly NumArmorer: number;

  NumPhysical: number;
  NumEther: number;
  NumFire: number;
  NumIce: number;
  NumElectric: number;
  NumWind: number;
  NumLumiflux: number;

  readonly NumDefensiveAssist: number;
  readonly NumEvasiveAssist: number;
  readonly Tags: string;
  readonly FieldTime: number;
  readonly StunBuildup: number;
  readonly StunExtension: number;
  readonly StunUptime: number;

  readonly TotalAnomalyBuildup: number;
  PhysicalAnomalyBuildup: number;
  HonedEdgeAnomalyBuildup: number;
  EtherAnomalyBuildup: number;
  AuricInkAnomalyBuildup: number;
  FireAnomalyBuildup: number;
  IceAnomalyBuildup: number;
  FrostAnomalyBuildup: number;
  ElectricAnomalyBuildup: number;
  WindAnomalyBuildup: number;
  LumifluxAnomalyBuildup: number;

  readonly OffFieldDamage: number;
  readonly OnFieldDamage: number;
  readonly TotalDamageFocus: number;
  PhysicalDamage: number;
  EtherDamage: number;
  FireDamage: number;
  IceDamage: number;
  ElectricDamage: number;
  WindDamage: number;
  LumifluxDamage: number;
  readonly SheerDamage: number;
  readonly BasicAttackDamage: number;
  readonly DashAttackDamage: number;
  readonly DodgeCounterDamage: number;
  readonly AssistFollowupDamage: number;
  readonly SpecialAttackDamage: number;
  readonly EXSpecialAttackDamage: number;
  readonly ChainDamage: number;
  readonly UltimateDamage: number;

  readonly TotalAnomalyDamage: number;
  readonly PhysicalAnomalyDamage: number;
  readonly EtherAnomalyDamage: number;
  readonly FireAnomalyDamage: number;
  readonly IceAnomalyDamage: number;
  readonly ElectricAnomalyDamage: number;
  readonly WindAnomalyDamage: number;
  readonly LumifluxAnomalyDamage: number;
  readonly TotalAnomaly: number;
  readonly HasAttributeAnomaly: boolean;
  readonly VortexFocus: number;
  readonly DisorderFocus: number;

  readonly PhysicalContamination: number;
  readonly EtherContamination: number;
  readonly FireContamination: number;
  readonly IceContamination: number;
  readonly ElectricContamination: number;
  readonly LumifluxContamination: number;
  readonly ContaminationDamageBonus: number;
  readonly ContaminationAnomalyBuildup: number;

  readonly ShieldFocus: number;
  readonly HealingFocus: number;
  readonly QuickAssistFocus: number;
  readonly ForwardAssistFocus: number;
  readonly BackwardAssistFocus: number;
  readonly ChainFocus: number;
  readonly ChainEnablement: number;
  readonly AftershockFocus: number;
  readonly EXSpecialFocus: number;
  readonly EnergyRegenBenefit: number;
  readonly SharpnessRegenBenefit: number;
  readonly HasAftershock: boolean;
  readonly AftershockDamage: number;
  readonly AbloomFocus: number;
  readonly AbloomDamage: number;
  readonly TeamSheerForce: number;
  readonly UltimateFocus: number;
  readonly UltimateEnablement: number;

  readonly HPBenefit: number;
  readonly AttackBenefit: number;
  readonly DefenseBenefit: number;
  readonly ResistanceShredBenefit: number;
  readonly DefenseShredBenefit: number;
  readonly DamageBonusBenefit: number;
  readonly LacerationDamageBonusBenefit: number;
  readonly SharpDamageBonusBenefit: number;
  readonly ImpactBenefit: number;
  readonly CritRateBenefit: number;
  readonly CritDamageBenefit: number;
  readonly CritRateFocus: number;
  readonly EtherVeilFocus: number;
  readonly GashBuildup: number;

  private readonly cacheCtx: FormulaCacheContext;
  private readonly rosterSize: number;
  readonly stunWindowFactor: number;
  private readonly elementalModWeight: number;

  constructor(
    globalP1: CharRuntimeParams,
    globalP2: CharRuntimeParams,
    globalP3: CharRuntimeParams,
    cacheCtx: FormulaCacheContext,
    rosterSize: number,
    engineOverrides?: EngineOverrides
  ) {
    this.cacheCtx = cacheCtx;
    this.rosterSize = Math.max(
      rosterSize,
      globalP1._cid + 1,
      globalP2._cid + 1,
      globalP3._cid + 1
    );
    this.stunWindowFactor = resolveEngineConstant(
      'stunWindowFactor',
      engineOverrides
    );

    const damageCrowdingThreshold = resolveEngineConstant(
      'damageCrowdingThreshold',
      engineOverrides
    );
    const elementalModWeight = resolveEngineConstant(
      'elementalModWeight',
      engineOverrides
    );
    this.elementalModWeight = elementalModWeight;

    const rawOnFieldDamage =
      globalP1.onFieldDamage + globalP2.onFieldDamage + globalP3.onFieldDamage;
    const damageCrowdingFactor =
      rawOnFieldDamage > damageCrowdingThreshold
        ? damageCrowdingThreshold / rawOnFieldDamage
        : 1;
    this.DamageCrowdingFactor = damageCrowdingFactor;

    let p1 = globalP1._isDynamicChar
      ? cloneCharRuntimeParams(globalP1)
      : globalP1;
    let p2 = globalP2._isDynamicChar
      ? cloneCharRuntimeParams(globalP2)
      : globalP2;
    let p3 = globalP3._isDynamicChar
      ? cloneCharRuntimeParams(globalP3)
      : globalP3;

    if (damageCrowdingFactor < 1) {
      p1 = applyDamageCrowding(p1, damageCrowdingFactor);
      p2 = applyDamageCrowding(p2, damageCrowdingFactor);
      p3 = applyDamageCrowding(p3, damageCrowdingFactor);
    }

    this.p1 = p1;
    this.p2 = p2;
    this.p3 = p3;

    this.NumSupport = p1.support + p2.support + p3.support;
    this.NumStun = p1.stun + p2.stun + p3.stun;
    this.NumAttack = p1.attack + p2.attack + p3.attack;
    this.NumAnomaly = p1.anomaly + p2.anomaly + p3.anomaly;
    this.NumDefense = p1.defense + p2.defense + p3.defense;
    this.NumRupture = p1.rupture + p2.rupture + p3.rupture;
    this.NumArmorer = p1.armorer + p2.armorer + p3.armorer;

    this.NumPhysical = p1.physical + p2.physical + p3.physical;
    this.NumEther = p1.ether + p2.ether + p3.ether;
    this.NumFire = p1.fire + p2.fire + p3.fire;
    this.NumIce = p1.ice + p2.ice + p3.ice;
    this.NumElectric = p1.electric + p2.electric + p3.electric;
    this.NumWind = p1.wind + p2.wind + p3.wind;
    this.NumLumiflux = p1.lumiflux + p2.lumiflux + p3.lumiflux;

    this.NumDefensiveAssist =
      p1.defensiveAssist + p2.defensiveAssist + p3.defensiveAssist;
    this.NumEvasiveAssist =
      p1.evasiveAssist + p2.evasiveAssist + p3.evasiveAssist;
    let tags = p1.tags;
    if (p2.tags) tags = tags ? `${tags},${p2.tags}` : p2.tags;
    if (p3.tags) tags = tags ? `${tags},${p3.tags}` : p3.tags;
    this.Tags = tags;
    this.FieldTime = p1.fieldTime + p2.fieldTime + p3.fieldTime;
    this.StunBuildup = p1.stunBuildup + p2.stunBuildup + p3.stunBuildup;
    this.StunExtension = p1.stunExtension + p2.stunExtension + p3.stunExtension;
    this.StunUptime = this.StunBuildup + this.StunExtension;

    this.TotalAnomalyBuildup =
      p1.anomalyBuildup + p2.anomalyBuildup + p3.anomalyBuildup;
    this.PhysicalAnomalyBuildup =
      p1.physicalAnomalyBuildup +
      p2.physicalAnomalyBuildup +
      p3.physicalAnomalyBuildup;
    this.HonedEdgeAnomalyBuildup =
      p1.honedEdgeAnomalyBuildup +
      p2.honedEdgeAnomalyBuildup +
      p3.honedEdgeAnomalyBuildup;
    this.EtherAnomalyBuildup =
      p1.etherAnomalyBuildup + p2.etherAnomalyBuildup + p3.etherAnomalyBuildup;
    this.AuricInkAnomalyBuildup =
      p1.auricInkAnomalyBuildup +
      p2.auricInkAnomalyBuildup +
      p3.auricInkAnomalyBuildup;
    this.FireAnomalyBuildup =
      p1.fireAnomalyBuildup + p2.fireAnomalyBuildup + p3.fireAnomalyBuildup;
    this.IceAnomalyBuildup =
      p1.iceAnomalyBuildup + p2.iceAnomalyBuildup + p3.iceAnomalyBuildup;
    this.FrostAnomalyBuildup =
      p1.frostAnomalyBuildup + p2.frostAnomalyBuildup + p3.frostAnomalyBuildup;
    this.ElectricAnomalyBuildup =
      p1.electricAnomalyBuildup +
      p2.electricAnomalyBuildup +
      p3.electricAnomalyBuildup;
    this.WindAnomalyBuildup =
      p1.windAnomalyBuildup + p2.windAnomalyBuildup + p3.windAnomalyBuildup;
    this.LumifluxAnomalyBuildup =
      p1.lumifluxAnomalyBuildup +
      p2.lumifluxAnomalyBuildup +
      p3.lumifluxAnomalyBuildup;

    this.OffFieldDamage =
      p1.offFieldDamage + p2.offFieldDamage + p3.offFieldDamage;
    this.OnFieldDamage = p1.onFieldDamage + p2.onFieldDamage + p3.onFieldDamage;

    this.TotalDamageFocus = p1.damageFocus + p2.damageFocus + p3.damageFocus;
    this.PhysicalDamage =
      p1.physicalDamage + p2.physicalDamage + p3.physicalDamage;
    this.EtherDamage = p1.etherDamage + p2.etherDamage + p3.etherDamage;
    this.FireDamage = p1.fireDamage + p2.fireDamage + p3.fireDamage;
    this.IceDamage = p1.iceDamage + p2.iceDamage + p3.iceDamage;
    this.ElectricDamage =
      p1.electricDamage + p2.electricDamage + p3.electricDamage;
    this.WindDamage = p1.windDamage + p2.windDamage + p3.windDamage;
    this.LumifluxDamage =
      p1.lumifluxDamage + p2.lumifluxDamage + p3.lumifluxDamage;
    this.SheerDamage = p1.sheerDamage + p2.sheerDamage + p3.sheerDamage;
    this.BasicAttackDamage =
      p1.basicAttack + p2.basicAttack + p3.basicAttack;
    this.DashAttackDamage = p1.dashAttack + p2.dashAttack + p3.dashAttack;
    this.DodgeCounterDamage =
      p1.dodgeCounter + p2.dodgeCounter + p3.dodgeCounter;
    this.AssistFollowupDamage =
      p1.assistFollowup + p2.assistFollowup + p3.assistFollowup;
    this.SpecialAttackDamage =
      p1.specialAttack + p2.specialAttack + p3.specialAttack;
    this.EXSpecialAttackDamage =
      p1.exSpecialAttack + p2.exSpecialAttack + p3.exSpecialAttack;
    this.ChainDamage = p1.chainAttack + p2.chainAttack + p3.chainAttack;
    this.UltimateDamage = p1.ultimate + p2.ultimate + p3.ultimate;

    this.TotalAnomalyDamage =
      p1.anomalyDamage + p2.anomalyDamage + p3.anomalyDamage;
    this.PhysicalAnomalyDamage =
      p1.physicalAnomalyDamage +
      p2.physicalAnomalyDamage +
      p3.physicalAnomalyDamage;
    this.EtherAnomalyDamage =
      p1.etherAnomalyDamage + p2.etherAnomalyDamage + p3.etherAnomalyDamage;
    this.FireAnomalyDamage =
      p1.fireAnomalyDamage + p2.fireAnomalyDamage + p3.fireAnomalyDamage;
    this.IceAnomalyDamage =
      p1.iceAnomalyDamage + p2.iceAnomalyDamage + p3.iceAnomalyDamage;
    this.ElectricAnomalyDamage =
      p1.electricAnomalyDamage +
      p2.electricAnomalyDamage +
      p3.electricAnomalyDamage;
    this.WindAnomalyDamage =
      p1.windAnomalyDamage + p2.windAnomalyDamage + p3.windAnomalyDamage;
    this.LumifluxAnomalyDamage =
      p1.lumifluxAnomalyDamage +
      p2.lumifluxAnomalyDamage +
      p3.lumifluxAnomalyDamage;

    if (p1._isDynamicChar || p2._isDynamicChar || p3._isDynamicChar) {
      updateTeamForSunna(this, p1, p2, p3);
      updateTeamForYuzuha(this, p1, p2, p3);
    }

    const hasPhysicalAnomaly = this.PhysicalAnomalyBuildup >= 2;
    const hasHonedEdgeAnomaly = this.HonedEdgeAnomalyBuildup >= 2;
    const hasEtherAnomaly = this.EtherAnomalyBuildup >= 2;
    const hasAuricInkAnomaly = this.AuricInkAnomalyBuildup >= 2;
    const hasFireAnomaly = this.FireAnomalyBuildup >= 2;
    const hasIceAnomaly = this.IceAnomalyBuildup >= 2;
    const hasFrostAnomaly = this.FrostAnomalyBuildup >= 2;
    const hasElectricAnomaly = this.ElectricAnomalyBuildup >= 2;
    const hasWindAnomaly = this.WindAnomalyBuildup >= 2;
    const hasLumifluxAnomaly = this.LumifluxAnomalyBuildup >= 2;

    const physicalAnomaly = hasPhysicalAnomaly ? this.PhysicalAnomalyBuildup : 0;
    const honedEdgeAnomaly = hasHonedEdgeAnomaly
      ? this.HonedEdgeAnomalyBuildup
      : 0;
    const etherAnomaly = hasEtherAnomaly ? this.EtherAnomalyBuildup : 0;
    const auricInkAnomaly = hasAuricInkAnomaly ? this.AuricInkAnomalyBuildup : 0;
    const fireAnomaly = hasFireAnomaly ? this.FireAnomalyBuildup : 0;
    const iceAnomaly = hasIceAnomaly ? this.IceAnomalyBuildup : 0;
    const frostAnomaly = hasFrostAnomaly ? this.FrostAnomalyBuildup : 0;
    const electricAnomaly = hasElectricAnomaly ? this.ElectricAnomalyBuildup : 0;
    const windAnomaly = hasWindAnomaly ? this.WindAnomalyBuildup : 0;
    const lumifluxAnomaly = hasLumifluxAnomaly ? this.LumifluxAnomalyBuildup : 0;

    const baseDisorderSum =
      physicalAnomaly +
      honedEdgeAnomaly +
      etherAnomaly +
      auricInkAnomaly +
      fireAnomaly +
      iceAnomaly +
      frostAnomaly +
      electricAnomaly;

    this.TotalAnomaly = baseDisorderSum + windAnomaly + lumifluxAnomaly;
    const numAnomalyAttributes =
      (hasPhysicalAnomaly ? 1 : 0) +
      (hasHonedEdgeAnomaly ? 1 : 0) +
      (hasEtherAnomaly ? 1 : 0) +
      (hasAuricInkAnomaly ? 1 : 0) +
      (hasFireAnomaly ? 1 : 0) +
      (hasIceAnomaly ? 1 : 0) +
      (hasFrostAnomaly ? 1 : 0) +
      (hasElectricAnomaly ? 1 : 0);

    this.HasAttributeAnomaly =
      numAnomalyAttributes > 0 || hasWindAnomaly || hasLumifluxAnomaly;
    const hasDisorder = numAnomalyAttributes > 1;
    const numPolarDisorders =
      p1._polarDisorder + p2._polarDisorder + p3._polarDisorder;

    let vortexFocus = 0;
    let disorderFocus = 0;
    if (hasWindAnomaly) {
      vortexFocus = (baseDisorderSum + windAnomaly) / 4;
    } else {
      disorderFocus = baseDisorderSum / 4;
      if (disorderFocus < 1 || !hasDisorder) {
        disorderFocus *= 0.25 * numPolarDisorders;
      } else {
        disorderFocus += 0.25 * numPolarDisorders;
      }
    }
    this.VortexFocus = vortexFocus;
    this.DisorderFocus = disorderFocus;

    const totalContaminationDamage =
      this.PhysicalDamage +
      this.EtherDamage +
      this.FireDamage +
      this.IceDamage +
      this.ElectricDamage +
      this.LumifluxDamage;
    const contaminationBuff = this.ContaminationBuffUptime(30);
    if (totalContaminationDamage > 0) {
      this.PhysicalContamination =
        (contaminationBuff * this.PhysicalDamage) / totalContaminationDamage;
      this.EtherContamination =
        (contaminationBuff * this.EtherDamage) / totalContaminationDamage;
      this.FireContamination =
        (contaminationBuff * this.FireDamage) / totalContaminationDamage;
      this.IceContamination =
        (contaminationBuff * this.IceDamage) / totalContaminationDamage;
      this.ElectricContamination =
        (contaminationBuff * this.ElectricDamage) / totalContaminationDamage;
      this.LumifluxContamination =
        (contaminationBuff * this.LumifluxDamage) / totalContaminationDamage;
    } else {
      this.PhysicalContamination = 0;
      this.EtherContamination = 0;
      this.FireContamination = 0;
      this.IceContamination = 0;
      this.ElectricContamination = 0;
      this.LumifluxContamination = 0;
    }
    this.ContaminationDamageBonus =
      (this.PhysicalContamination * this.PhysicalDamage +
        this.EtherContamination * this.EtherDamage +
        this.FireContamination * this.FireDamage +
        this.IceContamination * this.IceDamage +
        this.ElectricContamination * this.ElectricDamage +
        this.LumifluxContamination * this.LumifluxDamage +
        contaminationBuff * this.WindDamage) *
      0.1;
    this.ContaminationAnomalyBuildup =
      this.PhysicalContamination * this.PhysicalAnomalyBuildup +
      this.EtherContamination * this.EtherAnomalyBuildup +
      this.FireContamination * this.FireAnomalyBuildup +
      this.IceContamination * this.IceAnomalyBuildup +
      this.ElectricContamination * this.ElectricAnomalyBuildup +
      this.LumifluxContamination * this.LumifluxAnomalyBuildup;

    this.ShieldFocus = p1.shieldFocus + p2.shieldFocus + p3.shieldFocus;
    this.HealingFocus = p1.healingFocus + p2.healingFocus + p3.healingFocus;
    this.QuickAssistFocus =
      Math.abs(p1.quickAssistFocus) +
      Math.abs(p2.quickAssistFocus) +
      Math.abs(p3.quickAssistFocus);
    this.ForwardAssistFocus =
      Math.max(0, p1.quickAssistFocus) +
      Math.max(0, p2.quickAssistFocus) +
      Math.max(0, p3.quickAssistFocus);
    this.BackwardAssistFocus = Math.abs(
      Math.min(0, p1.quickAssistFocus) +
        Math.min(0, p2.quickAssistFocus) +
        Math.min(0, p3.quickAssistFocus)
    );

    this.ChainFocus = p1.chainFocus + p2.chainFocus + p3.chainFocus;
    this.ChainEnablement =
      p1.chainEnablement + p2.chainEnablement + p3.chainEnablement;
    this.AftershockFocus =
      p1.aftershockFocus + p2.aftershockFocus + p3.aftershockFocus;
    this.EXSpecialFocus =
      p1.exSpecialFocus + p2.exSpecialFocus + p3.exSpecialFocus;
    this.EnergyRegenBenefit =
      p1.energyRegenBenefit + p2.energyRegenBenefit + p3.energyRegenBenefit;
    this.SharpnessRegenBenefit =
      p1.sharpnessRegenBenefit +
      p2.sharpnessRegenBenefit +
      p3.sharpnessRegenBenefit;
    this.HasAftershock = this.AftershockFocus > 0;
    this.AftershockDamage =
      p1.aftershockDamage + p2.aftershockDamage + p3.aftershockDamage;
    this.AbloomFocus = p1.abloomFocus + p2.abloomFocus + p3.abloomFocus;
    this.AbloomDamage = p1.abloomDamage + p2.abloomDamage + p3.abloomDamage;
    this.TeamSheerForce =
      p1.teamSheerForce + p2.teamSheerForce + p3.teamSheerForce;
    this.UltimateFocus = p1.ultimateFocus + p2.ultimateFocus + p3.ultimateFocus;
    this.UltimateEnablement =
      p1.ultimateEnablement + p2.ultimateEnablement + p3.ultimateEnablement;

    this.HPBenefit = p1.hpBenefit + p2.hpBenefit + p3.hpBenefit;
    this.AttackBenefit = p1.atkBenefit + p2.atkBenefit + p3.atkBenefit;
    this.DefenseBenefit = p1.defBenefit + p2.defBenefit + p3.defBenefit;
    this.ResistanceShredBenefit =
      p1.resShredBenefit + p2.resShredBenefit + p3.resShredBenefit;
    this.DefenseShredBenefit =
      p1.defShredBenefit + p2.defShredBenefit + p3.defShredBenefit;
    this.DamageBonusBenefit =
      p1.damageBonusBenefit + p2.damageBonusBenefit + p3.damageBonusBenefit;
    this.LacerationDamageBonusBenefit =
      p1.lacerationDamageBonusBenefit +
      p2.lacerationDamageBonusBenefit +
      p3.lacerationDamageBonusBenefit;
    this.SharpDamageBonusBenefit =
      p1.sharpDamageBonusBenefit +
      p2.sharpDamageBonusBenefit +
      p3.sharpDamageBonusBenefit;
    this.ImpactBenefit =
      p1.impactBenefit + p2.impactBenefit + p3.impactBenefit;
    this.CritRateBenefit =
      p1.critRateBenefit + p2.critRateBenefit + p3.critRateBenefit;
    this.CritDamageBenefit =
      p1.critDamageBenefit + p2.critDamageBenefit + p3.critDamageBenefit;
    this.CritRateFocus =
      p1.critRateFocus + p2.critRateFocus + p3.critRateFocus;

    this.EtherVeilFocus =
      p1.etherVeilFocus + p2.etherVeilFocus + p3.etherVeilFocus;
    this.GashBuildup = p1.gashBuildup + p2.gashBuildup + p3.gashBuildup;
  }

  AnomalyBuffUptime(uptimeSeconds: number): number {
    return Math.min(1, ((this.TotalAnomaly || 0) * uptimeSeconds) / 60);
  }

  PerAttributeAnomalyBuffUptime(uptimeSeconds: number): number {
    const buildups = [
      this.PhysicalAnomalyBuildup || 0,
      this.HonedEdgeAnomalyBuildup || 0,
      this.EtherAnomalyBuildup || 0,
      this.AuricInkAnomalyBuildup || 0,
      this.FireAnomalyBuildup || 0,
      this.IceAnomalyBuildup || 0,
      this.FrostAnomalyBuildup || 0,
      this.ElectricAnomalyBuildup || 0,
      this.WindAnomalyBuildup || 0,
      this.LumifluxAnomalyBuildup || 0,
    ].sort((a, b) => b - a);

    let totalUptime = 0;
    for (let i = 0; i < 3; i++) {
      totalUptime += Math.min(1, (buildups[i]! * uptimeSeconds) / 60);
    }
    return totalUptime;
  }

  DisorderBuffUptime(uptimeSeconds: number): number {
    return Math.min(1, (this.DisorderFocus * uptimeSeconds) / 15);
  }

  EXSpecialBuffUptime(uptimeSeconds: number): number {
    return Math.min(1, (this.EXSpecialFocus * uptimeSeconds) / 10);
  }

  UltimateBuffUptime(uptimeSeconds: number): number {
    return Math.min(1, (this.UltimateFocus * uptimeSeconds) / 60);
  }

  StunBuffUptime(uptimeSeconds: number): number {
    return Math.min(1, (this.StunUptime * uptimeSeconds) / 60);
  }

  ChainBuffUptime(uptimeSeconds: number): number {
    return Math.min(
      1,
      (this.StunUptime * uptimeSeconds) / 60 +
        (this.ChainEnablement * uptimeSeconds) / 30 +
        (this.ChainFocus * uptimeSeconds) / 30
    );
  }

  StunDamageMultiplierOutsideWindow(multiplier: number): number {
    const stunFactor = this.StunUptime * this.stunWindowFactor;
    const p1 = this.p1;
    const p2 = this.p2;
    const p3 = this.p3;
    const v1 =
      (p1.ignoreStunWindowForMultiplier ? 1 : stunFactor) *
      (p1.damageFocus + p1.lacerationDamageBonusBenefit) *
      multiplier;
    const v2 =
      (p2.ignoreStunWindowForMultiplier ? 1 : stunFactor) *
      (p2.damageFocus + p2.lacerationDamageBonusBenefit) *
      multiplier;
    const v3 =
      (p3.ignoreStunWindowForMultiplier ? 1 : stunFactor) *
      (p3.damageFocus + p3.lacerationDamageBonusBenefit) *
      multiplier;
    return v1 + v2 + v3;
  }

  StunDamageMultiplier(multiplier: number): number {
    return (
      this.StunUptime *
      this.stunWindowFactor *
      (this.TotalDamageFocus + this.LacerationDamageBonusBenefit) *
      multiplier
    );
  }

  AbloomBuffUptime(uptimeSeconds: number): number {
    return Math.min(1, (this.AbloomFocus * uptimeSeconds) / 15);
  }

  ContaminationBuffUptime(uptimeSeconds: number): number {
    return Math.min(
      1,
      ((this.WindAnomalyBuildup || 0) * uptimeSeconds) / 60
    );
  }

  evalPerCharCompiled(
    expr: string,
    fn: CompiledFormula<PerCharRuntimeContext>
  ): number {
    let charVals = this.cacheCtx.perCharValCache.get(expr);
    if (!charVals || charVals.length < this.rosterSize) {
      charVals = new Float64Array(this.rosterSize);
      charVals.fill(NaN);
      this.cacheCtx.perCharValCache.set(expr, charVals);
    }

    const p1 = this.p1;
    const p2 = this.p2;
    const p3 = this.p3;

    let v1: number;
    if (p1._cloned) {
      v1 = fn(p1);
    } else {
      v1 = charVals[p1._cid]!;
      if (v1 !== v1) {
        v1 = fn(p1);
        charVals[p1._cid] = v1;
      }
    }

    let v2: number;
    if (p2._cloned) {
      v2 = fn(p2);
    } else {
      v2 = charVals[p2._cid]!;
      if (v2 !== v2) {
        v2 = fn(p2);
        charVals[p2._cid] = v2;
      }
    }

    let v3: number;
    if (p3._cloned) {
      v3 = fn(p3);
    } else {
      v3 = charVals[p3._cid]!;
      if (v3 !== v3) {
        v3 = fn(p3);
        charVals[p3._cid] = v3;
      }
    }

    return v1 + v2 + v3;
  }

  PerChar(calcExpression: string): number {
    if (!calcExpression) return 0;
    const expr = String(calcExpression);
    return this.evalPerCharCompiled(expr, compileFormula(expr, 'perChar'));
  }

  evalMaxCharCompiled(
    expr: string,
    fn: CompiledFormula<PerCharRuntimeContext>
  ): number {
    let charVals = this.cacheCtx.maxCharValCache.get(expr);
    if (!charVals || charVals.length < this.rosterSize) {
      charVals = new Float64Array(this.rosterSize);
      charVals.fill(NaN);
      this.cacheCtx.maxCharValCache.set(expr, charVals);
    }

    const p1 = this.p1;
    const p2 = this.p2;
    const p3 = this.p3;

    let v1: number;
    if (p1._cloned) {
      v1 = fn(p1);
    } else {
      v1 = charVals[p1._cid]!;
      if (v1 !== v1) {
        v1 = fn(p1);
        charVals[p1._cid] = v1;
      }
    }

    let v2: number;
    if (p2._cloned) {
      v2 = fn(p2);
    } else {
      v2 = charVals[p2._cid]!;
      if (v2 !== v2) {
        v2 = fn(p2);
        charVals[p2._cid] = v2;
      }
    }

    let v3: number;
    if (p3._cloned) {
      v3 = fn(p3);
    } else {
      v3 = charVals[p3._cid]!;
      if (v3 !== v3) {
        v3 = fn(p3);
        charVals[p3._cid] = v3;
      }
    }

    return Math.max(v1, v2, v3);
  }

  MaxChar(calcExpression: string): number {
    if (!calcExpression) return 0;
    const expr = String(calcExpression);
    return this.evalMaxCharCompiled(expr, compileFormula(expr, 'perChar'));
  }

  evalBuffMask(attrMask: number): number {
    return evalElementalMaskDirect(
      this.p1,
      this.p2,
      this.p3,
      1,
      1,
      1,
      attrMask,
      false,
      1,
      this.elementalModWeight
    );
  }

  Buff(attributes: string): number {
    if (!attributes) return 0;
    return this.evalBuffMask(attributeListToBitmask(attributes));
  }

  evalNerfMask(attrMask: number, resistantDmgPct = 20): number {
    const dmgRatio =
      resistantDmgPct === 40
        ? 2
        : resistantDmgPct === 20
          ? 1
          : Number.isFinite(resistantDmgPct)
            ? resistantDmgPct / 20
            : 1;
    return evalElementalMaskDirect(
      this.p1,
      this.p2,
      this.p3,
      1,
      1,
      1,
      attrMask,
      true,
      dmgRatio,
      this.elementalModWeight
    );
  }

  Nerf(attributes: string, resistantDmgPct = 20): number {
    if (!attributes) return 0;
    return this.evalNerfMask(attributeListToBitmask(attributes), resistantDmgPct);
  }

  evalBossStunProfile(
    stunDurationSec = 12,
    stunDmgMultPct = 150,
    dazeBarPct = 100
  ): number {
    const dur =
      typeof stunDurationSec === 'number' &&
      Number.isFinite(stunDurationSec) &&
      stunDurationSec > 0
        ? stunDurationSec
        : 12;
    const mult =
      typeof stunDmgMultPct === 'number' && Number.isFinite(stunDmgMultPct)
        ? stunDmgMultPct
        : 150;
    const daze =
      typeof dazeBarPct === 'number' && Number.isFinite(dazeBarPct) && dazeBarPct > 0
        ? dazeBarPct
        : 100;
    const dazeRatio = 100 / daze;
    const buildupDelta = dazeRatio * (dur / 12) * (mult / 100 - 1) - 0.5;
    const extDelta = dazeRatio * (mult / 100 - 1) - 0.5;
    if (Math.abs(buildupDelta) <= 1e-12 && Math.abs(extDelta) <= 1e-12) {
      return 0;
    }
    return (
      (this.StunBuildup * buildupDelta + this.StunExtension * extDelta) *
      this.stunWindowFactor *
      (this.TotalDamageFocus + this.LacerationDamageBonusBenefit)
    );
  }

  calculateBuff(calcExpression: string): number {
    if (!calcExpression) return 0;
    return compileFormula(calcExpression, 'team')(this);
  }

  toStatsSnapshot(): Record<string, number | boolean | string> {
    return {
      NumSupport: this.NumSupport,
      NumStun: this.NumStun,
      NumAttack: this.NumAttack,
      NumAnomaly: this.NumAnomaly,
      NumDefense: this.NumDefense,
      NumRupture: this.NumRupture,
      NumArmorer: this.NumArmorer,
      NumPhysical: this.NumPhysical,
      NumEther: this.NumEther,
      NumFire: this.NumFire,
      NumIce: this.NumIce,
      NumElectric: this.NumElectric,
      NumWind: this.NumWind,
      NumLumiflux: this.NumLumiflux,
      NumDefensiveAssist: this.NumDefensiveAssist,
      NumEvasiveAssist: this.NumEvasiveAssist,
      Tags: this.Tags,
      FieldTime: this.FieldTime,
      StunBuildup: this.StunBuildup,
      StunExtension: this.StunExtension,
      StunUptime: this.StunUptime,
      DamageCrowdingFactor: this.DamageCrowdingFactor,
      TotalAnomalyBuildup: this.TotalAnomalyBuildup,
      PhysicalAnomalyBuildup: this.PhysicalAnomalyBuildup,
      HonedEdgeAnomalyBuildup: this.HonedEdgeAnomalyBuildup,
      EtherAnomalyBuildup: this.EtherAnomalyBuildup,
      AuricInkAnomalyBuildup: this.AuricInkAnomalyBuildup,
      FireAnomalyBuildup: this.FireAnomalyBuildup,
      IceAnomalyBuildup: this.IceAnomalyBuildup,
      FrostAnomalyBuildup: this.FrostAnomalyBuildup,
      ElectricAnomalyBuildup: this.ElectricAnomalyBuildup,
      WindAnomalyBuildup: this.WindAnomalyBuildup,
      LumifluxAnomalyBuildup: this.LumifluxAnomalyBuildup,
      OffFieldDamage: this.OffFieldDamage,
      OnFieldDamage: this.OnFieldDamage,
      TotalDamageFocus: this.TotalDamageFocus,
      PhysicalDamage: this.PhysicalDamage,
      EtherDamage: this.EtherDamage,
      FireDamage: this.FireDamage,
      IceDamage: this.IceDamage,
      ElectricDamage: this.ElectricDamage,
      WindDamage: this.WindDamage,
      LumifluxDamage: this.LumifluxDamage,
      SheerDamage: this.SheerDamage,
      BasicAttackDamage: this.BasicAttackDamage,
      DashAttackDamage: this.DashAttackDamage,
      DodgeCounterDamage: this.DodgeCounterDamage,
      AssistFollowupDamage: this.AssistFollowupDamage,
      SpecialAttackDamage: this.SpecialAttackDamage,
      EXSpecialAttackDamage: this.EXSpecialAttackDamage,
      ChainDamage: this.ChainDamage,
      UltimateDamage: this.UltimateDamage,
      TotalAnomalyDamage: this.TotalAnomalyDamage,
      PhysicalAnomalyDamage: this.PhysicalAnomalyDamage,
      EtherAnomalyDamage: this.EtherAnomalyDamage,
      FireAnomalyDamage: this.FireAnomalyDamage,
      IceAnomalyDamage: this.IceAnomalyDamage,
      ElectricAnomalyDamage: this.ElectricAnomalyDamage,
      WindAnomalyDamage: this.WindAnomalyDamage,
      LumifluxAnomalyDamage: this.LumifluxAnomalyDamage,
      TotalAnomaly: this.TotalAnomaly,
      HasAttributeAnomaly: this.HasAttributeAnomaly,
      VortexFocus: this.VortexFocus,
      DisorderFocus: this.DisorderFocus,
      PhysicalContamination: this.PhysicalContamination,
      EtherContamination: this.EtherContamination,
      FireContamination: this.FireContamination,
      IceContamination: this.IceContamination,
      ElectricContamination: this.ElectricContamination,
      LumifluxContamination: this.LumifluxContamination,
      ContaminationDamageBonus: this.ContaminationDamageBonus,
      ContaminationAnomalyBuildup: this.ContaminationAnomalyBuildup,
      ShieldFocus: this.ShieldFocus,
      HealingFocus: this.HealingFocus,
      QuickAssistFocus: this.QuickAssistFocus,
      ForwardAssistFocus: this.ForwardAssistFocus,
      BackwardAssistFocus: this.BackwardAssistFocus,
      ChainFocus: this.ChainFocus,
      ChainEnablement: this.ChainEnablement,
      AftershockFocus: this.AftershockFocus,
      EXSpecialFocus: this.EXSpecialFocus,
      EnergyRegenBenefit: this.EnergyRegenBenefit,
      SharpnessRegenBenefit: this.SharpnessRegenBenefit,
      HasAftershock: this.HasAftershock,
      AftershockDamage: this.AftershockDamage,
      AbloomFocus: this.AbloomFocus,
      AbloomDamage: this.AbloomDamage,
      TeamSheerForce: this.TeamSheerForce,
      UltimateFocus: this.UltimateFocus,
      UltimateEnablement: this.UltimateEnablement,
      HPBenefit: this.HPBenefit,
      AttackBenefit: this.AttackBenefit,
      DefenseBenefit: this.DefenseBenefit,
      ResistanceShredBenefit: this.ResistanceShredBenefit,
      DefenseShredBenefit: this.DefenseShredBenefit,
      DamageBonusBenefit: this.DamageBonusBenefit,
      LacerationDamageBonusBenefit: this.LacerationDamageBonusBenefit,
      SharpDamageBonusBenefit: this.SharpDamageBonusBenefit,
      ImpactBenefit: this.ImpactBenefit,
      CritRateBenefit: this.CritRateBenefit,
      CritDamageBenefit: this.CritDamageBenefit,
      CritRateFocus: this.CritRateFocus,
      EtherVeilFocus: this.EtherVeilFocus,
      GashBuildup: this.GashBuildup,
    };
  }
}

function addDynamicAnomalyBuildup(
  team: TeamInstance,
  charParams: CharRuntimeParams,
  attribute: Attribute,
  subtype: AnomalySubtype | undefined,
  amount: number
): void {
  if (amount === 0) return;
  if (subtype === 'frost') {
    team.FrostAnomalyBuildup += amount;
    charParams.frostAnomalyBuildup =
      (charParams.frostAnomalyBuildup || 0) + amount;
    return;
  }
  if (subtype === 'honedEdge') {
    team.HonedEdgeAnomalyBuildup += amount;
    charParams.honedEdgeAnomalyBuildup =
      (charParams.honedEdgeAnomalyBuildup || 0) + amount;
    return;
  }
  if (subtype === 'auricInk') {
    team.AuricInkAnomalyBuildup += amount;
    charParams.auricInkAnomalyBuildup =
      (charParams.auricInkAnomalyBuildup || 0) + amount;
    return;
  }
  // Note: genesisFlare intentionally shares FireAnomalyBuildup (matching buildCharRuntimeParams)
  switch (attribute) {
    case 'Physical':
      team.PhysicalAnomalyBuildup += amount;
      charParams.physicalAnomalyBuildup =
        (charParams.physicalAnomalyBuildup || 0) + amount;
      break;
    case 'Ether':
      team.EtherAnomalyBuildup += amount;
      charParams.etherAnomalyBuildup =
        (charParams.etherAnomalyBuildup || 0) + amount;
      break;
    case 'Fire':
      team.FireAnomalyBuildup += amount;
      charParams.fireAnomalyBuildup =
        (charParams.fireAnomalyBuildup || 0) + amount;
      break;
    case 'Ice':
      team.IceAnomalyBuildup += amount;
      charParams.iceAnomalyBuildup =
        (charParams.iceAnomalyBuildup || 0) + amount;
      break;
    case 'Electric':
      team.ElectricAnomalyBuildup += amount;
      charParams.electricAnomalyBuildup =
        (charParams.electricAnomalyBuildup || 0) + amount;
      break;
    case 'Wind':
      team.WindAnomalyBuildup += amount;
      charParams.windAnomalyBuildup =
        (charParams.windAnomalyBuildup || 0) + amount;
      break;
    case 'Lumiflux':
      team.LumifluxAnomalyBuildup += amount;
      charParams.lumifluxAnomalyBuildup =
        (charParams.lumifluxAnomalyBuildup || 0) + amount;
      break;
  }
}

function addDynamicAttributeDamageAndCount(
  team: TeamInstance,
  charParams: CharRuntimeParams,
  attribute: Attribute,
  ratio: number,
  damage: number
): void {
  switch (attribute) {
    case 'Physical':
      team.PhysicalDamage += damage;
      team.NumPhysical += ratio;
      charParams.physical = (charParams.physical || 0) + ratio;
      charParams.physicalDamage = (charParams.physicalDamage || 0) + damage;
      break;
    case 'Ether':
      team.EtherDamage += damage;
      team.NumEther += ratio;
      charParams.ether = (charParams.ether || 0) + ratio;
      charParams.etherDamage = (charParams.etherDamage || 0) + damage;
      break;
    case 'Fire':
      team.FireDamage += damage;
      team.NumFire += ratio;
      charParams.fire = (charParams.fire || 0) + ratio;
      charParams.fireDamage = (charParams.fireDamage || 0) + damage;
      break;
    case 'Ice':
      team.IceDamage += damage;
      team.NumIce += ratio;
      charParams.ice = (charParams.ice || 0) + ratio;
      charParams.iceDamage = (charParams.iceDamage || 0) + damage;
      break;
    case 'Electric':
      team.ElectricDamage += damage;
      team.NumElectric += ratio;
      charParams.electric = (charParams.electric || 0) + ratio;
      charParams.electricDamage = (charParams.electricDamage || 0) + damage;
      break;
    case 'Wind':
      team.WindDamage += damage;
      team.NumWind += ratio;
      charParams.wind = (charParams.wind || 0) + ratio;
      charParams.windDamage = (charParams.windDamage || 0) + damage;
      break;
    case 'Lumiflux':
      team.LumifluxDamage += damage;
      team.NumLumiflux += ratio;
      charParams.lumiflux = (charParams.lumiflux || 0) + ratio;
      charParams.lumifluxDamage = (charParams.lumifluxDamage || 0) + damage;
      break;
  }
}

function removeSourceDynamicAttribute(
  team: TeamInstance,
  charParams: CharRuntimeParams,
  sourceAttribute: Attribute,
  sourceSubtype: AnomalySubtype | undefined,
  buildup: number,
  damage: number
): void {
  if (sourceSubtype === 'frost') {
    team.FrostAnomalyBuildup -= buildup;
  } else if (sourceSubtype === 'honedEdge') {
    team.HonedEdgeAnomalyBuildup -= buildup;
  } else if (sourceSubtype === 'auricInk') {
    team.AuricInkAnomalyBuildup -= buildup;
  } else {
    switch (sourceAttribute) {
      case 'Physical':
        team.PhysicalAnomalyBuildup -= buildup;
        break;
      case 'Ether':
        team.EtherAnomalyBuildup -= buildup;
        break;
      case 'Fire':
        team.FireAnomalyBuildup -= buildup;
        break;
      case 'Ice':
        team.IceAnomalyBuildup -= buildup;
        break;
      case 'Electric':
        team.ElectricAnomalyBuildup -= buildup;
        break;
      case 'Wind':
        team.WindAnomalyBuildup -= buildup;
        break;
      case 'Lumiflux':
        team.LumifluxAnomalyBuildup -= buildup;
        break;
    }
  }

  switch (sourceAttribute) {
    case 'Physical':
      team.PhysicalDamage -= damage;
      team.NumPhysical -= 1;
      break;
    case 'Ether':
      team.EtherDamage -= damage;
      team.NumEther -= 1;
      break;
    case 'Fire':
      team.FireDamage -= damage;
      team.NumFire -= 1;
      break;
    case 'Ice':
      team.IceDamage -= damage;
      team.NumIce -= 1;
      break;
    case 'Electric':
      team.ElectricDamage -= damage;
      team.NumElectric -= 1;
      break;
    case 'Wind':
      team.WindDamage -= damage;
      team.NumWind -= 1;
      break;
    case 'Lumiflux':
      team.LumifluxDamage -= damage;
      team.NumLumiflux -= 1;
      break;
  }

  charParams.physical = 0;
  charParams.ether = 0;
  charParams.fire = 0;
  charParams.ice = 0;
  charParams.electric = 0;
  charParams.wind = 0;
  charParams.lumiflux = 0;

  charParams.physicalAnomalyBuildup = 0;
  charParams.honedEdgeAnomalyBuildup = 0;
  charParams.etherAnomalyBuildup = 0;
  charParams.auricInkAnomalyBuildup = 0;
  charParams.fireAnomalyBuildup = 0;
  charParams.iceAnomalyBuildup = 0;
  charParams.frostAnomalyBuildup = 0;
  charParams.electricAnomalyBuildup = 0;
  charParams.windAnomalyBuildup = 0;
  charParams.lumifluxAnomalyBuildup = 0;

  charParams.physicalDamage = 0;
  charParams.etherDamage = 0;
  charParams.fireDamage = 0;
  charParams.iceDamage = 0;
  charParams.electricDamage = 0;
  charParams.windDamage = 0;
  charParams.lumifluxDamage = 0;
}

function updateTeamForSunna(
  team: TeamInstance,
  p1: CharRuntimeParams,
  p2: CharRuntimeParams,
  p3: CharRuntimeParams
): void {
  const all = [p1, p2, p3] as const;
  for (let idx = 0; idx < 3; idx++) {
    const sunnaParams = all[idx]!;
    if (sunnaParams.dynamicAttributeMode !== 'sunna') continue;

    const otherParams = all.filter((_, i) => i !== idx);
    const sunnaBuildup = sunnaParams.anomalyBuildup;
    const sunnaDamage = sunnaParams.damageFocus;
    const sourceAttribute = sunnaParams.attribute as Attribute;

    let totalQualifyingDamageFocus = 0;
    const qualifyingTeammates: Array<{
      params: CharRuntimeParams;
      weight: number;
    }> = [];

    for (const params of otherParams) {
      if (params.attack === 1 || params.anomaly === 1) {
        totalQualifyingDamageFocus += params.damageFocus;
        qualifyingTeammates.push({ params, weight: params.damageFocus });
      }
    }

    if (totalQualifyingDamageFocus <= 0) continue;

    removeSourceDynamicAttribute(
      team,
      sunnaParams,
      sourceAttribute,
      sunnaParams.anomalySubtype,
      sunnaBuildup,
      sunnaDamage
    );

    const shares: DynamicAttributeTargetShare[] = [];
    for (const item of qualifyingTeammates) {
      const ratio = item.weight / totalQualifyingDamageFocus;
      const targetAttribute = item.params.attribute as Attribute;
      const targetSubtype = item.params.anomalySubtype;
      shares.push({
        attribute: targetAttribute,
        subtype: targetSubtype,
        ratio,
      });
      addDynamicAnomalyBuildup(
        team,
        sunnaParams,
        targetAttribute,
        targetSubtype,
        sunnaBuildup * ratio
      );
      addDynamicAttributeDamageAndCount(
        team,
        sunnaParams,
        targetAttribute,
        ratio,
        sunnaDamage * ratio
      );
    }
    sunnaParams._dynamicTargetShares = shares;
  }
}

function updateTeamForYuzuha(
  team: TeamInstance,
  p1: CharRuntimeParams,
  p2: CharRuntimeParams,
  p3: CharRuntimeParams
): void {
  const all = [p1, p2, p3] as const;
  for (let idx = 0; idx < 3; idx++) {
    const yuzuhaParams = all[idx]!;
    if (yuzuhaParams.dynamicAttributeMode !== 'yuzuha') continue;

    const yuzuhaBuildup = yuzuhaParams.anomalyBuildup;
    const yuzuhaDamage = yuzuhaParams.damageFocus;
    if (yuzuhaBuildup === 0) continue;

    const sourceAttribute = yuzuhaParams.attribute as Attribute;
    removeSourceDynamicAttribute(
      team,
      yuzuhaParams,
      sourceAttribute,
      yuzuhaParams.anomalySubtype,
      yuzuhaBuildup,
      yuzuhaDamage
    );

    const shares: DynamicAttributeTargetShare[] = [];
    for (let i = 0; i < 3; i++) {
      if (i === idx) continue;
      const mate = all[i]!;
      if (mate._dynamicTargetShares && mate._dynamicTargetShares.length > 0) {
        for (const share of mate._dynamicTargetShares) {
          const weight = 0.5 * share.ratio;
          shares.push({
            attribute: share.attribute,
            subtype: share.subtype,
            ratio: weight,
          });
          addDynamicAnomalyBuildup(
            team,
            yuzuhaParams,
            share.attribute,
            share.subtype,
            yuzuhaBuildup * weight
          );
          addDynamicAttributeDamageAndCount(
            team,
            yuzuhaParams,
            share.attribute,
            weight,
            yuzuhaDamage * weight
          );
        }
      } else {
        const targetAttribute = mate.attribute as Attribute;
        const targetSubtype = mate.anomalySubtype;
        shares.push({
          attribute: targetAttribute,
          subtype: targetSubtype,
          ratio: 0.5,
        });
        addDynamicAnomalyBuildup(
          team,
          yuzuhaParams,
          targetAttribute,
          targetSubtype,
          yuzuhaBuildup * 0.5
        );
        addDynamicAttributeDamageAndCount(
          team,
          yuzuhaParams,
          targetAttribute,
          0.5,
          yuzuhaDamage * 0.5
        );
      }
    }
    yuzuhaParams._dynamicTargetShares = shares;
  }
}

export function createTeam(
  chars: readonly [CharRuntimeParams, CharRuntimeParams, CharRuntimeParams],
  cacheCtx: FormulaCacheContext = createFormulaCacheContext(),
  rosterSize = 3,
  engineOverrides?: EngineOverrides
): TeamInstance {
  return new TeamInstance(
    chars[0],
    chars[1],
    chars[2],
    cacheCtx,
    rosterSize,
    engineOverrides
  );
}

const PERM_3: ReadonlyArray<readonly [number, number, number]> = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];

/**
 * Exact port of `_orderTeamForAllPossibleTeams` from `12_AllPossibleTeams.js`,
 * using `traits?.forceLeadSlot` instead of hardcoded `'Remielle'`.
 */
export function orderTeamIndices(
  indices: readonly [number, number, number],
  charParams: readonly CharRuntimeParams[]
): [number, number, number] {
  const c0 = charParams[indices[0]!]!;
  const c1 = charParams[indices[1]!]!;
  const c2 = charParams[indices[2]!]!;

  const trio = [c0, c1, c2] as const;

  let dpsIdx = 0;
  for (let i = 1; i < 3; i++) {
    const pDps = trio[dpsIdx]!;
    const pCand = trio[i]!;
    const candQa = Math.abs(pCand.quickAssistFocus);
    const dpsQa = Math.abs(pDps.quickAssistFocus);

    if (candQa < dpsQa) {
      dpsIdx = i;
    } else if (candQa === dpsQa) {
      if (pCand.damageFocus > pDps.damageFocus) {
        dpsIdx = i;
      } else if (pCand.damageFocus === pDps.damageFocus) {
        if (pCand.fieldTime > pDps.fieldTime) {
          dpsIdx = i;
        }
      }
    }
  }

  const dpsChar = trio[dpsIdx]!;
  const hasForceLead =
    c0.character.traits?.forceLeadSlot === true ||
    c1.character.traits?.forceLeadSlot === true ||
    c2.character.traits?.forceLeadSlot === true;

  let bestPerm: readonly [number, number, number] | null = null;
  let bestScore = -Infinity;
  let bestPos0FieldTime = Infinity;
  let bestPos2FieldTime = -Infinity;

  for (let pIdx = 0; pIdx < 6; pIdx++) {
    const perm = PERM_3[pIdx]!;
    const a0 = trio[perm[0]]!;
    if (hasForceLead && a0.character.traits?.forceLeadSlot !== true) {
      continue;
    }

    let score = 0;
    for (let i = 0; i < 3; i++) {
      const p = trio[perm[i]!]!;
      let targetIndex = -1;
      if (p.quickAssistFocus > 0) {
        targetIndex = (i + 1) % 3;
      } else if (p.quickAssistFocus < 0) {
        targetIndex = (i + 2) % 3;
      }

      if (targetIndex !== -1) {
        const targetChar = trio[perm[targetIndex]!]!;
        if (targetChar === dpsChar) {
          score += 100 * Math.abs(p.quickAssistFocus);
        } else {
          let targetOfTargetIndex = -1;
          if (targetChar.quickAssistFocus > 0) {
            targetOfTargetIndex = (targetIndex + 1) % 3;
          } else if (targetChar.quickAssistFocus < 0) {
            targetOfTargetIndex = (targetIndex + 2) % 3;
          }
          if (
            targetOfTargetIndex !== -1 &&
            trio[perm[targetOfTargetIndex]!] === dpsChar
          ) {
            score += 10 * Math.abs(p.quickAssistFocus);
          }
        }
      }
    }

    const pos0FieldTime = a0.fieldTime;
    const pos2FieldTime = trio[perm[2]]!.fieldTime;

    let isBetter = false;
    if (score > bestScore) {
      isBetter = true;
    } else if (score === bestScore) {
      if (pos0FieldTime < bestPos0FieldTime) {
        isBetter = true;
      } else if (pos0FieldTime === bestPos0FieldTime) {
        if (pos2FieldTime > bestPos2FieldTime) {
          isBetter = true;
        }
      }
    }

    if (isBetter || bestPerm === null) {
      bestScore = score;
      bestPos0FieldTime = pos0FieldTime;
      bestPos2FieldTime = pos2FieldTime;
      bestPerm = perm;
    }
  }

  const chosen = bestPerm ?? PERM_3[0]!;
  return [indices[chosen[0]]!, indices[chosen[1]]!, indices[chosen[2]]!];
}

export function orderTeamCharacters(
  characters: readonly [Character, Character, Character]
): [Character, Character, Character] {
  const params = characters.map((c, idx) => buildCharRuntimeParams(c, idx));
  const ordered = orderTeamIndices([0, 1, 2], params);
  return [
    characters[ordered[0]]!,
    characters[ordered[1]]!,
    characters[ordered[2]]!,
  ];
}

export function isAdditionalAbilityActive(
  agent: Character,
  teammates: readonly [Character, Character]
): boolean {
  const conditions = agent.additionalAbility.any;
  for (let c = 0; c < conditions.length; c++) {
    const cond = conditions[c]!;
    for (let t = 0; t < 2; t++) {
      const mate = teammates[t]!;
      if (mate[cond.field] === cond.value) {
        return true;
      }
    }
  }
  return false;
}

function getAgentNumericFieldValue(
  agent: Character,
  field: AgentNumericField
): number {
  switch (field) {
    case 'fieldTime':
      return agent.fieldTime;
    case 'stunBuildup':
      return agent.stunBuildup;
    case 'stunExtension':
      return agent.stunExtension;
    case 'anomalyBuildup':
      return agent.anomalyBuildup;
    case 'focus.shield':
      return agent.focus.shield;
    case 'focus.healing':
      return agent.focus.healing;
    case 'focus.quickAssist':
      return agent.focus.quickAssist;
    case 'focus.chain':
      return agent.focus.chain;
    case 'focus.chainEnablement':
      return agent.focus.chainEnablement;
    case 'focus.aftershock':
      return agent.focus.aftershock;
    case 'focus.exSpecial':
      return agent.focus.exSpecial;
    case 'focus.ultimate':
      return agent.focus.ultimate;
    case 'focus.ultimateEnablement':
      return agent.focus.ultimateEnablement;
    case 'focus.critRate':
      return agent.focus.critRate;
    case 'focus.etherVeil':
      return agent.focus.etherVeil;
    case 'focus.abloom':
      return agent.focus.abloom;
    case 'focus.teamSheerForce':
      return agent.focus.teamSheerForce;
    case 'focus.gashBuildup':
      return agent.focus.gashBuildup;
    case 'benefits.hp':
      return agent.benefits.hp;
    case 'benefits.atk':
      return agent.benefits.atk;
    case 'benefits.def':
      return agent.benefits.def;
    case 'benefits.resShred':
      return agent.benefits.resShred;
    case 'benefits.defShred':
      return agent.benefits.defShred;
    case 'benefits.impact':
      return agent.benefits.impact;
    case 'benefits.critRate':
      return agent.benefits.critRate;
    case 'benefits.critDamage':
      return agent.benefits.critDamage;
    case 'benefits.energyRegen':
      return agent.benefits.energyRegen;
    case 'benefits.sharpnessRegen':
      return agent.benefits.sharpnessRegen;
  }
}

export function evalAgentPredicate(
  predicate: AgentPredicate,
  agent: Character
): boolean {
  switch (predicate.kind) {
    case 'fieldEquals':
      return agent[predicate.field] === predicate.value;
    case 'hasTag':
      return agent.tags.some(
        (t) =>
          t === predicate.tag ||
          (predicate.tag === 'EtherVeil' && t.startsWith('EtherVeil'))
      );
    case 'numericCompare': {
      const actual = getAgentNumericFieldValue(agent, predicate.field);
      const target = predicate.value;
      switch (predicate.op) {
        case '>':
          return actual > target;
        case '>=':
          return actual >= target;
        case '<':
          return actual < target;
        case '<=':
          return actual <= target;
        case '==':
          return actual === target;
        case '!=':
          return actual !== target;
      }
    }
    case 'and':
      return predicate.predicates.every((p) => evalAgentPredicate(p, agent));
    case 'or':
      return predicate.predicates.some((p) => evalAgentPredicate(p, agent));
    case 'not':
      return !evalAgentPredicate(predicate.predicate, agent);
  }
}

export interface InvestmentSoloPreview {
  /** Signed solo/self + flat + baseStrengthDelta preview rounded to 0.01. */
  soloDelta: number;
  /** Signed solo preview per active entry key ('sigWEngine' | 1..6 | 'P1'..'P6'). */
  deltaByEntryKey: Partial<Record<InvestmentEntryKey, number>>;
  /** Active entry keys that contain team-scaled effects (scope: 'team', formula, elementMod, or triggers). */
  teamScaledEntryKeys: InvestmentEntryKey[];
  /** True when at least one active entry has team-scaled effects whose full value depends on teammates. */
  hasTeamScaledEffects: boolean;
}

const NEUTRAL_SOLO_PREVIEW_CHAR: Character = {
  id: '__solo_preview_placeholder__',
  name: '',
  released: true,
  rank: 'A',
  specialty: 'Support',
  attribute: 'Physical',
  coreStat: '',
  attackType: '',
  faction: '',
  assistType: 'Defensive',
  additionalAbility: { any: [] },
  baseStrength: 0,
  tags: [],
  synergyBonus: [],
  teamSynergy: [],
  fieldTime: 0,
  stunBuildup: 0,
  stunExtension: 0,
  anomalyBuildup: 0,
  damageBreakdown: {
    basicAttack: 0,
    dashAttack: 0,
    dodgeCounter: 0,
    assistFollowup: 0,
    specialAttack: 0,
    exSpecialAttack: 0,
    chainAttack: 0,
    ultimate: 0,
    anomalyDamage: 0,
    otherDamage: 0,
  },
  focus: {
    shield: 0,
    healing: 0,
    quickAssist: 0,
    chain: 0,
    chainEnablement: 0,
    aftershock: 0,
    exSpecial: 0,
    ultimate: 0,
    ultimateEnablement: 0,
    critRate: 0,
    etherVeil: 0,
    abloom: 0,
    teamSheerForce: 0,
    gashBuildup: 0,
  },
  benefits: {
    hp: 0,
    atk: 0,
    def: 0,
    resShred: 0,
    defShred: 0,
    impact: 0,
    critRate: 0,
    critDamage: 0,
    energyRegen: 0,
    sharpnessRegen: 0,
  },
};

let cachedNeutralPreviewParams: CharRuntimeParams | null = null;
function getNeutralPreviewParams(): CharRuntimeParams {
  if (!cachedNeutralPreviewParams) {
    cachedNeutralPreviewParams = buildCharRuntimeParams(
      NEUTRAL_SOLO_PREVIEW_CHAR,
      1,
      { applyInvestments: false }
    );
  }
  return cachedNeutralPreviewParams;
}

function isTeamDependentEffectBlock(block: EffectBlock): boolean {
  if (block.enabled === false) return false;
  if (block.type === 'flat') return false;
  if (block.type === 'elementMod' || block.type === 'formula') return true;
  if (block.trigger && block.trigger.kind !== 'always') return true;
  if (
    block.additionalBonuses?.some(
      (b) =>
        b.stat === 'stunDmgMultPct' ||
        b.stat === 'stunRecoveryReductionPct' ||
        b.stat === 'flatDazePct' ||
        (b.scope ?? block.scope) !== 'self'
    )
  ) {
    return true;
  }
  if (
    block.stat === 'stunDmgMultPct' ||
    block.stat === 'stunRecoveryReductionPct' ||
    block.stat === 'flatDazePct'
  ) {
    return true;
  }
  if (block.stat === 'flatScore') {
    const hasFilter =
      Boolean(block.filter?.specialties?.length) ||
      Boolean(block.filter?.attributes?.length) ||
      Boolean(block.filter?.actions?.length) ||
      Boolean(block.filter?.tags?.length) ||
      Boolean(block.filter?.assistTypes?.length);
    if (block.scope === 'team' && !hasFilter) return false;
    return block.scope !== 'self';
  }
  return block.scope !== 'self';
}

/**
 * Evaluates a character's deterministic solo/self investment delta (baseStrengthDelta,
 * flat blocks, flatScore, and always-on self-scoped statEffects) while flagging entries
 * that also contain team-scaled effects.
 */
export function previewInvestmentSoloImpact(
  character: Character,
  resolved: ResolvedActiveInvestment,
  calibrationOverrides?: CalibrationOverrides
): InvestmentSoloPreview {
  const deltaByEntryKey: Partial<Record<InvestmentEntryKey, number>> = {};
  const teamScaledEntryKeys: InvestmentEntryKey[] = [];

  if (resolved.activeEntries.length === 0) {
    return {
      soloDelta: 0,
      deltaByEntryKey,
      teamScaledEntryKeys,
      hasTeamScaledEffects: false,
    };
  }

  const compileOpts = {
    selfCharacterName: character.name,
    calibrationOverrides,
  };
  let soloTeam: TeamInstance | null = null;
  const ensureSoloTeam = (): TeamInstance => {
    if (!soloTeam) {
      const selfParams = buildCharRuntimeParams(character, 0, {
        investment: resolved.effective,
        applyInvestments: true,
        calibrationOverrides,
      });
      const neutral = getNeutralPreviewParams();
      soloTeam = new TeamInstance(
        selfParams,
        neutral,
        neutral,
        createFormulaCacheContext(),
        3
      );
    }
    return soloTeam;
  };

  let rawTotalSolo = 0;

  for (const entry of resolved.activeEntries) {
    const baseDelta =
      typeof entry.modifier.baseStrengthDelta === 'number' &&
      Number.isFinite(entry.modifier.baseStrengthDelta)
        ? entry.modifier.baseStrengthDelta
        : 0;
    const soloBlocks: EffectBlock[] = [];
    let hasTeamBlocks = false;

    if (entry.modifier.effects) {
      for (const block of entry.modifier.effects) {
        if (block.enabled === false) continue;
        if (isTeamDependentEffectBlock(block)) {
          hasTeamBlocks = true;
        } else {
          soloBlocks.push(block);
        }
      }
    }

    if (hasTeamBlocks) {
      teamScaledEntryKeys.push(entry.key);
    }

    const soloEffectsVal =
      soloBlocks.length > 0
        ? compileEffectBlocks(soloBlocks, compileOpts)(ensureSoloTeam())
        : 0;
    const signedSolo = entry.sign * (baseDelta + soloEffectsVal);
    deltaByEntryKey[entry.key] = roundToCentValue(signedSolo);
    rawTotalSolo += signedSolo;
  }

  return {
    soloDelta: roundToCentValue(rawTotalSolo),
    deltaByEntryKey,
    teamScaledEntryKeys,
    hasTeamScaledEffects: teamScaledEntryKeys.length > 0,
  };
}

