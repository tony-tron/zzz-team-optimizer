import type {
  AccountBenchmarkConfig,
  AgentInvestment,
  CalibrationOverrides,
  Character,
  CharacterInvestmentBreakdownRequest,
  CharacterInvestmentBreakdownResult,
  CharacterInvestmentTierImpact,
  CompactTeamSummary,
  DistinctTeamsCombination,
  DistinctTeamsRequest,
  EffectBlock,
  EndgamePresetBreakdownEntry,
  EndgameStageSlot,
  EndgameTierListPresetInput,
  EndgameVerticalUpgradeEntry,
  EndgameWhoToBuildEntry,
  EndgameWhoToBuildRequest,
  EndgameWhoToBuildResult,
  GeneralPullAdvisorRequest,
  GeneralPullAdvisorResult,
  InvestmentEntryKey,
  InvestmentTierModifier,
  MindscapeTierKey,
  PotentialLevel,
  PotentialTierKey,
  PullAdvisorImprovedTeam,
  PullUpgradeKind,
  PullUpgradeOption,
  ResolvedAgentInvestment,
  SynergyDuoRecommendation,
  TierListBreakpoint,
  TierListParams,
  WEnginePhase,
  WEngineTierKey,
  WhatIfSimulationResult,
  WhoToBuildRecommendation,
  WhoToBuildResult,
} from '@/types';
import {
  createAccountStrengthAdvisorContext,
  evaluateAccountStrengthSnapshot,
  tryCompileDirectTripleBlockList,
  type AccountStrengthDuoCandidateInput,
  type DirectTripleEvalFn,
} from './accountStrength';
import { cloneMask, createMask, hasBit, popCount, setBit } from './bitset';
import { resolveEngineConstant } from './calibration';
import {
  buildNeutralSlotCacheFromIds,
  precomputeEndgameSlotCache,
  slicePrecomputedSlotCache,
  solveDistinctTeams,
  type PrecomputedEndgameSlotCache,
} from './distinctTeams';
import { compileEffectBlocks } from './effectCompiler';
import { roundToCent, type OptimizerEngine } from './scoring';
import {
  buildCharRuntimeParams,
  createFormulaCacheContext,
  defaultInvestmentForCharacter,
  getEffectiveAgentInvestment,
  getWEnginePhaseModifierEntry,
  hasAwakenedPotential,
  isFreeInvestmentCharacter,
  isStandardSRankBaseline,
  normalizeInvestmentTierModifier,
  resolveActiveInvestmentModifiers,
  wEnginePhaseEntryKey,
  type CharRuntimeParams,
  type ResolvedActiveInvestment,
  type TeamInstance,
} from './team';
import {
  applyWheelchairPenalty,
  computeMetaFlexibilityScore,
  computePairBestStrengths,
  computePoolTierDenominators,
  computeRepresentativeTeamStrengthFromFloat64Range,
  computeRepresentativeTeamStrengthFromSortedDesc,
  computeTierList,
  createIncrementalPoolTierDenominatorResolver,
  pairBestKey,
  resolveEffectiveMetaFlexibilityCurve,
  resolveEffectiveMetaThreshold,
  resolveEffectiveWheelchairPenaltyTolerance,
  resolveEffectiveWheelchairPenaltyWeight,
  type IncrementalPoolTierDenominatorResolver,
  type PoolTierDenominators,
} from './tierList';

export const EXPECTED_PULLS_LIMITED_CHARACTER = 93.45; // 0.6% base, soft pity 74, hard 90, 50/50
export const EXPECTED_PULLS_LIMITED_WENGINE = 62.37; // 1.0% base, soft pity 65, hard 80, 75/25
export const LIMITED_WENGINE_PULL_COST = 0.67; // 62.37 / 93.45 ≈ 2/3 of a limited agent pull
export const TWO_PULL_WITH_SIG_COST = 1.67; // 1.0 + 0.67 (~156 expected pulls)

function lowestTierName(params: TierListParams): string {
  if (params.breakpoints.length === 0) return 'Tier 4';
  const sorted = [...params.breakpoints].sort((a, b) => a.minScore - b.minScore);
  return sorted[0]?.tier ?? 'Tier 4';
}

function resolveTierFromSortedBreakpoints(
  tierScore: number,
  sortedBreakpoints: readonly TierListBreakpoint[]
): string {
  for (let i = 0; i < sortedBreakpoints.length; i++) {
    const bp = sortedBreakpoints[i]!;
    if (bp.minScore <= tierScore) {
      return bp.tier;
    }
  }
  return sortedBreakpoints[sortedBreakpoints.length - 1]?.tier ?? 'Tier 4';
}

function emptyRecommendation(
  characterId: string,
  params: TierListParams
): WhoToBuildRecommendation {
  return {
    characterId,
    numMetaTeams: 0,
    maxTeamStrength: 0,
    tierScore: 0,
    tier: lowestTierName(params),
    strongestTeams: [],
  };
}

function areStringListsEqual(
  a: readonly string[],
  b: readonly string[]
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function hasModifierContent(
  rawEntry?: InvestmentTierModifier | readonly EffectBlock[]
): boolean {
  if (!rawEntry) return false;
  const norm = normalizeInvestmentTierModifier(rawEntry);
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
  if (norm.effects && norm.effects.some((e) => e.enabled !== false)) {
    return true;
  }
  return false;
}

function compileTargetInvestmentEvaluator(
  character: Character,
  targetInvestment: AgentInvestment,
  calibrationOverrides?: CalibrationOverrides
): {
  resolved: ResolvedActiveInvestment;
  effectiveTags: readonly string[];
  needsTeam: boolean;
  evalDelta: (team: TeamInstance) => number;
  evalDirectDelta: DirectTripleEvalFn | null;
} {
  const resolved = resolveActiveInvestmentModifiers(
    character,
    targetInvestment,
    true
  );
  const effectiveTags =
    resolved.tagsToAdd.length > 0
      ? Array.from(new Set([...character.tags, ...resolved.tagsToAdd]))
      : character.tags;
  const compileOpts = {
    selfCharacterName: character.name,
    calibrationOverrides,
  };
  const evalPos =
    resolved.effects.length > 0
      ? compileEffectBlocks(resolved.effects, compileOpts)
      : null;
  const evalMiss =
    resolved.missingEffects.length > 0
      ? compileEffectBlocks(resolved.missingEffects, compileOpts)
      : null;
  const baseDelta = resolved.baseStrengthDelta;
  const needsTeam = evalPos !== null || evalMiss !== null;
  const hasAny = baseDelta !== 0 || needsTeam;
  const evalDelta = hasAny
    ? (team: TeamInstance): number =>
        roundToCent(
          baseDelta +
            (evalPos ? evalPos(team) : 0) -
            (evalMiss ? evalMiss(team) : 0)
        )
    : (): number => 0;

  let evalDirectDelta: DirectTripleEvalFn | null = null;
  if (!hasAny) {
    evalDirectDelta = () => 0;
  } else {
    const directPos =
      resolved.effects.length > 0
        ? tryCompileDirectTripleBlockList(
            resolved.effects,
            calibrationOverrides,
            character.name
          )
        : null;
    const directMiss =
      resolved.missingEffects.length > 0
        ? tryCompileDirectTripleBlockList(
            resolved.missingEffects,
            calibrationOverrides,
            character.name
          )
        : null;
    if (
      (resolved.effects.length === 0 || directPos !== null) &&
      (resolved.missingEffects.length === 0 || directMiss !== null)
    ) {
      evalDirectDelta = (p0, p1, p2, f0, f1, f2, cf, bv0, bv1, bv2) =>
        roundToCent(
          baseDelta +
            (directPos
              ? directPos(p0, p1, p2, f0, f1, f2, cf, bv0, bv1, bv2)
              : 0) -
            (directMiss
              ? directMiss(p0, p1, p2, f0, f1, f2, cf, bv0, bv1, bv2)
              : 0)
        );
    }
  }

  return { resolved, effectiveTags, needsTeam, evalDelta, evalDirectDelta };
}

function tryEvalDirectTeamDelta(
  evalDirect: DirectTripleEvalFn,
  tid: number,
  teamChars: Uint16Array,
  charParams: readonly CharRuntimeParams[],
  crowdingThreshold: number,
  elementalWeight: number
): number | null {
  const off = tid * 3;
  const p0 = charParams[teamChars[off]!]!;
  const p1 = charParams[teamChars[off + 1]!]!;
  const p2 = charParams[teamChars[off + 2]!]!;
  if (p0._isDynamicChar || p1._isDynamicChar || p2._isDynamicChar) {
    return null;
  }
  const rawOnField = p0.onFieldDamage + p1.onFieldDamage + p2.onFieldDamage;
  const crowdFactor =
    rawOnField > crowdingThreshold ? crowdingThreshold / rawOnField : 1;
  const f0 = crowdFactor < 1 && p0.onFieldDamage > 0 ? crowdFactor : 1;
  const f1 = crowdFactor < 1 && p1.onFieldDamage > 0 ? crowdFactor : 1;
  const f2 = crowdFactor < 1 && p2.onFieldDamage > 0 ? crowdFactor : 1;
  const bv0 =
    f0 < 1
      ? (p0.damageFocus * f0 + p0.stunBuildup + p0.anomalyBuildup) *
        elementalWeight
      : p0._buffVal;
  const bv1 =
    f1 < 1
      ? (p1.damageFocus * f1 + p1.stunBuildup + p1.anomalyBuildup) *
        elementalWeight
      : p1._buffVal;
  const bv2 =
    f2 < 1
      ? (p2.damageFocus * f2 + p2.stunBuildup + p2.anomalyBuildup) *
        elementalWeight
      : p2._buffVal;
  return evalDirect(p0, p1, p2, f0, f1, f2, crowdFactor, bv0, bv1, bv2);
}

interface VerticalUpgradeSpec {
  id: string;
  characterId: string;
  upgradeKind: Exclude<PullUpgradeKind, 'newAgent'>;
  label: string;
  pullCost: number;
  costLabel: string;
  fromInvestment: ResolvedAgentInvestment;
  toInvestment: ResolvedAgentInvestment;
}

function enumerateVerticalUpgradeSpecs(
  character: Character,
  currentInv: ResolvedAgentInvestment
): VerticalUpgradeSpec[] {
  const mods = character.investmentModifiers;
  if (!mods) {
    return [];
  }

  const specs: VerticalUpgradeSpec[] = [];

  // Free Awakened Potential upgrade P(k) -> P6 when below P6 baseline
  if (
    hasAwakenedPotential(character) &&
    currentInv.potential !== undefined &&
    currentInv.potential < 6
  ) {
    let hasAnyMissingPotentialContent = false;
    for (let p = currentInv.potential + 1; p <= 6; p++) {
      if (hasModifierContent(mods.potentials?.[p as PotentialTierKey])) {
        hasAnyMissingPotentialContent = true;
        break;
      }
    }
    if (hasAnyMissingPotentialContent) {
      specs.push({
        id: `ver:${character.id}:P${currentInv.potential}->P6`,
        characterId: character.id,
        upgradeKind: 'potential',
        label: `P${currentInv.potential}→P6`,
        pullCost: 0,
        costLabel: 'Free (Potential)',
        fromInvestment: { ...currentInv },
        toInvestment: { ...currentInv, potential: 6 },
      });
    }
  }

  if (isFreeInvestmentCharacter(character)) {
    const baseline = defaultInvestmentForCharacter(character);
    if (currentInv.mindscape < baseline.mindscape) {
      let hasAnyMissingMindscape = false;
      for (let m = currentInv.mindscape + 1; m <= baseline.mindscape; m++) {
        if (hasModifierContent(mods.mindscapes?.[m as MindscapeTierKey])) {
          hasAnyMissingMindscape = true;
          break;
        }
      }
      if (hasAnyMissingMindscape) {
        specs.push({
          id: `ver:${character.id}:M${currentInv.mindscape}->M${baseline.mindscape}`,
          characterId: character.id,
          upgradeKind: 'mindscapeJump',
          label: `M${currentInv.mindscape}→M${baseline.mindscape}`,
          pullCost: 0,
          costLabel: 'Free (Story)',
          fromInvestment: { ...currentInv },
          toInvestment: { ...currentInv, mindscape: baseline.mindscape },
        });
      }
    }

    if (currentInv.wEnginePhase < baseline.wEnginePhase) {
      let hasAnyMissingWEngine = false;
      for (let w = currentInv.wEnginePhase + 1; w <= baseline.wEnginePhase; w++) {
        if (hasModifierContent(getWEnginePhaseModifierEntry(mods, w as WEngineTierKey))) {
          hasAnyMissingWEngine = true;
          break;
        }
      }
      if (hasAnyMissingWEngine) {
        specs.push({
          id: `ver:${character.id}:W${currentInv.wEnginePhase}->W${baseline.wEnginePhase}`,
          characterId: character.id,
          upgradeKind: 'sigWEngine',
          label: `W${currentInv.wEnginePhase}→W${baseline.wEnginePhase}`,
          pullCost: 0,
          costLabel: 'Free (Story)',
          fromInvestment: { ...currentInv },
          toInvestment: {
            ...currentInv,
            wEnginePhase: baseline.wEnginePhase,
            hasSigWEngine: baseline.wEnginePhase >= 1,
          },
        });
      }
    }

    return specs;
  }

  if (character.rank === 'S') {
    // +W1 Signature W-Engine (~0.67 pull) or next Overclock W(k) -> W(k+1) (~0.67 pull)
    if (currentInv.wEnginePhase === 0) {
      if (hasModifierContent(getWEnginePhaseModifierEntry(mods, 1))) {
        specs.push({
          id: `ver:${character.id}:sigWEngine`,
          characterId: character.id,
          upgradeKind: 'sigWEngine',
          label: '+W1',
          pullCost: LIMITED_WENGINE_PULL_COST,
          costLabel: '~62 pulls',
          fromInvestment: { ...currentInv },
          toInvestment: { ...currentInv, wEnginePhase: 1, hasSigWEngine: true },
        });
      }
    } else if (currentInv.wEnginePhase < 5) {
      const nextW = (currentInv.wEnginePhase + 1) as WEngineTierKey;
      if (hasModifierContent(getWEnginePhaseModifierEntry(mods, nextW))) {
        specs.push({
          id: `ver:${character.id}:W${currentInv.wEnginePhase}->W${nextW}`,
          characterId: character.id,
          upgradeKind: 'sigWEngine',
          label: `W${currentInv.wEnginePhase}→W${nextW}`,
          pullCost: LIMITED_WENGINE_PULL_COST,
          costLabel: '~62 pulls',
          fromInvestment: { ...currentInv },
          toInvestment: {
            ...currentInv,
            wEnginePhase: nextW,
            hasSigWEngine: true,
          },
        });
      }
    }

    // Next Mindscape M(k) -> M(k+1) (1 pull)
    if (currentInv.mindscape < 6) {
      const nextM = (currentInv.mindscape + 1) as MindscapeTierKey;
      if (hasModifierContent(mods.mindscapes?.[nextM])) {
        specs.push({
          id: `ver:${character.id}:M${currentInv.mindscape}->M${nextM}`,
          characterId: character.id,
          upgradeKind: 'mindscape',
          label: `M${currentInv.mindscape}→M${nextM}`,
          pullCost: 1,
          costLabel: '~93 pulls',
          fromInvestment: { ...currentInv },
          toInvestment: { ...currentInv, mindscape: nextM },
        });
      }
    }

    // Optional 2-pull stopping point M0 -> M2
    if (
      currentInv.mindscape === 0 &&
      hasModifierContent(mods.mindscapes?.[2])
    ) {
      specs.push({
        id: `ver:${character.id}:M0->M2`,
        characterId: character.id,
        upgradeKind: 'mindscapeJump',
        label: 'M0→M2',
        pullCost: 2,
        costLabel: '~187 pulls',
        fromInvestment: { ...currentInv },
        toInvestment: { ...currentInv, mindscape: 2 },
      });
    }

    // Optional 2-pull combo M(k)W0 -> M(k+1)W1 (+M1 + Sig W-Engine)
    if (
      currentInv.wEnginePhase === 0 &&
      currentInv.mindscape < 6 &&
      hasModifierContent(getWEnginePhaseModifierEntry(mods, 1))
    ) {
      const nextM = (currentInv.mindscape + 1) as MindscapeTierKey;
      if (hasModifierContent(mods.mindscapes?.[nextM])) {
        specs.push({
          id: `ver:${character.id}:M${currentInv.mindscape}W0->M${nextM}W1`,
          characterId: character.id,
          upgradeKind: 'comboUpgrade',
          label: `M${currentInv.mindscape}W0→M${nextM}W1`,
          pullCost: TWO_PULL_WITH_SIG_COST,
          costLabel: '~156 pulls',
          fromInvestment: { ...currentInv },
          toInvestment: {
            ...currentInv,
            mindscape: nextM,
            wEnginePhase: 1,
            hasSigWEngine: true,
          },
        });
      }
    }
  } else {
    // A-Rank ->W5 stopping point when lowered below baseline
    if (currentInv.wEnginePhase < 5) {
      let hasAnyMissingWContent = false;
      for (let w = currentInv.wEnginePhase + 1; w <= 5; w++) {
        if (hasModifierContent(getWEnginePhaseModifierEntry(mods, w as WEngineTierKey))) {
          hasAnyMissingWContent = true;
          break;
        }
      }
      if (hasAnyMissingWContent) {
        const missingCopies = 5 - currentInv.wEnginePhase;
        specs.push({
          id: `ver:${character.id}:W${currentInv.wEnginePhase}->W5`,
          characterId: character.id,
          upgradeKind: 'sigWEngine',
          label: `W${currentInv.wEnginePhase}→W5`,
          pullCost: missingCopies,
          costLabel:
            missingCopies === 1
              ? '1 A-Rank W-Engine'
              : `${missingCopies} A-Rank W-Engines`,
          fromInvestment: { ...currentInv },
          toInvestment: { ...currentInv, wEnginePhase: 5, hasSigWEngine: true },
        });
      }
    }

    // A-Rank ->M6 stopping point
    if (currentInv.mindscape < 6) {
      let hasAnyMissingContent = false;
      for (let m = currentInv.mindscape + 1; m <= 6; m++) {
        if (hasModifierContent(mods.mindscapes?.[m as MindscapeTierKey])) {
          hasAnyMissingContent = true;
          break;
        }
      }
      if (hasAnyMissingContent) {
        const missingCopies = 6 - currentInv.mindscape;
        specs.push({
          id: `ver:${character.id}:M${currentInv.mindscape}->M6`,
          characterId: character.id,
          upgradeKind: 'mindscapeJump',
          label: `M${currentInv.mindscape}→M6`,
          pullCost: missingCopies,
          costLabel:
            missingCopies === 1
              ? '1 A-Rank Copy'
              : `${missingCopies} A-Rank Copies`,
          fromInvestment: { ...currentInv },
          toInvestment: { ...currentInv, mindscape: 6 },
        });
      }
    }
  }

  return specs;
}

function mergeUniqueIds(
  primary?: readonly string[],
  extra?: readonly string[]
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  if (primary) {
    for (const id of primary) {
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  if (extra) {
    for (const id of extra) {
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}

/**
 * Runs `fn` with temporary investment overrides applied on `engine`, always
 * restoring `engine`'s exact prior investments and `applyInvestments` flag
 * in a `try/finally` block.
 */
function withTemporaryInvestments<T>(
  engine: OptimizerEngine,
  overrides: Readonly<Record<string, AgentInvestment>> | undefined,
  fn: (didChangeInvestments: boolean) => T
): T {
  if (!overrides) {
    return fn(false);
  }
  const overrideEntries = Object.entries(overrides);
  if (overrideEntries.length === 0) {
    return fn(false);
  }

  const origInvestments = engine.getInvestments();
  const origApply = engine.getApplyInvestments();
  const characters = engine.getCharacters();

  const merged: Record<string, AgentInvestment> = origApply
    ? { ...origInvestments }
    : {};
  let hasEffectiveDiff = false;

  for (const [cid, inv] of overrideEntries) {
    const idx = engine.getCharIndex(cid);
    if (idx < 0) continue;
    const char = characters[idx]!;
    const before = getEffectiveAgentInvestment(char, origInvestments, origApply);
    merged[cid] = { ...inv };
    const after = getEffectiveAgentInvestment(char, merged, true);
    if (
      before.mindscape !== after.mindscape ||
      before.wEnginePhase !== after.wEnginePhase ||
      before.hasSigWEngine !== after.hasSigWEngine ||
      before.potential !== after.potential
    ) {
      hasEffectiveDiff = true;
    }
  }

  if (!hasEffectiveDiff) {
    return fn(false);
  }

  engine.setInvestments(merged, true);
  try {
    return fn(true);
  } finally {
    engine.setInvestments(origInvestments, origApply);
  }
}

export function computeWhoToBuild(
  engine: OptimizerEngine,
  params: TierListParams,
  candidateIds: readonly string[],
  whatIfCandidateIds?: readonly string[],
  whatIfInvestments?: Readonly<Record<string, AgentInvestment>>,
  accountBenchmark?: AccountBenchmarkConfig
): WhoToBuildResult {
  const t0 = performance.now();
  const baseBuiltMask = engine.getBuiltMask();

  const evalParams: TierListParams = {
    ...params,
    onlyIncludeBuilt: true,
    onlyIncludeReleased: false,
  };

  const recommendations: WhoToBuildRecommendation[] = [];

  for (const candidateId of candidateIds) {
    const idx = engine.getCharIndex(candidateId);
    if (idx < 0) {
      recommendations.push(emptyRecommendation(candidateId, params));
      continue;
    }

    const tempMask = cloneMask(baseBuiltMask);
    setBit(tempMask, idx);

    const tierResult = computeTierList(engine, evalParams, {
      overrideBuiltMask: tempMask,
    });
    const entry = tierResult.entries.find((e) => e.characterId === candidateId);

    if (!entry) {
      recommendations.push(emptyRecommendation(candidateId, params));
    } else {
      recommendations.push({
        characterId: entry.characterId,
        numMetaTeams: entry.numMetaTeams,
        maxTeamStrength: entry.maxTeamStrength,
        tierScore: entry.tierScore,
        tier: entry.tier,
        strongestTeams: entry.strongestTeams,
      });
    }
  }

  recommendations.sort(
    (a, b) =>
      b.tierScore - a.tierScore ||
      b.maxTeamStrength - a.maxTeamStrength ||
      a.characterId.localeCompare(b.characterId)
  );

  const effectiveWhatIfIds = mergeUniqueIds(
    whatIfCandidateIds,
    whatIfInvestments ? Object.keys(whatIfInvestments) : undefined
  );

  let whatIfSimulation: WhatIfSimulationResult | undefined;
  if (effectiveWhatIfIds.length > 0) {
    const wt0 = performance.now();
    const accountStrengthBefore = evaluateAccountStrengthSnapshot(
      engine,
      accountBenchmark,
      baseBuiltMask
    );

    whatIfSimulation = withTemporaryInvestments(
      engine,
      whatIfInvestments,
      () => {
        const combinedMask = cloneMask(baseBuiltMask);
        const candidateIndexSet = new Set<number>();
        for (const cid of effectiveWhatIfIds) {
          const idx = engine.getCharIndex(cid);
          if (idx >= 0) {
            setBit(combinedMask, idx);
            candidateIndexSet.add(idx);
          }
        }

        const accountStrengthAfter = evaluateAccountStrengthSnapshot(
          engine,
          accountBenchmark,
          combinedMask
        );
        const deltaAccountStrength = roundToCent(
          accountStrengthAfter.overallScore - accountStrengthBefore.overallScore
        );

        const combinedTierResult = computeTierList(engine, evalParams, {
          overrideBuiltMask: combinedMask,
        });
        const byId = new Map(
          combinedTierResult.entries.map((e) => [e.characterId, e])
        );

        const simRecs: WhoToBuildRecommendation[] = effectiveWhatIfIds.map(
          (cid) => {
            const entry = byId.get(cid);
            if (!entry) return emptyRecommendation(cid, params);
            return {
              characterId: entry.characterId,
              numMetaTeams: entry.numMetaTeams,
              maxTeamStrength: entry.maxTeamStrength,
              tierScore: entry.tierScore,
              tier: entry.tier,
              strongestTeams: entry.strongestTeams,
            };
          }
        );

        simRecs.sort(
          (a, b) =>
            b.tierScore - a.tierScore ||
            b.maxTeamStrength - a.maxTeamStrength ||
            a.characterId.localeCompare(b.characterId)
        );

        const combinedTeamIds = engine.getFilteredValidTeamIds({
          onlyIncludeBuilt: true,
          onlyIncludeReleased: false,
          overrideBuiltMask: combinedMask,
        });

        const strengths = engine.getTeamStrengths();
        const teamChars = engine.getTeamCharIndices();
        const characters = engine.getCharacters();
        const threshold = resolveEffectiveMetaThreshold(
          engine,
          { ...params, onlyIncludeBuilt: true, onlyIncludeReleased: false },
          combinedMask
        );

        let combinedMetaTeamsCount = 0;
        const combinedBestTeams: CompactTeamSummary[] = [];
        let pairedMetaTeamsCount = 0;
        const pairedBestTeams: CompactTeamSummary[] = [];

        for (let pos = 0; pos < combinedTeamIds.length; pos++) {
          const tid = combinedTeamIds[pos]!;
          const cOff = tid * 3;
          const i0 = teamChars[cOff]!;
          const i1 = teamChars[cOff + 1]!;
          const i2 = teamChars[cOff + 2]!;

          let matchedCount = 0;
          if (candidateIndexSet.has(i0)) matchedCount++;
          if (candidateIndexSet.has(i1)) matchedCount++;
          if (candidateIndexSet.has(i2)) matchedCount++;

          // Include teams containing at least 1 simulated agent (new pull or built upgrade)
          if (matchedCount === 0) continue;

          const strength = strengths[tid]!;
          if (strength >= threshold) {
            combinedMetaTeamsCount++;
          }
          if (combinedBestTeams.length < 10) {
            combinedBestTeams.push({
              teamId: tid,
              characterIds: [
                characters[i0]!.id,
                characters[i1]!.id,
                characters[i2]!.id,
              ],
              totalStrength: strength,
            });
          }

          if (candidateIndexSet.size >= 2 && matchedCount >= 2) {
            if (strength >= threshold) {
              pairedMetaTeamsCount++;
            }
            if (pairedBestTeams.length < 10) {
              pairedBestTeams.push({
                teamId: tid,
                characterIds: [
                  characters[i0]!.id,
                  characters[i1]!.id,
                  characters[i2]!.id,
                ],
                totalStrength: strength,
              });
            }
          }
        }

        return {
          candidateIds: effectiveWhatIfIds.slice(),
          ...(whatIfInvestments && Object.keys(whatIfInvestments).length > 0
            ? { whatIfInvestments: { ...whatIfInvestments } }
            : {}),
          recommendations: simRecs,
          combinedMetaTeamsCount,
          combinedBestTeams,
          ...(candidateIndexSet.size >= 2
            ? { pairedMetaTeamsCount, pairedBestTeams }
            : {}),
          accountStrengthBefore,
          accountStrengthAfter,
          deltaAccountStrength,
          computeTimeMs: performance.now() - wt0,
        };
      }
    );
  }

  return {
    recommendations,
    ...(whatIfSimulation ? { whatIfSimulation } : {}),
    computeTimeMs: performance.now() - t0,
  };
}

function makeNeutralSlots(count: number): EndgameStageSlot[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `neutral-${idx + 1}`,
    name: `Squad ${idx + 1}`,
    weak: [],
    resistant: [],
    effects: [],
  }));
}

function sortPullUpgradeOptions(options: PullUpgradeOption[]): void {
  options.sort(
    (a, b) =>
      (b.deltaAccountStrengthPerPull ?? 0) -
        (a.deltaAccountStrengthPerPull ?? 0) ||
      (b.deltaAccountStrength ?? 0) - (a.deltaAccountStrength ?? 0) ||
      b.deltaTop3PerPull - a.deltaTop3PerPull ||
      b.deltaTop3Strength - a.deltaTop3Strength ||
      (b.deltaTierScorePctPerPull ?? 0) - (a.deltaTierScorePctPerPull ?? 0) ||
      b.deltaPeakStrength - a.deltaPeakStrength ||
      b.deltaMetaTeamsCount - a.deltaMetaTeamsCount ||
      a.id.localeCompare(b.id)
  );
}

/**
 * Evaluates BOTH Horizontal (New Unbuilt Agent) and Vertical (Built Agent
 * Mindscape / Signature W-Engine) upgrades on an apples-to-apples account scale
 * using Top-K (up to 3) Distinct Neutral Built Teams, Peak Team Strength, and
 * Meta Teams Count — without ever mutating `engine` state.
 */
export function computeGeneralPullAdvisor(
  engine: OptimizerEngine,
  req: GeneralPullAdvisorRequest
): GeneralPullAdvisorResult {
  const t0 = performance.now();
  const characters = engine.getCharacters();
  const charParams = engine.getCharParams();
  const n = characters.length;
  const baseBuiltMask = engine.getBuiltMask();
  const strengths = engine.getTeamStrengths();
  const teamChars = engine.getTeamCharIndices();
  const investments = engine.getInvestments();
  const applyInvestments = engine.getApplyInvestments();
  const calibrationOverrides = engine.getCalibrationOverrides();
  const engineOverrides = engine.getEngineOverrides();
  const crowdingThreshold = resolveEngineConstant(
    'damageCrowdingThreshold',
    engineOverrides
  );
  const elementalWeight = resolveEngineConstant(
    'elementalModWeight',
    engineOverrides
  );

  const includeHorizontal = req.includeHorizontal ?? true;
  const includeVertical = req.includeVertical ?? true;
  const includeUnreleased =
    req.includeUnreleased ?? !req.tierListParams.onlyIncludeReleased;
  const maxNeutralSlots = Math.max(
    1,
    Math.min(5, Math.floor(req.maxNeutralSlots ?? 3))
  );

  const resolvedMetaThreshold = resolveEffectiveMetaThreshold(engine, {
    ...req.tierListParams,
    onlyIncludeBuilt: true,
    onlyIncludeReleased: false,
  });

  const builtCount = popCount(baseBuiltMask);
  const baselineSlotCount =
    builtCount >= 3 ? Math.min(maxNeutralSlots, Math.floor(builtCount / 3)) : 0;

  const builtTeamIds = engine.getFilteredValidTeamIds({
    onlyIncludeBuilt: true,
    onlyIncludeReleased: false,
  });
  const builtPoolCount = builtTeamIds.length;

  const baselinePeakStrength =
    builtPoolCount > 0 ? roundToCent(strengths[builtTeamIds[0]!]!) : 0;

  const wcWeight = resolveEffectiveWheelchairPenaltyWeight(req.tierListParams);
  const wcTol = resolveEffectiveWheelchairPenaltyTolerance(req.tierListParams);
  const baseBuiltPairBest =
    wcWeight > 0 && builtPoolCount > 0
      ? computePairBestStrengths(builtTeamIds, strengths, teamChars, n, false)
      : null;

  // One-pass baseline built stats: meta teams count and per-char pool indices
  let baselineMetaTeamsCount = 0;
  const builtPoolIndicesByChar: number[][] = Array.from({ length: n }, () => []);

  for (let p = 0; p < builtPoolCount; p++) {
    const tid = builtTeamIds[p]!;
    const str = strengths[tid]!;
    if (str >= resolvedMetaThreshold) baselineMetaTeamsCount++;

    const cOff = tid * 3;
    const i0 = teamChars[cOff]!;
    const i1 = teamChars[cOff + 1]!;
    const i2 = teamChars[cOff + 2]!;
    builtPoolIndicesByChar[i0]!.push(p);
    builtPoolIndicesByChar[i1]!.push(p);
    builtPoolIndicesByChar[i2]!.push(p);
  }

  const builtNeutralCache =
    baselineSlotCount >= 1
      ? buildNeutralSlotCacheFromIds(engine, baselineSlotCount, builtTeamIds)
      : null;

  const baselineNeutralReq: DistinctTeamsRequest | null =
    baselineSlotCount >= 1
      ? {
          slots: makeNeutralSlots(baselineSlotCount),
          onlyIncludeBuilt: true,
          onlyIncludeReleased: false,
          maxOptions: 1,
        }
      : null;

  const baselineTop3Lineup: DistinctTeamsCombination | null =
    baselineNeutralReq && builtNeutralCache
      ? solveDistinctTeams(engine, baselineNeutralReq, {
          precomputedSlotCache: builtNeutralCache,
          skipSlice: true,
        }).combinations[0] ?? null
      : null;

  const baselineTop3Strength = baselineTop3Lineup
    ? roundToCent(baselineTop3Lineup.totalStrength)
    : 0;

  const sortedBreakpoints = [...req.tierListParams.breakpoints].sort(
    (a, b) => b.minScore - a.minScore
  );
  const tierWeight = req.tierListParams.tierScoreStrongerWeight;
  const flexCurve = resolveEffectiveMetaFlexibilityCurve(req.tierListParams);
  const accountStrengthCtx = createAccountStrengthAdvisorContext(
    engine,
    req.accountBenchmark
  );

  const baseBuiltStrengths = new Float64Array(builtPoolCount);
  for (let p = 0; p < builtPoolCount; p++) {
    baseBuiltStrengths[p] = strengths[builtTeamIds[p]!]!;
  }
  let bestBuiltPairSum = 0;
  let bestBuiltPairMin = 0;
  if (baselineSlotCount === 3 && builtPoolCount >= 2) {
    const masksFlat = engine.getTeamMasksFlat();
    const wordCount = engine.getWordCount();
    for (let p1 = 0; p1 < builtPoolCount; p1++) {
      const s1 = baseBuiltStrengths[p1]!;
      if (s1 + s1 <= bestBuiltPairSum && s1 <= bestBuiltPairMin) break;
      const off1 = builtTeamIds[p1]! * wordCount;
      for (let p2 = p1 + 1; p2 < builtPoolCount; p2++) {
        const s2 = baseBuiltStrengths[p2]!;
        if (s1 + s2 <= bestBuiltPairSum && s2 <= bestBuiltPairMin) break;
        const off2 = builtTeamIds[p2]! * wordCount;
        let overlap = false;
        for (let w = 0; w < wordCount; w++) {
          if ((masksFlat[off1 + w]! & masksFlat[off2 + w]!) !== 0) {
            overlap = true;
            break;
          }
        }
        if (!overlap) {
          if (s1 + s2 > bestBuiltPairSum) bestBuiltPairSum = s1 + s2;
          if (s2 > bestBuiltPairMin) bestBuiltPairMin = s2;
          break;
        }
      }
    }
  }

  let cachedIncrementalDenomResolver: IncrementalPoolTierDenominatorResolver | null =
    null;
  const getIncrementalDenomResolver =
    (): IncrementalPoolTierDenominatorResolver => {
      if (!cachedIncrementalDenomResolver) {
        cachedIncrementalDenomResolver =
          createIncrementalPoolTierDenominatorResolver(
            builtTeamIds,
            baseBuiltStrengths,
            teamChars,
            n,
            req.tierListParams
          );
      }
      return cachedIncrementalDenomResolver;
    };

  const twoBuiltFrontierByMatePair = new Map<
    number,
    Array<{ tid1: number; v1: number; tid2: number; v2: number }>
  >();
  const frontierMasksFlat = engine.getTeamMasksFlat();
  const frontierWordCount = engine.getWordCount();
  const frontierHas1 = frontierWordCount >= 2;
  const frontierHas2 = frontierWordCount >= 3;
  const frontierHas3 = frontierWordCount === 4;

  const getTwoBuiltFrontierAvoidingMates = (
    mate1: number,
    mate2: number
  ): Array<{ tid1: number; v1: number; tid2: number; v2: number }> => {
    const key = pairBestKey(mate1, mate2, n);
    let frontier = twoBuiltFrontierByMatePair.get(key);
    if (frontier !== undefined) return frontier;
    frontier = [];
    if (builtPoolCount >= 2) {
      let maxV2 = -1;
      if (frontierWordCount <= 4) {
        const w1 = mate1 >>> 5;
        const b1 = (1 << (mate1 & 31)) >>> 0;
        const w2 = mate2 >>> 5;
        const b2 = (1 << (mate2 & 31)) >>> 0;
        const mm0 = (w1 === 0 ? b1 : 0) | (w2 === 0 ? b2 : 0);
        const mm1 = (w1 === 1 ? b1 : 0) | (w2 === 1 ? b2 : 0);
        const mm2 = (w1 === 2 ? b1 : 0) | (w2 === 2 ? b2 : 0);
        const mm3 = (w1 === 3 ? b1 : 0) | (w2 === 3 ? b2 : 0);

        for (let p1 = 0; p1 < builtPoolCount - 1; p1++) {
          if (maxV2 >= 0 && baseBuiltStrengths[p1 + 1]! <= maxV2) break;
          const tid1 = builtTeamIds[p1]!;
          const off1 = tid1 * frontierWordCount;
          const m1a = frontierMasksFlat[off1]!;
          const m1b = frontierHas1 ? frontierMasksFlat[off1 + 1]! : 0;
          const m1c = frontierHas2 ? frontierMasksFlat[off1 + 2]! : 0;
          const m1d = frontierHas3 ? frontierMasksFlat[off1 + 3]! : 0;
          if (
            (m1a & mm0) !== 0 ||
            (frontierHas1 && (m1b & mm1) !== 0) ||
            (frontierHas2 && (m1c & mm2) !== 0) ||
            (frontierHas3 && (m1d & mm3) !== 0)
          ) {
            continue;
          }
          const u0 = m1a | mm0;
          const u1 = m1b | mm1;
          const u2 = m1c | mm2;
          const u3 = m1d | mm3;
          const v1 = baseBuiltStrengths[p1]!;

          for (let p2 = p1 + 1; p2 < builtPoolCount; p2++) {
            const v2 = baseBuiltStrengths[p2]!;
            if (maxV2 >= 0 && v2 <= maxV2) break;
            const tid2 = builtTeamIds[p2]!;
            const off2 = tid2 * frontierWordCount;
            if (
              (u0 & frontierMasksFlat[off2]!) !== 0 ||
              (frontierHas1 && (u1 & frontierMasksFlat[off2 + 1]!) !== 0) ||
              (frontierHas2 && (u2 & frontierMasksFlat[off2 + 2]!) !== 0) ||
              (frontierHas3 && (u3 & frontierMasksFlat[off2 + 3]!) !== 0)
            ) {
              continue;
            }
            frontier.push({ tid1, v1, tid2, v2 });
            maxV2 = v2;
            break;
          }
        }
      } else {
        for (let p1 = 0; p1 < builtPoolCount - 1; p1++) {
          if (maxV2 >= 0 && baseBuiltStrengths[p1 + 1]! <= maxV2) break;
          const tid1 = builtTeamIds[p1]!;
          const off1 = tid1 * frontierWordCount;
          let ov1 = false;
          for (let w = 0; w < frontierWordCount; w++) {
            const m = frontierMasksFlat[off1 + w]!;
            if (w === mate1 >>> 5 && (m & (1 << (mate1 & 31))) !== 0) {
              ov1 = true;
              break;
            }
            if (w === mate2 >>> 5 && (m & (1 << (mate2 & 31))) !== 0) {
              ov1 = true;
              break;
            }
          }
          if (ov1) continue;
          const v1 = baseBuiltStrengths[p1]!;

          for (let p2 = p1 + 1; p2 < builtPoolCount; p2++) {
            const v2 = baseBuiltStrengths[p2]!;
            if (maxV2 >= 0 && v2 <= maxV2) break;
            const tid2 = builtTeamIds[p2]!;
            const off2 = tid2 * frontierWordCount;
            let ov2 = false;
            for (let w = 0; w < frontierWordCount; w++) {
              const m2 = frontierMasksFlat[off2 + w]!;
              if ((frontierMasksFlat[off1 + w]! & m2) !== 0) {
                ov2 = true;
                break;
              }
              if (w === mate1 >>> 5 && (m2 & (1 << (mate1 & 31))) !== 0) {
                ov2 = true;
                break;
              }
              if (w === mate2 >>> 5 && (m2 & (1 << (mate2 & 31))) !== 0) {
                ov2 = true;
                break;
              }
            }
            if (ov2) continue;
            frontier.push({ tid1, v1, tid2, v2 });
            maxV2 = v2;
            break;
          }
        }
      }
    }
    twoBuiltFrontierByMatePair.set(key, frontier);
    return frontier;
  };

  const horizontalOptions: PullUpgradeOption[] = [];
  const verticalOptions: PullUpgradeOption[] = [];
  const duoCandidates: AccountStrengthDuoCandidateInput[] = [];

  // 1. Horizontal (New Unbuilt Agent) Options
  if (includeHorizontal) {
    const horizontalIds: string[] = [];
    if (req.candidateIds && req.candidateIds.length > 0) {
      for (const cid of req.candidateIds) {
        const idx = engine.getCharIndex(cid);
        if (idx >= 0) horizontalIds.push(cid);
      }
    } else {
      for (let i = 0; i < n; i++) {
        const char = characters[i]!;
        if (hasBit(baseBuiltMask, i)) continue;
        if (!includeUnreleased && !char.released) continue;
        horizontalIds.push(char.id);
      }
    }

    const neutralSlotsByK = new Map<number, EndgameStageSlot[]>();
    const getNeutralSlots = (k: number): EndgameStageSlot[] => {
      let slots = neutralSlotsByK.get(k);
      if (!slots) {
        slots = makeNeutralSlots(k);
        neutralSlotsByK.set(k, slots);
      }
      return slots;
    };

    const horizBufCap = builtPoolCount + Math.max(256, builtCount * builtCount);
    let horizPoolTeamIdsBuf = new Int32Array(horizBufCap);
    let horizPoolStrengthsBuf = new Float64Array(horizBufCap);
    horizPoolTeamIdsBuf.set(builtTeamIds, 0);
    horizPoolStrengthsBuf.set(baseBuiltStrengths, 0);

    for (const cid of horizontalIds) {
      const candIdx = engine.getCharIndex(cid);
      if (candIdx < 0) continue;
      const char = characters[candIdx]!;
      const alreadyBuilt = hasBit(baseBuiltMask, candIdx);
      const baselineInv = defaultInvestmentForCharacter(char);
      const curInv = getEffectiveAgentInvestment(
        char,
        investments,
        applyInvestments
      );
      const targetInv = isStandardSRankBaseline(char) ? curInv : baselineInv;
      const isFreeWelfare = isFreeInvestmentCharacter(char);
      const basePullCost = isFreeWelfare ? 0 : char.rank === 'A' ? 0 : 1;
      if (!alreadyBuilt && basePullCost > 0) {
        duoCandidates.push({
          charIdx: candIdx,
          pullCost: basePullCost,
          targetInvestment: targetInv,
        });
      }
      const baseCostLabel = isFreeWelfare
        ? 'Free (M6W5)'
        : char.rank === 'A'
          ? 'A-Rank (M6W5)'
          : '~93 pulls';
      const invTag = `M${targetInv.mindscape}W${targetInv.wEnginePhase}`;
      const baseLabel = isFreeWelfare
        ? `New Agent (${invTag} Free)`
        : char.rank === 'A'
          ? 'New Agent (A-Rank)'
          : `New Agent (${invTag})`;

      const horizSpecs: Array<{
        id: string;
        specInv: ResolvedAgentInvestment;
        pullCost: number;
        costLabel: string;
        label: string;
      }> = [
        {
          id: `new:${char.id}`,
          specInv: targetInv,
          pullCost: basePullCost,
          costLabel: baseCostLabel,
          label: baseLabel,
        },
      ];

      if (!alreadyBuilt && char.rank === 'S' && !isFreeWelfare && char.investmentModifiers) {
        const mods = char.investmentModifiers;
        if (
          targetInv.wEnginePhase === 0 &&
          hasModifierContent(getWEnginePhaseModifierEntry(mods, 1))
        ) {
          horizSpecs.push({
            id: `new:${char.id}:W1`,
            specInv: { ...targetInv, wEnginePhase: 1, hasSigWEngine: true },
            pullCost: TWO_PULL_WITH_SIG_COST,
            costLabel: '~156 pulls',
            label: `New Agent (M${targetInv.mindscape}W1)`,
          });
        }
        if (targetInv.mindscape < 6) {
          const nextM = (targetInv.mindscape + 1) as MindscapeTierKey;
          if (hasModifierContent(mods.mindscapes?.[nextM])) {
            horizSpecs.push({
              id: `new:${char.id}:M${nextM}`,
              specInv: { ...targetInv, mindscape: nextM },
              pullCost: 2,
              costLabel: '~187 pulls',
              label: `New Agent (M${nextM}W${targetInv.wEnginePhase})`,
            });
          }
        }
      }

      const charAllTeams = engine.getCharTeamIds(candIdx);
      const candTeamIdsList: number[] = [];
      for (let m = 0; m < charAllTeams.length; m++) {
        const tid = charAllTeams[m]!;
        const cOff = tid * 3;
        const i0 = teamChars[cOff]!;
        const i1 = teamChars[cOff + 1]!;
        const i2 = teamChars[cOff + 2]!;

        if (i0 !== candIdx && !hasBit(baseBuiltMask, i0)) continue;
        if (i1 !== candIdx && !hasBit(baseBuiltMask, i1)) continue;
        if (i2 !== candIdx && !hasBit(baseBuiltMask, i2)) continue;
        candTeamIdsList.push(tid);
      }
      const candTeamIds = Int32Array.from(candTeamIdsList);
      let firstSpecTeams: TeamInstance[] | null = null;
      let lazySpecTeams: Array<TeamInstance | undefined> | null = null;
      const getLazyFirstSpecTeam = (j: number, tid: number): TeamInstance => {
        if (!lazySpecTeams) {
          lazySpecTeams = new Array<TeamInstance | undefined>(
            candTeamIds.length
          );
        }
        let team = lazySpecTeams[j];
        if (!team) {
          team = engine.buildTeamInstance(tid);
          lazySpecTeams[j] = team;
        }
        return team;
      };
      let firstSpecStrengths: Float64Array | null = null;
      let firstSpecParam: CharRuntimeParams | null = null;
      const extraCompiled = horizSpecs
        .slice(1)
        .map((s) =>
          compileTargetInvestmentEvaluator(char, s.specInv, calibrationOverrides)
        );

      for (let specIdx = 0; specIdx < horizSpecs.length; specIdx++) {
        const hSpec = horizSpecs[specIdx]!;
        const specInv = hSpec.specInv;
        const needsBaselineOverride =
          curInv.mindscape !== specInv.mindscape ||
          curInv.wEnginePhase !== specInv.wEnginePhase ||
          curInv.hasSigWEngine !== specInv.hasSigWEngine ||
          curInv.potential !== specInv.potential;

        // Scan ONLY filtered candidate teams containing candIdx with built teammates
        const candTeams: Array<{ tid: number; strength: number }> = [];
        const specStrengthsInCandOrder = new Float64Array(candTeamIds.length);
        let candMetaCount = 0;

        if (specIdx === 0) {
          const specParam = needsBaselineOverride
            ? buildCharRuntimeParams(char, candIdx, {
                investment: specInv,
                applyInvestments: true,
                calibrationOverrides,
              })
            : charParams[candIdx]!;
          const localCacheCtx = needsBaselineOverride
            ? createFormulaCacheContext()
            : null;

          firstSpecParam = specParam;
          firstSpecTeams = needsBaselineOverride
            ? new Array<TeamInstance>(candTeamIds.length)
            : null;
          firstSpecStrengths = new Float64Array(candTeamIds.length);

          for (let j = 0; j < candTeamIds.length; j++) {
            const tid = candTeamIds[j]!;
            let str: number;
            if (needsBaselineOverride) {
              const res = engine.computeTeamStrengthWithOverrideParam(
                tid,
                candIdx,
                specParam,
                localCacheCtx!
              );
              str = res.strength;
              firstSpecTeams![j] = res.team;
            } else {
              str = strengths[tid]!;
            }
            firstSpecStrengths[j] = str;
            specStrengthsInCandOrder[j] = str;
            candTeams.push({ tid, strength: str });
            if (!alreadyBuilt && str >= resolvedMetaThreshold) {
              candMetaCount++;
            }
          }
        } else {
          const compiled = extraCompiled[specIdx - 1]!;
          const tagsUnchanged =
            firstSpecParam !== null &&
            firstSpecStrengths !== null &&
            areStringListsEqual(
              firstSpecParam.effectiveTags,
              compiled.effectiveTags
            );

          if (
            tagsUnchanged &&
            !compiled.needsTeam &&
            !firstSpecParam!.hasActiveInvestment
          ) {
            const baseDelta = compiled.resolved.baseStrengthDelta;
            for (let j = 0; j < candTeamIds.length; j++) {
              const tid = candTeamIds[j]!;
              const str = roundToCent(firstSpecStrengths![j]! + baseDelta);
              specStrengthsInCandOrder[j] = str;
              candTeams.push({ tid, strength: str });
              if (!alreadyBuilt && str >= resolvedMetaThreshold) {
                candMetaCount++;
              }
            }
          } else if (
            tagsUnchanged &&
            !firstSpecParam!.hasActiveInvestment &&
            compiled.evalDirectDelta !== null
          ) {
            const evalDirect = compiled.evalDirectDelta;
            for (let j = 0; j < candTeamIds.length; j++) {
              const tid = candTeamIds[j]!;
              const dDelta = tryEvalDirectTeamDelta(
                evalDirect,
                tid,
                teamChars,
                charParams,
                crowdingThreshold,
                elementalWeight
              );
              const invDelta =
                dDelta !== null
                  ? dDelta
                  : compiled.evalDelta(
                      firstSpecTeams
                        ? firstSpecTeams[j]!
                        : getLazyFirstSpecTeam(j, tid)
                    );
              const str = roundToCent(firstSpecStrengths![j]! + invDelta);
              specStrengthsInCandOrder[j] = str;
              candTeams.push({ tid, strength: str });
              if (!alreadyBuilt && str >= resolvedMetaThreshold) {
                candMetaCount++;
              }
            }
          } else if (
            tagsUnchanged &&
            (firstSpecTeams !== null || !needsBaselineOverride)
          ) {
            const baseHasActive = firstSpecParam!.hasActiveInvestment;
            for (let j = 0; j < candTeamIds.length; j++) {
              const tid = candTeamIds[j]!;
              const team = firstSpecTeams
                ? firstSpecTeams[j]!
                : getLazyFirstSpecTeam(j, tid);
              const oldSelf = baseHasActive
                ? roundToCent(firstSpecParam!.evalInvestment(team))
                : 0;
              const str = roundToCent(
                firstSpecStrengths![j]! - oldSelf + compiled.evalDelta(team)
              );
              specStrengthsInCandOrder[j] = str;
              candTeams.push({ tid, strength: str });
              if (!alreadyBuilt && str >= resolvedMetaThreshold) {
                candMetaCount++;
              }
            }
          } else {
            const specParam = needsBaselineOverride
              ? buildCharRuntimeParams(char, candIdx, {
                  investment: specInv,
                  applyInvestments: true,
                  calibrationOverrides,
                })
              : null;
            const localCacheCtx = specParam ? createFormulaCacheContext() : null;
            for (let j = 0; j < candTeamIds.length; j++) {
              const tid = candTeamIds[j]!;
              const str = specParam
                ? engine.computeTeamStrengthWithOverrideParam(
                    tid,
                    candIdx,
                    specParam,
                    localCacheCtx!
                  ).strength
                : strengths[tid]!;
              specStrengthsInCandOrder[j] = str;
              candTeams.push({ tid, strength: str });
              if (!alreadyBuilt && str >= resolvedMetaThreshold) {
                candMetaCount++;
              }
            }
          }
        }

        candTeams.sort((a, b) => b.strength - a.strength || a.tid - b.tid);

        const newBuiltCount = alreadyBuilt ? builtCount : builtCount + 1;
        const evaluatedSlotCount =
          newBuiltCount >= 3
            ? Math.min(maxNeutralSlots, Math.floor(newBuiltCount / 3))
            : 0;
        const unlockedNewSquadSlot = evaluatedSlotCount > baselineSlotCount;

        let newTop3Lineup: DistinctTeamsCombination | null = null;
        let candDenoms: PoolTierDenominators | null = null;

        if (evaluatedSlotCount >= 1) {
          if (alreadyBuilt && !needsBaselineOverride) {
            newTop3Lineup = baselineTop3Lineup;
            if (candTeams.length > 0) {
              candDenoms = getIncrementalDenomResolver().baseDenoms;
            }
          } else {
            const totalPoolLen = alreadyBuilt
              ? builtPoolCount
              : builtPoolCount + candTeams.length;
            let poolTeamIds: Int32Array;
            let poolStrengths: Float64Array;

            if (alreadyBuilt) {
              poolTeamIds = new Int32Array(totalPoolLen);
              poolStrengths = new Float64Array(totalPoolLen);
              const overrideByTid = new Map<number, number>();
              for (const ct of candTeams) overrideByTid.set(ct.tid, ct.strength);
              for (let p = 0; p < builtPoolCount; p++) {
                const tid = builtTeamIds[p]!;
                poolTeamIds[p] = tid;
                poolStrengths[p] = overrideByTid.get(tid) ?? strengths[tid]!;
              }
            } else {
              if (totalPoolLen > horizPoolTeamIdsBuf.length) {
                horizPoolTeamIdsBuf = new Int32Array(totalPoolLen);
                horizPoolStrengthsBuf = new Float64Array(totalPoolLen);
                horizPoolTeamIdsBuf.set(builtTeamIds, 0);
                horizPoolStrengthsBuf.set(baseBuiltStrengths, 0);
              }
              for (let j = 0; j < candTeams.length; j++) {
                const ct = candTeams[j]!;
                horizPoolTeamIdsBuf[builtPoolCount + j] = ct.tid;
                horizPoolStrengthsBuf[builtPoolCount + j] = ct.strength;
              }
              poolTeamIds = horizPoolTeamIdsBuf.subarray(0, totalPoolLen);
              poolStrengths = horizPoolStrengthsBuf.subarray(0, totalPoolLen);
            }

            if (candTeams.length > 0) {
              candDenoms = alreadyBuilt
                ? computePoolTierDenominators(
                    poolTeamIds,
                    poolStrengths,
                    teamChars,
                    n,
                    req.tierListParams
                  )
                : getIncrementalDenomResolver().resolveWithCandidate(
                    candIdx,
                    candTeamIds,
                    specStrengthsInCandOrder,
                    poolTeamIds,
                    poolStrengths
                  );
            }

            const candBestStr = candTeams.length > 0 ? candTeams[0]!.strength : 0;
            let canSkipTop3Solve = false;
            if (
              !alreadyBuilt &&
              !unlockedNewSquadSlot &&
              baselineTop3Lineup !== null
            ) {
              if (candTeams.length === 0) {
                canSkipTop3Solve = true;
              } else if (
                evaluatedSlotCount === 3 &&
                baselineSlotCount === 3 &&
                builtPoolCount >= 2
              ) {
                const ubMin = Math.min(candBestStr, bestBuiltPairMin);
                const ubTot = candBestStr + bestBuiltPairSum;
                const ubSort = 0.5 * ubMin + (0.5 * ubTot) / 3;
                canSkipTop3Solve =
                  ubSort < baselineTop3Lineup.sortScore - 1e-6 ||
                  (Math.abs(ubSort - baselineTop3Lineup.sortScore) <= 1e-6 &&
                    ubTot <= baselineTop3Lineup.totalStrength - 1e-6);
              } else {
                const optimisticTop3Sort =
                  evaluatedSlotCount > 0
                    ? 0.5 * candBestStr +
                      (0.5 *
                        (candBestStr +
                          (evaluatedSlotCount - 1) * baselinePeakStrength)) /
                        evaluatedSlotCount
                    : 0;
                canSkipTop3Solve =
                  optimisticTop3Sort <= baselineTop3Lineup.sortScore - 1e-6;
              }
            }

            if (canSkipTop3Solve) {
              newTop3Lineup = baselineTop3Lineup;
            } else if (
              !alreadyBuilt &&
              !unlockedNewSquadSlot &&
              baselineTop3Lineup !== null &&
              evaluatedSlotCount === 3 &&
              baselineSlotCount === 3 &&
              builtPoolCount >= 2
            ) {
              let bestScore = baselineTop3Lineup.sortScore;
              let bestMin = baselineTop3Lineup.minStrength;
              let bestTot = baselineTop3Lineup.totalStrength;
              let bestPick: Array<{ tid: number; str: number }> | null = null;

              for (let ic = 0; ic < candTeams.length; ic++) {
                const ct = candTeams[ic]!;
                const vc = ct.strength;
                const ubMin0 = vc < bestBuiltPairMin ? vc : bestBuiltPairMin;
                const ubTot0 = vc + bestBuiltPairSum;
                const ubScore0 = 0.5 * ubMin0 + (0.5 * ubTot0) / 3;
                if (
                  ubScore0 < bestScore - 1e-9 ||
                  (Math.abs(ubScore0 - bestScore) <= 1e-9 &&
                    ubTot0 < bestTot - 1e-9)
                ) {
                  break;
                }
                const cOff = ct.tid * 3;
                const i0 = teamChars[cOff]!;
                const i1 = teamChars[cOff + 1]!;
                const i2 = teamChars[cOff + 2]!;
                const mate1 = i0 === candIdx ? i1 : i0;
                const mate2 = i2 === candIdx ? i1 : i2;
                const frontier = getTwoBuiltFrontierAvoidingMates(mate1, mate2);

                for (let f = 0; f < frontier.length; f++) {
                  const bp = frontier[f]!;
                  const v1 = bp.v1;
                  const v2 = bp.v2;
                  const rTot = Math.round((vc + v1 + v2) * 1000) / 1000;
                  const rMin =
                    Math.round((vc < v2 ? vc : v2) * 1000) / 1000;
                  const sc = 0.5 * rMin + (0.5 * rTot) / 3;
                  if (
                    sc < bestScore - 1e-9 ||
                    (Math.abs(sc - bestScore) <= 1e-9 && rTot < bestTot - 1e-9)
                  ) {
                    continue;
                  }

                  const isBetter =
                    Math.abs(sc - bestScore) > 1e-9
                      ? sc > bestScore
                      : rTot !== bestTot
                        ? rTot > bestTot
                        : rMin > bestMin;
                  if (isBetter) {
                    bestScore = sc;
                    bestMin = rMin;
                    bestTot = rTot;
                    bestPick = [
                      { tid: ct.tid, str: vc },
                      { tid: bp.tid1, str: v1 },
                      { tid: bp.tid2, str: v2 },
                    ];
                  }
                }
              }

              if (bestPick) {
                bestPick.sort((a, b) => b.str - a.str || a.tid - b.tid);
                const neutralSlots3 = getNeutralSlots(3);
                newTop3Lineup = {
                  rank: 1,
                  assignments: bestPick.map((item, sIdx) => {
                    const cOff = item.tid * 3;
                    const slot = neutralSlots3[sIdx]!;
                    return {
                      slotId: slot.id,
                      slotName: slot.name,
                      teamId: item.tid,
                      characterIds: [
                        characters[teamChars[cOff]!]!.id,
                        characters[teamChars[cOff + 1]!]!.id,
                        characters[teamChars[cOff + 2]!]!.id,
                      ],
                      baseStrength: item.str,
                      slotBonus: 0,
                      chosenBuffOptionId: undefined,
                      chosenBuffOptionName: undefined,
                      chosenBuffBonus: 0,
                      effectiveStrength: Math.round(item.str * 1000) / 1000,
                    };
                  }),
                  totalStrength: bestTot,
                  minStrength: bestMin,
                  sortScore: bestScore,
                };
              } else {
                newTop3Lineup = baselineTop3Lineup;
              }
            } else {
              const candCache = buildNeutralSlotCacheFromIds(
                engine,
                evaluatedSlotCount,
                poolTeamIds,
                poolStrengths
              );
              newTop3Lineup =
                solveDistinctTeams(
                  engine,
                  {
                    slots: getNeutralSlots(evaluatedSlotCount),
                    onlyIncludeBuilt: true,
                    onlyIncludeReleased: false,
                    maxOptions: 1,
                  },
                  {
                    precomputedSlotCache: candCache,
                    skipSlice: true,
                  }
                ).combinations[0] ?? null;
            }
          }
        }

        const newTop3Strength = newTop3Lineup
          ? roundToCent(newTop3Lineup.totalStrength)
          : 0;
        const deltaTop3Strength = roundToCent(
          newTop3Strength - baselineTop3Strength
        );

        const charMaxTeamStrength =
          candTeams.length > 0 ? roundToCent(candTeams[0]!.strength) : 0;
        const newPeakStrength = roundToCent(
          Math.max(baselinePeakStrength, charMaxTeamStrength)
        );
        const deltaPeakStrength = roundToCent(
          newPeakStrength - baselinePeakStrength
        );

        const newMetaTeamsCount = alreadyBuilt
          ? baselineMetaTeamsCount
          : baselineMetaTeamsCount + candMetaCount;
        const deltaMetaTeamsCount = newMetaTeamsCount - baselineMetaTeamsCount;

        // Compute exact Tier List score/tier from Built + Candidate pool denominators
        // so Horizontal cards match Roster and What-If Pull Simulator bit-for-bit.
        let candEffMetaCount = 0;
        let tierScore = 0;
        let tier = lowestTierName(req.tierListParams);
        if (candTeams.length > 0 && candDenoms) {
          const candEffStrengths = new Array<number>(candTeams.length);
          const poolPairBest = candDenoms.pairBest;
          const poolThreshold = candDenoms.metaThreshold;
          if (poolPairBest) {
            for (let j = 0; j < candTeams.length; j++) {
              const ct = candTeams[j]!;
              const cOff = ct.tid * 3;
              const i0 = teamChars[cOff]!;
              const i1 = teamChars[cOff + 1]!;
              const i2 = teamChars[cOff + 2]!;
              const o1 = i0 === candIdx ? i1 : i0;
              const o2 = i2 === candIdx ? i1 : i2;
              const eff = applyWheelchairPenalty(
                ct.strength,
                poolPairBest[pairBestKey(o1, o2, n)]!,
                wcWeight,
                wcTol
              );
              candEffStrengths[j] = eff;
              if (eff >= poolThreshold) {
                candEffMetaCount++;
              }
            }
            candEffStrengths.sort((a, b) => b - a);
          } else {
            for (let j = 0; j < candTeams.length; j++) {
              const str = candTeams[j]!.strength;
              candEffStrengths[j] = str;
              if (str >= poolThreshold) {
                candEffMetaCount++;
              }
            }
          }

          const numMetaScore = computeMetaFlexibilityScore(
            candEffMetaCount,
            candDenoms.maxMeta,
            flexCurve
          );
          const repStrength = computeRepresentativeTeamStrengthFromSortedDesc(
            candEffStrengths,
            req.tierListParams
          );
          const maxStrScore =
            candDenoms.maxRepStrength > 0
              ? repStrength / candDenoms.maxRepStrength
              : 0;
          const hi = Math.max(numMetaScore, maxStrScore);
          const lo = Math.min(numMetaScore, maxStrScore);
          tierScore = hi * tierWeight + lo * (1 - tierWeight);
          tier = resolveTierFromSortedBreakpoints(tierScore, sortedBreakpoints);
        }

        const topImprovedTeams: PullAdvisorImprovedTeam[] = candTeams
          .slice(0, 3)
          .map((ct) => {
            const cOff = ct.tid * 3;
            return {
              teamId: ct.tid,
              characterIds: [
                characters[teamChars[cOff]!]!.id,
                characters[teamChars[cOff + 1]!]!.id,
                characters[teamChars[cOff + 2]!]!.id,
              ],
              beforeStrength: null,
              afterStrength: roundToCent(ct.strength),
              deltaStrength: roundToCent(ct.strength),
            };
          });

        const costDiv = hSpec.pullCost > 0 ? hSpec.pullCost : 1;
        const deltaTop3PerPull = roundToCent(deltaTop3Strength / costDiv);
        const asEval = alreadyBuilt
          ? {
              before: accountStrengthCtx.baselineSummary.overallScore,
              after: accountStrengthCtx.baselineSummary.overallScore,
              delta: 0,
              elementDeltas: undefined,
              pillarDeltas: undefined,
            }
          : accountStrengthCtx.evaluateHorizontalCandidate(candIdx, specInv, {
              precomputedTeamIds: candTeamIds,
              precomputedStrengths: specStrengthsInCandOrder,
              ...(specIdx === 0 && firstSpecTeams
                ? { precomputedTeams: firstSpecTeams }
                : {}),
            });

        horizontalOptions.push({
          id: hSpec.id,
          category: 'horizontal',
          upgradeKind: 'newAgent',
          characterId: char.id,
          label: hSpec.label,
          pullCost: hSpec.pullCost,
          costLabel: hSpec.costLabel,
          fromInvestment: null,
          toInvestment: specInv,
          baselineTop3Strength,
          newTop3Strength,
          deltaTop3Strength,
          deltaTop3PerPull,
          accountStrengthBefore: asEval.before,
          accountStrengthAfter: asEval.after,
          deltaAccountStrength: asEval.delta,
          deltaAccountStrengthPerPull: roundToCent(asEval.delta / costDiv),
          ...(asEval.elementDeltas
            ? { accountStrengthElementDeltas: asEval.elementDeltas }
            : {}),
          ...(asEval.pillarDeltas
            ? { accountStrengthPillarDeltas: asEval.pillarDeltas }
            : {}),
          baselineSlotCount,
          evaluatedSlotCount,
          unlockedNewSquadSlot,
          baselinePeakStrength,
          newPeakStrength,
          deltaPeakStrength,
          baselineMetaTeamsCount,
          newMetaTeamsCount,
          deltaMetaTeamsCount,
          newTop3Lineup,
          topImprovedTeams,
          tier,
          tierScore,
          characterMetaTeamsCount: candEffMetaCount,
          characterMaxTeamStrength: charMaxTeamStrength,
        });
      }
    }
  }

  // 2. Vertical (Built Agent Upgrade) Options
  if (includeVertical && builtPoolCount > 0) {
    const builtTierEvalParams: TierListParams = {
      ...req.tierListParams,
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
    };
    const baseBuiltTierList = computeTierList(engine, builtTierEvalParams);
    const baseBuiltEntryByCharId = new Map(
      baseBuiltTierList.entries.map((entry) => [entry.characterId, entry])
    );
    const baseMaxRepStrength =
      baseBuiltTierList.maxRepStrength ?? baseBuiltTierList.maxTeamStrength;
    const baseMaxMeta = Math.max(1, baseBuiltTierList.maxNumMetaTeams);
    const baseMetaThreshold =
      baseBuiltTierList.resolvedMetaThreshold ??
      req.tierListParams.metaStrengthThreshold;

    const verticalIndices: number[] = [];
    if (req.verticalCharacterIds && req.verticalCharacterIds.length > 0) {
      const seen = new Set<number>();
      for (const cid of req.verticalCharacterIds) {
        const idx = engine.getCharIndex(cid);
        if (idx >= 0 && hasBit(baseBuiltMask, idx) && !seen.has(idx)) {
          seen.add(idx);
          verticalIndices.push(idx);
        }
      }
    } else {
      for (let i = 0; i < n; i++) {
        if (hasBit(baseBuiltMask, i)) {
          verticalIndices.push(i);
        }
      }
    }

    const basePoolStrengths = builtNeutralCache
      ? builtNeutralCache.poolStrengths
      : new Float64Array(0);
    const baseSlotBaseEff = builtNeutralCache
      ? builtNeutralCache.slotBaseEff[0]!
      : new Float64Array(0);
    const baseSlotEff = builtNeutralCache
      ? builtNeutralCache.slotEff[0]!
      : new Float64Array(0);

    const builtTeamCache: Array<TeamInstance | undefined> = new Array(
      builtPoolCount
    );
    const getBuiltTeam = (p: number): TeamInstance => {
      let team = builtTeamCache[p];
      if (!team) {
        const tid = builtTeamIds[p]!;
        team =
          accountStrengthCtx.getBuiltTeamInstance(tid) ??
          engine.buildTeamInstance(tid);
        builtTeamCache[p] = team;
      }
      return team;
    };

    const baselineTop3CharIndices = new Set<number>();
    if (baselineTop3Lineup) {
      for (const assign of baselineTop3Lineup.assignments) {
        const cOff = assign.teamId * 3;
        baselineTop3CharIndices.add(teamChars[cOff]!);
        baselineTop3CharIndices.add(teamChars[cOff + 1]!);
        baselineTop3CharIndices.add(teamChars[cOff + 2]!);
      }
    }

    let rawBaselinePeak = 0;
    if (builtNeutralCache) {
      for (let p = 0; p < builtPoolCount; p++) {
        const v = basePoolStrengths[p]!;
        if (v > rawBaselinePeak) rawBaselinePeak = v;
      }
    }

    for (const charIdx of verticalIndices) {
      const char = characters[charIdx]!;
      const curParam = charParams[charIdx]!;
      const currentInv = getEffectiveAgentInvestment(
        char,
        investments,
        applyInvestments
      );
      const specs = enumerateVerticalUpgradeSpecs(char, currentInv);
      if (specs.length === 0) continue;

      const affectedPoolIndices = builtPoolIndicesByChar[charIdx]!;
      if (affectedPoolIndices.length === 0) continue;
      let oldInvSelfByJ: Float64Array | null = null;
      const savedStrengths = new Float64Array(affectedPoolIndices.length);
      const afterCharStrengths = new Float64Array(affectedPoolIndices.length);
      const charMatePairKeys =
        wcWeight > 0 ? new Int32Array(affectedPoolIndices.length) : null;
      if (charMatePairKeys) {
        for (let j = 0; j < affectedPoolIndices.length; j++) {
          const cOff = builtTeamIds[affectedPoolIndices[j]!]! * 3;
          const a = teamChars[cOff]!;
          const b = teamChars[cOff + 1]!;
          const c = teamChars[cOff + 2]!;
          const o1 = a === charIdx ? b : a;
          const o2 = c === charIdx ? b : c;
          charMatePairKeys[j] = pairBestKey(o1, o2, n);
        }
      }
      const afterCharEffs =
        wcWeight > 0 && baseBuiltPairBest
          ? new Float64Array(affectedPoolIndices.length)
          : null;

      const baseEntry = baseBuiltEntryByCharId.get(char.id);
      const baselineTierScore = baseEntry?.tierScore ?? 0;
      const baselineTier =
        baseEntry?.tier ?? lowestTierName(req.tierListParams);
      const charMaxTeamStrengthBefore = baseEntry
        ? roundToCent(baseEntry.maxTeamStrength)
        : 0;
      const charMetaTeamsBefore = baseEntry?.numMetaTeams ?? 0;

      // Baseline-anchored reference for Roster parity when agent is above/below default baseline
      const charBaselineInv = defaultInvestmentForCharacter(char);
      const isAtCharBaseline =
        currentInv.mindscape === charBaselineInv.mindscape &&
        currentInv.wEnginePhase === charBaselineInv.wEnginePhase &&
        (currentInv.potential ?? undefined) ===
          (charBaselineInv.potential ?? undefined);
      const baselineInvestmentLabel =
        charBaselineInv.potential !== undefined &&
        currentInv.potential !== charBaselineInv.potential
          ? `M${charBaselineInv.mindscape}W${charBaselineInv.wEnginePhase}P${charBaselineInv.potential}`
          : `M${charBaselineInv.mindscape}W${charBaselineInv.wEnginePhase}`;

      let charBaselineDenoms: PoolTierDenominators | null = null;
      let charBaselineAnchorScore = 0;
      let charCurrentOnBaselineScore = 0;

      const scoreCharStrengthsWithDenoms = (
        arr: Float64Array,
        denoms: PoolTierDenominators
      ): number => {
        if (arr.length === 0) return 0;
        const effArr = new Float64Array(arr.length);
        const pb = wcWeight > 0 && charMatePairKeys ? denoms.pairBest : null;
        for (let j = 0; j < arr.length; j++) {
          effArr[j] = pb
            ? applyWheelchairPenalty(
                arr[j]!,
                pb[charMatePairKeys![j]!]!,
                wcWeight,
                wcTol
              )
            : arr[j]!;
        }
        let mCount = 0;
        for (let j = 0; j < effArr.length; j++) {
          if (effArr[j]! >= denoms.metaThreshold) mCount++;
        }
        const repStr = computeRepresentativeTeamStrengthFromFloat64Range(
          effArr,
          0,
          effArr.length,
          req.tierListParams
        );
        const sScore =
          denoms.maxRepStrength > 0 ? repStr / denoms.maxRepStrength : 0;
        const mScore = computeMetaFlexibilityScore(
          mCount,
          denoms.maxMeta,
          flexCurve
        );
        const hi = Math.max(sScore, mScore);
        const lo = Math.min(sScore, mScore);
        return hi * tierWeight + lo * (1 - tierWeight);
      };

      if (!isAtCharBaseline) {
        const baseCompiled = compileTargetInvestmentEvaluator(
          char,
          charBaselineInv,
          calibrationOverrides
        );
        const baseTagsChanged = !areStringListsEqual(
          curParam.effectiveTags,
          baseCompiled.effectiveTags
        );
        const baseOverrideParam = baseTagsChanged
          ? buildCharRuntimeParams(char, charIdx, {
              investment: charBaselineInv,
              applyInvestments: true,
              calibrationOverrides,
            })
          : null;
        const baseLocalCacheCtx = baseTagsChanged
          ? createFormulaCacheContext()
          : null;

        const charBaseStrengths = new Float64Array(affectedPoolIndices.length);
        const charCurStrengths = new Float64Array(affectedPoolIndices.length);
        for (let j = 0; j < affectedPoolIndices.length; j++) {
          const p = affectedPoolIndices[j]!;
          const tid = builtTeamIds[p]!;
          const curStr = strengths[tid]!;
          charCurStrengths[j] = curStr;
          if (baseTagsChanged) {
            charBaseStrengths[j] = engine.computeTeamStrengthWithOverrideParam(
              tid,
              charIdx,
              baseOverrideParam!,
              baseLocalCacheCtx!
            ).strength;
          } else {
            const team = getBuiltTeam(p);
            const oldInvSelf = curParam.hasActiveInvestment
              ? roundToCent(curParam.evalInvestment(team))
              : 0;
            const newInvSelf = baseCompiled.evalDelta(team);
            charBaseStrengths[j] = roundToCent(curStr - oldInvSelf + newInvSelf);
          }
        }

        const poolAtCharBase = new Float64Array(builtPoolCount);
        for (let p = 0; p < builtPoolCount; p++) {
          poolAtCharBase[p] = strengths[builtTeamIds[p]!]!;
        }
        for (let j = 0; j < affectedPoolIndices.length; j++) {
          poolAtCharBase[affectedPoolIndices[j]!] = charBaseStrengths[j]!;
        }

        charBaselineDenoms = computePoolTierDenominators(
          builtTeamIds,
          poolAtCharBase,
          teamChars,
          n,
          req.tierListParams
        );
        charBaselineAnchorScore = scoreCharStrengthsWithDenoms(
          charBaseStrengths,
          charBaselineDenoms
        );
        charCurrentOnBaselineScore = scoreCharStrengthsWithDenoms(
          charCurStrengths,
          charBaselineDenoms
        );
      }

      for (const spec of specs) {
        const compiled = compileTargetInvestmentEvaluator(
          char,
          spec.toInvestment,
          calibrationOverrides
        );
        const tagsChanged = !areStringListsEqual(
          curParam.effectiveTags,
          compiled.effectiveTags
        );
        const overrideParam = tagsChanged
          ? buildCharRuntimeParams(char, charIdx, {
              investment: spec.toInvestment,
              applyInvestments: true,
              calibrationOverrides,
            })
          : null;
        const localCacheCtx = tagsChanged ? createFormulaCacheContext() : null;
        const flatDelta =
          !tagsChanged && !compiled.needsTeam
            ? compiled.resolved.baseStrengthDelta !== 0
              ? roundToCent(compiled.resolved.baseStrengthDelta)
              : 0
            : 0;
        const lazyOldInvSelf: Float64Array | null =
          !tagsChanged && curParam.hasActiveInvestment && !oldInvSelfByJ
            ? new Float64Array(affectedPoolIndices.length)
            : null;

        let metaDelta = 0;
        let charMaxAfter = 0;
        let charMetaTeamsAfter = 0;
        let anyNegativeTeamDelta = false;
        const teamDeltas: Array<{
          tid: number;
          before: number;
          after: number;
          delta: number;
        }> = [];

        try {
          for (let j = 0; j < affectedPoolIndices.length; j++) {
            const p = affectedPoolIndices[j]!;
            const tid = builtTeamIds[p]!;
            const oldStr = strengths[tid]!;
            savedStrengths[j] = oldStr;

            let newStr: number;
            if (tagsChanged) {
              newStr = engine.computeTeamStrengthWithOverrideParam(
                tid,
                charIdx,
                overrideParam!,
                localCacheCtx!
              ).strength;
            } else if (!compiled.needsTeam) {
              let oldInvSelf = 0;
              if (curParam.hasActiveInvestment) {
                if (oldInvSelfByJ) {
                  oldInvSelf = oldInvSelfByJ[j]!;
                } else {
                  oldInvSelf = roundToCent(
                    curParam.evalInvestment(getBuiltTeam(p))
                  );
                  lazyOldInvSelf![j] = oldInvSelf;
                }
              }
              newStr = roundToCent(oldStr - oldInvSelf + flatDelta);
            } else if (
              !curParam.hasActiveInvestment &&
              compiled.evalDirectDelta !== null
            ) {
              const dDelta = tryEvalDirectTeamDelta(
                compiled.evalDirectDelta,
                tid,
                teamChars,
                charParams,
                crowdingThreshold,
                elementalWeight
              );
              const invSelf =
                dDelta !== null
                  ? dDelta
                  : compiled.evalDelta(getBuiltTeam(p));
              newStr = roundToCent(oldStr + invSelf);
            } else {
              const team = getBuiltTeam(p);
              let oldInvSelf = 0;
              if (curParam.hasActiveInvestment) {
                if (oldInvSelfByJ) {
                  oldInvSelf = oldInvSelfByJ[j]!;
                } else {
                  oldInvSelf = roundToCent(curParam.evalInvestment(team));
                  lazyOldInvSelf![j] = oldInvSelf;
                }
              }
              const newInvSelf = compiled.evalDelta(team);
              newStr = roundToCent(oldStr - oldInvSelf + newInvSelf);
            }

            if (newStr < oldStr - 1e-9) {
              anyNegativeTeamDelta = true;
            }
            afterCharStrengths[j] = newStr;
            if (newStr > charMaxAfter) charMaxAfter = newStr;
            if (afterCharEffs && baseBuiltPairBest && charMatePairKeys) {
              const newEff = applyWheelchairPenalty(
                newStr,
                baseBuiltPairBest[charMatePairKeys[j]!]!,
                wcWeight,
                wcTol
              );
              afterCharEffs[j] = newEff;
              if (newEff >= baseMetaThreshold) charMetaTeamsAfter++;
            } else if (newStr >= baseMetaThreshold) {
              charMetaTeamsAfter++;
            }

            if (builtNeutralCache) {
              basePoolStrengths[p] = newStr;
              baseSlotBaseEff[p] = newStr;
              baseSlotEff[p] = newStr;
            }

            const wasMeta = oldStr >= resolvedMetaThreshold;
            const isMeta = newStr >= resolvedMetaThreshold;
            if (!wasMeta && isMeta) metaDelta++;
            else if (wasMeta && !isMeta) metaDelta--;

            teamDeltas.push({
              tid,
              before: oldStr,
              after: newStr,
              delta: roundToCent(newStr - oldStr),
            });
          }
          if (lazyOldInvSelf) {
            oldInvSelfByJ = lazyOldInvSelf;
          }

          const deltaTierScoreBaselinePct =
            !isAtCharBaseline && charBaselineDenoms
              ? charBaselineAnchorScore > 1e-9
                ? cleanPct(
                    ((scoreCharStrengthsWithDenoms(
                      afterCharStrengths,
                      charBaselineDenoms
                    ) -
                      charCurrentOnBaselineScore) /
                      charBaselineAnchorScore) *
                      100
                  )
                : undefined
              : undefined;

          // Fixed-denominator Tier Score delta against baseline Built Tier List
          const repTargetArr = afterCharEffs ?? afterCharStrengths;
          const afterRepStrength =
            computeRepresentativeTeamStrengthFromFloat64Range(
              repTargetArr,
              0,
              repTargetArr.length,
              req.tierListParams
            );
          const afterStrScore =
            baseMaxRepStrength > 0 ? afterRepStrength / baseMaxRepStrength : 0;
          const afterMetaScore = computeMetaFlexibilityScore(
            charMetaTeamsAfter,
            baseMaxMeta,
            flexCurve
          );
          const afterHi = Math.max(afterStrScore, afterMetaScore);
          const afterLo = Math.min(afterStrScore, afterMetaScore);
          const newTierScore =
            afterHi * tierWeight + afterLo * (1 - tierWeight);
          const deltaTierScore =
            Math.round((newTierScore - baselineTierScore) * 10000) / 10000;
          const deltaTierScorePct =
            baselineTierScore > 0
              ? roundToCent(
                  ((newTierScore - baselineTierScore) / baselineTierScore) * 100
                )
              : 0;
          const costDiv = spec.pullCost > 0 ? spec.pullCost : 1;
          const deltaTierScorePctPerPull = roundToCent(
            deltaTierScorePct / costDiv
          );
          const newTier = resolveTierFromSortedBreakpoints(
            newTierScore,
            sortedBreakpoints
          );
          const charMaxTeamStrengthAfter = roundToCent(charMaxAfter);
          const charDeltaMaxTeamStrength = roundToCent(
            charMaxTeamStrengthAfter - charMaxTeamStrengthBefore
          );
          const charDeltaMetaTeams = charMetaTeamsAfter - charMetaTeamsBefore;

          let newPeak = 0;
          if (builtNeutralCache) {
            if (!anyNegativeTeamDelta) {
              newPeak =
                rawBaselinePeak > charMaxAfter ? rawBaselinePeak : charMaxAfter;
            } else {
              for (let p = 0; p < builtPoolCount; p++) {
                const v = basePoolStrengths[p]!;
                if (v > newPeak) newPeak = v;
              }
            }
          }
          const newPeakStrength = roundToCent(newPeak);
          const deltaPeakStrength = roundToCent(
            newPeakStrength - baselinePeakStrength
          );

          const newMetaTeamsCount = baselineMetaTeamsCount + metaDelta;
          const deltaMetaTeamsCount = metaDelta;

          let newTop3Lineup: DistinctTeamsCombination | null = null;
          if (baselineNeutralReq && builtNeutralCache) {
            let canSkipVertSolve = false;
            if (
              baselineTop3Lineup !== null &&
              baselineSlotCount === 3 &&
              builtPoolCount >= 2 &&
              !anyNegativeTeamDelta &&
              !baselineTop3CharIndices.has(charIdx)
            ) {
              const ubMin =
                charMaxAfter < bestBuiltPairMin ? charMaxAfter : bestBuiltPairMin;
              const ubTot = charMaxAfter + bestBuiltPairSum;
              const ubSort = 0.5 * ubMin + (0.5 * ubTot) / 3;
              canSkipVertSolve = ubSort < baselineTop3Lineup.sortScore - 1e-6;
            }
            newTop3Lineup = canSkipVertSolve
              ? baselineTop3Lineup
              : solveDistinctTeams(engine, baselineNeutralReq, {
                  precomputedSlotCache: builtNeutralCache,
                  skipSlice: true,
                }).combinations[0] ?? null;
          }

          const newTop3Strength = newTop3Lineup
            ? roundToCent(newTop3Lineup.totalStrength)
            : 0;
          const deltaTop3Strength = roundToCent(
            newTop3Strength - baselineTop3Strength
          );
          const deltaTop3PerPull = roundToCent(
            deltaTop3Strength / costDiv
          );

          // Top 3 strongest upgraded squads containing this agent
          const improvedOnly = teamDeltas.filter((td) => td.delta !== 0);
          const sourceList = improvedOnly.length > 0 ? improvedOnly : teamDeltas;
          sourceList.sort(
            (a, b) =>
              b.after - a.after || b.delta - a.delta || a.tid - b.tid
          );
          const topImprovedTeams: PullAdvisorImprovedTeam[] = sourceList
            .slice(0, 3)
            .map((td) => {
              const cOff = td.tid * 3;
              return {
                teamId: td.tid,
                characterIds: [
                  characters[teamChars[cOff]!]!.id,
                  characters[teamChars[cOff + 1]!]!.id,
                  characters[teamChars[cOff + 2]!]!.id,
                ],
                beforeStrength: roundToCent(td.before),
                afterStrength: roundToCent(td.after),
                deltaStrength: td.delta,
              };
            });

          const asEval = accountStrengthCtx.evaluateVerticalUpgrade(
            charIdx,
            spec.toInvestment,
            {
              affectedPoolIndices,
              afterCharStrengths,
              tagsChanged,
            }
          );

          verticalOptions.push({
            id: spec.id,
            category: 'vertical',
            upgradeKind: spec.upgradeKind,
            characterId: char.id,
            label: spec.label,
            pullCost: spec.pullCost,
            costLabel: spec.costLabel,
            fromInvestment: spec.fromInvestment,
            toInvestment: spec.toInvestment,
            baselineTop3Strength,
            newTop3Strength,
            deltaTop3Strength,
            deltaTop3PerPull,
            accountStrengthBefore: asEval.before,
            accountStrengthAfter: asEval.after,
            deltaAccountStrength: asEval.delta,
            deltaAccountStrengthPerPull: roundToCent(asEval.delta / costDiv),
            ...(asEval.elementDeltas
              ? { accountStrengthElementDeltas: asEval.elementDeltas }
              : {}),
            ...(asEval.pillarDeltas
              ? { accountStrengthPillarDeltas: asEval.pillarDeltas }
              : {}),
            baselineSlotCount,
            evaluatedSlotCount: baselineSlotCount,
            unlockedNewSquadSlot: false,
            baselinePeakStrength,
            newPeakStrength,
            deltaPeakStrength,
            baselineMetaTeamsCount,
            newMetaTeamsCount,
            deltaMetaTeamsCount,
            newTop3Lineup,
            topImprovedTeams,
            tier: newTier,
            tierScore: newTierScore,
            characterMetaTeamsCount: charMetaTeamsAfter,
            characterMaxTeamStrength: charMaxTeamStrengthAfter,
            baselineTier,
            baselineTierScore,
            newTier,
            newTierScore,
            deltaTierScore,
            deltaTierScorePct,
            deltaTierScorePctPerPull,
            ...(deltaTierScoreBaselinePct !== undefined
              ? {
                  deltaTierScoreBaselinePct,
                  baselineInvestmentLabel,
                }
              : {}),
            charMaxTeamStrengthBefore,
            charMaxTeamStrengthAfter,
            charDeltaMaxTeamStrength,
            charMetaTeamsBefore,
            charMetaTeamsAfter,
            charDeltaMetaTeams,
          });
        } finally {
          if (builtNeutralCache) {
            for (let j = 0; j < affectedPoolIndices.length; j++) {
              const p = affectedPoolIndices[j]!;
              const orig = savedStrengths[j]!;
              basePoolStrengths[p] = orig;
              baseSlotBaseEff[p] = orig;
              baseSlotEff[p] = orig;
            }
          }
        }
      }
    }
  }

  sortPullUpgradeOptions(horizontalOptions);
  sortPullUpgradeOptions(verticalOptions);

  const options: PullUpgradeOption[] = [
    ...horizontalOptions,
    ...verticalOptions,
  ];
  sortPullUpgradeOptions(options);

  const synergyDuos =
    includeHorizontal && req.includeSynergyDuos !== false
      ? accountStrengthCtx.evaluateSynergyDuos(duoCandidates)
      : undefined;

  return {
    baselineTop3Strength,
    baselinePeakStrength,
    baselineMetaTeamsCount,
    baselineSlotCount,
    resolvedMetaThreshold,
    baselineTop3Lineup,
    accountStrength: accountStrengthCtx.baselineSummary,
    options,
    horizontalOptions,
    verticalOptions,
    ...(synergyDuos !== undefined ? { synergyDuos } : {}),
    computeTimeMs: performance.now() - t0,
  };
}

function getImprovedSlotNames(
  baselineCombo: DistinctTeamsCombination | null,
  nextCombo: DistinctTeamsCombination | null
): string[] {
  if (!nextCombo) return [];
  if (!baselineCombo) {
    return nextCombo.assignments.map((a) => a.slotName);
  }
  const baseBySlotId = new Map(
    baselineCombo.assignments.map((a) => [a.slotId, a])
  );
  const improved: string[] = [];
  for (const nextAssign of nextCombo.assignments) {
    const prevAssign = baseBySlotId.get(nextAssign.slotId);
    if (!prevAssign) {
      improved.push(nextAssign.slotName);
      continue;
    }
    if (nextAssign.effectiveStrength > prevAssign.effectiveStrength + 1e-6) {
      improved.push(nextAssign.slotName);
    }
  }
  return improved;
}

function evaluateEndgameVerticalRecommendations(
  engine: OptimizerEngine,
  req: EndgameWhoToBuildRequest,
  baseDistinctReq: DistinctTeamsRequest,
  baseBuiltMask: Uint32Array,
  baselineCombination: DistinctTeamsCombination | null,
  baselineSortScore: number,
  baselineTotalStrength: number,
  baselineMinStrength: number,
  precomputedUnionCache: PrecomputedEndgameSlotCache
): EndgameVerticalUpgradeEntry[] {
  const characters = engine.getCharacters();
  const charParams = engine.getCharParams();
  const teamChars = engine.getTeamCharIndices();
  const investments = engine.getInvestments();
  const applyInvestments = engine.getApplyInvestments();
  const calibrationOverrides = engine.getCalibrationOverrides();
  const n = characters.length;

  // Build an unfiltered built-only cache if minTeamStrength was set (so upgrades crossing minTeamStrength upward are included),
  // otherwise simply slice precomputedUnionCache directly to baseBuiltMask.
  const builtCache: PrecomputedEndgameSlotCache =
    baseDistinctReq.minTeamStrength !== undefined
      ? precomputeEndgameSlotCache(
          engine,
          { ...baseDistinctReq, minTeamStrength: undefined },
          {
            allowedMask: baseBuiltMask,
            onlyIncludeReleased: false,
            minTeamStrength: undefined,
          }
        )
      : slicePrecomputedSlotCache(
          engine,
          baseDistinctReq,
          precomputedUnionCache,
          baseBuiltMask
        );

  const builtPoolCount = builtCache.poolSize;
  const k = baseDistinctReq.slots.length;
  if (builtPoolCount < k) {
    return [];
  }

  const builtPoolIndicesByChar: number[][] = Array.from({ length: n }, () => []);
  for (let p = 0; p < builtPoolCount; p++) {
    const tid = builtCache.poolTeamIds[p]!;
    const cOff = tid * 3;
    builtPoolIndicesByChar[teamChars[cOff]!]!.push(p);
    builtPoolIndicesByChar[teamChars[cOff + 1]!]!.push(p);
    builtPoolIndicesByChar[teamChars[cOff + 2]!]!.push(p);
  }

  // Identify unique slot indices so shared duplicate-sig TypedArrays are patched/restored once
  const uniqueSlotIndices: number[] = [];
  const seenSigs = new Set<string>();
  for (let s = 0; s < k; s++) {
    const sig = builtCache.slotSigs[s]!;
    if (!seenSigs.has(sig)) {
      seenSigs.add(sig);
      uniqueSlotIndices.push(s);
    }
  }

  // Lazy-compiled evaluators used ONLY when a vertical upgrade modifies tagsToAdd
  const buffOptions = baseDistinctReq.buffOptions ?? [];
  let compiledOptEvaluators: Array<(team: TeamInstance) => number> | null =
    null;
  let compiledSlotEvaluators: Array<((team: TeamInstance) => number) | null> | null =
    null;

  const ensureTagAwareEvaluators = () => {
    if (!compiledOptEvaluators) {
      compiledOptEvaluators = buffOptions.map((opt) =>
        compileEffectBlocks(opt.effects, { calibrationOverrides })
      );
    }
    if (!compiledSlotEvaluators) {
      compiledSlotEvaluators = uniqueSlotIndices.map((s) => {
        const slot = baseDistinctReq.slots[s]!;
        const combined: EffectBlock[] = [];
        if (slot.weak.length > 0 || slot.resistant.length > 0) {
          combined.push({
            type: 'elementMod',
            weak: slot.weak,
            resistant: slot.resistant,
          });
        }
        combined.push(...slot.effects);
        const hasActive = combined.some((e) => e.enabled !== false);
        return hasActive
          ? compileEffectBlocks(combined, { calibrationOverrides })
          : null;
      });
    }
  };

  const verticalIndices: number[] = [];
  if (req.verticalCharacterIds && req.verticalCharacterIds.length > 0) {
    const seen = new Set<number>();
    for (const cid of req.verticalCharacterIds) {
      const idx = engine.getCharIndex(cid);
      if (idx >= 0 && hasBit(baseBuiltMask, idx) && !seen.has(idx)) {
        seen.add(idx);
        verticalIndices.push(idx);
      }
    }
  } else {
    for (let i = 0; i < n; i++) {
      if (hasBit(baseBuiltMask, i)) {
        verticalIndices.push(i);
      }
    }
  }

  const results: EndgameVerticalUpgradeEntry[] = [];
  const numOpts = builtCache.numOpts;
  const allowDupOpts = builtCache.allowDupOpts;
  const skipSlice = baseDistinctReq.minTeamStrength === undefined;

  const builtTeamCache: Array<TeamInstance | undefined> = new Array(
    builtPoolCount
  );
  const getBuiltTeam = (p: number): TeamInstance => {
    let team = builtTeamCache[p];
    if (!team) {
      team = engine.buildTeamInstance(builtCache.poolTeamIds[p]!);
      builtTeamCache[p] = team;
    }
    return team;
  };

  for (const charIdx of verticalIndices) {
    const char = characters[charIdx]!;
    const curParam = charParams[charIdx]!;
    const currentInv = getEffectiveAgentInvestment(
      char,
      investments,
      applyInvestments
    );
    const specs = enumerateVerticalUpgradeSpecs(char, currentInv);
    if (specs.length === 0) continue;

    const affectedPoolIndices = builtPoolIndicesByChar[charIdx]!;
    if (affectedPoolIndices.length === 0) continue;

    const curTags = curParam.effectiveTags;
    const mLen = affectedPoolIndices.length;

    for (const spec of specs) {
      const compiled = compileTargetInvestmentEvaluator(
        char,
        spec.toInvestment,
        calibrationOverrides
      );
      const tagsChanged = !areStringListsEqual(curTags, compiled.effectiveTags);
      if (tagsChanged) {
        ensureTagAwareEvaluators();
      }
      const overrideParam = tagsChanged
        ? buildCharRuntimeParams(char, charIdx, {
            investment: spec.toInvestment,
            applyInvestments: true,
            calibrationOverrides,
          })
        : null;
      const localCacheCtx = tagsChanged ? createFormulaCacheContext() : null;

      // Backup buffers for exact restoration in finally
      const savedPoolStrengths = new Float64Array(mLen);
      const savedSlotBaseEffs = uniqueSlotIndices.map(
        () => new Float64Array(mLen)
      );
      const savedSlotEffs = uniqueSlotIndices.map(() => new Float64Array(mLen));
      const savedSlotBonuses = tagsChanged
        ? uniqueSlotIndices.map(() => new Float64Array(mLen))
        : null;
      const savedMaxChosen = tagsChanged ? new Float64Array(mLen) : null;
      const savedBestOptIdx = tagsChanged ? new Int32Array(mLen) : null;
      const savedOptBonuses =
        tagsChanged && numOpts > 0 ? new Float64Array(mLen * numOpts) : null;
      const savedTopOpts: number[][] | null =
        tagsChanged && numOpts > 0 && !allowDupOpts ? new Array(mLen) : null;

      try {
        for (let j = 0; j < mLen; j++) {
          const p = affectedPoolIndices[j]!;
          const tid = builtCache.poolTeamIds[p]!;
          const oldStr = builtCache.poolStrengths[p]!;
          savedPoolStrengths[j] = oldStr;

          let newStr: number;
          let teamForTags: TeamInstance | null = null;
          if (tagsChanged) {
            const evalRes = engine.computeTeamStrengthWithOverrideParam(
              tid,
              charIdx,
              overrideParam!,
              localCacheCtx!
            );
            newStr = evalRes.strength;
            teamForTags = evalRes.team;
          } else {
            const team = getBuiltTeam(p);
            const oldInvSelf = curParam.hasActiveInvestment
              ? roundToCent(curParam.evalInvestment(team))
              : 0;
            const newInvSelf = compiled.evalDelta(team);
            newStr = roundToCent(oldStr - oldInvSelf + newInvSelf);
          }
          builtCache.poolStrengths[p] = newStr;

          let maxChosen = builtCache.maxChosenBonus[p]!;
          if (tagsChanged) {
            savedMaxChosen![j] = maxChosen;
            savedBestOptIdx![j] = builtCache.bestOptIdx[p]!;

            if (numOpts > 0) {
              const rowOff = p * numOpts;
              const saveOff = j * numOpts;
              let bestVal = 0;
              let bestB = -1;
              const positiveOpts: Array<{ b: number; val: number }> = [];

              for (let b = 0; b < numOpts; b++) {
                savedOptBonuses![saveOff + b] =
                  builtCache.optBonusesFlat[rowOff + b]!;
                const raw = compiledOptEvaluators![b]!(teamForTags!);
                const rounded = Math.round(raw * 1000) / 1000;
                const clamped = rounded > 0 ? rounded : 0;
                builtCache.optBonusesFlat[rowOff + b] = clamped;
                if (clamped > 0) positiveOpts.push({ b, val: clamped });
                if (clamped > bestVal) {
                  bestVal = clamped;
                  bestB = b;
                }
              }

              maxChosen = bestVal;
              builtCache.maxChosenBonus[p] = bestVal;
              builtCache.bestOptIdx[p] = bestB;

              if (!allowDupOpts) {
                savedTopOpts![j] = builtCache.topOptIndicesByTeam[p]!;
                positiveOpts.sort((a, b) => b.val - a.val || a.b - b.b);
                builtCache.topOptIndicesByTeam[p] = positiveOpts
                  .slice(0, k)
                  .map((o) => o.b);
              }
            }
          }

          for (let ui = 0; ui < uniqueSlotIndices.length; ui++) {
            const s = uniqueSlotIndices[ui]!;
            savedSlotBaseEffs[ui]![j] = builtCache.slotBaseEff[s]![p]!;
            savedSlotEffs[ui]![j] = builtCache.slotEff[s]![p]!;
            if (tagsChanged) {
              savedSlotBonuses![ui]![j] = builtCache.slotBonus[s]![p]!;
            }
            if (builtCache.slotEligible[s]![p] !== 1) continue;

            let bonus = builtCache.slotBonus[s]![p]!;
            if (tagsChanged) {
              const evalSlot = compiledSlotEvaluators![ui];
              bonus = evalSlot
                ? Math.round(evalSlot(teamForTags!) * 1000) / 1000
                : 0;
              builtCache.slotBonus[s]![p] = bonus;
            }
            const baseEff = Math.round((newStr + bonus) * 1000) / 1000;
            builtCache.slotBaseEff[s]![p] = baseEff;
            builtCache.slotEff[s]![p] =
              Math.round((baseEff + maxChosen) * 1000) / 1000;
          }
        }

        const solveRes = solveDistinctTeams(engine, baseDistinctReq, {
          overrideBuiltMask: baseBuiltMask,
          precomputedSlotCache: builtCache,
          skipSlice,
          precomputedCacheUnsorted: true,
        });
        const bestLineup = solveRes.combinations[0] ?? null;
        const unlockedFirstClear =
          baselineCombination === null && bestLineup !== null;
        const newSortScore = bestLineup?.sortScore ?? baselineSortScore;
        const newTotalStrength =
          bestLineup?.totalStrength ?? baselineTotalStrength;
        const newMinStrength = bestLineup?.minStrength ?? baselineMinStrength;

        const deltaSortScore = roundToCent(newSortScore - baselineSortScore);
        const deltaTotalStrength = roundToCent(
          newTotalStrength - baselineTotalStrength
        );
        const deltaMinStrength = roundToCent(
          newMinStrength - baselineMinStrength
        );
        const costDiv = spec.pullCost > 0 ? spec.pullCost : 1;

        results.push({
          id: spec.id,
          characterId: char.id,
          upgradeKind: spec.upgradeKind,
          label: spec.label,
          fromInvestment: spec.fromInvestment,
          toInvestment: spec.toInvestment,
          pullCost: spec.pullCost,
          costLabel: spec.costLabel,
          baselineSortScore,
          newSortScore,
          deltaSortScore,
          deltaSortScorePerPull: roundToCent(deltaSortScore / costDiv),
          baselineTotalStrength,
          newTotalStrength,
          deltaTotalStrength,
          deltaTotalStrengthPerPull: roundToCent(deltaTotalStrength / costDiv),
          baselineMinStrength,
          newMinStrength,
          deltaMinStrength,
          unlockedFirstClear,
          improvedSlotNames: getImprovedSlotNames(
            baselineCombination,
            bestLineup
          ),
          bestLineup,
        });
      } finally {
        for (let j = 0; j < mLen; j++) {
          const p = affectedPoolIndices[j]!;
          builtCache.poolStrengths[p] = savedPoolStrengths[j]!;
          for (let ui = 0; ui < uniqueSlotIndices.length; ui++) {
            const s = uniqueSlotIndices[ui]!;
            builtCache.slotBaseEff[s]![p] = savedSlotBaseEffs[ui]![j]!;
            builtCache.slotEff[s]![p] = savedSlotEffs[ui]![j]!;
            if (tagsChanged) {
              builtCache.slotBonus[s]![p] = savedSlotBonuses![ui]![j]!;
            }
          }
          if (tagsChanged) {
            builtCache.maxChosenBonus[p] = savedMaxChosen![j]!;
            builtCache.bestOptIdx[p] = savedBestOptIdx![j]!;
            if (numOpts > 0) {
              const rowOff = p * numOpts;
              const saveOff = j * numOpts;
              for (let b = 0; b < numOpts; b++) {
                builtCache.optBonusesFlat[rowOff + b] =
                  savedOptBonuses![saveOff + b]!;
              }
              if (!allowDupOpts) {
                builtCache.topOptIndicesByTeam[p] = savedTopOpts![j]!;
              }
            }
          }
        }
      }
    }
  }

  results.sort(
    (a, b) =>
      Number(b.unlockedFirstClear) - Number(a.unlockedFirstClear) ||
      b.deltaSortScorePerPull - a.deltaSortScorePerPull ||
      b.deltaSortScore - a.deltaSortScore ||
      b.deltaMinStrength - a.deltaMinStrength ||
      b.deltaTotalStrength - a.deltaTotalStrength ||
      a.id.localeCompare(b.id)
  );

  return results;
}

function formatShortPresetTag(presetId: string, presetName: string): string {
  const combined = `${presetId} ${presetName}`;
  if (/shiyu.*5|frontier\s*5|shiyu-f5/i.test(combined)) return 'SD5';
  if (/shiyu.*4|frontier\s*4|shiyu-f4/i.test(combined)) return 'SD4';
  if (/deadly[\s-]*assault/i.test(combined)) return 'DA';
  if (/threshold/i.test(combined)) return 'TS';
  return presetName.trim() || presetId;
}

/**
 * Filters valid teams inside `unionMask` down to teams that can actually be
 * formed during baseline, single-candidate horizontal, built vertical, or
 * multi-candidate What-If solves (at least 2 built agents, OR all 3 inside `whatIfMask`).
 */
function buildEndgameRelevantTeamIds(
  engine: OptimizerEngine,
  baseBuiltMask: Uint32Array,
  unionMask: Uint32Array,
  whatIfMask: Uint32Array | null,
  minTeamStrength?: number
): Int32Array {
  const unionIds = engine.getFilteredValidTeamIds({
    onlyIncludeBuilt: true,
    onlyIncludeReleased: false,
    overrideBuiltMask: unionMask,
    minStrength: minTeamStrength,
  });
  const teamChars = engine.getTeamCharIndices();
  const out: number[] = [];
  for (let i = 0; i < unionIds.length; i++) {
    const tid = unionIds[i]!;
    const cOff = tid * 3;
    const i0 = teamChars[cOff]!;
    const i1 = teamChars[cOff + 1]!;
    const i2 = teamChars[cOff + 2]!;
    const b0 = hasBit(baseBuiltMask, i0) ? 1 : 0;
    const b1 = hasBit(baseBuiltMask, i1) ? 1 : 0;
    const b2 = hasBit(baseBuiltMask, i2) ? 1 : 0;
    if (b0 + b1 + b2 >= 2) {
      out.push(tid);
      continue;
    }
    if (
      whatIfMask &&
      hasBit(whatIfMask, i0) &&
      hasBit(whatIfMask, i1) &&
      hasBit(whatIfMask, i2)
    ) {
      out.push(tid);
    }
  }
  return Int32Array.from(out);
}

interface SinglePresetEndgameEval {
  preset: EndgameTierListPresetInput;
  shortTag: string;
  baseDistinctReq: DistinctTeamsRequest;
  precomputedSlotCache: PrecomputedEndgameSlotCache;
  baselineCombination: DistinctTeamsCombination | null;
  baselineSortScore: number;
  baselineTotalStrength: number;
  baselineMinStrength: number;
  recommendationsByCid: Map<string, EndgameWhoToBuildEntry>;
  verticalById?: Map<string, EndgameVerticalUpgradeEntry>;
  horizontalTwoPullById?: Map<string, EndgameVerticalUpgradeEntry>;
}

function evaluateSinglePresetCore(
  engine: OptimizerEngine,
  req: EndgameWhoToBuildRequest,
  preset: EndgameTierListPresetInput,
  baseBuiltMask: Uint32Array,
  candidateIds: readonly string[],
  candidateTeamIds: Int32Array,
  sharedTeamCache?: Array<TeamInstance | undefined>
): SinglePresetEndgameEval {
  const baseDistinctReq: DistinctTeamsRequest = {
    ...preset.request,
    onlyIncludeBuilt: true,
    onlyIncludeReleased: false,
    maxOptions: 1,
  };

  const precomputedSlotCache = precomputeEndgameSlotCache(
    engine,
    baseDistinctReq,
    {
      candidateTeamIds,
      sharedTeamCache,
    }
  );

  const baselineResult = solveDistinctTeams(engine, baseDistinctReq, {
    overrideBuiltMask: baseBuiltMask,
    precomputedSlotCache,
  });
  const baselineCombination = baselineResult.combinations[0] ?? null;

  const baselineSortScore = baselineCombination?.sortScore ?? 0;
  const baselineTotalStrength = baselineCombination?.totalStrength ?? 0;
  const baselineMinStrength = baselineCombination?.minStrength ?? 0;

  const recommendationsByCid = new Map<string, EndgameWhoToBuildEntry>();
  for (const cid of candidateIds) {
    const idx = engine.getCharIndex(cid);
    if (idx < 0) {
      recommendationsByCid.set(cid, {
        characterId: cid,
        baselineSortScore,
        newSortScore: baselineSortScore,
        deltaSortScore: 0,
        baselineTotalStrength,
        newTotalStrength: baselineTotalStrength,
        deltaTotalStrength: 0,
        baselineMinStrength,
        newMinStrength: baselineMinStrength,
        deltaMinStrength: 0,
        unlockedFirstClear: false,
        improvedSlotNames: [],
        bestLineup: baselineCombination,
      });
      continue;
    }

    const tempMask = cloneMask(baseBuiltMask);
    setBit(tempMask, idx);
    const res = solveDistinctTeams(engine, baseDistinctReq, {
      overrideBuiltMask: tempMask,
      precomputedSlotCache,
    });
    const bestLineup = res.combinations[0] ?? null;
    const unlockedFirstClear =
      baselineCombination === null && bestLineup !== null;
    const newSortScore = bestLineup?.sortScore ?? baselineSortScore;
    const newTotalStrength = bestLineup?.totalStrength ?? baselineTotalStrength;
    const newMinStrength = bestLineup?.minStrength ?? baselineMinStrength;

    recommendationsByCid.set(cid, {
      characterId: cid,
      baselineSortScore,
      newSortScore,
      deltaSortScore: roundToCent(newSortScore - baselineSortScore),
      baselineTotalStrength,
      newTotalStrength,
      deltaTotalStrength: roundToCent(newTotalStrength - baselineTotalStrength),
      baselineMinStrength,
      newMinStrength,
      deltaMinStrength: roundToCent(newMinStrength - baselineMinStrength),
      unlockedFirstClear,
      improvedSlotNames: getImprovedSlotNames(baselineCombination, bestLineup),
      bestLineup,
    });
  }

  let verticalById: Map<string, EndgameVerticalUpgradeEntry> | undefined;
  let horizontalTwoPullById: Map<string, EndgameVerticalUpgradeEntry> | undefined;
  if (req.includeVerticalUpgrades) {
    const list = evaluateEndgameVerticalRecommendations(
      engine,
      req,
      baseDistinctReq,
      baseBuiltMask,
      baselineCombination,
      baselineSortScore,
      baselineTotalStrength,
      baselineMinStrength,
      precomputedSlotCache
    );
    verticalById = new Map(list.map((entry) => [entry.id, entry]));

    // Evaluate horizontal 2-pull S-Rank options (New Agent M0W1 ~156 pulls, M1W0 ~187 pulls)
    horizontalTwoPullById = new Map<string, EndgameVerticalUpgradeEntry>();
    const characters = engine.getCharacters();
    const charParams = engine.getCharParams();
    const teamChars = engine.getTeamCharIndices();
    const investments = engine.getInvestments();
    const applyInvestments = engine.getApplyInvestments();
    const calibrationOverrides = engine.getCalibrationOverrides();

    const poolIndicesByChar = new Map<number, number[]>();
    for (let p = 0; p < precomputedSlotCache.poolSize; p++) {
      const tid = precomputedSlotCache.poolTeamIds[p]!;
      const cOff = tid * 3;
      for (let kIdx = 0; kIdx < 3; kIdx++) {
        const ci = teamChars[cOff + kIdx]!;
        let arr = poolIndicesByChar.get(ci);
        if (!arr) {
          arr = [];
          poolIndicesByChar.set(ci, arr);
        }
        arr.push(p);
      }
    }

    const uniqueSlotIndices: number[] = [];
    const seenSigs = new Set<string>();
    for (let s = 0; s < baseDistinctReq.slots.length; s++) {
      const sig = precomputedSlotCache.slotSigs[s]!;
      if (!seenSigs.has(sig)) {
        seenSigs.add(sig);
        uniqueSlotIndices.push(s);
      }
    }

    const candTeamCache = new Map<number, TeamInstance>();
    const getCacheTeam = (p: number): TeamInstance => {
      let t = candTeamCache.get(p);
      if (!t) {
        t = engine.buildTeamInstance(precomputedSlotCache.poolTeamIds[p]!);
        candTeamCache.set(p, t);
      }
      return t;
    };

    for (const cid of candidateIds) {
      const idx = engine.getCharIndex(cid);
      if (idx < 0) continue;
      const char = characters[idx]!;
      if (char.rank !== 'S' || isFreeInvestmentCharacter(char) || !char.investmentModifiers) {
        continue;
      }

      const baselineInv = defaultInvestmentForCharacter(char);
      const curInv = getEffectiveAgentInvestment(char, investments, applyInvestments);
      const targetInv = isStandardSRankBaseline(char) ? curInv : baselineInv;
      const mods = char.investmentModifiers;

      const twoPullSpecs: Array<{
        id: string;
        label: string;
        pullCost: number;
        costLabel: string;
        toInvestment: ResolvedAgentInvestment;
      }> = [];

      if (
        targetInv.wEnginePhase === 0 &&
        hasModifierContent(getWEnginePhaseModifierEntry(mods, 1))
      ) {
        twoPullSpecs.push({
          id: `new:${cid}:W1`,
          label: `New Agent (M${targetInv.mindscape}W1)`,
          pullCost: TWO_PULL_WITH_SIG_COST,
          costLabel: '~156 pulls',
          toInvestment: { ...targetInv, wEnginePhase: 1, hasSigWEngine: true },
        });
      }
      if (targetInv.mindscape < 6) {
        const nextM = (targetInv.mindscape + 1) as MindscapeTierKey;
        if (hasModifierContent(mods.mindscapes?.[nextM])) {
          twoPullSpecs.push({
            id: `new:${cid}:M${nextM}`,
            label: `New Agent (M${nextM}W${targetInv.wEnginePhase})`,
            pullCost: 2,
            costLabel: '~187 pulls',
            toInvestment: { ...targetInv, mindscape: nextM },
          });
        }
      }
      if (twoPullSpecs.length === 0) continue;

      const tempMask = cloneMask(baseBuiltMask);
      setBit(tempMask, idx);
      const curParam = charParams[idx]!;
      const curTags = curParam.effectiveTags;
      const affected = poolIndicesByChar.get(idx) ?? [];
      const mLen = affected.length;

      for (const spec of twoPullSpecs) {
        const compiled = compileTargetInvestmentEvaluator(
          char,
          spec.toInvestment,
          calibrationOverrides
        );
        const tagsChanged = !areStringListsEqual(curTags, compiled.effectiveTags);

        let bestLineup: DistinctTeamsCombination | null = null;
        if (tagsChanged) {
          bestLineup =
            withTemporaryInvestments(
              engine,
              { [cid]: spec.toInvestment },
              () =>
                solveDistinctTeams(engine, baseDistinctReq, {
                  overrideBuiltMask: tempMask,
                })
            ).combinations[0] ?? null;
        } else {
          const savedPoolStrengths = new Float64Array(mLen);
          const savedSlotBaseEffs = uniqueSlotIndices.map(() => new Float64Array(mLen));
          const savedSlotEffs = uniqueSlotIndices.map(() => new Float64Array(mLen));
          try {
            for (let j = 0; j < mLen; j++) {
              const p = affected[j]!;
              const oldStr = precomputedSlotCache.poolStrengths[p]!;
              savedPoolStrengths[j] = oldStr;
              const team = getCacheTeam(p);
              const oldInvSelf = curParam.hasActiveInvestment
                ? roundToCent(curParam.evalInvestment(team))
                : 0;
              const newInvSelf = compiled.evalDelta(team);
              const newStr = roundToCent(oldStr - oldInvSelf + newInvSelf);
              precomputedSlotCache.poolStrengths[p] = newStr;

              const maxChosen = precomputedSlotCache.maxChosenBonus[p]!;
              for (let ui = 0; ui < uniqueSlotIndices.length; ui++) {
                const s = uniqueSlotIndices[ui]!;
                savedSlotBaseEffs[ui]![j] = precomputedSlotCache.slotBaseEff[s]![p]!;
                savedSlotEffs[ui]![j] = precomputedSlotCache.slotEff[s]![p]!;
                if (precomputedSlotCache.slotEligible[s]![p] !== 1) continue;
                const bonus = precomputedSlotCache.slotBonus[s]![p]!;
                const baseEff = Math.round((newStr + bonus) * 1000) / 1000;
                precomputedSlotCache.slotBaseEff[s]![p] = baseEff;
                precomputedSlotCache.slotEff[s]![p] =
                  Math.round((baseEff + maxChosen) * 1000) / 1000;
              }
            }
            bestLineup =
              solveDistinctTeams(engine, baseDistinctReq, {
                overrideBuiltMask: tempMask,
                precomputedSlotCache,
              }).combinations[0] ?? null;
          } finally {
            for (let j = 0; j < mLen; j++) {
              const p = affected[j]!;
              precomputedSlotCache.poolStrengths[p] = savedPoolStrengths[j]!;
              for (let ui = 0; ui < uniqueSlotIndices.length; ui++) {
                const s = uniqueSlotIndices[ui]!;
                precomputedSlotCache.slotBaseEff[s]![p] = savedSlotBaseEffs[ui]![j]!;
                precomputedSlotCache.slotEff[s]![p] = savedSlotEffs[ui]![j]!;
              }
            }
          }
        }

        const unlockedFirstClear =
          baselineCombination === null && bestLineup !== null;
        const newSortScore = bestLineup?.sortScore ?? baselineSortScore;
        const newTotalStrength = bestLineup?.totalStrength ?? baselineTotalStrength;
        const newMinStrength = bestLineup?.minStrength ?? baselineMinStrength;
        const deltaSortScore = roundToCent(newSortScore - baselineSortScore);
        const deltaTotalStrength = roundToCent(
          newTotalStrength - baselineTotalStrength
        );
        const deltaMinStrength = roundToCent(newMinStrength - baselineMinStrength);
        const costDiv = spec.pullCost > 0 ? spec.pullCost : 1;

        horizontalTwoPullById.set(spec.id, {
          id: spec.id,
          characterId: cid,
          upgradeKind: 'newAgent',
          label: spec.label,
          fromInvestment: targetInv,
          toInvestment: spec.toInvestment,
          pullCost: spec.pullCost,
          costLabel: spec.costLabel,
          baselineSortScore,
          newSortScore,
          deltaSortScore,
          deltaSortScorePerPull: roundToCent(deltaSortScore / costDiv),
          baselineTotalStrength,
          newTotalStrength,
          deltaTotalStrength,
          deltaTotalStrengthPerPull: roundToCent(deltaTotalStrength / costDiv),
          baselineMinStrength,
          newMinStrength,
          deltaMinStrength,
          unlockedFirstClear,
          improvedSlotNames: getImprovedSlotNames(baselineCombination, bestLineup),
          bestLineup,
        });
      }
    }
  }

  return {
    preset,
    shortTag: formatShortPresetTag(preset.presetId, preset.presetName),
    baseDistinctReq,
    precomputedSlotCache,
    baselineCombination,
    baselineSortScore,
    baselineTotalStrength,
    baselineMinStrength,
    recommendationsByCid,
    verticalById,
    horizontalTwoPullById,
  };
}

function pickBestLineupFromSubs(
  subEntries: ReadonlyArray<{
    deltaSortScore: number;
    bestLineup: DistinctTeamsCombination | null;
  }>
): DistinctTeamsCombination | null {
  let chosen: DistinctTeamsCombination | null = null;
  let bestDelta = -Infinity;
  for (let i = 0; i < subEntries.length; i++) {
    const sub = subEntries[i]!;
    if (sub.bestLineup && sub.deltaSortScore > bestDelta) {
      bestDelta = sub.deltaSortScore;
      chosen = sub.bestLineup;
    }
  }
  return chosen;
}

function evaluateEndgameSynergyDuos(
  engine: OptimizerEngine,
  subResults: readonly SinglePresetEndgameEval[],
  baseBuiltMask: Uint32Array,
  candidateIds: readonly string[],
  hasWhatIfMask: boolean
): SynergyDuoRecommendation[] {
  const m = subResults.length;
  if (m === 0) return [];

  const characters = engine.getCharacters();
  const n = characters.length;
  if (n < 3) return [];

  let hasBuilt = false;
  for (let i = 0; i < n; i++) {
    if (hasBit(baseBuiltMask, i)) {
      hasBuilt = true;
      break;
    }
  }
  if (!hasBuilt) return [];

  const investments = engine.getInvestments();
  const applyInvestments = engine.getApplyInvestments();

  interface EndgameDuoCand {
    idx: number;
    cid: string;
    targetInv: ResolvedAgentInvestment;
  }

  const candList: EndgameDuoCand[] = [];
  const candByIdx = new Map<number, EndgameDuoCand>();
  for (const cid of candidateIds) {
    const idx = engine.getCharIndex(cid);
    if (idx < 0 || hasBit(baseBuiltMask, idx) || candByIdx.has(idx)) continue;
    const char = characters[idx]!;
    if (char.rank !== 'S' || isFreeInvestmentCharacter(char)) continue;
    const baselineInv = defaultInvestmentForCharacter(char);
    const curInv = getEffectiveAgentInvestment(char, investments, applyInvestments);
    const targetInv = isStandardSRankBaseline(char) ? curInv : baselineInv;
    const entry = { idx, cid, targetInv };
    candList.push(entry);
    candByIdx.set(idx, entry);
  }

  if (candList.length < 2) return [];

  const teamChars = engine.getTeamCharIndices();
  const baseStrengths = engine.getTeamStrengths();
  const wordCount = engine.getWordCount();

  const soloMaxStr = new Map<number, number>();
  for (const c of candList) {
    let mx = 0;
    const charTids = engine.getCharTeamIds(c.idx);
    for (let i = 0; i < charTids.length; i++) {
      const tid = charTids[i]!;
      const off = tid * 3;
      const c0 = teamChars[off]!;
      const c1 = teamChars[off + 1]!;
      const c2 = teamChars[off + 2]!;
      if (
        (c0 === c.idx || hasBit(baseBuiltMask, c0)) &&
        (c1 === c.idx || hasBit(baseBuiltMask, c1)) &&
        (c2 === c.idx || hasBit(baseBuiltMask, c2))
      ) {
        if (baseStrengths[tid]! > mx) mx = baseStrengths[tid]!;
      }
    }
    soloMaxStr.set(c.idx, mx);
  }

  const MAX_SHARED_PER_PAIR = 10;
  const allValidIds = engine.getFilteredValidTeamIds({
    onlyIncludeBuilt: false,
    onlyIncludeReleased: false,
  });
  const builtOnlyIds: number[] = [];
  const rawPairTeams = new Map<number, number[]>();

  for (let i = 0; i < allValidIds.length; i++) {
    const tid = allValidIds[i]!;
    const off = tid * 3;
    const c0 = teamChars[off]!;
    const c1 = teamChars[off + 1]!;
    const c2 = teamChars[off + 2]!;
    const b0 = hasBit(baseBuiltMask, c0) ? 1 : 0;
    const b1 = hasBit(baseBuiltMask, c1) ? 1 : 0;
    const b2 = hasBit(baseBuiltMask, c2) ? 1 : 0;
    const builtSum = b0 + b1 + b2;
    if (builtSum === 3) {
      builtOnlyIds.push(tid);
      continue;
    }
    if (builtSum !== 1) continue;

    const u0 = b0 ? c1 : c0;
    const u1 = b2 ? c1 : c2;
    if (!candByIdx.has(u0) || !candByIdx.has(u1)) continue;

    const lo = u0 < u1 ? u0 : u1;
    const hi = u0 < u1 ? u1 : u0;
    const pairKey = lo * n + hi;
    let arr = rawPairTeams.get(pairKey);
    if (!arr) {
      const floorStr =
        Math.max(soloMaxStr.get(lo) ?? 0, soloMaxStr.get(hi) ?? 0) - 1.5;
      if (baseStrengths[tid]! < floorStr) {
        rawPairTeams.set(pairKey, []);
        continue;
      }
      arr = [tid];
      rawPairTeams.set(pairKey, arr);
    } else if (arr.length > 0 && arr.length < MAX_SHARED_PER_PAIR) {
      arr.push(tid);
    }
  }

  const keptPairs: Array<[number, number[]]> = [];
  const sharedUnionSet = new Set<number>(builtOnlyIds);
  for (const [pairKey, arr] of rawPairTeams) {
    if (arr.length === 0) continue;
    keptPairs.push([pairKey, arr]);
    for (const tid of arr) {
      sharedUnionSet.add(tid);
    }
  }

  if (keptPairs.length === 0) return [];

  const sharedUnionArr = Array.from(sharedUnionSet);
  sharedUnionArr.sort(
    (a, b) => baseStrengths[b]! - baseStrengths[a]! || a - b
  );
  const sharedUnionIds = Int32Array.from(sharedUnionArr);
  const sharedTeamCache: Array<TeamInstance | undefined> = new Array(
    sharedUnionIds.length
  );
  const duoSharedCaches = subResults.map((sub) =>
    precomputeEndgameSlotCache(engine, sub.baseDistinctReq, {
      candidateTeamIds: sharedUnionIds,
      sharedTeamCache,
    })
  );

  // If the caller also passed whatIfCandidateIds, exclude 2-unbuilt teams from sep caches
  const sepSlotCaches: PrecomputedEndgameSlotCache[] = hasWhatIfMask
    ? subResults.map((sub) => {
        const filteredIds: number[] = [];
        const src = sub.precomputedSlotCache.poolTeamIds;
        for (let p = 0; p < src.length; p++) {
          const tid = src[p]!;
          const off = tid * 3;
          const builtCnt =
            (hasBit(baseBuiltMask, teamChars[off]!) ? 1 : 0) +
            (hasBit(baseBuiltMask, teamChars[off + 1]!) ? 1 : 0) +
            (hasBit(baseBuiltMask, teamChars[off + 2]!) ? 1 : 0);
          if (builtCnt >= 2) filteredIds.push(tid);
        }
        return precomputeEndgameSlotCache(engine, sub.baseDistinctReq, {
          candidateTeamIds: Int32Array.from(filteredIds),
        });
      })
    : subResults.map((sub) => sub.precomputedSlotCache);

  const duos: SynergyDuoRecommendation[] = [];

  for (const [pairKey, shTids] of keptPairs) {
    const lo = Math.floor(pairKey / n);
    const hi = pairKey % n;
    const candA = candByIdx.get(lo)!;
    const candB = candByIdx.get(hi)!;

    const pairMask = cloneMask(baseBuiltMask);
    setBit(pairMask, lo);
    setBit(pairMask, hi);

    const reqPairMask = createMask(wordCount);
    setBit(reqPairMask, lo);
    setBit(reqPairMask, hi);

    const shCombos: Array<DistinctTeamsCombination | null> = new Array(m);
    const floors: number[] = new Array(m);
    const hadAnySoloClears: boolean[] = new Array(m);
    let anySharedBeat = false;

    for (let pi = 0; pi < m; pi++) {
      const sub = subResults[pi]!;
      const soloA = sub.recommendationsByCid.get(candA.cid);
      const soloB = sub.recommendationsByCid.get(candB.cid);
      const hadAnySoloClear =
        sub.baselineCombination !== null ||
        (soloA?.bestLineup ?? null) !== null ||
        (soloB?.bestLineup ?? null) !== null;
      const soloMaxSortScore = Math.max(
        soloA?.newSortScore ?? 0,
        soloB?.newSortScore ?? 0
      );
      const floor = hadAnySoloClear ? soloMaxSortScore : -1e-6;
      hadAnySoloClears[pi] = hadAnySoloClear;
      floors[pi] = floor;

      const shRes = solveDistinctTeams(engine, sub.baseDistinctReq, {
        overrideBuiltMask: pairMask,
        precomputedSlotCache: duoSharedCaches[pi],
        minSortScoreFloor: floor,
        requiredCharMask: reqPairMask,
      });
      const combo = shRes.combinations[0] ?? null;
      shCombos[pi] = combo;
      if (combo !== null) {
        anySharedBeat = true;
      }
    }

    if (!anySharedBeat) continue;

    let sumBaseSort = 0;
    let sumDeltaA = 0;
    let sumDeltaB = 0;
    let sumDeltaSep = 0;
    let sumDeltaFull = 0;
    let unlockedFirstClear = false;
    let unlockedByDuo = false;

    for (let pi = 0; pi < m; pi++) {
      const sub = subResults[pi]!;
      const soloA = sub.recommendationsByCid.get(candA.cid);
      const soloB = sub.recommendationsByCid.get(candB.cid);
      const floor = floors[pi]!;
      const hadAnySoloClear = hadAnySoloClears[pi]!;

      const sepRes = solveDistinctTeams(engine, sub.baseDistinctReq, {
        overrideBuiltMask: pairMask,
        precomputedSlotCache: sepSlotCaches[pi],
        minSortScoreFloor: floor,
        requiredCharMask: reqPairMask,
      });
      const sepCombo = sepRes.combinations[0] ?? null;
      const sepScore = sepCombo
        ? sepCombo.sortScore
        : Math.max(soloA?.newSortScore ?? 0, soloB?.newSortScore ?? 0);
      const shCombo = shCombos[pi]!;
      const fullScore = shCombo ? Math.max(sepScore, shCombo.sortScore) : sepScore;

      const baseSort = sub.baselineSortScore;
      sumBaseSort += baseSort;
      sumDeltaA += soloA?.deltaSortScore ?? 0;
      sumDeltaB += soloB?.deltaSortScore ?? 0;
      sumDeltaSep += roundToCent(sepScore - baseSort);
      sumDeltaFull += roundToCent(fullScore - baseSort);

      const clearedAny = hadAnySoloClear || sepCombo !== null || shCombo !== null;
      if (sub.baselineCombination === null && clearedAny) {
        unlockedFirstClear = true;
        if (
          shCombo !== null &&
          soloA?.unlockedFirstClear !== true &&
          soloB?.unlockedFirstClear !== true &&
          sepCombo === null
        ) {
          unlockedByDuo = true;
        }
      }
    }

    const baselineScore = roundToCent(sumBaseSort / m);
    const deltaA = roundToCent(sumDeltaA / m);
    const deltaB = roundToCent(sumDeltaB / m);
    const separateDelta = roundToCent(sumDeltaSep / m);
    const combinedDelta = roundToCent(sumDeltaFull / m);
    const totalSynergy = roundToCent(combinedDelta - (deltaA + deltaB));
    const squadSynergy = roundToCent(combinedDelta - separateDelta);
    const synergyBonus = Math.min(totalSynergy, squadSynergy);

    if (synergyBonus <= 0.01 && !unlockedByDuo) continue;

    const swapOrder =
      deltaB > deltaA || (deltaB === deltaA && candB.idx < candA.idx);
    const first = swapOrder ? candB : candA;
    const second = swapOrder ? candA : candB;
    const firstDelta = swapOrder ? deltaB : deltaA;
    const secondDelta = swapOrder ? deltaA : deltaB;

    const bestTid = shTids[0]!;
    const bestOff = bestTid * 3;
    const cA = teamChars[bestOff]!;
    const cB = teamChars[bestOff + 1]!;
    const cC = teamChars[bestOff + 2]!;
    const mateIdx =
      cA !== lo && cA !== hi ? cA : cB !== lo && cB !== hi ? cB : cC;
    const bestTeammateId = characters[mateIdx]?.id;
    const bestSharedTeamStrength = roundToCent(baseStrengths[bestTid]!);

    const pullCost = 2;
    const combinedPerPull = roundToCent(combinedDelta / pullCost);
    const beatsSoloPerPull =
      combinedPerPull > Math.max(firstDelta, secondDelta) + 0.005;

    duos.push({
      id: `duo:${first.cid}+${second.cid}`,
      characterIds: [first.cid, second.cid],
      investments: [first.targetInv, second.targetInv],
      pullCost,
      costLabel: `~${Math.round(pullCost * EXPECTED_PULLS_LIMITED_CHARACTER)} pulls`,
      baselineScore,
      deltaA: firstDelta,
      deltaB: secondDelta,
      separateDelta,
      combinedDelta,
      combinedPerPull,
      totalSynergy,
      squadSynergy,
      synergyBonus,
      beatsSoloPerPull,
      ...(bestTeammateId ? { bestTeammateId } : {}),
      bestSharedTeamStrength,
      ...(unlockedFirstClear ? { unlockedFirstClear } : {}),
    });
  }

  duos.sort(
    (a, b) =>
      Number(b.unlockedFirstClear ?? false) -
        Number(a.unlockedFirstClear ?? false) ||
      b.synergyBonus - a.synergyBonus ||
      b.combinedDelta - a.combinedDelta ||
      a.id.localeCompare(b.id)
  );
  return duos;
}

export function computeEndgameWhoToBuild(
  engine: OptimizerEngine,
  req: EndgameWhoToBuildRequest
): EndgameWhoToBuildResult {
  const t0 = performance.now();
  const baseBuiltMask = engine.getBuiltMask();
  const characters = engine.getCharacters();
  const includeUnreleased = req.includeUnreleased ?? true;

  const candidateIds: string[] = [];
  if (req.candidateIds && req.candidateIds.length > 0) {
    for (const cid of req.candidateIds) {
      const idx = engine.getCharIndex(cid);
      if (idx >= 0) candidateIds.push(cid);
    }
  } else {
    for (let i = 0; i < characters.length; i++) {
      const char = characters[i]!;
      if (hasBit(baseBuiltMask, i)) continue;
      if (!includeUnreleased && !char.released) continue;
      candidateIds.push(char.id);
    }
  }

  const effectiveWhatIfIds = mergeUniqueIds(
    req.whatIfCandidateIds,
    req.whatIfInvestments ? Object.keys(req.whatIfInvestments) : undefined
  );

  const unionMask = cloneMask(baseBuiltMask);
  for (const cid of candidateIds) {
    const idx = engine.getCharIndex(cid);
    if (idx >= 0) setBit(unionMask, idx);
  }

  let whatIfMask: Uint32Array | null = null;
  if (effectiveWhatIfIds.length > 0) {
    whatIfMask = cloneMask(baseBuiltMask);
    for (const cid of effectiveWhatIfIds) {
      const idx = engine.getCharIndex(cid);
      if (idx >= 0) {
        setBit(unionMask, idx);
        setBit(whatIfMask, idx);
      }
    }
  }

  const teamPoolByMinStr = new Map<
    string,
    { ids: Int32Array; teamCache: Array<TeamInstance | undefined> }
  >();
  const getPoolForMinStrength = (minStr?: number) => {
    const key = minStr === undefined ? 'none' : String(minStr);
    let pool = teamPoolByMinStr.get(key);
    if (!pool) {
      const ids = buildEndgameRelevantTeamIds(
        engine,
        baseBuiltMask,
        unionMask,
        whatIfMask,
        minStr
      );
      pool = { ids, teamCache: new Array(ids.length) };
      teamPoolByMinStr.set(key, pool);
    }
    return pool;
  };

  // Multi-preset combined mode (equal-weight average across >= 2 presets, e.g. SD5 + DA 50/50)
  if (req.combinedPresets && req.combinedPresets.length >= 2) {
    const presets = req.combinedPresets;
    const m = presets.length;
    const subResults: SinglePresetEndgameEval[] = presets.map((preset) => {
      const pool = getPoolForMinStrength(preset.request.minTeamStrength);
      return evaluateSinglePresetCore(
        engine,
        req,
        preset,
        baseBuiltMask,
        candidateIds,
        pool.ids,
        pool.teamCache
      );
    });

    const baselineCombinationsByPreset = subResults.map((sub) => ({
      presetId: sub.preset.presetId,
      presetName: sub.preset.presetName,
      combination: sub.baselineCombination,
    }));
    const baselineCombination =
      subResults.find((s) => s.baselineCombination !== null)
        ?.baselineCombination ?? null;

    // Combine Horizontal recommendations (50/50 equal-weight average across presets)
    const recommendations: EndgameWhoToBuildEntry[] = candidateIds.map(
      (cid) => {
        const subEntries = subResults.map(
          (sub) => sub.recommendationsByCid.get(cid)!
        );
        let sumBaseSort = 0;
        let sumNewSort = 0;
        let sumDeltaSort = 0;
        let sumBaseTot = 0;
        let sumNewTot = 0;
        let sumDeltaTot = 0;
        let sumBaseMin = 0;
        let sumNewMin = 0;
        let sumDeltaMin = 0;
        let unlockedFirstClear = false;
        const improvedSlotNames: string[] = [];
        const perPresetBreakdown: EndgamePresetBreakdownEntry[] = [];

        for (let i = 0; i < m; i++) {
          const entry = subEntries[i]!;
          const sub = subResults[i]!;
          sumBaseSort += entry.baselineSortScore;
          sumNewSort += entry.newSortScore;
          sumDeltaSort += entry.deltaSortScore;
          sumBaseTot += entry.baselineTotalStrength;
          sumNewTot += entry.newTotalStrength;
          sumDeltaTot += entry.deltaTotalStrength;
          sumBaseMin += entry.baselineMinStrength;
          sumNewMin += entry.newMinStrength;
          sumDeltaMin += entry.deltaMinStrength;
          if (entry.unlockedFirstClear) unlockedFirstClear = true;
          for (const slotName of entry.improvedSlotNames) {
            improvedSlotNames.push(`${sub.shortTag}: ${slotName}`);
          }
          perPresetBreakdown.push({
            presetId: sub.preset.presetId,
            presetName: sub.preset.presetName,
            deltaSortScore: entry.deltaSortScore,
            deltaTotalStrength: entry.deltaTotalStrength,
            deltaMinStrength: entry.deltaMinStrength,
            unlockedFirstClear: entry.unlockedFirstClear,
            improvedSlotNames: entry.improvedSlotNames,
            bestLineup: entry.bestLineup,
          });
        }

        return {
          characterId: cid,
          baselineSortScore: roundToCent(sumBaseSort / m),
          newSortScore: roundToCent(sumNewSort / m),
          deltaSortScore: roundToCent(sumDeltaSort / m),
          baselineTotalStrength: roundToCent(sumBaseTot / m),
          newTotalStrength: roundToCent(sumNewTot / m),
          deltaTotalStrength: roundToCent(sumDeltaTot / m),
          baselineMinStrength: roundToCent(sumBaseMin / m),
          newMinStrength: roundToCent(sumNewMin / m),
          deltaMinStrength: roundToCent(sumDeltaMin / m),
          unlockedFirstClear,
          improvedSlotNames,
          bestLineup: pickBestLineupFromSubs(subEntries),
          perPresetBreakdown,
        };
      }
    );

    recommendations.sort(
      (a, b) =>
        Number(b.unlockedFirstClear) - Number(a.unlockedFirstClear) ||
        b.deltaSortScore - a.deltaSortScore ||
        b.deltaMinStrength - a.deltaMinStrength ||
        b.deltaTotalStrength - a.deltaTotalStrength ||
        a.characterId.localeCompare(b.characterId)
    );

    const combineUpgradeMaps = (
      pickMap: (
        sub: SinglePresetEndgameEval
      ) => Map<string, EndgameVerticalUpgradeEntry> | undefined
    ): EndgameVerticalUpgradeEntry[] => {
      const templateById = new Map<string, EndgameVerticalUpgradeEntry>();
      for (const sub of subResults) {
        const subMap = pickMap(sub);
        if (!subMap) continue;
        for (const [id, entry] of subMap) {
          if (!templateById.has(id)) {
            templateById.set(id, entry);
          }
        }
      }

      const combined: EndgameVerticalUpgradeEntry[] = [];
      for (const [id, tmpl] of templateById) {
        let sumBaseSort = 0;
        let sumNewSort = 0;
        let sumDeltaSort = 0;
        let sumBaseTot = 0;
        let sumNewTot = 0;
        let sumDeltaTot = 0;
        let sumBaseMin = 0;
        let sumNewMin = 0;
        let sumDeltaMin = 0;
        let unlockedFirstClear = false;
        const improvedSlotNames: string[] = [];
        const perPresetBreakdown: EndgamePresetBreakdownEntry[] = [];
        const lineupCandidates: Array<{
          deltaSortScore: number;
          bestLineup: DistinctTeamsCombination | null;
        }> = [];

        for (let i = 0; i < m; i++) {
          const sub = subResults[i]!;
          const found = pickMap(sub)?.get(id);
          const baseSort = found?.baselineSortScore ?? sub.baselineSortScore;
          const newSort = found?.newSortScore ?? sub.baselineSortScore;
          const deltaSort = found?.deltaSortScore ?? 0;
          const baseTot =
            found?.baselineTotalStrength ?? sub.baselineTotalStrength;
          const newTot = found?.newTotalStrength ?? sub.baselineTotalStrength;
          const deltaTot = found?.deltaTotalStrength ?? 0;
          const baseMin = found?.baselineMinStrength ?? sub.baselineMinStrength;
          const newMin = found?.newMinStrength ?? sub.baselineMinStrength;
          const deltaMin = found?.deltaMinStrength ?? 0;
          const unlocked = found?.unlockedFirstClear ?? false;
          const slots = found?.improvedSlotNames ?? [];
          const lineup = found?.bestLineup ?? sub.baselineCombination;

          sumBaseSort += baseSort;
          sumNewSort += newSort;
          sumDeltaSort += deltaSort;
          sumBaseTot += baseTot;
          sumNewTot += newTot;
          sumDeltaTot += deltaTot;
          sumBaseMin += baseMin;
          sumNewMin += newMin;
          sumDeltaMin += deltaMin;
          if (unlocked) unlockedFirstClear = true;
          for (const slotName of slots) {
            improvedSlotNames.push(`${sub.shortTag}: ${slotName}`);
          }
          perPresetBreakdown.push({
            presetId: sub.preset.presetId,
            presetName: sub.preset.presetName,
            deltaSortScore: deltaSort,
            deltaTotalStrength: deltaTot,
            deltaMinStrength: deltaMin,
            unlockedFirstClear: unlocked,
            improvedSlotNames: slots,
            bestLineup: lineup,
          });
          lineupCandidates.push({
            deltaSortScore: deltaSort,
            bestLineup: lineup,
          });
        }

        const avgDeltaSort = roundToCent(sumDeltaSort / m);
        const avgDeltaTot = roundToCent(sumDeltaTot / m);
        const costDiv = tmpl.pullCost > 0 ? tmpl.pullCost : 1;

        combined.push({
          id: tmpl.id,
          characterId: tmpl.characterId,
          upgradeKind: tmpl.upgradeKind,
          label: tmpl.label,
          fromInvestment: tmpl.fromInvestment,
          toInvestment: tmpl.toInvestment,
          pullCost: tmpl.pullCost,
          costLabel: tmpl.costLabel,
          baselineSortScore: roundToCent(sumBaseSort / m),
          newSortScore: roundToCent(sumNewSort / m),
          deltaSortScore: avgDeltaSort,
          deltaSortScorePerPull: roundToCent(avgDeltaSort / costDiv),
          baselineTotalStrength: roundToCent(sumBaseTot / m),
          newTotalStrength: roundToCent(sumNewTot / m),
          deltaTotalStrength: avgDeltaTot,
          deltaTotalStrengthPerPull: roundToCent(avgDeltaTot / costDiv),
          baselineMinStrength: roundToCent(sumBaseMin / m),
          newMinStrength: roundToCent(sumNewMin / m),
          deltaMinStrength: roundToCent(sumDeltaMin / m),
          unlockedFirstClear,
          improvedSlotNames,
          bestLineup: pickBestLineupFromSubs(lineupCandidates),
          perPresetBreakdown,
        });
      }

      combined.sort(
        (a, b) =>
          Number(b.unlockedFirstClear) - Number(a.unlockedFirstClear) ||
          b.deltaSortScorePerPull - a.deltaSortScorePerPull ||
          b.deltaSortScore - a.deltaSortScore ||
          b.deltaMinStrength - a.deltaMinStrength ||
          b.deltaTotalStrength - a.deltaTotalStrength ||
          a.id.localeCompare(b.id)
      );
      return combined;
    };

    const horizontalTwoPullRecommendations = combineUpgradeMaps(
      (sub) => sub.horizontalTwoPullById
    );

    // Combine Vertical recommendations (50/50 equal-weight average across presets)
    let verticalRecommendations: EndgameVerticalUpgradeEntry[] | undefined;
    if (req.includeVerticalUpgrades) {
      verticalRecommendations = combineUpgradeMaps((sub) => sub.verticalById);
    }

    // Combine What-If simulation (single temporary investment toggle across all sub-presets)
    let whatIfResult: EndgameWhoToBuildResult['whatIfResult'];
    if (effectiveWhatIfIds.length > 0 && whatIfMask) {
      const combinedMask = whatIfMask;
      whatIfResult = withTemporaryInvestments(
        engine,
        req.whatIfInvestments,
        (didChangeInvestments) => {
          let sumDeltaSort = 0;
          let sumDeltaTot = 0;
          let sumDeltaMin = 0;
          let unlockedFirstClear = false;
          const improvedSlotNames: string[] = [];
          const perPresetBreakdown: EndgamePresetBreakdownEntry[] = [];
          const lineupCandidates: Array<{
            deltaSortScore: number;
            bestLineup: DistinctTeamsCombination | null;
          }> = [];

          for (let i = 0; i < m; i++) {
            const sub = subResults[i]!;
            const solve = solveDistinctTeams(engine, sub.baseDistinctReq, {
              overrideBuiltMask: combinedMask,
              ...(didChangeInvestments
                ? {}
                : { precomputedSlotCache: sub.precomputedSlotCache }),
            });
            const combo = solve.combinations[0] ?? null;
            const nextSort = combo?.sortScore ?? sub.baselineSortScore;
            const nextTot = combo?.totalStrength ?? sub.baselineTotalStrength;
            const nextMin = combo?.minStrength ?? sub.baselineMinStrength;
            const deltaSort = roundToCent(nextSort - sub.baselineSortScore);
            const deltaTot = roundToCent(nextTot - sub.baselineTotalStrength);
            const deltaMin = roundToCent(nextMin - sub.baselineMinStrength);
            const unlocked = sub.baselineCombination === null && combo !== null;
            const slots = getImprovedSlotNames(sub.baselineCombination, combo);

            sumDeltaSort += deltaSort;
            sumDeltaTot += deltaTot;
            sumDeltaMin += deltaMin;
            if (unlocked) unlockedFirstClear = true;
            for (const slotName of slots) {
              improvedSlotNames.push(`${sub.shortTag}: ${slotName}`);
            }
            perPresetBreakdown.push({
              presetId: sub.preset.presetId,
              presetName: sub.preset.presetName,
              deltaSortScore: deltaSort,
              deltaTotalStrength: deltaTot,
              deltaMinStrength: deltaMin,
              unlockedFirstClear: unlocked,
              improvedSlotNames: slots,
              bestLineup: combo,
            });
            lineupCandidates.push({
              deltaSortScore: deltaSort,
              bestLineup: combo,
            });
          }

          return {
            candidateIds: effectiveWhatIfIds.slice(),
            ...(req.whatIfInvestments &&
            Object.keys(req.whatIfInvestments).length > 0
              ? { whatIfInvestments: { ...req.whatIfInvestments } }
              : {}),
            combination: pickBestLineupFromSubs(lineupCandidates),
            deltaSortScore: roundToCent(sumDeltaSort / m),
            deltaTotalStrength: roundToCent(sumDeltaTot / m),
            deltaMinStrength: roundToCent(sumDeltaMin / m),
            unlockedFirstClear,
            improvedSlotNames,
            perPresetBreakdown,
          };
        }
      );
    }

    const synergyDuos =
      req.includeSynergyDuos !== false
        ? evaluateEndgameSynergyDuos(
            engine,
            subResults,
            baseBuiltMask,
            candidateIds,
            whatIfMask !== null
          )
        : undefined;

    return {
      presetId: req.presetId,
      presetName: req.presetName,
      baselineCombination,
      baselineCombinationsByPreset,
      recommendations,
      ...(horizontalTwoPullRecommendations.length > 0
        ? { horizontalTwoPullRecommendations }
        : {}),
      ...(verticalRecommendations !== undefined
        ? { verticalRecommendations }
        : {}),
      ...(synergyDuos !== undefined ? { synergyDuos } : {}),
      ...(whatIfResult ? { whatIfResult } : {}),
      computeTimeMs: performance.now() - t0,
    };
  }

  // Single-preset mode (default, or combinedPresets with length === 1)
  const effectivePreset: EndgameTierListPresetInput =
    req.combinedPresets && req.combinedPresets.length === 1
      ? req.combinedPresets[0]!
      : {
          presetId: req.presetId,
          presetName: req.presetName,
          request: req.request,
        };
  const pool = getPoolForMinStrength(effectivePreset.request.minTeamStrength);
  const single = evaluateSinglePresetCore(
    engine,
    req,
    effectivePreset,
    baseBuiltMask,
    candidateIds,
    pool.ids,
    pool.teamCache
  );

  const recommendations = Array.from(single.recommendationsByCid.values());
  recommendations.sort(
    (a, b) =>
      Number(b.unlockedFirstClear) - Number(a.unlockedFirstClear) ||
      b.deltaSortScore - a.deltaSortScore ||
      b.deltaMinStrength - a.deltaMinStrength ||
      b.deltaTotalStrength - a.deltaTotalStrength ||
      a.characterId.localeCompare(b.characterId)
  );

  const horizontalTwoPullRecommendations = single.horizontalTwoPullById
    ? Array.from(single.horizontalTwoPullById.values()).sort(
        (a, b) =>
          Number(b.unlockedFirstClear) - Number(a.unlockedFirstClear) ||
          b.deltaSortScorePerPull - a.deltaSortScorePerPull ||
          b.deltaSortScore - a.deltaSortScore ||
          b.deltaMinStrength - a.deltaMinStrength ||
          b.deltaTotalStrength - a.deltaTotalStrength ||
          a.id.localeCompare(b.id)
      )
    : [];

  const verticalRecommendations = single.verticalById
    ? Array.from(single.verticalById.values())
    : undefined;

  const synergyDuos =
    req.includeSynergyDuos !== false
      ? evaluateEndgameSynergyDuos(
          engine,
          [single],
          baseBuiltMask,
          candidateIds,
          whatIfMask !== null
        )
      : undefined;

  let whatIfResult: EndgameWhoToBuildResult['whatIfResult'];
  if (effectiveWhatIfIds.length > 0 && whatIfMask) {
    const combinedMask = whatIfMask;
    whatIfResult = withTemporaryInvestments(
      engine,
      req.whatIfInvestments,
      (didChangeInvestments) => {
        const whatIfSolve = solveDistinctTeams(engine, single.baseDistinctReq, {
          overrideBuiltMask: combinedMask,
          ...(didChangeInvestments
            ? {}
            : { precomputedSlotCache: single.precomputedSlotCache }),
        });
        const combo = whatIfSolve.combinations[0] ?? null;
        const nextSortScore = combo?.sortScore ?? single.baselineSortScore;
        const nextTotalStrength =
          combo?.totalStrength ?? single.baselineTotalStrength;
        const nextMinStrength =
          combo?.minStrength ?? single.baselineMinStrength;

        return {
          candidateIds: effectiveWhatIfIds.slice(),
          ...(req.whatIfInvestments &&
          Object.keys(req.whatIfInvestments).length > 0
            ? { whatIfInvestments: { ...req.whatIfInvestments } }
            : {}),
          combination: combo,
          deltaSortScore: roundToCent(nextSortScore - single.baselineSortScore),
          deltaTotalStrength: roundToCent(
            nextTotalStrength - single.baselineTotalStrength
          ),
          deltaMinStrength: roundToCent(
            nextMinStrength - single.baselineMinStrength
          ),
          unlockedFirstClear:
            single.baselineCombination === null && combo !== null,
          improvedSlotNames: getImprovedSlotNames(
            single.baselineCombination,
            combo
          ),
        };
      }
    );
  }

  return {
    presetId: req.presetId,
    presetName: req.presetName,
    baselineCombination: single.baselineCombination,
    recommendations,
    ...(horizontalTwoPullRecommendations.length > 0
      ? { horizontalTwoPullRecommendations }
      : {}),
    ...(verticalRecommendations !== undefined
      ? { verticalRecommendations }
      : {}),
    ...(synergyDuos !== undefined ? { synergyDuos } : {}),
    ...(whatIfResult ? { whatIfResult } : {}),
    computeTimeMs: performance.now() - t0,
  };
}

function roundToFour(val: number): number {
  const rounded = Math.round(val * 10000) / 10000;
  return Math.abs(rounded) < 1e-12 ? 0 : rounded;
}

function cleanPct(val: number): number {
  const rounded = roundToCent(val);
  return Math.abs(rounded) < 1e-9 ? 0 : rounded;
}

function isPopulatedTierEntry(
  raw: InvestmentTierModifier | readonly EffectBlock[] | undefined
): boolean {
  if (!raw) return false;
  const norm = normalizeInvestmentTierModifier(raw);
  return Boolean(
    (typeof norm.summary === 'string' && norm.summary.trim().length > 0) ||
      (typeof norm.baseStrengthDelta === 'number' &&
        Number.isFinite(norm.baseStrengthDelta) &&
        norm.baseStrengthDelta !== 0) ||
      (norm.tagsToAdd && norm.tagsToAdd.length > 0) ||
      (norm.effects && norm.effects.length > 0)
  );
}

/**
 * Computes fixed-denominator General Meta `% Tier Score` summary and marginal
 * per-tier (`M1–M6`, `W1–W5`, `P1–P6`) impacts for a single character in Roster
 * without mutating `engine` state.
 */
export function computeCharacterInvestmentBreakdown(
  engine: OptimizerEngine,
  request: CharacterInvestmentBreakdownRequest
): CharacterInvestmentBreakdownResult {
  const t0 = performance.now();
  const charIdx = engine.getCharIndex(request.characterId);
  if (charIdx < 0) {
    return {
      characterId: request.characterId,
      baselineTierScore: 0,
      currentTierScore: 0,
      baselineZero: true,
      summary: {
        deltaTierScore: 0,
        deltaTierScorePct: null,
        fromTierScore: 0,
        toTierScore: 0,
      },
      tiers: {},
      computeTimeMs: performance.now() - t0,
    };
  }

  const characters = engine.getCharacters();
  const char = characters[charIdx]!;
  const charParams = engine.getCharParams();
  const curParam = charParams[charIdx]!;
  const n = characters.length;
  const engineStrengths = engine.getTeamStrengths();
  const teamChars = engine.getTeamCharIndices();
  const calibrationOverrides = engine.getCalibrationOverrides();

  const evalMask = request.builtCharacterIds
    ? (() => {
        const mask = createMask(engine.getWordCount());
        for (const cid of request.builtCharacterIds) {
          const idx = engine.getCharIndex(cid);
          if (idx >= 0) {
            setBit(mask, idx);
          }
        }
        return mask;
      })()
    : cloneMask(engine.getBuiltMask());

  let effectiveOnlyIncludeBuilt = request.tierListParams.onlyIncludeBuilt;
  if (effectiveOnlyIncludeBuilt && !hasBit(evalMask, charIdx)) {
    setBit(evalMask, charIdx);
  }
  if (effectiveOnlyIncludeBuilt && popCount(evalMask) < 3) {
    effectiveOnlyIncludeBuilt = false;
  }
  const effectiveOnlyIncludeReleased =
    request.tierListParams.onlyIncludeReleased && char.released;

  const poolTeamIds = engine.getFilteredValidTeamIds({
    onlyIncludeBuilt: effectiveOnlyIncludeBuilt,
    onlyIncludeReleased: effectiveOnlyIncludeReleased,
    overrideBuiltMask: evalMask,
  });

  const charPoolPositions: number[] = [];
  const charTeamIds: number[] = [];
  for (let p = 0; p < poolTeamIds.length; p++) {
    const tid = poolTeamIds[p]!;
    const off = tid * 3;
    if (
      teamChars[off] === charIdx ||
      teamChars[off + 1] === charIdx ||
      teamChars[off + 2] === charIdx
    ) {
      charPoolPositions.push(p);
      charTeamIds.push(tid);
    }
  }

  const baselineInv = defaultInvestmentForCharacter(char);
  const reqInvestments = request.investments ?? engine.getInvestments();
  const reqApply = request.applyInvestments ?? engine.getApplyInvestments();
  const currentInv = getEffectiveAgentInvestment(char, reqInvestments, reqApply);

  const builtTeamCache: Array<TeamInstance | undefined> = new Array(
    charTeamIds.length
  );

  const evaluateCharStrengths = (
    targetInv: ResolvedAgentInvestment
  ): Float64Array => {
    const arr = new Float64Array(charTeamIds.length);
    if (charTeamIds.length === 0) return arr;

    const compiled = compileTargetInvestmentEvaluator(
      char,
      targetInv,
      calibrationOverrides
    );
    const tagsChanged = !areStringListsEqual(
      curParam.effectiveTags,
      compiled.effectiveTags
    );
    const overrideParam = tagsChanged
      ? buildCharRuntimeParams(char, charIdx, {
          investment: targetInv,
          applyInvestments: true,
          calibrationOverrides,
        })
      : null;
    const localCacheCtx = tagsChanged ? createFormulaCacheContext() : null;

    for (let j = 0; j < charTeamIds.length; j++) {
      const tid = charTeamIds[j]!;
      if (tagsChanged) {
        arr[j] = engine.computeTeamStrengthWithOverrideParam(
          tid,
          charIdx,
          overrideParam!,
          localCacheCtx!
        ).strength;
      } else {
        let team = builtTeamCache[j];
        if (!team) {
          team = engine.buildTeamInstance(tid);
          builtTeamCache[j] = team;
        }
        const oldInvSelf = curParam.hasActiveInvestment
          ? roundToCent(curParam.evalInvestment(team))
          : 0;
        const newInvSelf = compiled.evalDelta(team);
        arr[j] = roundToCent(engineStrengths[tid]! - oldInvSelf + newInvSelf);
      }
    }
    return arr;
  };

  const cacheKey = (inv: ResolvedAgentInvestment): string =>
    `${inv.mindscape}|${inv.wEnginePhase}|${inv.potential ?? 'none'}`;

  const strengthsCache = new Map<string, Float64Array>();
  const strengthsForInv = (inv: ResolvedAgentInvestment): Float64Array => {
    const key = cacheKey(inv);
    const hit = strengthsCache.get(key);
    if (hit) return hit;
    const arr = evaluateCharStrengths(inv);
    strengthsCache.set(key, arr);
    return arr;
  };

  const poolLen = poolTeamIds.length;
  const computePoolDenominators = (
    charStrengths: Float64Array
  ): PoolTierDenominators => {
    const poolStrengths = new Float64Array(poolLen);
    for (let p = 0; p < poolLen; p++) {
      poolStrengths[p] = engineStrengths[poolTeamIds[p]!]!;
    }
    for (let j = 0; j < charPoolPositions.length; j++) {
      poolStrengths[charPoolPositions[j]!] = charStrengths[j]!;
    }

    return computePoolTierDenominators(
      poolTeamIds,
      poolStrengths,
      teamChars,
      n,
      request.tierListParams
    );
  };

  const tierWeight = request.tierListParams.tierScoreStrongerWeight;
  const flexCurve = resolveEffectiveMetaFlexibilityCurve(request.tierListParams);
  const wcWeight = resolveEffectiveWheelchairPenaltyWeight(request.tierListParams);
  const wcTol = resolveEffectiveWheelchairPenaltyTolerance(request.tierListParams);
  const charMatePairKeys =
    wcWeight > 0 ? new Int32Array(charTeamIds.length) : null;
  if (charMatePairKeys) {
    for (let j = 0; j < charTeamIds.length; j++) {
      const cOff = charTeamIds[j]! * 3;
      const a = teamChars[cOff]!;
      const b = teamChars[cOff + 1]!;
      const c = teamChars[cOff + 2]!;
      const o1 = a === charIdx ? b : a;
      const o2 = c === charIdx ? b : c;
      charMatePairKeys[j] = pairBestKey(o1, o2, n);
    }
  }

  const scoreFromCharStrengths = (
    arr: Float64Array,
    denoms: PoolTierDenominators
  ): number => {
    if (arr.length === 0) return 0;
    const effArr = new Float64Array(arr.length);
    const pb = wcWeight > 0 && charMatePairKeys ? denoms.pairBest : null;
    for (let j = 0; j < arr.length; j++) {
      effArr[j] = pb
        ? applyWheelchairPenalty(
            arr[j]!,
            pb[charMatePairKeys![j]!]!,
            wcWeight,
            wcTol
          )
        : arr[j]!;
    }

    let metaCount = 0;
    for (let j = 0; j < effArr.length; j++) {
      if (effArr[j]! >= denoms.metaThreshold) metaCount++;
    }

    const repStrength = computeRepresentativeTeamStrengthFromFloat64Range(
      effArr,
      0,
      effArr.length,
      request.tierListParams
    );

    const strScore =
      denoms.maxRepStrength > 0 ? repStrength / denoms.maxRepStrength : 0;
    const metaScore = computeMetaFlexibilityScore(
      metaCount,
      denoms.maxMeta,
      flexCurve
    );
    const hi = Math.max(strScore, metaScore);
    const lo = Math.min(strScore, metaScore);
    return hi * tierWeight + lo * (1 - tierWeight);
  };

  const baselineCharStrengths = strengthsForInv(baselineInv);
  const baselineDenoms = computePoolDenominators(baselineCharStrengths);
  const baselineKey = cacheKey(baselineInv);
  const baselineTierScore = scoreFromCharStrengths(
    baselineCharStrengths,
    baselineDenoms
  );

  const currentCharStrengths = strengthsForInv(currentInv);
  const baselineZero = baselineTierScore <= 1e-9;
  const currentTierScore = scoreFromCharStrengths(
    currentCharStrengths,
    baselineDenoms
  );
  const summaryDelta = roundToFour(currentTierScore - baselineTierScore);
  const summaryPct = baselineZero
    ? null
    : cleanPct(((currentTierScore - baselineTierScore) / baselineTierScore) * 100);

  const stepScoreCache = new Map<string, number>();
  stepScoreCache.set(baselineKey, baselineTierScore);
  stepScoreCache.set(cacheKey(currentInv), currentTierScore);
  const scoreForStepInv = (inv: ResolvedAgentInvestment): number => {
    const key = cacheKey(inv);
    const hit = stepScoreCache.get(key);
    if (hit !== undefined) return hit;
    const score = scoreFromCharStrengths(strengthsForInv(inv), baselineDenoms);
    stepScoreCache.set(key, score);
    return score;
  };

  const tiers: Partial<Record<InvestmentEntryKey, CharacterInvestmentTierImpact>> =
    {};
  const mods = char.investmentModifiers;

  const computeTierStep = (
    key: InvestmentEntryKey,
    isMissingPenalty: boolean,
    withStepLevel: (useHigher: boolean) => ResolvedAgentInvestment
  ): void => {
    const lowerScore = scoreForStepInv(withStepLevel(false));
    const higherScore = scoreForStepInv(withStepLevel(true));
    const fromTierScore = isMissingPenalty ? higherScore : lowerScore;
    const toTierScore = isMissingPenalty ? lowerScore : higherScore;
    const rawDelta = toTierScore - fromTierScore;
    const deltaTierScore = roundToFour(rawDelta);
    const deltaTierScorePct = baselineZero
      ? null
      : cleanPct((rawDelta / baselineTierScore) * 100);
    tiers[key] = {
      key,
      deltaTierScore,
      deltaTierScorePct,
      fromTierScore,
      toTierScore,
    };
  };

  if (mods) {
    // Mindscapes M1..M6 (hold W-Engine phase and Potential at currentInv)
    for (let m = 1; m <= 6; m++) {
      const mKey = m as MindscapeTierKey;
      if (!isPopulatedTierEntry(mods.mindscapes?.[mKey])) continue;
      const isMissing =
        reqApply && m <= baselineInv.mindscape && m > currentInv.mindscape;
      computeTierStep(mKey, isMissing, (higher) => ({
        ...currentInv,
        mindscape: (higher ? m : m - 1) as MindscapeTierKey | 0,
      }));
    }

    // Signature W-Engine W1..W5 (hold Mindscape and Potential at currentInv)
    for (let w = 1; w <= 5; w++) {
      const wKey = w as WEngineTierKey;
      if (!isPopulatedTierEntry(getWEnginePhaseModifierEntry(mods, wKey))) {
        continue;
      }
      const isMissing =
        reqApply && w <= baselineInv.wEnginePhase && w > currentInv.wEnginePhase;
      computeTierStep(wEnginePhaseEntryKey(wKey), isMissing, (higher) => {
        const phase = (higher ? w : w - 1) as WEnginePhase;
        return {
          ...currentInv,
          wEnginePhase: phase,
          hasSigWEngine: phase >= 1,
        };
      });
    }

    // Awakened Potentials P1..P6 (hold Mindscape and W-Engine phase at currentInv)
    if (hasAwakenedPotential(char)) {
      const curPot = currentInv.potential ?? 6;
      const basePot = baselineInv.potential ?? 6;
      for (let p = 1; p <= 6; p++) {
        const pKey = p as PotentialTierKey;
        if (!isPopulatedTierEntry(mods.potentials?.[pKey])) continue;
        const isMissing = reqApply && p <= basePot && p > curPot;
        computeTierStep(`P${p}` as InvestmentEntryKey, isMissing, (higher) => ({
          ...currentInv,
          potential: (higher ? p : p - 1) as PotentialLevel,
        }));
      }
    }
  }

  return {
    characterId: char.id,
    baselineTierScore,
    currentTierScore,
    baselineZero,
    summary: {
      deltaTierScore: summaryDelta,
      deltaTierScorePct: summaryPct,
      fromTierScore: baselineTierScore,
      toTierScore: currentTierScore,
    },
    tiers,
    computeTimeMs: performance.now() - t0,
  };
}

