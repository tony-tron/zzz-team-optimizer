import { useMemo, useState, type JSX } from 'react';
import {
  AttributeBadge,
  Badge,
  SegmentedControl,
  SpecialtyBadge,
  TierStamp,
} from '@/components/ui';
import { resolveWEnginePhase } from '@/engine';
import { TeamsIcon } from '@/icons';
import type {
  AgentInvestment,
  Character,
  ResolvedAgentInvestment,
  SynergyDuoRecommendation,
  WhatIfSimulationResult,
  WhoToBuildRecommendation,
} from '@/types';
import { WhatIfBundlePanel } from './WhatIfBundlePanel';
import {
  buildDefaultWhatIfInvestment,
  computeWhatIfSynergyComparisons,
  estimateWhatIfBundleExpectedPulls,
  formatAgentInvestmentShort,
  type WhatIfPresetPick,
} from './whoToBuildHelpers';

export interface WhatIfPullSimulatorProps {
  characters: readonly Character[];
  charactersById: ReadonlyMap<string, Character>;
  builtIdSet: ReadonlySet<string>;
  selectedIds: readonly string[];
  whatIfInvestments?: Readonly<Record<string, AgentInvestment>>;
  currentInvestments?: Readonly<Record<string, AgentInvestment>>;
  applyInvestments?: boolean;
  onToggleCandidate: (
    characterId: string,
    presetInvestment?: ResolvedAgentInvestment
  ) => void;
  onSetCandidates: (
    ids: string[],
    presetInvestments?: Readonly<Record<string, AgentInvestment>>
  ) => void;
  onUpdateWhatIfInvestment?: (
    characterId: string,
    patch: Partial<AgentInvestment>
  ) => void;
  onClearSelection: () => void;
  soloRecommendations: readonly WhoToBuildRecommendation[];
  topUnbuiltFallbackIds?: readonly string[];
  topPicks?: readonly WhatIfPresetPick[];
  synergyDuos?: readonly SynergyDuoRecommendation[];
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
  whatIfInvestments,
  currentInvestments,
  applyInvestments = true,
  onToggleCandidate,
  onSetCandidates,
  onUpdateWhatIfInvestment,
  onClearSelection,
  soloRecommendations,
  topUnbuiltFallbackIds,
  topPicks,
  synergyDuos,
  simulation,
  loading,
  metaStrengthThreshold,
  onOpenCharacterDetail,
  onJumpToTeam,
}: WhatIfPullSimulatorProps): JSX.Element {
  const [showAllCombinedTeams, setShowAllCombinedTeams] = useState<boolean>(false);
  const [teamMatchMode, setTeamMatchMode] = useState<'any' | 'paired'>('any');

  const improvedAccountCells = useMemo(() => {
    const before = simulation?.accountStrengthBefore;
    const after = simulation?.accountStrengthAfter;
    if (!before || !after) return { pillars: [], elements: [] };

    const diffList = (
      beforeList: typeof before.pillars,
      afterList: typeof after.pillars
    ) =>
      afterList
        .map((a) => {
          const b = beforeList.find((item) => item.id === a.id);
          const beforeScore = b?.score ?? 0;
          const delta = Math.round((a.score - beforeScore) * 100) / 100;
          return {
            id: a.id,
            label: a.label,
            beforeScore,
            afterScore: a.score,
            delta,
          };
        })
        .filter((d) => Math.abs(d.delta) >= 0.1)
        .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));

    return {
      pillars: diffList(before.pillars, after.pillars),
      elements: diffList(before.elements, after.elements),
    };
  }, [simulation]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const effectiveTopPicks = useMemo<WhatIfPresetPick[]>(() => {
    if (topPicks && topPicks.length >= 2) {
      return [...topPicks];
    }
    const fromSolo = soloRecommendations
      .filter((r) => !builtIdSet.has(r.characterId))
      .slice(0, 2)
      .map((r) => ({ characterId: r.characterId }));
    if (fromSolo.length >= 2) return fromSolo;
    if (topUnbuiltFallbackIds && topUnbuiltFallbackIds.length >= 2) {
      return topUnbuiltFallbackIds.slice(0, 2).map((characterId) => ({ characterId }));
    }
    return fromSolo;
  }, [topPicks, soloRecommendations, topUnbuiltFallbackIds, builtIdSet]);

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

  const hasSelection = selectedIds.length >= 1;

  const bundlePullEstimate = useMemo(
    () =>
      estimateWhatIfBundleExpectedPulls({
        selectedIds,
        charactersById,
        builtIdSet,
        whatIfInvestments,
        currentInvestments,
        applyInvestments,
      }),
    [
      selectedIds,
      charactersById,
      builtIdSet,
      whatIfInvestments,
      currentInvestments,
      applyInvestments,
    ]
  );

  const resolveSimulatedInvestment = (
    char: Character
  ): ResolvedAgentInvestment => {
    const fallback = buildDefaultWhatIfInvestment(
      char,
      builtIdSet,
      currentInvestments,
      applyInvestments
    );
    const override = whatIfInvestments?.[char.id];
    if (!override) return fallback;
    const pot =
      override.potential !== undefined ? override.potential : fallback.potential;
    const wEnginePhase = resolveWEnginePhase(override, fallback.wEnginePhase);
    return {
      mindscape: override.mindscape ?? fallback.mindscape,
      wEnginePhase,
      hasSigWEngine: wEnginePhase >= 1,
      ...(pot !== undefined ? { potential: pot } : {}),
    };
  };

  return (
    <WhatIfBundlePanel
      title="What-If Pull Simulator"
      description="Combine unbuilt Pulls and Built agent upgrades with inline M0–M6, P0–P6 & W0–W5 targets to preview Account Strength, synergies, and teams."
      characters={characters}
      charactersById={charactersById}
      builtIdSet={builtIdSet}
      selectedIds={selectedIds}
      whatIfInvestments={whatIfInvestments}
      currentInvestments={currentInvestments}
      applyInvestments={applyInvestments}
      onToggleCandidate={onToggleCandidate}
      onSetCandidates={onSetCandidates}
      onUpdateWhatIfInvestment={onUpdateWhatIfInvestment}
      onClearSelection={onClearSelection}
      topPicks={effectiveTopPicks}
      synergyDuos={synergyDuos}
      synergyMetricMode="accountStrength"
      onOpenCharacterDetail={onOpenCharacterDetail}
    >
        {loading && hasSelection ? (
          <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-4 text-center text-xs text-[var(--text-secondary)]">
            Simulating combined roster &amp; investment synergies...
          </div>
        ) : hasSelection && simulation ? (
          <div className="space-y-4" data-testid="what-if-results">
            {simulation.accountStrengthBefore && simulation.accountStrengthAfter ? (
              <div
                className="rounded-sm border border-[var(--border-active)] bg-[color-mix(in_srgb,var(--accent-primary)_6%,var(--bg-elevated))] p-3"
                data-testid="what-if-account-strength"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                      Account Strength Impact
                    </div>
                    <div className="font-mono-num mt-0.5 flex flex-wrap items-baseline gap-2 text-base font-bold text-[var(--text-primary)]">
                      <span className="text-[var(--text-secondary)]">
                        {simulation.accountStrengthBefore.overallScore.toFixed(1)}
                      </span>
                      <span className="text-[var(--text-muted)]">→</span>
                      <span className="text-[var(--accent-primary-text)]">
                        {simulation.accountStrengthAfter.overallScore.toFixed(1)}
                      </span>
                      <span
                        className={`text-sm font-bold ${
                          (simulation.deltaAccountStrength ?? 0) > 0
                            ? 'text-[var(--status-success)]'
                            : (simulation.deltaAccountStrength ?? 0) < 0
                              ? 'text-[var(--status-danger)]'
                              : 'text-[var(--text-muted)]'
                        }`}
                      >
                        (
                        {formatSignedDelta(
                          simulation.deltaAccountStrength ?? 0,
                          2
                        )}
                        )
                      </span>
                    </div>
                  </div>
                  {bundlePullEstimate.totalPullUnits > 0 ? (
                    <div className="text-right">
                      <div className="text-[10px] font-semibold text-[var(--text-muted)] uppercase">
                        Efficiency
                      </div>
                      <div className="font-mono-num text-sm font-bold text-[var(--accent-primary-text)]">
                        {formatSignedDelta(
                          (simulation.deltaAccountStrength ?? 0) /
                            bundlePullEstimate.totalPullUnits,
                          2
                        )}{' '}
                        / Pull
                      </div>
                    </div>
                  ) : null}
                </div>

                {improvedAccountCells.pillars.length > 0 ||
                improvedAccountCells.elements.length > 0 ? (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {improvedAccountCells.pillars.map((cell) => (
                      <Badge
                        key={`p-${cell.id}`}
                        variant={cell.delta > 0 ? 'success' : 'warning'}
                        size="sm"
                        mono
                      >
                        {cell.label}: {cell.beforeScore.toFixed(1)}→
                        {cell.afterScore.toFixed(1)} (
                        {formatSignedDelta(cell.delta, 1)})
                      </Badge>
                    ))}
                    {improvedAccountCells.elements.map((cell) => (
                      <Badge
                        key={`e-${cell.id}`}
                        variant={cell.delta > 0 ? 'info' : 'warning'}
                        size="sm"
                        mono
                      >
                        {cell.label}: {cell.beforeScore.toFixed(1)}→
                        {cell.afterScore.toFixed(1)} (
                        {formatSignedDelta(cell.delta, 1)})
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* KPI Row */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5">
                <div className="text-xs text-[var(--text-muted)]">
                  {effectiveMatchMode === 'paired'
                    ? 'Paired Meta'
                    : 'Teams w/ Pull(s)'}
                </div>
                <div className="font-mono-num mt-0.5 text-lg font-bold text-[var(--accent-primary-text)]">
                  {activeMetaCount}
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  {effectiveMatchMode === 'paired'
                    ? `≥ ${metaStrengthThreshold.toFixed(2)} · 2+ Pulls`
                    : `≥ ${metaStrengthThreshold.toFixed(2)} w/ bundle`}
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
                  {effectiveMatchMode === 'paired'
                    ? 'Paired peak'
                    : 'With bundle'}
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
                  const isBuilt = builtIdSet.has(cmp.characterId);
                  const targetInv = char ? resolveSimulatedInvestment(char) : null;
                  const metaDeltaPositive = cmp.metaTeamsDelta > 0;
                  const scoreDeltaPositive = cmp.tierScoreDelta > 0.001;
                  const strengthDeltaPositive = cmp.maxStrengthDelta > 0.001;

                  return (
                    <div
                      key={cmp.characterId}
                      className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenCharacterDetail(cmp.characterId)
                            }
                            className="truncate text-sm font-bold text-[var(--text-primary)] underline-offset-2 hover:text-[var(--accent-primary-text)] hover:underline"
                          >
                            {char?.name ?? cmp.characterId}
                          </button>
                          {char && targetInv ? (
                            <Badge variant={isBuilt ? 'info' : 'outline'} size="sm" mono>
                              {isBuilt ? 'Built · ' : ''}
                              {formatAgentInvestmentShort(targetInv, char)}
                            </Badge>
                          ) : null}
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
    </WhatIfBundlePanel>
  );
}
