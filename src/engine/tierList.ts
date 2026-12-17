import type {
  CharacterTierEntry,
  CompactTeamSummary,
  EndgameTierListRequest,
  EndgameTierListResult,
  EndgameTierSlotDetail,
  MetaFlexibilityCurve,
  TierListBreakpoint,
  TierListParams,
  TierListResult,
  TopTeamAggregationMode,
  TopTeamSelectionMode,
} from '@/types';
import { precomputeEndgameSlotCache } from './distinctTeams';
import { roundToCent, type OptimizerEngine } from './scoring';
import type { TeamInstance } from './team';

export const AUTO_META_TOP_PERCENTS = [
  0.01, 0.025, 0.05, 0.1, 0.15, 0.2,
] as const;

export const DEFAULT_META_AUTO_TOP_PERCENT = 0.01;
export const DEFAULT_WHEELCHAIR_PENALTY_WEIGHT = 0.25;
export const DEFAULT_WHEELCHAIR_PENALTY_TOLERANCE = 0.5;

export function resolveEffectiveWheelchairPenaltyWeight(
  params: Pick<TierListParams, 'wheelchairPenaltyWeight'>
): number {
  const raw = params.wheelchairPenaltyWeight;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.min(1, raw));
  }
  return DEFAULT_WHEELCHAIR_PENALTY_WEIGHT;
}

export function resolveEffectiveWheelchairPenaltyTolerance(
  params: Pick<TierListParams, 'wheelchairPenaltyTolerance'>
): number {
  const raw = params.wheelchairPenaltyTolerance;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.min(10, raw));
  }
  return DEFAULT_WHEELCHAIR_PENALTY_TOLERANCE;
}

export function pairBestKey(a: number, b: number, charCount: number): number {
  return a < b ? a * charCount + b : b * charCount + a;
}

export function applyWheelchairPenalty(
  rawStrength: number,
  pairBestStrength: number,
  weight: number,
  tolerance: number
): number {
  if (weight <= 0 || !Number.isFinite(pairBestStrength)) {
    return rawStrength;
  }
  const gap = pairBestStrength - rawStrength;
  return gap > tolerance ? rawStrength - weight * (gap - tolerance) : rawStrength;
}

export function computePairBestStrengths(
  teamIds: Int32Array,
  strengths: Float64Array,
  teamChars: ArrayLike<number>,
  charCount: number,
  strengthsAlignedToPool = false
): Float64Array {
  const pairBest = new Float64Array(charCount * charCount).fill(-Infinity);
  for (let p = 0; p < teamIds.length; p++) {
    const tid = teamIds[p]!;
    const s = strengthsAlignedToPool ? strengths[p]! : strengths[tid]!;
    const off = tid * 3;
    const i0 = teamChars[off]!;
    const i1 = teamChars[off + 1]!;
    const i2 = teamChars[off + 2]!;

    const k01 = pairBestKey(i0, i1, charCount);
    if (s > pairBest[k01]!) pairBest[k01] = s;
    const k02 = pairBestKey(i0, i2, charCount);
    if (s > pairBest[k02]!) pairBest[k02] = s;
    const k12 = pairBestKey(i1, i2, charCount);
    if (s > pairBest[k12]!) pairBest[k12] = s;
  }
  return pairBest;
}

/**
 * Finds the k-th largest value (0-indexed: k=0 is max) in `arr[start .. start + len - 1]`.
 * Partitions that slice in place using 3-way Dutch National Flag quickselect so
 * every element in `[start .. start + target]` is `>= result` and every element
 * in `[start + target + 1 .. start + len - 1]` is `<= result`.
 */
export function kthLargestInFloat64Range(
  arr: Float64Array,
  start: number,
  len: number,
  k: number
): number {
  if (len <= 0) return 0;
  const target = start + Math.max(0, Math.min(len - 1, k));
  let left = start;
  let right = start + len - 1;
  while (left < right) {
    const mid = (left + right) >>> 1;
    const a = arr[left]!;
    const b = arr[mid]!;
    const c = arr[right]!;
    let pivot: number;
    if ((a >= b && b >= c) || (c >= b && b >= a)) pivot = b;
    else if ((b >= a && a >= c) || (c >= a && a >= b)) pivot = a;
    else pivot = c;

    let lt = left;
    let i = left;
    let gt = right;
    while (i <= gt) {
      const val = arr[i]!;
      if (val > pivot) {
        const tmp = arr[lt]!;
        arr[lt] = val;
        arr[i] = tmp;
        lt++;
        i++;
      } else if (val < pivot) {
        const tmp = arr[gt]!;
        arr[gt] = val;
        arr[i] = tmp;
        gt--;
      } else {
        i++;
      }
    }

    if (target < lt) {
      right = lt - 1;
    } else if (target > gt) {
      left = gt + 1;
    } else {
      return pivot;
    }
  }
  return arr[left]!;
}

export function resolveEffectiveMetaMode(
  params: Pick<TierListParams, 'metaThresholdMode' | 'metaStrengthThreshold'>
): 'auto' | 'custom' {
  return (
    params.metaThresholdMode ??
    (params.metaStrengthThreshold === 12 ? 'auto' : 'custom')
  );
}

export function resolveEffectiveTopTeamMode(
  params: Pick<
    TierListParams,
    'topTeamMode' | 'topTeamRank' | 'topXPercentStrongestTeam'
  >
): TopTeamSelectionMode {
  if (params.topTeamMode === 'rank' || params.topTeamMode === 'percent') {
    return params.topTeamMode;
  }
  return params.topTeamRank !== undefined ? 'rank' : 'percent';
}

export function resolveEffectiveTopTeamAggregation(
  params: Pick<TierListParams, 'topTeamAggregation'>
): TopTeamAggregationMode {
  if (
    params.topTeamAggregation === 'nth' ||
    params.topTeamAggregation === 'mean' ||
    params.topTeamAggregation === 'weightedMean'
  ) {
    return params.topTeamAggregation;
  }
  return 'mean';
}

export function resolveEffectiveMetaFlexibilityCurve(
  params: Pick<TierListParams, 'metaFlexibilityCurve'>
): MetaFlexibilityCurve {
  if (
    params.metaFlexibilityCurve === 'linear' ||
    params.metaFlexibilityCurve === 'sqrt'
  ) {
    return params.metaFlexibilityCurve;
  }
  return 'sqrt';
}

export function computeMetaFlexibilityScore(
  metaCount: number,
  maxMetaCount: number,
  curve: MetaFlexibilityCurve
): number {
  if (maxMetaCount <= 0 || metaCount <= 0) return 0;
  const ratio = metaCount / maxMetaCount;
  return curve === 'sqrt' ? Math.sqrt(ratio) : ratio;
}

export function resolveRepresentativeTeamIndex(
  teamCount: number,
  params: Pick<
    TierListParams,
    'topTeamMode' | 'topTeamRank' | 'topXPercentStrongestTeam'
  >
): number {
  if (teamCount <= 0) return 0;
  if (resolveEffectiveTopTeamMode(params) === 'rank') {
    const rank = Math.max(1, Math.round(params.topTeamRank ?? 3));
    return Math.min(teamCount - 1, rank - 1);
  }
  return Math.min(
    teamCount - 1,
    Math.max(0, Math.round(teamCount * params.topXPercentStrongestTeam))
  );
}

export function computeRepresentativeTeamStrengthFromSortedDesc(
  sortedDesc: readonly number[],
  params: Pick<
    TierListParams,
    'topTeamMode' | 'topTeamRank' | 'topTeamAggregation' | 'topXPercentStrongestTeam'
  >
): number {
  const len = sortedDesc.length;
  if (len === 0) return 0;
  const repIdx = resolveRepresentativeTeamIndex(len, params);
  const agg = resolveEffectiveTopTeamAggregation(params);
  if (agg === 'nth' || repIdx === 0) {
    return sortedDesc[repIdx]!;
  }
  const k = repIdx + 1;
  if (agg === 'mean') {
    let sum = 0;
    for (let i = 0; i < k; i++) {
      sum += sortedDesc[i]!;
    }
    return sum / k;
  }
  let weighted = 0;
  let weightSum = 0;
  for (let i = 0; i < k; i++) {
    const w = k - i;
    weighted += sortedDesc[i]! * w;
    weightSum += w;
  }
  return weighted / weightSum;
}

/**
 * Computes representative team strength over `arr[start .. start + len - 1]`.
 * Partitions that slice in place via quickselect so callers do not need to pre-sort.
 */
export function computeRepresentativeTeamStrengthFromFloat64Range(
  arr: Float64Array,
  start: number,
  len: number,
  params: Pick<
    TierListParams,
    'topTeamMode' | 'topTeamRank' | 'topTeamAggregation' | 'topXPercentStrongestTeam'
  >
): number {
  if (len <= 0) return 0;
  const repIdx = resolveRepresentativeTeamIndex(len, params);
  const agg = resolveEffectiveTopTeamAggregation(params);
  const kthVal = kthLargestInFloat64Range(arr, start, len, repIdx);
  if (agg === 'nth' || repIdx === 0) {
    return kthVal;
  }
  const k = repIdx + 1;
  if (agg === 'mean') {
    let sum = 0;
    for (let i = 0; i < k; i++) {
      sum += arr[start + i]!;
    }
    return sum / k;
  }
  // weightedMean: sort the top-k partitioned elements descending in place
  if (k <= 32) {
    for (let i = 1; i < k; i++) {
      const val = arr[start + i]!;
      let j = i - 1;
      while (j >= 0 && arr[start + j]! < val) {
        arr[start + j + 1] = arr[start + j]!;
        j--;
      }
      arr[start + j + 1] = val;
    }
  } else {
    arr.subarray(start, start + k).sort((a, b) => b - a);
  }
  let weighted = 0;
  let weightSum = 0;
  for (let i = 0; i < k; i++) {
    const w = k - i;
    weighted += arr[start + i]! * w;
    weightSum += w;
  }
  return weighted / weightSum;
}

export interface PoolTierDenominators {
  metaThreshold: number;
  maxRepStrength: number;
  maxMeta: number;
  pairBest: Float64Array | null;
}

/**
 * Computes exact pool-level Tier List denominators (`metaThreshold`, `maxRepStrength`, `maxMeta`)
 * from an arbitrary set of team IDs and corresponding strengths, matching `computeTierList`.
 */
export function computePoolTierDenominators(
  poolTeamIds: Int32Array,
  poolStrengths: Float64Array,
  teamChars: ArrayLike<number>,
  charCount: number,
  params: TierListParams
): PoolTierDenominators {
  const poolLen = poolTeamIds.length;
  let metaThreshold = params.metaStrengthThreshold;
  if (resolveEffectiveMetaMode(params) === 'auto' && poolLen > 0) {
    const copy = new Float64Array(poolStrengths);
    const pct = Math.max(
      0,
      Math.min(1, params.metaAutoTopPercent ?? DEFAULT_META_AUTO_TOP_PERCENT)
    );
    const idx = Math.min(poolLen - 1, Math.max(0, Math.floor(poolLen * pct)));
    const raw = kthLargestInFloat64Range(copy, 0, poolLen, idx);
    metaThreshold = Number(raw.toFixed(3));
  }

  const wcWeight = resolveEffectiveWheelchairPenaltyWeight(params);
  const wcTol = resolveEffectiveWheelchairPenaltyTolerance(params);
  const pairBest =
    wcWeight > 0 && poolLen > 0
      ? computePairBestStrengths(
          poolTeamIds,
          poolStrengths,
          teamChars,
          charCount,
          true
        )
      : null;

  const metaCounts = new Int32Array(charCount);
  const charCounts = new Int32Array(charCount);
  for (let p = 0; p < poolLen; p++) {
    const str = poolStrengths[p]!;
    const off = poolTeamIds[p]! * 3;
    const i0 = teamChars[off]!;
    const i1 = teamChars[off + 1]!;
    const i2 = teamChars[off + 2]!;
    charCounts[i0]!++;
    charCounts[i1]!++;
    charCounts[i2]!++;
    if (pairBest) {
      const eff0 = applyWheelchairPenalty(
        str,
        pairBest[pairBestKey(i1, i2, charCount)]!,
        wcWeight,
        wcTol
      );
      const eff1 = applyWheelchairPenalty(
        str,
        pairBest[pairBestKey(i0, i2, charCount)]!,
        wcWeight,
        wcTol
      );
      const eff2 = applyWheelchairPenalty(
        str,
        pairBest[pairBestKey(i0, i1, charCount)]!,
        wcWeight,
        wcTol
      );
      if (eff0 >= metaThreshold) metaCounts[i0]!++;
      if (eff1 >= metaThreshold) metaCounts[i1]!++;
      if (eff2 >= metaThreshold) metaCounts[i2]!++;
    } else if (str >= metaThreshold) {
      metaCounts[i0]!++;
      metaCounts[i1]!++;
      metaCounts[i2]!++;
    }
  }

  let maxMeta = 1;
  const charOffsets = new Int32Array(charCount + 1);
  for (let i = 0; i < charCount; i++) {
    if (metaCounts[i]! > maxMeta) maxMeta = metaCounts[i]!;
    charOffsets[i + 1] = charOffsets[i]! + charCounts[i]!;
  }

  const charStrengths = new Float64Array(charOffsets[charCount]!);
  const charWritePos = new Int32Array(charOffsets.subarray(0, charCount));
  for (let p = 0; p < poolLen; p++) {
    const str = poolStrengths[p]!;
    const off = poolTeamIds[p]! * 3;
    const i0 = teamChars[off]!;
    const i1 = teamChars[off + 1]!;
    const i2 = teamChars[off + 2]!;
    if (pairBest) {
      charStrengths[charWritePos[i0]!++] = applyWheelchairPenalty(
        str,
        pairBest[pairBestKey(i1, i2, charCount)]!,
        wcWeight,
        wcTol
      );
      charStrengths[charWritePos[i1]!++] = applyWheelchairPenalty(
        str,
        pairBest[pairBestKey(i0, i2, charCount)]!,
        wcWeight,
        wcTol
      );
      charStrengths[charWritePos[i2]!++] = applyWheelchairPenalty(
        str,
        pairBest[pairBestKey(i0, i1, charCount)]!,
        wcWeight,
        wcTol
      );
    } else {
      charStrengths[charWritePos[i0]!++] = str;
      charStrengths[charWritePos[i1]!++] = str;
      charStrengths[charWritePos[i2]!++] = str;
    }
  }

  let maxRepStrength = 0;
  for (let i = 0; i < charCount; i++) {
    const cnt = charCounts[i]!;
    if (cnt === 0) continue;
    const rep = computeRepresentativeTeamStrengthFromFloat64Range(
      charStrengths,
      charOffsets[i]!,
      cnt,
      params
    );
    if (rep > maxRepStrength) maxRepStrength = rep;
  }

  return { metaThreshold, maxRepStrength, maxMeta, pairBest };
}

function countAtLeastDesc(sortedDesc: Float64Array, threshold: number): number {
  let lo = 0;
  let hi = sortedDesc.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sortedDesc[mid]! >= threshold) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

export interface IncrementalPoolTierDenominatorResolver {
  baseDenoms: PoolTierDenominators;
  resolveWithCandidate: (
    candIdx: number,
    candTeamIds: Int32Array,
    candStrengths: Float64Array,
    fullPoolTeamIds: Int32Array,
    fullPoolStrengths: Float64Array
  ) => PoolTierDenominators;
}

export function createIncrementalPoolTierDenominatorResolver(
  builtTeamIds: Int32Array,
  baseBuiltStrengths: Float64Array,
  teamChars: ArrayLike<number>,
  charCount: number,
  params: TierListParams
): IncrementalPoolTierDenominatorResolver {
  const baseDenoms = computePoolTierDenominators(
    builtTeamIds,
    baseBuiltStrengths,
    teamChars,
    charCount,
    params
  );
  const builtLen = builtTeamIds.length;
  if (builtLen === 0) {
    return {
      baseDenoms,
      resolveWithCandidate: (
        _candIdx,
        _candTeamIds,
        _candStrengths,
        fullPoolTeamIds,
        fullPoolStrengths
      ) =>
        computePoolTierDenominators(
          fullPoolTeamIds,
          fullPoolStrengths,
          teamChars,
          charCount,
          params
        ),
    };
  }

  const wcWeight = resolveEffectiveWheelchairPenaltyWeight(params);
  const wcTol = resolveEffectiveWheelchairPenaltyTolerance(params);
  const basePairBest = baseDenoms.pairBest;
  const metaModeAuto = resolveEffectiveMetaMode(params) === 'auto';
  const metaPct = Math.max(
    0,
    Math.min(1, params.metaAutoTopPercent ?? DEFAULT_META_AUTO_TOP_PERCENT)
  );

  const builtCharCounts = new Int32Array(charCount);
  for (let p = 0; p < builtLen; p++) {
    const off = builtTeamIds[p]! * 3;
    builtCharCounts[teamChars[off]!]!++;
    builtCharCounts[teamChars[off + 1]!]!++;
    builtCharCounts[teamChars[off + 2]!]!++;
  }

  const builtIndices: number[] = [];
  const builtCharSortedEffs: Array<Float64Array | null> = new Array(charCount).fill(
    null
  );
  const builtCharRawStrs: Array<Float64Array | null> = basePairBest
    ? new Array(charCount).fill(null)
    : [];
  const builtCharMatePks: Array<Int32Array | null> = basePairBest
    ? new Array(charCount).fill(null)
    : [];
  const builtCharWritePos = new Int32Array(charCount);
  for (let i = 0; i < charCount; i++) {
    const cnt = builtCharCounts[i]!;
    if (cnt > 0) {
      builtIndices.push(i);
      builtCharSortedEffs[i] = new Float64Array(cnt);
      if (basePairBest) {
        builtCharRawStrs[i] = new Float64Array(cnt);
        builtCharMatePks[i] = new Int32Array(cnt);
      }
    }
  }

  const pairToBuiltChars = basePairBest ? new Map<number, number[]>() : null;
  for (let p = 0; p < builtLen; p++) {
    const str = baseBuiltStrengths[p]!;
    const off = builtTeamIds[p]! * 3;
    const i0 = teamChars[off]!;
    const i1 = teamChars[off + 1]!;
    const i2 = teamChars[off + 2]!;
    if (basePairBest) {
      const pk0 = pairBestKey(i1, i2, charCount);
      const pk1 = pairBestKey(i0, i2, charCount);
      const pk2 = pairBestKey(i0, i1, charCount);

      const pos0 = builtCharWritePos[i0]!++;
      builtCharRawStrs[i0]![pos0] = str;
      builtCharMatePks[i0]![pos0] = pk0;
      builtCharSortedEffs[i0]![pos0] = applyWheelchairPenalty(
        str,
        basePairBest[pk0]!,
        wcWeight,
        wcTol
      );
      let arr0 = pairToBuiltChars!.get(pk0);
      if (!arr0) {
        arr0 = [];
        pairToBuiltChars!.set(pk0, arr0);
      }
      arr0.push(i0);

      const pos1 = builtCharWritePos[i1]!++;
      builtCharRawStrs[i1]![pos1] = str;
      builtCharMatePks[i1]![pos1] = pk1;
      builtCharSortedEffs[i1]![pos1] = applyWheelchairPenalty(
        str,
        basePairBest[pk1]!,
        wcWeight,
        wcTol
      );
      let arr1 = pairToBuiltChars!.get(pk1);
      if (!arr1) {
        arr1 = [];
        pairToBuiltChars!.set(pk1, arr1);
      }
      arr1.push(i1);

      const pos2 = builtCharWritePos[i2]!++;
      builtCharRawStrs[i2]![pos2] = str;
      builtCharMatePks[i2]![pos2] = pk2;
      builtCharSortedEffs[i2]![pos2] = applyWheelchairPenalty(
        str,
        basePairBest[pk2]!,
        wcWeight,
        wcTol
      );
      let arr2 = pairToBuiltChars!.get(pk2);
      if (!arr2) {
        arr2 = [];
        pairToBuiltChars!.set(pk2, arr2);
      }
      arr2.push(i2);
    } else {
      builtCharSortedEffs[i0]![builtCharWritePos[i0]!++] = str;
      builtCharSortedEffs[i1]![builtCharWritePos[i1]!++] = str;
      builtCharSortedEffs[i2]![builtCharWritePos[i2]!++] = str;
    }
  }

  const builtCharBaseMeta = new Int32Array(charCount);
  const builtCharRepStr = new Float64Array(charCount);
  for (const i of builtIndices) {
    const arr = builtCharSortedEffs[i]!;
    arr.sort((a, b) => b - a);
    builtCharBaseMeta[i] = countAtLeastDesc(arr, baseDenoms.metaThreshold);
    const repIdx = resolveRepresentativeTeamIndex(arr.length, params);
    const agg = resolveEffectiveTopTeamAggregation(params);
    if (agg === 'nth' || repIdx === 0) {
      builtCharRepStr[i] = arr[repIdx]!;
    } else if (agg === 'mean') {
      let sum = 0;
      const k = repIdx + 1;
      for (let t = 0; t < k; t++) sum += arr[t]!;
      builtCharRepStr[i] = sum / k;
    } else {
      const k = repIdx + 1;
      let weighted = 0;
      let weightSum = 0;
      for (let t = 0; t < k; t++) {
        const w = k - t;
        weighted += arr[t]! * w;
        weightSum += w;
      }
      builtCharRepStr[i] = weighted / weightSum;
    }
  }

  let thresholdScratch = new Float64Array(builtLen + 512);
  let dirtyScratch = new Float64Array(builtLen + 256);
  const candMateMax = new Float64Array(charCount);
  const workPairBest = basePairBest ? new Float64Array(basePairBest) : null;
  const dirtyPairKeys: number[] = [];
  const dirtyCharFlags = new Uint8Array(charCount);

  return {
    baseDenoms,
    resolveWithCandidate: (
      candIdx,
      candTeamIds,
      candStrengths,
      _fullPoolTeamIds,
      fullPoolStrengths
    ) => {
      if (workPairBest && dirtyPairKeys.length > 0) {
        for (let k = 0; k < dirtyPairKeys.length; k++) {
          const pk = dirtyPairKeys[k]!;
          workPairBest[pk] = basePairBest![pk]!;
        }
        dirtyPairKeys.length = 0;
      }

      const cLen = candTeamIds.length;
      if (cLen === 0) return baseDenoms;

      const candO1 = new Int32Array(cLen);
      const candO2 = new Int32Array(cLen);
      if (workPairBest) {
        candMateMax.fill(-Infinity);
      }

      for (let j = 0; j < cLen; j++) {
        const off = candTeamIds[j]! * 3;
        const a = teamChars[off]!;
        const b = teamChars[off + 1]!;
        const c = teamChars[off + 2]!;
        const o1 = a === candIdx ? b : a;
        const o2 = c === candIdx ? b : c;
        candO1[j] = o1;
        candO2[j] = o2;

        const str = candStrengths[j]!;
        if (workPairBest) {
          const pk = pairBestKey(o1, o2, charCount);
          if (str > workPairBest[pk]!) {
            dirtyPairKeys.push(pk);
            workPairBest[pk] = str;
            const affected = pairToBuiltChars!.get(pk);
            if (affected) {
              for (let u = 0; u < affected.length; u++) {
                dirtyCharFlags[affected[u]!] = 1;
              }
            }
          }
          if (str > candMateMax[o1]!) candMateMax[o1] = str;
          if (str > candMateMax[o2]!) candMateMax[o2] = str;
        }
      }

      let metaThreshold = params.metaStrengthThreshold;
      const fullLen = fullPoolStrengths.length;
      if (metaModeAuto && fullLen > 0) {
        if (thresholdScratch.length < fullLen) {
          thresholdScratch = new Float64Array(fullLen);
        }
        thresholdScratch.set(fullPoolStrengths, 0);
        const idx = Math.min(fullLen - 1, Math.max(0, Math.floor(fullLen * metaPct)));
        const raw = kthLargestInFloat64Range(thresholdScratch, 0, fullLen, idx);
        metaThreshold = Number(raw.toFixed(3));
      }

      const candEff = new Float64Array(cLen);
      const extraByChar = new Map<number, number[]>();
      let candMetaCount = 0;

      for (let j = 0; j < cLen; j++) {
        const str = candStrengths[j]!;
        const o1 = candO1[j]!;
        const o2 = candO2[j]!;
        const effCand = workPairBest
          ? applyWheelchairPenalty(
              str,
              workPairBest[pairBestKey(o1, o2, charCount)]!,
              wcWeight,
              wcTol
            )
          : str;
        candEff[j] = effCand;
        if (effCand >= metaThreshold) candMetaCount++;

        const eff1 = workPairBest
          ? applyWheelchairPenalty(str, candMateMax[o2]!, wcWeight, wcTol)
          : str;
        let arr1 = extraByChar.get(o1);
        if (!arr1) {
          arr1 = [];
          extraByChar.set(o1, arr1);
        }
        arr1.push(eff1);

        const eff2 = workPairBest
          ? applyWheelchairPenalty(str, candMateMax[o1]!, wcWeight, wcTol)
          : str;
        let arr2 = extraByChar.get(o2);
        if (!arr2) {
          arr2 = [];
          extraByChar.set(o2, arr2);
        }
        arr2.push(eff2);
      }

      let maxRepStrength = computeRepresentativeTeamStrengthFromFloat64Range(
        candEff,
        0,
        cLen,
        params
      );
      let maxMeta = Math.max(1, candMetaCount);
      const sameThresh = metaThreshold === baseDenoms.metaThreshold;

      for (const i of builtIndices) {
        const extra = extraByChar.get(i);
        if (workPairBest && dirtyCharFlags[i] === 1) {
          dirtyCharFlags[i] = 0;
          const rawArr = builtCharRawStrs[i]!;
          const pkArr = builtCharMatePks[i]!;
          const baseLen = rawArr.length;
          const extraLen = extra ? extra.length : 0;
          const totalLen = baseLen + extraLen;
          if (dirtyScratch.length < totalLen) {
            dirtyScratch = new Float64Array(totalLen);
          }
          let totalMeta = 0;
          for (let t = 0; t < baseLen; t++) {
            const v = applyWheelchairPenalty(
              rawArr[t]!,
              workPairBest[pkArr[t]!]!,
              wcWeight,
              wcTol
            );
            dirtyScratch[t] = v;
            if (v >= metaThreshold) totalMeta++;
          }
          if (extra) {
            for (let k = 0; k < extraLen; k++) {
              const v = extra[k]!;
              dirtyScratch[baseLen + k] = v;
              if (v >= metaThreshold) totalMeta++;
            }
          }
          if (totalMeta > maxMeta) maxMeta = totalMeta;
          const rep = computeRepresentativeTeamStrengthFromFloat64Range(
            dirtyScratch,
            0,
            totalLen,
            params
          );
          if (rep > maxRepStrength) maxRepStrength = rep;
          continue;
        }

        const baseArr = builtCharSortedEffs[i]!;
        const baseLen = baseArr.length;
        const baseMeta = sameThresh
          ? builtCharBaseMeta[i]!
          : countAtLeastDesc(baseArr, metaThreshold);

        if (!extra) {
          if (baseMeta > maxMeta) maxMeta = baseMeta;
          if (builtCharRepStr[i]! > maxRepStrength) {
            maxRepStrength = builtCharRepStr[i]!;
          }
          continue;
        }

        let extraMeta = 0;
        let extraMax = -Infinity;
        for (let k = 0; k < extra.length; k++) {
          const v = extra[k]!;
          if (v >= metaThreshold) extraMeta++;
          if (v > extraMax) extraMax = v;
        }
        const totalMeta = baseMeta + extraMeta;
        if (totalMeta > maxMeta) maxMeta = totalMeta;

        const prevRepIdx = resolveRepresentativeTeamIndex(baseLen, params);
        const nextRepIdx = resolveRepresentativeTeamIndex(
          baseLen + extra.length,
          params
        );
        if (
          baseLen > nextRepIdx &&
          nextRepIdx === prevRepIdx &&
          extraMax <= baseArr[nextRepIdx]!
        ) {
          if (builtCharRepStr[i]! > maxRepStrength) {
            maxRepStrength = builtCharRepStr[i]!;
          }
        } else {
          const totalLen = baseLen + extra.length;
          if (dirtyScratch.length < totalLen) {
            dirtyScratch = new Float64Array(totalLen);
          }
          dirtyScratch.set(baseArr, 0);
          for (let k = 0; k < extra.length; k++) {
            dirtyScratch[baseLen + k] = extra[k]!;
          }
          const rep = computeRepresentativeTeamStrengthFromFloat64Range(
            dirtyScratch,
            0,
            totalLen,
            params
          );
          if (rep > maxRepStrength) maxRepStrength = rep;
        }
      }

      return {
        metaThreshold,
        maxRepStrength,
        maxMeta,
        pairBest: workPairBest ?? basePairBest,
      };
    },
  };
}

function resolveTier(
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

function resolvePercentileThresholdFromIds(
  teamIds: Int32Array,
  strengths: Float64Array,
  percent: number,
  fallback: number
): number {
  if (teamIds.length === 0) return fallback;
  const pct = Math.max(0, Math.min(1, percent));
  const idx = Math.min(
    teamIds.length - 1,
    Math.max(0, Math.floor(teamIds.length * pct))
  );
  const raw = strengths[teamIds[idx]!] ?? fallback;
  return Number(raw.toFixed(3));
}

export function resolveEffectiveMetaThreshold(
  engine: OptimizerEngine,
  params: Pick<
    TierListParams,
    | 'metaStrengthThreshold'
    | 'metaThresholdMode'
    | 'metaAutoTopPercent'
    | 'onlyIncludeBuilt'
    | 'onlyIncludeReleased'
  >,
  overrideBuiltMask?: Uint32Array
): number {
  if (resolveEffectiveMetaMode(params) !== 'auto') {
    return params.metaStrengthThreshold;
  }

  const teamIds = engine.getFilteredValidTeamIds({
    onlyIncludeBuilt: params.onlyIncludeBuilt,
    onlyIncludeReleased: params.onlyIncludeReleased,
    overrideBuiltMask,
  });

  if (teamIds.length === 0) {
    return params.metaStrengthThreshold;
  }

  return resolvePercentileThresholdFromIds(
    teamIds,
    engine.getTeamStrengths(),
    params.metaAutoTopPercent ?? DEFAULT_META_AUTO_TOP_PERCENT,
    params.metaStrengthThreshold
  );
}

export function computeTierList(
  engine: OptimizerEngine,
  params: TierListParams,
  options?: { overrideBuiltMask?: Uint32Array }
): TierListResult {
  const t0 = performance.now();

  const teamIds = engine.getFilteredValidTeamIds({
    onlyIncludeBuilt: params.onlyIncludeBuilt,
    onlyIncludeReleased: params.onlyIncludeReleased,
    overrideBuiltMask: options?.overrideBuiltMask,
  });

  if (teamIds.length === 0) {
    return {
      entries: [],
      maxNumMetaTeams: 0,
      maxTeamStrength: 0,
      maxRepStrength: 0,
      resolvedMetaThreshold: params.metaStrengthThreshold,
      autoThresholdsByPercent: {},
      computeTimeMs: performance.now() - t0,
    };
  }

  const characters = engine.getCharacters();
  const strengths = engine.getTeamStrengths();
  const teamChars = engine.getTeamCharIndices();
  const n = characters.length;

  const maxTeamStrength = strengths[teamIds[0]!]!;
  let maxNumMetaTeams = 0;

  const numMetaTeams = new Int32Array(n);
  const charTeamStrengths: number[][] = Array.from({ length: n }, () => []);
  const charStrongestTeams: CompactTeamSummary[][] = Array.from(
    { length: n },
    () => []
  );
  const charPeakRawStrength = new Float64Array(n).fill(-Infinity);
  const charRawCounts = new Int32Array(n);
  const charRawThirdStrength = new Float64Array(n).fill(-Infinity);

  const autoThresholdsByPercent: Record<string, number> = {};
  for (const pct of AUTO_META_TOP_PERCENTS) {
    autoThresholdsByPercent[String(pct)] = resolvePercentileThresholdFromIds(
      teamIds,
      strengths,
      pct,
      params.metaStrengthThreshold
    );
  }
  const activeAutoPct =
    params.metaAutoTopPercent ?? DEFAULT_META_AUTO_TOP_PERCENT;
  if (autoThresholdsByPercent[String(activeAutoPct)] === undefined) {
    autoThresholdsByPercent[String(activeAutoPct)] =
      resolvePercentileThresholdFromIds(
        teamIds,
        strengths,
        activeAutoPct,
        params.metaStrengthThreshold
      );
  }

  const metaThreshold =
    resolveEffectiveMetaMode(params) === 'auto'
      ? autoThresholdsByPercent[String(activeAutoPct)]!
      : params.metaStrengthThreshold;

  const wcWeight = resolveEffectiveWheelchairPenaltyWeight(params);
  const wcTol = resolveEffectiveWheelchairPenaltyTolerance(params);
  const pairBest =
    wcWeight > 0
      ? computePairBestStrengths(teamIds, strengths, teamChars, n, false)
      : null;

  for (let pos = 0; pos < teamIds.length; pos++) {
    const teamId = teamIds[pos]!;
    const strength = strengths[teamId]!;
    const cOff = teamId * 3;
    const i0 = teamChars[cOff]!;
    const i1 = teamChars[cOff + 1]!;
    const i2 = teamChars[cOff + 2]!;

    const summary: CompactTeamSummary = {
      teamId,
      characterIds: [
        characters[i0]!.id,
        characters[i1]!.id,
        characters[i2]!.id,
      ],
      totalStrength: strength,
    };

    const indices = [i0, i1, i2] as const;
    for (let k = 0; k < 3; k++) {
      const ci = indices[k]!;
      const rawCnt = ++charRawCounts[ci]!;
      if (rawCnt === 1) {
        charPeakRawStrength[ci] = strength;
      }
      if (rawCnt <= 3) {
        charStrongestTeams[ci]!.push(summary);
        if (rawCnt === 3) {
          charRawThirdStrength[ci] = strength;
        }
      } else if (strength >= charRawThirdStrength[ci]!) {
        charStrongestTeams[ci]!.push(summary);
      }

      let eff = strength;
      if (pairBest) {
        const o1 = indices[(k + 1) % 3]!;
        const o2 = indices[(k + 2) % 3]!;
        eff = applyWheelchairPenalty(
          strength,
          pairBest[pairBestKey(o1, o2, n)]!,
          wcWeight,
          wcTol
        );
      }

      if (eff >= metaThreshold) {
        const count = ++numMetaTeams[ci]!;
        if (count > maxNumMetaTeams) maxNumMetaTeams = count;
      }
      charTeamStrengths[ci]!.push(eff);
    }
  }

  const charRepStrengths = new Float64Array(n);
  let maxRepStrength = 0;
  for (let i = 0; i < n; i++) {
    const charStrengths = charTeamStrengths[i]!;
    if (charStrengths.length === 0) continue;
    if (pairBest) {
      charStrengths.sort((a, b) => b - a);
    }
    const repStrength = computeRepresentativeTeamStrengthFromSortedDesc(
      charStrengths,
      params
    );
    charRepStrengths[i] = repStrength;
    if (repStrength > maxRepStrength) maxRepStrength = repStrength;
  }

  const sortedBreakpoints = [...params.breakpoints].sort(
    (a, b) => b.minScore - a.minScore
  );

  const weight = params.tierScoreStrongerWeight;
  const flexCurve = resolveEffectiveMetaFlexibilityCurve(params);
  const entries: CharacterTierEntry[] = [];

  for (let i = 0; i < n; i++) {
    const charStrengths = charTeamStrengths[i]!;
    if (charStrengths.length === 0) continue;

    const metaCount = numMetaTeams[i]!;
    const numMetaTeamsTierScore = computeMetaFlexibilityScore(
      metaCount,
      maxNumMetaTeams,
      flexCurve
    );

    const repStrength = charRepStrengths[i]!;
    const maxTeamStrengthTierScore =
      maxRepStrength > 0 ? repStrength / maxRepStrength : 0;

    const maxScore = Math.max(numMetaTeamsTierScore, maxTeamStrengthTierScore);
    const minScore = Math.min(numMetaTeamsTierScore, maxTeamStrengthTierScore);
    const tierScore = maxScore * weight + minScore * (1 - weight);

    entries.push({
      characterId: characters[i]!.id,
      numMetaTeams: metaCount,
      numMetaTeamsTierScore,
      maxTeamStrength: charPeakRawStrength[i]!,
      maxTeamStrengthTierScore,
      tierScore,
      tier: resolveTier(tierScore, sortedBreakpoints),
      strongestTeams: charStrongestTeams[i]!,
    });
  }

  entries.sort(
    (a, b) =>
      b.tierScore - a.tierScore ||
      b.maxTeamStrength - a.maxTeamStrength ||
      a.characterId.localeCompare(b.characterId)
  );

  return {
    entries,
    maxNumMetaTeams,
    maxTeamStrength,
    maxRepStrength,
    resolvedMetaThreshold: metaThreshold,
    autoThresholdsByPercent,
    computeTimeMs: performance.now() - t0,
  };
}

interface CachedPresetByTid {
  readonly slotEligibleFull: Uint8Array[];
  readonly slotEffFull: Float64Array[];
  readonly slotEligibleByTid: Uint8Array[];
  readonly slotEffByTid: Float64Array[];
}

interface EngineEndgameTierCache {
  version: number;
  byPresetKey: Map<string, CachedPresetByTid>;
}

const endgameTierCacheByEngine = new WeakMap<
  OptimizerEngine,
  EngineEndgameTierCache
>();

function getEngineEndgameTierCache(
  engine: OptimizerEngine
): Map<string, CachedPresetByTid> {
  const version = engine.getMutationVersion();
  let entry = endgameTierCacheByEngine.get(engine);
  if (!entry || entry.version !== version) {
    entry = { version, byPresetKey: new Map() };
    endgameTierCacheByEngine.set(engine, entry);
  }
  return entry.byPresetKey;
}

function buildPresetSlotCacheKey(
  request: EndgameTierListRequest['presets'][number]['request']
): string {
  return JSON.stringify({
    slots: request.slots,
    buffOptions: request.buffOptions ?? [],
    allowDup: request.allowDuplicateBuffOptions !== false,
  });
}

export function computeEndgameTierList(
  engine: OptimizerEngine,
  request: EndgameTierListRequest
): EndgameTierListResult {
  const t0 = performance.now();
  const { tierListParams, presets } = request;
  const presetNames = presets.map((p) => p.presetName);
  const validPresets = presets.filter((p) => p.request.slots.length > 0);

  const teamIds = engine.getFilteredValidTeamIds({
    onlyIncludeBuilt: tierListParams.onlyIncludeBuilt,
    onlyIncludeReleased: tierListParams.onlyIncludeReleased,
  });

  if (validPresets.length === 0 || teamIds.length === 0) {
    return {
      entries: [],
      maxNumMetaTeams: 0,
      maxTeamStrength: 0,
      maxRepStrength: 0,
      resolvedMetaThreshold: tierListParams.metaStrengthThreshold,
      autoThresholdsByPercent: {},
      presetNames,
      slotDetailsByCharId: {},
      computeTimeMs: performance.now() - t0,
    };
  }

  const characters = engine.getCharacters();
  const teamChars = engine.getTeamCharIndices();
  const n = characters.length;
  const poolSize = teamIds.length;
  const totalCombos = engine.getTotalCombinations();
  const isFullPool = poolSize === totalCombos;
  const presetCacheMap = getEngineEndgameTierCache(engine);

  // Pre-extract flat character indices and per-character offsets for zero-allocation slot scans
  const poolC0 = new Int32Array(poolSize);
  const poolC1 = new Int32Array(poolSize);
  const poolC2 = new Int32Array(poolSize);
  const charMaxCounts = new Int32Array(n);

  for (let i = 0; i < poolSize; i++) {
    const cOff = teamIds[i]! * 3;
    const i0 = teamChars[cOff]!;
    const i1 = teamChars[cOff + 1]!;
    const i2 = teamChars[cOff + 2]!;
    poolC0[i] = i0;
    poolC1[i] = i1;
    poolC2[i] = i2;
    charMaxCounts[i0]!++;
    charMaxCounts[i1]!++;
    charMaxCounts[i2]!++;
  }

  const charOffsets = new Int32Array(n + 1);
  for (let ci = 0; ci < n; ci++) {
    charOffsets[ci + 1] = charOffsets[ci]! + charMaxCounts[ci]!;
  }
  const charSlotEffs = new Float64Array(charOffsets[n]!);
  const charSlotCounts = new Int32Array(n);
  const charSlotBestEff = new Float64Array(n);
  const charSlotBestPoolIdx = new Int32Array(n);
  const slotScratch = new Float64Array(poolSize);

  let sharedTeamCache: Array<TeamInstance | undefined> | undefined;
  const teamBestEff = new Float64Array(poolSize).fill(-Infinity);

  const wcWeight = resolveEffectiveWheelchairPenaltyWeight(tierListParams);
  const wcTol = resolveEffectiveWheelchairPenaltyTolerance(tierListParams);
  const slotPairBest = wcWeight > 0 ? new Float64Array(n * n) : null;
  const eligiblePoolIndices = wcWeight > 0 ? new Int32Array(poolSize) : null;

  const isAutoMeta = resolveEffectiveMetaMode(tierListParams) === 'auto';
  const activeAutoPct =
    tierListParams.metaAutoTopPercent ?? DEFAULT_META_AUTO_TOP_PERCENT;
  const autoPctSet = new Set<number>(AUTO_META_TOP_PERCENTS);
  autoPctSet.add(activeAutoPct);
  const autoPctsDesc = Array.from(autoPctSet).sort((a, b) => b - a);
  const sumAutoThresholds = new Map<number, number>();
  for (const pct of autoPctsDesc) sumAutoThresholds.set(pct, 0);

  let totalSlotsEvaluated = 0;
  let sumSlotMetaThresholds = 0;
  const charHasAnyTeam = new Uint8Array(n);
  const charTotalMetaCount = new Int32Array(n);
  const charSumBestRep = new Float64Array(n);
  const charSumBestPeak = new Float64Array(n);
  const slotDetailsByCharIdx: EndgameTierSlotDetail[][] = Array.from(
    { length: n },
    () => []
  );

  const presetBestRep = new Float64Array(n);
  const presetBestPeak = new Float64Array(n);
  const presetBestSlotIdx = new Int32Array(n);
  const presetBestTeamPoolIdx = new Int32Array(n);

  for (let p = 0; p < validPresets.length; p++) {
    const preset = validPresets[p]!;
    const k = preset.request.slots.length;
    const presetKey = buildPresetSlotCacheKey(preset.request);
    const cachedFull = presetCacheMap.get(presetKey);

    let liveCache: ReturnType<typeof precomputeEndgameSlotCache> | null = null;
    if (!cachedFull) {
      if (!sharedTeamCache) {
        sharedTeamCache = new Array(poolSize);
      }
      liveCache = precomputeEndgameSlotCache(engine, preset.request, {
        candidateTeamIds: teamIds,
        sharedTeamCache,
      });

      if (isFullPool && totalCombos > 0) {
        const slotEligibleByTid: Uint8Array[] = new Array(k);
        const slotEffByTid: Float64Array[] = new Array(k);
        for (let s = 0; s < k; s++) {
          const elByTid = new Uint8Array(totalCombos);
          const efByTid = new Float64Array(totalCombos);
          const srcEl = liveCache.slotEligible[s]!;
          const srcEf = liveCache.slotEff[s]!;
          for (let i = 0; i < poolSize; i++) {
            const tid = teamIds[i]!;
            elByTid[tid] = srcEl[i]!;
            efByTid[tid] = srcEf[i]!;
          }
          slotEligibleByTid[s] = elByTid;
          slotEffByTid[s] = efByTid;
        }
        if (presetCacheMap.size >= 8) {
          presetCacheMap.clear();
        }
        presetCacheMap.set(presetKey, {
          slotEligibleFull: liveCache.slotEligible,
          slotEffFull: liveCache.slotEff,
          slotEligibleByTid,
          slotEffByTid,
        });
      }
    }

    presetBestRep.fill(-Infinity);
    presetBestPeak.fill(-Infinity);
    presetBestSlotIdx.fill(-1);
    presetBestTeamPoolIdx.fill(-1);

    for (let s = 0; s < k; s++) {
      const useDirectAligned = !cachedFull || isFullPool;
      const directEligible = cachedFull
        ? cachedFull.slotEligibleFull[s]!
        : liveCache!.slotEligible[s]!;
      const directEff = cachedFull
        ? cachedFull.slotEffFull[s]!
        : liveCache!.slotEff[s]!;

      charSlotCounts.fill(0);
      charSlotBestEff.fill(-Infinity);
      charSlotBestPoolIdx.fill(-1);
      if (slotPairBest) {
        slotPairBest.fill(-Infinity);
      }

      let eligibleCount = 0;
      if (useDirectAligned) {
        for (let i = 0; i < poolSize; i++) {
          if (directEligible[i] !== 1) continue;
          const eff = directEff[i]!;
          if (eligiblePoolIndices) {
            eligiblePoolIndices[eligibleCount] = i;
          }
          slotScratch[eligibleCount++] = eff;
          if (eff > teamBestEff[i]!) teamBestEff[i] = eff;

          const i0 = poolC0[i]!;
          const i1 = poolC1[i]!;
          const i2 = poolC2[i]!;

          if (slotPairBest) {
            const k01 = pairBestKey(i0, i1, n);
            if (eff > slotPairBest[k01]!) slotPairBest[k01] = eff;
            const k02 = pairBestKey(i0, i2, n);
            if (eff > slotPairBest[k02]!) slotPairBest[k02] = eff;
            const k12 = pairBestKey(i1, i2, n);
            if (eff > slotPairBest[k12]!) slotPairBest[k12] = eff;
          } else {
            charSlotEffs[charOffsets[i0]! + charSlotCounts[i0]!++] = eff;
            charSlotEffs[charOffsets[i1]! + charSlotCounts[i1]!++] = eff;
            charSlotEffs[charOffsets[i2]! + charSlotCounts[i2]!++] = eff;
          }

          if (eff > charSlotBestEff[i0]!) {
            charSlotBestEff[i0] = eff;
            charSlotBestPoolIdx[i0] = i;
          }
          if (eff > charSlotBestEff[i1]!) {
            charSlotBestEff[i1] = eff;
            charSlotBestPoolIdx[i1] = i;
          }
          if (eff > charSlotBestEff[i2]!) {
            charSlotBestEff[i2] = eff;
            charSlotBestPoolIdx[i2] = i;
          }
        }
      } else {
        const eligibleByTid = cachedFull!.slotEligibleByTid[s]!;
        const effByTid = cachedFull!.slotEffByTid[s]!;
        for (let i = 0; i < poolSize; i++) {
          const tid = teamIds[i]!;
          if (eligibleByTid[tid] !== 1) continue;
          const eff = effByTid[tid]!;
          if (eligiblePoolIndices) {
            eligiblePoolIndices[eligibleCount] = i;
          }
          slotScratch[eligibleCount++] = eff;
          if (eff > teamBestEff[i]!) teamBestEff[i] = eff;

          const i0 = poolC0[i]!;
          const i1 = poolC1[i]!;
          const i2 = poolC2[i]!;

          if (slotPairBest) {
            const k01 = pairBestKey(i0, i1, n);
            if (eff > slotPairBest[k01]!) slotPairBest[k01] = eff;
            const k02 = pairBestKey(i0, i2, n);
            if (eff > slotPairBest[k02]!) slotPairBest[k02] = eff;
            const k12 = pairBestKey(i1, i2, n);
            if (eff > slotPairBest[k12]!) slotPairBest[k12] = eff;
          } else {
            charSlotEffs[charOffsets[i0]! + charSlotCounts[i0]!++] = eff;
            charSlotEffs[charOffsets[i1]! + charSlotCounts[i1]!++] = eff;
            charSlotEffs[charOffsets[i2]! + charSlotCounts[i2]!++] = eff;
          }

          if (eff > charSlotBestEff[i0]!) {
            charSlotBestEff[i0] = eff;
            charSlotBestPoolIdx[i0] = i;
          }
          if (eff > charSlotBestEff[i1]!) {
            charSlotBestEff[i1] = eff;
            charSlotBestPoolIdx[i1] = i;
          }
          if (eff > charSlotBestEff[i2]!) {
            charSlotBestEff[i2] = eff;
            charSlotBestPoolIdx[i2] = i;
          }
        }
      }

      if (eligibleCount === 0) continue;

      if (slotPairBest && eligiblePoolIndices) {
        for (let ei = 0; ei < eligibleCount; ei++) {
          const poolIdx = eligiblePoolIndices[ei]!;
          const rawEff = slotScratch[ei]!;
          const i0 = poolC0[poolIdx]!;
          const i1 = poolC1[poolIdx]!;
          const i2 = poolC2[poolIdx]!;
          charSlotEffs[charOffsets[i0]! + charSlotCounts[i0]!++] =
            applyWheelchairPenalty(
              rawEff,
              slotPairBest[pairBestKey(i1, i2, n)]!,
              wcWeight,
              wcTol
            );
          charSlotEffs[charOffsets[i1]! + charSlotCounts[i1]!++] =
            applyWheelchairPenalty(
              rawEff,
              slotPairBest[pairBestKey(i0, i2, n)]!,
              wcWeight,
              wcTol
            );
          charSlotEffs[charOffsets[i2]! + charSlotCounts[i2]!++] =
            applyWheelchairPenalty(
              rawEff,
              slotPairBest[pairBestKey(i0, i1, n)]!,
              wcWeight,
              wcTol
            );
        }
      }

      let prevSearchLen = eligibleCount;
      let activeAutoThreshold = tierListParams.metaStrengthThreshold;
      for (let pi = 0; pi < autoPctsDesc.length; pi++) {
        const pct = autoPctsDesc[pi]!;
        const clampedPct = Math.max(0, Math.min(1, pct));
        const idx = Math.min(
          eligibleCount - 1,
          Math.max(0, Math.floor(eligibleCount * clampedPct))
        );
        const raw = kthLargestInFloat64Range(slotScratch, 0, prevSearchLen, idx);
        prevSearchLen = idx + 1;
        const rounded = Number(raw.toFixed(3));
        sumAutoThresholds.set(pct, (sumAutoThresholds.get(pct) ?? 0) + rounded);
        if (pct === activeAutoPct) {
          activeAutoThreshold = rounded;
        }
      }

      const slotMetaThreshold = isAutoMeta
        ? activeAutoThreshold
        : tierListParams.metaStrengthThreshold;
      sumSlotMetaThresholds += slotMetaThreshold;
      totalSlotsEvaluated++;

      for (let ci = 0; ci < n; ci++) {
        const cnt = charSlotCounts[ci]!;
        if (cnt === 0) continue;
        charHasAnyTeam[ci] = 1;

        const off = charOffsets[ci]!;
        let slotMeta = 0;
        for (let j = 0; j < cnt; j++) {
          if (charSlotEffs[off + j]! >= slotMetaThreshold) {
            slotMeta++;
          }
        }
        charTotalMetaCount[ci]! += slotMeta;

        const repStrength = computeRepresentativeTeamStrengthFromFloat64Range(
          charSlotEffs,
          off,
          cnt,
          tierListParams
        );
        const peakStrength = charSlotBestEff[ci]!;

        if (
          repStrength > presetBestRep[ci]! ||
          (repStrength === presetBestRep[ci]! &&
            peakStrength > presetBestPeak[ci]!)
        ) {
          presetBestRep[ci] = repStrength;
          presetBestPeak[ci] = peakStrength;
          presetBestSlotIdx[ci] = s;
          presetBestTeamPoolIdx[ci] = charSlotBestPoolIdx[ci]!;
        }
      }
    }

    for (let ci = 0; ci < n; ci++) {
      const bestSlotIdx = presetBestSlotIdx[ci]!;
      if (bestSlotIdx >= 0) {
        charSumBestRep[ci]! += presetBestRep[ci]!;
        charSumBestPeak[ci]! += presetBestPeak[ci]!;
        const bestPoolIdx = presetBestTeamPoolIdx[ci]!;
        const bestStrength = roundToCent(presetBestPeak[ci]!);
        let bestTeam: CompactTeamSummary | null = null;
        if (bestPoolIdx >= 0) {
          const tid = teamIds[bestPoolIdx]!;
          bestTeam = {
            teamId: tid,
            characterIds: [
              characters[poolC0[bestPoolIdx]!]!.id,
              characters[poolC1[bestPoolIdx]!]!.id,
              characters[poolC2[bestPoolIdx]!]!.id,
            ],
            totalStrength: bestStrength,
          };
        }
        slotDetailsByCharIdx[ci]!.push({
          presetId: preset.presetId,
          presetName: preset.presetName,
          bestSlotName: preset.request.slots[bestSlotIdx]!.name,
          bestEffectiveStrength: bestStrength,
          bestTeam,
        });
      } else {
        slotDetailsByCharIdx[ci]!.push({
          presetId: preset.presetId,
          presetName: preset.presetName,
          bestSlotName: '—',
          bestEffectiveStrength: 0,
          bestTeam: null,
        });
      }
    }
  }

  // Collect top-3 distinct endgame teams per character using each team's best slot strength
  const top3PoolIdx = new Int32Array(n * 3).fill(-1);
  const top3Eff = new Float64Array(n * 3).fill(-Infinity);

  for (let i = 0; i < poolSize; i++) {
    const eff = teamBestEff[i]!;
    if (eff === -Infinity) continue;

    const c0 = poolC0[i]!;
    const c1 = poolC1[i]!;
    const c2 = poolC2[i]!;

    for (let m = 0; m < 3; m++) {
      const ci = m === 0 ? c0 : m === 1 ? c1 : c2;
      const base = ci * 3;
      if (eff <= top3Eff[base + 2]!) continue;
      if (eff > top3Eff[base]!) {
        top3Eff[base + 2] = top3Eff[base + 1]!;
        top3PoolIdx[base + 2] = top3PoolIdx[base + 1]!;
        top3Eff[base + 1] = top3Eff[base]!;
        top3PoolIdx[base + 1] = top3PoolIdx[base]!;
        top3Eff[base] = eff;
        top3PoolIdx[base] = i;
      } else if (eff > top3Eff[base + 1]!) {
        top3Eff[base + 2] = top3Eff[base + 1]!;
        top3PoolIdx[base + 2] = top3PoolIdx[base + 1]!;
        top3Eff[base + 1] = eff;
        top3PoolIdx[base + 1] = i;
      } else {
        top3Eff[base + 2] = eff;
        top3PoolIdx[base + 2] = i;
      }
    }
  }

  const presetCount = validPresets.length;
  let maxNumMetaTeams = 0;
  let maxAvgBestRep = 0;
  let maxAvgBestPeak = 0;

  for (let ci = 0; ci < n; ci++) {
    if (charHasAnyTeam[ci] !== 1) continue;
    const metaCount = charTotalMetaCount[ci]!;
    if (metaCount > maxNumMetaTeams) maxNumMetaTeams = metaCount;
    const avgRep = charSumBestRep[ci]! / presetCount;
    if (avgRep > maxAvgBestRep) maxAvgBestRep = avgRep;
    const avgPeak = charSumBestPeak[ci]! / presetCount;
    if (avgPeak > maxAvgBestPeak) maxAvgBestPeak = avgPeak;
  }

  const sortedBreakpoints = [...tierListParams.breakpoints].sort(
    (a, b) => b.minScore - a.minScore
  );
  const weight = tierListParams.tierScoreStrongerWeight;
  const flexCurve = resolveEffectiveMetaFlexibilityCurve(tierListParams);

  const entries: CharacterTierEntry[] = [];
  const slotDetailsByCharId: Record<string, EndgameTierSlotDetail[]> = {};

  for (let ci = 0; ci < n; ci++) {
    if (charHasAnyTeam[ci] !== 1) continue;

    const charId = characters[ci]!.id;
    const metaCount = charTotalMetaCount[ci]!;
    const avgBestRep = charSumBestRep[ci]! / presetCount;
    const avgBestPeak = roundToCent(charSumBestPeak[ci]! / presetCount);

    const numMetaTeamsTierScore = computeMetaFlexibilityScore(
      metaCount,
      maxNumMetaTeams,
      flexCurve
    );
    const maxTeamStrengthTierScore =
      maxAvgBestRep > 0 ? Math.max(0, avgBestRep / maxAvgBestRep) : 0;

    const maxScore = Math.max(numMetaTeamsTierScore, maxTeamStrengthTierScore);
    const minScore = Math.min(numMetaTeamsTierScore, maxTeamStrengthTierScore);
    const tierScore = maxScore * weight + minScore * (1 - weight);

    const strongestTeams: CompactTeamSummary[] = [];
    const base = ci * 3;
    for (let j = 0; j < 3; j++) {
      const pIdx = top3PoolIdx[base + j]!;
      if (pIdx < 0) break;
      strongestTeams.push({
        teamId: teamIds[pIdx]!,
        characterIds: [
          characters[poolC0[pIdx]!]!.id,
          characters[poolC1[pIdx]!]!.id,
          characters[poolC2[pIdx]!]!.id,
        ],
        totalStrength: roundToCent(top3Eff[base + j]!),
      });
    }

    entries.push({
      characterId: charId,
      numMetaTeams: metaCount,
      numMetaTeamsTierScore,
      maxTeamStrength: avgBestPeak,
      maxTeamStrengthTierScore,
      tierScore,
      tier: resolveTier(tierScore, sortedBreakpoints),
      strongestTeams,
    });
    slotDetailsByCharId[charId] = slotDetailsByCharIdx[ci]!;
  }

  entries.sort(
    (a, b) =>
      b.tierScore - a.tierScore ||
      b.maxTeamStrength - a.maxTeamStrength ||
      a.characterId.localeCompare(b.characterId)
  );

  const autoThresholdsByPercent: Record<string, number> = {};
  if (totalSlotsEvaluated > 0) {
    for (const pct of autoPctsDesc) {
      autoThresholdsByPercent[String(pct)] = Number(
        ((sumAutoThresholds.get(pct) ?? 0) / totalSlotsEvaluated).toFixed(3)
      );
    }
  }
  const resolvedMetaThreshold =
    totalSlotsEvaluated > 0
      ? Number((sumSlotMetaThresholds / totalSlotsEvaluated).toFixed(3))
      : tierListParams.metaStrengthThreshold;

  return {
    entries,
    maxNumMetaTeams,
    maxTeamStrength: roundToCent(maxAvgBestPeak),
    maxRepStrength: maxAvgBestRep,
    resolvedMetaThreshold,
    autoThresholdsByPercent,
    presetNames,
    slotDetailsByCharId,
    computeTimeMs: performance.now() - t0,
  };
}

