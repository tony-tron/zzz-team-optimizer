import { CANONICAL_ROTATIONS, DEFAULT_TIER_LIST_PARAMS } from '@/data';
import {
  TIER_NAMES,
  type Attribute,
  type Character,
  type CharacterTierEntry,
  type EndgamePreset,
  type EndgameTierListPresetInput,
  type Specialty,
  type TierListBreakpoint,
  type TierListParams,
  type TierListResult,
} from '@/types';

export type TierListDisplayMode = 'board' | 'table';
export type TierListLens = 'general' | 'endgame';

export type TierTableSortField =
  | 'rank'
  | 'tierScore'
  | 'numMetaTeams'
  | 'topXScore'
  | 'maxTeamStrength'
  | 'name';

export type SortDirection = 'asc' | 'desc';

export interface ActiveEndgameThreeTeamMeta {
  presets: EndgamePreset[];
  latestUpdatedAt: string;
}

/**
 * Selects the active 3-team endgame rotations (Shiyu Defense Frontier 5 + Deadly Assault),
 * explicitly skipping 2-team Frontier 4 and inactive presets.
 */
export function getActiveEndgameThreeTeamRotations(
  rotations: readonly EndgamePreset[] = CANONICAL_ROTATIONS.rotations
): ActiveEndgameThreeTeamMeta {
  const sd5 =
    rotations.find((r) => r.active && r.mode === 'shiyu-frontier-5') ??
    rotations.find((r) => r.mode === 'shiyu-frontier-5');
  const da =
    rotations.find(
      (r) => r.active && r.mode === 'deadly-assault' && r.subMode !== 'adversity'
    ) ??
    rotations.find(
      (r) => r.mode === 'deadly-assault' && r.subMode !== 'adversity'
    ) ??
    rotations.find((r) => r.active && r.mode === 'deadly-assault') ??
    rotations.find((r) => r.mode === 'deadly-assault');

  const presets: EndgamePreset[] = [];
  if (sd5) presets.push(sd5);
  if (da) presets.push(da);

  let latestUpdatedAt = CANONICAL_ROTATIONS.updatedAt;
  for (const preset of presets) {
    if (preset.updatedAt && preset.updatedAt > latestUpdatedAt) {
      latestUpdatedAt = preset.updatedAt;
    }
  }

  return { presets, latestUpdatedAt };
}

export function buildEndgameTierListPresetInputs(
  presets: readonly EndgamePreset[],
  tierListParams: TierListParams
): EndgameTierListPresetInput[] {
  return presets.map((preset) => ({
    presetId: preset.id,
    presetName: preset.name,
    request: {
      slots: preset.slots,
      buffOptions: preset.buffOptions,
      allowDuplicateBuffOptions: preset.allowDuplicateBuffOptions,
      onlyIncludeBuilt: tierListParams.onlyIncludeBuilt,
      onlyIncludeReleased: tierListParams.onlyIncludeReleased,
      maxOptions: 1,
    },
  }));
}

export function formatEndgamePresetShortTag(
  presetId: string,
  presetName: string
): string {
  const combined = `${presetId} ${presetName}`.toLowerCase();
  if (combined.includes('frontier 5') || combined.includes('f5')) {
    return 'SD5';
  }
  if (combined.includes('frontier 4') || combined.includes('f4')) {
    return 'SD4';
  }
  if (combined.includes('deadly assault') || combined.includes('deadly-assault')) {
    return combined.includes('adversity') ? 'DA-Adv' : 'DA';
  }
  return presetName;
}

export interface TierListFilterState {
  searchQuery: string;
  attributes: readonly Attribute[];
  specialties: readonly Specialty[];
}

export interface TierListDisplayEntry {
  rank: number;
  entry: CharacterTierEntry;
  character: Character;
  isBuilt: boolean;
  isCustomized: boolean;
  topXStrength: number;
}

export interface TierGroup {
  tier: string;
  minScore: number;
  entries: TierListDisplayEntry[];
}

export interface TierParamsValidationResult {
  valid: boolean;
  errors: string[];
  fieldErrors: Record<string, string>;
  normalized: TierListParams;
}

const CANONICAL_TIER_ORDER = new Map<string, number>(
  TIER_NAMES.map((name, idx) => [name, idx])
);

export function sortBreakpointsDescending(
  breakpoints: readonly TierListBreakpoint[]
): TierListBreakpoint[] {
  return [...breakpoints]
    .map((bp) => ({
      tier: bp.tier.trim(),
      minScore: bp.minScore,
    }))
    .sort((a, b) => {
      if (b.minScore !== a.minScore) {
        return b.minScore - a.minScore;
      }
      const orderA = CANONICAL_TIER_ORDER.get(a.tier) ?? Number.MAX_SAFE_INTEGER;
      const orderB = CANONICAL_TIER_ORDER.get(b.tier) ?? Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) {
        return orderA - orderB;
      }
      return a.tier.localeCompare(b.tier);
    });
}

export function getBreakpointThresholdMap(
  breakpoints: readonly TierListBreakpoint[]
): ReadonlyMap<string, number> {
  const map = new Map<string, number>();
  for (const bp of sortBreakpointsDescending(breakpoints)) {
    if (!map.has(bp.tier)) {
      map.set(bp.tier, bp.minScore);
    }
  }
  return map;
}

export function resolveTierForScore(
  tierScore: number,
  breakpoints: readonly TierListBreakpoint[]
): string {
  const sorted = sortBreakpointsDescending(breakpoints);
  for (const bp of sorted) {
    if (bp.minScore <= tierScore) {
      return bp.tier;
    }
  }
  return sorted[sorted.length - 1]?.tier ?? 'Tier 4';
}

export function validateTierListParams(
  draft: TierListParams
): TierParamsValidationResult {
  const errors: string[] = [];
  const fieldErrors: Record<string, string> = {};

  const threshold = Number(draft.metaStrengthThreshold);
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
    const msg = 'Meta strength threshold must be a finite number between 0 and 100.';
    errors.push(msg);
    fieldErrors.metaStrengthThreshold = msg;
  }

  const weight = Number(draft.tierScoreStrongerWeight);
  if (!Number.isFinite(weight) || weight < 0 || weight > 1) {
    const msg = 'Stronger metric weight must be between 0 and 1.';
    errors.push(msg);
    fieldErrors.tierScoreStrongerWeight = msg;
  }

  const topTeamMode =
    draft.topTeamMode === 'rank' || draft.topTeamMode === 'percent'
      ? draft.topTeamMode
      : draft.topTeamRank !== undefined
        ? 'rank'
        : 'percent';

  const topTeamRank = Number(
    draft.topTeamRank ?? DEFAULT_TIER_LIST_PARAMS.topTeamRank ?? 3
  );
  if (
    topTeamMode === 'rank' &&
    (!Number.isFinite(topTeamRank) ||
      !Number.isInteger(topTeamRank) ||
      topTeamRank < 1 ||
      topTeamRank > 100)
  ) {
    const msg = 'Top N team rank must be a whole number between 1 and 100.';
    errors.push(msg);
    fieldErrors.topTeamRank = msg;
  }

  const topX = Number(draft.topXPercentStrongestTeam);
  if (
    topTeamMode === 'percent' &&
    (!Number.isFinite(topX) || topX < 0 || topX > 1)
  ) {
    const msg = 'Top X% parameter must be between 0% and 100% (0 to 1).';
    errors.push(msg);
    fieldErrors.topXPercentStrongestTeam = msg;
  }

  if (!Array.isArray(draft.breakpoints) || draft.breakpoints.length === 0) {
    const msg = 'At least one tier breakpoint is required.';
    errors.push(msg);
    fieldErrors.breakpoints = msg;
  }

  const seenTierNames = new Set<string>();
  const validBreakpoints: TierListBreakpoint[] = [];

  for (let i = 0; i < draft.breakpoints.length; i += 1) {
    const bp = draft.breakpoints[i]!;
    const trimmedTier = bp.tier.trim();
    const score = Number(bp.minScore);

    if (!trimmedTier) {
      const msg = `Breakpoint #${i + 1} must have a non-empty tier name.`;
      errors.push(msg);
      fieldErrors[`breakpoint.${i}.tier`] = msg;
    } else {
      const key = trimmedTier.toLowerCase();
      if (seenTierNames.has(key)) {
        const msg = `Duplicate tier name "${trimmedTier}".`;
        errors.push(msg);
        fieldErrors[`breakpoint.${i}.tier`] = msg;
      } else {
        seenTierNames.add(key);
      }
    }

    if (!Number.isFinite(score) || score < 0 || score > 1) {
      const msg = `Breakpoint "${trimmedTier || `#${i + 1}`}" min score must be between 0 and 1.`;
      errors.push(msg);
      fieldErrors[`breakpoint.${i}.minScore`] = msg;
    }

    if (trimmedTier && Number.isFinite(score) && score >= 0 && score <= 1) {
      validBreakpoints.push({
        tier: trimmedTier,
        minScore: Number(score.toFixed(4)),
      });
    }
  }

  const sortedBreakpoints =
    validBreakpoints.length > 0
      ? sortBreakpointsDescending(validBreakpoints)
      : sortBreakpointsDescending(DEFAULT_TIER_LIST_PARAMS.breakpoints);

  const metaMode =
    draft.metaThresholdMode ?? (threshold === 12 ? 'auto' : 'custom');
  const defaultAutoPct = DEFAULT_TIER_LIST_PARAMS.metaAutoTopPercent ?? 0.01;
  const rawAutoPct = Number(draft.metaAutoTopPercent ?? defaultAutoPct);
  if (
    metaMode === 'auto' &&
    (!Number.isFinite(rawAutoPct) || rawAutoPct <= 0 || rawAutoPct > 1)
  ) {
    const msg = 'Auto Meta Top % must be between 0% and 100%.';
    errors.push(msg);
    fieldErrors.metaAutoTopPercent = msg;
  }

  const topTeamAggregation =
    draft.topTeamAggregation === 'nth' ||
    draft.topTeamAggregation === 'mean' ||
    draft.topTeamAggregation === 'weightedMean'
      ? draft.topTeamAggregation
      : (DEFAULT_TIER_LIST_PARAMS.topTeamAggregation ?? 'mean');

  const metaFlexibilityCurve =
    draft.metaFlexibilityCurve === 'linear' ||
    draft.metaFlexibilityCurve === 'sqrt'
      ? draft.metaFlexibilityCurve
      : (DEFAULT_TIER_LIST_PARAMS.metaFlexibilityCurve ?? 'sqrt');

  const defaultWcWeight = DEFAULT_TIER_LIST_PARAMS.wheelchairPenaltyWeight ?? 0.25;
  const rawWcWeight =
    draft.wheelchairPenaltyWeight === undefined
      ? defaultWcWeight
      : Number(draft.wheelchairPenaltyWeight);
  if (!Number.isFinite(rawWcWeight) || rawWcWeight < 0 || rawWcWeight > 1) {
    const msg = 'Wheelchair penalty weight must be between 0 and 1.';
    errors.push(msg);
    fieldErrors.wheelchairPenaltyWeight = msg;
  }

  const defaultWcTol = DEFAULT_TIER_LIST_PARAMS.wheelchairPenaltyTolerance ?? 0.5;
  const rawWcTol =
    draft.wheelchairPenaltyTolerance === undefined
      ? defaultWcTol
      : Number(draft.wheelchairPenaltyTolerance);
  if (!Number.isFinite(rawWcTol) || rawWcTol < 0 || rawWcTol > 10) {
    const msg = 'Wheelchair sidegrade tolerance must be between 0 and 10.';
    errors.push(msg);
    fieldErrors.wheelchairPenaltyTolerance = msg;
  }

  const normalized: TierListParams = {
    metaStrengthThreshold: Number.isFinite(threshold)
      ? Math.max(0, Math.min(100, threshold))
      : DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
    metaThresholdMode: metaMode,
    metaAutoTopPercent: Number.isFinite(rawAutoPct)
      ? Math.max(0.001, Math.min(1, rawAutoPct))
      : defaultAutoPct,
    tierScoreStrongerWeight: Number.isFinite(weight)
      ? Math.max(0, Math.min(1, weight))
      : DEFAULT_TIER_LIST_PARAMS.tierScoreStrongerWeight,
    topTeamMode,
    topTeamRank: Number.isFinite(topTeamRank)
      ? Math.max(1, Math.min(100, Math.round(topTeamRank)))
      : (DEFAULT_TIER_LIST_PARAMS.topTeamRank ?? 3),
    topTeamAggregation,
    metaFlexibilityCurve,
    wheelchairPenaltyWeight: Number.isFinite(rawWcWeight)
      ? Math.max(0, Math.min(1, rawWcWeight))
      : defaultWcWeight,
    wheelchairPenaltyTolerance: Number.isFinite(rawWcTol)
      ? Math.max(0, Math.min(10, rawWcTol))
      : defaultWcTol,
    topXPercentStrongestTeam: Number.isFinite(topX)
      ? Math.max(0, Math.min(1, topX))
      : DEFAULT_TIER_LIST_PARAMS.topXPercentStrongestTeam,
    onlyIncludeBuilt: Boolean(draft.onlyIncludeBuilt),
    onlyIncludeReleased: Boolean(draft.onlyIncludeReleased),
    breakpoints: sortedBreakpoints,
  };

  return {
    valid: errors.length === 0,
    errors,
    fieldErrors,
    normalized,
  };
}

export function buildTierListDisplayEntries(
  tierList: TierListResult | null,
  charactersById: ReadonlyMap<string, Character>,
  builtIdSet: ReadonlySet<string>,
  customizedFieldsByChar: Readonly<Record<string, readonly string[]>>,
  filters: TierListFilterState
): TierListDisplayEntry[] {
  if (!tierList || tierList.entries.length === 0) {
    return [];
  }

  const query = filters.searchQuery.trim().toLowerCase();
  const attrSet =
    filters.attributes.length > 0 ? new Set(filters.attributes) : null;
  const specSet =
    filters.specialties.length > 0 ? new Set(filters.specialties) : null;

  const repDenom = tierList.maxRepStrength ?? tierList.maxTeamStrength;
  const results: TierListDisplayEntry[] = [];

  for (let i = 0; i < tierList.entries.length; i += 1) {
    const entry = tierList.entries[i]!;
    const character = charactersById.get(entry.characterId);
    if (!character) continue;

    if (attrSet && !attrSet.has(character.attribute)) continue;
    if (specSet && !specSet.has(character.specialty)) continue;

    if (query) {
      const matchesName = character.name.toLowerCase().includes(query);
      const matchesId = character.id.toLowerCase().includes(query);
      const matchesFaction = character.faction.toLowerCase().includes(query);
      const matchesAttr = character.attribute.toLowerCase().includes(query);
      const matchesSpec = character.specialty.toLowerCase().includes(query);
      const matchesTag = character.tags.some((t) =>
        t.toLowerCase().includes(query)
      );
      if (
        !matchesName &&
        !matchesId &&
        !matchesFaction &&
        !matchesAttr &&
        !matchesSpec &&
        !matchesTag
      ) {
        continue;
      }
    }

    const topXStrength =
      repDenom > 0 ? entry.maxTeamStrengthTierScore * repDenom : 0;

    const customizedFields = customizedFieldsByChar[character.id];

    results.push({
      rank: i + 1,
      entry,
      character,
      isBuilt: builtIdSet.has(character.id),
      isCustomized: Boolean(customizedFields && customizedFields.length > 0),
      topXStrength,
    });
  }

  return results;
}

export function sortTierListDisplayEntries(
  entries: readonly TierListDisplayEntry[],
  sortField: TierTableSortField,
  direction: SortDirection
): TierListDisplayEntry[] {
  const dir = direction === 'asc' ? 1 : -1;
  return [...entries].sort((a, b) => {
    let cmp = 0;
    switch (sortField) {
      case 'rank':
        cmp = a.rank - b.rank;
        break;
      case 'tierScore':
        cmp = a.entry.tierScore - b.entry.tierScore;
        break;
      case 'numMetaTeams':
        cmp = a.entry.numMetaTeams - b.entry.numMetaTeams;
        break;
      case 'topXScore':
        cmp = a.entry.maxTeamStrengthTierScore - b.entry.maxTeamStrengthTierScore;
        break;
      case 'maxTeamStrength':
        cmp = a.entry.maxTeamStrength - b.entry.maxTeamStrength;
        break;
      case 'name':
        cmp = a.character.name.localeCompare(b.character.name);
        break;
    }
    if (cmp !== 0) return cmp * dir;
    return a.rank - b.rank;
  });
}

export function groupEntriesByTier(
  entries: readonly TierListDisplayEntry[],
  breakpoints: readonly TierListBreakpoint[]
): TierGroup[] {
  const sortedBreakpoints = sortBreakpointsDescending(breakpoints);
  const buckets = new Map<string, TierListDisplayEntry[]>();
  const minScoreByTier = new Map<string, number>();

  for (const bp of sortedBreakpoints) {
    if (!buckets.has(bp.tier)) {
      buckets.set(bp.tier, []);
      minScoreByTier.set(bp.tier, bp.minScore);
    }
  }

  const extraBuckets = new Map<string, TierListDisplayEntry[]>();

  for (const item of entries) {
    const tierName = item.entry.tier;
    const bucket = buckets.get(tierName);
    if (bucket) {
      bucket.push(item);
    } else {
      const existing = extraBuckets.get(tierName);
      if (existing) {
        existing.push(item);
      } else {
        extraBuckets.set(tierName, [item]);
      }
    }
  }

  const groups: TierGroup[] = [];
  for (const [tier, list] of buckets) {
    groups.push({
      tier,
      minScore: minScoreByTier.get(tier) ?? 0,
      entries: list,
    });
  }

  for (const [tier, list] of extraBuckets) {
    groups.push({
      tier,
      minScore: 0,
      entries: list,
    });
  }

  return groups;
}

export function formatTopXPercentLabel(topXPercentStrongestTeam: number): string {
  const pct = topXPercentStrongestTeam * 100;
  if (pct <= 0) return 'Peak (0%)';
  if (pct >= 1) return `Top ${Number(pct.toFixed(2))}%`;
  return `Top ${Number(pct.toFixed(2))}%`;
}

export function formatTopTeamLabel(
  params: Pick<
    TierListParams,
    'topTeamMode' | 'topTeamRank' | 'topTeamAggregation' | 'topXPercentStrongestTeam'
  >
): string {
  const mode =
    params.topTeamMode === 'rank' || params.topTeamMode === 'percent'
      ? params.topTeamMode
      : params.topTeamRank !== undefined
        ? 'rank'
        : 'percent';
  const agg =
    params.topTeamAggregation === 'nth' ||
    params.topTeamAggregation === 'mean' ||
    params.topTeamAggregation === 'weightedMean'
      ? params.topTeamAggregation
      : 'mean';
  if (mode === 'rank') {
    const rank = Math.max(1, Math.round(params.topTeamRank ?? 3));
    if (rank <= 1) return 'Peak (#1)';
    if (agg === 'mean') return `Top ${rank} Avg`;
    if (agg === 'weightedMean') return `Top ${rank} Wtd`;
    return `Top #${rank}`;
  }
  const base = formatTopXPercentLabel(params.topXPercentStrongestTeam);
  if (params.topXPercentStrongestTeam <= 0 || agg === 'nth') return base;
  return agg === 'mean' ? `${base} Avg` : `${base} Wtd`;
}
