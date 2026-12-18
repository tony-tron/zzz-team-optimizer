import {
  sanitizeElementModifiers,
  type SampleBuffApplyMeta,
} from '@/components/effects';
import type {
  Attribute,
  EffectBlock,
  ElementModEffectBlock,
  ResistantDmgPct,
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
      if (!Number.isFinite(parsed)) return undefined;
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
  resistantDmgPct: ResistantDmgPct;
} {
  const weak: Attribute[] = [];
  const resistant: Attribute[] = [];
  let resistantDmgPct: ResistantDmgPct = 20;
  for (const block of blocks) {
    if (block.type === 'elementMod' && block.enabled !== false) {
      weak.push(...block.weak);
      resistant.push(...block.resistant);
      if (block.resistantDmgPct === 40 && block.resistant.length > 0) {
        resistantDmgPct = 40;
      }
    }
  }
  const clean = sanitizeElementModifiers(weak, resistant);
  return {
    weak: clean.weak,
    resistant: clean.resistant,
    resistantDmgPct: clean.resistant.length > 0 ? resistantDmgPct : 20,
  };
}

export function syncElementModInEffects(
  blocks: readonly EffectBlock[],
  next: {
    weak: readonly Attribute[];
    resistant: readonly Attribute[];
    resistantDmgPct?: ResistantDmgPct;
  }
): EffectBlock[] {
  const clean = sanitizeElementModifiers(next.weak, next.resistant);
  const isEmpty = clean.weak.length === 0 && clean.resistant.length === 0;

  if (isEmpty) {
    return blocks.filter((block) => block.type !== 'elementMod');
  }

  const firstIdx = blocks.findIndex((block) => block.type === 'elementMod');
  const existingBlock =
    firstIdx >= 0 ? (blocks[firstIdx] as ElementModEffectBlock) : undefined;
  const resolvedResPct: ResistantDmgPct | undefined =
    clean.resistant.length > 0
      ? (next.resistantDmgPct ??
        (existingBlock?.resistantDmgPct === 40 ? 40 : 20))
      : undefined;

  if (firstIdx === -1) {
    const newBlock: ElementModEffectBlock = {
      type: 'elementMod',
      id: UNIVERSAL_ELEMENT_MOD_ID,
      label: 'Enemy Element Modifiers',
      enabled: true,
      weak: clean.weak,
      resistant: clean.resistant,
      ...(resolvedResPct === 40 ? { resistantDmgPct: 40 } : {}),
    };
    return [newBlock, ...blocks];
  }

  const nextBlocks: EffectBlock[] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i]!;
    if (block.type !== 'elementMod') {
      nextBlocks.push(block);
    } else if (i === firstIdx) {
      const { resistantDmgPct: _oldPct, ...restBlock } = block;
      nextBlocks.push({
        ...restBlock,
        enabled: true,
        weak: clean.weak,
        resistant: clean.resistant,
        ...(resolvedResPct === 40 ? { resistantDmgPct: 40 } : {}),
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
        resistantDmgPct: incomingElementBlock.resistantDmgPct,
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
      resistantDmgPct: incomingElementBlock.resistantDmgPct,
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

// --- Draggable Teams Scrollbar Math & Formatting Helpers ---

export const TEAMS_SCROLLBAR_MIN_THUMB_PX = 40;
export const TEAMS_SCROLLBAR_MIN_THUMB_TOUCH_PX = 48;

export interface TeamsScrollbarMetrics {
  overflows: boolean;
  ratio: number;
  thumbHeight: number;
  maxThumbOffset: number;
  thumbOffset: number;
  currentIndex: number;
  currentRank: number;
}

export function clampScrollRatio(ratio: number): number {
  if (Number.isNaN(ratio)) return 0;
  if (!Number.isFinite(ratio)) return ratio > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, ratio));
}

export function scrollRatioToIndex(ratio: number, totalCount: number): number {
  if (!Number.isFinite(totalCount) || totalCount <= 1) return 0;
  const maxIdx = Math.floor(totalCount) - 1;
  return Math.min(maxIdx, Math.max(0, Math.round(clampScrollRatio(ratio) * maxIdx)));
}

export function indexToScrollRatio(index: number, totalCount: number): number {
  if (!Number.isFinite(totalCount) || totalCount <= 1) return 0;
  const maxIdx = Math.floor(totalCount) - 1;
  const clampedIdx = Math.min(
    maxIdx,
    Math.max(0, Number.isFinite(index) ? Math.round(index) : 0)
  );
  return clampedIdx / maxIdx;
}

export function computeScrollRatioFromElement(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
  loadedCount: number,
  totalCount: number
): number {
  const maxScrollTop = Math.max(0, scrollHeight - clientHeight);
  if (maxScrollTop <= 0 || totalCount <= 1 || loadedCount <= 1) {
    return 0;
  }
  const loadedRatio = clampScrollRatio(scrollTop / maxScrollTop);
  if (loadedCount >= totalCount) {
    return loadedRatio;
  }
  const loadedFraction = (loadedCount - 1) / (totalCount - 1);
  return clampScrollRatio(loadedRatio * loadedFraction);
}

export function computeTargetScrollTop(
  ratio: number,
  scrollHeight: number,
  clientHeight: number,
  loadedCount: number,
  totalCount: number
): number {
  const maxScrollTop = Math.max(0, scrollHeight - clientHeight);
  if (maxScrollTop <= 0 || totalCount <= 1 || loadedCount <= 1) {
    return 0;
  }
  const clampedRatio = clampScrollRatio(ratio);
  if (loadedCount >= totalCount) {
    return clampedRatio * maxScrollTop;
  }
  const loadedFraction = (loadedCount - 1) / (totalCount - 1);
  if (loadedFraction <= 0) return 0;
  return clampScrollRatio(clampedRatio / loadedFraction) * maxScrollTop;
}

export function computeScrollbarMetrics(params: {
  ratio: number;
  trackHeight: number;
  viewportHeight: number;
  contentHeight: number;
  totalCount: number;
  loadedCount?: number;
  minThumbPx?: number;
}): TeamsScrollbarMetrics {
  const {
    ratio,
    trackHeight,
    viewportHeight,
    contentHeight,
    totalCount,
    loadedCount,
    minThumbPx = TEAMS_SCROLLBAR_MIN_THUMB_PX,
  } = params;

  const safeTotal =
    Number.isFinite(totalCount) && totalCount > 0 ? Math.floor(totalCount) : 0;
  const safeLoaded =
    loadedCount !== undefined && Number.isFinite(loadedCount)
      ? Math.max(0, Math.floor(loadedCount))
      : safeTotal;
  const safeTrack =
    Number.isFinite(trackHeight) && trackHeight > 0 ? trackHeight : 0;
  const safeViewport =
    Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 0;
  const safeContent =
    Number.isFinite(contentHeight) && contentHeight > 0 ? contentHeight : 0;

  const effectiveContentHeight =
    safeLoaded > 0 && safeTotal > safeLoaded
      ? safeContent * (safeTotal / safeLoaded)
      : safeContent;

  const overflows =
    safeTotal > 1 &&
    safeLoaded > 0 &&
    safeViewport > 0 &&
    (effectiveContentHeight > safeViewport + 1 || safeTotal > safeLoaded);

  const clampedRatio = overflows ? clampScrollRatio(ratio) : 0;

  const visibleFraction =
    effectiveContentHeight > 0
      ? Math.min(1, safeViewport / effectiveContentHeight)
      : 1;
  const clampedMinThumb =
    safeTrack > 0 ? Math.min(safeTrack, Math.max(16, minThumbPx)) : 0;
  const rawThumbHeight = Math.round(safeTrack * visibleFraction);
  const thumbHeight =
    safeTrack > 0
      ? Math.min(safeTrack, Math.max(clampedMinThumb, rawThumbHeight))
      : 0;

  const maxThumbOffset = Math.max(0, safeTrack - thumbHeight);
  const thumbOffset = clampedRatio * maxThumbOffset;
  const currentIndex = scrollRatioToIndex(clampedRatio, safeTotal);
  const currentRank = safeTotal > 0 ? currentIndex + 1 : 0;

  return {
    overflows,
    ratio: clampedRatio,
    thumbHeight,
    maxThumbOffset,
    thumbOffset,
    currentIndex,
    currentRank,
  };
}

export function computeRatioFromPointerPosition(
  pointerClientY: number,
  trackTop: number,
  trackHeight: number,
  thumbHeight: number,
  grabOffsetPx: number
): number {
  const maxThumbOffset = Math.max(0, trackHeight - thumbHeight);
  if (maxThumbOffset <= 0 || !Number.isFinite(pointerClientY)) {
    return 0;
  }
  const desiredThumbTop = pointerClientY - trackTop - grabOffsetPx;
  return clampScrollRatio(desiredThumbTop / maxThumbOffset);
}

export function computeFloatingPillTop(
  thumbOffset: number,
  thumbHeight: number,
  trackHeight: number,
  pillHeight = 32,
  edgePadding = 6
): number {
  if (!Number.isFinite(trackHeight) || trackHeight <= 0) {
    return edgePadding;
  }
  const thumbCenter = thumbOffset + thumbHeight / 2;
  const idealTop = thumbCenter - pillHeight / 2;
  const maxTop = Math.max(edgePadding, trackHeight - pillHeight - edgePadding);
  return Math.min(maxTop, Math.max(edgePadding, Math.round(idealTop)));
}

export function computeScrollbarPageStep(
  totalCount: number,
  visibleRows: number
): number {
  const safeTotal =
    Number.isFinite(totalCount) && totalCount > 0 ? Math.floor(totalCount) : 1;
  const safeVisible = Math.max(
    1,
    Number.isFinite(visibleRows) ? Math.floor(visibleRows) : 1
  );
  if (safeTotal <= safeVisible * 25) {
    return safeVisible;
  }
  return Math.max(safeVisible, Math.round(safeTotal * 0.05));
}

export function computeKeyboardNextIndex(
  key: string,
  currentIndex: number,
  totalCount: number,
  pageStep: number
): number | null {
  if (!Number.isFinite(totalCount) || totalCount <= 1) return null;
  const maxIdx = Math.floor(totalCount) - 1;
  const safeCurrent = Math.min(
    maxIdx,
    Math.max(0, Number.isFinite(currentIndex) ? Math.floor(currentIndex) : 0)
  );
  const safePage = Math.max(
    1,
    Number.isFinite(pageStep) ? Math.floor(pageStep) : 1
  );

  switch (key) {
    case 'Home':
      return 0;
    case 'End':
      return maxIdx;
    case 'ArrowUp':
      return Math.max(0, safeCurrent - 1);
    case 'ArrowDown':
      return Math.min(maxIdx, safeCurrent + 1);
    case 'PageUp':
      return Math.max(0, safeCurrent - safePage);
    case 'PageDown':
      return Math.min(maxIdx, safeCurrent + safePage);
    default:
      return null;
  }
}

export function formatScrollbarReadout(
  rank: number,
  totalCount: number,
  strength?: number | null
): string {
  const safeTotal =
    Number.isFinite(totalCount) && totalCount > 0 ? Math.floor(totalCount) : 0;
  const safeRank =
    safeTotal > 0
      ? Math.min(safeTotal, Math.max(1, Math.floor(rank)))
      : 0;
  const base = `#${safeRank.toLocaleString()} / ${safeTotal.toLocaleString()}`;
  if (typeof strength === 'number' && Number.isFinite(strength)) {
    return `${base} · ${formatScore(strength)}`;
  }
  return base;
}

