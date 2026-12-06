import {
  sanitizeElementModifiers,
  type SampleBuffApplyMeta,
} from '@/components/effects';
import type {
  Attribute,
  EffectBlock,
  ElementModEffectBlock,
  Specialty,
  TeamFilterQuery,
} from '@/types';

export const UNIVERSAL_ELEMENT_MOD_ID = 'universal-element-mod';
export const DEFAULT_TEAMS_BATCH_LIMIT = 50_000;
export const MAX_PINNED_CHARACTERS = 3;

export type StrengthPreset = 'all' | 'ten' | 'meta' | 'fifteen' | 'custom';
export type SampleBuffApplyMode = 'replace' | 'stack';

export interface TeamFilterState {
  onlyIncludeBuilt: boolean;
  onlyIncludeReleased: boolean;
  includeCharacterIds: string[];
  excludeCharacterIds: string[];
  highlightedCharacterIds: string[];
  sortHighlightedToTop: boolean;
  attributes: Attribute[];
  specialties: Specialty[];
  strengthPreset: StrengthPreset;
  customMinStrength: string;
  searchQuery: string;
}

export const DEFAULT_TEAM_FILTER_STATE: TeamFilterState = {
  onlyIncludeBuilt: false,
  onlyIncludeReleased: false,
  includeCharacterIds: [],
  excludeCharacterIds: [],
  highlightedCharacterIds: [],
  sortHighlightedToTop: true,
  attributes: [],
  specialties: [],
  strengthPreset: 'all',
  customMinStrength: '12',
  searchQuery: '',
};

export function normalizePinnedCharacterIds(
  ids: readonly string[] | undefined,
  maxPins = MAX_PINNED_CHARACTERS
): string[] {
  if (!ids || ids.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= maxPins) break;
  }
  return out;
}

export function areIdListsEqual(
  a: readonly string[],
  b: readonly string[]
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function createInitialTeamFilterState(
  pinnedCharacterIds?: readonly string[]
): TeamFilterState {
  const pinned = normalizePinnedCharacterIds(pinnedCharacterIds);
  if (pinned.length === 0) {
    return { ...DEFAULT_TEAM_FILTER_STATE };
  }
  return {
    ...DEFAULT_TEAM_FILTER_STATE,
    includeCharacterIds: pinned,
  };
}

export function syncPinnedCharactersIntoFilter(
  state: TeamFilterState,
  pinnedCharacterIds: readonly string[]
): TeamFilterState {
  const nextPinned = normalizePinnedCharacterIds(pinnedCharacterIds);
  const pinnedSet = new Set(nextPinned);
  const nextExcluded = state.excludeCharacterIds.filter(
    (id) => !pinnedSet.has(id)
  );
  if (
    areIdListsEqual(state.includeCharacterIds, nextPinned) &&
    areIdListsEqual(state.excludeCharacterIds, nextExcluded)
  ) {
    return state;
  }
  return {
    ...state,
    includeCharacterIds: nextPinned,
    excludeCharacterIds: nextExcluded,
  };
}

export function toggleIncludeCharacter(
  state: TeamFilterState,
  characterId: string
): TeamFilterState {
  const exists = state.includeCharacterIds.includes(characterId);
  if (exists) {
    return {
      ...state,
      includeCharacterIds: state.includeCharacterIds.filter(
        (id) => id !== characterId
      ),
    };
  }
  if (state.includeCharacterIds.length >= MAX_PINNED_CHARACTERS) {
    return state;
  }
  return {
    ...state,
    includeCharacterIds: [...state.includeCharacterIds, characterId],
    excludeCharacterIds: state.excludeCharacterIds.filter(
      (id) => id !== characterId
    ),
  };
}

export function toggleExcludeCharacter(
  state: TeamFilterState,
  characterId: string
): TeamFilterState {
  const exists = state.excludeCharacterIds.includes(characterId);
  if (exists) {
    return {
      ...state,
      excludeCharacterIds: state.excludeCharacterIds.filter(
        (id) => id !== characterId
      ),
    };
  }
  return {
    ...state,
    excludeCharacterIds: [...state.excludeCharacterIds, characterId],
    includeCharacterIds: state.includeCharacterIds.filter(
      (id) => id !== characterId
    ),
    highlightedCharacterIds: state.highlightedCharacterIds.filter(
      (id) => id !== characterId
    ),
  };
}

export function toggleHighlightCharacter(
  state: TeamFilterState,
  characterId: string
): TeamFilterState {
  const exists = state.highlightedCharacterIds.includes(characterId);
  if (exists) {
    return {
      ...state,
      highlightedCharacterIds: state.highlightedCharacterIds.filter(
        (id) => id !== characterId
      ),
    };
  }
  return {
    ...state,
    highlightedCharacterIds: [...state.highlightedCharacterIds, characterId],
    excludeCharacterIds: state.excludeCharacterIds.filter(
      (id) => id !== characterId
    ),
  };
}

export function toggleFilterAttribute(
  state: TeamFilterState,
  attribute: Attribute
): TeamFilterState {
  const exists = state.attributes.includes(attribute);
  return {
    ...state,
    attributes: exists
      ? state.attributes.filter((a) => a !== attribute)
      : [...state.attributes, attribute],
  };
}

export function toggleFilterSpecialty(
  state: TeamFilterState,
  specialty: Specialty
): TeamFilterState {
  const exists = state.specialties.includes(specialty);
  return {
    ...state,
    specialties: exists
      ? state.specialties.filter((s) => s !== specialty)
      : [...state.specialties, specialty],
  };
}

export function resolveMinStrength(
  state: Pick<TeamFilterState, 'strengthPreset' | 'customMinStrength'>,
  metaStrengthThreshold = 12
): number | undefined {
  switch (state.strengthPreset) {
    case 'all':
      return undefined;
    case 'ten':
      return 10;
    case 'meta':
      return metaStrengthThreshold;
    case 'fifteen':
      return 15;
    case 'custom': {
      const trimmed = state.customMinStrength.trim();
      if (!trimmed) return undefined;
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed) || parsed <= 3) return undefined;
      return parsed;
    }
  }
}

export function buildTeamFilterQuery(
  state: TeamFilterState,
  options?: {
    offset?: number;
    limit?: number;
    metaStrengthThreshold?: number;
    searchQueryOverride?: string;
  }
): TeamFilterQuery {
  const include = normalizePinnedCharacterIds(state.includeCharacterIds);
  const exclude = state.excludeCharacterIds.filter(Boolean);
  const highlighted = state.highlightedCharacterIds.filter(Boolean);
  const rawSearch = options?.searchQueryOverride ?? state.searchQuery;
  const trimmedSearch = rawSearch.trim();
  const minStrength = resolveMinStrength(
    state,
    options?.metaStrengthThreshold ?? 12
  );

  const query: TeamFilterQuery = {
    onlyIncludeBuilt: state.onlyIncludeBuilt,
    onlyIncludeReleased: state.onlyIncludeReleased,
    offset: Math.max(0, options?.offset ?? 0),
    limit: Math.max(1, options?.limit ?? DEFAULT_TEAMS_BATCH_LIMIT),
  };

  if (include.length > 0) {
    query.includeCharacterIds = include;
  }
  if (exclude.length > 0) {
    query.excludeCharacterIds = exclude;
  }
  if (highlighted.length > 0) {
    query.highlightedCharacterIds = highlighted;
    query.sortHighlightedToTop = state.sortHighlightedToTop;
  }
  if (state.attributes.length > 0) {
    query.attributes = state.attributes;
  }
  if (state.specialties.length > 0) {
    query.specialties = state.specialties;
  }
  if (minStrength !== undefined) {
    query.minStrength = minStrength;
  }
  if (trimmedSearch.length > 0) {
    query.searchQuery = trimmedSearch;
  }

  return query;
}

export function countActiveTeamFilters(state: TeamFilterState): number {
  let count = 0;
  if (state.onlyIncludeBuilt) count += 1;
  if (state.onlyIncludeReleased) count += 1;
  if (state.includeCharacterIds.length > 0) count += 1;
  if (state.excludeCharacterIds.length > 0) count += 1;
  if (state.highlightedCharacterIds.length > 0) count += 1;
  if (state.attributes.length > 0) count += 1;
  if (state.specialties.length > 0) count += 1;
  if (state.strengthPreset !== 'all') count += 1;
  if (state.searchQuery.trim().length > 0) count += 1;
  return count;
}

// --- Universal Buff ElementWeaknessBar <-> EffectBlock[] Synchronization ---

export function extractUniversalElementMod(blocks: readonly EffectBlock[]): {
  weak: Attribute[];
  resistant: Attribute[];
} {
  const weak: Attribute[] = [];
  const resistant: Attribute[] = [];
  for (const block of blocks) {
    if (block.type === 'elementMod' && block.enabled !== false) {
      weak.push(...block.weak);
      resistant.push(...block.resistant);
    }
  }
  return sanitizeElementModifiers(weak, resistant);
}

export function syncElementModInEffects(
  blocks: readonly EffectBlock[],
  next: { weak: readonly Attribute[]; resistant: readonly Attribute[] }
): EffectBlock[] {
  const clean = sanitizeElementModifiers(next.weak, next.resistant);
  const isEmpty = clean.weak.length === 0 && clean.resistant.length === 0;

  if (isEmpty) {
    return blocks.filter((block) => block.type !== 'elementMod');
  }

  const firstIdx = blocks.findIndex((block) => block.type === 'elementMod');
  if (firstIdx === -1) {
    const newBlock: ElementModEffectBlock = {
      type: 'elementMod',
      id: UNIVERSAL_ELEMENT_MOD_ID,
      label: 'Enemy Element Modifiers',
      enabled: true,
      weak: clean.weak,
      resistant: clean.resistant,
    };
    return [newBlock, ...blocks];
  }

  const nextBlocks: EffectBlock[] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i]!;
    if (block.type !== 'elementMod') {
      nextBlocks.push(block);
    } else if (i === firstIdx) {
      nextBlocks.push({
        ...block,
        enabled: true,
        weak: clean.weak,
        resistant: clean.resistant,
      });
    }
  }
  return nextBlocks;
}

export function applySampleBuffToUniversalEffects(
  currentBlocks: readonly EffectBlock[],
  incomingBlocks: readonly EffectBlock[],
  meta: Pick<SampleBuffApplyMeta, 'mode'>,
  applyMode: SampleBuffApplyMode = 'replace'
): EffectBlock[] {
  const incomingElementBlock = incomingBlocks.find(
    (b): b is ElementModEffectBlock => b.type === 'elementMod'
  );
  const incomingNonElementBlocks = incomingBlocks.filter(
    (b) => b.type !== 'elementMod'
  );

  if (applyMode === 'stack') {
    let next = [...currentBlocks];
    if (incomingElementBlock) {
      next = syncElementModInEffects(next, {
        weak: incomingElementBlock.weak,
        resistant: incomingElementBlock.resistant,
      });
    }
    return [...next, ...incomingNonElementBlocks];
  }

  // Replace mode:
  // - Full Boss applies both elementMod + mechanics cleanly.
  // - Element-only preset updates elementMod while keeping non-element buffs.
  // - Stage Buff / Mechanics preset replaces non-element buffs while keeping manual ElementWeaknessBar.
  if (meta.mode === 'fullBoss') {
    return [...incomingBlocks];
  }

  if (incomingElementBlock && incomingNonElementBlocks.length === 0) {
    return syncElementModInEffects(currentBlocks, {
      weak: incomingElementBlock.weak,
      resistant: incomingElementBlock.resistant,
    });
  }

  const existingElementBlock = currentBlocks.find(
    (b): b is ElementModEffectBlock => b.type === 'elementMod'
  );
  if (incomingElementBlock) {
    return [incomingElementBlock, ...incomingNonElementBlocks];
  }
  return existingElementBlock
    ? [existingElementBlock, ...incomingNonElementBlocks]
    : [...incomingNonElementBlocks];
}

// --- Display & Stats Formatting Helpers ---

export function formatScore(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '0.00';
  return value.toFixed(decimals);
}

export function formatSignedScore(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '0.00';
  const fixed = value.toFixed(decimals);
  if (value > 0 && !fixed.startsWith('-')) {
    return `+${fixed}`;
  }
  return fixed;
}

export function formatStatSnapshotValue(
  value: number | boolean | string
): string {
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'string') {
    return value.length > 0 ? value : '—';
  }
  if (!Number.isFinite(value)) return '0';
  if (Number.isInteger(value)) return String(value);
  return Number(value.toFixed(4)).toString();
}

export function filterTeamStatsEntries(
  teamStats: Record<string, number | boolean | string> | undefined,
  searchQuery: string
): Array<[string, number | boolean | string]> {
  if (!teamStats) return [];
  const entries = Object.entries(teamStats);
  const q = searchQuery.trim().toLowerCase();
  if (!q) return entries;
  return entries.filter(
    ([key, val]) =>
      key.toLowerCase().includes(q) || String(val).toLowerCase().includes(q)
  );
}
