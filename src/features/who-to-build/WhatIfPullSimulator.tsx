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
  getEffectiveAgentInvestment,
  hasAwakenedPotential,
  resolveWEnginePhase,
} from '@/engine';
import {
  AttributeIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  ResetIcon,
  SparklesIcon,
  TeamsIcon,
} from '@/icons';
import type {
  AgentInvestment,
  Character,
  MindscapeLevel,
  PotentialLevel,
  ResolvedAgentInvestment,
  WEnginePhase,
  WhatIfSimulationResult,
  WhoToBuildRecommendation,
} from '@/types';
import {
  buildDefaultWhatIfInvestment,
  computeWhatIfSynergyComparisons,
  estimateWhatIfBundleExpectedPulls,
  filterWhatIfPoolCharacters,
  formatAgentInvestmentShort,
  getCharacterSigWEngineName,
  type WhatIfPoolFilter,
} from './whoToBuildHelpers';

const MINDSCAPE_LEVELS: readonly MindscapeLevel[] = [0, 1, 2, 3, 4, 5, 6];
const POTENTIAL_LEVELS: readonly PotentialLevel[] = [0, 1, 2, 3, 4, 5, 6];

export interface WhatIfPullSimulatorProps {
  characters: readonly Character[];
  charactersById: ReadonlyMap<string, Character>;
  builtIdSet: ReadonlySet<string>;
  selectedIds: readonly string[];
  whatIfInvestments?: Readonly<Record<string, AgentInvestment>>;
  currentInvestments?: Readonly<Record<string, AgentInvestment>>;
  applyInvestments?: boolean;
  onToggleCandidate: (characterId: string) => void;
  onSetCandidates: (ids: string[]) => void;
  onUpdateWhatIfInvestment?: (
    characterId: string,
    patch: Partial<AgentInvestment>
  ) => void;
  onClearSelection: () => void;
  soloRecommendations: readonly WhoToBuildRecommendation[];
  topUnbuiltFallbackIds?: readonly string[];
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
  simulation,
  loading,
  metaStrengthThreshold,
  onOpenCharacterDetail,
  onJumpToTeam,
}: WhatIfPullSimulatorProps): JSX.Element {
  const [poolSearch, setPoolSearch] = useState<string>('');
  const [poolFilter, setPoolFilter] = useState<WhatIfPoolFilter>('unbuilt');
  const [poolExpanded, setPoolExpanded] = useState<boolean>(false);
  const [showAllCombinedTeams, setShowAllCombinedTeams] = useState<boolean>(false);
  const [teamMatchMode, setTeamMatchMode] = useState<'any' | 'paired'>('any');

  const isPoolVisible = poolExpanded || poolSearch.trim().length > 0;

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

  const poolCharacters = useMemo(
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

  const topTwoSoloIds = useMemo(() => {
    const fromSolo = soloRecommendations
      .filter((r) => !builtIdSet.has(r.characterId))
      .slice(0, 2)
      .map((r) => r.characterId);
    if (fromSolo.length >= 2) return fromSolo;
    if (topUnbuiltFallbackIds && topUnbuiltFallbackIds.length >= 2) {
      return topUnbuiltFallbackIds.slice(0, 2);
    }
    return fromSolo;
  }, [soloRecommendations, topUnbuiltFallbackIds, builtIdSet]);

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
          Combine unbuilt pulls and built agent upgrades with inline M0–M6,
          P0–P6 &amp; W0–W5 targets to preview team scores and synergies.
        </p>
      </CardHeader>

      <CardContent className="mt-3 space-y-4">
        {/* Selected Pull & Upgrade Bundle Tray */}
        <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                Pull &amp; Upgrade Bundle ({selectedIds.length} selected)
              </span>
              {selectedIds.length > 0 ? (
                <Badge
                  variant={
                    bundlePullEstimate.wEnginePullUnits > 0 &&
                    bundlePullEstimate.characterPullUnits === 0
                      ? 'accent'
                      : 'outline'
                  }
                  size="sm"
                  mono
                  data-testid="what-if-expected-pulls"
                  title={`${bundlePullEstimate.characterPullUnits} agent copy (~93.5 pulls ea) + ${bundlePullEstimate.wEnginePullUnits} Sig W-Engine (~62.4 pulls ea)`}
                >
                  Est. ~{Math.round(bundlePullEstimate.totalExpectedPulls)} pulls
                </Badge>
              ) : null}
            </div>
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
              Pick unbuilt agents or Built Upgrades below to test new pulls
              (e.g. M0W1) alongside vertical Mindscape / W0–W5 Overclock investments.
            </p>
          ) : (
            <div className="mt-2.5 space-y-2" data-testid="what-if-selected-list">
              {selectedIds.map((cid) => {
                const char = charactersById.get(cid);
                if (!char) return null;
                const isBuilt = builtIdSet.has(cid);
                const hasPot = hasAwakenedPotential(char);
                const targetInv = resolveSimulatedInvestment(char);
                const currentInv = isBuilt
                  ? getEffectiveAgentInvestment(
                      char,
                      currentInvestments,
                      applyInvestments
                    )
                  : null;
                const sigName = getCharacterSigWEngineName(char);
                const hasInvestmentChange =
                  currentInv !== null &&
                  (currentInv.mindscape !== targetInv.mindscape ||
                    currentInv.wEnginePhase !== targetInv.wEnginePhase ||
                    currentInv.potential !== targetInv.potential);

                return (
                  <div
                    key={cid}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-active)] bg-[var(--bg-surface)] px-2.5 py-2"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <AttributeIcon
                        attribute={char.attribute}
                        size={14}
                        useSemanticColor
                      />
                      <button
                        type="button"
                        onClick={() => onOpenCharacterDetail(char.id)}
                        className="truncate text-xs font-bold text-[var(--text-primary)] underline-offset-2 hover:text-[var(--accent-primary-text)] hover:underline"
                      >
                        {char.name}
                      </button>
                      <Badge
                        variant={isBuilt ? 'info' : 'accent'}
                        size="sm"
                      >
                        {isBuilt ? 'Built' : 'New'}
                      </Badge>
                      {!char.released ? (
                        <Badge variant="secondary" size="sm">
                          Upcoming
                        </Badge>
                      ) : null}
                      {hasInvestmentChange && currentInv ? (
                        <span className="font-mono-num text-[11px] font-medium text-[var(--text-muted)]">
                          {formatAgentInvestmentShort(currentInv, char)} →{' '}
                          {formatAgentInvestmentShort(targetInv, char)}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <select
                        aria-label={`${char.name} simulated Mindscape`}
                        value={targetInv.mindscape}
                        onChange={(e) => {
                          const nextM = Number(e.target.value) as MindscapeLevel;
                          onUpdateWhatIfInvestment?.(cid, { mindscape: nextM });
                        }}
                        className="font-mono-num min-h-[30px] rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                      >
                        {MINDSCAPE_LEVELS.map((m) => (
                          <option key={m} value={m}>
                            M{m}
                          </option>
                        ))}
                      </select>

                      {hasPot ? (
                        <select
                          aria-label={`${char.name} simulated Awakened Potential`}
                          value={targetInv.potential ?? 6}
                          onChange={(e) => {
                            const nextP = Number(
                              e.target.value
                            ) as PotentialLevel;
                            onUpdateWhatIfInvestment?.(cid, {
                              potential: nextP,
                            });
                          }}
                          className="font-mono-num min-h-[30px] rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                        >
                          {POTENTIAL_LEVELS.map((p) => (
                            <option key={p} value={p}>
                              P{p}
                            </option>
                          ))}
                        </select>
                      ) : null}

                      <select
                        aria-label={`${char.name} simulated W-Engine phase`}
                        title={
                          sigName
                            ? `Select Signature W-Engine phase: ${sigName}`
                            : 'Select Signature W-Engine phase (W0–W5)'
                        }
                        value={targetInv.wEnginePhase}
                        onChange={(e) => {
                          const nextW = Number(e.target.value) as WEnginePhase;
                          onUpdateWhatIfInvestment?.(cid, {
                            wEnginePhase: nextW,
                            hasSigWEngine: nextW >= 1,
                          });
                        }}
                        className="font-mono-num min-h-[30px] rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                      >
                        {([0, 1, 2, 3, 4, 5] as const).map((w) => (
                          <option key={w} value={w}>
                            W{w}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => onToggleCandidate(cid)}
                        aria-label={`Remove ${char.name} from What-If bundle`}
                        className="inline-flex min-h-[30px] min-w-[30px] items-center justify-center rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-muted)] transition-colors hover:border-[var(--status-danger)] hover:text-[var(--status-danger)]"
                      >
                        <CloseIcon size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {selectedIds.length === 1 ? (
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Adjust M0–M6 / W0–W5 above to test vertical investment, or pick 1+
              more agent to preview multi-pull combos.
            </p>
          ) : null}
        </div>

        {/* Unbuilt / Built Upgrades / Upcoming Picker */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SearchInput
              value={poolSearch}
              onChange={setPoolSearch}
              placeholder="Search to add unbuilt, built, or upcoming..."
              containerClassName="min-w-[200px] flex-1"
            />
            <button
              type="button"
              onClick={() => setPoolExpanded((prev) => !prev)}
              aria-expanded={isPoolVisible}
              data-testid="what-if-toggle-pool"
              className="st-touch-adaptive inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
            >
              <span>
                {isPoolVisible
                  ? 'Hide Agent Pool'
                  : `Browse & Add Agents (${poolCharacters.length})`}
              </span>
              {isPoolVisible ? (
                <ChevronUpIcon size={13} />
              ) : (
                <ChevronDownIcon size={13} />
              )}
            </button>
          </div>

          {isPoolVisible ? (
            <>
              <div className="overflow-x-auto pb-0.5">
                <SegmentedControl<WhatIfPoolFilter>
                  ariaLabel="What-If candidate pool filter"
                  size="sm"
                  value={poolFilter}
                  onChange={setPoolFilter}
                  options={[
                    { value: 'unbuilt', label: 'Unbuilt' },
                    { value: 'built', label: 'Built Upgrades' },
                    { value: 'upcoming', label: 'Upcoming' },
                    { value: 'all', label: 'All' },
                  ]}
                />
              </div>

              <div className="max-h-52 overflow-y-auto rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2">
                {poolCharacters.length === 0 ? (
                  <div className="py-4 text-center text-xs text-[var(--text-muted)]">
                    No characters match this filter.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {poolCharacters.map((char) => {
                      const selected = selectedSet.has(char.id);
                      const isBuilt = builtIdSet.has(char.id);
                      return (
                        <button
                          key={char.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => onToggleCandidate(char.id)}
                          className={[
                            'st-touch-adaptive inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors',
                            selected
                              ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary-text)]'
                              : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                          ].join(' ')}
                        >
                          <AttributeIcon
                            attribute={char.attribute}
                            size={13}
                            useSemanticColor
                          />
                          <span>{char.name}</span>
                          {isBuilt ? (
                            <span className="rounded-sm bg-[color-mix(in_srgb,var(--status-info)_14%,transparent)] px-1 text-[10px] font-semibold text-[var(--status-info)]">
                              Built
                            </span>
                          ) : !char.released ? (
                            <span className="rounded-sm bg-[var(--accent-secondary-soft)] px-1 text-[10px] font-semibold text-[var(--accent-secondary)]">
                              Upc
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>

        {/* Simulation Results */}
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
                        / pull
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
                    ? `≥ ${metaStrengthThreshold.toFixed(2)} · 2+ pulls`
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
      </CardContent>
    </Card>
  );
}
