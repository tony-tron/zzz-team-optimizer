import { DEFAULT_ACCOUNT_BENCHMARK_CONFIG } from '@/data';
import type {
  AccountBenchmarkConfig,
  AccountBenchmarkPillar,
  AccountBenchmarkTrait,
  AccountStrengthCellReadiness,
  AccountStrengthRotationSummary,
  AccountStrengthSummary,
  AgentInvestment,
  Attribute,
  Character,
  EffectBlock,
} from '@/types';
import { cloneMask, hasBit } from './bitset';
import { type CalibrationOverrides } from './calibration';
import { compileEffectBlocks } from './effectCompiler';
import { attributeListToBitmask } from './expression/evaluator';
import type { OptimizerEngine } from './scoring';
import { roundToCent } from './scoring';
import {
  buildCharRuntimeParams,
  createFormulaCacheContext,
  defaultInvestmentForCharacter,
  getEffectiveAgentInvestment,
  resolveActiveInvestmentModifiers,
  type CharRuntimeParams,
  type TeamInstance,
} from './team';

const CANONICAL_ELEMENT_ORDER: readonly Attribute[] = [
  'Physical',
  'Fire',
  'Ice',
  'Electric',
  'Ether',
  'Wind',
];

export interface AccountBenchmarkSlot {
  index: number;
  id: string;
  name: string;
  rotationIndex: number;
  pillarId: string;
  pillarLabel: string;
  variantId: string;
  variantLabel: string;
  weakElement: Attribute;
  weakElements: Attribute[];
  resistantElements: Attribute[];
  weakIdx: number;
  resIdx: number; // -1 if no resistances
  pillarCompiledIndex: number;
  traitCompiledIndices: number[];
}

export interface AccountBenchmarkRotation {
  index: number;
  id: string;
  name: string;
  gauntletGroup?: string;
  slotIndices: [number, number, number];
}

export interface AccountBenchmarkGauntlet {
  config: AccountBenchmarkConfig;
  elements: Attribute[];
  pillars: AccountBenchmarkPillar[];
  slots: AccountBenchmarkSlot[];
  rotations: AccountBenchmarkRotation[];
  uniqueWeakBitmasks: number[];
  uniqueResBitmasks: number[];
  compiledPillarFns: Array<(team: TeamInstance) => number>;
  compiledTraitFns: Array<(team: TeamInstance) => number>;
}

interface GlobalBenchmarkCacheEntry {
  key: string;
  benchRotSortScores: Float64Array;
  benchSlotAssigned: Float64Array;
}

const GLOBAL_BENCHMARK_CACHE_LIMIT = 8;
const globalBenchmarkCache = new Map<string, GlobalBenchmarkCacheEntry>();

function fnv1aHash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function sameInvestment(a: AgentInvestment, b: AgentInvestment): boolean {
  const aSig = typeof a.wEnginePhase === 'number' ? a.wEnginePhase : a.hasSigWEngine ? 1 : 0;
  const bSig = typeof b.wEnginePhase === 'number' ? b.wEnginePhase : b.hasSigWEngine ? 1 : 0;
  return (
    (a.mindscape ?? 0) === (b.mindscape ?? 0) &&
    aSig === bSig &&
    (a.potential ?? undefined) === (b.potential ?? undefined)
  );
}

export function normalizeAccountBenchmarkConfig(
  raw?: AccountBenchmarkConfig
): AccountBenchmarkConfig {
  const src = raw ?? DEFAULT_ACCOUNT_BENCHMARK_CONFIG;
  const resistancesPerSlot =
    typeof src.resistancesPerSlot === 'number' && Number.isFinite(src.resistancesPerSlot)
      ? Math.max(0, Math.min(4, Math.round(src.resistancesPerSlot)))
      : DEFAULT_ACCOUNT_BENCHMARK_CONFIG.resistancesPerSlot;
  const benchmarkSpan =
    typeof src.benchmarkSpan === 'number' && Number.isFinite(src.benchmarkSpan)
      ? Math.max(0.5, src.benchmarkSpan)
      : DEFAULT_ACCOUNT_BENCHMARK_CONFIG.benchmarkSpan;
  const overkillSlope =
    typeof src.overkillSlope === 'number' && Number.isFinite(src.overkillSlope)
      ? Math.max(0, Math.min(2, src.overkillSlope))
      : DEFAULT_ACCOUNT_BENCHMARK_CONFIG.overkillSlope;

  const pillars =
    Array.isArray(src.pillars) && src.pillars.length > 0
      ? src.pillars.map((p) => ({
          ...p,
          enabled: p.enabled !== false,
          variants:
            Array.isArray(p.variants) && p.variants.length > 0
              ? p.variants.map((v) => ({
                  ...v,
                  weight:
                    typeof v.weight === 'number' && Number.isFinite(v.weight)
                      ? Math.max(0, v.weight)
                      : 1,
                  effects: Array.isArray(v.effects) ? v.effects : [],
                }))
              : [
                  {
                    id: `${p.id}-default`,
                    label: p.label,
                    weight: 1,
                    effects: [],
                  },
                ],
        }))
      : DEFAULT_ACCOUNT_BENCHMARK_CONFIG.pillars;

  const traits: AccountBenchmarkTrait[] = Array.isArray(src.traits)
    ? src.traits.map((t) => ({
        ...t,
        enabled: t.enabled === true,
        everyNSlots:
          typeof t.everyNSlots === 'number' && Number.isFinite(t.everyNSlots)
            ? Math.max(1, Math.min(24, Math.round(t.everyNSlots)))
            : 3,
        effects: Array.isArray(t.effects) ? t.effects : [],
      }))
    : [];

  const gauntletMode =
    src.gauntletMode === 'highPrecision' ? 'highPrecision' : 'standard';

  return {
    resistancesPerSlot,
    benchmarkSpan,
    overkillSlope,
    ...(gauntletMode === 'highPrecision' ? { gauntletMode } : {}),
    pillars,
    traits,
  };
}

function getReleasedOrFallbackCharacters(
  characters: readonly Character[]
): readonly Character[] {
  const released = characters.filter((c) => c.released !== false);
  return released.length > 0 ? released : characters;
}

function resolveGauntletElements(characters: readonly Character[]): Attribute[] {
  const pool = getReleasedOrFallbackCharacters(characters);
  const present = new Set<Attribute>();
  for (const c of pool) {
    if (c.attribute && c.attribute !== 'Lumiflux') {
      present.add(c.attribute);
    }
  }
  const ordered: Attribute[] = [];
  for (const el of CANONICAL_ELEMENT_ORDER) {
    if (present.has(el)) ordered.push(el);
  }
  for (const el of present) {
    if (!ordered.includes(el)) ordered.push(el);
  }
  if (ordered.length === 0) {
    ordered.push('Physical');
  }
  return ordered;
}

function resolveActivePillars(
  characters: readonly Character[],
  config: AccountBenchmarkConfig
): AccountBenchmarkPillar[] {
  const pool = getReleasedOrFallbackCharacters(characters);
  const specialties = new Set(pool.map((c) => c.specialty));
  const enabledPillars = config.pillars.filter((p) => p.enabled !== false);
  const matching = enabledPillars.filter(
    (p) => !p.requiresSpecialty || specialties.has(p.requiresSpecialty)
  );
  if (matching.length > 0) return matching;
  if (enabledPillars.length > 0) return enabledPillars;
  return [DEFAULT_ACCOUNT_BENCHMARK_CONFIG.pillars[0]!];
}

interface RawPair {
  eIdx: number;
  pIdx: number;
}

function packPairsIntoRotations(
  E: number,
  P: number,
  seedOffset = 0
): Array<[RawPair, RawPair, RawPair]> {
  const pairs: RawPair[] = [];
  for (let p = 0; p < P; p++) {
    for (let e = 0; e < E; e++) {
      pairs.push({ eIdx: e, pIdx: p });
    }
  }
  const N = pairs.length;
  const R = Math.max(1, Math.ceil(N / 3));

  // Try exact disjoint-within-rotation backtracking when N % 3 === 0 and E >= 3 and P >= 3
  if (N >= 3 && N % 3 === 0 && E >= 3 && P >= 3) {
    const used = new Uint8Array(N);
    const remE = new Int32Array(E);
    const remP = new Int32Array(P);
    for (const pair of pairs) {
      remE[pair.eIdx]!++;
      remP[pair.pIdx]!++;
    }
    const result: Array<[RawPair, RawPair, RawPair]> = new Array(R);
    let nodes = 0;
    const NODE_LIMIT = 4000;

    const search = (rot: number): boolean => {
      if (rot === R) return true;
      if (++nodes > NODE_LIMIT) return false;

      // Collect candidate unused indices sorted by remaining degree + rotation diversity
      const avail: number[] = [];
      for (let i = 0; i < N; i++) {
        if (!used[i]) avail.push(i);
      }
      avail.sort((ia, ib) => {
        const a = pairs[ia]!;
        const b = pairs[ib]!;
        const degA = remE[a.eIdx]! + remP[a.pIdx]!;
        const degB = remE[b.eIdx]! + remP[b.pIdx]!;
        if (degB !== degA) return degB - degA;
        const rotA =
          seedOffset === 0
            ? (a.eIdx + rot * 2 + a.pIdx) % E
            : (a.eIdx * 5 + rot * 3 + a.pIdx * 2 + seedOffset) % E;
        const rotB =
          seedOffset === 0
            ? (b.eIdx + rot * 2 + b.pIdx) % E
            : (b.eIdx * 5 + rot * 3 + b.pIdx * 2 + seedOffset) % E;
        return rotA - rotB || (seedOffset === 0 ? ia - ib : ib - ia);
      });

      const limitFirst = Math.min(avail.length, 4);
      for (let f = 0; f < limitFirst; f++) {
        const ia = avail[f]!;
        const pa = pairs[ia]!;
        used[ia] = 1;
        remE[pa.eIdx]!--;
        remP[pa.pIdx]!--;

        for (let sb = 0; sb < avail.length; sb++) {
          const ib = avail[sb]!;
          if (used[ib]) continue;
          const pb = pairs[ib]!;
          if (pb.eIdx === pa.eIdx || pb.pIdx === pa.pIdx) continue;
          used[ib] = 1;
          remE[pb.eIdx]!--;
          remP[pb.pIdx]!--;

          for (let sc = sb + 1; sc < avail.length; sc++) {
            const ic = avail[sc]!;
            if (used[ic]) continue;
            const pc = pairs[ic]!;
            if (
              pc.eIdx === pa.eIdx ||
              pc.eIdx === pb.eIdx ||
              pc.pIdx === pa.pIdx ||
              pc.pIdx === pb.pIdx
            ) {
              continue;
            }
            used[ic] = 1;
            remE[pc.eIdx]!--;
            remP[pc.pIdx]!--;

            result[rot] = [pa, pb, pc];
            if (search(rot + 1)) return true;

            remP[pc.pIdx]!++;
            remE[pc.eIdx]!++;
            used[ic] = 0;
            if (nodes > NODE_LIMIT) break;
          }

          remP[pb.pIdx]!++;
          remE[pb.eIdx]!++;
          used[ib] = 0;
          if (nodes > NODE_LIMIT) break;
        }

        remP[pa.pIdx]!++;
        remE[pa.eIdx]!++;
        used[ia] = 0;
        if (nodes > NODE_LIMIT) break;
      }
      return false;
    };

    if (search(0)) {
      return result;
    }
  }

  // Fallback greedy packer (handles N % 3 !== 0, E < 3, or P < 3 cleanly)
  const pool: RawPair[] = [];
  for (let i = 0; i < R * 3; i++) {
    // Interleave across pillars/elements
    const idx = ((i * P + Math.floor(i / E)) % N + N) % N;
    pool.push(pairs[i < N ? i : idx]!);
  }
  const used = new Uint8Array(pool.length);
  const out: Array<[RawPair, RawPair, RawPair]> = [];
  for (let r = 0; r < R; r++) {
    const picked: RawPair[] = [];
    for (let slotPos = 0; slotPos < 3; slotPos++) {
      let bestIdx = -1;
      let bestPenalty = Infinity;
      for (let i = 0; i < pool.length; i++) {
        if (used[i]) continue;
        const cand = pool[i]!;
        let penalty = 0;
        for (const prev of picked) {
          if (prev.eIdx === cand.eIdx) penalty += 100;
          if (prev.pIdx === cand.pIdx) penalty += 100;
        }
        if (penalty < bestPenalty) {
          bestPenalty = penalty;
          bestIdx = i;
          if (penalty === 0) break;
        }
      }
      if (bestIdx === -1) bestIdx = 0;
      used[bestIdx] = 1;
      picked.push(pool[bestIdx]!);
    }
    out.push([picked[0]!, picked[1]!, picked[2]!]);
  }
  return out;
}

function apportionVariants(
  pillar: AccountBenchmarkPillar,
  count: number
): number[] {
  const variants = pillar.variants;
  if (variants.length <= 1) return new Array(count).fill(0);

  let weights = variants.map((v) =>
    typeof v.weight === 'number' && Number.isFinite(v.weight) && v.weight > 0
      ? v.weight
      : 0
  );
  let sumW = weights.reduce((a, b) => a + b, 0);
  if (sumW <= 0) {
    weights = variants.map(() => 1);
    sumW = variants.length;
  }

  // Hamilton apportionment
  const quotas = weights.map((w) => (w / sumW) * count);
  const counts = quotas.map((q) => Math.floor(q));
  let assigned = counts.reduce((a, b) => a + b, 0);
  const remainders = quotas
    .map((q, idx) => ({ idx, rem: q - counts[idx]! }))
    .sort((a, b) => b.rem - a.rem || a.idx - b.idx);
  let rIdx = 0;
  while (assigned < count) {
    const target = remainders[rIdx % remainders.length]!.idx;
    counts[target]!++;
    assigned++;
    rIdx++;
  }

  // Smoothly interleave variant occurrences using Bresenham accumulator
  const seq: number[] = [];
  const running = new Array(variants.length).fill(0);
  for (let step = 0; step < count; step++) {
    let bestV = 0;
    let bestDeficit = -Infinity;
    for (let v = 0; v < variants.length; v++) {
      running[v] += counts[v]!;
      if (running[v]! > bestDeficit && counts[v]! > 0) {
        bestDeficit = running[v]!;
        bestV = v;
      }
    }
    running[bestV] -= count;
    seq.push(bestV);
  }
  return seq;
}

export function buildAccountBenchmarkGauntlet(
  characters: readonly Character[],
  rawConfig?: AccountBenchmarkConfig,
  calibrationOverrides?: CalibrationOverrides
): AccountBenchmarkGauntlet {
  const config = normalizeAccountBenchmarkConfig(rawConfig);
  const elements = resolveGauntletElements(characters);
  const pillars = resolveActivePillars(characters, config);
  const E = elements.length;
  const P = pillars.length;

  const isHighPrecision = config.gauntletMode === 'highPrecision';

  // Compile pillar variants & traits upfront
  const compiledPillarFns: Array<(team: TeamInstance) => number> = [];
  const variantCompileIndex = new Map<string, number>();
  for (const pillar of pillars) {
    const activeVariants = pillar.variants.filter((v) => v.weight > 0);
    const list = activeVariants.length > 0 ? activeVariants : [pillar.variants[0]!];
    for (const variant of list) {
      const activeBlocks = variant.effects.filter((b) => b.enabled !== false);
      const fn =
        activeBlocks.length > 0
          ? compileEffectBlocks(activeBlocks, { calibrationOverrides })
          : () => 0;
      variantCompileIndex.set(`${pillar.id}::${variant.id}`, compiledPillarFns.length);
      compiledPillarFns.push(fn);
    }
  }

  const enabledTraits = (config.traits ?? []).filter((t) => t.enabled);
  const compiledTraitFns: Array<(team: TeamInstance) => number> = [];
  const traitCompileIdx: number[] = [];
  for (const trait of enabledTraits) {
    const activeBlocks: EffectBlock[] = trait.effects.filter(
      (b) => b.enabled !== false
    );
    const idx = compiledTraitFns.length;
    compiledTraitFns.push(
      activeBlocks.length > 0
        ? compileEffectBlocks(activeBlocks, { calibrationOverrides })
        : () => 0
    );
    traitCompileIdx.push(idx);
  }

  const uniqueWeakBitmasks: number[] = [];
  const weakBitmaskToIdx = new Map<number, number>();
  const uniqueResBitmasks: number[] = [];
  const resBitmaskToIdx = new Map<number, number>();

  const slots: AccountBenchmarkSlot[] = [];
  const rotations: AccountBenchmarkRotation[] = [];

  const appendGauntletPass = (opts: {
    seedOffset: number;
    dualWeakness: boolean;
    groupLabel?: string;
    idPrefix: string;
  }) => {
    const rotTriples = packPairsIntoRotations(E, P, opts.seedOffset);

    // Count pillar slot occurrences so variant apportionment spans evenly
    const pillarSlotCounts = new Int32Array(P);
    for (const triple of rotTriples) {
      for (const pair of triple) {
        pillarSlotCounts[pair.pIdx]!++;
      }
    }
    const pillarVariantSeqs: number[][] = [];
    const pillarVariantCursor = new Int32Array(P);
    for (let p = 0; p < P; p++) {
      const pillar = pillars[p]!;
      const activeVariants = pillar.variants.filter((v) => v.weight > 0);
      const normPillar: AccountBenchmarkPillar =
        activeVariants.length > 0
          ? { ...pillar, variants: activeVariants }
          : { ...pillar, variants: [pillar.variants[0]!] };
      pillarVariantSeqs.push(apportionVariants(normPillar, pillarSlotCounts[p]!));
    }

    // Balanced secondary weakness picker (for Dual-Weakness pass)
    const secWeakCount = new Int32Array(E);
    const weakPairCount = Array.from({ length: E }, () => new Int32Array(E));

    // Balanced resistance picker across slots in this pass
    const resTotalCount = new Int32Array(E);
    const resPairCount = Array.from({ length: E }, () => new Int32Array(E));
    const maxAllowedRes = Math.max(0, E - (opts.dualWeakness && E >= 2 ? 2 : 1));
    const resPerSlot = Math.min(config.resistancesPerSlot, maxAllowedRes);

    let passSlotCounter = 0;
    for (let r = 0; r < rotTriples.length; r++) {
      const triple = rotTriples[r]!;
      const rotIdx = rotations.length;
      const rotSlotIndices: [number, number, number] = [0, 0, 0];

      for (let pos = 0; pos < 3; pos++) {
        const pair = triple[pos]!;
        const slotIdx = slots.length;
        const localSlotIdx = passSlotCounter++;
        rotSlotIndices[pos] = slotIdx;

        const weakEl = elements[pair.eIdx]!;
        const weakElements: Attribute[] = [weakEl];
        let secEIdx = -1;

        if (opts.dualWeakness && E >= 2) {
          const secCands: number[] = [];
          for (let e = 0; e < E; e++) {
            if (e !== pair.eIdx) secCands.push(e);
          }
          secCands.sort((ea, eb) => {
            const pairDiff =
              weakPairCount[pair.eIdx]![ea]! - weakPairCount[pair.eIdx]![eb]!;
            if (pairDiff !== 0) return pairDiff;
            const totalDiff = secWeakCount[ea]! - secWeakCount[eb]!;
            if (totalDiff !== 0) return totalDiff;
            const tieA = (ea + localSlotIdx * 2 + opts.seedOffset) % E;
            const tieB = (eb + localSlotIdx * 2 + opts.seedOffset) % E;
            return tieA - tieB;
          });
          secEIdx = secCands[0]!;
          secWeakCount[secEIdx]!++;
          weakPairCount[pair.eIdx]![secEIdx]!++;
          weakPairCount[secEIdx]![pair.eIdx]!++;
          weakElements.push(elements[secEIdx]!);
        }

        const pillar = pillars[pair.pIdx]!;
        const activeVariants = pillar.variants.filter((v) => v.weight > 0);
        const varPool =
          activeVariants.length > 0 ? activeVariants : [pillar.variants[0]!];
        const vCursor = pillarVariantCursor[pair.pIdx]!;
        pillarVariantCursor[pair.pIdx] = vCursor + 1;
        const vIdx = pillarVariantSeqs[pair.pIdx]![vCursor] ?? 0;
        const variant = varPool[vIdx] ?? varPool[0]!;

        // Pick balanced resistances outside weakElements
        const resistantElements: Attribute[] = [];
        if (resPerSlot > 0) {
          const candidates: number[] = [];
          for (let e = 0; e < E; e++) {
            if (e !== pair.eIdx && e !== secEIdx) candidates.push(e);
          }
          candidates.sort((ea, eb) => {
            const totalDiff = resTotalCount[ea]! - resTotalCount[eb]!;
            if (totalDiff !== 0) return totalDiff;
            const pairDiff =
              resPairCount[pair.eIdx]![ea]! - resPairCount[pair.eIdx]![eb]!;
            if (pairDiff !== 0) return pairDiff;
            const tieA = (ea + localSlotIdx * 3 + opts.seedOffset) % E;
            const tieB = (eb + localSlotIdx * 3 + opts.seedOffset) % E;
            return tieA - tieB;
          });
          for (let k = 0; k < resPerSlot && k < candidates.length; k++) {
            const re = candidates[k]!;
            resTotalCount[re]!++;
            resPairCount[pair.eIdx]![re]!++;
            resistantElements.push(elements[re]!);
          }
        }

        const weakBitmask = attributeListToBitmask(
          weakElements.map((a) => a.toLowerCase()).join(', ')
        );
        let weakIdx = weakBitmaskToIdx.get(weakBitmask);
        if (weakIdx === undefined) {
          weakIdx = uniqueWeakBitmasks.length;
          weakBitmaskToIdx.set(weakBitmask, weakIdx);
          uniqueWeakBitmasks.push(weakBitmask);
        }

        let resIdx = -1;
        if (resistantElements.length > 0) {
          const resMask = attributeListToBitmask(
            resistantElements.map((a) => a.toLowerCase()).join(', ')
          );
          if (resMask !== 0) {
            resIdx = resBitmaskToIdx.get(resMask) ?? -1;
            if (resIdx === -1) {
              resIdx = uniqueResBitmasks.length;
              resBitmaskToIdx.set(resMask, resIdx);
              uniqueResBitmasks.push(resMask);
            }
          }
        }

        const traitCompiledIndices: number[] = [];
        for (let ti = 0; ti < enabledTraits.length; ti++) {
          const trait = enabledTraits[ti]!;
          if (trait.everyNSlots <= 1 || localSlotIdx % trait.everyNSlots === 0) {
            traitCompiledIndices.push(traitCompileIdx[ti]!);
          }
        }

        const pCompIdx =
          variantCompileIndex.get(`${pillar.id}::${variant.id}`) ?? 0;

        const weakLabel = weakElements.join('/');

        slots.push({
          index: slotIdx,
          id: `${opts.idPrefix}-slot-${r + 1}-${pos + 1}-${weakElements
            .map((a) => a.toLowerCase())
            .join('-')}-${pillar.id}`,
          name: `${weakLabel} · ${pillar.label}`,
          rotationIndex: rotIdx,
          pillarId: pillar.id,
          pillarLabel: pillar.label,
          variantId: variant.id,
          variantLabel: variant.label,
          weakElement: weakEl,
          weakElements,
          resistantElements,
          weakIdx,
          resIdx,
          pillarCompiledIndex: pCompIdx,
          traitCompiledIndices,
        });
      }

      rotations.push({
        index: rotIdx,
        id: `${opts.idPrefix}-rot-${r + 1}`,
        name: `Rotation ${r + 1}`,
        ...(opts.groupLabel ? { gauntletGroup: opts.groupLabel } : {}),
        slotIndices: rotSlotIndices,
      });
    }
  };

  appendGauntletPass({
    seedOffset: 0,
    dualWeakness: false,
    ...(isHighPrecision ? { groupLabel: 'Core (Single-Weakness)' } : {}),
    idPrefix: 'eg',
  });

  if (isHighPrecision) {
    appendGauntletPass({
      seedOffset: 1,
      dualWeakness: true,
      groupLabel: 'Dual-Weakness (Shifted)',
      idPrefix: 'eg2',
    });
  }

  return {
    config,
    elements,
    pillars,
    slots,
    rotations,
    uniqueWeakBitmasks,
    uniqueResBitmasks,
    compiledPillarFns,
    compiledTraitFns,
  };
}

export function anchoredAccountUtility(
  score: number,
  bench: number,
  span: number,
  overkillSlope: number
): number {
  if (
    !Number.isFinite(score) ||
    score <= 0 ||
    !Number.isFinite(bench) ||
    bench <= 0
  ) {
    return 0;
  }
  const safeSpan = Math.max(0.5, Number.isFinite(span) ? span : 7.0);
  const safeOverkill = Math.max(
    0,
    Number.isFinite(overkillSlope) ? overkillSlope : 0.4
  );
  const k = 1 + bench / safeSpan;
  if (score <= bench) {
    const t = score / bench;
    return (k * t) / (1 + (k - 1) * t);
  }
  return 1 + (safeOverkill * (score - bench)) / (k * bench);
}

function score3Slots(a: number, b: number, c: number): number {
  const minVal = a < b ? (a < c ? a : c) : b < c ? b : c;
  return 0.5 * minVal + (0.5 * (a + b + c)) / 3;
}

interface PoolRotationSolution {
  sortScore: number;
  filledCount: number;
  slotValues: [number, number, number];
}

function buildSortedOrder(eff: Float64Array): Int32Array {
  const n = eff.length;
  if (n > 250) {
    let maxVal = 0;
    for (let i = 0; i < n; i++) {
      if (eff[i]! > maxVal) maxVal = eff[i]!;
    }
    const cutoff = maxVal - 5.5;
    if (cutoff > 0) {
      const top: number[] = [];
      for (let i = 0; i < n; i++) {
        if (eff[i]! >= cutoff) top.push(i);
      }
      if (top.length >= 120) {
        top.sort((a, b) => eff[b]! - eff[a]! || a - b);
        return Int32Array.from(top);
      }
    }
  }
  const ord = new Int32Array(n);
  for (let i = 0; i < n; i++) ord[i] = i;
  ord.sort((a, b) => eff[b]! - eff[a]! || a - b);
  return ord;
}

function solve3SlotRotationFast(
  effA: Float64Array,
  effB: Float64Array,
  effC: Float64Array,
  ordA: Int32Array,
  ordB: Int32Array,
  ordC: Int32Array,
  teamChars: Uint16Array,
  poolTeamIds: Int32Array,
  skipCharIdx = -1
): PoolRotationSolution {
  const lenA = ordA.length;
  const lenB = ordB.length;
  const lenC = ordC.length;
  if (lenA === 0 || lenB === 0 || lenC === 0) {
    return { sortScore: 0, filledCount: 0, slotValues: [0, 0, 0] };
  }

  let maxB0 = -1;
  for (let i = 0; i < lenB; i++) {
    const pb = ordB[i]!;
    if (skipCharIdx >= 0) {
      const off = poolTeamIds[pb]! * 3;
      if (
        teamChars[off] === skipCharIdx ||
        teamChars[off + 1] === skipCharIdx ||
        teamChars[off + 2] === skipCharIdx
      ) {
        continue;
      }
    }
    maxB0 = effB[pb]!;
    break;
  }

  let maxC0 = -1;
  for (let i = 0; i < lenC; i++) {
    const pc = ordC[i]!;
    if (skipCharIdx >= 0) {
      const off = poolTeamIds[pc]! * 3;
      if (
        teamChars[off] === skipCharIdx ||
        teamChars[off + 1] === skipCharIdx ||
        teamChars[off + 2] === skipCharIdx
      ) {
        continue;
      }
    }
    maxC0 = effC[pc]!;
    break;
  }

  if (maxB0 < 0 || maxC0 < 0) {
    return { sortScore: 0, filledCount: 0, slotValues: [0, 0, 0] };
  }

  let bestScore = -1;
  let bestA = 0;
  let bestB = 0;
  let bestC = 0;

  for (let ia = 0; ia < lenA; ia++) {
    const pa = ordA[ia]!;
    const va = effA[pa]!;
    if (bestScore >= 0 && score3Slots(va, maxB0, maxC0) <= bestScore + 1e-12) {
      break;
    }
    const offA = poolTeamIds[pa]! * 3;
    const a0 = teamChars[offA]!;
    const a1 = teamChars[offA + 1]!;
    const a2 = teamChars[offA + 2]!;
    if (
      skipCharIdx >= 0 &&
      (a0 === skipCharIdx || a1 === skipCharIdx || a2 === skipCharIdx)
    ) {
      continue;
    }

    for (let ib = 0; ib < lenB; ib++) {
      const pb = ordB[ib]!;
      const vb = effB[pb]!;
      if (bestScore >= 0 && score3Slots(va, vb, maxC0) <= bestScore + 1e-12) {
        break;
      }
      const offB = poolTeamIds[pb]! * 3;
      const b0 = teamChars[offB]!;
      const b1 = teamChars[offB + 1]!;
      const b2 = teamChars[offB + 2]!;
      if (
        skipCharIdx >= 0 &&
        (b0 === skipCharIdx || b1 === skipCharIdx || b2 === skipCharIdx)
      ) {
        continue;
      }
      if (
        b0 === a0 ||
        b0 === a1 ||
        b0 === a2 ||
        b1 === a0 ||
        b1 === a1 ||
        b1 === a2 ||
        b2 === a0 ||
        b2 === a1 ||
        b2 === a2
      ) {
        continue;
      }

      for (let ic = 0; ic < lenC; ic++) {
        const pc = ordC[ic]!;
        const vc = effC[pc]!;
        if (bestScore >= 0 && score3Slots(va, vb, vc) <= bestScore + 1e-12) {
          break;
        }
        const offC = poolTeamIds[pc]! * 3;
        const c0 = teamChars[offC]!;
        const c1 = teamChars[offC + 1]!;
        const c2 = teamChars[offC + 2]!;
        if (
          skipCharIdx >= 0 &&
          (c0 === skipCharIdx || c1 === skipCharIdx || c2 === skipCharIdx)
        ) {
          continue;
        }
        if (
          c0 === a0 ||
          c0 === a1 ||
          c0 === a2 ||
          c0 === b0 ||
          c0 === b1 ||
          c0 === b2 ||
          c1 === a0 ||
          c1 === a1 ||
          c1 === a2 ||
          c1 === b0 ||
          c1 === b1 ||
          c1 === b2 ||
          c2 === a0 ||
          c2 === a1 ||
          c2 === a2 ||
          c2 === b0 ||
          c2 === b1 ||
          c2 === b2
        ) {
          continue;
        }

        const sc = score3Slots(va, vb, vc);
        if (sc > bestScore) {
          bestScore = sc;
          bestA = va;
          bestB = vb;
          bestC = vc;
        }
        break; // ordC is descending, first disjoint team is optimal for (pa, pb)
      }
    }
  }

  if (bestScore >= 0) {
    return {
      sortScore: bestScore,
      filledCount: 3,
      slotValues: [bestA, bestB, bestC],
    };
  }

  // Fallback for < 9 built agents: try best disjoint 2-slot pair
  let best2Score = -1;
  let best2Vals: [number, number, number] = [0, 0, 0];

  const tryPair = (
    effX: Float64Array,
    effY: Float64Array,
    ordX: Int32Array,
    ordY: Int32Array,
    posX: 0 | 1 | 2,
    posY: 0 | 1 | 2
  ) => {
    for (let ix = 0; ix < ordX.length; ix++) {
      const px = ordX[ix]!;
      const vx = effX[px]!;
      const offX = poolTeamIds[px]! * 3;
      const x0 = teamChars[offX]!;
      const x1 = teamChars[offX + 1]!;
      const x2 = teamChars[offX + 2]!;
      if (
        skipCharIdx >= 0 &&
        (x0 === skipCharIdx || x1 === skipCharIdx || x2 === skipCharIdx)
      ) {
        continue;
      }
      for (let iy = 0; iy < ordY.length; iy++) {
        const py = ordY[iy]!;
        const vy = effY[py]!;
        const sc = score3Slots(vx, vy, 0);
        if (sc <= best2Score + 1e-12) break;
        const offY = poolTeamIds[py]! * 3;
        const y0 = teamChars[offY]!;
        const y1 = teamChars[offY + 1]!;
        const y2 = teamChars[offY + 2]!;
        if (
          skipCharIdx >= 0 &&
          (y0 === skipCharIdx || y1 === skipCharIdx || y2 === skipCharIdx)
        ) {
          continue;
        }
        if (
          y0 === x0 ||
          y0 === x1 ||
          y0 === x2 ||
          y1 === x0 ||
          y1 === x1 ||
          y1 === x2 ||
          y2 === x0 ||
          y2 === x1 ||
          y2 === x2
        ) {
          continue;
        }
        best2Score = sc;
        const vals: [number, number, number] = [0, 0, 0];
        vals[posX] = vx;
        vals[posY] = vy;
        best2Vals = vals;
        break;
      }
    }
  };

  tryPair(effA, effB, ordA, ordB, 0, 1);
  tryPair(effA, effC, ordA, ordC, 0, 2);
  tryPair(effB, effC, ordB, ordC, 1, 2);

  if (best2Score >= 0) {
    return {
      sortScore: best2Score,
      filledCount: 2,
      slotValues: best2Vals,
    };
  }

  // Fallback for 3-5 built agents: best single team across the 3 slots
  let best1Score = -1;
  let best1Vals: [number, number, number] = [0, 0, 0];
  const trySingle = (
    eff: Float64Array,
    ord: Int32Array,
    pos: 0 | 1 | 2
  ) => {
    for (let i = 0; i < ord.length; i++) {
      const p = ord[i]!;
      const off = poolTeamIds[p]! * 3;
      if (
        skipCharIdx >= 0 &&
        (teamChars[off] === skipCharIdx ||
          teamChars[off + 1] === skipCharIdx ||
          teamChars[off + 2] === skipCharIdx)
      ) {
        continue;
      }
      const v = eff[p]!;
      const sc = score3Slots(v, 0, 0);
      if (sc > best1Score) {
        best1Score = sc;
        const vals: [number, number, number] = [0, 0, 0];
        vals[pos] = v;
        best1Vals = vals;
      }
      break;
    }
  };
  trySingle(effA, ordA, 0);
  trySingle(effB, ordB, 1);
  trySingle(effC, ordC, 2);

  if (best1Score >= 0) {
    return {
      sortScore: best1Score,
      filledCount: 1,
      slotValues: best1Vals,
    };
  }

  return { sortScore: 0, filledCount: 0, slotValues: [0, 0, 0] };
}

interface CompiledPoolSlotData {
  teamIds: Int32Array;
  baseStrengths: Float64Array;
  slotMods: Float64Array[];
  slotEffs: Float64Array[];
  slotOrds: Int32Array[];
}

function buildPoolSlotDataFromStrengthsAndMods(
  slotCount: number,
  teamIds: Int32Array,
  baseStrengths: Float64Array,
  slotMods: Float64Array[],
  buildSorted: boolean
): CompiledPoolSlotData {
  const n = teamIds.length;
  const slotEffs: Float64Array[] = [];
  const slotOrds: Int32Array[] = [];

  for (let s = 0; s < slotCount; s++) {
    const mods = slotMods[s]!;
    const eff = new Float64Array(n);
    for (let p = 0; p < n; p++) {
      const val = baseStrengths[p]! + mods[p]!;
      eff[p] = val > 0 ? roundToCent(val) : 0;
    }
    slotEffs.push(eff);
    slotOrds.push(buildSorted ? buildSortedOrder(eff) : new Int32Array(0));
  }

  return {
    teamIds,
    baseStrengths,
    slotMods,
    slotEffs,
    slotOrds,
  };
}

function buildPoolSlotData(
  gauntlet: AccountBenchmarkGauntlet,
  teamIds: Int32Array,
  getTeamAndBaseStrength: (
    poolIdx: number,
    tid: number
  ) => { team: TeamInstance; baseStrength: number },
  buildSorted: boolean
): CompiledPoolSlotData {
  const n = teamIds.length;
  const baseStrengths = new Float64Array(n);
  const weakByMask = gauntlet.uniqueWeakBitmasks.map(() => new Float64Array(n));
  const resByMask = gauntlet.uniqueResBitmasks.map(() => new Float64Array(n));
  const pillarByIdx = gauntlet.compiledPillarFns.map(() => new Float64Array(n));
  const traitByIdx = gauntlet.compiledTraitFns.map(() => new Float64Array(n));

  for (let p = 0; p < n; p++) {
    const tid = teamIds[p]!;
    const { team, baseStrength } = getTeamAndBaseStrength(p, tid);
    baseStrengths[p] = baseStrength;

    for (let w = 0; w < gauntlet.uniqueWeakBitmasks.length; w++) {
      weakByMask[w]![p] = team.evalBuffMask(gauntlet.uniqueWeakBitmasks[w]!);
    }
    for (let r = 0; r < gauntlet.uniqueResBitmasks.length; r++) {
      resByMask[r]![p] = team.evalNerfMask(gauntlet.uniqueResBitmasks[r]!);
    }
    for (let pi = 0; pi < gauntlet.compiledPillarFns.length; pi++) {
      pillarByIdx[pi]![p] = gauntlet.compiledPillarFns[pi]!(team);
    }
    for (let ti = 0; ti < gauntlet.compiledTraitFns.length; ti++) {
      traitByIdx[ti]![p] = gauntlet.compiledTraitFns[ti]!(team);
    }
  }

  const slotMods: Float64Array[] = [];
  const slotEffs: Float64Array[] = [];
  const slotOrds: Int32Array[] = [];

  for (let s = 0; s < gauntlet.slots.length; s++) {
    const slot = gauntlet.slots[s]!;
    const weakArr = weakByMask[slot.weakIdx]!;
    const resArr = slot.resIdx >= 0 ? resByMask[slot.resIdx]! : null;
    const pArr = pillarByIdx[slot.pillarCompiledIndex]!;
    const tIdxs = slot.traitCompiledIndices;

    const mods = new Float64Array(n);
    const eff = new Float64Array(n);
    for (let p = 0; p < n; p++) {
      let traitMod = 0;
      for (let ti = 0; ti < tIdxs.length; ti++) {
        traitMod += traitByIdx[tIdxs[ti]!]![p]!;
      }
      const modSum =
        weakArr[p]! + (resArr ? resArr[p]! : 0) + pArr[p]! + traitMod;
      mods[p] = modSum;
      const val = baseStrengths[p]! + modSum;
      eff[p] = val > 0 ? roundToCent(val) : 0;
    }
    slotMods.push(mods);
    slotEffs.push(eff);
    slotOrds.push(buildSorted ? buildSortedOrder(eff) : new Int32Array(0));
  }

  return {
    teamIds,
    baseStrengths,
    slotMods,
    slotEffs,
    slotOrds,
  };
}

function buildBenchmarkFingerprint(
  engine: OptimizerEngine,
  config: AccountBenchmarkConfig
): string {
  const characters = engine.getCharacters();
  const hasReleased = characters.some((ch) => ch.released !== false);
  const pool = hasReleased
    ? characters.filter((c) => c.released !== false)
    : characters;
  const raw = JSON.stringify(
    {
      pool,
      universal: engine.getUniversalEffects(),
      cal: engine.getCalibrationOverrides() ?? null,
      eng: engine.getEngineOverrides() ?? null,
      config,
    },
    (key, val) =>
      key === 'description' || key === 'notes' || key === 'summary'
        ? undefined
        : val
  );
  return `${characters.length}:${fnv1aHash(raw)}`;
}

function pruneLargeGauntletTeamIds(
  teamIds: Int32Array,
  strengths: Float64Array,
  teamChars: Uint16Array,
  charCount: number
): Int32Array {
  if (teamIds.length <= 1200) return teamIds;
  const maxStr = strengths[teamIds[0]!] ?? 0;
  const cutoffStr = maxStr - 1.2;
  const perChar = new Int32Array(charCount);
  const kept: number[] = [];
  for (let i = 0; i < teamIds.length; i++) {
    const tid = teamIds[i]!;
    const off = tid * 3;
    const c0 = teamChars[off]!;
    const c1 = teamChars[off + 1]!;
    const c2 = teamChars[off + 2]!;
    if (
      i < 360 ||
      strengths[tid]! >= cutoffStr ||
      perChar[c0]! < 12 ||
      perChar[c1]! < 12 ||
      perChar[c2]! < 12
    ) {
      kept.push(tid);
      perChar[c0]!++;
      perChar[c1]!++;
      perChar[c2]!++;
    }
  }
  return Int32Array.from(kept);
}

function resolveGlobalM0W0Benchmark(
  engine: OptimizerEngine,
  gauntlet: AccountBenchmarkGauntlet
): GlobalBenchmarkCacheEntry {
  const key = buildBenchmarkFingerprint(engine, gauntlet.config);
  const cached = globalBenchmarkCache.get(key);
  if (cached) {
    // Refresh LRU order
    globalBenchmarkCache.delete(key);
    globalBenchmarkCache.set(key, cached);
    return cached;
  }

  const characters = engine.getCharacters();
  const teamChars = engine.getTeamCharIndices();
  const baseStrengths = engine.getTeamStrengths();
  const calibrationOverrides = engine.getCalibrationOverrides();
  const investments = engine.getInvestments();
  const applyInvestments = engine.getApplyInvestments();

  const releasedTeamIds = engine.getFilteredValidTeamIds({
    onlyIncludeBuilt: false,
    onlyIncludeReleased: true,
  });
  const rawEvalTeamIds =
    releasedTeamIds.length > 0
      ? releasedTeamIds
      : engine.getFilteredValidTeamIds({
          onlyIncludeBuilt: false,
          onlyIncludeReleased: false,
        });
  const evalTeamIds = pruneLargeGauntletTeamIds(
    rawEvalTeamIds,
    baseStrengths,
    teamChars,
    characters.length
  );

  const m0w0CustomParams: Array<CharRuntimeParams | undefined> = new Array(
    characters.length
  ).fill(undefined);
  let hasAnyOverride = false;
  if (applyInvestments) {
    for (let i = 0; i < characters.length; i++) {
      const char = characters[i]!;
      const defaultInv = defaultInvestmentForCharacter(char);
      const curInv = getEffectiveAgentInvestment(char, investments, true);
      if (!sameInvestment(defaultInv, curInv)) {
        m0w0CustomParams[i] = buildCharRuntimeParams(char, i, {
          investment: defaultInv,
          applyInvestments: true,
          calibrationOverrides,
        });
        hasAnyOverride = true;
      }
    }
  }
  const localCtx = hasAnyOverride ? createFormulaCacheContext() : null;

  const pool = buildPoolSlotData(
    gauntlet,
    evalTeamIds,
    (_p, tid) => {
      if (hasAnyOverride) {
        const off = tid * 3;
        if (
          m0w0CustomParams[teamChars[off]!] ||
          m0w0CustomParams[teamChars[off + 1]!] ||
          m0w0CustomParams[teamChars[off + 2]!]
        ) {
          const res = engine.computeTeamStrengthWithCustomParams(
            tid,
            m0w0CustomParams,
            localCtx!
          );
          return { team: res.team, baseStrength: res.strength };
        }
      }
      return {
        team: engine.buildTeamInstance(tid),
        baseStrength: baseStrengths[tid]!,
      };
    },
    true
  );

  const rotCount = gauntlet.rotations.length;
  const benchRotSortScores = new Float64Array(rotCount);
  const benchSlotAssigned = new Float64Array(gauntlet.slots.length);

  for (let r = 0; r < rotCount; r++) {
    const [sA, sB, sC] = gauntlet.rotations[r]!.slotIndices;
    const sol = solve3SlotRotationFast(
      pool.slotEffs[sA]!,
      pool.slotEffs[sB]!,
      pool.slotEffs[sC]!,
      pool.slotOrds[sA]!,
      pool.slotOrds[sB]!,
      pool.slotOrds[sC]!,
      teamChars,
      pool.teamIds
    );
    benchRotSortScores[r] = sol.sortScore;
    benchSlotAssigned[sA] = sol.slotValues[0];
    benchSlotAssigned[sB] = sol.slotValues[1];
    benchSlotAssigned[sC] = sol.slotValues[2];
  }

  const entry: GlobalBenchmarkCacheEntry = {
    key,
    benchRotSortScores,
    benchSlotAssigned,
  };

  if (globalBenchmarkCache.size >= GLOBAL_BENCHMARK_CACHE_LIMIT) {
    const oldestKey = globalBenchmarkCache.keys().next().value;
    if (oldestKey !== undefined) {
      globalBenchmarkCache.delete(oldestKey);
    }
  }
  globalBenchmarkCache.set(key, entry);
  return entry;
}

function buildAccountStrengthSummary(
  gauntlet: AccountBenchmarkGauntlet,
  bench: GlobalBenchmarkCacheEntry,
  rotSortScores: Float64Array,
  slotAssigned: Float64Array
): AccountStrengthSummary {
  const { benchmarkSpan, overkillSlope } = gauntlet.config;
  const rotations: AccountStrengthRotationSummary[] = [];
  let sumUtility = 0;

  for (let r = 0; r < gauntlet.rotations.length; r++) {
    const rot = gauntlet.rotations[r]!;
    const [sA, sB, sC] = rot.slotIndices;
    const sortScore = rotSortScores[r]!;
    const benchSortScore = bench.benchRotSortScores[r]!;
    const utilPct =
      anchoredAccountUtility(
        sortScore,
        benchSortScore,
        benchmarkSpan,
        overkillSlope
      ) * 100;
    const roundedUtil = roundToCent(utilPct);
    sumUtility += roundedUtil;
    rotations.push({
      id: rot.id,
      name: rot.name,
      ...(rot.gauntletGroup ? { gauntletGroup: rot.gauntletGroup } : {}),
      slotNames: [
        gauntlet.slots[sA]!.name,
        gauntlet.slots[sB]!.name,
        gauntlet.slots[sC]!.name,
      ],
      sortScore: roundToCent(sortScore),
      benchSortScore: roundToCent(benchSortScore),
      utilityScore: roundedUtil,
    });
  }

  const elements: AccountStrengthCellReadiness[] = gauntlet.elements.map((el) => {
    let sumRaw = 0;
    let sumBench = 0;
    let count = 0;
    for (let s = 0; s < gauntlet.slots.length; s++) {
      if (gauntlet.slots[s]!.weakElements.includes(el)) {
        sumRaw += slotAssigned[s]!;
        sumBench += bench.benchSlotAssigned[s]!;
        count++;
      }
    }
    const rawAvg = count > 0 ? sumRaw / count : 0;
    const benchAvg = count > 0 ? sumBench / count : 0;
    const score = roundToCent(
      anchoredAccountUtility(rawAvg, benchAvg, benchmarkSpan, overkillSlope) *
        100
    );
    return {
      id: el.toLowerCase(),
      label: el,
      score,
      slotCount: count,
      rawAvgStrength: roundToCent(rawAvg),
      benchAvgStrength: roundToCent(benchAvg),
    };
  });

  const pillars: AccountStrengthCellReadiness[] = gauntlet.pillars.map(
    (pillar) => {
      let sumRaw = 0;
      let sumBench = 0;
      let count = 0;
      for (let s = 0; s < gauntlet.slots.length; s++) {
        if (gauntlet.slots[s]!.pillarId === pillar.id) {
          sumRaw += slotAssigned[s]!;
          sumBench += bench.benchSlotAssigned[s]!;
          count++;
        }
      }
      const rawAvg = count > 0 ? sumRaw / count : 0;
      const benchAvg = count > 0 ? sumBench / count : 0;
      const score = roundToCent(
        anchoredAccountUtility(rawAvg, benchAvg, benchmarkSpan, overkillSlope) *
          100
      );
      return {
        id: pillar.id,
        label: pillar.label,
        score,
        slotCount: count,
        rawAvgStrength: roundToCent(rawAvg),
        benchAvgStrength: roundToCent(benchAvg),
      };
    }
  );

  const overallScore =
    rotations.length > 0 ? roundToCent(sumUtility / rotations.length) : 0;

  return {
    overallScore,
    elements,
    pillars,
    rotations,
    rotationCount: rotations.length,
    slotCount: gauntlet.slots.length,
    ...(gauntlet.config.gauntletMode === 'highPrecision'
      ? { gauntletMode: 'highPrecision' as const }
      : {}),
  };
}

export interface AccountStrengthEvalResult {
  before: number;
  after: number;
  delta: number;
  elementDeltas?: Record<string, number>;
  pillarDeltas?: Record<string, number>;
  summaryAfter?: AccountStrengthSummary;
}

export interface AccountStrengthHorizontalEvalOptions {
  includeSummary?: boolean;
  precomputedTeamIds?: Int32Array;
  precomputedStrengths?: Float64Array;
  precomputedTeams?: readonly TeamInstance[];
}

export interface AccountStrengthVerticalEvalOptions {
  includeSummary?: boolean;
  affectedPoolIndices?: Int32Array | readonly number[];
  afterCharStrengths?: Float64Array;
  tagsChanged?: boolean;
}

export interface AccountStrengthAdvisorContext {
  gauntlet: AccountBenchmarkGauntlet;
  baselineSummary: AccountStrengthSummary;
  getBuiltTeamInstance: (tid: number) => TeamInstance | undefined;
  evaluateHorizontalCandidate: (
    candIdx: number,
    targetInvestment: AgentInvestment,
    options?: boolean | AccountStrengthHorizontalEvalOptions
  ) => AccountStrengthEvalResult;
  evaluateVerticalUpgrade: (
    charIdx: number,
    targetInvestment: AgentInvestment,
    options?: boolean | AccountStrengthVerticalEvalOptions
  ) => AccountStrengthEvalResult;
}

interface WithoutCharBaseline {
  rotSortScores: Float64Array;
  rotFilledCounts: Int32Array;
  slotAssigned: Float64Array;
  slotMaxWithout: Float64Array;
}

export function createAccountStrengthAdvisorContext(
  engine: OptimizerEngine,
  rawConfig?: AccountBenchmarkConfig
): AccountStrengthAdvisorContext {
  const characters = engine.getCharacters();
  const calibrationOverrides = engine.getCalibrationOverrides();
  const gauntlet = buildAccountBenchmarkGauntlet(
    characters,
    rawConfig,
    calibrationOverrides
  );
  const bench = resolveGlobalM0W0Benchmark(engine, gauntlet);

  const teamChars = engine.getTeamCharIndices();
  const baseStrengths = engine.getTeamStrengths();
  const builtMask = engine.getBuiltMask();
  const investments = engine.getInvestments();
  const applyInvestments = engine.getApplyInvestments();

  const rawBuiltTeamIds = engine.getFilteredValidTeamIds({
    onlyIncludeBuilt: true,
    onlyIncludeReleased: false,
  });
  const builtTeamIds = pruneLargeGauntletTeamIds(
    rawBuiltTeamIds,
    baseStrengths,
    teamChars,
    characters.length
  );

  const builtTeamByTid = new Map<number, TeamInstance>();
  const basePool = buildPoolSlotData(
    gauntlet,
    builtTeamIds,
    (_p, tid) => {
      const team = engine.buildTeamInstance(tid);
      builtTeamByTid.set(tid, team);
      return {
        team,
        baseStrength: baseStrengths[tid]!,
      };
    },
    true
  );

  const slotCount = gauntlet.slots.length;
  const rotCount = gauntlet.rotations.length;
  const baseRotSortScores = new Float64Array(rotCount);
  const baseRotFilledCounts = new Int32Array(rotCount);
  const baseSlotAssigned = new Float64Array(slotCount);
  const baseSlotMax = new Float64Array(slotCount);

  for (let s = 0; s < slotCount; s++) {
    const ord = basePool.slotOrds[s]!;
    baseSlotMax[s] = ord.length > 0 ? basePool.slotEffs[s]![ord[0]!]! : 0;
  }

  for (let r = 0; r < rotCount; r++) {
    const [sA, sB, sC] = gauntlet.rotations[r]!.slotIndices;
    const sol = solve3SlotRotationFast(
      basePool.slotEffs[sA]!,
      basePool.slotEffs[sB]!,
      basePool.slotEffs[sC]!,
      basePool.slotOrds[sA]!,
      basePool.slotOrds[sB]!,
      basePool.slotOrds[sC]!,
      teamChars,
      basePool.teamIds
    );
    baseRotSortScores[r] = sol.sortScore;
    baseRotFilledCounts[r] = sol.filledCount;
    baseSlotAssigned[sA] = sol.slotValues[0];
    baseSlotAssigned[sB] = sol.slotValues[1];
    baseSlotAssigned[sC] = sol.slotValues[2];
  }

  const baselineSummary = buildAccountStrengthSummary(
    gauntlet,
    bench,
    baseRotSortScores,
    baseSlotAssigned
  );

  // Precompute element & pillar cell metadata for fast per-option delta attribution
  const elementCellSpecs = gauntlet.elements.map((el, idx) => {
    const slotIds: number[] = [];
    let sumBench = 0;
    for (let s = 0; s < slotCount; s++) {
      if (gauntlet.slots[s]!.weakElements.includes(el)) {
        slotIds.push(s);
        sumBench += bench.benchSlotAssigned[s]!;
      }
    }
    return {
      id: el.toLowerCase(),
      slotIds: Int32Array.from(slotIds),
      benchAvg: slotIds.length > 0 ? sumBench / slotIds.length : 0,
      baseScore: baselineSummary.elements[idx]?.score ?? 0,
    };
  });

  const pillarCellSpecs = gauntlet.pillars.map((pillar, idx) => {
    const slotIds: number[] = [];
    let sumBench = 0;
    for (let s = 0; s < slotCount; s++) {
      if (gauntlet.slots[s]!.pillarId === pillar.id) {
        slotIds.push(s);
        sumBench += bench.benchSlotAssigned[s]!;
      }
    }
    return {
      id: pillar.id,
      slotIds: Int32Array.from(slotIds),
      benchAvg: slotIds.length > 0 ? sumBench / slotIds.length : 0,
      baseScore: baselineSummary.pillars[idx]?.score ?? 0,
    };
  });

  // Cache horizontal new-team IDs & built teams containing charIdx lazily
  const horizNewTeamIdsCache = new Map<number, Int32Array>();
  const getHorizNewTeamIds = (candIdx: number): Int32Array => {
    const existing = horizNewTeamIdsCache.get(candIdx);
    if (existing) return existing;
    const allForCand = engine.getCharTeamIds(candIdx);
    const out: number[] = [];
    for (let i = 0; i < allForCand.length; i++) {
      const tid = allForCand[i]!;
      const off = tid * 3;
      const i0 = teamChars[off]!;
      const i1 = teamChars[off + 1]!;
      const i2 = teamChars[off + 2]!;
      const ok =
        (i0 === candIdx || hasBit(builtMask, i0)) &&
        (i1 === candIdx || hasBit(builtMask, i1)) &&
        (i2 === candIdx || hasBit(builtMask, i2));
      if (ok) out.push(tid);
    }
    const arr = Int32Array.from(out);
    horizNewTeamIdsCache.set(candIdx, arr);
    return arr;
  };

  const withoutCharCache = new Map<number, WithoutCharBaseline>();
  const charBuiltTeamIdsCache = new Map<number, Int32Array>();
  const getCharBuiltTeamIds = (charIdx: number): Int32Array => {
    const cached = charBuiltTeamIdsCache.get(charIdx);
    if (cached) return cached;
    const out: number[] = [];
    for (let p = 0; p < builtTeamIds.length; p++) {
      const tid = builtTeamIds[p]!;
      const off = tid * 3;
      if (
        teamChars[off] === charIdx ||
        teamChars[off + 1] === charIdx ||
        teamChars[off + 2] === charIdx
      ) {
        out.push(tid);
      }
    }
    const arr = Int32Array.from(out);
    charBuiltTeamIdsCache.set(charIdx, arr);
    return arr;
  };

  const getWithoutCharBaseline = (charIdx: number): WithoutCharBaseline => {
    const cached = withoutCharCache.get(charIdx);
    if (cached) return cached;

    const rotSortScores = new Float64Array(rotCount);
    const rotFilledCounts = new Int32Array(rotCount);
    const slotAssigned = new Float64Array(slotCount);
    const slotMaxWithout = new Float64Array(slotCount);

    for (let s = 0; s < slotCount; s++) {
      const ord = basePool.slotOrds[s]!;
      for (let i = 0; i < ord.length; i++) {
        const p = ord[i]!;
        const off = basePool.teamIds[p]! * 3;
        if (
          teamChars[off] !== charIdx &&
          teamChars[off + 1] !== charIdx &&
          teamChars[off + 2] !== charIdx
        ) {
          slotMaxWithout[s] = basePool.slotEffs[s]![p]!;
          break;
        }
      }
    }

    for (let r = 0; r < rotCount; r++) {
      const [sA, sB, sC] = gauntlet.rotations[r]!.slotIndices;
      const sol = solve3SlotRotationFast(
        basePool.slotEffs[sA]!,
        basePool.slotEffs[sB]!,
        basePool.slotEffs[sC]!,
        basePool.slotOrds[sA]!,
        basePool.slotOrds[sB]!,
        basePool.slotOrds[sC]!,
        teamChars,
        basePool.teamIds,
        charIdx
      );
      rotSortScores[r] = sol.sortScore;
      rotFilledCounts[r] = sol.filledCount;
      slotAssigned[sA] = sol.slotValues[0];
      slotAssigned[sB] = sol.slotValues[1];
      slotAssigned[sC] = sol.slotValues[2];
    }

    const entry: WithoutCharBaseline = {
      rotSortScores,
      rotFilledCounts,
      slotAssigned,
      slotMaxWithout,
    };
    withoutCharCache.set(charIdx, entry);
    return entry;
  };

  // Solve 3-slot (or 2/1-slot fallback) placing 1 team from candTeams into one slot
  // + remaining disjoint base teams (excluding skipCharIdx)
  const evaluateWithCandTeams = (
    candPool: CompiledPoolSlotData,
    skipCharIdx: number,
    floorRotSortScores: Float64Array,
    floorRotFilled: Int32Array,
    floorSlotAssigned: Float64Array,
    floorSlotMax: Float64Array,
    includeSummary: boolean
  ): AccountStrengthEvalResult => {
    const newRotSortScores = new Float64Array(rotCount);
    const newSlotAssigned = new Float64Array(slotCount);
    const { benchmarkSpan, overkillSlope } = gauntlet.config;

    const candSlotMax = new Float64Array(slotCount);
    const m = candPool.teamIds.length;
    for (let s = 0; s < slotCount; s++) {
      const eff = candPool.slotEffs[s]!;
      let mx = 0;
      for (let i = 0; i < m; i++) {
        if (eff[i]! > mx) mx = eff[i]!;
      }
      candSlotMax[s] = mx;
    }

    const masksFlat = engine.getTeamMasksFlat();
    const wordCount = engine.getWordCount();

    const solveOneCandTwoBase = (
      candEff: Float64Array,
      candOrd: Int32Array,
      baseEff1: Float64Array,
      baseOrd1: Int32Array,
      baseEff2: Float64Array,
      baseOrd2: Int32Array,
      maxB1: number,
      maxB2: number,
      bestScoreIn: number,
      candPos: 0 | 1 | 2,
      p1Pos: 0 | 1 | 2,
      p2Pos: 0 | 1 | 2
    ): { score: number; vals: [number, number, number] } | null => {
      if (candOrd.length === 0 || baseOrd1.length === 0 || baseOrd2.length === 0) {
        return null;
      }
      let bestScore = bestScoreIn;
      let bestVals: [number, number, number] | null = null;

      if (wordCount <= 2) {
        const skip0 =
          skipCharIdx >= 0 && skipCharIdx < 32 ? (1 << skipCharIdx) >>> 0 : 0;
        const skip1 =
          wordCount === 2 && skipCharIdx >= 32 && skipCharIdx < 64
            ? (1 << (skipCharIdx - 32)) >>> 0
            : 0;
        const isTwo = wordCount === 2;

        for (let ic = 0; ic < candOrd.length; ic++) {
          const mc = candOrd[ic]!;
          const vc = candEff[mc]!;
          if (score3Slots(vc, maxB1, maxB2) <= bestScore + 1e-12) break;

          const mOffC = candPool.teamIds[mc]! * wordCount;
          const mc0 = masksFlat[mOffC]! | skip0;
          const mc1 = (isTwo ? masksFlat[mOffC + 1]! : 0) | skip1;

          for (let i1 = 0; i1 < baseOrd1.length; i1++) {
            const b1 = baseOrd1[i1]!;
            const v1 = baseEff1[b1]!;
            if (score3Slots(vc, v1, maxB2) <= bestScore + 1e-12) break;

            const mOff1 = basePool.teamIds[b1]! * wordCount;
            const m1a = masksFlat[mOff1]!;
            const m1b = isTwo ? masksFlat[mOff1 + 1]! : 0;
            if ((mc0 & m1a) !== 0 || (mc1 & m1b) !== 0) continue;

            const u0 = mc0 | m1a;
            const u1 = mc1 | m1b;

            for (let i2 = 0; i2 < baseOrd2.length; i2++) {
              const b2 = baseOrd2[i2]!;
              const v2 = baseEff2[b2]!;
              const sc = score3Slots(vc, v1, v2);
              if (sc <= bestScore + 1e-12) break;

              const mOff2 = basePool.teamIds[b2]! * wordCount;
              if (
                (u0 & masksFlat[mOff2]!) !== 0 ||
                (isTwo && (u1 & masksFlat[mOff2 + 1]!) !== 0)
              ) {
                continue;
              }

              bestScore = sc;
              const vals: [number, number, number] = [0, 0, 0];
              vals[candPos] = vc;
              vals[p1Pos] = v1;
              vals[p2Pos] = v2;
              bestVals = vals;
              break;
            }
          }
        }

        return bestVals ? { score: bestScore, vals: bestVals } : null;
      }

      for (let ic = 0; ic < candOrd.length; ic++) {
        const mc = candOrd[ic]!;
        const vc = candEff[mc]!;
        if (score3Slots(vc, maxB1, maxB2) <= bestScore + 1e-12) break;

        const offC = candPool.teamIds[mc]! * 3;
        const x0 = teamChars[offC]!;
        const x1 = teamChars[offC + 1]!;
        const x2 = teamChars[offC + 2]!;

        for (let i1 = 0; i1 < baseOrd1.length; i1++) {
          const b1 = baseOrd1[i1]!;
          const v1 = baseEff1[b1]!;
          if (score3Slots(vc, v1, maxB2) <= bestScore + 1e-12) break;

          const off1 = basePool.teamIds[b1]! * 3;
          const y0 = teamChars[off1]!;
          const y1 = teamChars[off1 + 1]!;
          const y2 = teamChars[off1 + 2]!;
          if (
            skipCharIdx >= 0 &&
            (y0 === skipCharIdx || y1 === skipCharIdx || y2 === skipCharIdx)
          ) {
            continue;
          }
          if (
            y0 === x0 ||
            y0 === x1 ||
            y0 === x2 ||
            y1 === x0 ||
            y1 === x1 ||
            y1 === x2 ||
            y2 === x0 ||
            y2 === x1 ||
            y2 === x2
          ) {
            continue;
          }

          for (let i2 = 0; i2 < baseOrd2.length; i2++) {
            const b2 = baseOrd2[i2]!;
            const v2 = baseEff2[b2]!;
            const sc = score3Slots(vc, v1, v2);
            if (sc <= bestScore + 1e-12) break;

            const off2 = basePool.teamIds[b2]! * 3;
            const z0 = teamChars[off2]!;
            const z1 = teamChars[off2 + 1]!;
            const z2 = teamChars[off2 + 2]!;
            if (
              skipCharIdx >= 0 &&
              (z0 === skipCharIdx || z1 === skipCharIdx || z2 === skipCharIdx)
            ) {
              continue;
            }
            if (
              z0 === x0 ||
              z0 === x1 ||
              z0 === x2 ||
              z0 === y0 ||
              z0 === y1 ||
              z0 === y2 ||
              z1 === x0 ||
              z1 === x1 ||
              z1 === x2 ||
              z1 === y0 ||
              z1 === y1 ||
              z1 === y2 ||
              z2 === x0 ||
              z2 === x1 ||
              z2 === x2 ||
              z2 === y0 ||
              z2 === y1 ||
              z2 === y2
            ) {
              continue;
            }

            bestScore = sc;
            const vals: [number, number, number] = [0, 0, 0];
            vals[candPos] = vc;
            vals[p1Pos] = v1;
            vals[p2Pos] = v2;
            bestVals = vals;
            break;
          }
        }
      }

      return bestVals ? { score: bestScore, vals: bestVals } : null;
    };

    const solveSmallRosterWithCand = (
      sA: number,
      sB: number,
      sC: number,
      cOrdA: Int32Array,
      cOrdB: Int32Array,
      cOrdC: Int32Array,
      bestScoreIn: number
    ): { score: number; filled: number; vals: [number, number, number] } | null => {
      let bestScore = bestScoreIn;
      let bestFilled = 0;
      let bestVals: [number, number, number] | null = null;

      // Try 1 cand + 1 disjoint base
      const tryTwoSlot = (
        cEff: Float64Array,
        cOrd: Int32Array,
        bEff: Float64Array,
        bOrd: Int32Array,
        cPos: 0 | 1 | 2,
        bPos: 0 | 1 | 2
      ) => {
        for (let ic = 0; ic < cOrd.length; ic++) {
          const mc = cOrd[ic]!;
          const vc = cEff[mc]!;
          const offC = candPool.teamIds[mc]! * 3;
          const x0 = teamChars[offC]!;
          const x1 = teamChars[offC + 1]!;
          const x2 = teamChars[offC + 2]!;
          for (let ib = 0; ib < bOrd.length; ib++) {
            const mb = bOrd[ib]!;
            const vb = bEff[mb]!;
            const sc = score3Slots(vc, vb, 0);
            if (sc <= bestScore + 1e-12) break;
            const offB = basePool.teamIds[mb]! * 3;
            const y0 = teamChars[offB]!;
            const y1 = teamChars[offB + 1]!;
            const y2 = teamChars[offB + 2]!;
            if (
              skipCharIdx >= 0 &&
              (y0 === skipCharIdx || y1 === skipCharIdx || y2 === skipCharIdx)
            ) {
              continue;
            }
            if (
              y0 === x0 ||
              y0 === x1 ||
              y0 === x2 ||
              y1 === x0 ||
              y1 === x1 ||
              y1 === x2 ||
              y2 === x0 ||
              y2 === x1 ||
              y2 === x2
            ) {
              continue;
            }
            bestScore = sc;
            bestFilled = 2;
            const vals: [number, number, number] = [0, 0, 0];
            vals[cPos] = vc;
            vals[bPos] = vb;
            bestVals = vals;
            break;
          }
        }
      };

      tryTwoSlot(candPool.slotEffs[sA]!, cOrdA, basePool.slotEffs[sB]!, basePool.slotOrds[sB]!, 0, 1);
      tryTwoSlot(candPool.slotEffs[sA]!, cOrdA, basePool.slotEffs[sC]!, basePool.slotOrds[sC]!, 0, 2);
      tryTwoSlot(candPool.slotEffs[sB]!, cOrdB, basePool.slotEffs[sA]!, basePool.slotOrds[sA]!, 1, 0);
      tryTwoSlot(candPool.slotEffs[sB]!, cOrdB, basePool.slotEffs[sC]!, basePool.slotOrds[sC]!, 1, 2);
      tryTwoSlot(candPool.slotEffs[sC]!, cOrdC, basePool.slotEffs[sA]!, basePool.slotOrds[sA]!, 2, 0);
      tryTwoSlot(candPool.slotEffs[sC]!, cOrdC, basePool.slotEffs[sB]!, basePool.slotOrds[sB]!, 2, 1);

      if (bestVals) {
        return { score: bestScore, filled: bestFilled, vals: bestVals };
      }

      // Try single team if no 2-slot disjoint
      const tryOne = (cEff: Float64Array, cOrd: Int32Array, cPos: 0 | 1 | 2) => {
        if (cOrd.length === 0) return;
        const vc = cEff[cOrd[0]!]!;
        const sc = score3Slots(vc, 0, 0);
        if (sc > bestScore + 1e-12) {
          bestScore = sc;
          bestFilled = 1;
          const vals: [number, number, number] = [0, 0, 0];
          vals[cPos] = vc;
          bestVals = vals;
        }
      };
      tryOne(candPool.slotEffs[sA]!, cOrdA, 0);
      tryOne(candPool.slotEffs[sB]!, cOrdB, 1);
      tryOne(candPool.slotEffs[sC]!, cOrdC, 2);

      return bestVals
        ? { score: bestScore, filled: bestFilled, vals: bestVals }
        : null;
    };

    const buildFilteredCandOrder = (
      candEff: Float64Array,
      maxB1: number,
      maxB2: number,
      minBestScore: number
    ): Int32Array => {
      const kept: number[] = [];
      for (let i = 0; i < candEff.length; i++) {
        if (score3Slots(candEff[i]!, maxB1, maxB2) > minBestScore + 1e-12) {
          kept.push(i);
        }
      }
      if (kept.length <= 1) return Int32Array.from(kept);
      kept.sort((a, b) => candEff[b]! - candEff[a]! || a - b);
      return Int32Array.from(kept);
    };

    let sumUtil = 0;

    for (let r = 0; r < rotCount; r++) {
      const [sA, sB, sC] = gauntlet.rotations[r]!.slotIndices;
      let bestScore = floorRotSortScores[r]!;
      let vals: [number, number, number] = [
        floorSlotAssigned[sA]!,
        floorSlotAssigned[sB]!,
        floorSlotAssigned[sC]!,
      ];

      if (m > 0) {
        const floorFilled = floorRotFilled[r]!;
        const ubA = score3Slots(candSlotMax[sA]!, floorSlotMax[sB]!, floorSlotMax[sC]!);
        const ubB = score3Slots(floorSlotMax[sA]!, candSlotMax[sB]!, floorSlotMax[sC]!);
        const ubC = score3Slots(floorSlotMax[sA]!, floorSlotMax[sB]!, candSlotMax[sC]!);

        if (floorFilled < 3 || ubA > bestScore + 1e-9 || ubB > bestScore + 1e-9 || ubC > bestScore + 1e-9) {
          let improved3 = false;
          if (ubA > bestScore + 1e-9) {
            const cOrdA = buildFilteredCandOrder(
              candPool.slotEffs[sA]!,
              floorSlotMax[sB]!,
              floorSlotMax[sC]!,
              bestScore
            );
            if (cOrdA.length > 0) {
              const res = solveOneCandTwoBase(
                candPool.slotEffs[sA]!,
                cOrdA,
                basePool.slotEffs[sB]!,
                basePool.slotOrds[sB]!,
                basePool.slotEffs[sC]!,
                basePool.slotOrds[sC]!,
                floorSlotMax[sB]!,
                floorSlotMax[sC]!,
                bestScore,
                0,
                1,
                2
              );
              if (res && res.score > bestScore) {
                bestScore = res.score;
                vals = res.vals;
                improved3 = true;
              }
            }
          }
          if (ubB > bestScore + 1e-9) {
            const cOrdB = buildFilteredCandOrder(
              candPool.slotEffs[sB]!,
              floorSlotMax[sA]!,
              floorSlotMax[sC]!,
              bestScore
            );
            if (cOrdB.length > 0) {
              const res = solveOneCandTwoBase(
                candPool.slotEffs[sB]!,
                cOrdB,
                basePool.slotEffs[sA]!,
                basePool.slotOrds[sA]!,
                basePool.slotEffs[sC]!,
                basePool.slotOrds[sC]!,
                floorSlotMax[sA]!,
                floorSlotMax[sC]!,
                bestScore,
                1,
                0,
                2
              );
              if (res && res.score > bestScore) {
                bestScore = res.score;
                vals = res.vals;
                improved3 = true;
              }
            }
          }
          if (ubC > bestScore + 1e-9) {
            const cOrdC = buildFilteredCandOrder(
              candPool.slotEffs[sC]!,
              floorSlotMax[sA]!,
              floorSlotMax[sB]!,
              bestScore
            );
            if (cOrdC.length > 0) {
              const res = solveOneCandTwoBase(
                candPool.slotEffs[sC]!,
                cOrdC,
                basePool.slotEffs[sA]!,
                basePool.slotOrds[sA]!,
                basePool.slotEffs[sB]!,
                basePool.slotOrds[sB]!,
                floorSlotMax[sA]!,
                floorSlotMax[sB]!,
                bestScore,
                2,
                0,
                1
              );
              if (res && res.score > bestScore) {
                bestScore = res.score;
                vals = res.vals;
                improved3 = true;
              }
            }
          }

          if (!improved3 && floorFilled < 3) {
            const small = solveSmallRosterWithCand(
              sA,
              sB,
              sC,
              buildSortedOrder(candPool.slotEffs[sA]!),
              buildSortedOrder(candPool.slotEffs[sB]!),
              buildSortedOrder(candPool.slotEffs[sC]!),
              bestScore
            );
            if (small && small.score > bestScore) {
              bestScore = small.score;
              vals = small.vals;
            }
          }
        }
      }

      newRotSortScores[r] = bestScore;
      newSlotAssigned[sA] = vals[0];
      newSlotAssigned[sB] = vals[1];
      newSlotAssigned[sC] = vals[2];
      const rotUtil = roundToCent(
        anchoredAccountUtility(
          bestScore,
          bench.benchRotSortScores[r]!,
          benchmarkSpan,
          overkillSlope
        ) * 100
      );
      sumUtil += rotUtil;
    }

    const before = baselineSummary.overallScore;
    const after = rotCount > 0 ? roundToCent(sumUtil / rotCount) : 0;

    const elementDeltas: Record<string, number> = {};
    for (let i = 0; i < elementCellSpecs.length; i++) {
      const spec = elementCellSpecs[i]!;
      const sIds = spec.slotIds;
      let sumRaw = 0;
      for (let k = 0; k < sIds.length; k++) {
        sumRaw += newSlotAssigned[sIds[k]!]!;
      }
      const rawAvg = sIds.length > 0 ? sumRaw / sIds.length : 0;
      const newScore = roundToCent(
        anchoredAccountUtility(rawAvg, spec.benchAvg, benchmarkSpan, overkillSlope) *
          100
      );
      elementDeltas[spec.id] = roundToCent(newScore - spec.baseScore);
    }

    const pillarDeltas: Record<string, number> = {};
    for (let i = 0; i < pillarCellSpecs.length; i++) {
      const spec = pillarCellSpecs[i]!;
      const sIds = spec.slotIds;
      let sumRaw = 0;
      for (let k = 0; k < sIds.length; k++) {
        sumRaw += newSlotAssigned[sIds[k]!]!;
      }
      const rawAvg = sIds.length > 0 ? sumRaw / sIds.length : 0;
      const newScore = roundToCent(
        anchoredAccountUtility(rawAvg, spec.benchAvg, benchmarkSpan, overkillSlope) *
          100
      );
      pillarDeltas[spec.id] = roundToCent(newScore - spec.baseScore);
    }

    const summaryAfter = includeSummary
      ? buildAccountStrengthSummary(
          gauntlet,
          bench,
          newRotSortScores,
          newSlotAssigned
        )
      : undefined;

    return {
      before,
      after,
      delta: roundToCent(after - before),
      elementDeltas,
      pillarDeltas,
      ...(summaryAfter ? { summaryAfter } : {}),
    };
  };

  const candModCache = new Map<
    number,
    {
      rawTeamIds: Int32Array;
      keptIndices: Int32Array | null;
      prunedTeamIds: Int32Array;
      effectiveTagsKey: string;
      slotMods: Float64Array[];
    }
  >();

  const getEffectiveTagsKey = (
    char: Character,
    inv: AgentInvestment
  ): string => {
    const mods = resolveActiveInvestmentModifiers(char, inv, true);
    const tags =
      mods.tagsToAdd.length > 0
        ? Array.from(new Set([...char.tags, ...mods.tagsToAdd]))
        : char.tags;
    return tags.join(',');
  };

  const sameTeamIdOrder = (a: Int32Array, b: Int32Array): boolean =>
    a.length === b.length &&
    (a.length === 0 || (a[0] === b[0] && a[a.length - 1] === b[b.length - 1]));

  const evaluateHorizontalCandidate = (
    candIdx: number,
    targetInvestment: AgentInvestment,
    options?: boolean | AccountStrengthHorizontalEvalOptions
  ): AccountStrengthEvalResult => {
    const opts: AccountStrengthHorizontalEvalOptions =
      typeof options === 'boolean' ? { includeSummary: options } : options ?? {};
    const includeSummary = opts.includeSummary ?? false;
    const newTeamIds = opts.precomputedTeamIds ?? getHorizNewTeamIds(candIdx);
    const char = characters[candIdx]!;
    const tagsKey = getEffectiveTagsKey(char, targetInvestment);
    const cachedMod = candModCache.get(candIdx);

    let candPool: CompiledPoolSlotData;
    if (
      cachedMod &&
      cachedMod.effectiveTagsKey === tagsKey &&
      opts.precomputedStrengths &&
      opts.precomputedStrengths.length === newTeamIds.length &&
      sameTeamIdOrder(cachedMod.rawTeamIds, newTeamIds)
    ) {
      let evalStrengths = opts.precomputedStrengths;
      if (cachedMod.keptIndices) {
        const kLen = cachedMod.keptIndices.length;
        const pruned = new Float64Array(kLen);
        for (let k = 0; k < kLen; k++) {
          pruned[k] = opts.precomputedStrengths[cachedMod.keptIndices[k]!]!;
        }
        evalStrengths = pruned;
      }
      candPool = buildPoolSlotDataFromStrengthsAndMods(
        slotCount,
        cachedMod.prunedTeamIds,
        evalStrengths,
        cachedMod.slotMods,
        false
      );
    } else {
      const usePrecomputedTeams =
        opts.precomputedTeams &&
        opts.precomputedStrengths &&
        opts.precomputedTeams.length === newTeamIds.length;
      const currentInv = getEffectiveAgentInvestment(
        char,
        investments,
        applyInvestments
      );
      const useCurrentParam = sameInvestment(targetInvestment, currentInv);
      const overrideParam =
        usePrecomputedTeams || useCurrentParam
          ? null
          : buildCharRuntimeParams(char, candIdx, {
              investment: targetInvestment,
              applyInvestments: true,
              calibrationOverrides,
            });
      const localCtx =
        usePrecomputedTeams || useCurrentParam
          ? null
          : createFormulaCacheContext();

      let keptIndices: Int32Array | null = null;
      let prunedTeamIds = newTeamIds;
      if (newTeamIds.length > 48) {
        const order = Array.from({ length: newTeamIds.length }, (_, idx) => idx);
        const rawStrs = opts.precomputedStrengths;
        order.sort((a, b) => {
          const sa = rawStrs
            ? rawStrs[a]!
            : baseStrengths[newTeamIds[a]!]!;
          const sb = rawStrs
            ? rawStrs[b]!
            : baseStrengths[newTeamIds[b]!]!;
          return sb - sa || newTeamIds[a]! - newTeamIds[b]!;
        });
        const perMate = new Int32Array(characters.length);
        const kept: number[] = [];
        for (let rank = 0; rank < order.length; rank++) {
          const j = order[rank]!;
          const tid = newTeamIds[j]!;
          const off = tid * 3;
          const i0 = teamChars[off]!;
          const i1 = teamChars[off + 1]!;
          const i2 = teamChars[off + 2]!;
          const m1 = i0 === candIdx ? i1 : i0;
          const m2 = i2 === candIdx ? i1 : i2;
          if (rank < 28 || perMate[m1]! < 4 || perMate[m2]! < 4) {
            kept.push(j);
            perMate[m1]!++;
            perMate[m2]!++;
          }
        }
        keptIndices = Int32Array.from(kept);
        prunedTeamIds = new Int32Array(kept.length);
        for (let k = 0; k < kept.length; k++) {
          prunedTeamIds[k] = newTeamIds[kept[k]!]!;
        }
      }

      candPool = buildPoolSlotData(
        gauntlet,
        prunedTeamIds,
        (p, tid) => {
          if (usePrecomputedTeams) {
            const rawIdx = keptIndices ? keptIndices[p]! : p;
            return {
              team: opts.precomputedTeams![rawIdx]!,
              baseStrength: opts.precomputedStrengths![rawIdx]!,
            };
          }
          if (overrideParam && localCtx) {
            const res = engine.computeTeamStrengthWithOverrideParam(
              tid,
              candIdx,
              overrideParam,
              localCtx
            );
            return { team: res.team, baseStrength: res.strength };
          }
          return {
            team: engine.buildTeamInstance(tid),
            baseStrength: baseStrengths[tid]!,
          };
        },
        false
      );

      if (!cachedMod) {
        candModCache.set(candIdx, {
          rawTeamIds: newTeamIds,
          keptIndices,
          prunedTeamIds,
          effectiveTagsKey: tagsKey,
          slotMods: candPool.slotMods,
        });
      }
    }

    return evaluateWithCandTeams(
      candPool,
      -1,
      baseRotSortScores,
      baseRotFilledCounts,
      baseSlotAssigned,
      baseSlotMax,
      includeSummary
    );
  };

  const evaluateVerticalUpgrade = (
    charIdx: number,
    targetInvestment: AgentInvestment,
    options?: boolean | AccountStrengthVerticalEvalOptions
  ): AccountStrengthEvalResult => {
    const opts: AccountStrengthVerticalEvalOptions =
      typeof options === 'boolean' ? { includeSummary: options } : options ?? {};
    const includeSummary = opts.includeSummary ?? false;
    const floor = getWithoutCharBaseline(charIdx);

    let candPool: CompiledPoolSlotData;
    if (
      opts.tagsChanged === false &&
      opts.affectedPoolIndices &&
      opts.afterCharStrengths &&
      opts.affectedPoolIndices.length === opts.afterCharStrengths.length
    ) {
      const nAff = opts.affectedPoolIndices.length;
      const candTeamIds = new Int32Array(nAff);
      const slotMods: Float64Array[] = Array.from(
        { length: slotCount },
        () => new Float64Array(nAff)
      );
      for (let j = 0; j < nAff; j++) {
        const p = opts.affectedPoolIndices[j]!;
        candTeamIds[j] = basePool.teamIds[p]!;
        for (let s = 0; s < slotCount; s++) {
          slotMods[s]![j] = basePool.slotMods[s]![p]!;
        }
      }
      candPool = buildPoolSlotDataFromStrengthsAndMods(
        slotCount,
        candTeamIds,
        opts.afterCharStrengths,
        slotMods,
        false
      );
    } else {
      const charTeamIds = getCharBuiltTeamIds(charIdx);
      const char = characters[charIdx]!;
      const overrideParam = buildCharRuntimeParams(char, charIdx, {
        investment: targetInvestment,
        applyInvestments: true,
        calibrationOverrides,
      });
      const localCtx = createFormulaCacheContext();

      candPool = buildPoolSlotData(
        gauntlet,
        charTeamIds,
        (_p, tid) => {
          const res = engine.computeTeamStrengthWithOverrideParam(
            tid,
            charIdx,
            overrideParam,
            localCtx
          );
          return { team: res.team, baseStrength: res.strength };
        },
        false
      );
    }

    return evaluateWithCandTeams(
      candPool,
      charIdx,
      floor.rotSortScores,
      floor.rotFilledCounts,
      floor.slotAssigned,
      floor.slotMaxWithout,
      includeSummary
    );
  };

  return {
    gauntlet,
    baselineSummary,
    getBuiltTeamInstance: (tid: number) => builtTeamByTid.get(tid),
    evaluateHorizontalCandidate,
    evaluateVerticalUpgrade,
  };
}

export function evaluateAccountStrengthSnapshot(
  engine: OptimizerEngine,
  rawConfig?: AccountBenchmarkConfig,
  overrideBuiltMask?: Uint32Array
): AccountStrengthSummary {
  const characters = engine.getCharacters();
  const calibrationOverrides = engine.getCalibrationOverrides();
  const gauntlet = buildAccountBenchmarkGauntlet(
    characters,
    rawConfig,
    calibrationOverrides
  );
  const bench = resolveGlobalM0W0Benchmark(engine, gauntlet);

  const teamChars = engine.getTeamCharIndices();
  const baseStrengths = engine.getTeamStrengths();
  const builtMask = overrideBuiltMask
    ? cloneMask(overrideBuiltMask)
    : engine.getBuiltMask();

  const rawPoolTeamIds = engine.getFilteredValidTeamIds({
    onlyIncludeBuilt: true,
    onlyIncludeReleased: false,
    overrideBuiltMask: builtMask,
  });
  const poolTeamIds = pruneLargeGauntletTeamIds(
    rawPoolTeamIds,
    baseStrengths,
    teamChars,
    characters.length
  );

  const pool = buildPoolSlotData(
    gauntlet,
    poolTeamIds,
    (_p, tid) => ({
      team: engine.buildTeamInstance(tid),
      baseStrength: baseStrengths[tid]!,
    }),
    true
  );

  const rotCount = gauntlet.rotations.length;
  const rotSortScores = new Float64Array(rotCount);
  const slotAssigned = new Float64Array(gauntlet.slots.length);

  for (let r = 0; r < rotCount; r++) {
    const [sA, sB, sC] = gauntlet.rotations[r]!.slotIndices;
    const sol = solve3SlotRotationFast(
      pool.slotEffs[sA]!,
      pool.slotEffs[sB]!,
      pool.slotEffs[sC]!,
      pool.slotOrds[sA]!,
      pool.slotOrds[sB]!,
      pool.slotOrds[sC]!,
      teamChars,
      pool.teamIds
    );
    rotSortScores[r] = sol.sortScore;
    slotAssigned[sA] = sol.slotValues[0];
    slotAssigned[sB] = sol.slotValues[1];
    slotAssigned[sC] = sol.slotValues[2];
  }

  return buildAccountStrengthSummary(
    gauntlet,
    bench,
    rotSortScores,
    slotAssigned
  );
}
