import { DEFAULT_ACCOUNT_BENCHMARK_CONFIG } from '@/data';
import type {
  AccountBenchmarkConfig,
  AccountBenchmarkPillar,
  AccountBenchmarkTrait,
  AccountStrengthCellReadiness,
  AccountStrengthRotationSummary,
  AccountStrengthSummary,
  ActionDamageType,
  AgentInvestment,
  Attribute,
  Character,
  EffectBlock,
  ResolvedAgentInvestment,
  StatEffectBlock,
  SynergyDuoRecommendation,
  UptimeSource,
} from '@/types';
import { cloneMask, hasBit } from './bitset';
import {
  STAT_CALIBRATIONS,
  calibrateStatAmount,
  formatCalibratedNumber,
  resolveEngineConstant,
  type CalibrationOverrides,
} from './calibration';
import { compileEffectBlocks } from './effectCompiler';
import { attributeListToBitmask } from './expression';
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

const EXPECTED_PULLS_PER_LIMITED_AGENT = 93.45;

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
  directPillarFns: Array<DirectTripleEvalFn | null>;
  directTraitFns: Array<DirectTripleEvalFn | null>;
  allDirectCompilable: boolean;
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
  const resistantDmgPct =
    src.resistantDmgPct === 20 || src.resistantDmgPct === 40
      ? src.resistantDmgPct
      : (DEFAULT_ACCOUNT_BENCHMARK_CONFIG.resistantDmgPct ?? 40);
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

  return {
    resistancesPerSlot,
    resistantDmgPct,
    benchmarkSpan,
    overkillSlope,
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
  P: number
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
        const rotA = (a.eIdx + rot * 2 + a.pIdx) % E;
        const rotB = (b.eIdx + rot * 2 + b.pIdx) % E;
        return rotA - rotB || ia - ib;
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

  // Compile pillar variants & traits upfront
  const compiledPillarFns: Array<(team: TeamInstance) => number> = [];
  const directPillarFns: Array<DirectTripleEvalFn | null> = [];
  const variantCompileIndex = new Map<string, number>();
  let allDirectCompilable = true;
  for (const pillar of pillars) {
    const activeVariants = pillar.variants.filter((v) => v.weight > 0);
    const list = activeVariants.length > 0 ? activeVariants : [pillar.variants[0]!];
    for (const variant of list) {
      const activeBlocks = variant.effects.filter((b) => b.enabled !== false);
      const fn =
        activeBlocks.length > 0
          ? compileEffectBlocks(activeBlocks, { calibrationOverrides })
          : () => 0;
      const dfn = tryCompileDirectTripleBlockList(
        activeBlocks,
        calibrationOverrides
      );
      if (!dfn) allDirectCompilable = false;
      variantCompileIndex.set(`${pillar.id}::${variant.id}`, compiledPillarFns.length);
      compiledPillarFns.push(fn);
      directPillarFns.push(dfn);
    }
  }

  const enabledTraits = (config.traits ?? []).filter((t) => t.enabled);
  const compiledTraitFns: Array<(team: TeamInstance) => number> = [];
  const directTraitFns: Array<DirectTripleEvalFn | null> = [];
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
    const dtfn = tryCompileDirectTripleBlockList(
      activeBlocks,
      calibrationOverrides
    );
    if (!dtfn) allDirectCompilable = false;
    directTraitFns.push(dtfn);
    traitCompileIdx.push(idx);
  }

  const uniqueWeakBitmasks: number[] = [];
  const weakBitmaskToIdx = new Map<number, number>();
  const uniqueResBitmasks: number[] = [];
  const resBitmaskToIdx = new Map<number, number>();

  const slots: AccountBenchmarkSlot[] = [];
  const rotations: AccountBenchmarkRotation[] = [];

  const rotTriples = packPairsIntoRotations(E, P);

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

  // Balanced resistance picker across slots
  const resTotalCount = new Int32Array(E);
  const resPairCount = Array.from({ length: E }, () => new Int32Array(E));
  const resPerSlot = Math.min(config.resistancesPerSlot, Math.max(0, E - 1));

  for (let r = 0; r < rotTriples.length; r++) {
    const triple = rotTriples[r]!;
    const rotSlotIndices: [number, number, number] = [0, 0, 0];

    for (let pos = 0; pos < 3; pos++) {
      const pair = triple[pos]!;
      const slotIdx = slots.length;
      rotSlotIndices[pos] = slotIdx;

      const weakEl = elements[pair.eIdx]!;
      const pillar = pillars[pair.pIdx]!;
      const activeVariants = pillar.variants.filter((v) => v.weight > 0);
      const varPool =
        activeVariants.length > 0 ? activeVariants : [pillar.variants[0]!];
      const vCursor = pillarVariantCursor[pair.pIdx]!;
      pillarVariantCursor[pair.pIdx] = vCursor + 1;
      const vIdx = pillarVariantSeqs[pair.pIdx]![vCursor] ?? 0;
      const variant = varPool[vIdx] ?? varPool[0]!;

      // Pick balanced resistances outside weakEl
      const resistantElements: Attribute[] = [];
      if (resPerSlot > 0) {
        const candidates: number[] = [];
        for (let e = 0; e < E; e++) {
          if (e !== pair.eIdx) candidates.push(e);
        }
        candidates.sort((ea, eb) => {
          const totalDiff = resTotalCount[ea]! - resTotalCount[eb]!;
          if (totalDiff !== 0) return totalDiff;
          const pairDiff =
            resPairCount[pair.eIdx]![ea]! - resPairCount[pair.eIdx]![eb]!;
          if (pairDiff !== 0) return pairDiff;
          const tieA = (ea + slotIdx * 3) % E;
          const tieB = (eb + slotIdx * 3) % E;
          return tieA - tieB;
        });
        for (let k = 0; k < resPerSlot && k < candidates.length; k++) {
          const re = candidates[k]!;
          resTotalCount[re]!++;
          resPairCount[pair.eIdx]![re]!++;
          resistantElements.push(elements[re]!);
        }
      }

      const weakBitmask = attributeListToBitmask(weakEl.toLowerCase());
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
        if (trait.everyNSlots <= 1 || slotIdx % trait.everyNSlots === 0) {
          traitCompiledIndices.push(traitCompileIdx[ti]!);
        }
      }

      const pCompIdx =
        variantCompileIndex.get(`${pillar.id}::${variant.id}`) ?? 0;

      slots.push({
        index: slotIdx,
        id: `eg-slot-${r + 1}-${pos + 1}-${weakEl.toLowerCase()}-${pillar.id}`,
        name: `${weakEl} · ${pillar.label}`,
        rotationIndex: r,
        pillarId: pillar.id,
        pillarLabel: pillar.label,
        variantId: variant.id,
        variantLabel: variant.label,
        weakElement: weakEl,
        resistantElements,
        weakIdx,
        resIdx,
        pillarCompiledIndex: pCompIdx,
        traitCompiledIndices,
      });
    }

    rotations.push({
      index: r,
      id: `eg-rot-${r + 1}`,
      name: `Rotation ${r + 1}`,
      slotIndices: rotSlotIndices,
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
    directPillarFns,
    directTraitFns,
    allDirectCompilable,
  };
}

const ACTION_CHAR_KEY_MAP: Readonly<Record<ActionDamageType, keyof CharRuntimeParams>> = {
  basicAttack: 'basicAttack',
  dashAttack: 'dashAttack',
  dodgeCounter: 'dodgeCounter',
  assistFollowup: 'assistFollowup',
  specialAttack: 'specialAttack',
  exSpecialAttack: 'exSpecialAttack',
  chainAttack: 'chainAttack',
  ultimate: 'ultimate',
  anomalyDamage: 'anomalyDamage',
  otherDamage: 'damageFocus',
};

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
  teamIds: [number, number, number];
}

const SHELL_SORT_GAPS = [57, 23, 10, 4, 1] as const;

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
  if (n <= 48) {
    for (let i = 1; i < n; i++) {
      const key = ord[i]!;
      const kv = eff[key]!;
      let j = i - 1;
      while (j >= 0 && eff[ord[j]!]! < kv) {
        ord[j + 1] = ord[j]!;
        j--;
      }
      ord[j + 1] = key;
    }
    return ord;
  }
  for (let g = 0; g < SHELL_SORT_GAPS.length; g++) {
    const gap = SHELL_SORT_GAPS[g]!;
    if (gap >= n) continue;
    for (let i = gap; i < n; i++) {
      const key = ord[i]!;
      const kv = eff[key]!;
      let j = i;
      while (j >= gap) {
        const prev = ord[j - gap]!;
        const pv = eff[prev]!;
        if (pv > kv || (pv === kv && prev < key)) break;
        ord[j] = prev;
        j -= gap;
      }
      ord[j] = key;
    }
  }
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
  skipCharIdx = -1,
  masksFlat?: Uint32Array,
  wordCount = 0
): PoolRotationSolution {
  const lenA = ordA.length;
  const lenB = ordB.length;
  const lenC = ordC.length;
  if (lenA === 0 || lenB === 0 || lenC === 0) {
    return {
      sortScore: 0,
      filledCount: 0,
      slotValues: [0, 0, 0],
      teamIds: [-1, -1, -1],
    };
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
    return {
      sortScore: 0,
      filledCount: 0,
      slotValues: [0, 0, 0],
      teamIds: [-1, -1, -1],
    };
  }

  let bestScore = -1;
  let bestA = 0;
  let bestB = 0;
  let bestC = 0;
  let bestTidA = -1;
  let bestTidB = -1;
  let bestTidC = -1;

  if (masksFlat && wordCount >= 1 && wordCount <= 4) {
    const has1 = wordCount >= 2;
    const has2 = wordCount >= 3;
    const has3 = wordCount === 4;
    const skipBit =
      skipCharIdx >= 0 ? (1 << (skipCharIdx & 31)) >>> 0 : 0;
    const skipW = skipCharIdx >= 0 ? skipCharIdx >>> 5 : -1;
    const skip0 = skipW === 0 ? skipBit : 0;
    const skip1 = skipW === 1 ? skipBit : 0;
    const skip2 = skipW === 2 ? skipBit : 0;
    const skip3 = skipW === 3 ? skipBit : 0;

    for (let ia = 0; ia < lenA; ia++) {
      const pa = ordA[ia]!;
      const va = effA[pa]!;
      if (bestScore >= 0 && score3Slots(va, maxB0, maxC0) <= bestScore + 1e-12) {
        break;
      }
      const tidA = poolTeamIds[pa]!;
      const mOffA = tidA * wordCount;
      const ma0 = masksFlat[mOffA]!;
      const ma1 = has1 ? masksFlat[mOffA + 1]! : 0;
      const ma2 = has2 ? masksFlat[mOffA + 2]! : 0;
      const ma3 = has3 ? masksFlat[mOffA + 3]! : 0;
      if (
        skipCharIdx >= 0 &&
        ((ma0 & skip0) !== 0 ||
          (ma1 & skip1) !== 0 ||
          (ma2 & skip2) !== 0 ||
          (ma3 & skip3) !== 0)
      ) {
        continue;
      }
      const ba0 = ma0 | skip0;
      const ba1 = ma1 | skip1;
      const ba2 = ma2 | skip2;
      const ba3 = ma3 | skip3;

      for (let ib = 0; ib < lenB; ib++) {
        const pb = ordB[ib]!;
        const vb = effB[pb]!;
        if (bestScore >= 0 && score3Slots(va, vb, maxC0) <= bestScore + 1e-12) {
          break;
        }
        const tidB = poolTeamIds[pb]!;
        const mOffB = tidB * wordCount;
        const mb0 = masksFlat[mOffB]!;
        const mb1 = has1 ? masksFlat[mOffB + 1]! : 0;
        const mb2 = has2 ? masksFlat[mOffB + 2]! : 0;
        const mb3 = has3 ? masksFlat[mOffB + 3]! : 0;
        if (
          (ba0 & mb0) !== 0 ||
          (has1 && (ba1 & mb1) !== 0) ||
          (has2 && (ba2 & mb2) !== 0) ||
          (has3 && (ba3 & mb3) !== 0)
        ) {
          continue;
        }
        const u0 = ba0 | mb0;
        const u1 = ba1 | mb1;
        const u2 = ba2 | mb2;
        const u3 = ba3 | mb3;

        for (let ic = 0; ic < lenC; ic++) {
          const pc = ordC[ic]!;
          const vc = effC[pc]!;
          if (bestScore >= 0 && score3Slots(va, vb, vc) <= bestScore + 1e-12) {
            break;
          }
          const tidC = poolTeamIds[pc]!;
          const mOffC = tidC * wordCount;
          if (
            (u0 & masksFlat[mOffC]!) !== 0 ||
            (has1 && (u1 & masksFlat[mOffC + 1]!) !== 0) ||
            (has2 && (u2 & masksFlat[mOffC + 2]!) !== 0) ||
            (has3 && (u3 & masksFlat[mOffC + 3]!) !== 0)
          ) {
            continue;
          }

          const sc = score3Slots(va, vb, vc);
          if (sc > bestScore) {
            bestScore = sc;
            bestA = va;
            bestB = vb;
            bestC = vc;
            bestTidA = tidA;
            bestTidB = tidB;
            bestTidC = tidC;
          }
          break; // ordC is descending, first disjoint team is optimal for (pa, pb)
        }
      }
    }
  } else {
    for (let ia = 0; ia < lenA; ia++) {
      const pa = ordA[ia]!;
      const va = effA[pa]!;
      if (bestScore >= 0 && score3Slots(va, maxB0, maxC0) <= bestScore + 1e-12) {
        break;
      }
      const tidA = poolTeamIds[pa]!;
      const offA = tidA * 3;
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
        const tidB = poolTeamIds[pb]!;
        const offB = tidB * 3;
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
          const tidC = poolTeamIds[pc]!;
          const offC = tidC * 3;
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
            bestTidA = tidA;
            bestTidB = tidB;
            bestTidC = tidC;
          }
          break; // ordC is descending, first disjoint team is optimal for (pa, pb)
        }
      }
    }
  }

  if (bestScore >= 0) {
    return {
      sortScore: bestScore,
      filledCount: 3,
      slotValues: [bestA, bestB, bestC],
      teamIds: [bestTidA, bestTidB, bestTidC],
    };
  }

  // Fallback for < 9 built agents: try best disjoint 2-slot pair
  let best2Score = -1;
  let best2Vals: [number, number, number] = [0, 0, 0];
  let best2Tids: [number, number, number] = [-1, -1, -1];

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
      const tidX = poolTeamIds[px]!;
      const offX = tidX * 3;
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
        const tidY = poolTeamIds[py]!;
        const offY = tidY * 3;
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
        const tids: [number, number, number] = [-1, -1, -1];
        tids[posX] = tidX;
        tids[posY] = tidY;
        best2Tids = tids;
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
      teamIds: best2Tids,
    };
  }

  // Fallback for 3-5 built agents: best single team across the 3 slots
  let best1Score = -1;
  let best1Vals: [number, number, number] = [0, 0, 0];
  let best1Tid = -1;
  const trySingle = (
    eff: Float64Array,
    ord: Int32Array,
    pos: 0 | 1 | 2
  ) => {
    for (let i = 0; i < ord.length; i++) {
      const p = ord[i]!;
      const tid = poolTeamIds[p]!;
      const off = tid * 3;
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
        best1Tid = tid;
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
      teamIds: [best1Tid, -1, -1],
    };
  }

  return {
    sortScore: 0,
    filledCount: 0,
    slotValues: [0, 0, 0],
    teamIds: [-1, -1, -1],
  };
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

export type DirectTripleEvalFn = (
  p0: CharRuntimeParams,
  p1: CharRuntimeParams,
  p2: CharRuntimeParams,
  f0: number,
  f1: number,
  f2: number,
  crowdFactor: number,
  bv0: number,
  bv1: number,
  bv2: number
) => number;

interface DirectPoolEvalContext {
  teamChars: Uint16Array;
  charParams: readonly CharRuntimeParams[];
  customParams?: ReadonlyArray<CharRuntimeParams | undefined> | null;
  engineStrengths: Float64Array;
  poolBaseStrengths?: Float64Array | null;
  damageCrowdingThreshold: number;
  elementalModWeight: number;
}

function evalBuffMaskWithBv(
  p0: CharRuntimeParams,
  p1: CharRuntimeParams,
  p2: CharRuntimeParams,
  bv0: number,
  bv1: number,
  bv2: number,
  attrMask: number
): number {
  if (attrMask === 0) return 0;
  let total = 0;
  const c0 = (attrMask & p0._attrBit) !== 0;
  const c1 = (attrMask & p1._attrBit) !== 0;
  const c2 = (attrMask & p2._attrBit) !== 0;

  if (c0 || (p0._isLumiflux && (c1 || c2))) total += bv0;
  if (c1 || (p1._isLumiflux && (c0 || c2))) total += bv1;
  if (c2 || (p2._isLumiflux && (c0 || c1))) total += bv2;

  return total;
}

function evalNerfMaskWithBv(
  p0: CharRuntimeParams,
  p1: CharRuntimeParams,
  p2: CharRuntimeParams,
  bv0: number,
  bv1: number,
  bv2: number,
  attrMask: number
): number {
  if (attrMask === 0) return 0;
  let total = 0;
  const c0 = (attrMask & p0._attrBit) !== 0;
  const c1 = (attrMask & p1._attrBit) !== 0;
  const c2 = (attrMask & p2._attrBit) !== 0;

  if (c0 && (!p0._isLumiflux || (c1 && c2))) total -= bv0;
  if (c1 && (!p1._isLumiflux || (c0 && c2))) total -= bv1;
  if (c2 && (!p2._isLumiflux || (c0 && c1))) total -= bv2;

  return total;
}

function makeDirectCharGetter(
  key: keyof CharRuntimeParams
): (p: CharRuntimeParams) => number {
  switch (key) {
    case 'atkBenefit':
      return (p) => p.atkBenefit;
    case 'defBenefit':
      return (p) => p.defBenefit;
    case 'hpBenefit':
      return (p) => p.hpBenefit;
    case 'damageBonusBenefit':
      return (p) => p.damageBonusBenefit;
    case 'critRateBenefit':
      return (p) => p.critRateBenefit;
    case 'critDamageBenefit':
      return (p) => p.critDamageBenefit;
    case 'defShredBenefit':
      return (p) => p.defShredBenefit;
    case 'resShredBenefit':
      return (p) => p.resShredBenefit;
    case 'sheerDamage':
      return (p) => p.sheerDamage;
    case 'anomalyDamage':
      return (p) => p.anomalyDamage;
    case 'anomalyBuildup':
      return (p) => p.anomalyBuildup;
    case 'abloomDamage':
      return (p) => p.abloomDamage;
    case 'damageFocus':
      return (p) => p.damageFocus;
    case 'stunBuildup':
      return (p) => p.stunBuildup;
    case 'ultimateFocus':
      return (p) => p.ultimateFocus;
    case 'energyRegenBenefit':
      return (p) => p.energyRegenBenefit;
    case 'lacerationDamageBonusBenefit':
      return (p) => p.lacerationDamageBonusBenefit;
    case 'sharpDamageBonusBenefit':
      return (p) => p.sharpDamageBonusBenefit;
    case 'etherVeilFocus':
      return (p) => p.etherVeilFocus;
    case 'basicAttack':
      return (p) => p.basicAttack;
    case 'dashAttack':
      return (p) => p.dashAttack;
    case 'dodgeCounter':
      return (p) => p.dodgeCounter;
    case 'assistFollowup':
      return (p) => p.assistFollowup;
    case 'specialAttack':
      return (p) => p.specialAttack;
    case 'exSpecialAttack':
      return (p) => p.exSpecialAttack;
    case 'chainAttack':
      return (p) => p.chainAttack;
    case 'ultimate':
      return (p) => p.ultimate;
    case 'support':
      return (p) => p.support;
    case 'stun':
      return (p) => p.stun;
    case 'attack':
      return (p) => p.attack;
    case 'anomaly':
      return (p) => p.anomaly;
    case 'defense':
      return (p) => p.defense;
    case 'rupture':
      return (p) => p.rupture;
    case 'armorer':
      return (p) => p.armorer;
    case 'physical':
      return (p) => p.physical;
    case 'fire':
      return (p) => p.fire;
    case 'ice':
      return (p) => p.ice;
    case 'electric':
      return (p) => p.electric;
    case 'ether':
      return (p) => p.ether;
    case 'wind':
      return (p) => p.wind;
    case 'lumiflux':
      return (p) => p.lumiflux;
    case 'defensiveAssist':
      return (p) => p.defensiveAssist;
    case 'evasiveAssist':
      return (p) => p.evasiveAssist;
    default:
      return (p) => Number(p[key]) || 0;
  }
}

const DIRECT_SPECIALTY_KEY: Readonly<Record<string, keyof CharRuntimeParams>> = {
  Support: 'support',
  Stun: 'stun',
  Attack: 'attack',
  Anomaly: 'anomaly',
  Defense: 'defense',
  Rupture: 'rupture',
  Armorer: 'armorer',
};

const DIRECT_ATTR_KEY: Readonly<Record<string, keyof CharRuntimeParams>> = {
  Physical: 'physical',
  Fire: 'fire',
  Ice: 'ice',
  Electric: 'electric',
  Ether: 'ether',
  Wind: 'wind',
  Lumiflux: 'lumiflux',
};

const DIRECT_ASSIST_KEY: Readonly<Record<string, keyof CharRuntimeParams>> = {
  Defensive: 'defensiveAssist',
  Evasive: 'evasiveAssist',
};

const DIRECT_THRESHOLD_SUM_KEY: Readonly<Record<string, keyof CharRuntimeParams>> = {
  defensiveAssist: 'defensiveAssist',
  evasiveAssist: 'evasiveAssist',
  numSupport: 'support',
  numStun: 'stun',
  numAttack: 'attack',
  numAnomaly: 'anomaly',
  numDefense: 'defense',
  numRupture: 'rupture',
  numArmorer: 'armorer',
  numPhysical: 'physical',
  numFire: 'fire',
  numIce: 'ice',
  numElectric: 'electric',
  numEther: 'ether',
  numWind: 'wind',
  numLumiflux: 'lumiflux',
  etherVeil: 'etherVeilFocus',
};

function computeDirectDisorderFocus(
  p0: CharRuntimeParams,
  p1: CharRuntimeParams,
  p2: CharRuntimeParams
): number {
  const wi =
    p0.windAnomalyBuildup + p1.windAnomalyBuildup + p2.windAnomalyBuildup;
  if (wi >= 2) return 0;
  const ph =
    p0.physicalAnomalyBuildup +
    p1.physicalAnomalyBuildup +
    p2.physicalAnomalyBuildup;
  const he =
    p0.honedEdgeAnomalyBuildup +
    p1.honedEdgeAnomalyBuildup +
    p2.honedEdgeAnomalyBuildup;
  const et =
    p0.etherAnomalyBuildup + p1.etherAnomalyBuildup + p2.etherAnomalyBuildup;
  const ai =
    p0.auricInkAnomalyBuildup +
    p1.auricInkAnomalyBuildup +
    p2.auricInkAnomalyBuildup;
  const fi =
    p0.fireAnomalyBuildup + p1.fireAnomalyBuildup + p2.fireAnomalyBuildup;
  const ic =
    p0.iceAnomalyBuildup + p1.iceAnomalyBuildup + p2.iceAnomalyBuildup;
  const fr =
    p0.frostAnomalyBuildup + p1.frostAnomalyBuildup + p2.frostAnomalyBuildup;
  const el =
    p0.electricAnomalyBuildup +
    p1.electricAnomalyBuildup +
    p2.electricAnomalyBuildup;
  let bSum = 0;
  let nAttr = 0;
  if (ph >= 2) {
    bSum += ph;
    nAttr++;
  }
  if (he >= 2) {
    bSum += he;
    nAttr++;
  }
  if (et >= 2) {
    bSum += et;
    nAttr++;
  }
  if (ai >= 2) {
    bSum += ai;
    nAttr++;
  }
  if (fi >= 2) {
    bSum += fi;
    nAttr++;
  }
  if (ic >= 2) {
    bSum += ic;
    nAttr++;
  }
  if (fr >= 2) {
    bSum += fr;
    nAttr++;
  }
  if (el >= 2) {
    bSum += el;
    nAttr++;
  }
  let disFocus = bSum / 4;
  const nPol = p0._polarDisorder + p1._polarDisorder + p2._polarDisorder;
  if (disFocus < 1 || nAttr <= 1) disFocus *= 0.25 * nPol;
  else disFocus += 0.25 * nPol;
  return disFocus;
}

function makeDirectUptimeGetter(
  source: UptimeSource,
  durationSec: number
): (
  p0: CharRuntimeParams,
  p1: CharRuntimeParams,
  p2: CharRuntimeParams
) => number {
  const dur = Number(formatCalibratedNumber(durationSec));
  switch (source) {
    case 'anomaly':
      return (p0, p1, p2) => {
        const ph =
          p0.physicalAnomalyBuildup +
          p1.physicalAnomalyBuildup +
          p2.physicalAnomalyBuildup;
        const he =
          p0.honedEdgeAnomalyBuildup +
          p1.honedEdgeAnomalyBuildup +
          p2.honedEdgeAnomalyBuildup;
        const et =
          p0.etherAnomalyBuildup +
          p1.etherAnomalyBuildup +
          p2.etherAnomalyBuildup;
        const ai =
          p0.auricInkAnomalyBuildup +
          p1.auricInkAnomalyBuildup +
          p2.auricInkAnomalyBuildup;
        const fi =
          p0.fireAnomalyBuildup + p1.fireAnomalyBuildup + p2.fireAnomalyBuildup;
        const ic =
          p0.iceAnomalyBuildup + p1.iceAnomalyBuildup + p2.iceAnomalyBuildup;
        const fr =
          p0.frostAnomalyBuildup +
          p1.frostAnomalyBuildup +
          p2.frostAnomalyBuildup;
        const el =
          p0.electricAnomalyBuildup +
          p1.electricAnomalyBuildup +
          p2.electricAnomalyBuildup;
        const wi =
          p0.windAnomalyBuildup + p1.windAnomalyBuildup + p2.windAnomalyBuildup;
        const lu =
          p0.lumifluxAnomalyBuildup +
          p1.lumifluxAnomalyBuildup +
          p2.lumifluxAnomalyBuildup;
        const tot =
          (ph >= 2 ? ph : 0) +
          (he >= 2 ? he : 0) +
          (et >= 2 ? et : 0) +
          (ai >= 2 ? ai : 0) +
          (fi >= 2 ? fi : 0) +
          (ic >= 2 ? ic : 0) +
          (fr >= 2 ? fr : 0) +
          (el >= 2 ? el : 0) +
          (wi >= 2 ? wi : 0) +
          (lu >= 2 ? lu : 0);
        const u = (tot * dur) / 60;
        return u < 1 ? u : 1;
      };
    case 'perAttributeAnomaly':
      return (p0, p1, p2) => {
        let m0 = 0;
        let m1 = 0;
        let m2 = 0;
        const push = (v: number) => {
          if (v > m0) {
            m2 = m1;
            m1 = m0;
            m0 = v;
          } else if (v > m1) {
            m2 = m1;
            m1 = v;
          } else if (v > m2) {
            m2 = v;
          }
        };
        push(
          p0.physicalAnomalyBuildup +
            p1.physicalAnomalyBuildup +
            p2.physicalAnomalyBuildup
        );
        push(
          p0.honedEdgeAnomalyBuildup +
            p1.honedEdgeAnomalyBuildup +
            p2.honedEdgeAnomalyBuildup
        );
        push(
          p0.etherAnomalyBuildup +
            p1.etherAnomalyBuildup +
            p2.etherAnomalyBuildup
        );
        push(
          p0.auricInkAnomalyBuildup +
            p1.auricInkAnomalyBuildup +
            p2.auricInkAnomalyBuildup
        );
        push(
          p0.fireAnomalyBuildup + p1.fireAnomalyBuildup + p2.fireAnomalyBuildup
        );
        push(
          p0.iceAnomalyBuildup + p1.iceAnomalyBuildup + p2.iceAnomalyBuildup
        );
        push(
          p0.frostAnomalyBuildup +
            p1.frostAnomalyBuildup +
            p2.frostAnomalyBuildup
        );
        push(
          p0.electricAnomalyBuildup +
            p1.electricAnomalyBuildup +
            p2.electricAnomalyBuildup
        );
        push(
          p0.windAnomalyBuildup + p1.windAnomalyBuildup + p2.windAnomalyBuildup
        );
        const k = dur / 60;
        const u0 = m0 * k < 1 ? m0 * k : 1;
        const u1 = m1 * k < 1 ? m1 * k : 1;
        const u2 = m2 * k < 1 ? m2 * k : 1;
        return u0 + u1 + u2;
      };
    case 'disorder':
      return (p0, p1, p2) => {
        const u = (computeDirectDisorderFocus(p0, p1, p2) * dur) / 15;
        return u < 1 ? u : 1;
      };
    case 'exSpecial':
      return (p0, p1, p2) => {
        const u =
          ((p0.exSpecialFocus + p1.exSpecialFocus + p2.exSpecialFocus) * dur) /
          10;
        return u < 1 ? u : 1;
      };
    case 'ultimate':
      return (p0, p1, p2) => {
        const u =
          ((p0.ultimateFocus + p1.ultimateFocus + p2.ultimateFocus) * dur) / 60;
        return u < 1 ? u : 1;
      };
    case 'stun':
      return (p0, p1, p2) => {
        const st =
          p0.stunBuildup +
          p1.stunBuildup +
          p2.stunBuildup +
          p0.stunExtension +
          p1.stunExtension +
          p2.stunExtension;
        const u = (st * dur) / 60;
        return u < 1 ? u : 1;
      };
    case 'chain':
      return (p0, p1, p2) => {
        const st =
          p0.stunBuildup +
          p1.stunBuildup +
          p2.stunBuildup +
          p0.stunExtension +
          p1.stunExtension +
          p2.stunExtension;
        const ce =
          p0.chainEnablement + p1.chainEnablement + p2.chainEnablement;
        const cf = p0.chainFocus + p1.chainFocus + p2.chainFocus;
        const u = (st * dur) / 60 + (ce * dur) / 30 + (cf * dur) / 30;
        return u < 1 ? u : 1;
      };
    case 'abloom':
      return (p0, p1, p2) => {
        const u =
          ((p0.abloomFocus + p1.abloomFocus + p2.abloomFocus) * dur) / 15;
        return u < 1 ? u : 1;
      };
    case 'contamination':
      return (p0, p1, p2) => {
        const u =
          ((p0.windAnomalyBuildup +
            p1.windAnomalyBuildup +
            p2.windAnomalyBuildup) *
            dur) /
          60;
        return u < 1 ? u : 1;
      };
  }
}

function tryCompileDirectTripleBlock(
  block: EffectBlock,
  calibrationOverrides?: CalibrationOverrides,
  selfCharacterName?: string
): DirectTripleEvalFn | null {
  if (block.enabled === false) {
    return () => 0;
  }

  switch (block.type) {
    case 'flat': {
      const value = Number.isFinite(block.value) ? block.value : 0;
      return () => value;
    }
    case 'elementMod': {
      if (block.weak.length === 0 && block.resistant.length === 0) {
        return () => 0;
      }
      const weakStr = block.weak.map((a) => a.toLowerCase()).join(', ');
      const resStr = block.resistant.map((a) => a.toLowerCase()).join(', ');
      const weakMask = weakStr ? attributeListToBitmask(weakStr) : 0;
      const resMask = resStr ? attributeListToBitmask(resStr) : 0;
      const resDmgPct = block.resistantDmgPct ?? 20;
      return (p0, p1, p2, f0, f1, f2, _cf, bv0, bv1, bv2) => {
        const weakScore =
          weakMask !== 0
            ? evalBuffMaskWithBv(p0, p1, p2, bv0, bv1, bv2, weakMask)
            : 0;
        if (resMask === 0) return weakScore;
        let nv0 = bv0;
        let nv1 = bv1;
        let nv2 = bv2;
        if (resDmgPct !== 20) {
          const mult = resDmgPct / 20 - 1;
          nv0 =
            resDmgPct === 40 && f0 >= 1
              ? p0._nerf40Val
              : bv0 + (p0._nerf40Val - p0._buffVal) * f0 * mult;
          nv1 =
            resDmgPct === 40 && f1 >= 1
              ? p1._nerf40Val
              : bv1 + (p1._nerf40Val - p1._buffVal) * f1 * mult;
          nv2 =
            resDmgPct === 40 && f2 >= 1
              ? p2._nerf40Val
              : bv2 + (p2._nerf40Val - p2._buffVal) * f2 * mult;
        }
        return weakScore + evalNerfMaskWithBv(p0, p1, p2, nv0, nv1, nv2, resMask);
      };
    }
    case 'formula': {
      const expr = (block.expression ?? '').trim();
      if (!expr || expr === '0') return () => 0;

      const mDis = /^DisorderFocus\s*\*\s*([0-9.]+)$/.exec(expr);
      if (mDis) {
        const mult = Number(mDis[1]);
        if (!Number.isFinite(mult)) return null;
        return (p0, p1, p2) => computeDirectDisorderFocus(p0, p1, p2) * mult;
      }

      if (
        expr ===
        '[0, 0, 0.05, 0.35][NumAnomaly] * TotalAnomalyDamage + [0, 0, 0.05, 0.20][NumAnomaly] * TotalAnomalyBuildup'
      ) {
        return (p0, p1, p2, f0, f1, f2) => {
          const nAnom = p0.anomaly + p1.anomaly + p2.anomaly;
          const tMultD = nAnom === 3 ? 0.35 : nAnom === 2 ? 0.05 : 0;
          const tMultB = nAnom === 3 ? 0.2 : nAnom === 2 ? 0.05 : 0;
          const anomDmg =
            p0.anomalyDamage * f0 +
            p1.anomalyDamage * f1 +
            p2.anomalyDamage * f2;
          const anomBuild =
            p0.anomalyBuildup + p1.anomalyBuildup + p2.anomalyBuildup;
          return tMultD * anomDmg + tMultB * anomBuild;
        };
      }

      const mTag = /^Tags\.includes\('([^']+)'\)\s*\*\s*([0-9.]+)$/.exec(expr);
      if (mTag) {
        const needle = mTag[1]!;
        const mult = Number(mTag[2]);
        if (!Number.isFinite(mult)) return null;
        return (p0, p1, p2) =>
          p0.tags.includes(needle) ||
          p1.tags.includes(needle) ||
          p2.tags.includes(needle)
            ? mult
            : 0;
      }

      return null;
    }
    case 'statEffect': {
      if (block.additionalBonuses && block.additionalBonuses.length > 0) {
        const baseBlock: StatEffectBlock = {
          ...block,
          additionalBonuses: undefined,
        };
        return tryCompileDirectTripleBlockList(
          [
            baseBlock,
            ...block.additionalBonuses.map((bonus) => ({
              ...baseBlock,
              stat: bonus.stat,
              amount: bonus.amount,
              scope: bonus.scope ?? block.scope,
              filter: bonus.filter !== undefined ? bonus.filter : block.filter,
            })),
          ],
          calibrationOverrides,
          selfCharacterName
        );
      }

      if (block.stat === 'stunDmgMultPct' || block.stat === 'flatDazePct') {
        return null;
      }

      const calVal = Number(
        formatCalibratedNumber(
          calibrateStatAmount(block.stat, block.amount, calibrationOverrides)
        )
      );
      if (!Number.isFinite(calVal) || calVal === 0) {
        return () => 0;
      }

      let trigFn:
        | ((
            p0: CharRuntimeParams,
            p1: CharRuntimeParams,
            p2: CharRuntimeParams
          ) => number)
        | null = null;
      const trig = block.trigger;
      if (trig && trig.kind !== 'always') {
        if (trig.kind === 'uptime') {
          if (trig.perAgent) return null;
          const baseFn = makeDirectUptimeGetter(trig.source, trig.durationSec);
          const extraFns =
            trig.additionalSources && trig.additionalSources.length > 0
              ? trig.additionalSources.map((s) =>
                  makeDirectUptimeGetter(s.source, s.durationSec)
                )
              : null;
          const hasStacks = trig.stacks !== undefined && trig.stacks !== 1;
          const stacks = hasStacks
            ? Number(formatCalibratedNumber(trig.stacks!))
            : 1;
          if (!extraFns) {
            trigFn = hasStacks
              ? (p0, p1, p2) => baseFn(p0, p1, p2) * stacks
              : baseFn;
          } else {
            trigFn = (p0, p1, p2) => {
              let u = baseFn(p0, p1, p2);
              for (let i = 0; i < extraFns.length; i++) {
                u += extraFns[i]!(p0, p1, p2);
              }
              const clamped = u < 1 ? u : 1;
              return hasStacks ? clamped * stacks : clamped;
            };
          }
        } else if (trig.kind === 'stunWindow') {
          const recMult = trig.includeRecoveryReductionBonus ? 0.11 : 0.1;
          const rawDur = !trig.outsideWindow ? trig.windowDurationSec : undefined;
          const hasCustomDur =
            typeof rawDur === 'number' &&
            Number.isFinite(rawDur) &&
            rawDur > 0 &&
            rawDur !== 12;
          if (hasCustomDur) {
            const durRatio = Number(formatCalibratedNumber(rawDur / 12));
            trigFn = (p0, p1, p2) =>
              ((p0.stunBuildup + p1.stunBuildup + p2.stunBuildup) * durRatio +
                (p0.stunExtension + p1.stunExtension + p2.stunExtension)) *
              recMult;
          } else {
            trigFn = (p0, p1, p2) =>
              (p0.stunBuildup +
                p1.stunBuildup +
                p2.stunBuildup +
                p0.stunExtension +
                p1.stunExtension +
                p2.stunExtension) *
              recMult;
          }
        } else if (trig.kind === 'squadThreshold') {
          const threshVal = Number(formatCalibratedNumber(trig.value));
          const op: string = trig.op;
          let readMetric:
            | ((
                p0: CharRuntimeParams,
                p1: CharRuntimeParams,
                p2: CharRuntimeParams
              ) => number)
            | null = null;
          if (trig.metric === 'hasAftershock') {
            readMetric = (p0, p1, p2) =>
              p0.aftershockFocus + p1.aftershockFocus + p2.aftershockFocus > 0
                ? 1
                : 0;
          } else if (trig.metric === 'hasAttributeAnomaly') {
            readMetric = (p0, p1, p2) =>
              p0.physicalAnomalyBuildup +
                p1.physicalAnomalyBuildup +
                p2.physicalAnomalyBuildup >=
                2 ||
              p0.honedEdgeAnomalyBuildup +
                p1.honedEdgeAnomalyBuildup +
                p2.honedEdgeAnomalyBuildup >=
                2 ||
              p0.etherAnomalyBuildup +
                p1.etherAnomalyBuildup +
                p2.etherAnomalyBuildup >=
                2 ||
              p0.auricInkAnomalyBuildup +
                p1.auricInkAnomalyBuildup +
                p2.auricInkAnomalyBuildup >=
                2 ||
              p0.fireAnomalyBuildup +
                p1.fireAnomalyBuildup +
                p2.fireAnomalyBuildup >=
                2 ||
              p0.iceAnomalyBuildup +
                p1.iceAnomalyBuildup +
                p2.iceAnomalyBuildup >=
                2 ||
              p0.frostAnomalyBuildup +
                p1.frostAnomalyBuildup +
                p2.frostAnomalyBuildup >=
                2 ||
              p0.electricAnomalyBuildup +
                p1.electricAnomalyBuildup +
                p2.electricAnomalyBuildup >=
                2 ||
              p0.windAnomalyBuildup +
                p1.windAnomalyBuildup +
                p2.windAnomalyBuildup >=
                2 ||
              p0.lumifluxAnomalyBuildup +
                p1.lumifluxAnomalyBuildup +
                p2.lumifluxAnomalyBuildup >=
                2
                ? 1
                : 0;
          } else {
            const metricKey = DIRECT_THRESHOLD_SUM_KEY[trig.metric];
            if (!metricKey) return null;
            const getMetricField = makeDirectCharGetter(metricKey);
            readMetric = (p0, p1, p2) =>
              getMetricField(p0) + getMetricField(p1) + getMetricField(p2);
          }

          if (op === '>=') {
            trigFn = (p0, p1, p2) =>
              readMetric!(p0, p1, p2) >= threshVal ? 1 : 0;
          } else if (op === '>') {
            trigFn = (p0, p1, p2) =>
              readMetric!(p0, p1, p2) > threshVal ? 1 : 0;
          } else if (op === '<=') {
            trigFn = (p0, p1, p2) =>
              readMetric!(p0, p1, p2) <= threshVal ? 1 : 0;
          } else if (op === '<') {
            trigFn = (p0, p1, p2) =>
              readMetric!(p0, p1, p2) < threshVal ? 1 : 0;
          } else if (op === '==') {
            trigFn = (p0, p1, p2) =>
              readMetric!(p0, p1, p2) === threshVal ? 1 : 0;
          } else {
            return null;
          }
        } else if (trig.kind === 'squadCountTable') {
          const specKey = DIRECT_SPECIALTY_KEY[trig.specialty];
          if (!specKey) return null;
          const getSpecCount = makeDirectCharGetter(specKey);
          const table = trig.values.map((v) =>
            Number(formatCalibratedNumber(v))
          );
          trigFn = (p0, p1, p2) => {
            const idx =
              getSpecCount(p0) + getSpecCount(p1) + getSpecCount(p2);
            return idx >= 0 && idx < table.length ? (table[idx] ?? 0) : 0;
          };
        } else if (trig.kind === 'squadTag') {
          const needle = trig.tag;
          trigFn = (p0, p1, p2) =>
            p0.tags.includes(needle) ||
            p1.tags.includes(needle) ||
            p2.tags.includes(needle)
              ? 1
              : 0;
        } else {
          return null;
        }
      }

      if (block.stat === 'stunRecoveryReductionPct') {
        return (p0, p1, p2) => {
          const t = trigFn ? trigFn(p0, p1, p2) : 1;
          if (t === 0) return 0;
          const stunUptime =
            p0.stunBuildup +
            p1.stunBuildup +
            p2.stunBuildup +
            p0.stunExtension +
            p1.stunExtension +
            p2.stunExtension;
          const v = t * stunUptime * calVal;
          return Number.isFinite(v) ? v : 0;
        };
      }

      const filter = block.filter;
      const hasActions = Boolean(filter?.actions?.length);
      const hasFilter =
        Boolean(filter?.specialties?.length) ||
        Boolean(filter?.attributes?.length) ||
        hasActions ||
        Boolean(filter?.tags?.length) ||
        Boolean(filter?.assistTypes?.length);

      if (block.stat === 'flatScore') {
        if (block.scope === 'team' && !hasFilter) {
          return trigFn
            ? (p0, p1, p2) => {
                const v = trigFn(p0, p1, p2) * calVal;
                return Number.isFinite(v) ? v : 0;
              }
            : () => calVal;
        }
        if (
          !(
            block.scope === 'perMatchingAgent' ||
            block.scope === 'bestMatchingAgent' ||
            block.scope === 'fieldTimeDistributed' ||
            block.scope === 'self'
          ) ||
          hasActions
        ) {
          return null;
        }
      }

      const isFlatPerChar = block.stat === 'flatScore';
      const spec = STAT_CALIBRATIONS[block.stat];
      if (!isFlatPerChar && (!spec || !spec.perCharVar)) return null;
      const getPerChar = spec?.perCharVar
        ? makeDirectCharGetter(spec.perCharVar as keyof CharRuntimeParams)
        : null;
      const crowdedByDamage = !isFlatPerChar && spec.crowdedByDamage;

      if (block.scope === 'team' && !hasFilter && getPerChar) {
        return (p0, p1, p2, f0, f1, f2) => {
          const t = trigFn ? trigFn(p0, p1, p2) : 1;
          if (t === 0) return 0;
          const s0 = getPerChar(p0) * (crowdedByDamage ? f0 : 1);
          const s1 = getPerChar(p1) * (crowdedByDamage ? f1 : 1);
          const s2 = getPerChar(p2) * (crowdedByDamage ? f2 : 1);
          const v = t * (s0 + s1 + s2) * calVal;
          return Number.isFinite(v) ? v : 0;
        };
      }

      if (
        block.scope === 'perMatchingAgent' ||
        block.scope === 'bestMatchingAgent' ||
        block.scope === 'fieldTimeDistributed' ||
        block.scope === 'self'
      ) {
        if (block.scope === 'self' && !selfCharacterName) return null;
        const selfName =
          block.scope === 'self' ? selfCharacterName : undefined;

        const actionGetters = hasActions
          ? filter!.actions!.map((a) =>
              makeDirectCharGetter(ACTION_CHAR_KEY_MAP[a]!)
            )
          : null;
        const isActionDmgOnly = block.stat === 'dmgBonusPct';
        const readCoreVal = isFlatPerChar
          ? () => 1
          : actionGetters
            ? actionGetters.length === 1
              ? isActionDmgOnly
                ? (p: CharRuntimeParams, f: number) => actionGetters[0]!(p) * f
                : (p: CharRuntimeParams, f: number) =>
                    actionGetters[0]!(p) *
                    f *
                    getPerChar!(p) *
                    (crowdedByDamage ? f : 1)
              : isActionDmgOnly
                ? (p: CharRuntimeParams, f: number) => {
                    let s = 0;
                    for (let i = 0; i < actionGetters.length; i++) {
                      s += actionGetters[i]!(p);
                    }
                    return s * f;
                  }
                : (p: CharRuntimeParams, f: number) => {
                    let s = 0;
                    for (let i = 0; i < actionGetters.length; i++) {
                      s += actionGetters[i]!(p);
                    }
                    return (
                      s *
                      f *
                      getPerChar!(p) *
                      (crowdedByDamage ? f : 1)
                    );
                  }
            : (p: CharRuntimeParams, f: number) =>
                getPerChar!(p) * (crowdedByDamage ? f : 1);

        const specGetters = filter?.specialties?.length
          ? filter.specialties.map((s) =>
              makeDirectCharGetter(DIRECT_SPECIALTY_KEY[s]!)
            )
          : null;
        const attrGetters = filter?.attributes?.length
          ? filter.attributes.map((a) =>
              makeDirectCharGetter(DIRECT_ATTR_KEY[a]!)
            )
          : null;
        const assistGetters = filter?.assistTypes?.length
          ? filter.assistTypes.map((a) =>
              makeDirectCharGetter(DIRECT_ASSIST_KEY[a]!)
            )
          : null;
        const tagNeedles = filter?.tags?.length ? filter.tags.slice() : null;

        const matchChar = (p: CharRuntimeParams): number => {
          if (selfName && p.name !== selfName) return 0;
          let mult = 1;
          if (specGetters) {
            let sSum = 0;
            if (specGetters.length === 1) {
              sSum = specGetters[0]!(p);
            } else {
              for (let i = 0; i < specGetters.length; i++) {
                sSum += specGetters[i]!(p);
              }
            }
            if (sSum === 0) return 0;
            mult *= sSum;
          }
          if (attrGetters) {
            let aSum = 0;
            if (attrGetters.length === 1) {
              aSum = attrGetters[0]!(p);
            } else {
              for (let i = 0; i < attrGetters.length; i++) {
                aSum += attrGetters[i]!(p);
              }
            }
            if (aSum === 0) return 0;
            mult *= aSum;
          }
          if (assistGetters) {
            let ok = false;
            for (let i = 0; i < assistGetters.length; i++) {
              if (assistGetters[i]!(p) !== 0) {
                ok = true;
                break;
              }
            }
            if (!ok) return 0;
          }
          if (tagNeedles) {
            let ok = false;
            const pTags = p.tags;
            for (let i = 0; i < tagNeedles.length; i++) {
              if (pTags.includes(tagNeedles[i]!)) {
                ok = true;
                break;
              }
            }
            if (!ok) return 0;
          }
          return mult;
        };

        const isBest = block.scope === 'bestMatchingAgent';
        const isFtd = block.scope === 'fieldTimeDistributed';

        return (p0, p1, p2, f0, f1, f2, crowdFactor) => {
          const t = trigFn ? trigFn(p0, p1, p2) : 1;
          if (t === 0) return 0;
          const m0 = matchChar(p0);
          const m1 = matchChar(p1);
          const m2 = matchChar(p2);
          const r0 = m0 === 0 ? 0 : readCoreVal(p0, f0);
          const r1 = m1 === 0 ? 0 : readCoreVal(p1, f1);
          const r2 = m2 === 0 ? 0 : readCoreVal(p2, f2);
          const s0 = m0 * r0 * calVal;
          const s1 = m1 * r1 * calVal;
          const s2 = m2 * r2 * calVal;

          let core: number;
          if (isBest) {
            core = Math.max(s0, s1, s2);
          } else {
            const sum = s0 + s1 + s2;
            if (isFtd) {
              if (sum === 0) return 0;
              const ftSum =
                (m0 !== 0 && (isFlatPerChar || r0 > 0)
                  ? m0 * Math.max(0, p0.fieldTime)
                  : 0) +
                (m1 !== 0 && (isFlatPerChar || r1 > 0)
                  ? m1 * Math.max(0, p1.fieldTime)
                  : 0) +
                (m2 !== 0 && (isFlatPerChar || r2 > 0)
                  ? m2 * Math.max(0, p2.fieldTime)
                  : 0);
              const ftRatio = Math.max(2, ftSum) / 2;
              const div = crowdedByDamage
                ? Math.max(1, ftRatio * crowdFactor)
                : ftRatio;
              core = sum / div;
            } else {
              core = sum;
            }
          }
          const res = t * core;
          return Number.isFinite(res) ? res : 0;
        };
      }

      return null;
    }
  }
}

export function tryCompileDirectTripleBlockList(
  blocks: readonly EffectBlock[],
  calibrationOverrides?: CalibrationOverrides,
  selfCharacterName?: string
): DirectTripleEvalFn | null {
  const active = blocks.filter((b) => b.enabled !== false);
  if (active.length === 0) return () => 0;
  const fns: DirectTripleEvalFn[] = [];
  for (let i = 0; i < active.length; i++) {
    const fn = tryCompileDirectTripleBlock(
      active[i]!,
      calibrationOverrides,
      selfCharacterName
    );
    if (!fn) return null;
    fns.push(fn);
  }
  if (fns.length === 1) {
    return fns[0]!;
  }
  return (p0, p1, p2, f0, f1, f2, cf, bv0, bv1, bv2) => {
    let sum = 0;
    for (let i = 0; i < fns.length; i++) {
      sum += fns[i]!(p0, p1, p2, f0, f1, f2, cf, bv0, bv1, bv2);
    }
    return sum;
  };
}

function buildPoolSlotData(
  gauntlet: AccountBenchmarkGauntlet,
  teamIds: Int32Array,
  getTeamAndBaseStrength: (
    poolIdx: number,
    tid: number
  ) => { team: TeamInstance; baseStrength: number },
  buildSorted: boolean,
  directCtx?: DirectPoolEvalContext
): CompiledPoolSlotData {
  const n = teamIds.length;
  const baseStrengths = new Float64Array(n);
  const weakByMask = gauntlet.uniqueWeakBitmasks.map(() => new Float64Array(n));
  const resByMask = gauntlet.uniqueResBitmasks.map(() => new Float64Array(n));
  const pillarByIdx = gauntlet.compiledPillarFns.map(() => new Float64Array(n));
  const traitByIdx = gauntlet.compiledTraitFns.map(() => new Float64Array(n));
  const canUseDirect = Boolean(directCtx && gauntlet.allDirectCompilable);
  const resDmgPct = gauntlet.config.resistantDmgPct === 20 ? 20 : 40;

  for (let p = 0; p < n; p++) {
    const tid = teamIds[p]!;
    if (canUseDirect) {
      const dc = directCtx!;
      const off = tid * 3;
      const c0 = dc.teamChars[off]!;
      const c1 = dc.teamChars[off + 1]!;
      const c2 = dc.teamChars[off + 2]!;
      const custom = dc.customParams;
      const hasCustom = Boolean(
        custom && (custom[c0] || custom[c1] || custom[c2])
      );
      const p0 = (hasCustom ? custom![c0] : undefined) ?? dc.charParams[c0]!;
      const p1 = (hasCustom ? custom![c1] : undefined) ?? dc.charParams[c1]!;
      const p2 = (hasCustom ? custom![c2] : undefined) ?? dc.charParams[c2]!;

      if (
        !p0._isDynamicChar &&
        !p1._isDynamicChar &&
        !p2._isDynamicChar &&
        (!hasCustom || dc.poolBaseStrengths != null)
      ) {
        baseStrengths[p] = dc.poolBaseStrengths
          ? dc.poolBaseStrengths[p]!
          : dc.engineStrengths[tid]!;
        const rawOnField =
          p0.onFieldDamage + p1.onFieldDamage + p2.onFieldDamage;
        const crowdFactor =
          rawOnField > dc.damageCrowdingThreshold
            ? dc.damageCrowdingThreshold / rawOnField
            : 1;
        const f0 = crowdFactor < 1 && p0.onFieldDamage > 0 ? crowdFactor : 1;
        const f1 = crowdFactor < 1 && p1.onFieldDamage > 0 ? crowdFactor : 1;
        const f2 = crowdFactor < 1 && p2.onFieldDamage > 0 ? crowdFactor : 1;
        const bv0 =
          f0 < 1
            ? (p0.damageFocus * f0 + p0.stunBuildup + p0.anomalyBuildup) *
              dc.elementalModWeight
            : p0._buffVal;
        const bv1 =
          f1 < 1
            ? (p1.damageFocus * f1 + p1.stunBuildup + p1.anomalyBuildup) *
              dc.elementalModWeight
            : p1._buffVal;
        const bv2 =
          f2 < 1
            ? (p2.damageFocus * f2 + p2.stunBuildup + p2.anomalyBuildup) *
              dc.elementalModWeight
            : p2._buffVal;
        const nv0 =
          resDmgPct === 40
            ? f0 < 1
              ? bv0 + (p0._nerf40Val - p0._buffVal) * f0
              : p0._nerf40Val
            : bv0;
        const nv1 =
          resDmgPct === 40
            ? f1 < 1
              ? bv1 + (p1._nerf40Val - p1._buffVal) * f1
              : p1._nerf40Val
            : bv1;
        const nv2 =
          resDmgPct === 40
            ? f2 < 1
              ? bv2 + (p2._nerf40Val - p2._buffVal) * f2
              : p2._nerf40Val
            : bv2;

        for (let w = 0; w < gauntlet.uniqueWeakBitmasks.length; w++) {
          weakByMask[w]![p] = evalBuffMaskWithBv(
            p0,
            p1,
            p2,
            bv0,
            bv1,
            bv2,
            gauntlet.uniqueWeakBitmasks[w]!
          );
        }
        for (let r = 0; r < gauntlet.uniqueResBitmasks.length; r++) {
          resByMask[r]![p] = evalNerfMaskWithBv(
            p0,
            p1,
            p2,
            nv0,
            nv1,
            nv2,
            gauntlet.uniqueResBitmasks[r]!
          );
        }
        for (let pi = 0; pi < gauntlet.directPillarFns.length; pi++) {
          pillarByIdx[pi]![p] = gauntlet.directPillarFns[pi]!(
            p0,
            p1,
            p2,
            f0,
            f1,
            f2,
            crowdFactor,
            bv0,
            bv1,
            bv2
          );
        }
        for (let ti = 0; ti < gauntlet.directTraitFns.length; ti++) {
          traitByIdx[ti]![p] = gauntlet.directTraitFns[ti]!(
            p0,
            p1,
            p2,
            f0,
            f1,
            f2,
            crowdFactor,
            bv0,
            bv1,
            bv2
          );
        }
        continue;
      }
    }

    const { team, baseStrength } = getTeamAndBaseStrength(p, tid);
    baseStrengths[p] = baseStrength;

    for (let w = 0; w < gauntlet.uniqueWeakBitmasks.length; w++) {
      weakByMask[w]![p] = team.evalBuffMask(gauntlet.uniqueWeakBitmasks[w]!);
    }
    for (let r = 0; r < gauntlet.uniqueResBitmasks.length; r++) {
      resByMask[r]![p] = team.evalNerfMask(
        gauntlet.uniqueResBitmasks[r]!,
        resDmgPct
      );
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

const charFingerprintCache = new WeakMap<Character, string>();

function getCharFingerprint(ch: Character): string {
  let cached = charFingerprintCache.get(ch);
  if (cached !== undefined) return cached;
  cached = JSON.stringify(ch, (key, val) =>
    key === 'description' || key === 'notes' || key === 'summary'
      ? undefined
      : val
  );
  charFingerprintCache.set(ch, cached);
  return cached;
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
  const poolParts = new Array<string>(pool.length);
  for (let i = 0; i < pool.length; i++) {
    poolParts[i] = getCharFingerprint(pool[i]!);
  }
  const restRaw = JSON.stringify(
    {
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
  const raw = `[${poolParts.join(',')}]|${restRaw}`;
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
  const benchEngineOverrides = engine.getEngineOverrides();
  const benchCrowdingThreshold = resolveEngineConstant(
    'damageCrowdingThreshold',
    benchEngineOverrides
  );
  const benchElementalWeight = resolveEngineConstant(
    'elementalModWeight',
    benchEngineOverrides
  );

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
    true,
    gauntlet.allDirectCompilable
      ? {
          teamChars,
          charParams: engine.getCharParams(),
          customParams: hasAnyOverride ? m0w0CustomParams : null,
          engineStrengths: baseStrengths,
          poolBaseStrengths: null,
          damageCrowdingThreshold: benchCrowdingThreshold,
          elementalModWeight: benchElementalWeight,
        }
      : undefined
  );

  const rotCount = gauntlet.rotations.length;
  const benchRotSortScores = new Float64Array(rotCount);
  const benchSlotAssigned = new Float64Array(gauntlet.slots.length);
  const masksFlat = engine.getTeamMasksFlat();
  const wordCount = engine.getWordCount();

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
      pool.teamIds,
      -1,
      masksFlat,
      wordCount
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
      if (gauntlet.slots[s]!.weakElement === el) {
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

export interface AccountStrengthDuoCandidateInput {
  charIdx: number;
  pullCost: number;
  targetInvestment: ResolvedAgentInvestment;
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
  evaluateSynergyDuos: (
    candidates: readonly AccountStrengthDuoCandidateInput[]
  ) => SynergyDuoRecommendation[];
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
  const advisorCharParams = engine.getCharParams();
  const advisorEngineOverrides = engine.getEngineOverrides();
  const advisorCrowdingThreshold = resolveEngineConstant(
    'damageCrowdingThreshold',
    advisorEngineOverrides
  );
  const advisorElementalWeight = resolveEngineConstant(
    'elementalModWeight',
    advisorEngineOverrides
  );
  const builtMask = engine.getBuiltMask();
  const masksFlat = engine.getTeamMasksFlat();
  const wordCount = engine.getWordCount();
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
    true,
    gauntlet.allDirectCompilable
      ? {
          teamChars,
          charParams: advisorCharParams,
          engineStrengths: baseStrengths,
          damageCrowdingThreshold: advisorCrowdingThreshold,
          elementalModWeight: advisorElementalWeight,
        }
      : undefined
  );

  const slotCount = gauntlet.slots.length;
  const rotCount = gauntlet.rotations.length;
  const baseRotSortScores = new Float64Array(rotCount);
  const baseRotFilledCounts = new Int32Array(rotCount);
  const baseRotTeamIds = new Int32Array(rotCount * 3).fill(-1);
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
      basePool.teamIds,
      -1,
      masksFlat,
      wordCount
    );
    baseRotSortScores[r] = sol.sortScore;
    baseRotFilledCounts[r] = sol.filledCount;
    const tOff = r * 3;
    baseRotTeamIds[tOff] = sol.teamIds[0];
    baseRotTeamIds[tOff + 1] = sol.teamIds[1];
    baseRotTeamIds[tOff + 2] = sol.teamIds[2];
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

  const baseRotUtilities = new Float64Array(rotCount);
  for (let r = 0; r < rotCount; r++) {
    baseRotUtilities[r] = roundToCent(
      anchoredAccountUtility(
        baseRotSortScores[r]!,
        bench.benchRotSortScores[r]!,
        gauntlet.config.benchmarkSpan,
        gauntlet.config.overkillSlope
      ) * 100
    );
  }

  // Precompute element & pillar cell metadata for fast per-option delta attribution
  const zeroElementDeltas: Record<string, number> = {};
  const elementCellSpecs = gauntlet.elements.map((el, idx) => {
    const slotIds: number[] = [];
    let sumBench = 0;
    for (let s = 0; s < slotCount; s++) {
      if (gauntlet.slots[s]!.weakElement === el) {
        slotIds.push(s);
        sumBench += bench.benchSlotAssigned[s]!;
      }
    }
    const id = el.toLowerCase();
    zeroElementDeltas[id] = 0;
    return {
      id,
      slotIds: Int32Array.from(slotIds),
      benchAvg: slotIds.length > 0 ? sumBench / slotIds.length : 0,
      baseScore: baselineSummary.elements[idx]?.score ?? 0,
    };
  });

  const zeroPillarDeltas: Record<string, number> = {};
  const pillarCellSpecs = gauntlet.pillars.map((pillar, idx) => {
    const slotIds: number[] = [];
    let sumBench = 0;
    for (let s = 0; s < slotCount; s++) {
      if (gauntlet.slots[s]!.pillarId === pillar.id) {
        slotIds.push(s);
        sumBench += bench.benchSlotAssigned[s]!;
      }
    }
    zeroPillarDeltas[pillar.id] = 0;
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
      const tOff = r * 3;
      const tid0 = baseRotTeamIds[tOff]!;
      const tid1 = baseRotTeamIds[tOff + 1]!;
      const tid2 = baseRotTeamIds[tOff + 2]!;
      const cOff0 = tid0 >= 0 ? tid0 * 3 : -1;
      const cOff1 = tid1 >= 0 ? tid1 * 3 : -1;
      const cOff2 = tid2 >= 0 ? tid2 * 3 : -1;
      const usesChar =
        (cOff0 >= 0 &&
          (teamChars[cOff0] === charIdx ||
            teamChars[cOff0 + 1] === charIdx ||
            teamChars[cOff0 + 2] === charIdx)) ||
        (cOff1 >= 0 &&
          (teamChars[cOff1] === charIdx ||
            teamChars[cOff1 + 1] === charIdx ||
            teamChars[cOff1 + 2] === charIdx)) ||
        (cOff2 >= 0 &&
          (teamChars[cOff2] === charIdx ||
            teamChars[cOff2 + 1] === charIdx ||
            teamChars[cOff2 + 2] === charIdx));
      if (!usesChar) {
        rotSortScores[r] = baseRotSortScores[r]!;
        rotFilledCounts[r] = baseRotFilledCounts[r]!;
        slotAssigned[sA] = baseSlotAssigned[sA]!;
        slotAssigned[sB] = baseSlotAssigned[sB]!;
        slotAssigned[sC] = baseSlotAssigned[sC]!;
        continue;
      }
      const sol = solve3SlotRotationFast(
        basePool.slotEffs[sA]!,
        basePool.slotEffs[sB]!,
        basePool.slotEffs[sC]!,
        basePool.slotOrds[sA]!,
        basePool.slotOrds[sB]!,
        basePool.slotOrds[sC]!,
        teamChars,
        basePool.teamIds,
        charIdx,
        masksFlat,
        wordCount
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
  ): { result: AccountStrengthEvalResult; rotSortScores: Float64Array } => {
    const newRotSortScores = new Float64Array(rotCount);
    const newSlotAssigned = new Float64Array(slotCount);
    const { benchmarkSpan, overkillSlope } = gauntlet.config;

    const candSlotMax = new Float64Array(slotCount);
    const m = candPool.teamIds.length;
    const filtOrdBuf = new Int32Array(m);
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
      p2Pos: 0 | 1 | 2,
      candOrdLen = candOrd.length
    ): { score: number; vals: [number, number, number] } | null => {
      if (candOrdLen === 0 || baseOrd1.length === 0 || baseOrd2.length === 0) {
        return null;
      }
      let bestScore = bestScoreIn;
      let bestVals: [number, number, number] | null = null;

      if (wordCount <= 4) {
        const has1 = wordCount >= 2;
        const has2 = wordCount >= 3;
        const has3 = wordCount === 4;
        const skipBit =
          skipCharIdx >= 0 ? (1 << (skipCharIdx & 31)) >>> 0 : 0;
        const skipW = skipCharIdx >= 0 ? skipCharIdx >>> 5 : -1;
        const skip0 = skipW === 0 ? skipBit : 0;
        const skip1 = skipW === 1 ? skipBit : 0;
        const skip2 = skipW === 2 ? skipBit : 0;
        const skip3 = skipW === 3 ? skipBit : 0;

        for (let ic = 0; ic < candOrdLen; ic++) {
          const mc = candOrd[ic]!;
          const vc = candEff[mc]!;
          if (score3Slots(vc, maxB1, maxB2) <= bestScore + 1e-12) break;

          const mOffC = candPool.teamIds[mc]! * wordCount;
          const mc0 = masksFlat[mOffC]! | skip0;
          const mc1 = (has1 ? masksFlat[mOffC + 1]! : 0) | skip1;
          const mc2 = (has2 ? masksFlat[mOffC + 2]! : 0) | skip2;
          const mc3 = (has3 ? masksFlat[mOffC + 3]! : 0) | skip3;

          for (let i1 = 0; i1 < baseOrd1.length; i1++) {
            const b1 = baseOrd1[i1]!;
            const v1 = baseEff1[b1]!;
            if (score3Slots(vc, v1, maxB2) <= bestScore + 1e-12) break;

            const mOff1 = basePool.teamIds[b1]! * wordCount;
            const m1a = masksFlat[mOff1]!;
            const m1b = has1 ? masksFlat[mOff1 + 1]! : 0;
            const m1c = has2 ? masksFlat[mOff1 + 2]! : 0;
            const m1d = has3 ? masksFlat[mOff1 + 3]! : 0;
            if (
              (mc0 & m1a) !== 0 ||
              (has1 && (mc1 & m1b) !== 0) ||
              (has2 && (mc2 & m1c) !== 0) ||
              (has3 && (mc3 & m1d) !== 0)
            ) {
              continue;
            }

            const u0 = mc0 | m1a;
            const u1 = mc1 | m1b;
            const u2 = mc2 | m1c;
            const u3 = mc3 | m1d;

            for (let i2 = 0; i2 < baseOrd2.length; i2++) {
              const b2 = baseOrd2[i2]!;
              const v2 = baseEff2[b2]!;
              const sc = score3Slots(vc, v1, v2);
              if (sc <= bestScore + 1e-12) break;

              const mOff2 = basePool.teamIds[b2]! * wordCount;
              if (
                (u0 & masksFlat[mOff2]!) !== 0 ||
                (has1 && (u1 & masksFlat[mOff2 + 1]!) !== 0) ||
                (has2 && (u2 & masksFlat[mOff2 + 2]!) !== 0) ||
                (has3 && (u3 & masksFlat[mOff2 + 3]!) !== 0)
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

      for (let ic = 0; ic < candOrdLen; ic++) {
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
    ): number => {
      let kLen = 0;
      for (let i = 0; i < candEff.length; i++) {
        if (score3Slots(candEff[i]!, maxB1, maxB2) > minBestScore + 1e-12) {
          filtOrdBuf[kLen++] = i;
        }
      }
      if (kLen <= 1) return kLen;
      if (kLen <= 48) {
        for (let i = 1; i < kLen; i++) {
          const key = filtOrdBuf[i]!;
          const kv = candEff[key]!;
          let j = i - 1;
          while (j >= 0 && candEff[filtOrdBuf[j]!]! < kv) {
            filtOrdBuf[j + 1] = filtOrdBuf[j]!;
            j--;
          }
          filtOrdBuf[j + 1] = key;
        }
        return kLen;
      }
      const arr = Array.from(filtOrdBuf.subarray(0, kLen));
      arr.sort((a, b) => candEff[b]! - candEff[a]! || a - b);
      for (let i = 0; i < kLen; i++) {
        filtOrdBuf[i] = arr[i]!;
      }
      return kLen;
    };

    let sumUtil = 0;
    let anyChangedFromBase = skipCharIdx >= 0;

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
            const lenA = buildFilteredCandOrder(
              candPool.slotEffs[sA]!,
              floorSlotMax[sB]!,
              floorSlotMax[sC]!,
              bestScore
            );
            if (lenA > 0) {
              const res = solveOneCandTwoBase(
                candPool.slotEffs[sA]!,
                filtOrdBuf,
                basePool.slotEffs[sB]!,
                basePool.slotOrds[sB]!,
                basePool.slotEffs[sC]!,
                basePool.slotOrds[sC]!,
                floorSlotMax[sB]!,
                floorSlotMax[sC]!,
                bestScore,
                0,
                1,
                2,
                lenA
              );
              if (res && res.score > bestScore) {
                bestScore = res.score;
                vals = res.vals;
                improved3 = true;
              }
            }
          }
          if (ubB > bestScore + 1e-9) {
            const lenB = buildFilteredCandOrder(
              candPool.slotEffs[sB]!,
              floorSlotMax[sA]!,
              floorSlotMax[sC]!,
              bestScore
            );
            if (lenB > 0) {
              const res = solveOneCandTwoBase(
                candPool.slotEffs[sB]!,
                filtOrdBuf,
                basePool.slotEffs[sA]!,
                basePool.slotOrds[sA]!,
                basePool.slotEffs[sC]!,
                basePool.slotOrds[sC]!,
                floorSlotMax[sA]!,
                floorSlotMax[sC]!,
                bestScore,
                1,
                0,
                2,
                lenB
              );
              if (res && res.score > bestScore) {
                bestScore = res.score;
                vals = res.vals;
                improved3 = true;
              }
            }
          }
          if (ubC > bestScore + 1e-9) {
            const lenC = buildFilteredCandOrder(
              candPool.slotEffs[sC]!,
              floorSlotMax[sA]!,
              floorSlotMax[sB]!,
              bestScore
            );
            if (lenC > 0) {
              const res = solveOneCandTwoBase(
                candPool.slotEffs[sC]!,
                filtOrdBuf,
                basePool.slotEffs[sA]!,
                basePool.slotOrds[sA]!,
                basePool.slotEffs[sB]!,
                basePool.slotOrds[sB]!,
                floorSlotMax[sA]!,
                floorSlotMax[sB]!,
                bestScore,
                2,
                0,
                1,
                lenC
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
      if (
        !anyChangedFromBase &&
        (vals[0] !== baseSlotAssigned[sA] ||
          vals[1] !== baseSlotAssigned[sB] ||
          vals[2] !== baseSlotAssigned[sC])
      ) {
        anyChangedFromBase = true;
      }
      if (Math.abs(bestScore - baseRotSortScores[r]!) <= 1e-12) {
        sumUtil += baseRotUtilities[r]!;
      } else {
        sumUtil += roundToCent(
          anchoredAccountUtility(
            bestScore,
            bench.benchRotSortScores[r]!,
            benchmarkSpan,
            overkillSlope
          ) * 100
        );
      }
    }

    if (!anyChangedFromBase && !includeSummary) {
      return {
        result: {
          before: baselineSummary.overallScore,
          after: baselineSummary.overallScore,
          delta: 0,
          elementDeltas: { ...zeroElementDeltas },
          pillarDeltas: { ...zeroPillarDeltas },
        },
        rotSortScores: newRotSortScores,
      };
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
      result: {
        before,
        after,
        delta: roundToCent(after - before),
        elementDeltas,
        pillarDeltas,
        ...(summaryAfter ? { summaryAfter } : {}),
      },
      rotSortScores: newRotSortScores,
    };
  };

  const evalRotSortScoresOverall = (
    rotSortScores: ArrayLike<number>
  ): number => {
    if (rotCount === 0) return 0;
    const { benchmarkSpan, overkillSlope } = gauntlet.config;
    let sumUtil = 0;
    for (let r = 0; r < rotCount; r++) {
      const rotUtil = roundToCent(
        anchoredAccountUtility(
          rotSortScores[r]!,
          bench.benchRotSortScores[r]!,
          benchmarkSpan,
          overkillSlope
        ) * 100
      );
      sumUtil += rotUtil;
    }
    return roundToCent(sumUtil / rotCount);
  };

  const investmentCacheKey = (inv: AgentInvestment): string => {
    const w =
      typeof inv.wEnginePhase === 'number'
        ? inv.wEnginePhase
        : inv.hasSigWEngine
          ? 1
          : 0;
    return `${inv.mindscape ?? 0}:${w}:${inv.potential ?? 'd'}`;
  };

  const horizBaselineCache = new Map<
    string,
    {
      candPool: CompiledPoolSlotData;
      sortedOrds: Int32Array[] | null;
      rotSortScores: Float64Array;
      soloDelta: number;
      targetInvestment: AgentInvestment;
    }
  >();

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

      const canDirect =
        !overrideParam && useCurrentParam && gauntlet.allDirectCompilable;
      let directPoolStrs: Float64Array | null = null;
      if (canDirect && opts.precomputedStrengths) {
        if (keptIndices) {
          directPoolStrs = new Float64Array(keptIndices.length);
          for (let k = 0; k < keptIndices.length; k++) {
            directPoolStrs[k] = opts.precomputedStrengths[keptIndices[k]!]!;
          }
        } else {
          directPoolStrs = opts.precomputedStrengths;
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
        false,
        canDirect
          ? {
              teamChars,
              charParams: advisorCharParams,
              engineStrengths: baseStrengths,
              poolBaseStrengths: directPoolStrs,
              damageCrowdingThreshold: advisorCrowdingThreshold,
              elementalModWeight: advisorElementalWeight,
            }
          : undefined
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

    const detailed = evaluateWithCandTeams(
      candPool,
      -1,
      baseRotSortScores,
      baseRotFilledCounts,
      baseSlotAssigned,
      baseSlotMax,
      includeSummary
    );
    const hKey = `${candIdx}:${investmentCacheKey(targetInvestment)}`;
    if (!horizBaselineCache.has(hKey)) {
      horizBaselineCache.set(hKey, {
        candPool,
        sortedOrds: null,
        rotSortScores: detailed.rotSortScores,
        soloDelta: detailed.result.delta,
        targetInvestment,
      });
    }
    return detailed.result;
  };

  const vertModCache = new Map<
    number,
    { nAff: number; candTeamIds: Int32Array; slotMods: Float64Array[] }
  >();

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
      basePool.teamIds.length === rawBuiltTeamIds.length &&
      opts.affectedPoolIndices &&
      opts.afterCharStrengths &&
      opts.affectedPoolIndices.length === opts.afterCharStrengths.length
    ) {
      const nAff = opts.affectedPoolIndices.length;
      let cachedVert = vertModCache.get(charIdx);
      if (!cachedVert || cachedVert.nAff !== nAff) {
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
        cachedVert = { nAff, candTeamIds, slotMods };
        vertModCache.set(charIdx, cachedVert);
      }
      candPool = buildPoolSlotDataFromStrengthsAndMods(
        slotCount,
        cachedVert.candTeamIds,
        opts.afterCharStrengths,
        cachedVert.slotMods,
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
    ).result;
  };

  const evaluateSynergyDuos = (
    candidates: readonly AccountStrengthDuoCandidateInput[]
  ): SynergyDuoRecommendation[] => {
    const n = characters.length;
    if (candidates.length < 2 || rotCount === 0 || n < 3) return [];

    let hasBuilt = false;
    for (let i = 0; i < n; i++) {
      if (hasBit(builtMask, i)) {
        hasBuilt = true;
        break;
      }
    }
    if (!hasBuilt) return [];

    interface ResolvedDuoCand {
      charIdx: number;
      pullCost: number;
      targetInvestment: ResolvedAgentInvestment;
      candPool: CompiledPoolSlotData;
      sortedOrds: Int32Array[] | null;
      slotMax: Float64Array | null;
      rotSortScores: Float64Array;
      soloDelta: number;
    }

    const candLookup = new Array<ResolvedDuoCand | undefined>(n);
    const resolvedCands: ResolvedDuoCand[] = [];
    for (const c of candidates) {
      if (c.charIdx < 0 || c.charIdx >= n || c.pullCost <= 0) continue;
      if (hasBit(builtMask, c.charIdx) || candLookup[c.charIdx] !== undefined) {
        continue;
      }
      const hKey = `${c.charIdx}:${investmentCacheKey(c.targetInvestment)}`;
      let cached = horizBaselineCache.get(hKey);
      if (!cached) {
        evaluateHorizontalCandidate(c.charIdx, c.targetInvestment);
        cached = horizBaselineCache.get(hKey);
      }
      if (!cached) continue;
      const resolved: ResolvedDuoCand = {
        charIdx: c.charIdx,
        pullCost: c.pullCost,
        targetInvestment: c.targetInvestment,
        candPool: cached.candPool,
        sortedOrds: cached.sortedOrds,
        slotMax: null,
        rotSortScores: cached.rotSortScores,
        soloDelta: cached.soloDelta,
      };
      candLookup[c.charIdx] = resolved;
      resolvedCands.push(resolved);
    }

    if (resolvedCands.length < 2) return [];

    const engineOverrides = engine.getEngineOverrides();
    const customParams: Array<CharRuntimeParams | undefined> = new Array(n).fill(
      undefined
    );
    let hasAnyCustom = false;
    for (let ci = 0; ci < resolvedCands.length; ci++) {
      const fc = resolvedCands[ci]!;
      const char = characters[fc.charIdx]!;
      const curInv = getEffectiveAgentInvestment(
        char,
        investments,
        applyInvestments
      );
      if (!sameInvestment(fc.targetInvestment, curInv)) {
        customParams[fc.charIdx] = buildCharRuntimeParams(char, fc.charIdx, {
          investment: fc.targetInvestment,
          applyInvestments: true,
          calibrationOverrides,
          engineOverrides,
        });
        hasAnyCustom = true;
      }
    }
    const localCtx = hasAnyCustom ? createFormulaCacheContext() : null;

    // Single pass over valid teams to collect shared (unbuiltA, unbuiltB, Built_C) squads
    const charRole = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (hasBit(builtMask, i)) {
        charRole[i] = 1;
      } else if (candLookup[i] !== undefined) {
        charRole[i] = 2;
      }
    }
    const allValidIds = engine.getSortedValidTeamIds();
    const MAX_SHARED_TEAMS_PER_PAIR = 12;
    const pairCounts = new Uint8Array(n * n);
    const pairFlatTids = new Int32Array(n * n * MAX_SHARED_TEAMS_PER_PAIR);
    const activePairKeys: number[] = [];
    const customPairMap = hasAnyCustom ? new Map<number, number[]>() : null;

    for (let k = 0; k < allValidIds.length; k++) {
      const tid = allValidIds[k]!;
      const off = tid * 3;
      const c0 = teamChars[off]!;
      const c1 = teamChars[off + 1]!;
      const c2 = teamChars[off + 2]!;
      const r0 = charRole[c0]!;
      const r1 = charRole[c1]!;
      const r2 = charRole[c2]!;
      if (r0 + r1 + r2 !== 5) continue;

      const u0 = r0 === 1 ? c1 : c0;
      const u1 = r2 === 1 ? c1 : c2;

      const lo = u0 < u1 ? u0 : u1;
      const hi = u0 < u1 ? u1 : u0;
      const pairKey = lo * n + hi;
      if (customPairMap && (customParams[lo] || customParams[hi])) {
        let arr = customPairMap.get(pairKey);
        if (!arr) {
          arr = [];
          customPairMap.set(pairKey, arr);
          activePairKeys.push(pairKey);
        }
        arr.push(tid);
      } else {
        const cnt = pairCounts[pairKey]!;
        if (cnt < MAX_SHARED_TEAMS_PER_PAIR) {
          if (cnt === 0) activePairKeys.push(pairKey);
          pairFlatTids[pairKey * MAX_SHARED_TEAMS_PER_PAIR + cnt] = tid;
          pairCounts[pairKey] = cnt + 1;
        }
      }
    }

    if (activePairKeys.length === 0) return [];

    // Exact 2-built-slot Pareto frontier cache keyed by (rotSlotPairIdx * n + mateIdx)
    const twoBaseParetoCache = new Array<Float64Array | undefined>(
      rotCount * 3 * n
    );
    const EMPTY_PARETO = new Float64Array(0);
    const has1 = wordCount >= 2;
    const has2 = wordCount >= 3;
    const has3 = wordCount === 4;

    const getTwoBasePareto = (
      pairSlotIdx: number,
      s1: number,
      s2: number,
      mateIdx: number
    ): Float64Array => {
      const cacheKey = pairSlotIdx * n + mateIdx;
      const existing = twoBaseParetoCache[cacheKey];
      if (existing !== undefined) return existing;

      const eff1 = basePool.slotEffs[s1]!;
      const ord1 = basePool.slotOrds[s1]!;
      const eff2 = basePool.slotEffs[s2]!;
      const ord2 = basePool.slotOrds[s2]!;
      const len1 = ord1.length;
      const len2 = ord2.length;
      if (len1 === 0 || len2 === 0) {
        twoBaseParetoCache[cacheKey] = EMPTY_PARETO;
        return EMPTY_PARETO;
      }

      const mateW = mateIdx >>> 5;
      const mateBit = (1 << (mateIdx & 31)) >>> 0;

      let maxV2 = -1;
      let startI2 = 0;
      if (wordCount <= 4) {
        for (let i2 = 0; i2 < len2; i2++) {
          const b2 = ord2[i2]!;
          if (
            (masksFlat[basePool.teamIds[b2]! * wordCount + mateW]! & mateBit) ===
            0
          ) {
            maxV2 = eff2[b2]!;
            startI2 = i2;
            break;
          }
        }
      } else {
        for (let i2 = 0; i2 < len2; i2++) {
          const b2 = ord2[i2]!;
          const off2 = basePool.teamIds[b2]! * 3;
          if (
            teamChars[off2] !== mateIdx &&
            teamChars[off2 + 1] !== mateIdx &&
            teamChars[off2 + 2] !== mateIdx
          ) {
            maxV2 = eff2[b2]!;
            startI2 = i2;
            break;
          }
        }
      }

      if (maxV2 < 0) {
        twoBaseParetoCache[cacheKey] = EMPTY_PARETO;
        return EMPTY_PARETO;
      }

      const pts: number[] = [];
      for (let i1 = 0; i1 < len1; i1++) {
        const b1 = ord1[i1]!;
        const v1 = eff1[b1]!;
        const tid1 = basePool.teamIds[b1]!;

        if (wordCount <= 4) {
          const mOff1 = tid1 * wordCount;
          if ((masksFlat[mOff1 + mateW]! & mateBit) !== 0) continue;

          const potMin = v1 < maxV2 ? v1 : maxV2;
          const potSum = v1 + maxV2;
          let outerDom = false;
          for (let q = 0; q < pts.length; q += 2) {
            const pv1 = pts[q]!;
            const pv2 = pts[q + 1]!;
            const pm = pv1 < pv2 ? pv1 : pv2;
            if (pm >= potMin && pv1 + pv2 >= potSum) {
              outerDom = true;
              break;
            }
          }
          if (outerDom) break;

          const m10 = masksFlat[mOff1]!;
          const m11 = has1 ? masksFlat[mOff1 + 1]! : 0;
          const m12 = has2 ? masksFlat[mOff1 + 2]! : 0;
          const m13 = has3 ? masksFlat[mOff1 + 3]! : 0;

          for (let i2 = startI2; i2 < len2; i2++) {
            const b2 = ord2[i2]!;
            const v2 = eff2[b2]!;
            const candMin = v1 < v2 ? v1 : v2;
            const candSum = v1 + v2;
            let dom = false;
            for (let q = 0; q < pts.length; q += 2) {
              const pv1 = pts[q]!;
              const pv2 = pts[q + 1]!;
              const pm = pv1 < pv2 ? pv1 : pv2;
              if (pm >= candMin && pv1 + pv2 >= candSum) {
                dom = true;
                break;
              }
            }
            if (dom) break;

            const mOff2 = basePool.teamIds[b2]! * wordCount;
            if (
              (masksFlat[mOff2 + mateW]! & mateBit) !== 0 ||
              (m10 & masksFlat[mOff2]!) !== 0 ||
              (has1 && (m11 & masksFlat[mOff2 + 1]!) !== 0) ||
              (has2 && (m12 & masksFlat[mOff2 + 2]!) !== 0) ||
              (has3 && (m13 & masksFlat[mOff2 + 3]!) !== 0)
            ) {
              continue;
            }

            let wIdx = 0;
            for (let q = 0; q < pts.length; q += 2) {
              const pv1 = pts[q]!;
              const pv2 = pts[q + 1]!;
              const pm = pv1 < pv2 ? pv1 : pv2;
              if (!(candMin >= pm && candSum >= pv1 + pv2)) {
                pts[wIdx++] = pv1;
                pts[wIdx++] = pv2;
              }
            }
            pts.length = wIdx;
            pts.push(v1, v2);
            break;
          }
        } else {
          const off1 = tid1 * 3;
          const y0 = teamChars[off1]!;
          const y1 = teamChars[off1 + 1]!;
          const y2 = teamChars[off1 + 2]!;
          if (y0 === mateIdx || y1 === mateIdx || y2 === mateIdx) continue;

          const potMin = v1 < maxV2 ? v1 : maxV2;
          const potSum = v1 + maxV2;
          let outerDom = false;
          for (let q = 0; q < pts.length; q += 2) {
            const pv1 = pts[q]!;
            const pv2 = pts[q + 1]!;
            const pm = pv1 < pv2 ? pv1 : pv2;
            if (pm >= potMin && pv1 + pv2 >= potSum) {
              outerDom = true;
              break;
            }
          }
          if (outerDom) break;

          for (let i2 = startI2; i2 < len2; i2++) {
            const b2 = ord2[i2]!;
            const v2 = eff2[b2]!;
            const candMin = v1 < v2 ? v1 : v2;
            const candSum = v1 + v2;
            let dom = false;
            for (let q = 0; q < pts.length; q += 2) {
              const pv1 = pts[q]!;
              const pv2 = pts[q + 1]!;
              const pm = pv1 < pv2 ? pv1 : pv2;
              if (pm >= candMin && pv1 + pv2 >= candSum) {
                dom = true;
                break;
              }
            }
            if (dom) break;

            const off2 = basePool.teamIds[b2]! * 3;
            const z0 = teamChars[off2]!;
            const z1 = teamChars[off2 + 1]!;
            const z2 = teamChars[off2 + 2]!;
            if (
              z0 === mateIdx ||
              z1 === mateIdx ||
              z2 === mateIdx ||
              z0 === y0 ||
              z0 === y1 ||
              z0 === y2 ||
              z1 === y0 ||
              z1 === y1 ||
              z1 === y2 ||
              z2 === y0 ||
              z2 === y1 ||
              z2 === y2
            ) {
              continue;
            }

            let wIdx = 0;
            for (let q = 0; q < pts.length; q += 2) {
              const pv1 = pts[q]!;
              const pv2 = pts[q + 1]!;
              const pm = pv1 < pv2 ? pv1 : pv2;
              if (!(candMin >= pm && candSum >= pv1 + pv2)) {
                pts[wIdx++] = pv1;
                pts[wIdx++] = pv2;
              }
            }
            pts.length = wIdx;
            pts.push(v1, v2);
            break;
          }
        }
      }

      const res = pts.length > 0 ? Float64Array.from(pts) : EMPTY_PARETO;
      twoBaseParetoCache[cacheKey] = res;
      return res;
    };

    const solveSmallTwoOrOneRot = (
      poolA: CompiledPoolSlotData,
      ordsA: Int32Array[],
      poolB: CompiledPoolSlotData,
      ordsB: Int32Array[],
      sA: number,
      sB: number,
      sC: number,
      allowSingleA: boolean,
      bestIn: number
    ): number => {
      let best = bestIn;
      const tryTwo = (s1: number, s2: number) => {
        const e1 = poolA.slotEffs[s1]!;
        const o1 = ordsA[s1]!;
        const e2 = poolB.slotEffs[s2]!;
        const o2 = ordsB[s2]!;
        if (o1.length === 0 || o2.length === 0) return;
        const max2 = e2[o2[0]!]!;
        for (let i1 = 0; i1 < o1.length; i1++) {
          const p1 = o1[i1]!;
          const v1 = e1[p1]!;
          if (score3Slots(v1, max2, 0) <= best + 1e-12) break;
          const off1 = poolA.teamIds[p1]! * 3;
          const x0 = teamChars[off1]!;
          const x1 = teamChars[off1 + 1]!;
          const x2 = teamChars[off1 + 2]!;
          for (let i2 = 0; i2 < o2.length; i2++) {
            const p2 = o2[i2]!;
            const v2 = e2[p2]!;
            const sc = score3Slots(v1, v2, 0);
            if (sc <= best + 1e-12) break;
            const off2 = poolB.teamIds[p2]! * 3;
            const y0 = teamChars[off2]!;
            const y1 = teamChars[off2 + 1]!;
            const y2 = teamChars[off2 + 2]!;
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
            best = sc;
            break;
          }
        }
      };

      tryTwo(sA, sB);
      tryTwo(sA, sC);
      tryTwo(sB, sA);
      tryTwo(sB, sC);
      tryTwo(sC, sA);
      tryTwo(sC, sB);

      if (allowSingleA && best <= bestIn + 1e-9) {
        for (const sl of [sA, sB, sC]) {
          const ord = ordsA[sl]!;
          if (ord.length === 0) continue;
          const sc = score3Slots(poolA.slotEffs[sl]![ord[0]!]!, 0, 0);
          if (sc > best) best = sc;
        }
      }
      return best;
    };

    const solveSeparate3Rot = (
      eA: Float64Array,
      oA: Int32Array,
      tidsA: Int32Array,
      eB: Float64Array,
      oB: Int32Array,
      tidsB: Int32Array,
      eBase: Float64Array,
      oBase: Int32Array,
      bestIn: number
    ): number => {
      if (oA.length === 0 || oB.length === 0 || oBase.length === 0) {
        return bestIn;
      }
      const maxB = eB[oB[0]!]!;
      const maxBase = eBase[oBase[0]!]!;
      let best = bestIn;
      if (score3Slots(eA[oA[0]!]!, maxB, maxBase) <= best + 1e-12) {
        return best;
      }

      if (wordCount <= 4) {
        for (let ia = 0; ia < oA.length; ia++) {
          const pa = oA[ia]!;
          const va = eA[pa]!;
          if (score3Slots(va, maxB, maxBase) <= best + 1e-12) break;
          const mOffA = tidsA[pa]! * wordCount;
          const ma0 = masksFlat[mOffA]!;
          const ma1 = has1 ? masksFlat[mOffA + 1]! : 0;
          const ma2 = has2 ? masksFlat[mOffA + 2]! : 0;
          const ma3 = has3 ? masksFlat[mOffA + 3]! : 0;

          for (let ib = 0; ib < oB.length; ib++) {
            const pb = oB[ib]!;
            const vb = eB[pb]!;
            if (score3Slots(va, vb, maxBase) <= best + 1e-12) break;
            const mOffB = tidsB[pb]! * wordCount;
            const mb0 = masksFlat[mOffB]!;
            const mb1 = has1 ? masksFlat[mOffB + 1]! : 0;
            const mb2 = has2 ? masksFlat[mOffB + 2]! : 0;
            const mb3 = has3 ? masksFlat[mOffB + 3]! : 0;
            if (
              (ma0 & mb0) !== 0 ||
              (has1 && (ma1 & mb1) !== 0) ||
              (has2 && (ma2 & mb2) !== 0) ||
              (has3 && (ma3 & mb3) !== 0)
            ) {
              continue;
            }
            const u0 = ma0 | mb0;
            const u1 = ma1 | mb1;
            const u2 = ma2 | mb2;
            const u3 = ma3 | mb3;

            for (let ic = 0; ic < oBase.length; ic++) {
              const pBase = oBase[ic]!;
              const vBase = eBase[pBase]!;
              const sc = score3Slots(va, vb, vBase);
              if (sc <= best + 1e-12) break;
              const mOffBase = basePool.teamIds[pBase]! * wordCount;
              if (
                (u0 & masksFlat[mOffBase]!) !== 0 ||
                (has1 && (u1 & masksFlat[mOffBase + 1]!) !== 0) ||
                (has2 && (u2 & masksFlat[mOffBase + 2]!) !== 0) ||
                (has3 && (u3 & masksFlat[mOffBase + 3]!) !== 0)
              ) {
                continue;
              }
              best = sc;
              break;
            }
          }
        }
        return best;
      }

      for (let ia = 0; ia < oA.length; ia++) {
        const pa = oA[ia]!;
        const va = eA[pa]!;
        if (score3Slots(va, maxB, maxBase) <= best + 1e-12) break;
        const offA = tidsA[pa]! * 3;
        const x0 = teamChars[offA]!;
        const x1 = teamChars[offA + 1]!;
        const x2 = teamChars[offA + 2]!;

        for (let ib = 0; ib < oB.length; ib++) {
          const pb = oB[ib]!;
          const vb = eB[pb]!;
          if (score3Slots(va, vb, maxBase) <= best + 1e-12) break;
          const offB = tidsB[pb]! * 3;
          const y0 = teamChars[offB]!;
          const y1 = teamChars[offB + 1]!;
          const y2 = teamChars[offB + 2]!;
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

          for (let ic = 0; ic < oBase.length; ic++) {
            const pBase = oBase[ic]!;
            const vBase = eBase[pBase]!;
            const sc = score3Slots(va, vb, vBase);
            if (sc <= best + 1e-12) break;
            const offBase = basePool.teamIds[pBase]! * 3;
            const z0 = teamChars[offBase]!;
            const z1 = teamChars[offBase + 1]!;
            const z2 = teamChars[offBase + 2]!;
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
            best = sc;
            break;
          }
        }
      }
      return best;
    };

    const baselineScore = baselineSummary.overallScore;
    const duoResults: SynergyDuoRecommendation[] = [];

    const engineCharParams = engine.getCharParams();
    const damageCrowdingThreshold = resolveEngineConstant(
      'damageCrowdingThreshold',
      engineOverrides
    );
    const elementalModWeight = resolveEngineConstant(
      'elementalModWeight',
      engineOverrides
    );

    const ensureCandSlotMax = (entry: ResolvedDuoCand) => {
      if (!entry.sortedOrds) {
        entry.sortedOrds = entry.candPool.slotEffs.map(buildSortedOrder);
        const hKey = `${entry.charIdx}:${investmentCacheKey(entry.targetInvestment)}`;
        const hc = horizBaselineCache.get(hKey);
        if (hc && !hc.sortedOrds) hc.sortedOrds = entry.sortedOrds;
      }
      if (!entry.slotMax) {
        const sm = new Float64Array(slotCount);
        for (let s = 0; s < slotCount; s++) {
          const ord = entry.sortedOrds[s]!;
          sm[s] = ord.length > 0 ? entry.candPool.slotEffs[s]![ord[0]!]! : 0;
        }
        entry.slotMax = sm;
      }
    };

    const permUbs = new Float64Array(6);
    const permOrd = new Int32Array(6);
    const permP1 = new Int32Array(6);
    const permP2 = new Int32Array(6);
    const permP3 = new Int32Array(6);

    const solveRotSeparateForRotation = (
      r: number,
      entryA: ResolvedDuoCand,
      entryB: ResolvedDuoCand,
      floor: number
    ): number => {
      const [sA, sB, sC] = gauntlet.rotations[r]!.slotIndices;
      const smA = entryA.slotMax!;
      const smB = entryB.slotMax!;
      let bestSep = floor;

      permP1[0] = sA; permP2[0] = sB; permP3[0] = sC;
      permP1[1] = sA; permP2[1] = sC; permP3[1] = sB;
      permP1[2] = sB; permP2[2] = sA; permP3[2] = sC;
      permP1[3] = sB; permP2[3] = sC; permP3[3] = sA;
      permP1[4] = sC; permP2[4] = sA; permP3[4] = sB;
      permP1[5] = sC; permP2[5] = sB; permP3[5] = sA;

      for (let i = 0; i < 6; i++) {
        permUbs[i] = score3Slots(
          smA[permP1[i]!]!,
          smB[permP2[i]!]!,
          baseSlotMax[permP3[i]!]!
        );
        permOrd[i] = i;
      }
      for (let i = 1; i < 6; i++) {
        const key = permOrd[i]!;
        const kv = permUbs[key]!;
        let j = i - 1;
        while (j >= 0 && permUbs[permOrd[j]!]! < kv) {
          permOrd[j + 1] = permOrd[j]!;
          j--;
        }
        permOrd[j + 1] = key;
      }

      for (let i = 0; i < 6; i++) {
        const pi = permOrd[i]!;
        if (permUbs[pi]! <= bestSep + 1e-12) break;
        const p1 = permP1[pi]!;
        const p2 = permP2[pi]!;
        const p3 = permP3[pi]!;
        bestSep = solveSeparate3Rot(
          entryA.candPool.slotEffs[p1]!,
          entryA.sortedOrds![p1]!,
          entryA.candPool.teamIds,
          entryB.candPool.slotEffs[p2]!,
          entryB.sortedOrds![p2]!,
          entryB.candPool.teamIds,
          basePool.slotEffs[p3]!,
          basePool.slotOrds[p3]!,
          bestSep
        );
      }

      if (bestSep <= floor + 1e-9 && baseRotFilledCounts[r]! < 3) {
        bestSep = solveSmallTwoOrOneRot(
          entryA.candPool,
          entryA.sortedOrds!,
          entryB.candPool,
          entryB.sortedOrds!,
          sA,
          sB,
          sC,
          false,
          bestSep
        );
      }
      return bestSep;
    };

    const numWeak = gauntlet.uniqueWeakBitmasks.length;
    const numRes = gauntlet.uniqueResBitmasks.length;
    const shTeamIdsBuf = new Int32Array(MAX_SHARED_TEAMS_PER_PAIR);
    const shMateBuf = new Int32Array(MAX_SHARED_TEAMS_PER_PAIR);
    const shBaseBuf = new Float64Array(MAX_SHARED_TEAMS_PER_PAIR);
    const shWeakBufs = gauntlet.uniqueWeakBitmasks.map(
      () => new Float64Array(MAX_SHARED_TEAMS_PER_PAIR)
    );
    const shResBufs = gauntlet.uniqueResBitmasks.map(
      () => new Float64Array(MAX_SHARED_TEAMS_PER_PAIR)
    );
    const shPillarBufs = gauntlet.compiledPillarFns.map(
      () => new Float64Array(MAX_SHARED_TEAMS_PER_PAIR)
    );
    const shTraitBufs = gauntlet.compiledTraitFns.map(
      () => new Float64Array(MAX_SHARED_TEAMS_PER_PAIR)
    );
    const shEffBufs = Array.from(
      { length: slotCount },
      () => new Float64Array(MAX_SHARED_TEAMS_PER_PAIR)
    );
    const shSlotMaxBuf = new Float64Array(slotCount);
    const { benchmarkSpan, overkillSlope } = gauntlet.config;
    const rotShared = new Float64Array(rotCount);
    const rotSeparate = new Float64Array(rotCount);
    const rotFull = new Float64Array(rotCount);

    for (let ak = 0; ak < activePairKeys.length; ak++) {
      const pairKey = activePairKeys[ak]!;
      const lo = Math.floor(pairKey / n);
      const hi = pairKey % n;
      const entryA = candLookup[lo]!;
      const entryB = candLookup[hi]!;
      const isCustomPair = Boolean(customParams[lo] || customParams[hi]);

      let shLen = 0;
      let shTeamIds: Int32Array;
      let shMateIds: Int32Array;
      let shBaseStrengths: Float64Array;
      let shSlotEffs: Float64Array[];
      let customShPool: CompiledPoolSlotData | null = null;
      let firstSharedTid = -1;

      if (isCustomPair) {
        const rawSharedTids = customPairMap!.get(pairKey)!;
        const evalList = rawSharedTids.map((tid) => {
          const res = engine.computeTeamStrengthWithCustomParams(
            tid,
            customParams,
            localCtx!
          );
          return { tid, team: res.team, baseStrength: res.strength };
        });
        evalList.sort((a, b) => b.baseStrength - a.baseStrength || a.tid - b.tid);
        const topCustom = evalList.slice(0, MAX_SHARED_TEAMS_PER_PAIR);
        firstSharedTid = topCustom[0]!.tid;
        customShPool = buildPoolSlotData(
          gauntlet,
          Int32Array.from(topCustom.map((e) => e.tid)),
          (p) => ({
            team: topCustom[p]!.team,
            baseStrength: topCustom[p]!.baseStrength,
          }),
          true
        );
        shLen = customShPool.teamIds.length;
        for (let p = 0; p < shLen; p++) {
          const off = customShPool.teamIds[p]! * 3;
          const cA = teamChars[off]!;
          const cB = teamChars[off + 1]!;
          const cC = teamChars[off + 2]!;
          shMateBuf[p] =
            cA !== lo && cA !== hi ? cA : cB !== lo && cB !== hi ? cB : cC;
        }
        shTeamIds = customShPool.teamIds;
        shMateIds = shMateBuf;
        shBaseStrengths = customShPool.baseStrengths;
        shSlotEffs = customShPool.slotEffs;
        for (let s = 0; s < slotCount; s++) {
          const ord = customShPool.slotOrds[s]!;
          shSlotMaxBuf[s] = ord.length > 0 ? shSlotEffs[s]![ord[0]!]! : 0;
        }
      } else {
        const pairLen = pairCounts[pairKey]!;
        const pBase = pairKey * MAX_SHARED_TEAMS_PER_PAIR;
        firstSharedTid = pairFlatTids[pBase]!;

        for (let p = 0; p < pairLen; p++) {
          const tid = pairFlatTids[pBase + p]!;
          const baseVal = baseStrengths[tid]!;

          const off = tid * 3;
          const c0 = teamChars[off]!;
          const c1 = teamChars[off + 1]!;
          const c2 = teamChars[off + 2]!;
          const mateIdx =
            c0 !== lo && c0 !== hi ? c0 : c1 !== lo && c1 !== hi ? c1 : c2;
          const p0 = engineCharParams[c0]!;
          const p1 = engineCharParams[c1]!;
          const p2 = engineCharParams[c2]!;

          shTeamIdsBuf[shLen] = tid;
          shMateBuf[shLen] = mateIdx;
          shBaseBuf[shLen] = baseVal;

          if (
            gauntlet.allDirectCompilable &&
            !p0._isDynamicChar &&
            !p1._isDynamicChar &&
            !p2._isDynamicChar
          ) {
            const rawOnField =
              p0.onFieldDamage + p1.onFieldDamage + p2.onFieldDamage;
            const crowdFactor =
              rawOnField > damageCrowdingThreshold
                ? damageCrowdingThreshold / rawOnField
                : 1;
            const f0 =
              crowdFactor < 1 && p0.onFieldDamage > 0 ? crowdFactor : 1;
            const f1 =
              crowdFactor < 1 && p1.onFieldDamage > 0 ? crowdFactor : 1;
            const f2 =
              crowdFactor < 1 && p2.onFieldDamage > 0 ? crowdFactor : 1;
            const bv0 =
              f0 < 1
                ? (p0.damageFocus * f0 + p0.stunBuildup + p0.anomalyBuildup) *
                  elementalModWeight
                : p0._buffVal;
            const bv1 =
              f1 < 1
                ? (p1.damageFocus * f1 + p1.stunBuildup + p1.anomalyBuildup) *
                  elementalModWeight
                : p1._buffVal;
            const bv2 =
              f2 < 1
                ? (p2.damageFocus * f2 + p2.stunBuildup + p2.anomalyBuildup) *
                  elementalModWeight
                : p2._buffVal;
            const duoResDmgPct = gauntlet.config.resistantDmgPct === 20 ? 20 : 40;
            const nv0 =
              duoResDmgPct === 40
                ? f0 < 1
                  ? bv0 + (p0._nerf40Val - p0._buffVal) * f0
                  : p0._nerf40Val
                : bv0;
            const nv1 =
              duoResDmgPct === 40
                ? f1 < 1
                  ? bv1 + (p1._nerf40Val - p1._buffVal) * f1
                  : p1._nerf40Val
                : bv1;
            const nv2 =
              duoResDmgPct === 40
                ? f2 < 1
                  ? bv2 + (p2._nerf40Val - p2._buffVal) * f2
                  : p2._nerf40Val
                : bv2;

            for (let w = 0; w < numWeak; w++) {
              shWeakBufs[w]![shLen] = evalBuffMaskWithBv(
                p0,
                p1,
                p2,
                bv0,
                bv1,
                bv2,
                gauntlet.uniqueWeakBitmasks[w]!
              );
            }
            for (let ri = 0; ri < numRes; ri++) {
              shResBufs[ri]![shLen] = evalNerfMaskWithBv(
                p0,
                p1,
                p2,
                nv0,
                nv1,
                nv2,
                gauntlet.uniqueResBitmasks[ri]!
              );
            }
            for (let pi = 0; pi < gauntlet.directPillarFns.length; pi++) {
              shPillarBufs[pi]![shLen] = gauntlet.directPillarFns[pi]!(
                p0,
                p1,
                p2,
                f0,
                f1,
                f2,
                crowdFactor,
                bv0,
                bv1,
                bv2
              );
            }
            for (let ti = 0; ti < gauntlet.directTraitFns.length; ti++) {
              shTraitBufs[ti]![shLen] = gauntlet.directTraitFns[ti]!(
                p0,
                p1,
                p2,
                f0,
                f1,
                f2,
                crowdFactor,
                bv0,
                bv1,
                bv2
              );
            }
          } else {
            const team = engine.buildTeamInstance(tid);
            const duoResDmgPct = gauntlet.config.resistantDmgPct === 20 ? 20 : 40;
            for (let w = 0; w < numWeak; w++) {
              shWeakBufs[w]![shLen] = team.evalBuffMask(
                gauntlet.uniqueWeakBitmasks[w]!
              );
            }
            for (let ri = 0; ri < numRes; ri++) {
              shResBufs[ri]![shLen] = team.evalNerfMask(
                gauntlet.uniqueResBitmasks[ri]!,
                duoResDmgPct
              );
            }
            for (let pi = 0; pi < gauntlet.compiledPillarFns.length; pi++) {
              shPillarBufs[pi]![shLen] = gauntlet.compiledPillarFns[pi]!(team);
            }
            for (let ti = 0; ti < gauntlet.compiledTraitFns.length; ti++) {
              shTraitBufs[ti]![shLen] = gauntlet.compiledTraitFns[ti]!(team);
            }
          }
          shLen++;
        }

        if (shLen === 0) continue;

        for (let s = 0; s < slotCount; s++) {
          const slot = gauntlet.slots[s]!;
          const weakArr = shWeakBufs[slot.weakIdx]!;
          const resArr = slot.resIdx >= 0 ? shResBufs[slot.resIdx]! : null;
          const pArr = shPillarBufs[slot.pillarCompiledIndex]!;
          const tIdxs = slot.traitCompiledIndices;
          const eff = shEffBufs[s]!;
          let maxEff = 0;

          for (let p = 0; p < shLen; p++) {
            let traitMod = 0;
            for (let ti = 0; ti < tIdxs.length; ti++) {
              traitMod += shTraitBufs[tIdxs[ti]!]![p]!;
            }
            const val =
              shBaseBuf[p]! +
              weakArr[p]! +
              (resArr ? resArr[p]! : 0) +
              pArr[p]! +
              traitMod;
            const rounded = val > 0 ? roundToCent(val) : 0;
            eff[p] = rounded;
            if (rounded > maxEff) maxEff = rounded;
          }
          shSlotMaxBuf[s] = maxEff;
        }
        shTeamIds = shTeamIdsBuf;
        shMateIds = shMateBuf;
        shBaseStrengths = shBaseBuf;
        shSlotEffs = shEffBufs;
      }

      let beatsSoloOnAnyRot = false;
      let sumFloorUtil = 0;
      let sumSharedUtil = 0;
      let smallShPool: CompiledPoolSlotData | null = customShPool;

      for (let r = 0; r < rotCount; r++) {
        const [sA, sB, sC] = gauntlet.rotations[r]!.slotIndices;
        const floor = Math.max(
          entryA.rotSortScores[r]!,
          entryB.rotSortScores[r]!
        );
        let best = floor;
        const rotPairBase = r * 3;

        if (baseSlotMax[sB]! > 0 && baseSlotMax[sC]! > 0) {
          const effSh = shSlotEffs[sA]!;
          const mB = baseSlotMax[sB]!;
          const mC = baseSlotMax[sC]!;
          if (score3Slots(shSlotMaxBuf[sA]!, mB, mC) > best + 1e-12) {
            for (let p = 0; p < shLen; p++) {
              const vc = effSh[p]!;
              if (score3Slots(vc, mB, mC) <= best + 1e-12) continue;
              const pts = getTwoBasePareto(
                rotPairBase,
                sB,
                sC,
                shMateIds[p]!
              );
              for (let q = 0; q < pts.length; q += 2) {
                const sc = score3Slots(vc, pts[q]!, pts[q + 1]!);
                if (sc > best + 1e-12) best = sc;
              }
            }
          }
        }

        if (baseSlotMax[sA]! > 0 && baseSlotMax[sC]! > 0) {
          const effSh = shSlotEffs[sB]!;
          const mA = baseSlotMax[sA]!;
          const mC = baseSlotMax[sC]!;
          if (score3Slots(shSlotMaxBuf[sB]!, mA, mC) > best + 1e-12) {
            for (let p = 0; p < shLen; p++) {
              const vc = effSh[p]!;
              if (score3Slots(vc, mA, mC) <= best + 1e-12) continue;
              const pts = getTwoBasePareto(
                rotPairBase + 1,
                sA,
                sC,
                shMateIds[p]!
              );
              for (let q = 0; q < pts.length; q += 2) {
                const sc = score3Slots(vc, pts[q]!, pts[q + 1]!);
                if (sc > best + 1e-12) best = sc;
              }
            }
          }
        }

        if (baseSlotMax[sA]! > 0 && baseSlotMax[sB]! > 0) {
          const effSh = shSlotEffs[sC]!;
          const mA = baseSlotMax[sA]!;
          const mB = baseSlotMax[sB]!;
          if (score3Slots(shSlotMaxBuf[sC]!, mA, mB) > best + 1e-12) {
            for (let p = 0; p < shLen; p++) {
              const vc = effSh[p]!;
              if (score3Slots(vc, mA, mB) <= best + 1e-12) continue;
              const pts = getTwoBasePareto(
                rotPairBase + 2,
                sA,
                sB,
                shMateIds[p]!
              );
              for (let q = 0; q < pts.length; q += 2) {
                const sc = score3Slots(vc, pts[q]!, pts[q + 1]!);
                if (sc > best + 1e-12) best = sc;
              }
            }
          }
        }

        if (best <= floor + 1e-9 && baseRotFilledCounts[r]! < 3) {
          if (!smallShPool) {
            smallShPool = {
              teamIds: shTeamIds.subarray(0, shLen),
              baseStrengths: shBaseStrengths.subarray(0, shLen),
              slotMods: [],
              slotEffs: shSlotEffs.map((e) => e.subarray(0, shLen)),
              slotOrds: shSlotEffs.map((e) =>
                buildSortedOrder(e.subarray(0, shLen))
              ),
            };
          }
          best = solveSmallTwoOrOneRot(
            smallShPool,
            smallShPool.slotOrds,
            basePool,
            basePool.slotOrds,
            sA,
            sB,
            sC,
            true,
            best
          );
        }

        rotShared[r] = best;
        if (best > floor + 1e-9) {
          beatsSoloOnAnyRot = true;
          const benchScore = bench.benchRotSortScores[r]!;
          sumFloorUtil += roundToCent(
            anchoredAccountUtility(floor, benchScore, benchmarkSpan, overkillSlope) *
              100
          );
          sumSharedUtil += roundToCent(
            anchoredAccountUtility(best, benchScore, benchmarkSpan, overkillSlope) *
              100
          );
        }
      }

      if (
        !beatsSoloOnAnyRot ||
        (overkillSlope <= 1 && (sumSharedUtil - sumFloorUtil) / rotCount < 0.009)
      ) {
        continue;
      }

      ensureCandSlotMax(entryA);
      ensureCandSlotMax(entryB);

      // Two-stage rotSeparate evaluation: Stage 1 solves only rotations where rotShared beats floor
      let rawSquadUtilDiff = 0;
      for (let r = 0; r < rotCount; r++) {
        const floor = Math.max(
          entryA.rotSortScores[r]!,
          entryB.rotSortScores[r]!
        );
        const shVal = rotShared[r]!;
        if (shVal > floor + 1e-9) {
          const bestSep = solveRotSeparateForRotation(r, entryA, entryB, floor);
          rotSeparate[r] = bestSep;
          const fullVal = bestSep > shVal ? bestSep : shVal;
          rotFull[r] = fullVal;
          if (fullVal > bestSep + 1e-12) {
            const benchScore = bench.benchRotSortScores[r]!;
            const utilFull = roundToCent(
              anchoredAccountUtility(
                fullVal,
                benchScore,
                benchmarkSpan,
                overkillSlope
              ) * 100
            );
            const utilSep = roundToCent(
              anchoredAccountUtility(
                bestSep,
                benchScore,
                benchmarkSpan,
                overkillSlope
              ) * 100
            );
            rawSquadUtilDiff += utilFull - utilSep;
          }
        }
      }

      if (rawSquadUtilDiff / rotCount < 0.004) {
        continue;
      }

      // Stage 2: solve remaining rotations where rotShared <= floor
      for (let r = 0; r < rotCount; r++) {
        const floor = Math.max(
          entryA.rotSortScores[r]!,
          entryB.rotSortScores[r]!
        );
        if (rotShared[r]! <= floor + 1e-9) {
          const bestSep = solveRotSeparateForRotation(r, entryA, entryB, floor);
          rotSeparate[r] = bestSep;
          rotFull[r] = bestSep;
        }
      }

      const afterSep = evalRotSortScoresOverall(rotSeparate);
      const afterFull = evalRotSortScoresOverall(rotFull);
      const separateDelta = roundToCent(afterSep - baselineScore);
      const combinedDelta = roundToCent(afterFull - baselineScore);
      const totalSynergy = roundToCent(
        combinedDelta - (entryA.soloDelta + entryB.soloDelta)
      );
      const squadSynergy = roundToCent(combinedDelta - separateDelta);
      const synergyBonus = Math.min(totalSynergy, squadSynergy);

      if (synergyBonus <= 0.01) continue;

      const swapOrder =
        entryB.soloDelta > entryA.soloDelta ||
        (entryB.soloDelta === entryA.soloDelta && entryB.charIdx < entryA.charIdx);
      const first = swapOrder ? entryB : entryA;
      const second = swapOrder ? entryA : entryB;
      const charFirst = characters[first.charIdx]!;
      const charSecond = characters[second.charIdx]!;

      let bestTid = firstSharedTid;
      let bestSharedTeamStrength =
        firstSharedTid >= 0 ? roundToCent(baseStrengths[firstSharedTid]!) : 0;
      if (isCustomPair) {
        let bestSharedIdx = 0;
        for (let p = 1; p < shLen; p++) {
          if (shBaseStrengths[p]! > shBaseStrengths[bestSharedIdx]!) {
            bestSharedIdx = p;
          }
        }
        bestTid = shTeamIds[bestSharedIdx]!;
        bestSharedTeamStrength = roundToCent(shBaseStrengths[bestSharedIdx]!);
      }
      const bestOff = bestTid * 3;
      const cA = teamChars[bestOff]!;
      const cB = teamChars[bestOff + 1]!;
      const cC = teamChars[bestOff + 2]!;
      const mateIdx =
        cA !== lo && cA !== hi ? cA : cB !== lo && cB !== hi ? cB : cC;
      const bestTeammateId = characters[mateIdx]?.id;

      const pullCost = roundToCent(first.pullCost + second.pullCost);
      const costDiv = pullCost > 0 ? pullCost : 1;
      const combinedPerPull = roundToCent(combinedDelta / costDiv);
      const soloPerPullFirst =
        first.soloDelta / (first.pullCost > 0 ? first.pullCost : 1);
      const soloPerPullSecond =
        second.soloDelta / (second.pullCost > 0 ? second.pullCost : 1);
      const beatsSoloPerPull =
        combinedPerPull > Math.max(soloPerPullFirst, soloPerPullSecond) + 0.005;

      duoResults.push({
        id: `duo:${charFirst.id}+${charSecond.id}`,
        characterIds: [charFirst.id, charSecond.id],
        investments: [first.targetInvestment, second.targetInvestment],
        pullCost,
        costLabel: `~${Math.round(pullCost * EXPECTED_PULLS_PER_LIMITED_AGENT)} pulls`,
        baselineScore,
        deltaA: first.soloDelta,
        deltaB: second.soloDelta,
        separateDelta,
        combinedDelta,
        combinedPerPull,
        totalSynergy,
        squadSynergy,
        synergyBonus,
        beatsSoloPerPull,
        ...(bestTeammateId ? { bestTeammateId } : {}),
        bestSharedTeamStrength,
      });
    }

    duoResults.sort(
      (a, b) =>
        b.synergyBonus - a.synergyBonus ||
        b.combinedDelta - a.combinedDelta ||
        a.id.localeCompare(b.id)
    );
    return duoResults;
  };

  return {
    gauntlet,
    baselineSummary,
    getBuiltTeamInstance: (tid: number) => builtTeamByTid.get(tid),
    evaluateHorizontalCandidate,
    evaluateVerticalUpgrade,
    evaluateSynergyDuos,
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

  const engineOverrides = engine.getEngineOverrides();
  const damageCrowdingThreshold = resolveEngineConstant(
    'damageCrowdingThreshold',
    engineOverrides
  );
  const elementalModWeight = resolveEngineConstant(
    'elementalModWeight',
    engineOverrides
  );

  const pool = buildPoolSlotData(
    gauntlet,
    poolTeamIds,
    (_p, tid) => ({
      team: engine.buildTeamInstance(tid),
      baseStrength: baseStrengths[tid]!,
    }),
    true,
    gauntlet.allDirectCompilable
      ? {
          teamChars,
          charParams: engine.getCharParams(),
          engineStrengths: baseStrengths,
          damageCrowdingThreshold,
          elementalModWeight,
        }
      : undefined
  );

  const rotCount = gauntlet.rotations.length;
  const rotSortScores = new Float64Array(rotCount);
  const slotAssigned = new Float64Array(gauntlet.slots.length);

  const masksFlat = engine.getTeamMasksFlat();
  const wordCount = engine.getWordCount();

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
      pool.teamIds,
      -1,
      masksFlat,
      wordCount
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
