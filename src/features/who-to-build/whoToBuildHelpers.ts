import { getTierStampMeta } from '@/components/ui';
import type {
  Attribute,
  Character,
  Specialty,
  TierListResult,
  WhatIfSimulationResult,
  WhoToBuildRecommendation,
} from '@/types';

export interface WhoToBuildFilterState {
  onlyReleased: boolean;
  searchQuery: string;
  attributes: readonly Attribute[];
  specialties: readonly Specialty[];
}

export interface RankedWhoToBuildItem {
  rank: number;
  recommendation: WhoToBuildRecommendation;
  character: Character;
  isBaselinePreview: boolean;
}

export interface WhatIfSynergyComparison {
  characterId: string;
  character: Character | null;
  solo: WhoToBuildRecommendation | null;
  combined: WhoToBuildRecommendation;
  metaTeamsDelta: number;
  maxStrengthDelta: number;
  tierScoreDelta: number;
  tierRankDelta: number;
  tierImproved: boolean;
}

export type WhatIfPoolFilter = 'all' | 'released' | 'upcoming';

export function getUnbuiltCandidateIds(
  characters: readonly Character[],
  builtIdSet: ReadonlySet<string>,
  onlyReleased: boolean
): string[] {
  const result: string[] = [];
  for (const char of characters) {
    if (builtIdSet.has(char.id)) continue;
    if (onlyReleased && !char.released) continue;
    result.push(char.id);
  }
  return result;
}

export function buildEffectiveWhoToBuildCandidates(
  poolCandidateIds: readonly string[],
  whatIfCandidateIds: readonly string[],
  builtIdSet: ReadonlySet<string>
): string[] {
  const seen = new Set<string>();
  const combined: string[] = [];

  for (const id of poolCandidateIds) {
    if (!builtIdSet.has(id) && !seen.has(id)) {
      seen.add(id);
      combined.push(id);
    }
  }

  for (const id of whatIfCandidateIds) {
    if (!builtIdSet.has(id) && !seen.has(id)) {
      seen.add(id);
      combined.push(id);
    }
  }

  return combined;
}

export function pruneBuiltCandidateIds(
  selectedIds: readonly string[],
  builtIdSet: ReadonlySet<string>
): string[] {
  return selectedIds.filter((id) => !builtIdSet.has(id));
}

export function toggleWhatIfCandidate(
  selectedIds: readonly string[],
  characterId: string,
  builtIdSet: ReadonlySet<string>,
  maxSelection = 8
): string[] {
  if (builtIdSet.has(characterId)) {
    return selectedIds.filter((id) => id !== characterId);
  }
  if (selectedIds.includes(characterId)) {
    return selectedIds.filter((id) => id !== characterId);
  }
  if (selectedIds.length >= maxSelection) {
    return [...selectedIds];
  }
  return [...selectedIds, characterId];
}

export function filterWhatIfPoolCharacters(
  characters: readonly Character[],
  builtIdSet: ReadonlySet<string>,
  poolFilter: WhatIfPoolFilter,
  searchQuery: string
): Character[] {
  const query = searchQuery.trim().toLowerCase();
  return characters.filter((char) => {
    if (builtIdSet.has(char.id)) return false;
    if (poolFilter === 'released' && !char.released) return false;
    if (poolFilter === 'upcoming' && char.released) return false;
    if (!query) return true;

    return (
      char.name.toLowerCase().includes(query) ||
      char.id.toLowerCase().includes(query) ||
      char.attribute.toLowerCase().includes(query) ||
      char.specialty.toLowerCase().includes(query) ||
      char.faction.toLowerCase().includes(query) ||
      char.tags.some((t) => t.toLowerCase().includes(query))
    );
  });
}

export function filterWhoToBuildRecommendations(
  recommendations: readonly WhoToBuildRecommendation[],
  charactersById: ReadonlyMap<string, Character>,
  builtIdSet: ReadonlySet<string>,
  filters: WhoToBuildFilterState,
  isBaselinePreview = false
): RankedWhoToBuildItem[] {
  const query = filters.searchQuery.trim().toLowerCase();
  const attrSet =
    filters.attributes.length > 0 ? new Set(filters.attributes) : null;
  const specSet =
    filters.specialties.length > 0 ? new Set(filters.specialties) : null;

  // Keep projected ranks anchored to the unbuilt recommendation pool
  const visiblePool: Array<{ rec: WhoToBuildRecommendation; char: Character }> = [];
  for (const rec of recommendations) {
    const char = charactersById.get(rec.characterId);
    if (!char) continue;
    if (!isBaselinePreview && builtIdSet.has(char.id)) continue;
    if (isBaselinePreview && builtIdSet.has(char.id)) continue;
    if (filters.onlyReleased && !char.released) continue;
    visiblePool.push({ rec, char });
  }

  const items: RankedWhoToBuildItem[] = [];
  for (let i = 0; i < visiblePool.length; i += 1) {
    const { rec, char } = visiblePool[i]!;
    if (attrSet && !attrSet.has(char.attribute)) continue;
    if (specSet && !specSet.has(char.specialty)) continue;

    if (query) {
      const matches =
        char.name.toLowerCase().includes(query) ||
        char.id.toLowerCase().includes(query) ||
        char.faction.toLowerCase().includes(query) ||
        char.attribute.toLowerCase().includes(query) ||
        char.specialty.toLowerCase().includes(query) ||
        char.tags.some((t) => t.toLowerCase().includes(query));
      if (!matches) continue;
    }

    items.push({
      rank: i + 1,
      recommendation: rec,
      character: char,
      isBaselinePreview,
    });
  }

  return items;
}

export function buildBaselineRecommendationsFromTierList(
  tierList: TierListResult | null,
  builtIdSet: ReadonlySet<string>
): WhoToBuildRecommendation[] {
  if (!tierList) return [];
  const recs: WhoToBuildRecommendation[] = [];
  for (const entry of tierList.entries) {
    if (builtIdSet.has(entry.characterId)) continue;
    recs.push({
      characterId: entry.characterId,
      numMetaTeams: entry.numMetaTeams,
      maxTeamStrength: entry.maxTeamStrength,
      tierScore: entry.tierScore,
      tier: entry.tier,
      strongestTeams: entry.strongestTeams,
    });
  }
  return recs;
}

export function computeWhatIfSynergyComparisons(
  soloRecommendations: readonly WhoToBuildRecommendation[],
  whatIfSimulation: WhatIfSimulationResult | undefined,
  charactersById: ReadonlyMap<string, Character>
): WhatIfSynergyComparison[] {
  if (!whatIfSimulation) return [];

  const soloById = new Map<string, WhoToBuildRecommendation>(
    soloRecommendations.map((r) => [r.characterId, r])
  );

  return whatIfSimulation.recommendations.map((combined) => {
    const solo = soloById.get(combined.characterId) ?? null;
    const soloRank = solo ? getTierStampMeta(solo.tier).rank : null;
    const combinedRank = getTierStampMeta(combined.tier).rank;
    const tierRankDelta =
      soloRank !== null ? soloRank - combinedRank : 0;

    return {
      characterId: combined.characterId,
      character: charactersById.get(combined.characterId) ?? null,
      solo,
      combined,
      metaTeamsDelta: solo ? combined.numMetaTeams - solo.numMetaTeams : 0,
      maxStrengthDelta: solo
        ? combined.maxTeamStrength - solo.maxTeamStrength
        : 0,
      tierScoreDelta: solo ? combined.tierScore - solo.tierScore : 0,
      tierRankDelta,
      tierImproved: tierRankDelta > 0,
    };
  });
}
