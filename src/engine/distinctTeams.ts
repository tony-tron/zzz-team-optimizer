import type {
  DistinctTeamsCombination,
  DistinctTeamsRequest,
  DistinctTeamsResult,
  DistinctTeamsSlotAssignment,
} from '@/types';
import { createMask, intersects, isSubset, setBit } from './bitset';
import {
  compileEffectBlocks,
  compileEndgameStageSlotEvaluator,
} from './effectCompiler';
import type { OptimizerEngine } from './scoring';
import type { TeamInstance } from './team';

function getAllPermutations(arr: number[]): number[][] {
  if (arr.length <= 1) return [arr.slice()];
  const result: number[][] = [];
  for (let i = 0; i < arr.length; i++) {
    const rest = [...arr.slice(0, i), ...arr.slice(i + 1)];
    for (const p of getAllPermutations(rest)) {
      result.push([arr[i]!, ...p]);
    }
  }
  return result;
}

function compareMetrics(
  scoreA: number,
  minA: number,
  totA: number,
  scoreB: number,
  minB: number,
  totB: number
): number {
  if (Math.abs(scoreA - scoreB) > 1e-9) return scoreB - scoreA;
  if (totA !== totB) return totB - totA;
  return minB - minA;
}

export interface PrecomputedEndgameSlotCache {
  readonly wordCount: number;
  readonly poolTeamIds: Int32Array;
  readonly poolSize: number;
  readonly poolMasksFlat: Uint32Array;
  readonly poolStrengths: Float64Array;
  readonly numOpts: number;
  readonly allowDupOpts: boolean;
  readonly maxChosenBonus: Float64Array;
  readonly bestOptIdx: Int32Array;
  readonly optBonusesFlat: Float64Array;
  readonly topOptIndicesByTeam: number[][];
  readonly slotSigs: string[];
  readonly slotEligible: Uint8Array[];
  readonly slotBonus: Float64Array[];
  readonly slotBaseEff: Float64Array[];
  readonly slotEff: Float64Array[];
}

export interface PrecomputeEndgameSlotCacheOptions {
  candidateTeamIds?: Int32Array;
  allowedMask?: Uint32Array;
  onlyIncludeReleased?: boolean;
  minTeamStrength?: number;
  /** Optional shared TeamInstance cache aligned 1:1 with candidateTeamIds for multi-preset reuse. */
  sharedTeamCache?: Array<TeamInstance | undefined>;
}

export interface SolveDistinctTeamsOptions {
  overrideBuiltMask?: Uint32Array;
  precomputedSlotCache?: PrecomputedEndgameSlotCache;
  /** Skip mask slicing when precomputedSlotCache is already filtered to the exact active pool and minTeamStrength is unset. */
  skipSlice?: boolean;
  /** Set true when poolStrengths inside precomputedSlotCache are not guaranteed to be sorted descending. */
  precomputedCacheUnsorted?: boolean;
  /** Optional strict sortScore floor: reject lineups with sortScore <= minSortScoreFloor + 1e-9. */
  minSortScoreFloor?: number;
  /** Optional character bitmask that must be completely covered across the k assigned teams. */
  requiredCharMask?: Uint32Array;
}

function buildPrecomputedSlotCacheFromIds(
  engine: OptimizerEngine,
  request: DistinctTeamsRequest,
  poolTeamIds: Int32Array,
  sharedTeamCache?: Array<TeamInstance | undefined>,
  strengthsOverride?: Float64Array,
  buildTeamOverride?: (teamId: number) => TeamInstance
): PrecomputedEndgameSlotCache {
  const k = request.slots.length;
  const n = poolTeamIds.length;
  const wordCount = engine.getWordCount();
  const masksFlat = engine.getTeamMasksFlat();
  const teamStrengths = strengthsOverride ?? engine.getTeamStrengths();
  const makeTeam =
    buildTeamOverride ?? ((tid: number) => engine.buildTeamInstance(tid));

  const poolMasksFlat = new Uint32Array(n * wordCount);
  const poolStrengths = new Float64Array(n);
  const candTeamCache: Array<TeamInstance | undefined> =
    sharedTeamCache && sharedTeamCache.length === n
      ? sharedTeamCache
      : new Array(n);

  function getCandTeam(i: number): TeamInstance {
    let t = candTeamCache[i];
    if (!t) {
      t = makeTeam(poolTeamIds[i]!);
      candTeamCache[i] = t;
    }
    return t;
  }

  for (let i = 0; i < n; i++) {
    const tid = poolTeamIds[i]!;
    poolStrengths[i] = teamStrengths[tid]!;
    const srcOff = tid * wordCount;
    const dstOff = i * wordCount;
    for (let w = 0; w < wordCount; w++) {
      poolMasksFlat[dstOff + w] = masksFlat[srcOff + w]!;
    }
  }

  const buffOptions = request.buffOptions ?? [];
  const numOpts = buffOptions.length;
  const allowDupOpts = request.allowDuplicateBuffOptions !== false;

  const maxChosenBonus = new Float64Array(n);
  const bestOptIdx = new Int32Array(n).fill(-1);
  const optBonusesFlat =
    numOpts > 0 ? new Float64Array(n * numOpts) : new Float64Array(0);
  const topOptIndicesByTeam: number[][] = numOpts > 0 ? new Array(n) : [];

  const calibrationOverrides = engine.getCalibrationOverrides();

  if (numOpts > 0) {
    const optEvaluators = buffOptions.map((opt) =>
      compileEffectBlocks(opt.effects, { calibrationOverrides })
    );
    for (let i = 0; i < n; i++) {
      const team = getCandTeam(i);
      let bestVal = 0;
      let bestB = -1;
      const positiveOpts: Array<{ b: number; val: number }> = [];

      for (let b = 0; b < numOpts; b++) {
        const raw = optEvaluators[b]!(team);
        const rounded = Math.round(raw * 1000) / 1000;
        const clamped = rounded > 0 ? rounded : 0;
        optBonusesFlat[i * numOpts + b] = clamped;
        if (clamped > 0) {
          positiveOpts.push({ b, val: clamped });
        }
        if (clamped > bestVal) {
          bestVal = clamped;
          bestB = b;
        }
      }

      maxChosenBonus[i] = bestVal;
      bestOptIdx[i] = bestB;

      if (!allowDupOpts) {
        positiveOpts.sort((a, b) => b.val - a.val || a.b - b.b);
        topOptIndicesByTeam[i] = positiveOpts.slice(0, k).map((o) => o.b);
      }
    }
  }

  const slotEligible: Uint8Array[] = new Array(k);
  const slotBonus: Float64Array[] = new Array(k);
  const slotBaseEff: Float64Array[] = new Array(k);
  const slotEff: Float64Array[] = new Array(k);
  const slotSigs: string[] = new Array(k);

  for (let s = 0; s < k; s++) {
    const slot = request.slots[s]!;
    const pinnedSorted = [...(slot.pinnedCharacterIds ?? [])].sort();
    const bannedSorted = [...(slot.bannedCharacterIds ?? [])].sort();
    slotSigs[s] = JSON.stringify({
      weak: slot.weak,
      resistant: slot.resistant,
      resistantDmgPct: slot.resistantDmgPct ?? 20,
      stunDurationSec: slot.stunDurationSec ?? 12,
      stunDmgMultPct: slot.stunDmgMultPct ?? 150,
      effects: slot.effects,
      pinned: pinnedSorted,
      banned: bannedSorted,
    });

    let dupOf = -1;
    for (let prev = 0; prev < s; prev++) {
      if (slotSigs[prev] === slotSigs[s]) {
        dupOf = prev;
        break;
      }
    }
    if (dupOf !== -1) {
      slotEligible[s] = slotEligible[dupOf]!;
      slotBonus[s] = slotBonus[dupOf]!;
      slotBaseEff[s] = slotBaseEff[dupOf]!;
      slotEff[s] = slotEff[dupOf]!;
      continue;
    }

    const eligible = new Uint8Array(n);
    const bonuses = new Float64Array(n);
    const baseEffs = new Float64Array(n);
    const effs = new Float64Array(n);

    let impossible = false;
    let pinnedMask: Uint32Array | null = null;
    if (pinnedSorted.length > 0) {
      if (pinnedSorted.length > 3) {
        impossible = true;
      } else {
        pinnedMask = createMask(wordCount);
        for (const pid of pinnedSorted) {
          const pIdx = engine.getCharIndex(pid);
          if (pIdx < 0) {
            impossible = true;
            break;
          }
          setBit(pinnedMask, pIdx);
        }
      }
    }

    let bannedMask: Uint32Array | null = null;
    if (!impossible && bannedSorted.length > 0) {
      bannedMask = createMask(wordCount);
      for (const bid of bannedSorted) {
        const bIdx = engine.getCharIndex(bid);
        if (bIdx >= 0) setBit(bannedMask, bIdx);
      }
      if (pinnedMask && intersects(pinnedMask, bannedMask)) {
        impossible = true;
      }
    }

    if (impossible) {
      baseEffs.fill(-Infinity);
      effs.fill(-Infinity);
      slotEligible[s] = eligible;
      slotBonus[s] = bonuses;
      slotBaseEff[s] = baseEffs;
      slotEff[s] = effs;
      continue;
    }

    const evalSlot = compileEndgameStageSlotEvaluator(slot, {
      calibrationOverrides,
    });

    const hasPinOrBan = pinnedMask !== null || bannedMask !== null;
    if (!hasPinOrBan) {
      eligible.fill(1);
      for (let i = 0; i < n; i++) {
        const roundedBonus = evalSlot
          ? Math.round(evalSlot(getCandTeam(i)) * 1000) / 1000
          : 0;
        bonuses[i] = roundedBonus;
        const baseEff = Math.round((poolStrengths[i]! + roundedBonus) * 1000) / 1000;
        baseEffs[i] = baseEff;
        effs[i] = Math.round((baseEff + maxChosenBonus[i]!) * 1000) / 1000;
      }
    } else {
      const tmpMask = createMask(wordCount);
      for (let i = 0; i < n; i++) {
        const mOff = i * wordCount;
        for (let w = 0; w < wordCount; w++) {
          tmpMask[w] = poolMasksFlat[mOff + w]!;
        }

        if (pinnedMask && !isSubset(pinnedMask, tmpMask)) {
          baseEffs[i] = -Infinity;
          effs[i] = -Infinity;
          continue;
        }
        if (bannedMask && intersects(tmpMask, bannedMask)) {
          baseEffs[i] = -Infinity;
          effs[i] = -Infinity;
          continue;
        }

        eligible[i] = 1;
        const roundedBonus = evalSlot
          ? Math.round(evalSlot(getCandTeam(i)) * 1000) / 1000
          : 0;
        bonuses[i] = roundedBonus;
        const baseEff = Math.round((poolStrengths[i]! + roundedBonus) * 1000) / 1000;
        baseEffs[i] = baseEff;
        effs[i] = Math.round((baseEff + maxChosenBonus[i]!) * 1000) / 1000;
      }
    }

    slotEligible[s] = eligible;
    slotBonus[s] = bonuses;
    slotBaseEff[s] = baseEffs;
    slotEff[s] = effs;
  }

  return {
    wordCount,
    poolTeamIds,
    poolSize: n,
    poolMasksFlat,
    poolStrengths,
    numOpts,
    allowDupOpts,
    maxChosenBonus,
    bestOptIdx,
    optBonusesFlat,
    topOptIndicesByTeam,
    slotSigs,
    slotEligible,
    slotBonus,
    slotBaseEff,
    slotEff,
  };
}

export function precomputeEndgameSlotCache(
  engine: OptimizerEngine,
  request: DistinctTeamsRequest,
  options?: PrecomputeEndgameSlotCacheOptions
): PrecomputedEndgameSlotCache {
  const candidateTeamIds =
    options?.candidateTeamIds ??
    engine.getFilteredValidTeamIds({
      onlyIncludeBuilt: options?.allowedMask ? true : request.onlyIncludeBuilt,
      onlyIncludeReleased:
        options?.onlyIncludeReleased ?? request.onlyIncludeReleased,
      overrideBuiltMask: options?.allowedMask,
      minStrength: options?.minTeamStrength ?? request.minTeamStrength,
    });
  return buildPrecomputedSlotCacheFromIds(
    engine,
    request,
    candidateTeamIds,
    options?.sharedTeamCache
  );
}

export function buildNeutralSlotCacheFromIds(
  engine: OptimizerEngine,
  slotCount: number,
  poolTeamIds: Int32Array,
  overrideStrengths?: Float64Array
): PrecomputedEndgameSlotCache {
  const n = poolTeamIds.length;
  const wordCount = engine.getWordCount();
  const masksFlat = engine.getTeamMasksFlat();
  const teamStrengths = engine.getTeamStrengths();

  const poolMasksFlat = new Uint32Array(n * wordCount);
  const poolStrengths = overrideStrengths
    ? new Float64Array(overrideStrengths)
    : new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const tid = poolTeamIds[i]!;
    if (!overrideStrengths) {
      poolStrengths[i] = teamStrengths[tid]!;
    }
    const srcOff = tid * wordCount;
    const dstOff = i * wordCount;
    for (let w = 0; w < wordCount; w++) {
      poolMasksFlat[dstOff + w] = masksFlat[srcOff + w]!;
    }
  }

  const maxChosenBonus = new Float64Array(n);
  const bestOptIdx = new Int32Array(n).fill(-1);
  const optBonusesFlat = new Float64Array(0);
  const topOptIndicesByTeam: number[][] = [];

  const neutralSig = '{"weak":[],"resistant":[],"effects":[],"pinned":[],"banned":[]}';
  const eligible = new Uint8Array(n).fill(1);
  const bonuses = new Float64Array(n);
  const baseEffs = new Float64Array(poolStrengths);
  const effs = new Float64Array(poolStrengths);

  const slotSigs = Array.from({ length: slotCount }, () => neutralSig);
  const slotEligible = Array.from({ length: slotCount }, () => eligible);
  const slotBonus = Array.from({ length: slotCount }, () => bonuses);
  const slotBaseEff = Array.from({ length: slotCount }, () => baseEffs);
  const slotEff = Array.from({ length: slotCount }, () => effs);

  return {
    wordCount,
    poolTeamIds,
    poolSize: n,
    poolMasksFlat,
    poolStrengths,
    numOpts: 0,
    allowDupOpts: true,
    maxChosenBonus,
    bestOptIdx,
    optBonusesFlat,
    topOptIndicesByTeam,
    slotSigs,
    slotEligible,
    slotBonus,
    slotBaseEff,
    slotEff,
  };
}

export function slicePrecomputedSlotCache(
  engine: OptimizerEngine,
  request: DistinctTeamsRequest,
  cache: PrecomputedEndgameSlotCache,
  overrideBuiltMask?: Uint32Array,
  unsorted = false
): PrecomputedEndgameSlotCache {
  const k = request.slots.length;
  const wordCount = cache.wordCount;
  const allowedMask = new Uint32Array(engine.getAllMask());
  if (request.onlyIncludeBuilt) {
    const built = overrideBuiltMask ?? engine.getBuiltMask();
    for (let w = 0; w < wordCount; w++) {
      allowedMask[w]! &= built[w]!;
    }
  }
  if (request.onlyIncludeReleased) {
    const released = engine.getReleasedMask();
    for (let w = 0; w < wordCount; w++) {
      allowedMask[w]! &= released[w]!;
    }
  }

  const minStr = request.minTeamStrength;
  const activePoolIndices: number[] = [];
  for (let p = 0; p < cache.poolSize; p++) {
    if (minStr !== undefined && cache.poolStrengths[p]! < minStr) {
      if (unsorted) {
        continue;
      }
      break;
    }
    const mOff = p * wordCount;
    let ok = true;
    for (let w = 0; w < wordCount; w++) {
      const mw = cache.poolMasksFlat[mOff + w]!;
      if (mw !== 0 && (mw & ~allowedMask[w]!) !== 0) {
        ok = false;
        break;
      }
    }
    if (ok) activePoolIndices.push(p);
  }

  const n = activePoolIndices.length;
  const numOpts = cache.numOpts;
  const allowDupOpts = cache.allowDupOpts;

  const poolTeamIds = new Int32Array(n);
  const poolMasksFlat = new Uint32Array(n * wordCount);
  const poolStrengths = new Float64Array(n);
  const maxChosenBonus = new Float64Array(n);
  const bestOptIdx = new Int32Array(n);
  const optBonusesFlat =
    numOpts > 0 ? new Float64Array(n * numOpts) : new Float64Array(0);
  const topOptIndicesByTeam: number[][] = numOpts > 0 ? new Array(n) : [];

  for (let i = 0; i < n; i++) {
    const p = activePoolIndices[i]!;
    poolTeamIds[i] = cache.poolTeamIds[p]!;
    poolStrengths[i] = cache.poolStrengths[p]!;
    maxChosenBonus[i] = cache.maxChosenBonus[p]!;
    bestOptIdx[i] = cache.bestOptIdx[p]!;

    const srcM = p * wordCount;
    const dstM = i * wordCount;
    for (let w = 0; w < wordCount; w++) {
      poolMasksFlat[dstM + w] = cache.poolMasksFlat[srcM + w]!;
    }

    if (numOpts > 0) {
      const srcO = p * numOpts;
      const dstO = i * numOpts;
      for (let b = 0; b < numOpts; b++) {
        optBonusesFlat[dstO + b] = cache.optBonusesFlat[srcO + b]!;
      }
      if (!allowDupOpts) {
        topOptIndicesByTeam[i] = cache.topOptIndicesByTeam[p]!;
      }
    }
  }

  const slotEligible: Uint8Array[] = new Array(k);
  const slotBonus: Float64Array[] = new Array(k);
  const slotBaseEff: Float64Array[] = new Array(k);
  const slotEff: Float64Array[] = new Array(k);

  for (let s = 0; s < k; s++) {
    let dupOf = -1;
    for (let prev = 0; prev < s; prev++) {
      if (cache.slotSigs[prev] === cache.slotSigs[s]) {
        dupOf = prev;
        break;
      }
    }
    if (dupOf !== -1) {
      slotEligible[s] = slotEligible[dupOf]!;
      slotBonus[s] = slotBonus[dupOf]!;
      slotBaseEff[s] = slotBaseEff[dupOf]!;
      slotEff[s] = slotEff[dupOf]!;
      continue;
    }

    const srcEl = cache.slotEligible[s]!;
    const srcBon = cache.slotBonus[s]!;
    const srcBase = cache.slotBaseEff[s]!;
    const srcEff = cache.slotEff[s]!;

    const dstEl = new Uint8Array(n);
    const dstBon = new Float64Array(n);
    const dstBase = new Float64Array(n);
    const dstEff = new Float64Array(n);

    for (let i = 0; i < n; i++) {
      const p = activePoolIndices[i]!;
      dstEl[i] = srcEl[p]!;
      dstBon[i] = srcBon[p]!;
      dstBase[i] = srcBase[p]!;
      dstEff[i] = srcEff[p]!;
    }

    slotEligible[s] = dstEl;
    slotBonus[s] = dstBon;
    slotBaseEff[s] = dstBase;
    slotEff[s] = dstEff;
  }

  return {
    wordCount,
    poolTeamIds,
    poolSize: n,
    poolMasksFlat,
    poolStrengths,
    numOpts,
    allowDupOpts,
    maxChosenBonus,
    bestOptIdx,
    optBonusesFlat,
    topOptIndicesByTeam,
    slotSigs: cache.slotSigs,
    slotEligible,
    slotBonus,
    slotBaseEff,
    slotEff,
  };
}

export function solveDistinctTeams(
  engine: OptimizerEngine,
  request: DistinctTeamsRequest,
  options?: SolveDistinctTeamsOptions
): DistinctTeamsResult {
  const t0 = performance.now();
  const k = request.slots.length;
  if (k === 0 || k > 5) {
    return {
      combinations: [],
      candidateTeamsEvaluated: 0,
      computeTimeMs: performance.now() - t0,
    };
  }

  const useTrialM0W1 = request.trialInvestmentMode === 'm0w1';
  const allowReuse = request.allowAgentReuseAcrossSlots === true;
  const minRequiredPool = allowReuse ? 1 : k;
  const allowedPoolMask =
    request.allowedCharacterIds && request.allowedCharacterIds.length > 0
      ? engine.buildMaskFromIds(request.allowedCharacterIds)
      : undefined;

  let precomputed: PrecomputedEndgameSlotCache;
  if (options?.precomputedSlotCache) {
    if (options.skipSlice && request.minTeamStrength === undefined) {
      precomputed = options.precomputedSlotCache;
    } else {
      precomputed = slicePrecomputedSlotCache(
        engine,
        request,
        options.precomputedSlotCache,
        options.overrideBuiltMask,
        options.precomputedCacheUnsorted ?? false
      );
    }
  } else {
    const candidateTeamIds = engine.getFilteredValidTeamIds({
      onlyIncludeBuilt: useTrialM0W1 ? false : request.onlyIncludeBuilt,
      onlyIncludeReleased: request.onlyIncludeReleased,
      overrideBuiltMask: options?.overrideBuiltMask,
      allowedMask: allowedPoolMask,
      minStrength: request.minTeamStrength,
      trialInvestmentMode: request.trialInvestmentMode,
    });
    if (candidateTeamIds.length < minRequiredPool) {
      return {
        combinations: [],
        ...(allowReuse
          ? { perSlotTopAssignments: Array.from({ length: k }, () => []) }
          : {}),
        candidateTeamsEvaluated: candidateTeamIds.length,
        computeTimeMs: performance.now() - t0,
      };
    }
    const trialStrengths = useTrialM0W1
      ? engine.getTrialM0W1TeamStrengths()
      : undefined;
    const trialTeamBuilder = useTrialM0W1
      ? (tid: number) => engine.buildTrialM0W1TeamInstance(tid)
      : undefined;
    precomputed = buildPrecomputedSlotCacheFromIds(
      engine,
      request,
      candidateTeamIds,
      undefined,
      trialStrengths,
      trialTeamBuilder
    );
  }

  const candidateTeamIds = precomputed.poolTeamIds;
  const n = candidateTeamIds.length;
  if (n < minRequiredPool) {
    return {
      combinations: [],
      ...(allowReuse
        ? { perSlotTopAssignments: Array.from({ length: k }, () => []) }
        : {}),
      candidateTeamsEvaluated: n,
      computeTimeMs: performance.now() - t0,
    };
  }

  const limit =
    typeof request.maxOptions === 'number' && request.maxOptions > 0
      ? Math.floor(request.maxOptions)
      : 50;

  const characters = engine.getCharacters();
  const wordCount = precomputed.wordCount;
  const teamChars = engine.getTeamCharIndices();
  const buffOptions = request.buffOptions ?? [];
  const {
    poolMasksFlat: candMasksFlat,
    poolStrengths: candStrengths,
    numOpts,
    allowDupOpts,
    maxChosenBonus,
    bestOptIdx,
    optBonusesFlat,
    topOptIndicesByTeam,
    slotEligible,
    slotBonus,
    slotBaseEff,
    slotEff,
    slotSigs,
  } = precomputed;

  if (allowReuse) {
    const buildAssignment = (
      s: number,
      cIdx: number,
      optIdx: number
    ): DistinctTeamsSlotAssignment => {
      const slot = request.slots[s]!;
      const tid = candidateTeamIds[cIdx]!;
      const cOff = tid * 3;
      const chosenOpt = optIdx >= 0 ? buffOptions[optIdx] : undefined;
      const chosenBonus =
        optIdx >= 0 ? optBonusesFlat[cIdx * numOpts + optIdx]! : 0;
      const baseStr = candStrengths[cIdx]!;
      const slotB = slotBonus[s]![cIdx]!;
      const effStr = Math.round((baseStr + slotB + chosenBonus) * 1000) / 1000;
      return {
        slotId: slot.id,
        slotName: slot.name,
        teamId: tid,
        characterIds: [
          characters[teamChars[cOff]!]!.id,
          characters[teamChars[cOff + 1]!]!.id,
          characters[teamChars[cOff + 2]!]!.id,
        ],
        baseStrength: baseStr,
        slotBonus: slotB,
        chosenBuffOptionId: chosenOpt?.id,
        chosenBuffOptionName: chosenOpt?.name,
        chosenBuffBonus: chosenBonus,
        effectiveStrength: effStr,
      };
    };

    const perSlotCap = Math.max(limit, 10);
    const rankedBySlot: number[][] = new Array(k);
    const perSlotTopAssignments: DistinctTeamsSlotAssignment[][] = new Array(k);

    for (let s = 0; s < k; s++) {
      const eligibleIndices: number[] = [];
      const elig = slotEligible[s]!;
      for (let i = 0; i < n; i++) {
        if (elig[i] === 1) eligibleIndices.push(i);
      }
      const effArr = slotEff[s]!;
      eligibleIndices.sort((a, b) => {
        const diff = effArr[b]! - effArr[a]!;
        if (Math.abs(diff) > 1e-9) return diff;
        const baseDiff = candStrengths[b]! - candStrengths[a]!;
        if (Math.abs(baseDiff) > 1e-9) return baseDiff;
        return candidateTeamIds[a]! - candidateTeamIds[b]!;
      });
      rankedBySlot[s] = eligibleIndices.slice(0, perSlotCap);
      perSlotTopAssignments[s] = rankedBySlot[s]!
        .slice(0, limit)
        .map((cIdx) => buildAssignment(s, cIdx, bestOptIdx[cIdx]!));
    }

    if (rankedBySlot.some((arr) => arr.length === 0)) {
      return {
        combinations: [],
        perSlotTopAssignments,
        candidateTeamsEvaluated: n,
        computeTimeMs: performance.now() - t0,
      };
    }

    // Build top-ranked combinations across independent slots without disjoint agent checks
    const beamCap = Math.min(perSlotCap, 8);
    interface ReuseComboEntry {
      teams: number[];
      opts: number[];
      tot: number;
      min: number;
      score: number;
    }
    const candidates: ReuseComboEntry[] = [];

    if (allowDupOpts || numOpts === 0) {
      let frontier: Array<{
        teams: number[];
        opts: number[];
        tot: number;
        min: number;
        score: number;
      }> = [{ teams: [], opts: [], tot: 0, min: Infinity, score: 0 }];
      const maxBeam = Math.max(limit * 4, 24);
      for (let s = 0; s < k; s++) {
        const next: typeof frontier = [];
        const slotTop = rankedBySlot[s]!.slice(0, beamCap);
        const effArr = slotEff[s]!;
        for (const item of frontier) {
          for (const cIdx of slotTop) {
            const eff = effArr[cIdx]!;
            const nextTot = Math.round((item.tot + eff) * 1000) / 1000;
            const nextMin = Math.round(Math.min(item.min, eff) * 1000) / 1000;
            const count = s + 1;
            const nextScore = 0.5 * nextMin + 0.5 * (nextTot / count);
            next.push({
              teams: [...item.teams, cIdx],
              opts: [...item.opts, bestOptIdx[cIdx]!],
              tot: nextTot,
              min: nextMin,
              score: nextScore,
            });
          }
        }
        next.sort((a, b) =>
          compareMetrics(a.score, a.min, a.tot, b.score, b.min, b.tot)
        );
        frontier = next.slice(0, s === k - 1 ? limit : maxBeam);
      }
      candidates.push(...frontier);
    } else {
      // Respect unique buff options across slots without restricting agent reuse
      const curTeams = new Array<number>(k);
      const curOpts = new Array<number>(k);
      const usedOpts = new Uint8Array(numOpts);
      const slotTops = rankedBySlot.map((arr) => arr.slice(0, Math.min(beamCap, 4)));
      const dfs = (s: number, tot: number, minV: number): void => {
        if (s === k) {
          const rTot = Math.round(tot * 1000) / 1000;
          const rMin = Math.round(minV * 1000) / 1000;
          const score = 0.5 * rMin + 0.5 * (rTot / k);
          candidates.push({
            teams: curTeams.slice(),
            opts: curOpts.slice(),
            tot: rTot,
            min: rMin,
            score,
          });
          return;
        }
        for (const cIdx of slotTops[s]!) {
          curTeams[s] = cIdx;
          const baseEff = slotBaseEff[s]![cIdx]!;
          const optList = topOptIndicesByTeam[cIdx]!;
          let tried = false;
          for (const b of optList) {
            if (usedOpts[b] === 1) continue;
            tried = true;
            usedOpts[b] = 1;
            curOpts[s] = b;
            const eff = Math.round((baseEff + optBonusesFlat[cIdx * numOpts + b]!) * 1000) / 1000;
            dfs(s + 1, tot + eff, Math.min(minV, eff));
            usedOpts[b] = 0;
          }
          if (!tried || numOpts < k) {
            curOpts[s] = -1;
            const eff = Math.round(baseEff * 1000) / 1000;
            dfs(s + 1, tot + eff, Math.min(minV, eff));
          }
        }
      };
      dfs(0, 0, Infinity);
      candidates.sort((a, b) =>
        compareMetrics(a.score, a.min, a.tot, b.score, b.min, b.tot)
      );
    }

    const combinations: DistinctTeamsCombination[] = candidates
      .slice(0, limit)
      .map((entry, idx) => ({
        rank: idx + 1,
        assignments: entry.teams.map((cIdx, s) =>
          buildAssignment(s, cIdx, entry.opts[s]!)
        ),
        totalStrength: entry.tot,
        minStrength: entry.min,
        sortScore: entry.score,
      }));

    return {
      combinations,
      perSlotTopAssignments,
      candidateTeamsEvaluated: n,
      computeTimeMs: performance.now() - t0,
    };
  }

  const maxGlobalOptSum = (() => {
    if (allowDupOpts || numOpts === 0) return Infinity;
    const optMax = new Float64Array(numOpts);
    for (let i = 0; i < n; i++) {
      const rowOff = i * numOpts;
      for (let b = 0; b < numOpts; b++) {
        const v = optBonusesFlat[rowOff + b]!;
        if (v > optMax[b]!) optMax[b] = v;
      }
    }
    optMax.sort((a, b) => b - a);
    let sum = 0;
    const cap = Math.min(k, numOpts);
    for (let b = 0; b < cap; b++) sum += optMax[b]!;
    return Math.round(sum * 1000) / 1000;
  })();

  // Sort eligible candidate indices per slot descending by effective strength
  const slotOrder: Int32Array[] = new Array(k);
  const maxSlotEff = new Float64Array(k);
  const maxSlotBaseEff = new Float64Array(k);

  for (let s = 0; s < k; s++) {
    let dupOf = -1;
    for (let prev = 0; prev < s; prev++) {
      if (slotSigs[prev] === slotSigs[s]) {
        dupOf = prev;
        break;
      }
    }
    if (dupOf !== -1) {
      slotOrder[s] = slotOrder[dupOf]!;
      maxSlotEff[s] = maxSlotEff[dupOf]!;
      maxSlotBaseEff[s] = maxSlotBaseEff[dupOf]!;
      continue;
    }

    const eligible = slotEligible[s]!;
    const effs = slotEff[s]!;
    const baseEffs = slotBaseEff[s]!;
    const eligibleList: number[] = [];
    let maxBase = -Infinity;
    for (let i = 0; i < n; i++) {
      if (eligible[i] === 1) {
        eligibleList.push(i);
        if (baseEffs[i]! > maxBase) maxBase = baseEffs[i]!;
      }
    }
    if (eligibleList.length === 0) {
      return {
        combinations: [],
        candidateTeamsEvaluated: n,
        computeTimeMs: performance.now() - t0,
      };
    }

    let alreadySorted = true;
    for (let i = 1; i < eligibleList.length; i++) {
      if (effs[eligibleList[i]!]! > effs[eligibleList[i - 1]!]!) {
        alreadySorted = false;
        break;
      }
    }
    if (!alreadySorted) {
      eligibleList.sort((a, b) => effs[b]! - effs[a]! || a - b);
    }
    slotOrder[s] = Int32Array.from(eligibleList);
    maxSlotEff[s] = effs[eligibleList[0]!]!;
    maxSlotBaseEff[s] = maxBase;
  }

  const minSortScoreFloor =
    typeof options?.minSortScoreFloor === 'number' &&
    Number.isFinite(options.minSortScoreFloor)
      ? options.minSortScoreFloor
      : undefined;
  const requiredCharMask = options?.requiredCharMask;

  // Fast path for k = 1
  if (k === 1) {
    const order = slotOrder[0]!;
    const eff0 = slotEff[0]!;
    const combinations: DistinctTeamsCombination[] = [];
    const slot0 = request.slots[0]!;

    for (let idx = 0; idx < order.length; idx++) {
      const i = order[idx]!;
      const tot = eff0[i]!;
      if (minSortScoreFloor !== undefined && tot <= minSortScoreFloor + 1e-9) {
        break;
      }
      if (requiredCharMask) {
        const mOff = i * wordCount;
        let matchesReq = true;
        for (let w = 0; w < wordCount; w++) {
          if (
            (candMasksFlat[mOff + w]! & requiredCharMask[w]!) !==
            requiredCharMask[w]!
          ) {
            matchesReq = false;
            break;
          }
        }
        if (!matchesReq) continue;
      }

      const tid = candidateTeamIds[i]!;
      const cOff = tid * 3;
      const optIdx = bestOptIdx[i]!;
      const chosenOpt = optIdx >= 0 ? buffOptions[optIdx] : undefined;

      const assignment: DistinctTeamsSlotAssignment = {
        slotId: slot0.id,
        slotName: slot0.name,
        teamId: tid,
        characterIds: [
          characters[teamChars[cOff]!]!.id,
          characters[teamChars[cOff + 1]!]!.id,
          characters[teamChars[cOff + 2]!]!.id,
        ],
        baseStrength: candStrengths[i]!,
        slotBonus: slotBonus[0]![i]!,
        chosenBuffOptionId: chosenOpt?.id,
        chosenBuffOptionName: chosenOpt?.name,
        chosenBuffBonus: maxChosenBonus[i]!,
        effectiveStrength: tot,
      };

      combinations.push({
        rank: combinations.length + 1,
        assignments: [assignment],
        totalStrength: tot,
        minStrength: tot,
        sortScore: tot,
      });
      if (combinations.length >= limit) break;
    }

    return {
      combinations,
      candidateTeamsEvaluated: n,
      computeTimeMs: performance.now() - t0,
    };
  }

  // Group identical slots and order most-constrained / highest-strength groups first
  const searchSlots = Array.from({ length: k }, (_, s) => s);
  const sigGroupOrder = new Map<string, number>();
  const uniqueGroups = Array.from(new Set(slotSigs));
  uniqueGroups.sort((sigA, sigB) => {
    const sA = slotSigs.indexOf(sigA);
    const sB = slotSigs.indexOf(sigB);
    const lenDiff = slotOrder[sA]!.length - slotOrder[sB]!.length;
    if (lenDiff !== 0) return lenDiff;
    return maxSlotEff[sB]! - maxSlotEff[sA]! || sA - sB;
  });
  uniqueGroups.forEach((sig, idx) => sigGroupOrder.set(sig, idx));

  searchSlots.sort((a, b) => {
    const gDiff = sigGroupOrder.get(slotSigs[a]!)! - sigGroupOrder.get(slotSigs[b]!)!;
    return gDiff !== 0 ? gDiff : a - b;
  });

  const sameAsPrevSlot = new Uint8Array(k);
  for (let d = 1; d < k; d++) {
    if (slotSigs[searchSlots[d]!] === slotSigs[searchSlots[d - 1]!]) {
      sameAsPrevSlot[d] = 1;
    }
  }

  const remMaxSum = new Float64Array(k);
  const remBaseMaxSum = new Float64Array(k);
  const remMaxMin = new Float64Array(k);
  for (let d = 0; d < k; d++) {
    let sum = 0;
    let baseSum = 0;
    let minVal = Infinity;
    for (let r = d + 1; r < k; r++) {
      const sr = searchSlots[r]!;
      const m = maxSlotEff[sr]!;
      sum += m;
      baseSum += maxSlotBaseEff[sr]!;
      if (m < minVal) minVal = m;
    }
    remMaxSum[d] = sum;
    remBaseMaxSum[d] = baseSum;
    remMaxMin[d] = minVal;
  }

  // When allowDuplicateBuffOptions is false and numOpts < k, at least (k - numOpts) slots
  // receive 0 buff option bonus, capping the maximum achievable minStrength globally.
  const globalDistinctMinCap = (() => {
    if (allowDupOpts || numOpts >= k) return Infinity;
    const sortedBaseMax = Array.from(maxSlotBaseEff).sort((a, b) => b - a);
    return sortedBaseMax[k - 1 - numOpts]!;
  })();

  const allSlotsIdentical = uniqueGroups.length === 1;
  const perms = allSlotsIdentical
    ? [Array.from({ length: k }, (_, i) => i)]
    : getAllPermutations(Array.from({ length: k }, (_, i) => i));
  const numPerms = perms.length;

  interface TopResultEntry {
    assignedTeams: Int32Array;
    assignedOpts: Int32Array;
    score: number;
    minVal: number;
    totVal: number;
  }

  const topResults: TopResultEntry[] = [];
  let thresholdScore = -Infinity;
  let thresholdMin = -Infinity;
  let thresholdTot = -Infinity;

  function updateThreshold(): void {
    if (topResults.length >= limit) {
      const worst = topResults[limit - 1]!;
      thresholdScore = worst.score;
      thresholdMin = worst.minVal;
      thresholdTot = worst.totVal;
    }
  }

  const visitedSets = new Set<string>();
  const pickedTeams = new Int32Array(k);
  const sortedPicked = new Int32Array(k);

  function evaluateDistinctBuffAssignment(
    perm: number[],
    basePlusSlot: Float64Array,
    assignedOptsOut: Int32Array
  ): { score: number; minV: number; totV: number } {
    // Fast path: check if top choices (excluding -1) are already mutually distinct
    let distinctBest = true;
    const seen = new Set<number>();
    for (let s = 0; s < k; s++) {
      const tIdx = sortedPicked[perm[s]!]!;
      const b = bestOptIdx[tIdx]!;
      if (b >= 0) {
        if (seen.has(b)) {
          distinctBest = false;
          break;
        }
        seen.add(b);
      }
    }

    if (distinctBest) {
      let tot = 0;
      let minV = Infinity;
      for (let s = 0; s < k; s++) {
        const tIdx = sortedPicked[perm[s]!]!;
        assignedOptsOut[s] = bestOptIdx[tIdx]!;
        const eff =
          Math.round((basePlusSlot[s]! + maxChosenBonus[tIdx]!) * 1000) / 1000;
        tot += eff;
        if (eff < minV) minV = eff;
      }
      const rTot = Math.round(tot * 1000) / 1000;
      const rMin = Math.round(minV * 1000) / 1000;
      return {
        score: 0.5 * rMin + 0.5 * (rTot / k),
        minV: rMin,
        totV: rTot,
      };
    }

    // Backtracking assignment over up to k best positive options + -1 (none)
    let bestScore = -Infinity;
    let bestMin = -Infinity;
    let bestTot = -Infinity;
    const curOpts = new Int32Array(k).fill(-1);
    const usedOptFlags = new Uint8Array(numOpts);

    function assignOpt(s: number, curTot: number, curMin: number): void {
      if (s === k) {
        const rTot = Math.round(curTot * 1000) / 1000;
        const rMin = Math.round(curMin * 1000) / 1000;
        const sc = 0.5 * rMin + 0.5 * (rTot / k);
        if (compareMetrics(sc, rMin, rTot, bestScore, bestMin, bestTot) < 0) {
          bestScore = sc;
          bestMin = rMin;
          bestTot = rTot;
          for (let j = 0; j < k; j++) assignedOptsOut[j] = curOpts[j]!;
        }
        return;
      }

      const tIdx = sortedPicked[perm[s]!]!;
      const candidates = topOptIndicesByTeam[tIdx]!;
      let triedPositive = false;
      for (let c = 0; c < candidates.length; c++) {
        const b = candidates[c]!;
        if (usedOptFlags[b] === 1) continue;
        triedPositive = true;
        usedOptFlags[b] = 1;
        curOpts[s] = b;
        const bonus = optBonusesFlat[tIdx * numOpts + b]!;
        const eff = Math.round((basePlusSlot[s]! + bonus) * 1000) / 1000;
        assignOpt(s + 1, curTot + eff, eff < curMin ? eff : curMin);
        usedOptFlags[b] = 0;
      }

      if (!triedPositive || numOpts < k) {
        curOpts[s] = -1;
        const eff = Math.round(basePlusSlot[s]! * 1000) / 1000;
        assignOpt(s + 1, curTot + eff, eff < curMin ? eff : curMin);
      }
    }

    assignOpt(0, 0, Infinity);
    return { score: bestScore, minV: bestMin, totV: bestTot };
  }

  const tmpBasePlusSlot = new Float64Array(k);
  const tmpSortedBase = new Float64Array(k);
  const tmpOpts = new Int32Array(k);
  const bestOptsBuf = new Int32Array(k);

  function evaluateLeaf(): void {
    for (let i = 0; i < k; i++) sortedPicked[i] = pickedTeams[i]!;
    sortedPicked.sort();

    if (!allSlotsIdentical) {
      let key = '';
      for (let i = 0; i < k; i++) {
        key += (i === 0 ? '' : ',') + sortedPicked[i];
      }
      if (visitedSets.has(key)) return;
      visitedSets.add(key);
    }

    let bestScore = -Infinity;
    let bestMin = -Infinity;
    let bestTot = -Infinity;
    let bestPerm: number[] | null = null;
    bestOptsBuf.fill(-1);

    for (let p = 0; p < numPerms; p++) {
      const perm = perms[p]!;
      let validPerm = true;
      for (let s = 0; s < k; s++) {
        const tIdx = sortedPicked[perm[s]!]!;
        if (slotEligible[s]![tIdx] === 0) {
          validPerm = false;
          break;
        }
      }
      if (!validPerm) continue;

      if (allowDupOpts || numOpts === 0) {
        let tot = 0;
        let minV = Infinity;
        for (let s = 0; s < k; s++) {
          const tIdx = sortedPicked[perm[s]!]!;
          const eff = slotEff[s]![tIdx]!;
          tot += eff;
          if (eff < minV) minV = eff;
        }
        const rTot = Math.round(tot * 1000) / 1000;
        const rMin = Math.round(minV * 1000) / 1000;
        const score = 0.5 * rMin + 0.5 * (rTot / k);

        if (compareMetrics(score, rMin, rTot, bestScore, bestMin, bestTot) < 0) {
          bestScore = score;
          bestMin = rMin;
          bestTot = rTot;
          bestPerm = perm;
          for (let s = 0; s < k; s++) {
            bestOptsBuf[s] = bestOptIdx[sortedPicked[perm[s]!]!]!;
          }
        }
      } else {
        let baseTot = 0;
        let optTotUpper = 0;
        let permUpperMin = Infinity;
        for (let s = 0; s < k; s++) {
          const tIdx = sortedPicked[perm[s]!]!;
          const bVal = slotBaseEff[s]![tIdx]!;
          tmpBasePlusSlot[s] = bVal;
          tmpSortedBase[s] = bVal;
          baseTot += bVal;
          optTotUpper += maxChosenBonus[tIdx]!;
          const effU = slotEff[s]![tIdx]!;
          if (effU < permUpperMin) permUpperMin = effU;
        }
        if (numOpts < k) {
          tmpSortedBase.sort((a, b) => b - a);
          const unboostedMin = tmpSortedBase[k - 1 - numOpts]!;
          if (unboostedMin < permUpperMin) permUpperMin = unboostedMin;
        }
        const permUpperTot = baseTot + Math.min(optTotUpper, maxGlobalOptSum);
        const permUpperScore = 0.5 * permUpperMin + 0.5 * (permUpperTot / k);
        if (
          topResults.length >= limit &&
          compareMetrics(
            permUpperScore,
            permUpperMin,
            permUpperTot,
            thresholdScore,
            thresholdMin,
            thresholdTot
          ) >= 0
        ) {
          continue;
        }
        if (
          minSortScoreFloor !== undefined &&
          permUpperScore <= minSortScoreFloor + 1e-9
        ) {
          continue;
        }
        if (
          bestPerm !== null &&
          compareMetrics(
            permUpperScore,
            permUpperMin,
            permUpperTot,
            bestScore,
            bestMin,
            bestTot
          ) >= 0
        ) {
          continue;
        }

        const res = evaluateDistinctBuffAssignment(
          perm,
          tmpBasePlusSlot,
          tmpOpts
        );
        if (
          compareMetrics(
            res.score,
            res.minV,
            res.totV,
            bestScore,
            bestMin,
            bestTot
          ) < 0
        ) {
          bestScore = res.score;
          bestMin = res.minV;
          bestTot = res.totV;
          bestPerm = perm;
          for (let s = 0; s < k; s++) {
            bestOptsBuf[s] = tmpOpts[s]!;
          }
        }
      }
    }

    if (bestPerm === null) return;
    if (
      minSortScoreFloor !== undefined &&
      bestScore <= minSortScoreFloor + 1e-9
    ) {
      return;
    }

    if (
      topResults.length >= limit &&
      compareMetrics(
        bestScore,
        bestMin,
        bestTot,
        thresholdScore,
        thresholdMin,
        thresholdTot
      ) >= 0
    ) {
      return;
    }

    const assignedTeams = new Int32Array(k);
    const assignedOpts = new Int32Array(k);
    for (let s = 0; s < k; s++) {
      assignedTeams[s] = sortedPicked[bestPerm[s]!]!;
      assignedOpts[s] = bestOptsBuf[s]!;
    }

    const entry: TopResultEntry = {
      assignedTeams,
      assignedOpts,
      score: bestScore,
      minVal: bestMin,
      totVal: bestTot,
    };

    let insertIdx = topResults.length;
    while (
      insertIdx > 0 &&
      compareMetrics(
        entry.score,
        entry.minVal,
        entry.totVal,
        topResults[insertIdx - 1]!.score,
        topResults[insertIdx - 1]!.minVal,
        topResults[insertIdx - 1]!.totVal
      ) < 0
    ) {
      insertIdx--;
    }
    topResults.splice(insertIdx, 0, entry);
    if (topResults.length > limit) {
      topResults.pop();
    }
    updateThreshold();
  }

  // Preallocated per-depth used character bitmask stack
  const usedStack: Uint32Array[] = Array.from(
    { length: k + 1 },
    () => new Uint32Array(wordCount)
  );

  const reqCharBits: number[] = [];
  if (requiredCharMask) {
    for (let w = 0; w < wordCount; w++) {
      let word = requiredCharMask[w]!;
      while (word !== 0) {
        const lsb = word & -word;
        const bitIdx = 31 - Math.clz32(lsb);
        reqCharBits.push(w * 32 + bitIdx);
        word ^= lsb;
      }
    }
  }

  const useFastTwoBitReq = reqCharBits.length >= 1 && reqCharBits.length <= 2;
  const fullReqBits = useFastTwoBitReq ? (1 << reqCharBits.length) - 1 : 0;
  let teamReqBits: Uint8Array | null = null;
  let maxTeamReqPop = 0;
  let reqCoverOrder: Int32Array[][] | null = null;
  let reqAnyOrder: Int32Array[] | null = null;
  let remCoverSum: Float64Array[] | null = null;
  let remCoverMin: Float64Array[] | null = null;

  if (useFastTwoBitReq) {
    const c0 = reqCharBits[0]!;
    const w0 = c0 >>> 5;
    const m0 = (1 << (c0 & 31)) >>> 0;
    const hasSecond = reqCharBits.length === 2;
    const c1 = hasSecond ? reqCharBits[1]! : 0;
    const w1 = c1 >>> 5;
    const m1 = hasSecond ? ((1 << (c1 & 31)) >>> 0) : 0;

    teamReqBits = new Uint8Array(n);
    let orAllReqBits = 0;
    for (let i = 0; i < n; i++) {
      const mOff = i * wordCount;
      let bits = (candMasksFlat[mOff + w0]! & m0) !== 0 ? 1 : 0;
      if (hasSecond && (candMasksFlat[mOff + w1]! & m1) !== 0) {
        bits |= 2;
      }
      if (bits !== 0) {
        teamReqBits[i] = bits;
        orAllReqBits |= bits;
        const pop = bits === 3 ? 2 : 1;
        if (pop > maxTeamReqPop) maxTeamReqPop = pop;
      }
    }

    if (
      (orAllReqBits & fullReqBits) !== fullReqBits ||
      k * maxTeamReqPop < reqCharBits.length
    ) {
      return {
        combinations: [],
        candidateTeamsEvaluated: n,
        computeTimeMs: performance.now() - t0,
      };
    }

    reqCoverOrder = new Array(k);
    reqAnyOrder = new Array(k);
    const reqCoverMaxEff: Float64Array[] = new Array(k);

    for (let s = 0; s < k; s++) {
      let dupOf = -1;
      for (let prev = 0; prev < s; prev++) {
        if (slotSigs[prev] === slotSigs[s]) {
          dupOf = prev;
          break;
        }
      }
      if (dupOf !== -1) {
        reqCoverOrder[s] = reqCoverOrder[dupOf]!;
        reqAnyOrder[s] = reqAnyOrder[dupOf]!;
        reqCoverMaxEff[s] = reqCoverMaxEff[dupOf]!;
        continue;
      }

      const ord = slotOrder[s]!;
      const effs = slotEff[s]!;
      const coverBuckets: number[][] = Array.from(
        { length: fullReqBits + 1 },
        () => []
      );
      const anyBucket: number[] = [];

      for (let idx = 0; idx < ord.length; idx++) {
        const tIdx = ord[idx]!;
        const tb = teamReqBits[tIdx]!;
        if (tb === 0) continue;
        anyBucket.push(tIdx);
        for (let m = 1; m <= fullReqBits; m++) {
          if ((tb & m) === m) coverBuckets[m]!.push(tIdx);
        }
      }

      const coverOrds: Int32Array[] = new Array(fullReqBits + 1);
      const maxEffs = new Float64Array(fullReqBits + 1);
      for (let m = 1; m <= fullReqBits; m++) {
        const arr = coverBuckets[m]!;
        coverOrds[m] = Int32Array.from(arr);
        maxEffs[m] = arr.length > 0 ? effs[arr[0]!]! : -Infinity;
      }
      reqCoverOrder[s] = coverOrds;
      reqAnyOrder[s] = Int32Array.from(anyBucket);
      reqCoverMaxEff[s] = maxEffs;
    }

    remCoverSum = Array.from({ length: k }, () =>
      new Float64Array(fullReqBits + 1).fill(-Infinity)
    );
    remCoverMin = Array.from({ length: k }, () =>
      new Float64Array(fullReqBits + 1).fill(-Infinity)
    );

    for (let depth = 0; depth < k - 1; depth++) {
      const rSumArr = remCoverSum[depth]!;
      const rMinArr = remCoverMin[depth]!;
      const baseRemSum = remMaxSum[depth]!;
      const baseRemMin = remMaxMin[depth]!;

      for (let m = 1; m <= fullReqBits; m++) {
        let bestSum = -Infinity;
        let bestMin = -Infinity;

        for (let r = depth + 1; r < k; r++) {
          const sr = searchSlots[r]!;
          const cMax = reqCoverMaxEff[sr]![m]!;
          if (!Number.isFinite(cMax)) continue;
          const candSum = baseRemSum - maxSlotEff[sr]! + cMax;
          const candMin = Math.min(baseRemMin, cMax);
          if (candSum > bestSum) bestSum = candSum;
          if (candMin > bestMin) bestMin = candMin;
        }

        if (m === 3 && k - 1 - depth >= 2) {
          for (let r1 = depth + 1; r1 < k; r1++) {
            const s1 = searchSlots[r1]!;
            const c1 = reqCoverMaxEff[s1]![1]!;
            if (!Number.isFinite(c1)) continue;
            for (let r2 = depth + 1; r2 < k; r2++) {
              if (r1 === r2) continue;
              const s2 = searchSlots[r2]!;
              const c2 = reqCoverMaxEff[s2]![2]!;
              if (!Number.isFinite(c2)) continue;
              const candSum =
                baseRemSum - maxSlotEff[s1]! - maxSlotEff[s2]! + c1 + c2;
              const candMin = Math.min(baseRemMin, c1, c2);
              if (candSum > bestSum) bestSum = candSum;
              if (candMin > bestMin) bestMin = candMin;
            }
          }
        }

        rSumArr[m] = bestSum;
        rMinArr[m] = bestMin;
      }
    }
  }

  function search(
    depth: number,
    curSum: number,
    curBaseSum: number,
    curMin: number,
    prevPosInSameSlotGroup: number,
    coveredBits: number
  ): void {
    const slot = searchSlots[depth]!;
    const fullOrder = slotOrder[slot]!;
    const effs = slotEff[slot]!;
    const baseEffs = slotBaseEff[slot]!;
    const remSum = remMaxSum[depth]!;
    const remBaseSum = remBaseMaxSum[depth]!;
    const remMin = remMaxMin[depth]!;
    const isLast = depth === k - 1;
    const remAfter = k - 1 - depth;
    const used = usedStack[depth]!;
    const nextUsed = usedStack[depth + 1]!;

    let order = fullOrder;
    let useFullOrder = true;
    if (useFastTwoBitReq) {
      const missingBits = fullReqBits & ~coveredBits;
      if (missingBits !== 0) {
        if (remAfter === 0) {
          order = reqCoverOrder![slot]![missingBits]!;
          useFullOrder = false;
        } else if (missingBits === 3 && maxTeamReqPop === 1 && remAfter === 1) {
          order = reqAnyOrder![slot]!;
          useFullOrder = false;
        }
      }
    }

    const orderLen = order.length;
    const startPos =
      useFullOrder &&
      sameAsPrevSlot[depth] === 1 &&
      prevPosInSameSlotGroup >= 0
        ? prevPosInSameSlotGroup + 1
        : 0;
    const depthRemCoverSum = useFastTwoBitReq ? remCoverSum![depth]! : null;
    const depthRemCoverMin = useFastTwoBitReq ? remCoverMin![depth]! : null;

    for (let pos = startPos; pos < orderLen; pos++) {
      const tIdx = order[pos]!;
      const candEff = effs[tIdx]!;
      const candBaseEff = baseEffs[tIdx]!;

      const nextCovered = teamReqBits
        ? coveredBits | teamReqBits[tIdx]!
        : coveredBits;
      const nextMissing = useFastTwoBitReq ? fullReqBits & ~nextCovered : 0;

      if (topResults.length >= limit || minSortScoreFloor !== undefined) {
        const monoTot = curSum + candEff + remSum;
        let upperMin = Math.min(curMin, candEff, remMin);
        if (globalDistinctMinCap < upperMin) upperMin = globalDistinctMinCap;
        const monoScore = 0.5 * upperMin + 0.5 * (monoTot / k);
        if (topResults.length >= limit) {
          if (monoScore < thresholdScore - 1e-9) break;
          if (
            Math.abs(monoScore - thresholdScore) <= 1e-9 &&
            monoTot < thresholdTot - 1e-9
          ) {
            break;
          }
        } else if (
          minSortScoreFloor !== undefined &&
          monoScore <= minSortScoreFloor + 1e-9
        ) {
          break;
        }

        if (nextMissing !== 0) {
          if (remAfter === 0) continue;
          const covRemSum = depthRemCoverSum![nextMissing]!;
          const covRemMin = depthRemCoverMin![nextMissing]!;
          if (!Number.isFinite(covRemSum)) continue;
          const tightTot = curSum + candEff + covRemSum;
          let tightMin = Math.min(curMin, candEff, covRemMin);
          if (globalDistinctMinCap < tightMin) tightMin = globalDistinctMinCap;
          const tightScore = 0.5 * tightMin + 0.5 * (tightTot / k);
          if (topResults.length >= limit) {
            if (tightScore < thresholdScore - 1e-9) continue;
            if (
              Math.abs(tightScore - thresholdScore) <= 1e-9 &&
              tightTot < thresholdTot - 1e-9
            ) {
              continue;
            }
          } else if (
            minSortScoreFloor !== undefined &&
            tightScore <= minSortScoreFloor + 1e-9
          ) {
            continue;
          }
        }

        if (!allowDupOpts && numOpts > 0) {
          const upperDistinctTot = curBaseSum + candBaseEff + remBaseSum + maxGlobalOptSum;
          if (upperDistinctTot < monoTot) {
            const distinctScore = 0.5 * upperMin + 0.5 * (upperDistinctTot / k);
            if (topResults.length >= limit) {
              if (distinctScore < thresholdScore - 1e-9) continue;
              if (
                Math.abs(distinctScore - thresholdScore) <= 1e-9 &&
                upperDistinctTot < thresholdTot - 1e-9
              ) {
                continue;
              }
            } else if (
              minSortScoreFloor !== undefined &&
              distinctScore <= minSortScoreFloor + 1e-9
            ) {
              continue;
            }
          }
        }
      } else if (nextMissing !== 0) {
        if (remAfter === 0) continue;
        if (!Number.isFinite(depthRemCoverSum![nextMissing]!)) continue;
      }

      const mOff = tIdx * wordCount;
      let overlaps = false;
      for (let w = 0; w < wordCount; w++) {
        if ((used[w]! & candMasksFlat[mOff + w]!) !== 0) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      pickedTeams[depth] = tIdx;
      const nextSum = curSum + candEff;
      const nextBaseSum = curBaseSum + candBaseEff;
      const nextMin = candEff < curMin ? candEff : curMin;

      if (isLast) {
        if (requiredCharMask && !useFastTwoBitReq) {
          let missingReq = false;
          for (let w = 0; w < wordCount; w++) {
            if (
              ((used[w]! | candMasksFlat[mOff + w]!) & requiredCharMask[w]!) !==
              requiredCharMask[w]!
            ) {
              missingReq = true;
              break;
            }
          }
          if (missingReq) continue;
        }
        evaluateLeaf();
        if (
          allSlotsIdentical &&
          (allowDupOpts || numOpts === 0) &&
          limit === 1 &&
          topResults.length >= 1
        ) {
          break;
        }
      } else {
        for (let w = 0; w < wordCount; w++) {
          nextUsed[w] = used[w]! | candMasksFlat[mOff + w]!;
        }
        search(
          depth + 1,
          nextSum,
          nextBaseSum,
          nextMin,
          useFullOrder ? pos : -1,
          nextCovered
        );
      }
    }
  }

  search(0, 0, 0, Infinity, -1, 0);

  const combinations: DistinctTeamsCombination[] = topResults.map(
    (entry, idx) => {
      const assignments: DistinctTeamsSlotAssignment[] = new Array(k);
      for (let s = 0; s < k; s++) {
        const slot = request.slots[s]!;
        const cIdx = entry.assignedTeams[s]!;
        const tid = candidateTeamIds[cIdx]!;
        const cOff = tid * 3;
        const optIdx = entry.assignedOpts[s]!;
        const chosenOpt = optIdx >= 0 ? buffOptions[optIdx] : undefined;
        const chosenBonus =
          optIdx >= 0 ? optBonusesFlat[cIdx * numOpts + optIdx]! : 0;
        const baseStr = candStrengths[cIdx]!;
        const slotB = slotBonus[s]![cIdx]!;
        const effStr =
          Math.round((baseStr + slotB + chosenBonus) * 1000) / 1000;

        assignments[s] = {
          slotId: slot.id,
          slotName: slot.name,
          teamId: tid,
          characterIds: [
            characters[teamChars[cOff]!]!.id,
            characters[teamChars[cOff + 1]!]!.id,
            characters[teamChars[cOff + 2]!]!.id,
          ],
          baseStrength: baseStr,
          slotBonus: slotB,
          chosenBuffOptionId: chosenOpt?.id,
          chosenBuffOptionName: chosenOpt?.name,
          chosenBuffBonus: chosenBonus,
          effectiveStrength: effStr,
        };
      }

      return {
        rank: idx + 1,
        assignments,
        totalStrength: entry.totVal,
        minStrength: entry.minVal,
        sortScore: entry.score,
      };
    }
  );

  return {
    combinations,
    candidateTeamsEvaluated: n,
    computeTimeMs: performance.now() - t0,
  };
}
