import { useMemo, useState, type JSX } from 'react';
import {
  AttributeBadge,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  SearchInput,
  SegmentedControl,
  SpecialtyBadge,
  TierStamp,
} from '@/components/ui';
import {
  AttributeIcon,
  CloseIcon,
  ResetIcon,
  SparklesIcon,
  TeamsIcon,
} from '@/icons';
import type {
  Character,
  WhatIfSimulationResult,
  WhoToBuildRecommendation,
} from '@/types';
import {
  computeWhatIfSynergyComparisons,
  filterWhatIfPoolCharacters,
  type WhatIfPoolFilter,
} from './whoToBuildHelpers';

export interface WhatIfPullSimulatorProps {
  characters: readonly Character[];
  charactersById: ReadonlyMap<string, Character>;
  builtIdSet: ReadonlySet<string>;
  selectedIds: readonly string[];
  onToggleCandidate: (characterId: string) => void;
  onSetCandidates: (ids: string[]) => void;
  onClearSelection: () => void;
  soloRecommendations: readonly WhoToBuildRecommendation[];
  simulation: WhatIfSimulationResult | undefined;
  loading: boolean;
  metaStrengthThreshold: number;
  onOpenCharacterDetail: (characterId: string) => void;
  onJumpToTeam: (characterIds: string[]) => void;
}

function formatSignedDelta(value: number, decimals = 0): string {
  const fixed = decimals > 0 ? value.toFixed(decimals) : String(Math.round(value));
  if (value > 0) return `+${fixed}`;
  return fixed;
}

export function WhatIfPullSimulator({
  characters,
  charactersById,
  builtIdSet,
  selectedIds,
  onToggleCandidate,
  onSetCandidates,
  onClearSelection,
  soloRecommendations,
  simulation,
  loading,
  metaStrengthThreshold,
  onOpenCharacterDetail,
  onJumpToTeam,
}: WhatIfPullSimulatorProps): JSX.Element {
  const [poolSearch, setPoolSearch] = useState<string>('');
  const [poolFilter, setPoolFilter] = useState<WhatIfPoolFilter>('all');
  const [showAllCombinedTeams, setShowAllCombinedTeams] = useState<boolean>(false);
  const [teamMatchMode, setTeamMatchMode] = useState<'any' | 'paired'>('any');

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const unbuiltPool = useMemo(
    () =>
      filterWhatIfPoolCharacters(
        characters,
        builtIdSet,
        poolFilter,
        poolSearch
      ),
    [characters, builtIdSet, poolFilter, poolSearch]
  );

  const upcomingUnbuiltIds = useMemo(
    () =>
      characters
        .filter((c) => !builtIdSet.has(c.id) && !c.released)
        .map((c) => c.id),
    [characters, builtIdSet]
  );

  const topTwoSoloIds = useMemo(
    () =>
      soloRecommendations
        .filter((r) => !builtIdSet.has(r.characterId))
        .slice(0, 2)
        .map((r) => r.characterId),
    [soloRecommendations, builtIdSet]
  );

  const comparisons = useMemo(
    () =>
      computeWhatIfSynergyComparisons(
        soloRecommendations,
        simulation,
        charactersById
      ),
    [soloRecommendations, simulation, charactersById]
  );

  const effectiveMatchMode = selectedIds.length >= 2 ? teamMatchMode : 'any';
  const combinedBestTeams =
    effectiveMatchMode === 'paired'
      ? (simulation?.pairedBestTeams ?? [])
      : (simulation?.combinedBestTeams ?? []);
  const activeMetaCount =
    effectiveMatchMode === 'paired'
      ? (simulation?.pairedMetaTeamsCount ?? 0)
      : (simulation?.combinedMetaTeamsCount ?? 0);
  const visibleCombinedTeams = showAllCombinedTeams
    ? combinedBestTeams
    : combinedBestTeams.slice(0, 5);

  const hasEnoughForMulti = selectedIds.length >= 2;

  return (
    <Card hazardAccent className="h-fit">
      <CardHeader
        actions={
          selectedIds.length > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<ResetIcon size={13} />}
              onClick={onClearSelection}
            >
              Clear ({selectedIds.length})
            </Button>
          ) : null
        }
        className="pt-1"
      >
        <div className="flex items-center gap-2">
          <SparklesIcon
            size={18}
            className="shrink-0 text-[var(--accent-primary-text)]"
          />
          <CardTitle>What-If Pull Simulator</CardTitle>
        </div>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Select 2+ unbuilt or upcoming agents together to preview combined
          synergies and tier jumps vs building each solo.
        </p>
      </CardHeader>

      <CardContent className="mt-3 space-y-4">
        {/* Selected Pull Bundle Tray */}
        <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
              Pull Bundle ({selectedIds.length} selected)
            </span>
            {selectedIds.length === 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {topTwoSoloIds.length >= 2 ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onSetCandidates(topTwoSoloIds)}
                  >
                    Try Top 2 Unbuilt
                  </Button>
                ) : null}
                {upcomingUnbuiltIds.length >= 2 ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      onSetCandidates(upcomingUnbuiltIds.slice(0, 2))
                    }
                  >
                    Try Upcoming Pair
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>

          {selectedIds.length === 0 ? (
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Pick 2 or more agents below to simulate pulling and building them
              together.
            </p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {selectedIds.map((cid) => {
                const char = charactersById.get(cid);
                if (!char) return null;
                return (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => onToggleCandidate(cid)}
                    aria-label={`Remove ${char.name} from What-If bundle`}
                    className="st-touch-adaptive inline-flex items-center gap-1.5 rounded-sm border border-[var(--border-active)] bg-[var(--accent-primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-primary-text)] transition-colors hover:brightness-110"
                  >
                    <AttributeIcon
                      attribute={char.attribute}
                      size={13}
                      useSemanticColor
                    />
                    <span>{char.name}</span>
                    {!char.released ? (
                      <span className="rounded-sm bg-[var(--accent-secondary-soft)] px-1 text-xs text-[var(--accent-secondary)]">
                        Upcoming
                      </span>
                    ) : null}
                    <CloseIcon size={12} />
                  </button>
                );
              })}
            </div>
          )}

          {selectedIds.length === 1 ? (
            <p className="mt-2 text-xs font-medium text-[var(--status-warning)]">
              Select at least 1 more character (2+ total) to evaluate combined
              synergistic gains vs solo.
            </p>
          ) : null}
        </div>

        {/* Unbuilt / Upcoming Picker */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput
              value={poolSearch}
              onChange={setPoolSearch}
              placeholder="Filter unbuilt / upcoming..."
              containerClassName="min-w-[180px] flex-1"
            />
            <SegmentedControl<WhatIfPoolFilter>
              ariaLabel="What-If candidate release filter"
              size="sm"
              value={poolFilter}
              onChange={setPoolFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'released', label: 'Released' },
                { value: 'upcoming', label: 'Upcoming' },
              ]}
            />
          </div>

          <div className="max-h-52 overflow-y-auto rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2">
            {unbuiltPool.length === 0 ? (
              <div className="py-4 text-center text-xs text-[var(--text-muted)]">
                No unbuilt characters match this filter.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {unbuiltPool.map((char) => {
                  const selected = selectedSet.has(char.id);
                  return (
                    <button
                      key={char.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onToggleCandidate(char.id)}
                      className={[
                        'st-touch-adaptive inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors',
                        selected
                          ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)] font-semibold'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                      ].join(' ')}
                    >
                      <AttributeIcon
                        attribute={char.attribute}
                        size={13}
                        useSemanticColor
                      />
                      <span>{char.name}</span>
                      {!char.released ? (
                        <span className="rounded-sm bg-[var(--accent-secondary-soft)] px-1 text-xs text-[var(--accent-secondary)]">
                          Upc
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Simulation Results */}
        {loading && hasEnoughForMulti ? (
          <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-4 text-center text-xs text-[var(--text-secondary)]">
            Simulating combined roster synergies...
          </div>
        ) : hasEnoughForMulti && simulation ? (
          <div className="space-y-4" data-testid="what-if-results">
            {/* KPI Row */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5">
                <div className="text-xs text-[var(--text-muted)]">
                  {effectiveMatchMode === 'paired' ? 'Paired Meta' : 'Teams w/ Pull(s)'}
                </div>
                <div className="font-mono-num mt-0.5 text-lg font-bold text-[var(--accent-primary-text)]">
                  {activeMetaCount}
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  {effectiveMatchMode === 'paired'
                    ? `≥ ${metaStrengthThreshold} · 2+ pulls`
                    : `≥ ${metaStrengthThreshold} w/ pull(s)`}
                </div>
              </div>

              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5">
                <div className="text-xs text-[var(--text-muted)]">
                  Best Team
                </div>
                <div className="font-mono-num mt-0.5 text-lg font-bold text-[var(--text-primary)]">
                  {combinedBestTeams[0]
                    ? combinedBestTeams[0].totalStrength.toFixed(2)
                    : '—'}
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  {effectiveMatchMode === 'paired' ? 'Paired peak' : 'With pull(s)'}
                </div>
              </div>

              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5">
                <div className="text-xs text-[var(--text-muted)]">
                  Eval Time
                </div>
                <div className="font-mono-num mt-0.5 text-lg font-bold text-[var(--text-primary)]">
                  {simulation.computeTimeMs.toFixed(1)}
                </div>
                <div className="text-xs text-[var(--text-muted)]">ms</div>
              </div>
            </div>

            {/* Per-Selected-Agent Synergistic Tier & Meta-Team Jump vs Solo */}
            <div className="space-y-2">
              <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                Synergistic Jump vs Building Solo
              </h4>
              <div className="space-y-2">
                {comparisons.map((cmp) => {
                  const char = cmp.character;
                  const metaDeltaPositive = cmp.metaTeamsDelta > 0;
                  const scoreDeltaPositive = cmp.tierScoreDelta > 0.001;
                  const strengthDeltaPositive = cmp.maxStrengthDelta > 0.001;

                  return (
                    <div
                      key={cmp.characterId}
                      className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenCharacterDetail(cmp.characterId)
                            }
                            className="truncate text-sm font-bold text-[var(--text-primary)] underline-offset-2 hover:text-[var(--accent-primary-text)] hover:underline"
                          >
                            {char?.name ?? cmp.characterId}
                          </button>
                          {char ? (
                            <>
                              <AttributeBadge
                                attribute={char.attribute}
                                size="sm"
                                iconOnly
                              />
                              <SpecialtyBadge
                                specialty={char.specialty}
                                size="sm"
                                shortLabel
                              />
                              {!char.released ? (
                                <Badge variant="secondary" size="sm">
                                  Upcoming
                                </Badge>
                              ) : null}
                            </>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {cmp.solo ? (
                            <>
                              <TierStamp tier={cmp.solo.tier} size="sm" />
                              <span
                                aria-hidden="true"
                                className="text-xs text-[var(--text-muted)]"
                              >
                                →
                              </span>
                            </>
                          ) : null}
                          <TierStamp tier={cmp.combined.tier} size="sm" />
                          {cmp.tierImproved ? (
                            <Badge variant="success" size="sm">
                              +{cmp.tierRankDelta} Tier
                            </Badge>
                          ) : null}
                        </div>
                      </div>

                      <div className="mt-2 grid grid-cols-3 gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs">
                        <div>
                          <div className="text-xs text-[var(--text-muted)]">
                            Meta Teams
                          </div>
                          <div className="font-mono-num font-semibold text-[var(--text-primary)]">
                            {cmp.solo ? `${cmp.solo.numMetaTeams} → ` : ''}
                            {cmp.combined.numMetaTeams}{' '}
                            {cmp.solo && cmp.metaTeamsDelta !== 0 ? (
                              <span
                                className={
                                  metaDeltaPositive
                                    ? 'text-[var(--status-success)]'
                                    : 'text-[var(--text-muted)]'
                                }
                              >
                                ({formatSignedDelta(cmp.metaTeamsDelta)})
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div>
                          <div className="text-xs text-[var(--text-muted)]">
                            Tier Score
                          </div>
                          <div className="font-mono-num font-semibold text-[var(--text-primary)]">
                            {cmp.combined.tierScore.toFixed(3)}{' '}
                            {cmp.solo && Math.abs(cmp.tierScoreDelta) > 0.0005 ? (
                              <span
                                className={
                                  scoreDeltaPositive
                                    ? 'text-[var(--status-success)]'
                                    : 'text-[var(--text-muted)]'
                                }
                              >
                                ({formatSignedDelta(cmp.tierScoreDelta, 3)})
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div>
                          <div className="text-xs text-[var(--text-muted)]">
                            Best Team
                          </div>
                          <div className="font-mono-num font-semibold text-[var(--text-primary)]">
                            {cmp.combined.maxTeamStrength.toFixed(2)}{' '}
                            {cmp.solo && Math.abs(cmp.maxStrengthDelta) > 0.005 ? (
                              <span
                                className={
                                  strengthDeltaPositive
                                    ? 'text-[var(--status-success)]'
                                    : 'text-[var(--text-muted)]'
                                }
                              >
                                ({formatSignedDelta(cmp.maxStrengthDelta, 2)})
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Combined Best Teams */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                  Combined Best Teams Unlocked
                </h4>
                <div className="flex flex-wrap items-center gap-2">
                  {selectedIds.length >= 2 ? (
                    <SegmentedControl<'any' | 'paired'>
                      ariaLabel="Combined team pull filter"
                      size="sm"
                      value={effectiveMatchMode}
                      onChange={setTeamMatchMode}
                      options={[
                        { value: 'any', label: 'Any Pull (1+)' },
                        { value: 'paired', label: '2+ Pulls Together' },
                      ]}
                    />
                  ) : null}
                  {combinedBestTeams.length > 5 ? (
                    <button
                      type="button"
                      onClick={() => setShowAllCombinedTeams((v) => !v)}
                      className="text-xs font-semibold text-[var(--accent-primary-text)] hover:underline"
                    >
                      {showAllCombinedTeams
                        ? 'Show Top 5'
                        : `Show All (${combinedBestTeams.length})`}
                    </button>
                  ) : null}
                </div>
              </div>

              {visibleCombinedTeams.length === 0 ? (
                <p className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-muted)]">
                  {effectiveMatchMode === 'paired'
                    ? 'No valid 3-agent teams pair 2+ of your selected candidates together yet. Add Built agents or switch to Any Pull (1+).'
                    : 'No valid 3-agent teams unlocked with these candidates yet. Add more Built agents or select more candidates in the simulator.'}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {visibleCombinedTeams.map((team, idx) => (
                    <button
                      key={team.teamId}
                      type="button"
                      onClick={() => onJumpToTeam([...team.characterIds])}
                      className="st-touch-adaptive flex w-full items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-2 text-left text-xs transition-colors hover:border-[var(--border-active)] hover:bg-[var(--bg-surface)]"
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
                            const isFromPull = selectedSet.has(cid);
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
                                    isFromPull
                                      ? 'font-bold text-[var(--accent-primary-text)]'
                                      : ''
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
              )}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
