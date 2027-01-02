import { getTierStampMeta } from '@/components/ui';
import { CANONICAL_ROTATIONS } from '@/data';
import {
  EXPECTED_PULLS_LIMITED_CHARACTER,
  EXPECTED_PULLS_LIMITED_WENGINE,
  defaultInvestmentForCharacter,
  getEffectiveAgentInvestment,
  getSigWEngineBuildEase,
  isFreeInvestmentCharacter,
  isStandardSRankBaseline,
  resolveWEnginePhase,
  type SigWEngineBuildEaseInfo,
} from '@/engine';
import {
  formatEndgamePresetShortTag,
  getActiveEndgameThreeTeamRotations,
} from '@/features/tier-list/tierListHelpers';
import {
  isCharacterOnBanner,
  type AccountBenchmarkConfig,
  type AccountStrengthSummary,
  type AgentInvestment,
  type Attribute,
  type Character,
  type DistinctTeamsCombination,
  type EndgamePreset,
  type EndgamePresetBreakdownEntry,
  type EndgameVerticalUpgradeEntry,
  type EndgameWhoToBuildEntry,
  type MindscapeLevel,
  type PullAdvisorCategory,
  type PullUpgradeKind,
  type PullUpgradeOption,
  type ResolvedAgentInvestment,
  type Specialty,
  type SynergyDuoRecommendation,
  type TierListResult,
  type WEnginePhase,
  type WhatIfSimulationResult,
  type WhoToBuildRecommendation,
} from '@/types';

export const COMBINED_SD5_DA_PRESET_ID = 'combined-sd5-da';
export const COMBINED_SD5_DA_PRESET_NAME =
  'Shiyu F5 + Deadly Assault (Combined)';

export interface WhoToBuildFilterState {
  onlyReleased: boolean;
  onlyOnBanner?: boolean;
  searchQuery: string;
  attributes: readonly Attribute[];
  specialties: readonly Specialty[];
  agentIds?: readonly string[];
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

export type WhatIfPoolFilter =
  | 'unbuilt'
  | 'built'
  | 'upcoming'
  | 'all'
  | 'released';

export type PullAdvisorScope = 'all' | 'horizontal' | 'vertical';

export type GeneralPullTab = PullAdvisorScope;

export type GeneralPullSortBy = 'deltaAccountStrengthPerPull' | 'deltaAccountStrength';

export type EndgamePullSortBy = 'deltaSortScore' | 'deltaSortScorePerPull';

export interface AccountStrengthFocusTarget {
  kind: 'element' | 'pillar';
  id: string;
  label: string;
}

export interface AccountStrengthCellGain {
  kind: 'element' | 'pillar';
  id: string;
  label: string;
  delta: number;
}

export interface GeneralPullAdvisorFilterState {
  scope: GeneralPullTab;
  sortBy?: GeneralPullSortBy;
  includeTwoPulls: boolean;
  onlyReleased: boolean;
  onlyOnBanner?: boolean;
  searchQuery: string;
  attributes: readonly Attribute[];
  specialties: readonly Specialty[];
  agentIds?: readonly string[];
  focusTarget?: AccountStrengthFocusTarget | null;
}

export interface RankedPullUpgradeItem {
  rank: number;
  option: PullUpgradeOption;
  character: Character;
}

export interface UnifiedEndgamePullItem {
  id: string;
  rank: number;
  category: PullAdvisorCategory;
  upgradeKind: PullUpgradeKind;
  characterId: string;
  character: Character;
  label: string;
  pullCost: number;
  costLabel: string;
  fromInvestment: ResolvedAgentInvestment | null;
  toInvestment: ResolvedAgentInvestment;
  baselineSortScore: number;
  newSortScore: number;
  deltaSortScore: number;
  deltaSortScorePerPull: number;
  baselineTotalStrength: number;
  newTotalStrength: number;
  deltaTotalStrength: number;
  deltaTotalStrengthPerPull: number;
  baselineMinStrength: number;
  newMinStrength: number;
  deltaMinStrength: number;
  unlockedFirstClear: boolean;
  improvedSlotNames: string[];
  bestLineup: DistinctTeamsCombination | null;
  perPresetBreakdown?: EndgamePresetBreakdownEntry[];
}

export interface WhatIfPresetPick {
  characterId: string;
  label?: string;
  investment?: ResolvedAgentInvestment;
}

export function computeEndgameDeltaPct(
  delta: number,
  baseline: number
): number | null {
  if (!Number.isFinite(baseline) || baseline <= 0.0001) return null;
  return (delta / baseline) * 100;
}

export function formatEndgameSignedPct(pct: number, decimals = 1): string {
  if (pct > 0.005) return `+${pct.toFixed(decimals)}%`;
  if (pct < -0.005) return `${pct.toFixed(decimals)}%`;
  return `${(0).toFixed(decimals)}%`;
}

export interface EndgamePullFilterState {
  scope: PullAdvisorScope;
  sortBy: EndgamePullSortBy;
  includeTwoPulls: boolean;
  onlyOnBanner?: boolean;
  searchQuery?: string;
  attributes?: readonly Attribute[];
  specialties?: readonly Specialty[];
  agentIds?: readonly string[];
  currentInvestments?: Readonly<Record<string, AgentInvestment>>;
  applyInvestments?: boolean;
  horizontalTwoPullRecommendations?: readonly EndgameVerticalUpgradeEntry[];
}

export interface EndgameAdvisorPresetCatalog {
  combinedPair: EndgamePreset[];
  individualPresets: EndgamePreset[];
  defaultPresetId: string;
}

/**
 * Builds the Target Endgame Rotation catalog with Combined Shiyu F5 + Deadly Assault
 * as default (skipping 2-team Frontier 4 from the combined pair), followed by individual
 * active presets (Deadly Assault, Shiyu F5, Shiyu F4) and any user custom presets.
 */
export function buildEndgameAdvisorPresetCatalog(
  canonicalRotations: readonly EndgamePreset[] = CANONICAL_ROTATIONS.rotations,
  customPresets: readonly EndgamePreset[] = []
): EndgameAdvisorPresetCatalog {
  const { presets: combinedPair } =
    getActiveEndgameThreeTeamRotations(canonicalRotations);

  const activeCanonical = canonicalRotations.filter(
    (r) =>
      r.active &&
      (r.mode === 'shiyu-frontier-4' ||
        r.mode === 'shiyu-frontier-5' ||
        r.mode === 'deadly-assault')
  );
  const baseList =
    activeCanonical.length > 0
      ? activeCanonical
      : canonicalRotations.slice(0, 3);

  const presetOrder = (preset: EndgamePreset): number => {
    if (preset.mode === 'deadly-assault') {
      return preset.subMode === 'adversity' ? 1 : 0;
    }
    if (preset.mode === 'shiyu-frontier-5') return 2;
    if (preset.mode === 'shiyu-frontier-4') return 3;
    return 4;
  };

  const orderedBase = [...baseList].sort(
    (a, b) => presetOrder(a) - presetOrder(b)
  );
  const seen = new Set(orderedBase.map((p) => p.id));
  const individualPresets = [...orderedBase];
  for (const custom of customPresets) {
    if (!seen.has(custom.id)) {
      individualPresets.push(custom);
      seen.add(custom.id);
    }
  }

  const defaultPresetId =
    combinedPair.length >= 2
      ? COMBINED_SD5_DA_PRESET_ID
      : (individualPresets[0]?.id ?? '');

  return {
    combinedPair,
    individualPresets,
    defaultPresetId,
  };
}

export { formatEndgamePresetShortTag };

export function getCharacterSigWEngineName(
  character: Character
): string | undefined {
  const mods = character.investmentModifiers;
  if (!mods) return undefined;
  if (typeof mods.sigWEngineName === 'string' && mods.sigWEngineName.trim()) {
    return mods.sigWEngineName.trim();
  }
  const sigObj = mods.sigWEngine as { wEngineName?: unknown } | undefined;
  if (
    sigObj &&
    !Array.isArray(sigObj) &&
    typeof sigObj.wEngineName === 'string' &&
    sigObj.wEngineName.trim()
  ) {
    return sigObj.wEngineName.trim();
  }
  return undefined;
}

export function getPullOptionBuildEase(
  option: {
    upgradeKind: PullUpgradeKind;
    fromInvestment: ResolvedAgentInvestment | null;
    toInvestment: ResolvedAgentInvestment;
  },
  character: Character
): SigWEngineBuildEaseInfo | null {
  const ease = getSigWEngineBuildEase(character);
  if (!ease) return null;
  const fromW = option.fromInvestment
    ? resolveWEnginePhase(option.fromInvestment, 0)
    : 0;
  const toW = resolveWEnginePhase(option.toInvestment, 0);
  if (
    (option.upgradeKind === 'sigWEngine' ||
      option.upgradeKind === 'comboUpgrade') &&
    fromW === 0 &&
    toW >= 1
  ) {
    return ease;
  }
  if (
    option.upgradeKind === 'newAgent' &&
    !isFreeInvestmentCharacter(character) &&
    character.rank === 'S' &&
    toW >= 1
  ) {
    return ease;
  }
  return null;
}

export function formatAgentInvestmentShort(
  inv: AgentInvestment,
  character?: Character
): string {
  const fallback: ResolvedAgentInvestment = character
    ? defaultInvestmentForCharacter(character)
    : {
        mindscape: 0 as MindscapeLevel,
        wEnginePhase: 0 as WEnginePhase,
        hasSigWEngine: false,
      };
  const m = inv.mindscape ?? fallback.mindscape;
  const w = resolveWEnginePhase(inv, fallback.wEnginePhase);
  const baseLabel = `M${m}W${w}`;
  const pot = inv.potential ?? fallback.potential;
  if (pot !== undefined) {
    return `${baseLabel}P${pot}`;
  }
  return baseLabel;
}

export function formatPullUpgradeBadgeLabel(
  option: {
    upgradeKind: PullUpgradeKind;
    label: string;
    fromInvestment: ResolvedAgentInvestment | null;
    toInvestment: ResolvedAgentInvestment;
  },
  character: Character
): string {
  if (option.upgradeKind === 'newAgent') {
    if (isFreeInvestmentCharacter(character)) {
      return `New Agent · M${option.toInvestment.mindscape}W${option.toInvestment.wEnginePhase} Free`;
    }
    if (character.rank === 'A') {
      return 'New Agent · A-Rank';
    }
    return `New Agent · M${option.toInvestment.mindscape}W${option.toInvestment.wEnginePhase}`;
  }
  if (option.upgradeKind === 'potential') {
    const fromP = option.fromInvestment?.potential ?? 0;
    const toP = option.toInvestment.potential ?? 6;
    return `P${fromP} → P${toP} · Awakened Potential`;
  }
  if (option.upgradeKind === 'sigWEngine') {
    const sigName = getCharacterSigWEngineName(character);
    const fromW = option.fromInvestment
      ? resolveWEnginePhase(option.fromInvestment, 0)
      : 0;
    const toW = resolveWEnginePhase(option.toInvestment, 1);
    const stepLabel = `W${fromW} → W${toW}`;
    return sigName ? `${stepLabel} · ${sigName}` : `${stepLabel} · Sig W-Engine`;
  }
  if (option.upgradeKind === 'comboUpgrade') {
    const fromM = option.fromInvestment?.mindscape ?? 0;
    const fromW = option.fromInvestment
      ? resolveWEnginePhase(option.fromInvestment, 0)
      : 0;
    const toM = option.toInvestment.mindscape;
    const toW = resolveWEnginePhase(option.toInvestment, 1);
    const sigName = getCharacterSigWEngineName(character);
    const stepLabel = `M${fromM}W${fromW} → M${toM}W${toW}`;
    return sigName ? `${stepLabel} · ${sigName}` : stepLabel;
  }
  const fromM = option.fromInvestment?.mindscape ?? 0;
  const toM = option.toInvestment.mindscape;
  return `M${fromM} → M${toM}`;
}

export function buildDefaultWhatIfInvestment(
  character: Character,
  builtIdSet: ReadonlySet<string>,
  currentInvestments?: Readonly<Record<string, AgentInvestment>>,
  applyInvestments = true
): ResolvedAgentInvestment {
  if (!builtIdSet.has(character.id)) {
    return isStandardSRankBaseline(character)
      ? getEffectiveAgentInvestment(character, currentInvestments, applyInvestments)
      : defaultInvestmentForCharacter(character);
  }

  const current = getEffectiveAgentInvestment(
    character,
    currentInvestments,
    applyInvestments
  );
  if (isFreeInvestmentCharacter(character)) {
    if (current.potential !== undefined && current.potential < 6) {
      return { ...current, potential: 6 };
    }
    return { ...current };
  }
  if (current.wEnginePhase === 0) {
    return {
      ...current,
      wEnginePhase: 1,
      hasSigWEngine: true,
    };
  }
  if (current.mindscape < 6) {
    return {
      ...current,
      mindscape: (current.mindscape + 1) as MindscapeLevel,
    };
  }
  if (current.wEnginePhase < 5) {
    const nextW = (current.wEnginePhase + 1) as WEnginePhase;
    return {
      ...current,
      wEnginePhase: nextW,
      hasSigWEngine: true,
    };
  }
  if (current.potential !== undefined && current.potential < 6) {
    return {
      ...current,
      potential: 6,
    };
  }
  return { ...current };
}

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
  _builtIdSet?: ReadonlySet<string>,
  maxSelection = 8
): string[] {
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
    const isBuilt = builtIdSet.has(char.id);
    if (poolFilter === 'unbuilt' && isBuilt) return false;
    if (poolFilter === 'built' && !isBuilt) return false;
    if (poolFilter === 'released' && (isBuilt || !char.released)) return false;
    if (poolFilter === 'upcoming' && (isBuilt || char.released)) return false;

    if (!query) return true;

    const sigName = getCharacterSigWEngineName(char)?.toLowerCase() ?? '';
    return (
      char.name.toLowerCase().includes(query) ||
      char.id.toLowerCase().includes(query) ||
      char.attribute.toLowerCase().includes(query) ||
      char.specialty.toLowerCase().includes(query) ||
      char.faction.toLowerCase().includes(query) ||
      sigName.includes(query) ||
      char.tags.some((t) => t.toLowerCase().includes(query))
    );
  });
}

export function isOnBannerPullOption(
  character: Pick<Character, 'rank' | 'onBanner' | 'bannerEndDate'>,
  upgradeKind?: PullUpgradeKind,
  referenceDateIso?: string
): boolean {
  if (!isCharacterOnBanner(character, referenceDateIso)) return false;
  if (upgradeKind === 'potential') return false;
  return true;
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
  const agentIdSet =
    filters.agentIds && filters.agentIds.length > 0
      ? new Set(filters.agentIds)
      : null;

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
    if (filters.onlyOnBanner && !isOnBannerPullOption(char, 'newAgent')) continue;
    if (agentIdSet && !agentIdSet.has(char.id)) continue;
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

export function getOptionFocusCellDelta(
  option: PullUpgradeOption,
  focusTarget: AccountStrengthFocusTarget
): number {
  if (focusTarget.kind === 'element') {
    return option.accountStrengthElementDeltas?.[focusTarget.id] ?? 0;
  }
  return option.accountStrengthPillarDeltas?.[focusTarget.id] ?? 0;
}

export function getOptionFocusCellDeltaPerPull(
  option: PullUpgradeOption,
  focusTarget: AccountStrengthFocusTarget
): number {
  const delta = getOptionFocusCellDelta(option, focusTarget);
  const costDiv = option.pullCost > 0 ? option.pullCost : 1;
  return Math.round((delta / costDiv) * 100) / 100;
}

export function getTopAccountStrengthCellGains(
  option: PullUpgradeOption,
  summary?: AccountStrengthSummary | null,
  maxCount = 3,
  minDelta = 0.35
): AccountStrengthCellGain[] {
  const gains: AccountStrengthCellGain[] = [];
  const pillarLabelById = new Map(
    (summary?.pillars ?? []).map((p) => [p.id, p.label])
  );
  const elementLabelById = new Map(
    (summary?.elements ?? []).map((e) => [e.id, e.label])
  );

  for (const [id, delta] of Object.entries(
    option.accountStrengthPillarDeltas ?? {}
  )) {
    if (typeof delta === 'number' && Number.isFinite(delta) && delta >= minDelta) {
      gains.push({
        kind: 'pillar',
        id,
        label: pillarLabelById.get(id) ?? id.charAt(0).toUpperCase() + id.slice(1),
        delta,
      });
    }
  }
  for (const [id, delta] of Object.entries(
    option.accountStrengthElementDeltas ?? {}
  )) {
    if (typeof delta === 'number' && Number.isFinite(delta) && delta >= minDelta) {
      gains.push({
        kind: 'element',
        id,
        label:
          elementLabelById.get(id) ?? id.charAt(0).toUpperCase() + id.slice(1),
        delta,
      });
    }
  }

  gains.sort(
    (a, b) =>
      b.delta - a.delta ||
      (a.kind === 'pillar' ? 0 : 1) - (b.kind === 'pillar' ? 0 : 1) ||
      a.label.localeCompare(b.label)
  );
  return gains.slice(0, maxCount);
}

export function filterAndSortGeneralPullOptions(
  options: readonly PullUpgradeOption[],
  charactersById: ReadonlyMap<string, Character>,
  filters: GeneralPullAdvisorFilterState
): RankedPullUpgradeItem[] {
  const query = filters.searchQuery.trim().toLowerCase();
  const sortBy: GeneralPullSortBy =
    filters.sortBy ?? 'deltaAccountStrengthPerPull';
  const focusTarget = filters.focusTarget ?? null;
  const attrSet =
    filters.attributes.length > 0 ? new Set(filters.attributes) : null;
  const specSet =
    filters.specialties.length > 0 ? new Set(filters.specialties) : null;
  const agentIdSet =
    filters.agentIds && filters.agentIds.length > 0
      ? new Set(filters.agentIds)
      : null;

  const eligible: Array<{ option: PullUpgradeOption; character: Character }> = [];
  for (const option of options) {
    const character = charactersById.get(option.characterId);
    if (!character) continue;
    if (filters.scope !== 'all' && option.category !== filters.scope) {
      continue;
    }
    if (
      !filters.includeTwoPulls &&
      character.rank === 'S' &&
      option.pullCost > 1 + 1e-6
    ) {
      continue;
    }
    if (filters.onlyReleased && !character.released) {
      continue;
    }
    if (focusTarget && getOptionFocusCellDelta(option, focusTarget) <= 0.005) {
      continue;
    }
    eligible.push({ option, character });
  }

  eligible.sort((aEntry, bEntry) => {
    const a = aEntry.option;
    const b = bEntry.option;

    if (focusTarget) {
      const aFocus = getOptionFocusCellDelta(a, focusTarget);
      const bFocus = getOptionFocusCellDelta(b, focusTarget);
      const aFocusPerPull = getOptionFocusCellDeltaPerPull(a, focusTarget);
      const bFocusPerPull = getOptionFocusCellDeltaPerPull(b, focusTarget);
      const focusDiff =
        sortBy === 'deltaAccountStrength'
          ? bFocus - aFocus || bFocusPerPull - aFocusPerPull
          : bFocusPerPull - aFocusPerPull || bFocus - aFocus;
      if (focusDiff !== 0) return focusDiff;
    }

    const primaryDiff =
      sortBy === 'deltaAccountStrength'
        ? (b.deltaAccountStrength ?? 0) - (a.deltaAccountStrength ?? 0) ||
          (b.deltaAccountStrengthPerPull ?? 0) -
            (a.deltaAccountStrengthPerPull ?? 0)
        : (b.deltaAccountStrengthPerPull ?? 0) -
            (a.deltaAccountStrengthPerPull ?? 0) ||
          (b.deltaAccountStrength ?? 0) - (a.deltaAccountStrength ?? 0);
    return (
      primaryDiff ||
      (b.tierScore ?? 0) - (a.tierScore ?? 0) ||
      (b.deltaTierScorePctPerPull ?? 0) - (a.deltaTierScorePctPerPull ?? 0) ||
      b.deltaTop3PerPull - a.deltaTop3PerPull ||
      a.id.localeCompare(b.id)
    );
  });

  const ranked: RankedPullUpgradeItem[] = [];
  for (let i = 0; i < eligible.length; i += 1) {
    const { option, character } = eligible[i]!;
    if (
      filters.onlyOnBanner &&
      !isOnBannerPullOption(character, option.upgradeKind)
    ) {
      continue;
    }
    if (agentIdSet && !agentIdSet.has(character.id)) continue;
    if (attrSet && !attrSet.has(character.attribute)) continue;
    if (specSet && !specSet.has(character.specialty)) continue;

    if (query) {
      const sigName = getCharacterSigWEngineName(character)?.toLowerCase() ?? '';
      const badgeLabel = formatPullUpgradeBadgeLabel(option, character).toLowerCase();
      const matches =
        character.name.toLowerCase().includes(query) ||
        character.id.toLowerCase().includes(query) ||
        character.faction.toLowerCase().includes(query) ||
        character.attribute.toLowerCase().includes(query) ||
        character.specialty.toLowerCase().includes(query) ||
        option.label.toLowerCase().includes(query) ||
        badgeLabel.includes(query) ||
        sigName.includes(query) ||
        character.tags.some((t) => t.toLowerCase().includes(query));
      if (!matches) continue;
    }

    ranked.push({
      rank: i + 1,
      option,
      character,
    });
  }

  return ranked;
}

export function mergeAndSortEndgamePullOptions(
  recommendations: readonly EndgameWhoToBuildEntry[],
  verticalRecommendations: readonly EndgameVerticalUpgradeEntry[] | undefined,
  charactersById: ReadonlyMap<string, Character>,
  filters: EndgamePullFilterState
): UnifiedEndgamePullItem[] {
  const combined: Omit<UnifiedEndgamePullItem, 'rank'>[] = [];
  const agentIdSet =
    filters.agentIds && filters.agentIds.length > 0
      ? new Set(filters.agentIds)
      : null;

  if (filters.scope !== 'vertical') {
    for (const rec of recommendations) {
      const character = charactersById.get(rec.characterId);
      if (!character) continue;
      const isFree = isFreeInvestmentCharacter(character);
      const isStandard = isStandardSRankBaseline(character);
      const toInvestment = isStandard
        ? getEffectiveAgentInvestment(
            character,
            filters.currentInvestments,
            filters.applyInvestments ?? true
          )
        : defaultInvestmentForCharacter(character);
      const pullCost = isFree ? 0 : character.rank === 'A' ? 0 : 1;
      const costLabel = isFree
        ? 'Free (M6W5)'
        : character.rank === 'A'
          ? 'A-Rank (M6W5)'
          : '~93 pulls';
      const invTag = `M${toInvestment.mindscape}W${toInvestment.wEnginePhase}`;
      const label = isFree
        ? `New Agent · ${invTag} Free`
        : character.rank === 'A'
          ? 'New Agent · A-Rank'
          : `New Agent · ${invTag}`;

      combined.push({
        id: `new:${character.id}`,
        category: 'horizontal',
        upgradeKind: 'newAgent',
        characterId: character.id,
        character,
        label,
        pullCost,
        costLabel,
        fromInvestment: null,
        toInvestment,
        baselineSortScore: rec.baselineSortScore,
        newSortScore: rec.newSortScore,
        deltaSortScore: rec.deltaSortScore,
        deltaSortScorePerPull: rec.deltaSortScore,
        baselineTotalStrength: rec.baselineTotalStrength,
        newTotalStrength: rec.newTotalStrength,
        deltaTotalStrength: rec.deltaTotalStrength,
        deltaTotalStrengthPerPull: rec.deltaTotalStrength,
        baselineMinStrength: rec.baselineMinStrength,
        newMinStrength: rec.newMinStrength,
        deltaMinStrength: rec.deltaMinStrength,
        unlockedFirstClear: rec.unlockedFirstClear,
        improvedSlotNames: rec.improvedSlotNames,
        bestLineup: rec.bestLineup,
        perPresetBreakdown: rec.perPresetBreakdown,
      });
    }

    if (filters.includeTwoPulls && filters.horizontalTwoPullRecommendations) {
      for (const h2 of filters.horizontalTwoPullRecommendations) {
        const character = charactersById.get(h2.characterId);
        if (!character) continue;
        combined.push({
          id: h2.id,
          category: 'horizontal',
          upgradeKind: h2.upgradeKind,
          characterId: character.id,
          character,
          label: h2.label,
          pullCost: h2.pullCost,
          costLabel: h2.costLabel,
          fromInvestment: h2.fromInvestment,
          toInvestment: h2.toInvestment,
          baselineSortScore: h2.baselineSortScore,
          newSortScore: h2.newSortScore,
          deltaSortScore: h2.deltaSortScore,
          deltaSortScorePerPull: h2.deltaSortScorePerPull,
          baselineTotalStrength: h2.baselineTotalStrength,
          newTotalStrength: h2.newTotalStrength,
          deltaTotalStrength: h2.deltaTotalStrength,
          deltaTotalStrengthPerPull: h2.deltaTotalStrengthPerPull,
          baselineMinStrength: h2.baselineMinStrength,
          newMinStrength: h2.newMinStrength,
          deltaMinStrength: h2.deltaMinStrength,
          unlockedFirstClear: h2.unlockedFirstClear,
          improvedSlotNames: h2.improvedSlotNames,
          bestLineup: h2.bestLineup,
          perPresetBreakdown: h2.perPresetBreakdown,
        });
      }
    }
  }

  if (filters.scope !== 'horizontal' && verticalRecommendations) {
    for (const ver of verticalRecommendations) {
      const character = charactersById.get(ver.characterId);
      if (!character) continue;
      if (
        !filters.includeTwoPulls &&
        ver.pullCost > 1 + 1e-6 &&
        character.rank === 'S'
      ) {
        continue;
      }

      combined.push({
        id: ver.id,
        category: 'vertical',
        upgradeKind: ver.upgradeKind,
        characterId: character.id,
        character,
        label: ver.label,
        pullCost: ver.pullCost,
        costLabel: ver.costLabel,
        fromInvestment: ver.fromInvestment,
        toInvestment: ver.toInvestment,
        baselineSortScore: ver.baselineSortScore,
        newSortScore: ver.newSortScore,
        deltaSortScore: ver.deltaSortScore,
        deltaSortScorePerPull: ver.deltaSortScorePerPull,
        baselineTotalStrength: ver.baselineTotalStrength,
        newTotalStrength: ver.newTotalStrength,
        deltaTotalStrength: ver.deltaTotalStrength,
        deltaTotalStrengthPerPull: ver.deltaTotalStrengthPerPull,
        baselineMinStrength: ver.baselineMinStrength,
        newMinStrength: ver.newMinStrength,
        deltaMinStrength: ver.deltaMinStrength,
        unlockedFirstClear: ver.unlockedFirstClear,
        improvedSlotNames: ver.improvedSlotNames,
        bestLineup: ver.bestLineup,
        perPresetBreakdown: ver.perPresetBreakdown,
      });
    }
  }

  combined.sort((a, b) => {
    if (filters.sortBy === 'deltaSortScorePerPull') {
      return (
        Number(b.unlockedFirstClear) - Number(a.unlockedFirstClear) ||
        b.deltaSortScorePerPull - a.deltaSortScorePerPull ||
        b.deltaSortScore - a.deltaSortScore ||
        b.deltaMinStrength - a.deltaMinStrength ||
        b.deltaTotalStrength - a.deltaTotalStrength ||
        a.id.localeCompare(b.id)
      );
    }
    return (
      Number(b.unlockedFirstClear) - Number(a.unlockedFirstClear) ||
      b.deltaSortScore - a.deltaSortScore ||
      b.deltaSortScorePerPull - a.deltaSortScorePerPull ||
      b.deltaMinStrength - a.deltaMinStrength ||
      b.deltaTotalStrength - a.deltaTotalStrength ||
      a.id.localeCompare(b.id)
    );
  });

  const ranked = combined.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));

  const query = filters.searchQuery?.trim().toLowerCase() ?? '';
  const attrSet =
    filters.attributes && filters.attributes.length > 0
      ? new Set(filters.attributes)
      : null;
  const specSet =
    filters.specialties && filters.specialties.length > 0
      ? new Set(filters.specialties)
      : null;

  if (!agentIdSet && !filters.onlyOnBanner && !attrSet && !specSet && !query) {
    return ranked;
  }
  return ranked.filter((item) => {
    const char = item.character;
    if (agentIdSet && !agentIdSet.has(item.characterId)) return false;
    if (
      filters.onlyOnBanner &&
      !isOnBannerPullOption(char, item.upgradeKind)
    ) {
      return false;
    }
    if (attrSet && !attrSet.has(char.attribute)) return false;
    if (specSet && !specSet.has(char.specialty)) return false;
    if (query) {
      const sigName = getCharacterSigWEngineName(char)?.toLowerCase() ?? '';
      const badgeLabel = formatPullUpgradeBadgeLabel(item, char).toLowerCase();
      const matches =
        char.name.toLowerCase().includes(query) ||
        char.id.toLowerCase().includes(query) ||
        char.faction.toLowerCase().includes(query) ||
        char.attribute.toLowerCase().includes(query) ||
        char.specialty.toLowerCase().includes(query) ||
        item.label.toLowerCase().includes(query) ||
        badgeLabel.includes(query) ||
        sigName.includes(query) ||
        char.tags.some((t) => t.toLowerCase().includes(query));
      if (!matches) return false;
    }
    return true;
  });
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

export interface WhatIfBundleExpectedPulls {
  characterPullUnits: number;
  wEnginePullUnits: number;
  totalPullUnits: number;
  totalExpectedPulls: number;
}

export function estimateWhatIfBundleExpectedPulls(options: {
  selectedIds: readonly string[];
  charactersById: ReadonlyMap<string, Character>;
  builtIdSet: ReadonlySet<string>;
  whatIfInvestments?: Readonly<Record<string, AgentInvestment>>;
  currentInvestments?: Readonly<Record<string, AgentInvestment>>;
  applyInvestments?: boolean;
}): WhatIfBundleExpectedPulls {
  const {
    selectedIds,
    charactersById,
    builtIdSet,
    whatIfInvestments,
    currentInvestments,
    applyInvestments = true,
  } = options;

  let characterPullUnits = 0;
  let wEnginePullUnits = 0;

  for (const cid of selectedIds) {
    const char = charactersById.get(cid);
    if (!char || isFreeInvestmentCharacter(char) || char.rank !== 'S') {
      continue;
    }
    const isBuilt = builtIdSet.has(cid);
    const fallback = buildDefaultWhatIfInvestment(
      char,
      builtIdSet,
      currentInvestments,
      applyInvestments
    );
    const override = whatIfInvestments?.[cid];
    const toInv: ResolvedAgentInvestment = override
      ? (() => {
          const wEnginePhase = resolveWEnginePhase(
            override,
            fallback.wEnginePhase
          );
          const pot =
            override.potential !== undefined
              ? override.potential
              : fallback.potential;
          return {
            mindscape: override.mindscape ?? fallback.mindscape,
            wEnginePhase,
            hasSigWEngine: wEnginePhase >= 1,
            ...(pot !== undefined ? { potential: pot } : {}),
          };
        })()
      : fallback;

    const currentInv = getEffectiveAgentInvestment(
      char,
      currentInvestments,
      applyInvestments
    );
    const currentW = resolveWEnginePhase(currentInv, 0);
    const targetW = resolveWEnginePhase(toInv, 0);

    if (isBuilt) {
      characterPullUnits += Math.max(0, toInv.mindscape - currentInv.mindscape);
      wEnginePullUnits += Math.max(0, targetW - currentW);
    } else {
      const baseCharUnits = 1;
      const extraMindscapes = isStandardSRankBaseline(char)
        ? Math.max(0, toInv.mindscape - currentInv.mindscape)
        : Math.max(0, toInv.mindscape);
      const extraW = isStandardSRankBaseline(char)
        ? Math.max(0, targetW - currentW)
        : Math.max(0, targetW);
      characterPullUnits += baseCharUnits + extraMindscapes;
      wEnginePullUnits += extraW;
    }
  }

  const totalExpectedPulls =
    characterPullUnits * EXPECTED_PULLS_LIMITED_CHARACTER +
    wEnginePullUnits * EXPECTED_PULLS_LIMITED_WENGINE;
  const totalPullUnits =
    Math.round((characterPullUnits + wEnginePullUnits * 0.67) * 100) / 100;

  return {
    characterPullUnits,
    wEnginePullUnits,
    totalPullUnits,
    totalExpectedPulls: Math.round(totalExpectedPulls * 100) / 100,
  };
}

export function validateAccountBenchmarkConfig(
  config: AccountBenchmarkConfig
): string[] {
  const errors: string[] = [];

  if (
    !Number.isInteger(config.resistancesPerSlot) ||
    config.resistancesPerSlot < 0 ||
    config.resistancesPerSlot > 4
  ) {
    errors.push('Resistances per slot must be an integer between 0 and 4.');
  }

  if (
    config.resistantDmgPct !== undefined &&
    config.resistantDmgPct !== 20 &&
    config.resistantDmgPct !== 40
  ) {
    errors.push('Resistance DMG tier must be 20% or 40%.');
  }

  if (
    typeof config.benchmarkSpan !== 'number' ||
    !Number.isFinite(config.benchmarkSpan) ||
    config.benchmarkSpan < 0.5 ||
    config.benchmarkSpan > 50
  ) {
    errors.push('Urgency Span must be between 0.5 and 50.');
  }

  if (
    typeof config.overkillSlope !== 'number' ||
    !Number.isFinite(config.overkillSlope) ||
    config.overkillSlope < 0 ||
    config.overkillSlope > 2
  ) {
    errors.push('Overkill Slope must be between 0 and 2.');
  }

  const enabledPillars = (config.pillars ?? []).filter(
    (p) => p.enabled !== false
  );
  if (enabledPillars.length === 0) {
    errors.push('At least 1 Archetype Pillar must be enabled.');
  } else {
    const validVariantCount = enabledPillars.filter((p) =>
      p.variants.some(
        (v) => typeof v.weight === 'number' && Number.isFinite(v.weight) && v.weight > 0
      )
    ).length;
    if (validVariantCount === 0) {
      errors.push(
        'At least 1 enabled pillar must contain a variant with weight > 0.'
      );
    }
  }

  for (const trait of config.traits ?? []) {
    if (!trait.enabled) continue;
    if (
      !Number.isInteger(trait.everyNSlots) ||
      trait.everyNSlots < 1 ||
      trait.everyNSlots > 24
    ) {
      errors.push(
        `Trait "${trait.label}" cadence must be an integer between 1 and 24 slots.`
      );
    }
  }

  return errors;
}

export interface SynergyDuoFilterState {
  onlyReleased?: boolean;
  onlyOnBanner?: boolean;
  searchQuery?: string;
  attributes?: readonly Attribute[];
  specialties?: readonly Specialty[];
  agentIds?: readonly string[];
}

export function filterSynergyDuos(
  duos: readonly SynergyDuoRecommendation[] | undefined,
  charactersById: ReadonlyMap<string, Character>,
  filters: SynergyDuoFilterState
): SynergyDuoRecommendation[] {
  if (!duos || duos.length === 0) return [];

  const query = (filters.searchQuery ?? '').trim().toLowerCase();
  const attrSet =
    filters.attributes && filters.attributes.length > 0
      ? new Set(filters.attributes)
      : null;
  const specSet =
    filters.specialties && filters.specialties.length > 0
      ? new Set(filters.specialties)
      : null;
  const agentIdSet =
    filters.agentIds && filters.agentIds.length > 0
      ? new Set(filters.agentIds)
      : null;

  const matchesCharQuery = (char: Character): boolean => {
    const sigName = getCharacterSigWEngineName(char)?.toLowerCase() ?? '';
    return (
      char.name.toLowerCase().includes(query) ||
      char.id.toLowerCase().includes(query) ||
      char.attribute.toLowerCase().includes(query) ||
      char.specialty.toLowerCase().includes(query) ||
      char.faction.toLowerCase().includes(query) ||
      sigName.includes(query) ||
      char.tags.some((t) => t.toLowerCase().includes(query))
    );
  };

  return duos.filter((duo) => {
    const charA = charactersById.get(duo.characterIds[0]);
    const charB = charactersById.get(duo.characterIds[1]);
    if (!charA || !charB) return false;

    if (filters.onlyReleased && (!charA.released || !charB.released)) {
      return false;
    }
    if (
      filters.onlyOnBanner &&
      !isOnBannerPullOption(charA, 'newAgent') &&
      !isOnBannerPullOption(charB, 'newAgent')
    ) {
      return false;
    }
    if (agentIdSet && !agentIdSet.has(charA.id) && !agentIdSet.has(charB.id)) {
      return false;
    }
    if (
      attrSet &&
      !attrSet.has(charA.attribute) &&
      !attrSet.has(charB.attribute)
    ) {
      return false;
    }
    if (
      specSet &&
      !specSet.has(charA.specialty) &&
      !specSet.has(charB.specialty)
    ) {
      return false;
    }
    if (query) {
      const combinedNames = `${charA.name} + ${charB.name}`.toLowerCase();
      if (
        !matchesCharQuery(charA) &&
        !matchesCharQuery(charB) &&
        !combinedNames.includes(query)
      ) {
        return false;
      }
    }
    return true;
  });
}
