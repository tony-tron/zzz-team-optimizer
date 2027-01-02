import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AttributeBadge,
  Badge,
  Button,
  Card,
  SpecialtyBadge,
} from '@/components/ui';
import { useOptimizer } from '@/context';
import {
  CheckIcon,
  EndgameIcon,
  InfoIcon,
  ResetIcon,
  SparklesIcon,
  WarningIcon,
} from '@/icons';
import type {
  Character,
  DistinctTeamsResult,
  DistinctTeamsSlotAssignment,
  EndgameStageSlot,
  SelectableBuffOption,
} from '@/types';
import { TeamBreakdownDrawer } from './TeamBreakdownDrawer';
import { diagnoseEmptySolveResult, formatSignedNumber } from './endgameHelpers';

export interface DistinctTeamsResultsListProps {
  slots: readonly EndgameStageSlot[];
  buffOptions?: readonly SelectableBuffOption[];
  allowDuplicateBuffOptions: boolean;
  allowedCharacterIds?: readonly string[];
  allowAgentReuseAcrossSlots?: boolean;
  trialInvestmentMode?: 'm0w1';
  onlyIncludeBuilt: boolean;
  onlyIncludeReleased: boolean;
  minTeamStrength?: number;
  maxOptions: 10 | 25 | 50;
  characters: readonly Character[];
  charactersById: ReadonlyMap<string, Character>;
  builtIdSet: ReadonlySet<string>;
  onSolveMetaChange?: (meta: {
    solving: boolean;
    computeTimeMs: number | null;
    candidateTeamsEvaluated: number;
    combinationsCount: number;
  }) => void;
  onPreviewAllAgents: () => void;
  onIncludeUnreleased?: () => void;
  onClearMinStrength?: () => void;
  onClearPinsAndBans?: () => void;
}

export function DistinctTeamsResultsList({
  slots,
  buffOptions,
  allowDuplicateBuffOptions,
  allowedCharacterIds,
  allowAgentReuseAcrossSlots,
  trialInvestmentMode,
  onlyIncludeBuilt,
  onlyIncludeReleased,
  minTeamStrength,
  maxOptions,
  characters,
  charactersById,
  builtIdSet,
  onSolveMetaChange,
  onPreviewAllAgents,
  onIncludeUnreleased,
  onClearMinStrength,
  onClearPinsAndBans,
}: DistinctTeamsResultsListProps) {
  const { client, ready, engineRevision, openCharacterDetail } = useOptimizer();

  const [result, setResult] = useState<DistinctTeamsResult | null>(null);
  const [solving, setSolving] = useState<boolean>(false);
  const [solveError, setSolveError] = useState<string | null>(null);
  const [selectedBreakdownTarget, setSelectedBreakdownTarget] = useState<{
    assignment: DistinctTeamsSlotAssignment;
    slotIndex: number;
  } | null>(null);

  const solveSeqRef = useRef<number>(0);

  useEffect(() => {
    if (!ready) return;

    const seq = ++solveSeqRef.current;
    setSolving(true);
    setSolveError(null);
    onSolveMetaChange?.({
      solving: true,
      computeTimeMs: result?.computeTimeMs ?? null,
      candidateTeamsEvaluated: result?.candidateTeamsEvaluated ?? 0,
      combinationsCount: result?.combinations.length ?? 0,
    });

    const timer = setTimeout(() => {
      client
        .solveDistinctTeams({
          slots: [...slots],
          ...(buffOptions && buffOptions.length > 0
            ? { buffOptions: [...buffOptions] }
            : {}),
          allowDuplicateBuffOptions,
          ...(allowedCharacterIds && allowedCharacterIds.length > 0
            ? { allowedCharacterIds: [...allowedCharacterIds] }
            : {}),
          ...(allowAgentReuseAcrossSlots ? { allowAgentReuseAcrossSlots: true } : {}),
          ...(trialInvestmentMode ? { trialInvestmentMode } : {}),
          onlyIncludeBuilt: trialInvestmentMode === 'm0w1' ? false : onlyIncludeBuilt,
          onlyIncludeReleased,
          ...(typeof minTeamStrength === 'number' && Number.isFinite(minTeamStrength)
            ? { minTeamStrength }
            : {}),
          maxOptions,
        })
        .then((res) => {
          if (seq !== solveSeqRef.current) return;
          setResult(res);
          setSolving(false);
          onSolveMetaChange?.({
            solving: false,
            computeTimeMs: res.computeTimeMs,
            candidateTeamsEvaluated: res.candidateTeamsEvaluated,
            combinationsCount: res.combinations.length,
          });
        })
        .catch((err) => {
          if (seq !== solveSeqRef.current) return;
          setSolveError(err instanceof Error ? err.message : String(err));
          setSolving(false);
          onSolveMetaChange?.({
            solving: false,
            computeTimeMs: null,
            candidateTeamsEvaluated: 0,
            combinationsCount: 0,
          });
        });
    }, 60);

    return () => {
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    client,
    ready,
    engineRevision,
    slots,
    buffOptions,
    allowDuplicateBuffOptions,
    allowedCharacterIds,
    allowAgentReuseAcrossSlots,
    trialInvestmentMode,
    onlyIncludeBuilt,
    onlyIncludeReleased,
    minTeamStrength,
    maxOptions,
  ]);

  const emptyDiagnosis = useMemo(() => {
    if (!result || result.combinations.length > 0) return null;
    return diagnoseEmptySolveResult({
      slots,
      characters,
      builtIdSet,
      onlyIncludeBuilt: trialInvestmentMode === 'm0w1' ? false : onlyIncludeBuilt,
      onlyIncludeReleased,
      minTeamStrength,
      candidateTeamsEvaluated: result.candidateTeamsEvaluated,
      allowedCharacterIds,
      allowAgentReuseAcrossSlots,
    });
  }, [
    result,
    slots,
    characters,
    builtIdSet,
    onlyIncludeBuilt,
    onlyIncludeReleased,
    minTeamStrength,
    allowedCharacterIds,
    allowAgentReuseAcrossSlots,
    trialInvestmentMode,
  ]);

  const hasAnyBuffOptions = Boolean(buffOptions && buffOptions.length > 0);
  const visibleCombinations = useMemo(() => {
    if (!result) return [];
    if (allowAgentReuseAcrossSlots) {
      return result.combinations.slice(0, 1);
    }
    return result.combinations;
  }, [result, allowAgentReuseAcrossSlots]);

  return (
    <section
      aria-label="Optimal Clear Combinations"
      data-testid="distinct-teams-results"
      className="space-y-3"
    >
      {/* Results Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <EndgameIcon size={18} className="text-[var(--accent-primary-text)]" />
          <h2 className="font-display text-base font-bold tracking-wider text-[var(--text-primary)]">
            {allowAgentReuseAcrossSlots
              ? 'Best Team Per Boss (Reuse Allowed)'
              : slots.length === 1
                ? 'Optimal Clear Teams'
                : 'Optimal Non-Overlapping Clears'}
          </h2>
          {trialInvestmentMode === 'm0w1' ? (
            <Badge variant="info">Trial Lv.60 M0W1</Badge>
          ) : null}
          {result ? (
            <Badge variant="accent" mono>
              {result.combinations.length} result
              {result.combinations.length === 1 ? '' : 's'}
            </Badge>
          ) : null}
          {solving ? (
            <Badge variant="info" dot>
              Solving...
            </Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
          {slots.length > 1 ? (
            <span className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-1 font-mono-num">
              Composite = 50% Min + 50% Avg
            </span>
          ) : null}
          {result ? (
            <span className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-1 font-mono-num">
              {result.candidateTeamsEvaluated.toLocaleString()} candidates ·{' '}
              <strong className="text-[var(--accent-primary-text)]">
                {result.computeTimeMs.toFixed(1)} ms
              </strong>
            </span>
          ) : null}
        </div>
      </div>

      {/* Loading / Initializing */}
      {!ready || (!result && solving) ? (
        <Card variant="subtle" padding="lg">
          <div className="flex items-center justify-center gap-2 py-6 text-xs text-[var(--text-secondary)]">
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[var(--accent-primary-text)] border-t-transparent" />
            <span>
              {slots.length === 1
                ? 'Finding top teams for stage...'
                : `Running branch-and-bound solver across ${slots.length} stages...`}
            </span>
          </div>
        </Card>
      ) : null}

      {/* Error State */}
      {solveError ? (
        <Card variant="default" padding="md">
          <div className="flex items-start gap-2 text-xs text-[var(--status-danger)]">
            <WarningIcon size={16} className="mt-0.5 shrink-0" />
            <div>
              <div className="font-bold">Solver Error</div>
              <div className="mt-0.5">{solveError}</div>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Empty State */}
      {result && result.combinations.length === 0 && !solving && emptyDiagnosis ? (
        <Card
          variant="subtle"
          padding="lg"
          data-testid="endgame-empty-state"
          className="border-dashed"
        >
          <div className="mx-auto max-w-2xl space-y-3 text-center sm:text-left">
            <div className="flex flex-col items-center gap-2 sm:flex-row">
              <div className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-[var(--status-warning)] bg-[color-mix(in_srgb,var(--status-warning)_14%,transparent)] text-[var(--status-warning)]">
                <WarningIcon size={18} />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold tracking-wide text-[var(--text-primary)]">
                  {emptyDiagnosis.headline}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {slots.length === 1
                    ? 'No valid 1-team clear matched the current constraints.'
                    : `Branch-and-bound returned 0 distinct ${slots.length}-team clears under the current constraints.`}
                </p>
              </div>
            </div>

            <ul className="space-y-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-left text-xs text-[var(--text-secondary)]">
              {emptyDiagnosis.reasons.map((reason, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <InfoIcon
                    size={14}
                    className="mt-0.5 shrink-0 text-[var(--status-warning)]"
                  />
                  <span>{reason}</span>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1 sm:justify-start">
              {emptyDiagnosis.canPreviewAllAgents ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={onPreviewAllAgents}
                  leftIcon={<CheckIcon size={14} />}
                >
                  Preview with All Agents
                </Button>
              ) : null}

              {emptyDiagnosis.canIncludeUnreleased && onIncludeUnreleased ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onIncludeUnreleased}
                >
                  Include Upcoming Agents
                </Button>
              ) : null}

              {emptyDiagnosis.canClearMinStrength && onClearMinStrength ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onClearMinStrength}
                  leftIcon={<ResetIcon size={13} />}
                >
                  Clear Min Strength ({minTeamStrength})
                </Button>
              ) : null}

              {emptyDiagnosis.hasPinBanIssues && onClearPinsAndBans ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onClearPinsAndBans}
                  leftIcon={<ResetIcon size={13} />}
                >
                  Clear Stage Pins &amp; Bans
                </Button>
              ) : null}
            </div>
          </div>
        </Card>
      ) : null}

      {/* Ranked Combination Cards */}
      {result && visibleCombinations.length > 0 ? (
        <div className="space-y-3">
          {visibleCombinations.map((combo) => {
            const isTop = combo.rank === 1;
            return (
              <Card
                key={`combo-${combo.rank}-${combo.assignments.map((a) => a.teamId).join('-')}`}
                variant="default"
                padding="md"
                active={isTop}
                hazardAccent={isTop}
                data-testid={`endgame-combo-rank-${combo.rank}`}
                className="space-y-3"
              >
                {/* Combination Summary Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-default)] pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={[
                        'chamfer-sm font-mono-num px-2.5 py-1 text-xs font-bold tracking-wider',
                        isTop
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                          : 'border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]',
                      ].join(' ')}
                    >
                      #{combo.rank}
                    </span>
                    {isTop ? (
                      <Badge variant="accent">Optimal Clear</Badge>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                    {combo.assignments.length === 1 ? (
                      <div className="rounded-sm border border-[var(--border-active)] bg-[var(--accent-primary-soft)] px-2.5 py-1">
                        <span className="text-xs text-[var(--text-secondary)]">
                          Effective Score:{' '}
                        </span>
                        <span className="font-mono-num text-sm font-bold text-[var(--accent-primary-text)]">
                          {combo.sortScore.toFixed(2)}
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="rounded-sm border border-[var(--border-active)] bg-[var(--accent-primary-soft)] px-2.5 py-1">
                          <span className="text-xs text-[var(--text-secondary)]">
                            Composite Score:{' '}
                          </span>
                          <span className="font-mono-num text-sm font-bold text-[var(--accent-primary-text)]">
                            {combo.sortScore.toFixed(2)}
                          </span>
                        </div>

                        <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1">
                          <span className="text-xs text-[var(--text-secondary)]">
                            Total:{' '}
                          </span>
                          <span className="font-mono-num text-sm font-bold text-[var(--text-primary)]">
                            {combo.totalStrength.toFixed(2)}
                          </span>
                        </div>

                        <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1">
                          <span className="text-xs text-[var(--text-secondary)]">
                            Min Chamber:{' '}
                          </span>
                          <span className="font-mono-num text-sm font-bold text-[var(--status-info)]">
                            {combo.minStrength.toFixed(2)}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Per-Stage Assignment Rows */}
                <div className="divide-y divide-[var(--border-default)] rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)]">
                  {combo.assignments.map((assignment, sIdx) => {
                    const showBuffSlot =
                      hasAnyBuffOptions ||
                      Boolean(assignment.chosenBuffOptionName) ||
                      assignment.chosenBuffBonus !== 0;

                    return (
                      <div
                        key={`${assignment.slotId}-${sIdx}`}
                        className="flex flex-col gap-2.5 p-3 lg:flex-row lg:items-center lg:justify-between"
                      >
                        {/* Left: Stage Title + 3 Non-Overlapping Agent Chips */}
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-num rounded-sm bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs font-bold text-[var(--text-secondary)]">
                              Stage {sIdx + 1}
                            </span>
                            <span className="text-sm font-bold text-[var(--text-primary)]">
                              {assignment.slotName}
                            </span>
                            {assignment.chosenBuffOptionName ? (
                              <Badge
                                variant="info"
                                icon={<SparklesIcon size={12} />}
                              >
                                {assignment.chosenBuffOptionName}
                              </Badge>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {assignment.characterIds.map((cid, cIdx) => {
                              const char = charactersById.get(cid);
                              const isBuilt = builtIdSet.has(cid);
                              return (
                                <button
                                  key={cid}
                                  type="button"
                                  onClick={() => openCharacterDetail(cid)}
                                  title={`Open ${char?.name ?? cid} details`}
                                  className="st-touch-adaptive inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-active)] hover:bg-[var(--bg-elevated)]"
                                >
                                  <span
                                    className={`h-2 w-2 shrink-0 rounded-full ${
                                      isBuilt
                                        ? 'bg-[var(--status-success)]'
                                        : 'bg-[var(--border-strong)]'
                                    }`}
                                    title={isBuilt ? 'Built' : 'Not Built'}
                                  />
                                  {cIdx === 0 ? (
                                    <span className="font-mono-num text-xs text-[var(--text-muted)]">
                                      L
                                    </span>
                                  ) : null}
                                  <span>{char?.name ?? cid}</span>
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
                                        iconOnly
                                      />
                                    </>
                                  ) : null}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Right: Equation Readout + Breakdown Button */}
                        <div className="flex flex-wrap items-center justify-between gap-2 lg:justify-end">
                          <div
                            className="font-mono-num flex flex-wrap items-center gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                            aria-label="Effective strength breakdown"
                          >
                            <span title="Base Team Strength">
                              <span className="text-[var(--text-muted)]">Base </span>
                              <strong className="text-[var(--text-primary)]">
                                {assignment.baseStrength.toFixed(2)}
                              </strong>
                            </span>
                            <span className="text-[var(--text-muted)]">+</span>
                            <span title="Stage Elements & Mechanics Bonus">
                              <span className="text-[var(--text-muted)]">Stage </span>
                              <strong
                                className={
                                  assignment.slotBonus >= 0
                                    ? 'text-[var(--status-success)]'
                                    : 'text-[var(--status-danger)]'
                                }
                              >
                                {formatSignedNumber(assignment.slotBonus)}
                              </strong>
                            </span>
                            {showBuffSlot ? (
                              <>
                                <span className="text-[var(--text-muted)]">+</span>
                                <span title="Chosen Buff Option Bonus">
                                  <span className="text-[var(--text-muted)]">Buff </span>
                                  <strong className="text-[var(--status-info)]">
                                    {formatSignedNumber(assignment.chosenBuffBonus)}
                                  </strong>
                                </span>
                              </>
                            ) : null}
                            <span className="text-[var(--text-muted)]">=</span>
                            <span
                              title="Effective Stage Strength"
                              className="rounded-sm bg-[var(--accent-primary-soft)] px-1.5 py-0.5 text-sm font-bold text-[var(--accent-primary-text)]"
                            >
                              {assignment.effectiveStrength.toFixed(2)}
                            </span>
                          </div>

                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              setSelectedBreakdownTarget({
                                assignment,
                                slotIndex: sIdx,
                              })
                            }
                          >
                            Breakdown
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            );
          })}
        </div>
      ) : null}

      {/* Per-Boss Ranked Top Teams (Reuse-Allowed Modes like Annihilation Simulacrum) */}
      {allowAgentReuseAcrossSlots &&
      result &&
      result.perSlotTopAssignments &&
      result.perSlotTopAssignments.length > 0 ? (
        <div
          className="space-y-3 pt-2"
          data-testid="per-boss-top-teams"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
              Top Trial Teams Per Boss
            </h3>
            <span className="text-xs text-[var(--text-secondary)]">
              Each boss is solved independently — the same agents can clear multiple bosses.
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {result.perSlotTopAssignments.map((slotTeams, sIdx) => {
              const slot = slots[sIdx];
              const slotTitle = slot?.bossName || slot?.name || `Boss ${sIdx + 1}`;
              return (
                <Card
                  key={slot?.id ?? `boss-${sIdx}`}
                  variant="subtle"
                  padding="sm"
                  className="space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] pb-1.5">
                    <span className="font-display text-xs font-bold tracking-wide text-[var(--text-primary)]">
                      Boss {sIdx + 1}: {slotTitle}
                    </span>
                    <Badge variant="outline" mono>
                      Top {slotTeams.length}
                    </Badge>
                  </div>
                  <div className="space-y-1.5">
                    {slotTeams.map((assignment, rankIdx) => (
                      <div
                        key={`${assignment.slotId}-${assignment.teamId}-${rankIdx}`}
                        className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-num font-bold text-[var(--accent-primary-text)]">
                            #{rankIdx + 1} · {assignment.effectiveStrength.toFixed(2)}
                          </span>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setSelectedBreakdownTarget({
                                assignment,
                                slotIndex: sIdx,
                              })
                            }
                          >
                            Breakdown
                          </Button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          {assignment.characterIds.map((cid) => {
                            const char = charactersById.get(cid);
                            return (
                              <button
                                key={cid}
                                type="button"
                                onClick={() => openCharacterDetail(cid)}
                                className="inline-flex items-center gap-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-active)]"
                              >
                                <span>{char?.name ?? cid}</span>
                                {char ? (
                                  <AttributeBadge
                                    attribute={char.attribute}
                                    size="sm"
                                    iconOnly
                                  />
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                        <div className="font-mono-num text-[11px] text-[var(--text-muted)]">
                          Base {assignment.baseStrength.toFixed(2)} + Stage{' '}
                          {formatSignedNumber(assignment.slotBonus)}
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Endgame Stage & Team Score Breakdown Adaptive Drawer */}
      <TeamBreakdownDrawer
        assignment={selectedBreakdownTarget?.assignment ?? null}
        slot={
          selectedBreakdownTarget
            ? (slots[selectedBreakdownTarget.slotIndex] ??
              slots.find(
                (s) => s.id === selectedBreakdownTarget.assignment.slotId
              ) ??
              null)
            : null
        }
        buffOptions={buffOptions}
        trialInvestmentMode={trialInvestmentMode}
        charactersById={charactersById}
        builtIdSet={builtIdSet}
        onClose={() => setSelectedBreakdownTarget(null)}
      />
    </section>
  );
}
