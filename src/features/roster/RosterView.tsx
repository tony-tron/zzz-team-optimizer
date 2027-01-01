import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
} from 'react';
import {
  AttributeBadge,
  Badge,
  Button,
  Card,
  FilterPillBar,
  MasterDetailLayout,
  SearchInput,
  SpecialtyBadge,
  TierStamp,
  type FilterPillOption,
} from '@/components/ui';
import { useActionFeedback, useOptimizer, useTabActive } from '@/context';
import { CHARACTERS_BY_ID } from '@/data';
import { defaultInvestmentForCharacter } from '@/engine';
import {
  ATTRIBUTE_ICON_DEFS,
  AttributeIcon,
  CheckIcon,
  ConflictDiffIcon,
  FilterIcon,
  ResetIcon,
  SpecialtyIcon,
  WarningIcon,
} from '@/icons';
import { cloneValue } from '@/schema';
import { useMergedCharacters, useUserProfile } from '@/state';
import {
  ATTRIBUTES,
  SPECIALTIES,
  getDerivedDamageFocus,
  getOnBannerTooltip,
  isCharacterOnBanner,
  type Attribute,
  type Character,
  type CharacterTierEntry,
  type Specialty,
} from '@/types';
import { CharacterDetailPanel } from './CharacterDetailPanel';
import {
  ROSTER_SORT_OPTIONS,
  ROSTER_STATUS_OPTIONS,
  computeRosterSummaryCounts,
  filterRosterCharacters,
  formatAgentInvestmentBadge,
  formatScoreValue,
  sortRosterCharacters,
  type RosterSortKey,
  type RosterStatusFilter,
} from './rosterHelpers';

/** Delay (ms) between landing on the Roster tab and opening the agent sheet when arriving from another tab. */
const ARRIVAL_REVEAL_DELAY_MS = 450;

export function RosterView(): JSX.Element {
  const {
    client,
    ready,
    computing,
    engineRevision,
    selectedCharacterId,
    openCharacterDetail,
    closeCharacterDetail,
    jumpToTeamsWithCharacters,
  } = useOptimizer();

  const {
    profile,
    rosterSort,
    setRosterSort,
    investments,
    applyInvestments,
    setAgentInvestment,
    resetAgentInvestment,
    builtIds,
    builtIdSet,
    tierListParams,
    toggleBuilt,
    setCharacterOverride,
    resetFieldOverride,
    resetCharacterOverrides,
    keepOverrideConflict,
    acceptUpstreamConflict,
    restoreProfileFields,
  } = useUserProfile();

  const { confirmAction, showUndoToast } = useActionFeedback();

  const {
    characters,
    charactersById,
    customizedFieldsByChar,
    conflictsByChar,
    conflictCount,
  } = useMergedCharacters();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAttributes, setSelectedAttributes] = useState<Attribute[]>([]);
  const [selectedSpecialties, setSelectedSpecialties] = useState<Specialty[]>([]);
  const [statusFilter, setStatusFilter] = useState<RosterStatusFilter>('all');
  const sortBy = rosterSort.by;
  const sortDirection = rosterSort.direction;
  const [filtersExpanded, setFiltersExpanded] = useState(true);

  const summary = useMemo(
    () =>
      computeRosterSummaryCounts(
        characters,
        builtIdSet,
        customizedFieldsByChar,
        conflictsByChar
      ),
    [characters, builtIdSet, customizedFieldsByChar, conflictsByChar]
  );

  const attributeCounts = useMemo(() => {
    const counts = new Map<Attribute, number>();
    for (const c of characters) {
      counts.set(c.attribute, (counts.get(c.attribute) ?? 0) + 1);
    }
    return counts;
  }, [characters]);

  const specialtyCounts = useMemo(() => {
    const counts = new Map<Specialty, number>();
    for (const c of characters) {
      counts.set(c.specialty, (counts.get(c.specialty) ?? 0) + 1);
    }
    return counts;
  }, [characters]);

  const attributePillOptions = useMemo<FilterPillOption<Attribute>[]>(
    () =>
      ATTRIBUTES.map((attr) => {
        const def = ATTRIBUTE_ICON_DEFS[attr];
        return {
          value: attr,
          label: attr,
          icon: <AttributeIcon attribute={attr} size={14} useSemanticColor={false} />,
          count: attributeCounts.get(attr) ?? 0,
          accentColorToken: def.colorToken,
          accentBgToken: def.bgToken,
          accentBorderToken: def.borderToken,
        };
      }),
    [attributeCounts]
  );

  const specialtyPillOptions = useMemo<FilterPillOption<Specialty>[]>(
    () =>
      SPECIALTIES.map((spec) => ({
        value: spec,
        label: spec,
        icon: <SpecialtyIcon specialty={spec} size={14} />,
        count: specialtyCounts.get(spec) ?? 0,
      })),
    [specialtyCounts]
  );

  const [rosterTierById, setRosterTierById] =
    useState<ReadonlyMap<string, CharacterTierEntry> | null>(null);

  useEffect(() => {
    if (builtIds.length < 3) {
      setRosterTierById(new Map());
      return;
    }

    if (!ready || computing) {
      return;
    }

    let cancelled = false;

    const loadRosterTiers = async () => {
      try {

        const unbuiltIds = characters
          .filter((char) => !builtIdSet.has(char.id))
          .map((char) => char.id);

        const [builtRes, unbuiltWtb] = await Promise.all([
          client.computeTierList({
            ...tierListParams,
            onlyIncludeBuilt: true,
            onlyIncludeReleased: false,
          }),
          unbuiltIds.length > 0
            ? client.computeWhoToBuild(
                {
                  ...tierListParams,
                  onlyIncludeBuilt: true,
                  onlyIncludeReleased: false,
                },
                unbuiltIds
              )
            : Promise.resolve(null),
        ]);
        if (cancelled) return;

        const nextMap = new Map<string, CharacterTierEntry>();
        for (const entry of builtRes.entries) {
          nextMap.set(entry.characterId, entry);
        }
        if (unbuiltWtb) {
          for (const rec of unbuiltWtb.recommendations) {
            nextMap.set(rec.characterId, {
              characterId: rec.characterId,
              numMetaTeams: rec.numMetaTeams,
              numMetaTeamsTierScore: 0,
              maxTeamStrength: rec.maxTeamStrength,
              maxTeamStrengthTierScore: 0,
              tierScore: rec.tierScore,
              tier: rec.tier,
              strongestTeams: rec.strongestTeams,
            });
          }
        }
        setRosterTierById(nextMap);
      } catch {
        if (!cancelled) {
          setRosterTierById(null);
        }
      }
    };

    void loadRosterTiers();

    return () => {
      cancelled = true;
    };
  }, [
    ready,
    computing,
    engineRevision,
    client,
    builtIds,
    builtIdSet,
    characters,
    tierListParams,
  ]);

  const effectiveTierByCharacterId = useMemo(
    () => (builtIds.length >= 3 ? (rosterTierById ?? new Map()) : new Map()),
    [builtIds.length, rosterTierById]
  );

  const filteredCharacters = useMemo(() => {
    const filtered = filterRosterCharacters({
      characters,
      criteria: {
        searchQuery,
        attributes: selectedAttributes,
        specialties: selectedSpecialties,
        status: statusFilter,
      },
      builtIdSet,
      customizedFieldsByChar,
      conflictsByChar,
    });
    return sortRosterCharacters(
      filtered,
      sortBy,
      effectiveTierByCharacterId,
      sortDirection
    );
  }, [
    characters,
    searchQuery,
    selectedAttributes,
    selectedSpecialties,
    statusFilter,
    builtIdSet,
    customizedFieldsByChar,
    conflictsByChar,
    sortBy,
    effectiveTierByCharacterId,
    sortDirection,
  ]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    selectedAttributes.length > 0 ||
    selectedSpecialties.length > 0 ||
    statusFilter !== 'all';

  const handleToggleAttribute = (attr: Attribute) => {
    setSelectedAttributes((prev) =>
      prev.includes(attr) ? prev.filter((a) => a !== attr) : [...prev, attr]
    );
  };

  const handleToggleSpecialty = (spec: Specialty) => {
    setSelectedSpecialties((prev) =>
      prev.includes(spec) ? prev.filter((s) => s !== spec) : [...prev, spec]
    );
  };

  const handleClearAllFilters = () => {
    setSearchQuery('');
    setSelectedAttributes([]);
    setSelectedSpecialties([]);
    setStatusFilter('all');
  };

  const handleChangeSortKey = (nextSort: RosterSortKey) => {
    setRosterSort({
      by: nextSort,
      direction: nextSort === 'name' ? 'asc' : 'desc',
    });
  };

  // When another tab (e.g. Tier List) opens an agent here, show the roster list
  // with that agent highlighted first, then open the sheet, so it's clear the
  // sheet reflects *your* roster rather than the tab you came from.
  const isTabActive = useTabActive();
  const wasTabActiveRef = useRef(isTabActive);
  const [isArriving, setIsArriving] = useState(false);
  useLayoutEffect(() => {
    const wasActive = wasTabActiveRef.current;
    wasTabActiveRef.current = isTabActive;
    if (!isTabActive || wasActive || !selectedCharacterId) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    setIsArriving(true);
    const timer = window.setTimeout(() => setIsArriving(false), ARRIVAL_REVEAL_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [isTabActive, selectedCharacterId]);

  const selectedCharacter: Character | null =
    selectedCharacterId && !isArriving
      ? charactersById.get(selectedCharacterId) ?? null
      : null;

  const statusCountForOption = (value: RosterStatusFilter): number | undefined => {
    switch (value) {
      case 'all':
        return summary.totalCount;
      case 'built':
        return summary.builtCount;
      case 'unbuilt':
        return summary.unbuiltCount;
      case 'customized':
        return summary.customizedCount;
      case 'conflicts':
        return summary.conflictCharacterCount;
      case 'unreleased':
        return summary.unreleasedCount;
    }
  };

  const masterPane = (
    <div className="min-w-0 space-y-3">
      {/* Header & Summary Counts */}
      <Card variant="default" padding="sm" hazardAccent className="space-y-3 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold tracking-wider text-[var(--text-primary)]">
              Agent Roster
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Toggle built agents, inspect team rankings, and tune live kit parameters.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="accent" size="md" chamfered mono>
              {summary.builtCount} / {summary.totalCount} Built
            </Badge>
            {summary.customizedCount > 0 ? (
              <Badge variant="info" size="md" dot mono>
                {summary.customizedCount} Customized
              </Badge>
            ) : null}
            <Badge variant="default" size="md" mono>
              {filteredCharacters.length} Shown
            </Badge>
          </div>
        </div>

        {builtIds.length < 3 ? (
          <div
            role="status"
            data-testid="roster-unranked-notice"
            className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)]"
          >
            Roster-relative tiers are <strong className="text-[var(--text-primary)]">Unranked</strong> until at least 3 agents are marked Built ({builtIds.length}/3 built) — tiers in Roster reflect performance with your Built squad.
          </div>
        ) : null}

        {/* Upstream Conflict Alert Banner */}
        {conflictCount > 0 ? (
          <div
            role="status"
            data-testid="roster-conflict-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--status-warning)] bg-[color-mix(in_srgb,var(--status-warning)_12%,transparent)] px-3 py-2"
          >
            <div className="flex min-w-0 items-center gap-2 text-xs text-[var(--text-primary)]">
              <WarningIcon size={16} className="shrink-0 text-[var(--status-warning)]" />
              <span>
                <strong className="font-semibold text-[var(--status-warning)]">
                  {summary.totalConflictCount} upstream override conflict
                  {summary.totalConflictCount === 1 ? '' : 's'}
                </strong>{' '}
                across {summary.conflictCharacterCount} agent
                {summary.conflictCharacterCount === 1 ? '' : 's'}. Review and choose Keep Mine or Accept New Base.
              </span>
            </div>
            <Button
              variant={statusFilter === 'conflicts' ? 'secondary' : 'outline'}
              size="sm"
              leftIcon={<ConflictDiffIcon size={14} />}
              onClick={() => {
                if (statusFilter === 'conflicts') {
                  setStatusFilter('all');
                } else {
                  setStatusFilter('conflicts');
                  const firstConflictChar = characters.find(
                    (c) => (conflictsByChar[c.id]?.length ?? 0) > 0
                  );
                  if (firstConflictChar) {
                    openCharacterDetail(firstConflictChar.id);
                  }
                }
              }}
            >
              {statusFilter === 'conflicts' ? 'Show All Agents' : 'Review Conflicts'}
            </Button>
          </div>
        ) : null}

        {/* Search + Sort + Filter Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search agent name, faction, or tag..."
            containerClassName="min-w-[200px] flex-1"
          />

          <div className="flex items-center gap-1.5">
            <label
              htmlFor="roster-sort-select"
              className="text-xs font-medium text-[var(--text-muted)]"
            >
              Sort
            </label>
            <select
              id="roster-sort-select"
              value={sortBy}
              onChange={(e) => handleChangeSortKey(e.target.value as RosterSortKey)}
              className="st-touch-adaptive min-h-[38px] rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
            >
              {ROSTER_SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() =>
                setRosterSort({
                  by: sortBy,
                  direction: sortDirection === 'desc' ? 'asc' : 'desc',
                })
              }
              aria-label={`Sort direction: ${sortDirection === 'desc' ? 'Descending' : 'Ascending'}`}
              title={
                sortBy === 'releaseDate'
                  ? sortDirection === 'desc'
                    ? 'Newest first'
                    : 'Oldest first'
                  : sortDirection === 'desc'
                    ? 'Highest first'
                    : 'Lowest / A-Z first'
              }
              className="st-touch-adaptive inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 font-mono-num text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
            >
              {sortDirection === 'desc' ? '↓' : '↑'}
            </button>

            <button
              type="button"
              aria-expanded={filtersExpanded}
              onClick={() => setFiltersExpanded((prev) => !prev)}
              className={[
                'st-touch-adaptive inline-flex min-h-[38px] items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors',
                filtersExpanded
                  ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              ].join(' ')}
            >
              <FilterIcon size={14} />
              <span className="hidden sm:inline">Filters</span>
            </button>
          </div>
        </div>

        {/* Status Filter Strip */}
        <div
          role="group"
          aria-label="Roster status filter"
          className="flex flex-wrap items-center gap-1.5"
        >
          {ROSTER_STATUS_OPTIONS.map((opt) => {
            const active = statusFilter === opt.value;
            const count = statusCountForOption(opt.value);
            const isConflictWarn = opt.value === 'conflicts' && (count ?? 0) > 0;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(opt.value)}
                className={[
                  'st-touch-adaptive inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors',
                  active
                    ? isConflictWarn
                      ? 'border-[var(--status-warning)] bg-[color-mix(in_srgb,var(--status-warning)_18%,transparent)] font-semibold text-[var(--status-warning)]'
                      : 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary-text)]'
                    : isConflictWarn
                      ? 'border-[color-mix(in_srgb,var(--status-warning)_45%,transparent)] bg-[var(--bg-surface)] text-[var(--status-warning)] hover:border-[var(--status-warning)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                <span>{opt.label}</span>
                {count !== undefined ? (
                  <span className="font-mono-num rounded-sm bg-[var(--bg-elevated)] px-1 text-xs text-[var(--text-muted)]">
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}

          {hasActiveFilters ? (
            <button
              type="button"
              onClick={handleClearAllFilters}
              className="st-touch-adaptive inline-flex min-h-[36px] items-center gap-1 rounded-sm border border-transparent px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <ResetIcon size={13} />
              <span>Reset Filters</span>
            </button>
          ) : null}
        </div>

        {/* Attribute & Specialty 7-Pill Filters */}
        {filtersExpanded ? (
          <div className="space-y-2 border-t border-[var(--border-default)] pt-2.5">
            <div className="space-y-1">
              <div className="text-xs font-medium text-[var(--text-muted)]">
                Attribute
              </div>
              <FilterPillBar
                ariaLabel="Filter by attribute"
                options={attributePillOptions}
                selectedValues={selectedAttributes}
                onToggle={handleToggleAttribute}
                onReset={() => setSelectedAttributes([])}
                wrap
              />
            </div>

            <div className="space-y-1">
              <div className="text-xs font-medium text-[var(--text-muted)]">
                Specialty
              </div>
              <FilterPillBar
                ariaLabel="Filter by specialty"
                options={specialtyPillOptions}
                selectedValues={selectedSpecialties}
                onToggle={handleToggleSpecialty}
                onReset={() => setSelectedSpecialties([])}
                wrap
              />
            </div>
          </div>
        ) : null}
      </Card>

      {/* Responsive Agent Card Grid (Zero portraits — pure Street-Tech typography + icons) */}
      {filteredCharacters.length === 0 ? (
        <Card variant="subtle" padding="lg" className="text-center">
          <p className="font-display text-sm font-semibold text-[var(--text-primary)]">
            No agents match current filters
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Adjust search terms, attribute/specialty pills, or status filters.
          </p>
          {hasActiveFilters ? (
            <div className="mt-3">
              <Button variant="secondary" size="sm" onClick={handleClearAllFilters}>
                Clear All Filters
              </Button>
            </div>
          ) : null}
        </Card>
      ) : (
        <div
          data-testid="roster-card-grid"
          className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 min-[1200px]:grid-cols-3"
        >
          {filteredCharacters.map((char) => {
            const built = builtIdSet.has(char.id);
            const isSelected = selectedCharacterId === char.id;
            const tierEntry = effectiveTierByCharacterId.get(char.id);
            const charCustomFields = customizedFieldsByChar[char.id] ?? [];
            const charConflicts = conflictsByChar[char.id] ?? [];
            const derivedDamageFocus = getDerivedDamageFocus(char.damageBreakdown);

            return (
              <article
                key={char.id}
                data-testid={`roster-card-${char.id}`}
                data-selected={isSelected ? 'true' : 'false'}
                onClick={() => openCharacterDetail(char.id)}
                className={[
                  'group relative flex min-w-0 cursor-pointer flex-col justify-between gap-2.5 rounded-sm border p-3 shadow-[var(--shadow-card)] transition-colors',
                  isSelected
                    ? 'border-[var(--border-active)] bg-[var(--bg-elevated)] ring-1 ring-[color-mix(in_srgb,var(--border-active)_45%,transparent)]'
                    : built
                      ? 'border-[color-mix(in_srgb,var(--status-success)_38%,var(--border-default))] bg-[var(--bg-surface)] hover:border-[var(--border-active)] hover:bg-[var(--bg-elevated)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-active)] hover:bg-[var(--bg-elevated)]',
                ].join(' ')}
              >
                {/* Top Identity Row */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCharacterDetail(char.id);
                        }}
                        className="font-display truncate text-left text-sm font-bold tracking-wide text-[var(--text-primary)] group-hover:text-[var(--accent-primary-text)] focus:outline-none"
                      >
                        {char.name}
                      </button>
                      {charCustomFields.length > 0 ? (
                        <span
                          aria-label={`${charCustomFields.length} customized fields`}
                          title={`${charCustomFields.length} customized override(s)`}
                          className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent-primary)] ring-1 ring-[var(--border-active)]"
                        />
                      ) : null}
                    </div>
                    <div className="truncate text-xs text-[var(--text-muted)]">
                      {char.faction}
                    </div>
                  </div>

                  {tierEntry ? (
                    <TierStamp tier={tierEntry.tier} size="sm" />
                  ) : (
                    <span className="chamfer-sm inline-flex min-w-[2.25rem] items-center justify-center bg-[var(--bg-elevated)] px-2 py-0.5 font-mono-num text-xs font-semibold text-[var(--text-muted)]">
                      —
                    </span>
                  )}
                </div>

                {/* Badges Row */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant={char.rank === 'S' ? 'accent' : 'default'}
                    size="sm"
                    mono
                  >
                    {char.rank}
                  </Badge>
                  <AttributeBadge attribute={char.attribute} size="sm" />
                  <SpecialtyBadge specialty={char.specialty} size="sm" />
                  {(() => {
                    const invLabel = formatAgentInvestmentBadge(
                      char,
                      investments[char.id]
                    );
                    if (!invLabel) return null;
                    return (
                      <Badge
                        variant={applyInvestments ? 'info' : 'default'}
                        size="sm"
                        mono
                      >
                        {invLabel}
                      </Badge>
                    );
                  })()}
                  {isCharacterOnBanner(char) ? (
                    <Badge
                      variant="warning"
                      size="sm"
                      dot
                      data-testid="on-banner-badge"
                      title={getOnBannerTooltip(char)}
                    >
                      UP
                    </Badge>
                  ) : null}
                  {!char.released ? (
                    <Badge variant="warning" size="sm">
                      Unreleased
                    </Badge>
                  ) : null}
                  {charConflicts.length > 0 ? (
                    <Badge
                      variant="danger"
                      size="sm"
                      icon={<ConflictDiffIcon size={12} />}
                    >
                      Conflict ({charConflicts.length})
                    </Badge>
                  ) : null}
                </div>

                {/* Stats + 1-Tap Built Toggle (>=44px touch target, stops propagation) */}
                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <div>
                      <div className="text-xs text-[var(--text-muted)]">Field Time</div>
                      <div className="font-mono-num text-sm font-normal text-[var(--text-primary)]">
                        {formatScoreValue(char.fieldTime, 2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-[var(--text-muted)]">Dmg Focus</div>
                      <div className="font-mono-num text-sm font-normal text-[var(--text-primary)]">
                        {formatScoreValue(derivedDamageFocus, 2)}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-pressed={built}
                    aria-label={built ? `${char.name}: Built` : `Mark ${char.name} as Built`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleBuilt(char.id);
                    }}
                    className={[
                      'inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-sm border px-3 py-1.5 text-xs font-bold uppercase tracking-wide transition-colors',
                      built
                        ? 'border-[var(--status-success)] bg-[color-mix(in_srgb,var(--status-success)_16%,transparent)] text-[var(--status-success)] hover:brightness-110'
                        : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-active)] hover:text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    <CheckIcon size={14} />
                    <span>{built ? 'Built' : 'Build'}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );

  const handleConfirmResetCharacter = (characterId: string) => {
    const fields = customizedFieldsByChar[characterId] ?? [];
    if (fields.length === 0) return;

    const char = charactersById.get(characterId);
    const charName = char?.name ?? characterId;
    const prevOverrides = cloneValue(profile.overrides);
    const fieldPreview =
      fields.length <= 5
        ? fields.join(', ')
        : `${fields.slice(0, 5).join(', ')}, and ${fields.length - 5} more`;

    confirmAction({
      title: `Reset ${charName} to Canonical?`,
      description: `This will discard all ${fields.length} custom override${fields.length === 1 ? '' : 's'} for ${charName} and restore their canonical kit stats, tags, and synergy rules.`,
      details: [
        `Overridden fields (${fields.length}): ${fieldPreview}.`,
        'Does not change Built status or Mindscape/W-Engine investment.',
      ],
      confirmLabel: 'Reset Character',
      tone: 'danger',
      onConfirm: () => {
        resetCharacterOverrides(characterId);
      },
      undoLabel: `Reset ${charName} overrides to canonical.`,
      onUndo: () => {
        restoreProfileFields({ overrides: prevOverrides });
      },
    });
  };

  const handleConfirmResetInvestment = (char: Character) => {
    const currentInvestment = investments[char.id];
    const badge = formatAgentInvestmentBadge(char, currentInvestment);
    if (!currentInvestment && !badge) return;

    const prevInvestments = cloneValue(profile.investments);
    const baseline = defaultInvestmentForCharacter(char);
    const potBaselineSuffix =
      baseline.potential !== undefined ? ` / P${baseline.potential}` : '';
    const baselineLabel =
      baseline.wEnginePhase > 0
        ? `M${baseline.mindscape}W${baseline.wEnginePhase}${potBaselineSuffix}`
        : `M${baseline.mindscape} W0 (No Sig)${potBaselineSuffix}`;
    const currentLabel = badge ?? baselineLabel;
    const sigName = char.investmentModifiers?.sigWEngineName;

    const details: string[] = [
      `Reverts ${char.name} from ${currentLabel} to ${baselineLabel} baseline (0.00 investment delta).`,
    ];
    if (sigName) {
      details.push(
        baseline.wEnginePhase > 0
          ? `Signature W-Engine restored to W${baseline.wEnginePhase} (${sigName}).`
          : `Signature W-Engine unequipped (${sigName}).`
      );
    }
    if (baseline.potential !== undefined) {
      details.push(
        `Awakened Potential restored to free P${baseline.potential} baseline (0.00).`
      );
    }
    details.push(
      'Team scores, Tier List ratings, and Pull Advisor rankings will recalculate immediately.'
    );

    confirmAction({
      title: `Reset ${char.name} Investment?`,
      description: `This will reset ${char.name}'s Mindscape and Signature W-Engine investment from ${currentLabel} back to their ${baselineLabel} baseline.`,
      details,
      confirmLabel: 'Reset Investment',
      tone: 'danger',
      onConfirm: () => {
        resetAgentInvestment(char.id);
      },
      undoLabel: `Reset ${char.name} investment to ${baselineLabel}.`,
      onUndo: () => {
        restoreProfileFields({ investments: prevInvestments });
      },
    });
  };

  const handleResetFieldWithUndo = (characterId: string, fieldPath: string) => {
    const prevOverrides = cloneValue(profile.overrides);
    const charName = charactersById.get(characterId)?.name ?? characterId;
    resetFieldOverride(characterId, fieldPath);
    showUndoToast({
      message: `Reset ${charName} · ${fieldPath} to canonical.`,
      onUndo: () => {
        restoreProfileFields({ overrides: prevOverrides });
      },
    });
  };

  const detailPane = selectedCharacter ? (
    <CharacterDetailPanel
      character={selectedCharacter}
      canonicalCharacter={CHARACTERS_BY_ID.get(selectedCharacter.id)}
      tierEntry={effectiveTierByCharacterId.get(selectedCharacter.id)}
      customizedFields={customizedFieldsByChar[selectedCharacter.id] ?? []}
      conflicts={conflictsByChar[selectedCharacter.id] ?? []}
      isBuilt={builtIdSet.has(selectedCharacter.id)}
      onToggleBuilt={toggleBuilt}
      investment={investments[selectedCharacter.id]}
      applyInvestments={applyInvestments}
      onSetInvestment={(patch) => setAgentInvestment(selectedCharacter.id, patch)}
      onResetInvestment={() => handleConfirmResetInvestment(selectedCharacter)}
      onSetOverride={setCharacterOverride}
      onResetField={handleResetFieldWithUndo}
      onResetCharacter={handleConfirmResetCharacter}
      onKeepConflict={keepOverrideConflict}
      onAcceptConflict={acceptUpstreamConflict}
      onJumpToTeams={jumpToTeamsWithCharacters}
      onOpenCharacterDetail={openCharacterDetail}
      allCharactersById={charactersById}
      tierListParams={tierListParams}
      builtCharacterIds={builtIds}
      investments={investments}
      client={client}
      engineReady={ready}
      engineRevision={engineRevision}
    />
  ) : null;

  return (
    <MasterDetailLayout
      master={
        <div className={isArriving ? 'st-animate-slide-left' : undefined}>
          {masterPane}
        </div>
      }
      detail={detailPane}
      hasSelection={Boolean(selectedCharacter)}
      onCloseDetail={closeCharacterDetail}
      detailTitle={selectedCharacter?.name}
      detailSubtitle={
        selectedCharacter
          ? `${selectedCharacter.attribute} ${selectedCharacter.specialty} · ${selectedCharacter.faction}`
          : undefined
      }
      splitOn="tablet"
      phoneDrawerVariant="bottom-sheet"
      stickyInspector
      emptyDetail={
        <div className="flex min-h-[260px] flex-col items-center justify-center text-center">
          <span className="chamfer-sm bg-[var(--bg-elevated)] px-3 py-1 font-display text-xs font-semibold tracking-wider text-[var(--text-muted)]">
            AGENT INSPECTOR STANDBY
          </span>
          <p className="mt-2.5 max-w-[30ch] text-xs text-[var(--text-secondary)]">
            Select any agent card to inspect Top 3 Strongest Teams, declarative synergy rules, and live kit parameters.
          </p>
        </div>
      }
    />
  );
}
