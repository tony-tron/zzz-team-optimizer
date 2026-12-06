import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useFormFactor } from '@/components/layout';
import {
  AttributeBadge,
  Badge,
  Button,
  Card,
  CardContent,
  FilterPillBar,
  InvestmentModeToggle,
  SearchInput,
  SegmentedControl,
  SpecialtyBadge,
  TierStamp,
  type FilterPillOption,
} from '@/components/ui';
import { useOptimizer } from '@/context';
import { MetaThresholdInfoButton } from '@/features/tier-list/MetaThresholdControl';
import {
  ATTRIBUTE_ICON_DEFS,
  AttributeIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  FilterIcon,
  InfoIcon,
  PlusIcon,
  ResetIcon,
  RosterIcon,
  SpecialtyIcon,
  TeamsIcon,
  WhoToBuildIcon,
} from '@/icons';
import { useMergedCharacters, useUserProfile } from '@/state';
import {
  ATTRIBUTES,
  SPECIALTIES,
  type Attribute,
  type Specialty,
  type TierListParams,
  type TierListResult,
  type WhoToBuildResult,
} from '@/types';
import { EndgameWhoToBuildPanel } from './EndgameWhoToBuildPanel';
import { WhatIfPullSimulator } from './WhatIfPullSimulator';
import {
  buildBaselineRecommendationsFromTierList,
  buildEffectiveWhoToBuildCandidates,
  filterWhoToBuildRecommendations,
  getUnbuiltCandidateIds,
  pruneBuiltCandidateIds,
  toggleWhatIfCandidate,
  type RankedWhoToBuildItem,
} from './whoToBuildHelpers';

function RecommendationCard({
  item,
  builtIdSet,
  charactersById,
  expanded,
  onToggleExpand,
  onMarkBuilt,
  onOpenDetail,
  onJumpToTeam,
}: {
  item: RankedWhoToBuildItem;
  builtIdSet: ReadonlySet<string>;
  charactersById: ReadonlyMap<string, { name: string }>;
  expanded: boolean;
  onToggleExpand: () => void;
  onMarkBuilt: (characterId: string) => void;
  onOpenDetail: (characterId: string) => void;
  onJumpToTeam: (characterIds: string[]) => void;
}) {
  const { rank, recommendation: rec, character, isBaselinePreview } = item;
  const topTeams = rec.strongestTeams.slice(0, 3);

  return (
    <Card padding="md" className="transition-colors hover:border-[var(--border-strong)]">
      <div className="space-y-3">
        {/* Top Header Row */}
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-num rounded-sm bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-bold text-[var(--text-secondary)]">
                #{rank}
              </span>
              <button
                type="button"
                onClick={() => onOpenDetail(character.id)}
                className="truncate text-left text-base font-bold text-[var(--text-primary)] underline-offset-2 hover:text-[var(--accent-primary-text)] hover:underline"
              >
                {character.name}
              </button>
              {!character.released ? (
                <Badge variant="secondary" size="sm">
                  Upcoming
                </Badge>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <AttributeBadge attribute={character.attribute} size="sm" />
              <SpecialtyBadge specialty={character.specialty} size="sm" />
              <span className="text-xs text-[var(--text-muted)]">
                {character.faction}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="flex flex-col items-end">
              <TierStamp tier={rec.tier} size="md" showFullLabel />
              <span className="mt-0.5 text-xs font-medium text-[var(--text-muted)]">
                {isBaselinePreview
                  ? `${rec.tier} baseline`
                  : `${rec.tier} for you`}
              </span>
            </div>
          </div>
        </div>

        {/* Metrics Grid */}
        <div className="grid grid-cols-3 gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 text-xs">
          <div>
            <div className="text-xs text-[var(--text-muted)]">Tier Score</div>
            <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--accent-primary-text)]">
              {rec.tierScore.toFixed(3)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--text-muted)]">Meta Teams</div>
            <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--text-primary)]">
              {rec.numMetaTeams}
              <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">
                unlocked
              </span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--text-muted)]">
              Strongest Team
            </div>
            <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--text-primary)]">
              {rec.maxTeamStrength > 0 ? rec.maxTeamStrength.toFixed(2) : '—'}
            </div>
          </div>
        </div>

        {/* Actions Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => onMarkBuilt(character.id)}
            leftIcon={<PlusIcon size={14} />}
            className="min-h-[44px] sm:min-h-[36px]"
          >
            Mark Built
          </Button>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onOpenDetail(character.id)}
            >
              Inspect Kit
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-expanded={expanded}
              disabled={topTeams.length === 0}
              onClick={onToggleExpand}
              rightIcon={
                expanded ? (
                  <ChevronUpIcon size={14} />
                ) : (
                  <ChevronDownIcon size={14} />
                )
              }
            >
              Top {topTeams.length || 3} Teams
            </Button>
          </div>
        </div>

        {/* Expandable Top 3 Strongest Teams */}
        {expanded && topTeams.length > 0 ? (
          <div className="space-y-1.5 border-t border-[var(--border-default)] pt-2.5">
            <div className="text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              Top {topTeams.length} Strongest Teams{' '}
              {isBaselinePreview ? '(Global Baseline)' : 'With Your Roster'}
            </div>
            {topTeams.map((team, idx) => (
              <button
                key={team.teamId}
                type="button"
                onClick={() => onJumpToTeam([...team.characterIds])}
                className="st-touch-adaptive flex w-full items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-2 text-left text-xs transition-colors hover:border-[var(--border-active)] hover:bg-[var(--bg-elevated)]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono-num text-xs font-bold text-[var(--text-muted)]">
                    #{idx + 1}
                  </span>
                  <TeamsIcon
                    size={13}
                    className="shrink-0 text-[var(--text-muted)]"
                  />
                  <span className="truncate text-[var(--text-primary)]">
                    {team.characterIds.map((cid, pos) => {
                      const isCandidate = cid === character.id;
                      const isOwned = builtIdSet.has(cid);
                      const name = charactersById.get(cid)?.name ?? cid;
                      return (
                        <span key={cid}>
                          {pos > 0 ? (
                            <span className="mx-1 text-[var(--text-muted)]">
                              /
                            </span>
                          ) : null}
                          <span
                            className={
                              isCandidate
                                ? 'font-bold text-[var(--accent-primary-text)]'
                                : isOwned
                                  ? 'font-medium text-[var(--text-primary)]'
                                  : 'text-[var(--text-secondary)]'
                            }
                          >
                            {name}
                          </span>
                        </span>
                      );
                    })}
                  </span>
                </div>
                <span className="font-mono-num shrink-0 rounded-sm bg-[var(--bg-surface)] px-2 py-0.5 font-bold text-[var(--accent-primary-text)]">
                  {team.totalStrength.toFixed(2)}
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

export function WhoToBuildView(): JSX.Element {
  const {
    client,
    ready,
    engineRevision,
    openCharacterDetail,
    jumpToTeamsWithCharacters,
    setActiveTab,
    tierList,
  } = useOptimizer();
  const {
    builtIds,
    builtIdSet,
    toggleBuilt,
    tierListParams,
    investments,
    applyInvestments,
    setApplyInvestments,
  } = useUserProfile();
  const { characters, charactersById } = useMergedCharacters();
  const { isPhone } = useFormFactor();

  const [wtbMode, setWtbMode] = useState<'general' | 'endgame'>('general');
  const [onlyReleased, setOnlyReleased] = useState<boolean>(
    tierListParams.onlyIncludeReleased
  );
  const [rawWhatIfIds, setRawWhatIfIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedAttributes, setSelectedAttributes] = useState<Attribute[]>([]);
  const [selectedSpecialties, setSelectedSpecialties] = useState<Specialty[]>(
    []
  );
  const [showFiltersMobile, setShowFiltersMobile] = useState<boolean>(false);
  const [previewBaseline, setPreviewBaseline] = useState<boolean>(false);
  const [expandedCharIds, setExpandedCharIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );

  const [wtbResult, setWtbResult] = useState<WhoToBuildResult | null>(null);
  const [baselineTierList, setBaselineTierList] =
    useState<TierListResult | null>(null);
  const [computing, setComputing] = useState<boolean>(false);
  const [wtbError, setWtbError] = useState<string | null>(null);

  const requestSeqRef = useRef<number>(0);

  // Prune any agents marked Built from the What-If selection automatically
  const whatIfCandidateIds = useMemo(
    () => pruneBuiltCandidateIds(rawWhatIfIds, builtIdSet),
    [rawWhatIfIds, builtIdSet]
  );

  const poolCandidateIds = useMemo(
    () => getUnbuiltCandidateIds(characters, builtIdSet, onlyReleased),
    [characters, builtIdSet, onlyReleased]
  );

  const effectiveCandidateIds = useMemo(
    () =>
      buildEffectiveWhoToBuildCandidates(
        poolCandidateIds,
        whatIfCandidateIds,
        builtIdSet
      ),
    [poolCandidateIds, whatIfCandidateIds, builtIdSet]
  );

  // Trigger computeWhoToBuild whenever builtIds, onlyReleased, whatIfCandidateIds, or engineRevision updates
  useEffect(() => {
    if (!ready) return;

    const seq = ++requestSeqRef.current;
    const evalParams: TierListParams = {
      ...tierListParams,
      onlyIncludeReleased: onlyReleased,
    };

    setComputing(true);
    setWtbError(null);

    const run = async () => {
      try {
        const res = await client.computeWhoToBuild(
          evalParams,
          effectiveCandidateIds,
          whatIfCandidateIds.length > 0 ? whatIfCandidateIds : undefined
        );
        if (seq !== requestSeqRef.current) return;
        setWtbResult(res);

        if (builtIds.length < 3 && previewBaseline) {
          const baseTier = await client.computeTierList({
            ...tierListParams,
            onlyIncludeBuilt: false,
            onlyIncludeReleased: onlyReleased,
          });
          if (seq !== requestSeqRef.current) return;
          setBaselineTierList(baseTier);
        } else {
          setBaselineTierList(null);
        }

        setComputing(false);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        setWtbError(err instanceof Error ? err.message : String(err));
        setComputing(false);
      }
    };

    void run();
  }, [
    client,
    ready,
    builtIds,
    onlyReleased,
    whatIfCandidateIds,
    effectiveCandidateIds,
    engineRevision,
    tierListParams,
    previewBaseline,
  ]);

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

  const needsMoreBuilt = builtIds.length < 3;
  const showingBaseline = needsMoreBuilt && previewBaseline;

  const activeSourceRecommendations = useMemo(() => {
    if (showingBaseline) {
      return buildBaselineRecommendationsFromTierList(
        baselineTierList,
        builtIdSet
      );
    }
    return wtbResult?.recommendations ?? [];
  }, [showingBaseline, baselineTierList, builtIdSet, wtbResult]);

  const rankedItems = useMemo(
    () =>
      filterWhoToBuildRecommendations(
        activeSourceRecommendations,
        charactersById,
        builtIdSet,
        {
          onlyReleased,
          searchQuery,
          attributes: selectedAttributes,
          specialties: selectedSpecialties,
        },
        showingBaseline
      ),
    [
      activeSourceRecommendations,
      charactersById,
      builtIdSet,
      onlyReleased,
      searchQuery,
      selectedAttributes,
      selectedSpecialties,
      showingBaseline,
    ]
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

  const toggleExpandTeams = (charId: string) => {
    setExpandedCharIds((prev) => {
      const next = new Set(prev);
      if (next.has(charId)) {
        next.delete(charId);
      } else {
        next.add(charId);
      }
      return next;
    });
  };

  const hasFilters =
    searchQuery.trim().length > 0 ||
    selectedAttributes.length > 0 ||
    selectedSpecialties.length > 0;

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedAttributes([]);
    setSelectedSpecialties([]);
  };

  const activeFilterCount =
    selectedAttributes.length + selectedSpecialties.length;

  const hasNonZeroSoloRecommendations = rankedItems.some(
    (item) => item.recommendation.maxTeamStrength > 0
  );

  return (
    <div className="space-y-4">
      {/* Header & Filter Bar */}
      <Card hazardAccent>
        <CardContent className="space-y-4 pt-1">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <WhoToBuildIcon
                  size={20}
                  className="shrink-0 text-[var(--accent-primary-text)]"
                />
                <h2 className="font-display text-lg font-bold tracking-wide text-[var(--text-primary)]">
                  Who To Build
                </h2>
                {wtbMode === 'general' && showingBaseline ? (
                  <Badge variant="info" dot>
                    Baseline Preview
                  </Badge>
                ) : null}
                {wtbMode === 'general' && computing ? (
                  <Badge variant="info" dot>
                    Simulating
                  </Badge>
                ) : null}
              </div>
              {wtbMode === 'general' ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                  <span>
                    Simulates adding each unbuilt agent to your Built roster (
                    <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                      {builtIds.length}
                    </span>{' '}
                    built), ranked by projected Tier Score and Meta Teams (≥{' '}
                    <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                      {(
                        tierList?.resolvedMetaThreshold ??
                        tierListParams.metaStrengthThreshold
                      ).toFixed(2)}
                    </span>
                    ) unlocked.
                  </span>
                  <MetaThresholdInfoButton />
                </div>
              ) : (
                <p className="text-xs text-[var(--text-secondary)]">
                  Ranks unbuilt &amp; upcoming agents by exact marginal stage gain
                  and first-clear unlock across any Shiyu Frontier or Deadly
                  Assault rotation ({builtIds.length} currently Built).
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <SegmentedControl<'general' | 'endgame'>
                ariaLabel="Who To Build simulation mode"
                size="sm"
                value={wtbMode}
                onChange={setWtbMode}
                options={[
                  { value: 'general', label: 'General Meta' },
                  { value: 'endgame', label: 'Endgame Impact' },
                ]}
              />
              <InvestmentModeToggle
                compact
                applyInvestments={applyInvestments}
                onToggle={setApplyInvestments}
                investments={investments}
              />
              <Badge variant="default" mono>
                {builtIds.length} Built
              </Badge>
              <Badge variant="default" mono>
                {poolCandidateIds.length} Unbuilt
              </Badge>
              {wtbMode === 'general' && wtbResult ? (
                <Badge variant="outline" mono>
                  {wtbResult.computeTimeMs.toFixed(1)} ms
                </Badge>
              ) : null}
            </div>
          </div>

          {wtbMode === 'general' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={onlyReleased}
                    onClick={() => setOnlyReleased((v) => !v)}
                    className={[
                      'st-touch-adaptive inline-flex items-center gap-1.5 rounded-sm border px-3 py-1.5 text-xs font-semibold transition-colors',
                      onlyReleased
                        ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    <CheckIcon size={13} />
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
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<RosterIcon size={14} />}
                    onClick={() => setActiveTab('roster')}
                  >
                    Edit Built Roster
                  </Button>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <SearchInput
                    value={searchQuery}
                    onChange={setSearchQuery}
                    placeholder="Filter recommendations by agent, faction, or tag..."
                    containerClassName="min-w-[220px] flex-1"
                  />
                  {hasFilters ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<ResetIcon size={13} />}
                      onClick={resetFilters}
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
                        ariaLabel="Filter build recommendations by attribute"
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
                        ariaLabel="Filter build recommendations by specialty"
                        options={specialtyOptions}
                        selectedValues={selectedSpecialties}
                        onToggle={toggleSpecialty}
                        onReset={() => setSelectedSpecialties([])}
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-default)] pt-3">
              <Button
                variant="outline"
                size="sm"
                leftIcon={<RosterIcon size={14} />}
                onClick={() => setActiveTab('roster')}
              >
                Edit Built Roster
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {wtbMode === 'endgame' ? (
        <EndgameWhoToBuildPanel
          selectedWhatIfIds={whatIfCandidateIds}
          onToggleWhatIf={(cid) =>
            setRawWhatIfIds((prev) =>
              toggleWhatIfCandidate(prev, cid, builtIdSet)
            )
          }
          onClearWhatIf={() => setRawWhatIfIds([])}
          includeUnreleased={!onlyReleased}
          onToggleIncludeUnreleased={(includeUnreleased) =>
            setOnlyReleased(!includeUnreleased)
          }
        />
      ) : (
        <>
          {/* Onboarding Banner when builtIds.length < 3 */}
      {needsMoreBuilt ? (
        <div
          role="region"
          aria-label="Roster onboarding notice"
          className="rounded-sm border border-[color-mix(in_srgb,var(--status-info)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-info)_10%,transparent)] p-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <InfoIcon
                size={18}
                className="mt-0.5 shrink-0 text-[var(--status-info)]"
              />
              <div className="space-y-1 text-xs">
                <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                  Mark at least 3 Built agents for personalized Who To Build
                  rankings ({builtIds.length}/3 Built)
                </h3>
                <p className="text-[var(--text-secondary)]">
                  Who To Build simulates adding each unbuilt agent to your Built
                  roster to form 3-agent teams. Mark your current Built agents in
                  Roster (or right from Baseline Preview below), or use the
                  What-If Pull Simulator to test 2–3 unbuilt agents together!
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                leftIcon={<RosterIcon size={14} />}
                onClick={() => setActiveTab('roster')}
              >
                Mark Built in Roster
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPreviewBaseline((v) => !v)}
              >
                {previewBaseline
                  ? 'Hide Baseline Preview'
                  : 'Preview Baseline Rankings'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {wtbError ? (
        <Card>
          <CardContent className="text-xs text-[var(--status-danger)]">
            Simulation error: {wtbError}
          </CardContent>
        </Card>
      ) : null}

      {/* Main Split Workspace: Ranked Single-Agent Recommendations + What-If Pull Simulator */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(390px,0.85fr)] xl:items-start">
        {/* Left: Ranked Single-Agent Recommendations */}
        <section
          aria-label="Ranked single-agent recommendations"
          className="min-w-0 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
              {showingBaseline
                ? 'Baseline Global Rankings (Unbuilt Agents)'
                : 'Ranked Build Priorities'}
            </h3>
            <span className="font-mono-num text-xs text-[var(--text-secondary)]">
              Showing {rankedItems.length} agents
            </span>
          </div>

          {!ready && !wtbResult ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
                Initializing combat engine...
              </CardContent>
            </Card>
          ) : poolCandidateIds.length === 0 ? (
            <Card>
              <CardContent className="space-y-3 py-8 text-center">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  All {onlyReleased ? 'released ' : ''}agents are already marked
                  Built!
                </p>
                {onlyReleased ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setOnlyReleased(false)}
                  >
                    Include Upcoming Unreleased Agents
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ) : needsMoreBuilt && !showingBaseline && !hasNonZeroSoloRecommendations ? (
            <Card>
              <CardContent className="space-y-3 py-8 text-center">
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  {builtIds.length < 2
                    ? `With ${builtIds.length} Built agent${builtIds.length === 1 ? '' : 's'}, adding 1 character cannot yet form a 3-agent team.`
                    : 'No valid 3-agent teams formed with your current 2 Built agents.'}
                </p>
                <p className="mx-auto max-w-md text-xs text-[var(--text-secondary)]">
                  Mark your Built agents in Roster, preview baseline global
                  rankings, or select 2–3 candidates in the What-If Pull
                  Simulator.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setActiveTab('roster')}
                  >
                    Go to Roster
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setPreviewBaseline(true)}
                  >
                    Preview Baseline Rankings
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : rankedItems.length === 0 ? (
            <Card>
              <CardContent className="space-y-3 py-8 text-center">
                <p className="text-sm text-[var(--text-secondary)]">
                  No recommendations match your active search or filters.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<ResetIcon size={13} />}
                  onClick={resetFilters}
                >
                  Reset Filters
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2.5" data-testid="who-to-build-list">
              {rankedItems.map((item) => (
                <RecommendationCard
                  key={item.character.id}
                  item={item}
                  builtIdSet={builtIdSet}
                  charactersById={charactersById}
                  expanded={expandedCharIds.has(item.character.id)}
                  onToggleExpand={() => toggleExpandTeams(item.character.id)}
                  onMarkBuilt={toggleBuilt}
                  onOpenDetail={openCharacterDetail}
                  onJumpToTeam={jumpToTeamsWithCharacters}
                />
              ))}
            </div>
          )}
        </section>

        {/* Right: Multi-Character "What-If Pull" Simulator */}
        <section
          aria-label="Multi-character What-If Pull simulator"
          className="min-w-0"
        >
          <WhatIfPullSimulator
            characters={characters}
            charactersById={charactersById}
            builtIdSet={builtIdSet}
            selectedIds={whatIfCandidateIds}
            onToggleCandidate={(cid) =>
              setRawWhatIfIds((prev) =>
                toggleWhatIfCandidate(prev, cid, builtIdSet)
              )
            }
            onSetCandidates={(ids) =>
              setRawWhatIfIds(pruneBuiltCandidateIds(ids, builtIdSet))
            }
            onClearSelection={() => setRawWhatIfIds([])}
            soloRecommendations={wtbResult?.recommendations ?? []}
            simulation={wtbResult?.whatIfSimulation}
            loading={computing}
            metaStrengthThreshold={
              tierList?.resolvedMetaThreshold ??
              tierListParams.metaStrengthThreshold
            }
            onOpenCharacterDetail={openCharacterDetail}
            onJumpToTeam={jumpToTeamsWithCharacters}
          />
        </section>
      </div>
        </>
      )}
    </div>
  );
}
