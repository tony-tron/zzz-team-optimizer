import { useMemo, useState, type CSSProperties, type JSX } from 'react';
import { useFormFactor } from '@/components/layout';
import {
  AttributeBadge,
  Badge,
  Button,
  Card,
  CardContent,
  FilterPillBar,
  SearchInput,
  SegmentedControl,
  InvestmentModeToggle,
  SpecialtyBadge,
  TierStamp,
  getTierStampMeta,
  type FilterPillOption,
} from '@/components/ui';
import { useOptimizer } from '@/context';
import { resolveEffectiveMetaMode } from '@/engine';
import {
  ATTRIBUTE_ICON_DEFS,
  AttributeIcon,
  CheckIcon,
  FilterIcon,
  ResetIcon,
  SettingsIcon,
  SpecialtyIcon,
  TeamsIcon,
  TierListIcon,
} from '@/icons';
import { useMergedCharacters, useUserProfile } from '@/state';
import { formatAgentInvestmentBadge } from '../roster/rosterHelpers';
import {
  ATTRIBUTES,
  SPECIALTIES,
  type Attribute,
  type Character,
  type CompactTeamSummary,
  type Specialty,
} from '@/types';
import { TierParamsDrawer } from './TierParamsDrawer';
import {
  buildTierListDisplayEntries,
  formatTopXPercentLabel,
  groupEntriesByTier,
  sortTierListDisplayEntries,
  type SortDirection,
  type TierListDisplayEntry,
  type TierListDisplayMode,
  type TierTableSortField,
} from './tierListHelpers';

function TeamChip({
  team,
  highlightCharId,
  charactersById,
  onJump,
}: {
  team: CompactTeamSummary;
  highlightCharId: string;
  charactersById: ReadonlyMap<string, Character>;
  onJump: (characterIds: string[]) => void;
}) {
  const labels = team.characterIds.map(
    (id) => charactersById.get(id)?.name ?? id
  );

  return (
    <button
      type="button"
      onClick={() => onJump([...team.characterIds])}
      title={`Inspect ${labels.join(' / ')} (${team.totalStrength.toFixed(2)}) in Teams Explorer`}
      className="st-touch-adaptive inline-flex max-w-full items-center gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-1 text-left text-xs transition-colors hover:border-[var(--border-active)] hover:bg-[var(--accent-primary-soft)]"
    >
      <TeamsIcon
        size={12}
        className="shrink-0 text-[var(--text-muted)]"
        aria-hidden="true"
      />
      <span className="truncate text-[var(--text-primary)]">
        {labels.map((name, idx) => {
          const cid = team.characterIds[idx]!;
          const isSelf = cid === highlightCharId;
          return (
            <span key={cid}>
              {idx > 0 ? (
                <span className="mx-1 text-[var(--text-muted)]">/</span>
              ) : null}
              <span className={isSelf ? 'font-semibold text-[var(--accent-primary-text)]' : ''}>
                {name}
              </span>
            </span>
          );
        })}
      </span>
      <span className="font-mono-num shrink-0 rounded-sm bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs font-bold text-[var(--accent-primary-text)]">
        {team.totalStrength.toFixed(2)}
      </span>
    </button>
  );
}

function TierBoardTile({
  item,
  charactersById,
  investmentBadge,
  onOpenDetail,
  onJumpTeam,
}: {
  item: TierListDisplayEntry;
  charactersById: ReadonlyMap<string, Character>;
  investmentBadge?: string | null;
  onOpenDetail: (id: string) => void;
  onJumpTeam: (ids: string[]) => void;
}) {
  const { entry, character, rank, isBuilt, isCustomized } = item;
  const topTeam = entry.strongestTeams[0];
  const attrDef = ATTRIBUTE_ICON_DEFS[character.attribute];

  const accentBorderStyle: CSSProperties = {
    borderTopColor: `var(${attrDef.colorToken})`,
    borderTopWidth: '2px',
  };

  return (
    <div
      style={accentBorderStyle}
      className="flex min-w-0 flex-col justify-between rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] transition-colors hover:border-[var(--border-active)]"
    >
      <button
        type="button"
        onClick={() => onOpenDetail(character.id)}
        className="st-touch-adaptive flex w-full flex-col gap-2 p-2.5 text-left transition-colors hover:bg-[var(--bg-surface)]"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="font-mono-num text-xs font-semibold text-[var(--text-muted)]">
                #{rank}
              </span>
              <span className="truncate text-sm font-bold text-[var(--text-primary)]">
                {character.name}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {isBuilt ? (
              <span
                title="Built in your roster"
                className="inline-flex items-center gap-0.5 rounded-sm bg-[color-mix(in_srgb,var(--status-success)_16%,transparent)] px-1.5 py-0.5 text-xs font-semibold text-[var(--status-success)]"
              >
                <CheckIcon size={11} />
                <span>Built</span>
              </span>
            ) : null}
            {!character.released ? (
              <Badge variant="secondary" size="sm">
                Upcoming
              </Badge>
            ) : null}
            {isCustomized ? (
              <span
                title="Customized stats or formulas"
                aria-label="Customized"
                className="h-2 w-2 rounded-full bg-[var(--accent-primary)]"
              />
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <AttributeBadge attribute={character.attribute} size="sm" shortLabel />
          <SpecialtyBadge specialty={character.specialty} size="sm" shortLabel />
          {investmentBadge ? (
            <Badge variant="info" size="sm" mono>
              {investmentBadge}
            </Badge>
          ) : null}
        </div>

        <div className="grid grid-cols-3 gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs">
          <div>
            <div className="text-xs text-[var(--text-muted)]">Score</div>
            <div className="font-mono-num font-bold text-[var(--accent-primary-text)]">
              {entry.tierScore.toFixed(3)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--text-muted)]">Meta</div>
            <div className="font-mono-num font-semibold text-[var(--text-primary)]">
              {entry.numMetaTeams}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--text-muted)]">Peak</div>
            <div className="font-mono-num font-semibold text-[var(--text-primary)]">
              {entry.maxTeamStrength.toFixed(2)}
            </div>
          </div>
        </div>
      </button>

      {topTeam ? (
        <div className="border-t border-[var(--border-default)] px-2 py-1.5">
          <button
            type="button"
            onClick={() => onJumpTeam([...topTeam.characterIds])}
            title="Jump to strongest team in Teams Explorer"
            className="flex w-full items-center justify-between gap-1.5 rounded-sm px-1 py-0.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--accent-primary-soft)] hover:text-[var(--text-primary)]"
          >
            <span className="truncate">
              {topTeam.characterIds
                .map((cid) => charactersById.get(cid)?.name ?? cid)
                .join(' / ')}
            </span>
            <span className="font-mono-num shrink-0 font-semibold text-[var(--accent-primary-text)]">
              {topTeam.totalStrength.toFixed(2)}
            </span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function TierListView(): JSX.Element {
  const {
    ready,
    computing,
    tierList,
    openCharacterDetail,
    jumpToTeamsWithCharacters,
    setActiveTab,
  } = useOptimizer();
  const {
    builtIds,
    builtIdSet,
    tierListParams,
    isTierListParamsCustomized,
    setTierListParams,
    resetTierListParams,
    investments,
    applyInvestments,
    setApplyInvestments,
  } = useUserProfile();
  const { charactersById, customizedFieldsByChar } = useMergedCharacters();
  const { isPhone, isFoldable } = useFormFactor();

  const [displayMode, setDisplayMode] = useState<TierListDisplayMode>('board');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedAttributes, setSelectedAttributes] = useState<Attribute[]>([]);
  const [selectedSpecialties, setSelectedSpecialties] = useState<Specialty[]>([]);
  const [showFiltersMobile, setShowFiltersMobile] = useState<boolean>(false);
  const [paramsDrawerOpen, setParamsDrawerOpen] = useState<boolean>(false);
  const [sortField, setSortField] = useState<TierTableSortField>('rank');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  const attributeOptions = useMemo<FilterPillOption<Attribute>[]>(
    () =>
      ATTRIBUTES.map((attr) => {
        const def = ATTRIBUTE_ICON_DEFS[attr];
        return {
          value: attr,
          label: attr,
          icon: (
            <AttributeIcon attribute={attr} size={14} useSemanticColor={false} />
          ),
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

  const displayEntries = useMemo(
    () =>
      buildTierListDisplayEntries(
        tierList,
        charactersById,
        builtIdSet,
        customizedFieldsByChar,
        {
          searchQuery,
          attributes: selectedAttributes,
          specialties: selectedSpecialties,
        }
      ),
    [
      tierList,
      charactersById,
      builtIdSet,
      customizedFieldsByChar,
      searchQuery,
      selectedAttributes,
      selectedSpecialties,
    ]
  );

  const sortedTableEntries = useMemo(
    () => sortTierListDisplayEntries(displayEntries, sortField, sortDirection),
    [displayEntries, sortField, sortDirection]
  );

  const tierGroups = useMemo(
    () => groupEntriesByTier(displayEntries, tierListParams.breakpoints),
    [displayEntries, tierListParams.breakpoints]
  );

  const hasActiveLocalFilters =
    searchQuery.trim().length > 0 ||
    selectedAttributes.length > 0 ||
    selectedSpecialties.length > 0;

  const topXHeaderLabel = formatTopXPercentLabel(
    tierListParams.topXPercentStrongestTeam
  );

  const toggleAttribute = (attr: Attribute) => {
    setSelectedAttributes((prev) =>
      prev.includes(attr) ? prev.filter((a) => a !== attr) : [...prev, attr]
    );
  };

  const toggleSpecialty = (spec: Specialty) => {
    setSelectedSpecialties((prev) =>
      prev.includes(spec) ? prev.filter((s) => s !== spec) : [...prev, spec]
    );
  };

  const resetLocalFilters = () => {
    setSearchQuery('');
    setSelectedAttributes([]);
    setSelectedSpecialties([]);
  };

  const handleSortColumn = (field: TierTableSortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'rank' || field === 'name' ? 'asc' : 'desc');
    }
  };

  const useCompactTableCards = isPhone || isFoldable;
  const activeFilterCount =
    selectedAttributes.length + selectedSpecialties.length;

  return (
    <div className="space-y-4">
      {/* Header & Mode Switcher */}
      <Card hazardAccent>
        <CardContent className="space-y-4 pt-1">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <TierListIcon
                  size={20}
                  className="shrink-0 text-[var(--accent-primary-text)]"
                />
                <h2 className="font-display text-lg font-bold tracking-wide text-[var(--text-primary)]">
                  Agent Tier List
                </h2>
                {isTierListParamsCustomized ? (
                  <Badge variant="accent" dot>
                    Customized Weights
                  </Badge>
                ) : null}
                {computing ? (
                  <Badge variant="info" dot>
                    Updating
                  </Badge>
                ) : null}
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Dynamic rankings combining Meta Teams (≥{' '}
                <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                  {resolveEffectiveMetaMode(tierListParams) === 'auto'
                    ? tierList?.resolvedMetaThreshold !== undefined
                      ? tierList.resolvedMetaThreshold.toFixed(2)
                      : 'Auto'
                    : tierListParams.metaStrengthThreshold.toFixed(2)}
                </span>
                {resolveEffectiveMetaMode(tierListParams) === 'auto' ? (
                  <span>
                    {' '}
                    · Auto Top{' '}
                    {Number(
                      ((tierListParams.metaAutoTopPercent ?? 0.05) * 100).toFixed(1)
                    )}
                    %
                  </span>
                ) : null}
                ) and {topXHeaderLabel} team strength. Click any agent to inspect
                or any team chip to jump to Teams Explorer.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <InvestmentModeToggle
                applyInvestments={applyInvestments}
                onToggle={setApplyInvestments}
                investments={investments}
                compact
              />
              <SegmentedControl<TierListDisplayMode>
                ariaLabel="Tier list display mode"
                value={displayMode}
                onChange={setDisplayMode}
                options={[
                  { value: 'board', label: 'Tier Board' },
                  { value: 'table', label: 'Detailed Metrics Table' },
                ]}
              />
            </div>
          </div>

          {/* Summary KPI Strip */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="default" mono>
              {displayEntries.length} / {tierList?.entries.length ?? 0} Agents
            </Badge>
            <Badge variant="default" mono>
              Max Meta Teams: {tierList?.maxNumMetaTeams ?? 0}
            </Badge>
            <Badge variant="default" mono>
              Peak Team: {tierList ? tierList.maxTeamStrength.toFixed(2) : '—'}
            </Badge>
            <Badge variant="default" mono>
              Weight:{' '}
              {Math.round(tierListParams.tierScoreStrongerWeight * 100)}/
              {Math.round((1 - tierListParams.tierScoreStrongerWeight) * 100)}
            </Badge>
            {tierList ? (
              <Badge variant="outline" mono>
                {tierList.computeTimeMs.toFixed(1)} ms
              </Badge>
            ) : null}
          </div>

          {/* Primary Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={tierListParams.onlyIncludeBuilt}
                onClick={() =>
                  setTierListParams({
                    ...tierListParams,
                    onlyIncludeBuilt: !tierListParams.onlyIncludeBuilt,
                  })
                }
                className={[
                  'st-touch-adaptive inline-flex items-center gap-1.5 rounded-sm border px-3 py-1.5 text-xs font-semibold transition-colors',
                  tierListParams.onlyIncludeBuilt
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                <CheckIcon size={13} />
                <span>Only Built</span>
                <span className="font-mono-num rounded-sm bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs text-[var(--text-muted)]">
                  {builtIds.length}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={tierListParams.onlyIncludeReleased}
                onClick={() =>
                  setTierListParams({
                    ...tierListParams,
                    onlyIncludeReleased: !tierListParams.onlyIncludeReleased,
                  })
                }
                className={[
                  'st-touch-adaptive inline-flex items-center gap-1.5 rounded-sm border px-3 py-1.5 text-xs font-semibold transition-colors',
                  tierListParams.onlyIncludeReleased
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                <span>Only Released</span>
              </button>

              {isPhone ? (
                <Button
                  variant={activeFilterCount > 0 ? 'secondary' : 'outline'}
                  size="sm"
                  leftIcon={<FilterIcon size={14} />}
                  onClick={() => setShowFiltersMobile((v) => !v)}
                >
                  Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                </Button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isTierListParamsCustomized ? (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<ResetIcon size={14} />}
                  onClick={resetTierListParams}
                >
                  Reset Params
                </Button>
              ) : null}
              <Button
                variant={isTierListParamsCustomized ? 'secondary' : 'outline'}
                size="sm"
                leftIcon={<SettingsIcon size={14} />}
                onClick={() => setParamsDrawerOpen(true)}
              >
                Customize Weights &amp; Breakpoints
              </Button>
            </div>
          </div>

          {/* Search & Attribute/Specialty Filters */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Search agent, faction, or tag..."
                containerClassName="min-w-[220px] flex-1"
              />
              {hasActiveLocalFilters ? (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<ResetIcon size={13} />}
                  onClick={resetLocalFilters}
                >
                  Clear Filters
                </Button>
              ) : null}
            </div>

            {!isPhone || showFiltersMobile ? (
              <div className="space-y-2">
                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                  <span className="w-20 shrink-0 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                    Attribute
                  </span>
                  <FilterPillBar
                    ariaLabel="Filter tier list by attribute"
                    options={attributeOptions}
                    selectedValues={selectedAttributes}
                    onToggle={toggleAttribute}
                    onReset={() => setSelectedAttributes([])}
                  />
                </div>
                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                  <span className="w-20 shrink-0 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                    Specialty
                  </span>
                  <FilterPillBar
                    ariaLabel="Filter tier list by specialty"
                    options={specialtyOptions}
                    selectedValues={selectedSpecialties}
                    onToggle={toggleSpecialty}
                    onReset={() => setSelectedSpecialties([])}
                  />
                </div>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Main Content */}
      {!ready && !tierList ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-[var(--text-secondary)]">
            Initializing combat engine and computing Tier List...
          </CardContent>
        </Card>
      ) : tierList && tierList.entries.length === 0 ? (
        <Card>
          <CardContent className="space-y-3 py-10 text-center">
            <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
              No Valid 3-Agent Teams Found
            </h3>
            <p className="mx-auto max-w-md text-xs text-[var(--text-secondary)]">
              {tierListParams.onlyIncludeBuilt && builtIds.length < 3
                ? `Only Built is enabled, but you currently have ${builtIds.length} Built agent(s). Mark at least 3 Built agents in Roster or turn off Only Built to view full rankings.`
                : 'No teams matched the current Only Built / Only Released engine filters.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {tierListParams.onlyIncludeBuilt ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() =>
                    setTierListParams({
                      ...tierListParams,
                      onlyIncludeBuilt: false,
                    })
                  }
                >
                  Show All Agents
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setActiveTab('roster')}
              >
                Open Roster
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : displayEntries.length === 0 ? (
        <Card>
          <CardContent className="space-y-3 py-10 text-center">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              No agents match your search or Attribute/Specialty filters.
            </p>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<ResetIcon size={14} />}
              onClick={resetLocalFilters}
            >
              Reset Filters
            </Button>
          </CardContent>
        </Card>
      ) : displayMode === 'board' ? (
        /* TIER BOARD MODE */
        <div className="space-y-3" data-testid="tier-board">
          {tierGroups.map((group) => {
            const stampMeta = getTierStampMeta(group.tier);
            return (
              <section
                key={group.tier}
                aria-label={group.tier}
                style={{
                  borderLeftWidth: '4px',
                  borderLeftColor: `var(${stampMeta.bgToken})`,
                }}
                className="overflow-hidden rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)]"
              >
                <div className="flex flex-col sm:flex-row">
                  {/* Chamfered Tier Row Header */}
                  <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] px-3.5 py-2.5 sm:w-36 sm:flex-col sm:items-start sm:justify-center sm:border-r sm:border-b-0">
                    <div className="flex items-center gap-2 sm:flex-col sm:items-start">
                      <TierStamp
                        tier={group.tier}
                        size="lg"
                        showFullLabel
                      />
                      {getTierStampMeta(group.tier).label !== group.tier ? (
                        <span className="font-display text-xs font-bold text-[var(--text-primary)]">
                          {group.tier}
                        </span>
                      ) : null}
                      <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                        Score ≥ {group.minScore.toFixed(2)}
                      </span>
                    </div>
                    <Badge variant="default" mono size="sm">
                      {group.entries.length}{' '}
                      {group.entries.length === 1 ? 'agent' : 'agents'}
                    </Badge>
                  </div>

                  {/* Agent Tiles */}
                  <div className="min-w-0 flex-1 p-3">
                    {group.entries.length === 0 ? (
                      <div className="flex min-h-[56px] items-center text-xs text-[var(--text-muted)]">
                        No matching agents in {group.tier}.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {group.entries.map((item) => (
                          <TierBoardTile
                            key={item.character.id}
                            item={item}
                            charactersById={charactersById}
                            investmentBadge={
                              applyInvestments
                                ? formatAgentInvestmentBadge(
                                    item.character,
                                    investments[item.character.id]
                                  )
                                : null
                            }
                            onOpenDetail={openCharacterDetail}
                            onJumpTeam={jumpToTeamsWithCharacters}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      ) : useCompactTableCards ? (
        /* DETAILED METRICS TABLE - COMPACT CARDS (PHONE & FOLDABLE) */
        <div className="space-y-2.5" data-testid="tier-metrics-cards">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-[var(--text-muted)]">
              Sort:
            </span>
            {(
              [
                ['rank', 'Rank'],
                ['tierScore', 'Tier Score'],
                ['numMetaTeams', 'Meta Teams'],
                ['topXScore', topXHeaderLabel],
                ['maxTeamStrength', 'Peak Team'],
              ] as const
            ).map(([field, label]) => {
              const active = sortField === field;
              return (
                <button
                  key={field}
                  type="button"
                  onClick={() => handleSortColumn(field)}
                  className={[
                    'st-touch-adaptive rounded-sm border px-2.5 py-1 text-xs font-medium',
                    active
                      ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)] font-semibold'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]',
                  ].join(' ')}
                >
                  {label}
                  {active ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : ''}
                </button>
              );
            })}
          </div>

          {sortedTableEntries.map((item) => {
            const { entry, character, rank, isBuilt, topXStrength } = item;
            return (
              <Card key={character.id} padding="sm">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="font-mono-num text-xs font-bold text-[var(--text-muted)]">
                        #{rank}
                      </span>
                      <TierStamp tier={entry.tier} size="sm" />
                      <button
                        type="button"
                        onClick={() => openCharacterDetail(character.id)}
                        className="min-w-0 truncate text-left text-sm font-bold text-[var(--text-primary)] underline-offset-2 hover:text-[var(--accent-primary-text)] hover:underline"
                      >
                        {character.name}
                      </button>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {isBuilt ? (
                        <Badge variant="success" size="sm">
                          Built
                        </Badge>
                      ) : null}
                      {!character.released ? (
                        <Badge variant="secondary" size="sm">
                          Upcoming
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <AttributeBadge attribute={character.attribute} size="sm" />
                    <SpecialtyBadge specialty={character.specialty} size="sm" />
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2 text-xs">
                    <div>
                      <div className="text-xs text-[var(--text-muted)]">
                        Tier Score
                      </div>
                      <div className="font-mono-num text-sm font-bold text-[var(--accent-primary-text)]">
                        {entry.tierScore.toFixed(3)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-[var(--text-muted)]">
                        Meta Teams
                      </div>
                      <div className="font-mono-num font-bold text-[var(--text-primary)]">
                        {entry.numMetaTeams}
                      </div>
                      <div className="font-mono-num text-xs text-[var(--text-secondary)]">
                        norm {entry.numMetaTeamsTierScore.toFixed(3)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-[var(--text-muted)]">
                        {topXHeaderLabel}
                      </div>
                      <div className="font-mono-num font-bold text-[var(--text-primary)]">
                        {topXStrength.toFixed(2)}
                      </div>
                      <div className="font-mono-num text-xs text-[var(--text-secondary)]">
                        norm {entry.maxTeamStrengthTierScore.toFixed(3)}
                      </div>
                    </div>
                  </div>

                  {entry.strongestTeams.length > 0 ? (
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-[var(--text-muted)]">
                        Top Strongest Teams
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {entry.strongestTeams.slice(0, 3).map((team) => (
                          <TeamChip
                            key={team.teamId}
                            team={team}
                            highlightCharId={character.id}
                            charactersById={charactersById}
                            onJump={jumpToTeamsWithCharacters}
                          />
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        /* DETAILED METRICS TABLE - FULL TABLE (TABLET / LAPTOP / DESKTOP) */
        <Card padding="none" className="overflow-hidden" data-testid="tier-metrics-table">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                  <th className="px-3 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortColumn('rank')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                    >
                      <span>Rank</span>
                      {sortField === 'rank'
                        ? sortDirection === 'asc'
                          ? '↑'
                          : '↓'
                        : null}
                    </button>
                  </th>
                  <th className="px-3 py-3 whitespace-nowrap">Tier</th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortColumn('name')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                    >
                      <span>Agent</span>
                      {sortField === 'name'
                        ? sortDirection === 'asc'
                          ? '↑'
                          : '↓'
                        : null}
                    </button>
                  </th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortColumn('tierScore')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                    >
                      <span>Tier Score</span>
                      {sortField === 'tierScore'
                        ? sortDirection === 'asc'
                          ? '↑'
                          : '↓'
                        : null}
                    </button>
                  </th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortColumn('numMetaTeams')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                    >
                      <span>Meta Teams (Raw / Norm)</span>
                      {sortField === 'numMetaTeams'
                        ? sortDirection === 'asc'
                          ? '↑'
                          : '↓'
                        : null}
                    </button>
                  </th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSortColumn('topXScore')}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                    >
                      <span>{topXHeaderLabel} (Str / Norm)</span>
                      {sortField === 'topXScore'
                        ? sortDirection === 'asc'
                          ? '↑'
                          : '↓'
                        : null}
                    </button>
                  </th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    Top 3 Strongest Teams
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {sortedTableEntries.map((item) => {
                  const {
                    entry,
                    character,
                    rank,
                    isBuilt,
                    isCustomized,
                    topXStrength,
                  } = item;

                  return (
                    <tr
                      key={character.id}
                      className="transition-colors hover:bg-[var(--bg-elevated)]"
                    >
                      <td className="font-mono-num px-3 py-3 font-bold text-[var(--text-muted)]">
                        #{rank}
                      </td>
                      <td className="px-3 py-3">
                        <TierStamp tier={entry.tier} size="sm" />
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openCharacterDetail(character.id)}
                              className="text-left text-sm font-bold text-[var(--text-primary)] underline-offset-2 hover:text-[var(--accent-primary-text)] hover:underline"
                            >
                              {character.name}
                            </button>
                            {isBuilt ? (
                              <Badge variant="success" size="sm">
                                Built
                              </Badge>
                            ) : null}
                            {!character.released ? (
                              <Badge variant="secondary" size="sm">
                                Upcoming
                              </Badge>
                            ) : null}
                            {isCustomized ? (
                              <span
                                title="Customized overrides active"
                                className="h-2 w-2 rounded-full bg-[var(--accent-primary)]"
                              />
                            ) : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            <AttributeBadge
                              attribute={character.attribute}
                              size="sm"
                              shortLabel
                            />
                            <SpecialtyBadge
                              specialty={character.specialty}
                              size="sm"
                              shortLabel
                            />
                          </div>
                        </div>
                      </td>
                      <td className="font-mono-num px-3 py-3 text-right">
                        <span className="rounded-sm bg-[var(--accent-primary-soft)] px-2 py-1 text-sm font-bold text-[var(--accent-primary-text)]">
                          {entry.tierScore.toFixed(3)}
                        </span>
                      </td>
                      <td className="font-mono-num px-3 py-3 text-right">
                        <div className="font-bold text-[var(--text-primary)]">
                          {entry.numMetaTeams}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          norm {entry.numMetaTeamsTierScore.toFixed(3)}
                        </div>
                        <div className="mt-1 ml-auto h-1 w-20 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                          <div
                            className="h-full bg-[var(--accent-primary)]"
                            style={{
                              width: `${Math.min(100, Math.round(entry.numMetaTeamsTierScore * 100))}%`,
                            }}
                          />
                        </div>
                      </td>
                      <td className="font-mono-num px-3 py-3 text-right">
                        <div className="font-bold text-[var(--text-primary)]">
                          {topXStrength.toFixed(2)}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          norm {entry.maxTeamStrengthTierScore.toFixed(3)}
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">
                          Peak {entry.maxTeamStrength.toFixed(2)}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex max-w-md flex-wrap gap-1.5">
                          {entry.strongestTeams.slice(0, 3).map((team) => (
                            <TeamChip
                              key={team.teamId}
                              team={team}
                              highlightCharId={character.id}
                              charactersById={charactersById}
                              onJump={jumpToTeamsWithCharacters}
                            />
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <TierParamsDrawer
        isOpen={paramsDrawerOpen}
        onClose={() => setParamsDrawerOpen(false)}
        params={tierListParams}
        resolvedMetaThreshold={tierList?.resolvedMetaThreshold}
        autoThresholdsByPercent={tierList?.autoThresholdsByPercent}
        isCustomized={isTierListParamsCustomized}
        onApply={setTierListParams}
        onReset={resetTierListParams}
      />
    </div>
  );
}
