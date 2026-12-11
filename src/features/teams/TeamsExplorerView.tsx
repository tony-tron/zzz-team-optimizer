import { useVirtualizer } from '@tanstack/react-virtual';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
} from 'react';
import { useFormFactor } from '@/components/layout';
import {
  Badge,
  Button,
  FilterPillBar,
  InvestmentModeToggle,
  MasterDetailLayout,
  SearchInput,
  type FilterPillOption,
} from '@/components/ui';
import { useOptimizer } from '@/context';
import { MetaThresholdInfoButton } from '@/features/tier-list/MetaThresholdControl';
import {
  ATTRIBUTE_ICON_DEFS,
  AttributeIcon,
  CheckIcon,
  ChevronRightIcon,
  FilterIcon,
  ResetIcon,
  SparklesIcon,
  SpecialtyIcon,
} from '@/icons';
import { useMergedCharacters, useUserProfile } from '@/state';
import {
  ATTRIBUTES,
  SPECIALTIES,
  type Attribute,
  type CompactTeamSummary,
  type Specialty,
  type TeamQueryResult,
} from '@/types';
import { AgentPillPicker } from './AgentPillPicker';
import { TeamScoreBreakdownPanel } from './TeamScoreBreakdownPanel';
import { TeamsScrollbar } from './TeamsScrollbar';
import { UniversalBuffBar } from './UniversalBuffBar';
import {
  DEFAULT_TEAM_FILTER_STATE,
  DEFAULT_TEAMS_BATCH_LIMIT,
  areIdListsEqual,
  buildTeamFilterQuery,
  computeTargetScrollTop,
  countActiveTeamFilters,
  createInitialTeamFilterState,
  formatScore,
  syncPinnedCharactersIntoFilter,
  toggleExcludeCharacter,
  toggleFilterAttribute,
  toggleFilterSpecialty,
  toggleHighlightCharacter,
  toggleIncludeCharacter,
  type StrengthPreset,
  type TeamFilterState,
} from './teamsHelpers';

const VIRTUAL_OVERSCAN = 12;
const TEAMS_LIST_ELEMENT_ID = 'teams-virtualized-list';

export function TeamsExplorerView(): JSX.Element {
  const {
    client,
    ready,
    computing,
    engineRevision,
    universalEffects,
    setUniversalEffects,
    pinnedTeamFilterCharIds,
    openCharacterDetail,
    tierList,
    activeTab,
  } = useOptimizer();
  const { characters, charactersById } = useMergedCharacters();
  const {
    builtIdSet,
    tierListParams,
    investments,
    applyInvestments,
    setApplyInvestments,
  } = useUserProfile();
  const { isPhone, isFoldable } = useFormFactor();

  const metaThreshold =
    tierList?.resolvedMetaThreshold ?? tierListParams.metaStrengthThreshold;

  const [filterState, setFilterState] = useState<TeamFilterState>(() =>
    createInitialTeamFilterState(pinnedTeamFilterCharIds)
  );
  const [debouncedSearch, setDebouncedSearch] = useState<string>(
    filterState.searchQuery
  );
  const [filtersOpen, setFiltersOpen] = useState<boolean>(true);

  const prevPinnedRef = useRef<readonly string[]>(pinnedTeamFilterCharIds);
  useEffect(() => {
    if (prevPinnedRef.current === pinnedTeamFilterCharIds) return;
    if (
      areIdListsEqual(prevPinnedRef.current, pinnedTeamFilterCharIds) &&
      pinnedTeamFilterCharIds.length === 0
    ) {
      prevPinnedRef.current = pinnedTeamFilterCharIds;
      return;
    }
    prevPinnedRef.current = pinnedTeamFilterCharIds;
    setFilterState((prev) =>
      syncPinnedCharactersIntoFilter(prev, pinnedTeamFilterCharIds)
    );
  }, [pinnedTeamFilterCharIds]);

  // Debounce search text slightly so rapid typing stays snappy while toggles run immediately
  useEffect(() => {
    if (filterState.searchQuery === '') {
      setDebouncedSearch('');
      return undefined;
    }
    const timer = setTimeout(() => {
      setDebouncedSearch(filterState.searchQuery);
    }, 100);
    return () => clearTimeout(timer);
  }, [filterState.searchQuery]);

  const [queryMeta, setQueryMeta] = useState<Omit<TeamQueryResult, 'teams'>>({
    totalMatchingTeams: 0,
    metaTeamsCount: 0,
    metaStrengthThreshold: metaThreshold,
    computeTimeMs: 0,
  });
  const [loadedTeams, setLoadedTeams] = useState<CompactTeamSummary[]>([]);
  const [queryLoading, setQueryLoading] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [queryError, setQueryError] = useState<string | null>(null);

  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(null);
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(
    null
  );
  const [queryResetSeq, setQueryResetSeq] = useState<number>(0);

  const listParentRef = useRef<HTMLDivElement | null>(null);
  const setListParentRef = useCallback((node: HTMLDivElement | null) => {
    listParentRef.current = node;
    setScrollElement(node);
  }, []);

  const queryGenRef = useRef<number>(0);
  const loadedTeamsLenRef = useRef<number>(0);
  const inFlightLoadRef = useRef<boolean>(false);
  const pendingLoadTargetRef = useRef<number>(0);
  const pendingScrubRef = useRef<{
    ratio: number;
    targetIndex: number;
    isEnd: boolean;
  } | null>(null);
  const bottomPinRafRef = useRef<number | null>(null);

  loadedTeamsLenRef.current = loadedTeams.length;

  useEffect(() => {
    return () => {
      if (bottomPinRafRef.current !== null) {
        cancelAnimationFrame(bottomPinRafRef.current);
        bottomPinRafRef.current = null;
      }
    };
  }, []);

  const activeQuery = useMemo(
    () =>
      buildTeamFilterQuery(filterState, {
        offset: 0,
        limit: DEFAULT_TEAMS_BATCH_LIMIT,
        metaStrengthThreshold: metaThreshold,
        searchQueryOverride: debouncedSearch,
      }),
    [filterState, metaThreshold, debouncedSearch]
  );

  // Execute primary query whenever filters or engineRevision update
  useEffect(() => {
    if (!ready) return;
    const gen = ++queryGenRef.current;
    inFlightLoadRef.current = false;
    pendingLoadTargetRef.current = 0;
    pendingScrubRef.current = null;
    if (bottomPinRafRef.current !== null) {
      cancelAnimationFrame(bottomPinRafRef.current);
      bottomPinRafRef.current = null;
    }
    setQueryLoading(true);
    setQueryError(null);

    client
      .queryTeams(activeQuery)
      .then((res) => {
        if (gen !== queryGenRef.current) return;
        loadedTeamsLenRef.current = res.teams.length;
        setLoadedTeams(res.teams);
        setQueryMeta({
          totalMatchingTeams: res.totalMatchingTeams,
          metaTeamsCount: res.metaTeamsCount,
          metaStrengthThreshold: res.metaStrengthThreshold,
          computeTimeMs: res.computeTimeMs,
        });
        setQueryLoading(false);
        setLoadingMore(false);
        setQueryResetSeq((prev) => prev + 1);
        if (listParentRef.current) {
          listParentRef.current.scrollTop = 0;
        }
      })
      .catch((err) => {
        if (gen !== queryGenRef.current) return;
        setQueryError(err instanceof Error ? err.message : String(err));
        setQueryLoading(false);
        setLoadingMore(false);
      });
  }, [client, ready, engineRevision, activeQuery]);

  const fetchMoreTeamsUpTo = useCallback(
    (desiredCount: number) => {
      if (!ready || queryLoading) return;
      const clampedTarget = Math.min(queryMeta.totalMatchingTeams, desiredCount);
      if (clampedTarget <= loadedTeamsLenRef.current) return;

      if (inFlightLoadRef.current) {
        pendingLoadTargetRef.current = Math.max(
          pendingLoadTargetRef.current,
          clampedTarget
        );
        return;
      }

      const gen = queryGenRef.current;
      const offset = loadedTeamsLenRef.current;
      const limit = Math.max(DEFAULT_TEAMS_BATCH_LIMIT, clampedTarget - offset);
      inFlightLoadRef.current = true;
      setLoadingMore(true);

      client
        .queryTeams({
          ...activeQuery,
          offset,
          limit,
        })
        .then((res) => {
          if (gen !== queryGenRef.current) return;
          inFlightLoadRef.current = false;

          if (res.teams.length > 0) {
            loadedTeamsLenRef.current = offset + res.teams.length;
            setLoadedTeams((prev) =>
              prev.length === offset ? [...prev, ...res.teams] : prev
            );
          }

          const remainingTarget = pendingLoadTargetRef.current;
          if (
            remainingTarget > loadedTeamsLenRef.current &&
            res.teams.length > 0
          ) {
            pendingLoadTargetRef.current = 0;
            fetchMoreTeamsUpTo(remainingTarget);
          } else {
            pendingLoadTargetRef.current = 0;
            setLoadingMore(false);
          }
        })
        .catch(() => {
          if (gen !== queryGenRef.current) return;
          inFlightLoadRef.current = false;
          pendingLoadTargetRef.current = 0;
          setLoadingMore(false);
        });
    },
    [client, ready, queryLoading, queryMeta.totalMatchingTeams, activeQuery]
  );

  const loadMoreTeams = useCallback(() => {
    fetchMoreTeamsUpTo(loadedTeamsLenRef.current + DEFAULT_TEAMS_BATCH_LIMIT);
  }, [fetchMoreTeamsUpTo]);

  const estimatedRowHeight = isPhone || isFoldable ? 104 : 72;

  const virtualizer = useVirtualizer({
    count: loadedTeams.length,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => estimatedRowHeight,
    overscan: VIRTUAL_OVERSCAN,
  });

  useEffect(() => {
    if (activeTab === 'teams') {
      virtualizer.measure();
    }
  }, [activeTab, virtualizer]);

  const virtualItems = virtualizer.getVirtualItems();
  const virtualTotalSize = virtualizer.getTotalSize();

  const applyScrollPosition = useCallback(
    (ratio: number, targetIndex: number, isEnd: boolean) => {
      const el = listParentRef.current;
      if (!el) return;

      if (bottomPinRafRef.current !== null) {
        cancelAnimationFrame(bottomPinRafRef.current);
        bottomPinRafRef.current = null;
      }

      if (ratio <= 0 || targetIndex <= 0) {
        el.scrollTop = 0;
        return;
      }

      const allLoaded =
        loadedTeamsLenRef.current >= queryMeta.totalMatchingTeams;

      if (ratio >= 0.9999 && allLoaded && loadedTeamsLenRef.current > 0) {
        virtualizer.scrollToIndex(loadedTeamsLenRef.current - 1, {
          align: 'end',
        });
        if (isEnd) {
          bottomPinRafRef.current = requestAnimationFrame(() => {
            bottomPinRafRef.current = null;
            const currentEl = listParentRef.current;
            if (!currentEl) return;
            currentEl.scrollTop = Math.max(
              0,
              currentEl.scrollHeight - currentEl.clientHeight
            );
          });
        }
        return;
      }

      const effectiveScrollHeight = Math.max(
        el.scrollHeight,
        virtualizer.getTotalSize()
      );
      el.scrollTop = computeTargetScrollTop(
        ratio,
        effectiveScrollHeight,
        el.clientHeight,
        loadedTeamsLenRef.current,
        queryMeta.totalMatchingTeams
      );
    },
    [queryMeta.totalMatchingTeams, virtualizer]
  );

  const handleScrubRatio = useCallback(
    (ratio: number, meta: { isEnd: boolean; targetIndex: number }) => {
      const { isEnd, targetIndex } = meta;
      if (
        targetIndex >= loadedTeamsLenRef.current &&
        loadedTeamsLenRef.current < queryMeta.totalMatchingTeams
      ) {
        pendingScrubRef.current = { ratio, targetIndex, isEnd: true };
        fetchMoreTeamsUpTo(targetIndex + 1000);
        applyScrollPosition(ratio, targetIndex, false);
        return;
      }

      pendingScrubRef.current = null;
      if (
        targetIndex >= loadedTeamsLenRef.current - 100 &&
        loadedTeamsLenRef.current < queryMeta.totalMatchingTeams
      ) {
        fetchMoreTeamsUpTo(targetIndex + DEFAULT_TEAMS_BATCH_LIMIT);
      }
      applyScrollPosition(ratio, targetIndex, isEnd);
    },
    [queryMeta.totalMatchingTeams, fetchMoreTeamsUpTo, applyScrollPosition]
  );

  // Fulfill pending deep-scrub scroll as soon as the requested batch lands
  useEffect(() => {
    const pending = pendingScrubRef.current;
    if (!pending) return;
    if (
      pending.targetIndex < loadedTeams.length ||
      loadedTeams.length >= queryMeta.totalMatchingTeams
    ) {
      pendingScrubRef.current = null;
      applyScrollPosition(pending.ratio, pending.targetIndex, pending.isEnd);
    }
  }, [loadedTeams.length, queryMeta.totalMatchingTeams, applyScrollPosition]);

  const getStrengthAtIndex = useCallback(
    (index: number): number | null => {
      const team = loadedTeams[index];
      return team ? team.totalStrength : null;
    },
    [loadedTeams]
  );

  // Seamless paging if totalMatchingTeams exceeds 50k batch
  useEffect(() => {
    if (virtualItems.length === 0) return;
    const last = virtualItems[virtualItems.length - 1];
    if (
      last &&
      last.index >= loadedTeams.length - 100 &&
      loadedTeams.length < queryMeta.totalMatchingTeams
    ) {
      loadMoreTeams();
    }
  }, [
    virtualItems,
    loadedTeams.length,
    queryMeta.totalMatchingTeams,
    loadMoreTeams,
  ]);

  const highlightedSet = useMemo(
    () => new Set(filterState.highlightedCharacterIds),
    [filterState.highlightedCharacterIds]
  );

  const selectedRank = useMemo(() => {
    if (selectedTeamId === null) return null;
    const idx = loadedTeams.findIndex((t) => t.teamId === selectedTeamId);
    return idx >= 0 ? (loadedTeams[idx]!.overallRank ?? idx + 1) : null;
  }, [loadedTeams, selectedTeamId]);

  const selectedTeamSummary = useMemo(() => {
    if (selectedTeamId === null) return null;
    return loadedTeams.find((t) => t.teamId === selectedTeamId) ?? null;
  }, [loadedTeams, selectedTeamId]);

  const activeFilterCount = useMemo(
    () => countActiveTeamFilters(filterState),
    [filterState]
  );

  const attributeOptions = useMemo<FilterPillOption<Attribute>[]>(
    () =>
      ATTRIBUTES.map((attr) => {
        const def = ATTRIBUTE_ICON_DEFS[attr];
        return {
          value: attr,
          label: attr,
          icon: <AttributeIcon attribute={attr} size={14} useSemanticColor={false} />,
          accentColorToken: def.colorToken,
          accentBgToken: def.bgToken,
          accentBorderToken: def.borderToken,
        };
      }),
    []
  );

  const specialtyOptions = useMemo<FilterPillOption<Specialty>[]>(
    () =>
      SPECIALTIES.map((spec) => ({
        value: spec,
        label: spec,
        icon: <SpecialtyIcon specialty={spec} size={14} />,
      })),
    []
  );

  const strengthPresets: ReadonlyArray<{
    id: StrengthPreset;
    label: string;
  }> = [
    { id: 'all', label: 'All' },
    { id: 'meta', label: `Meta >=${metaThreshold.toFixed(2)}` },
    { id: 'custom', label: 'Custom' },
  ];

  const handleResetAllFilters = () => {
    setFilterState({ ...DEFAULT_TEAM_FILTER_STATE });
  };

  const detailTitle = selectedTeamSummary
    ? `${selectedTeamSummary.characterIds
        .map((id) => charactersById.get(id)?.name ?? id)
        .join(' / ')}`
    : selectedTeamId !== null
      ? 'Team Score Breakdown'
      : undefined;

  const detailSubtitle =
    selectedRank !== null && selectedTeamSummary
      ? `Rank #${selectedRank.toLocaleString()} · Strength ${formatScore(
          selectedTeamSummary.totalStrength
        )}`
      : undefined;

  const masterContent = (
    <div className="space-y-3 min-w-0">
      {/* Live Universal Buff Bar */}
      <UniversalBuffBar
        universalEffects={universalEffects}
        onChange={setUniversalEffects}
        defaultExpanded={true}
      />

      {/* Responsive Filter Toolbar */}
      <section
        aria-label="Team Filters"
        className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 shadow-[var(--shadow-card)] sm:p-3.5"
      >
        {/* Top Row: Quick Search + Primary Toggles + Collapse */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <SearchInput
            value={filterState.searchQuery}
            onChange={(searchQuery) =>
              setFilterState((prev) => ({ ...prev, searchQuery }))
            }
            placeholder="Quick search agent names (e.g. Miyabi, Astra)..."
            aria-label="Quick search teams by agent name"
            containerClassName="w-full min-w-[240px] flex-1"
          />

          <div className="flex flex-wrap items-center gap-1.5">
            <InvestmentModeToggle
              applyInvestments={applyInvestments}
              onToggle={setApplyInvestments}
              investments={investments}
              compact
            />
            <button
              type="button"
              aria-pressed={filterState.onlyIncludeBuilt}
              onClick={() =>
                setFilterState((prev) => ({
                  ...prev,
                  onlyIncludeBuilt: !prev.onlyIncludeBuilt,
                }))
              }
              className={`st-touch-adaptive inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors ${
                filterState.onlyIncludeBuilt
                  ? 'border-[var(--status-success)] bg-[color-mix(in_srgb,var(--status-success)_14%,transparent)] text-[var(--status-success)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              <CheckIcon size={13} />
              <span>Only Built</span>
              <span className="font-mono-num rounded-sm bg-[var(--bg-surface)] px-1 text-xs text-[var(--text-muted)]">
                {builtIdSet.size}
              </span>
            </button>

            <button
              type="button"
              aria-pressed={filterState.onlyIncludeReleased}
              onClick={() =>
                setFilterState((prev) => ({
                  ...prev,
                  onlyIncludeReleased: !prev.onlyIncludeReleased,
                }))
              }
              className={`st-touch-adaptive inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors ${
                filterState.onlyIncludeReleased
                  ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>Only Released</span>
            </button>

            <button
              type="button"
              aria-pressed={filterState.sortHighlightedToTop}
              onClick={() =>
                setFilterState((prev) => ({
                  ...prev,
                  sortHighlightedToTop: !prev.sortHighlightedToTop,
                }))
              }
              title="Sort teams with more Highlighted agents to the top"
              className={`st-touch-adaptive inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors ${
                filterState.sortHighlightedToTop
                  ? 'border-[var(--status-info)] bg-[color-mix(in_srgb,var(--status-info)_14%,transparent)] text-[var(--status-info)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              <SparklesIcon size={13} />
              <span>Sort Highlighted to Top</span>
            </button>

            <button
              type="button"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((prev) => !prev)}
              className="st-touch-adaptive inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <FilterIcon size={13} />
              <span>{filtersOpen ? 'Hide Filters' : 'Filters'}</span>
              {activeFilterCount > 0 ? (
                <span className="font-mono-num rounded-sm bg-[var(--accent-primary)] px-1.5 py-0.5 text-xs font-bold leading-none text-[var(--accent-primary-ink)]">
                  {activeFilterCount}
                </span>
              ) : null}
            </button>

            {activeFilterCount > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<ResetIcon size={13} />}
                onClick={handleResetAllFilters}
              >
                Reset
              </Button>
            ) : null}
          </div>
        </div>

        {/* Expandable Filter Matrix */}
        {filtersOpen ? (
          <div className="mt-3 space-y-2.5 border-t border-[var(--border-default)] pt-3">
            {/* Agent Multi-Select Pill Pickers: Include/Pin, Exclude/Ban, Highlight */}
            <AgentPillPicker
              characters={characters}
              charactersById={charactersById}
              builtIdSet={builtIdSet}
              includeCharacterIds={filterState.includeCharacterIds}
              excludeCharacterIds={filterState.excludeCharacterIds}
              highlightedCharacterIds={filterState.highlightedCharacterIds}
              onToggleInclude={(id) =>
                setFilterState((prev) => toggleIncludeCharacter(prev, id))
              }
              onToggleExclude={(id) =>
                setFilterState((prev) => toggleExcludeCharacter(prev, id))
              }
              onToggleHighlight={(id) =>
                setFilterState((prev) => toggleHighlightCharacter(prev, id))
              }
              onClearInclude={() =>
                setFilterState((prev) => ({ ...prev, includeCharacterIds: [] }))
              }
              onClearExclude={() =>
                setFilterState((prev) => ({ ...prev, excludeCharacterIds: [] }))
              }
              onClearHighlight={() =>
                setFilterState((prev) => ({
                  ...prev,
                  highlightedCharacterIds: [],
                }))
              }
            />

            {/* Min Strength Quick Filter */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
                Min Strength:
              </span>
              <div
                role="group"
                aria-label="Minimum team strength filter"
                className="flex flex-wrap items-center gap-1.5"
              >
                {strengthPresets.map((preset) => {
                  const active = filterState.strengthPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setFilterState((prev) => ({
                          ...prev,
                          strengthPreset: preset.id,
                        }))
                      }
                      className={`st-touch-adaptive font-mono-num min-h-[34px] rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                          : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}

                {filterState.strengthPreset === 'custom' ? (
                  <input
                    type="number"
                    step={0.25}
                    min={-10}
                    placeholder="0"
                    aria-label="Custom minimum strength"
                    value={filterState.customMinStrength}
                    onChange={(e) =>
                      setFilterState((prev) => ({
                        ...prev,
                        customMinStrength: e.target.value,
                      }))
                    }
                    className="font-mono-num min-h-[34px] w-24 rounded-sm border border-[var(--border-active)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-primary)] focus:outline-none"
                  />
                ) : null}

                <MetaThresholdInfoButton />
              </div>
            </div>

            {/* Attribute & Specialty Pills */}
            <div className="space-y-2">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                <span className="w-20 shrink-0 font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
                  Attribute:
                </span>
                <FilterPillBar
                  ariaLabel="Filter teams by agent attribute"
                  options={attributeOptions}
                  selectedValues={filterState.attributes}
                  wrap={!isPhone}
                  onToggle={(attr) =>
                    setFilterState((prev) => toggleFilterAttribute(prev, attr))
                  }
                  onReset={() =>
                    setFilterState((prev) => ({ ...prev, attributes: [] }))
                  }
                />
              </div>

              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                <span className="w-20 shrink-0 font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
                  Specialty:
                </span>
                <FilterPillBar
                  ariaLabel="Filter teams by agent specialty"
                  options={specialtyOptions}
                  selectedValues={filterState.specialties}
                  wrap={!isPhone}
                  onToggle={(spec) =>
                    setFilterState((prev) => toggleFilterSpecialty(prev, spec))
                  }
                  onReset={() =>
                    setFilterState((prev) => ({ ...prev, specialties: [] }))
                  }
                />
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* Telemetry & Metrics Strip */}
      <div
        data-testid="teams-metrics-bar"
        className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
      >
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-secondary)]">
              Total Matching Teams:
            </span>
            <span className="font-mono-num font-bold text-[var(--text-primary)]">
              {queryMeta.totalMatchingTeams.toLocaleString()}
            </span>
          </div>

          <span className="text-[var(--border-strong)]" aria-hidden="true">
            |
          </span>

          <div className="flex items-center gap-1.5">
            <span className="text-[var(--text-secondary)]">
              Meta Teams (&ge;{queryMeta.metaStrengthThreshold.toFixed(2)}):
            </span>
            <span className="font-mono-num font-bold text-[var(--accent-primary-text)]">
              {queryMeta.metaTeamsCount.toLocaleString()}
            </span>
            <MetaThresholdInfoButton />
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!ready || computing || queryLoading ? (
            <Badge variant="info" dot>
              Updating...
            </Badge>
          ) : null}
          <Badge variant="default" mono>
            {queryMeta.computeTimeMs.toFixed(1)} ms
          </Badge>
        </div>
      </div>

      {/* Query Error */}
      {queryError ? (
        <div className="rounded-sm border border-[var(--status-danger)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] p-3 text-xs text-[var(--status-danger)]">
          Query error: {queryError}
        </div>
      ) : null}

      {/* Virtualized Ranked Teams List */}
      <div className="overflow-hidden rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)]">
        {!ready ? (
          <div
            className="flex min-h-[260px] flex-col items-center justify-center gap-2 p-6 text-center"
            role="status"
          >
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--border-active)] border-t-transparent" />
            <p className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
              INITIALIZING OPTIMIZER ENGINE
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Evaluating 40,000+ 3-agent squad combinations...
            </p>
          </div>
        ) : loadedTeams.length === 0 && !queryLoading ? (
          <div className="flex min-h-[240px] flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
              No Matching Teams
            </p>
            <p className="max-w-[38ch] text-xs text-[var(--text-secondary)]">
              Adjust your Built/Released toggles, Pinned or Banned agents, Attribute/Specialty pills, or Minimum Strength filter.
            </p>
            {activeFilterCount > 0 ? (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<ResetIcon size={13} />}
                onClick={handleResetAllFilters}
              >
                Reset Team Filters
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="relative flex h-[min(68dvh,760px)] min-h-[360px] w-full">
            <div
              id={TEAMS_LIST_ELEMENT_ID}
              ref={setListParentRef}
              data-testid="virtualized-teams-list"
              role="list"
              aria-label="Ranked valid teams"
              className="h-full min-w-0 flex-1 overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
            >
              <div
                style={{
                  height: `${virtualTotalSize}px`,
                  width: '100%',
                  position: 'relative',
                }}
              >
              {virtualItems.map((virtualRow) => {
                const team = loadedTeams[virtualRow.index];
                if (!team) return null;

                const rank = team.overallRank ?? virtualRow.index + 1;
                const isSelected = selectedTeamId === team.teamId;
                const isMeta =
                  team.totalStrength >= queryMeta.metaStrengthThreshold;
                const highlightCount = team.highlightedCount ?? 0;

                return (
                  <div
                    key={team.teamId}
                    data-index={virtualRow.index}
                    data-team-id={team.teamId}
                    ref={virtualizer.measureElement}
                    role="listitem"
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <div
                      onClick={() => setSelectedTeamId(team.teamId)}
                      className={`flex cursor-pointer flex-col gap-2 border-b border-[var(--border-default)] px-3 py-2.5 transition-colors lg:flex-row lg:items-center lg:justify-between lg:px-3.5 ${
                        isSelected
                          ? 'bg-[var(--accent-primary-soft)] ring-1 ring-inset ring-[var(--border-active)]'
                          : 'hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      {/* Left: Rank + 3 Ordered Agent Chips */}
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 xl:flex-nowrap xl:gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedTeamId(team.teamId);
                          }}
                          aria-label={`Inspect rank #${rank} team score breakdown`}
                          className="font-mono-num inline-flex min-h-[32px] min-w-[54px] shrink-0 items-center justify-center rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 text-xs font-bold text-[var(--text-secondary)] hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
                        >
                          #{rank.toLocaleString()}
                        </button>

                        {/* Ordered Squad Slots 1 -> 2 -> 3 */}
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                          {team.characterIds.map((charId, slotIdx) => {
                            const char = charactersById.get(charId);
                            const name = char?.name ?? charId;
                            const isBuilt = builtIdSet.has(charId);
                            const isHl = highlightedSet.has(charId);

                            return (
                              <div
                                key={`${team.teamId}-${charId}-${slotIdx}`}
                                className="flex items-center gap-1 min-w-0"
                              >
                                {slotIdx > 0 ? (
                                  <span
                                    aria-hidden="true"
                                    className="text-xs font-bold text-[var(--text-muted)]"
                                  >
                                    →
                                  </span>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openCharacterDetail(charId);
                                  }}
                                  title={`${
                                    slotIdx === 0
                                      ? 'Slot 1 (Lead)'
                                      : `Slot ${slotIdx + 1}`
                                  }: ${name}${isBuilt ? ' (Built)' : ''} — Click to inspect agent`}
                                  className={`st-touch-adaptive inline-flex min-h-[34px] max-w-full items-center gap-1.5 rounded-sm border px-2 py-1 text-xs font-medium transition-colors hover:border-[var(--border-active)] ${
                                    isHl
                                      ? 'border-[var(--status-info)] bg-[color-mix(in_srgb,var(--status-info)_14%,var(--bg-surface))] text-[var(--text-primary)] font-semibold'
                                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                                  }`}
                                >
                                  <span
                                    aria-hidden="true"
                                    title={isBuilt ? 'Built' : 'Not built'}
                                    className={`h-2 w-2 shrink-0 rounded-full ${
                                      isBuilt
                                        ? 'bg-[var(--status-success)]'
                                        : 'border border-[var(--border-strong)] bg-transparent'
                                    }`}
                                  />
                                  {char ? (
                                    <>
                                      <AttributeIcon
                                        attribute={char.attribute}
                                        size={13}
                                      />
                                      <SpecialtyIcon
                                        specialty={char.specialty}
                                        size={13}
                                        className="text-[var(--text-secondary)]"
                                      />
                                    </>
                                  ) : null}
                                  <span className="truncate">{name}</span>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Right: Highlighted Badge + Total Strength Pill + Breakdown Trigger */}
                      <div className="flex shrink-0 items-center justify-between gap-2 lg:justify-end">
                        <div className="flex items-center gap-1.5">
                          {highlightCount > 0 ? (
                            <Badge variant="info" mono>
                              ★ {highlightCount} Highlighted
                            </Badge>
                          ) : null}
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedTeamId(team.teamId);
                          }}
                          aria-label={`Open breakdown for team #${rank}, strength ${formatScore(
                            team.totalStrength
                          )}`}
                          className={`chamfer-sm font-mono-num inline-flex min-h-[34px] items-center gap-1.5 px-2.5 py-1 text-sm font-bold transition-opacity hover:opacity-90 ${
                            isMeta
                              ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                              : 'border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                          }`}
                        >
                          <span>{formatScore(team.totalStrength)}</span>
                          <ChevronRightIcon size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
              </div>
            </div>
            <TeamsScrollbar
              scrollElement={scrollElement}
              controlsId={TEAMS_LIST_ELEMENT_ID}
              totalCount={queryMeta.totalMatchingTeams}
              loadedCount={loadedTeams.length}
              totalSize={virtualTotalSize}
              estimatedRowHeight={estimatedRowHeight}
              getStrengthAtIndex={getStrengthAtIndex}
              onScrubRatio={handleScrubRatio}
              isLoadingMore={loadingMore}
              resetKey={queryResetSeq}
              isCompactTouch={isPhone}
            />
          </div>
        )}

        {loadedTeams.length < queryMeta.totalMatchingTeams ? (
          <div className="flex items-center justify-between border-t border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)]">
            <span className="font-mono-num">
              Loaded {loadedTeams.length.toLocaleString()} /{' '}
              {queryMeta.totalMatchingTeams.toLocaleString()} teams
            </span>
            <Button
              variant="secondary"
              size="sm"
              loading={loadingMore}
              onClick={loadMoreTeams}
            >
              Load Next Batch
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );

  return (
    <div data-testid="teams-explorer-view" className="min-w-0">
      <MasterDetailLayout
        splitOn="foldable"
        phoneDrawerVariant="bottom-sheet"
        hasSelection={selectedTeamId !== null}
        onCloseDetail={() => setSelectedTeamId(null)}
        detailTitle={detailTitle}
        detailSubtitle={detailSubtitle}
        master={masterContent}
        detail={
          selectedTeamId !== null ? (
            <TeamScoreBreakdownPanel
              teamId={selectedTeamId}
              rank={selectedRank}
              highlightedCharacterIds={filterState.highlightedCharacterIds}
              metaStrengthThreshold={queryMeta.metaStrengthThreshold}
            />
          ) : null
        }
        emptyDetail={
          <TeamScoreBreakdownPanel
            teamId={null}
            highlightedCharacterIds={filterState.highlightedCharacterIds}
            metaStrengthThreshold={queryMeta.metaStrengthThreshold}
          />
        }
      />
    </div>
  );
}
