import { useEffect, useMemo, useState } from 'react';
import {
  AdaptiveDrawer,
  AttributeBadge,
  Badge,
  Button,
  SearchInput,
  SpecialtyBadge,
} from '@/components/ui';
import { useOptimizer } from '@/context';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CodeIcon,
  MathFormulaIcon,
  SparklesIcon,
  WarningIcon,
} from '@/icons';
import type {
  Character,
  DistinctTeamsSlotAssignment,
  EndgameBreakdownContext,
  EndgameEffectEvaluation,
  EndgameStageSlot,
  SelectableBuffOption,
  TeamScoreBreakdown,
} from '@/types';
import { formatSignedNumber } from './endgameHelpers';

export interface TeamBreakdownDrawerProps {
  assignment: DistinctTeamsSlotAssignment | null;
  slot?: EndgameStageSlot | null;
  buffOptions?: readonly SelectableBuffOption[];
  trialInvestmentMode?: 'm0w1';
  charactersById: ReadonlyMap<string, Character>;
  builtIdSet: ReadonlySet<string>;
  initialBreakdown?: TeamScoreBreakdown | null;
  onClose: () => void;
}

function formatStatValue(val: number | boolean | string): string {
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return String(val);
    return Number(val.toFixed(4)).toString();
  }
  return val;
}

function getDeltaColorClass(
  value: number,
  positiveVariant: 'success' | 'accent' | 'info' = 'success'
): string {
  if (value > 1e-9) {
    if (positiveVariant === 'accent') return 'text-[var(--accent-primary-text)]';
    if (positiveVariant === 'info') return 'text-[var(--status-info)]';
    return 'text-[var(--status-success)]';
  }
  if (value < -1e-9) {
    return 'text-[var(--status-danger)]';
  }
  return 'text-[var(--text-muted)]';
}

function EffectEvaluationList({
  evaluations,
  showMath,
  positiveVariant = 'success',
}: {
  evaluations: readonly EndgameEffectEvaluation[];
  showMath: boolean;
  positiveVariant?: 'success' | 'accent' | 'info';
}) {
  return (
    <div className="space-y-1.5">
      {evaluations.map((ev) => {
        const title = ev.label && ev.label.trim().length > 0 ? ev.label : ev.summary;
        return (
          <div
            key={ev.id ?? `eff-${ev.index}`}
            className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <span
                className={[
                  'min-w-0 flex-1 break-words font-medium',
                  ev.enabled
                    ? 'text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] line-through',
                ].join(' ')}
              >
                {title}
              </span>
              {ev.enabled ? (
                <span
                  className={`font-mono-num shrink-0 font-bold ${getDeltaColorClass(
                    ev.score,
                    positiveVariant
                  )}`}
                >
                  {formatSignedNumber(ev.score)}
                </span>
              ) : (
                <Badge variant="default" size="sm">
                  Disabled
                </Badge>
              )}
            </div>
            {showMath ? (
              <code className="mt-1 block break-all rounded-sm bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono-num text-[11px] text-[var(--text-secondary)]">
                {ev.compiledFormula}
              </code>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function TeamBreakdownDrawer({
  assignment,
  slot,
  buffOptions,
  trialInvestmentMode,
  charactersById,
  builtIdSet,
  initialBreakdown,
  onClose,
}: TeamBreakdownDrawerProps) {
  const { client, ready, engineRevision, openCharacterDetail } = useOptimizer();
  const [breakdown, setBreakdown] = useState<TeamScoreBreakdown | null>(
    initialBreakdown ?? null
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [showMath, setShowMath] = useState<boolean>(false);
  const [expandedOptId, setExpandedOptId] = useState<string | null>(null);
  const [statsOpen, setStatsOpen] = useState<boolean>(false);
  const [statsSearch, setStatsSearch] = useState<string>('');

  const teamId = assignment?.teamId ?? null;
  const chosenBuffOptionId = assignment?.chosenBuffOptionId;

  const stageContext = useMemo<EndgameBreakdownContext | undefined>(() => {
    if (!assignment || !slot) return undefined;
    return {
      slot,
      ...(buffOptions && buffOptions.length > 0
        ? { buffOptions: [...buffOptions] }
        : {}),
      ...(chosenBuffOptionId !== undefined ? { chosenBuffOptionId } : {}),
      ...(trialInvestmentMode !== undefined ? { trialInvestmentMode } : {}),
    };
  }, [assignment, slot, buffOptions, chosenBuffOptionId, trialInvestmentMode]);

  useEffect(() => {
    setExpandedOptId(null);
  }, [teamId, slot?.id, chosenBuffOptionId]);

  useEffect(() => {
    if (initialBreakdown !== undefined) {
      setBreakdown(initialBreakdown);
      setLoading(false);
      setError(null);
      return;
    }

    if (teamId === null || !ready) {
      setBreakdown(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    client
      .getTeamBreakdown(teamId, true, stageContext)
      .then((res) => {
        if (!cancelled) {
          setBreakdown(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [client, ready, engineRevision, teamId, stageContext, initialBreakdown]);

  const filteredTeamStats = useMemo(() => {
    const raw = breakdown?.teamStats;
    if (!raw) return [];
    const q = statsSearch.trim().toLowerCase();
    return Object.entries(raw)
      .filter(([key, val]) => {
        if (!q) return true;
        return (
          key.toLowerCase().includes(q) ||
          String(val).toLowerCase().includes(q)
        );
      })
      .sort(([a], [b]) => a.localeCompare(b));
  }, [breakdown?.teamStats, statsSearch]);

  const orderedIds = breakdown?.characterIds ?? assignment?.characterIds ?? [];
  const slotLabels = ['Lead (Slot 1)', 'Slot 2', 'Slot 3'];
  const stageBreakdown = breakdown?.endgameStage;

  const hasSelectableBuffs = Boolean(
    (buffOptions && buffOptions.length > 0) ||
      (stageBreakdown && stageBreakdown.buffOptions.length > 0) ||
      assignment?.chosenBuffOptionName ||
      (assignment && assignment.chosenBuffBonus !== 0)
  );

  const chosenOptionEval = useMemo(
    () => stageBreakdown?.buffOptions.find((o) => o.isChosen) ?? null,
    [stageBreakdown]
  );

  const hasAnyCompiledFormulas = Boolean(
    (stageBreakdown?.stageEffects.length ?? 0) > 0 ||
      (stageBreakdown?.buffOptions.some((o) => o.effects.length > 0) ?? false)
  );

  return (
    <AdaptiveDrawer
      isOpen={assignment !== null}
      onClose={onClose}
      size="lg"
      title={
        assignment
          ? `Score Breakdown — ${assignment.slotName}`
          : 'Score Breakdown'
      }
      subtitle={
        assignment ? (
          <span className="font-mono-num">
            Effective {assignment.effectiveStrength.toFixed(2)} = Base{' '}
            {assignment.baseStrength.toFixed(2)}{' '}
            {formatSignedNumber(assignment.slotBonus)} stage
            {hasSelectableBuffs
              ? ` ${formatSignedNumber(assignment.chosenBuffBonus)} ${
                  assignment.chosenBuffOptionName ?? 'buff'
                }`
              : ''}
          </span>
        ) : undefined
      }
      footer={
        <Button variant="primary" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      {!assignment ? null : loading && !breakdown ? (
        <div className="space-y-3 py-6 text-center text-xs text-[var(--text-secondary)]">
          Loading stage &amp; team score breakdown...
        </div>
      ) : error ? (
        <div className="rounded-sm border border-[var(--status-danger)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] p-3 text-xs text-[var(--status-danger)]">
          Failed to load team breakdown: {error}
        </div>
      ) : !breakdown ? (
        <div className="py-6 text-center text-xs text-[var(--text-secondary)]">
          Breakdown unavailable for team #{assignment.teamId}.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Stage Clear Equation Banner */}
          <div className="rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
                  Stage Clear Score
                </span>
                {trialInvestmentMode === 'm0w1' ? (
                  <Badge variant="info">Trial Lv.60 M0W1</Badge>
                ) : null}
              </div>
              {assignment.chosenBuffOptionName ? (
                <Badge variant="accent">
                  Buff: {assignment.chosenBuffOptionName} (
                  {formatSignedNumber(assignment.chosenBuffBonus)})
                </Badge>
              ) : null}
            </div>

            <div
              className={`mt-2 grid grid-cols-2 gap-2 ${
                hasSelectableBuffs ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
              }`}
            >
              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2">
                <div className="text-xs text-[var(--text-muted)]">Base Team</div>
                <div className="font-mono-num text-sm font-bold text-[var(--text-primary)]">
                  {assignment.baseStrength.toFixed(2)}
                </div>
              </div>
              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2">
                <div className="text-xs text-[var(--text-muted)]">
                  Stage Buffs &amp; Matchup
                </div>
                <div
                  className={`font-mono-num text-sm font-bold ${
                    assignment.slotBonus >= 0
                      ? 'text-[var(--status-success)]'
                      : 'text-[var(--status-danger)]'
                  }`}
                >
                  {formatSignedNumber(assignment.slotBonus)}
                </div>
              </div>
              {hasSelectableBuffs ? (
                <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2">
                  <div className="text-xs text-[var(--text-muted)]">
                    Selectable Buff
                  </div>
                  <div className="font-mono-num text-sm font-bold text-[var(--status-info)]">
                    {formatSignedNumber(assignment.chosenBuffBonus)}
                  </div>
                </div>
              ) : null}
              <div className="rounded-sm border border-[var(--border-active)] bg-[var(--accent-primary-soft)] p-2">
                <div className="text-xs font-semibold text-[var(--accent-primary-text)]">
                  Effective
                </div>
                <div className="font-mono-num text-base font-bold text-[var(--accent-primary-text)]">
                  {assignment.effectiveStrength.toFixed(2)}
                </div>
              </div>
            </div>
          </div>

          {/* Ordered 3-Agent Squad */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
                Ordered Squad (Quick Assist Flow)
              </h3>
              {breakdown.damageCrowdingFactor < 1 ? (
                <Badge
                  variant="warning"
                  mono
                  icon={<WarningIcon size={12} />}
                >
                  Damage Crowding {breakdown.damageCrowdingFactor.toFixed(2)}×
                </Badge>
              ) : (
                <Badge variant="success" mono>
                  Crowding 1.00×
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {orderedIds.map((cid, idx) => {
                const char = charactersById.get(cid);
                const isBuilt = builtIdSet.has(cid);
                return (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => {
                      onClose();
                      openCharacterDetail(cid);
                    }}
                    className="flex flex-col gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 text-left transition-colors hover:border-[var(--border-active)] hover:bg-[var(--bg-elevated)]"
                  >
                    <div className="flex items-center justify-between gap-1 text-xs text-[var(--text-muted)]">
                      <span>{slotLabels[idx] ?? `Slot ${idx + 1}`}</span>
                      <span
                        className={`h-2 w-2 rounded-full ${
                          isBuilt
                            ? 'bg-[var(--status-success)]'
                            : 'bg-[var(--border-strong)]'
                        }`}
                        title={isBuilt ? 'Built' : 'Not Built'}
                      />
                    </div>
                    <div className="truncate text-sm font-bold text-[var(--text-primary)]">
                      {char?.name ?? cid}
                    </div>
                    {char ? (
                      <div className="flex flex-wrap items-center gap-1">
                        <AttributeBadge attribute={char.attribute} size="sm" iconOnly />
                        <SpecialtyBadge specialty={char.specialty} size="sm" shortLabel />
                      </div>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Stage Buffs, Elemental Matchup & Selectable Buff Breakdown */}
          {stageBreakdown ? (
            <div
              className="space-y-2.5"
              data-testid="endgame-stage-breakdown"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <MathFormulaIcon
                    size={15}
                    className="text-[var(--accent-primary-text)]"
                  />
                  <h3 className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
                    Stage Buffs &amp; Matchup Breakdown
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {hasAnyCompiledFormulas ? (
                    <button
                      type="button"
                      aria-pressed={showMath}
                      onClick={() => setShowMath((prev) => !prev)}
                      className="inline-flex items-center gap-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
                    >
                      <CodeIcon size={12} />
                      <span>{showMath ? 'Hide Math' : 'Show Math'}</span>
                    </button>
                  ) : null}
                  <Badge
                    variant={
                      stageBreakdown.slotBonus > 1e-9
                        ? 'success'
                        : stageBreakdown.slotBonus < -1e-9
                          ? 'danger'
                          : 'default'
                    }
                    mono
                    size="md"
                  >
                    Stage Total: {formatSignedNumber(stageBreakdown.slotBonus)}
                  </Badge>
                </div>
              </div>

              {/* Elemental Matchup (Weak / Resistant) */}
              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Elemental Matchup (Weak / Resistant)
                  </span>
                  <span
                    className={`font-mono-num text-sm font-bold ${getDeltaColorClass(
                      stageBreakdown.elementMatchupTotal
                    )}`}
                  >
                    {formatSignedNumber(stageBreakdown.elementMatchupTotal)}
                  </span>
                </div>

                {stageBreakdown.weak.length === 0 &&
                stageBreakdown.resistant.length === 0 ? (
                  <div className="mt-1.5 text-xs text-[var(--text-muted)]">
                    Neutral elemental matchup (no stage weaknesses or resistances).
                  </div>
                ) : (
                  <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[var(--text-secondary)]">Weak:</span>
                        {stageBreakdown.weak.length > 0 ? (
                          stageBreakdown.weak.map((attr) => (
                            <AttributeBadge
                              key={`weak-${attr}`}
                              attribute={attr}
                              size="sm"
                            />
                          ))
                        ) : (
                          <span className="text-[var(--text-muted)]">None</span>
                        )}
                      </div>
                      <span
                        className={`font-mono-num shrink-0 font-semibold ${getDeltaColorClass(
                          stageBreakdown.weakBonus
                        )}`}
                      >
                        {formatSignedNumber(stageBreakdown.weakBonus)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className="text-[var(--text-secondary)]"
                          title={
                            stageBreakdown.resistantDmgPct === 40 &&
                            stageBreakdown.resistant.length > 0
                              ? '40% DMG RES · 20% Daze & Anomaly RES'
                              : undefined
                          }
                        >
                          {stageBreakdown.resistantDmgPct === 40 &&
                          stageBreakdown.resistant.length > 0
                            ? 'Resist (40% DMG):'
                            : 'Resist:'}
                        </span>
                        {stageBreakdown.resistant.length > 0 ? (
                          stageBreakdown.resistant.map((attr) => (
                            <AttributeBadge
                              key={`res-${attr}`}
                              attribute={attr}
                              size="sm"
                            />
                          ))
                        ) : (
                          <span className="text-[var(--text-muted)]">None</span>
                        )}
                        {stageBreakdown.resistantDmgPct === 40 &&
                          stageBreakdown.resistant.length > 0 && (
                            <span className="text-[11px] text-[var(--text-muted)]">
                              (20% Daze/Anom)
                            </span>
                          )}
                      </div>
                      <span
                        className={`font-mono-num shrink-0 font-semibold ${getDeltaColorClass(
                          stageBreakdown.resistantPenalty
                        )}`}
                      >
                        {formatSignedNumber(stageBreakdown.resistantPenalty)}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Boss Stun Profile (Duration & Stun DMG Multiplier) */}
              <div
                className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5"
                data-testid="endgame-boss-stun-profile-breakdown"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Boss Stun Profile
                    </span>
                    <span className="font-mono-num rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                      {stageBreakdown.stunDurationSec}s Stun ·{' '}
                      {stageBreakdown.stunDmgMultPct}% Mult
                      {stageBreakdown.dazeBarPct !== 100
                        ? ` · ${stageBreakdown.dazeBarPct}% Daze`
                        : ''}
                    </span>
                  </div>
                  <span
                    className={`font-mono-num text-sm font-bold ${getDeltaColorClass(
                      stageBreakdown.stunProfileDelta
                    )}`}
                  >
                    {formatSignedNumber(stageBreakdown.stunProfileDelta)}
                  </span>
                </div>
                {showMath && (
                  <code className="font-mono-num mt-1.5 block overflow-x-auto rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--text-secondary)]">
                    {stageBreakdown.stunProfileFormula}
                  </code>
                )}
              </div>

              {/* Per-Block Stage Buffs & Boss Mechanics */}
              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Stage Buffs &amp; Boss Mechanics
                  </span>
                  <span
                    className={`font-mono-num text-sm font-bold ${getDeltaColorClass(
                      stageBreakdown.stageEffectsTotal
                    )}`}
                  >
                    {formatSignedNumber(stageBreakdown.stageEffectsTotal)}
                  </span>
                </div>

                <div className="mt-1.5">
                  {stageBreakdown.stageEffects.length === 0 ? (
                    <div className="text-xs text-[var(--text-muted)]">
                      No stage effects or boss mechanics configured.
                    </div>
                  ) : (
                    <EffectEvaluationList
                      evaluations={stageBreakdown.stageEffects}
                      showMath={showMath}
                    />
                  )}
                </div>
              </div>

              {/* Selectable Stage Buff Options (Deadly Assault & Custom) */}
              {hasSelectableBuffs ? (
                <div
                  className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5"
                  data-testid="endgame-selectable-buff-breakdown"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <SparklesIcon
                        size={14}
                        className="text-[var(--status-info)]"
                      />
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        Selectable Stage Buff
                      </span>
                      {chosenOptionEval ? (
                        <Badge variant="info" size="sm">
                          {chosenOptionEval.name}
                        </Badge>
                      ) : assignment.chosenBuffOptionName ? (
                        <Badge variant="info" size="sm">
                          {assignment.chosenBuffOptionName}
                        </Badge>
                      ) : (
                        <Badge variant="default" size="sm">
                          None Assigned
                        </Badge>
                      )}
                    </div>
                    <span
                      className={`font-mono-num text-sm font-bold ${getDeltaColorClass(
                        stageBreakdown.chosenBuffBonus,
                        'info'
                      )}`}
                    >
                      {formatSignedNumber(stageBreakdown.chosenBuffBonus)}
                    </span>
                  </div>

                  {chosenOptionEval ? (
                    <div className="mt-1.5 space-y-1.5">
                      {chosenOptionEval.description ? (
                        <p className="text-xs text-[var(--text-secondary)]">
                          {chosenOptionEval.description}
                        </p>
                      ) : null}
                      {chosenOptionEval.effects.length > 0 ? (
                        <EffectEvaluationList
                          evaluations={chosenOptionEval.effects}
                          showMath={showMath}
                          positiveVariant="info"
                        />
                      ) : (
                        <div className="text-xs text-[var(--text-muted)]">
                          Selected buff option has no effect blocks.
                        </div>
                      )}
                    </div>
                  ) : stageBreakdown.buffOptions.length > 0 ? (
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      No selectable buff provided a positive bonus for this squad.
                    </p>
                  ) : null}

                  {/* Comparison across all selectable buff options */}
                  {stageBreakdown.buffOptions.length > 1 ||
                  (!chosenOptionEval && stageBreakdown.buffOptions.length > 0) ? (
                    <div className="mt-2.5 space-y-1.5 border-t border-[var(--border-default)] pt-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        All Selectable Buff Options on This Squad
                      </div>
                      <div className="space-y-1">
                        {stageBreakdown.buffOptions.map((opt) => {
                          const isInspected =
                            !opt.isChosen && expandedOptId === opt.id;
                          return (
                            <div
                              key={opt.id}
                              className={[
                                'rounded-sm border px-2.5 py-1.5 text-xs',
                                opt.isChosen
                                  ? 'border-[color-mix(in_srgb,var(--status-info)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-info)_10%,var(--bg-surface))]'
                                  : 'border-[var(--border-default)] bg-[var(--bg-surface)]',
                              ].join(' ')}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  {opt.isChosen ? (
                                    <span className="font-semibold text-[var(--text-primary)]">
                                      {opt.name}
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      aria-expanded={isInspected}
                                      onClick={() =>
                                        setExpandedOptId((prev) =>
                                          prev === opt.id ? null : opt.id
                                        )
                                      }
                                      className="inline-flex items-center gap-1 text-left font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                    >
                                      <span>{opt.name}</span>
                                      {isInspected ? (
                                        <ChevronUpIcon size={12} />
                                      ) : (
                                        <ChevronDownIcon size={12} />
                                      )}
                                    </button>
                                  )}
                                  {opt.isChosen ? (
                                    <Badge variant="info" size="sm">
                                      Assigned
                                    </Badge>
                                  ) : null}
                                </div>
                                <span
                                  className={`font-mono-num shrink-0 font-semibold ${getDeltaColorClass(
                                    opt.clampedScore,
                                    'info'
                                  )}`}
                                >
                                  {formatSignedNumber(opt.clampedScore)}
                                  {opt.rawScore < -1e-9
                                    ? ` (raw ${formatSignedNumber(opt.rawScore)})`
                                    : ''}
                                </span>
                              </div>
                              {isInspected && opt.effects.length > 0 ? (
                                <div className="mt-1.5 border-t border-[var(--border-default)] pt-1.5">
                                  <EffectEvaluationList
                                    evaluations={opt.effects}
                                    showMath={showMath}
                                    positiveVariant="info"
                                  />
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Base Team Score Breakdown (Sums 1–6) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
                Base Team Score Breakdown
              </h3>
              <Badge variant="accent" mono size="md">
                Base Total: {breakdown.totalStrength.toFixed(2)}
              </Badge>
            </div>

            {/* Sum 1 */}
            <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Sum 1 — Base Strength
                </span>
                <span className="font-mono-num text-sm font-bold text-[var(--text-primary)]">
                  {breakdown.sum1BaseStrength.toFixed(2)}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-2 text-xs text-[var(--text-secondary)]">
                {orderedIds.map((cid, idx) => (
                  <span
                    key={cid}
                    className="font-mono-num rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5"
                  >
                    {charactersById.get(cid)?.name ?? cid}:{' '}
                    {breakdown.sum1ByAgent[idx]!.toFixed(2)}
                  </span>
                ))}
              </div>
            </div>

            {/* Sum 2 */}
            <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Sum 2 — Additional Ability Synergy
                </span>
                <span className="font-mono-num text-sm font-bold text-[var(--accent-primary-text)]">
                  {formatSignedNumber(breakdown.sum2Synergy)}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-2 text-xs">
                {orderedIds.map((cid, idx) => {
                  const active = breakdown.sum2Activated[idx]!;
                  const rawVal = breakdown.sum2RawByAgent[idx]!;
                  return (
                    <span
                      key={cid}
                      className={`font-mono-num rounded-sm border px-2 py-0.5 ${
                        active
                          ? 'border-[color-mix(in_srgb,var(--status-success)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-success)_12%,transparent)] text-[var(--text-primary)]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                      }`}
                    >
                      {charactersById.get(cid)?.name ?? cid}:{' '}
                      {active ? rawVal.toFixed(2) : 'Inactive'}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Sum 3 */}
            <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Sum 3 — Extra &amp; Team Synergy
                </span>
                <span className="font-mono-num text-sm font-bold text-[var(--status-info)]">
                  {formatSignedNumber(breakdown.sum3ExtraSynergy)}
                </span>
              </div>
              <div className="mt-1.5 space-y-1 text-xs text-[var(--text-secondary)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>Sum 3a (Agent Extra Rules)</span>
                  <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                    {formatSignedNumber(breakdown.sum3aCharacterExtraSynergy)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {orderedIds.map((cid, idx) => (
                    <span
                      key={`3a-${cid}`}
                      className="font-mono-num rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5"
                    >
                      {charactersById.get(cid)?.name ?? cid}:{' '}
                      {breakdown.sum3aByAgent[idx]!.toFixed(2)}
                    </span>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span>Sum 3b (Team Synergy)</span>
                  <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                    {formatSignedNumber(breakdown.sum3bTeamSynergy)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {orderedIds.map((cid, idx) => (
                    <span
                      key={`3b-${cid}`}
                      className="font-mono-num rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5"
                    >
                      {charactersById.get(cid)?.name ?? cid}:{' '}
                      {breakdown.sum3bRawByAgent[idx]!.toFixed(2)}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Sum 4 */}
            <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Sum 4 — Global Universal Buff
                </span>
                <span
                  className={`font-mono-num text-sm font-bold ${getDeltaColorClass(
                    breakdown.sum4UniversalBuff
                  )}`}
                >
                  {formatSignedNumber(breakdown.sum4UniversalBuff)}
                </span>
              </div>
            </div>

            {/* Sum 5 */}
            <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Sum 5 — Damage Focus &amp; Field Time Penalties
                </span>
                <span
                  className={`font-mono-num text-sm font-bold ${
                    breakdown.sum5Penalties < 0
                      ? 'text-[var(--status-danger)]'
                      : 'text-[var(--status-success)]'
                  }`}
                >
                  {formatSignedNumber(breakdown.sum5Penalties)}
                </span>
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-2 text-xs text-[var(--text-secondary)]">
                <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1">
                  <div>Total Damage Focus</div>
                  <div className="font-mono-num font-semibold text-[var(--text-primary)]">
                    {breakdown.totalDamageFocus.toFixed(2)} (pen:{' '}
                    {breakdown.damageFocusPenalty.toFixed(2)})
                  </div>
                </div>
                <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1">
                  <div>Total Field Time</div>
                  <div className="font-mono-num font-semibold text-[var(--text-primary)]">
                    {breakdown.totalFieldTime.toFixed(2)} (pen:{' '}
                    {breakdown.fieldTimePenalty.toFixed(2)})
                  </div>
                </div>
              </div>
            </div>

            {/* Sum 6 — Mindscapes & Signature W-Engines */}
            <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Sum 6 — Mindscapes, Sig W-Engines &amp; Potentials
                </span>
                <span
                  className={`font-mono-num text-sm font-bold ${
                    breakdown.sumInvestment > 0
                      ? 'text-[var(--accent-primary-text)]'
                      : breakdown.sumInvestment < 0
                        ? 'text-[var(--status-danger)]'
                        : 'text-[var(--text-muted)]'
                  }`}
                >
                  {breakdown.sumInvestment > 0 ? '+' : ''}
                  {breakdown.sumInvestment.toFixed(2)}
                </span>
              </div>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5 text-xs">
                {breakdown.characterIds.map((cid, idx) => {
                  const agentDelta = breakdown.sumInvestmentByAgent[idx as 0 | 1 | 2];
                  const detail = breakdown.investmentDetailsByAgent?.[idx];
                  return (
                    <div
                      key={cid}
                      className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1"
                    >
                      <div className="truncate text-[var(--text-secondary)]">
                        {charactersById.get(cid)?.name ?? cid}
                      </div>
                      <div
                        className={`font-mono-num font-semibold ${
                          agentDelta > 0
                            ? 'text-[var(--accent-primary-text)]'
                            : agentDelta < 0
                              ? 'text-[var(--status-danger)]'
                              : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {agentDelta > 0 ? '+' : ''}
                        {agentDelta.toFixed(2)}
                      </div>
                      {detail ? (
                        <div className="truncate text-[11px] text-[var(--text-muted)]">
                          {detail.summaryLabel}
                        </div>
                      ) : null}
                      {detail && detail.entries.length > 0 ? (
                        <div className="mt-1 space-y-0.5 border-t border-[var(--border-default)] pt-1">
                          {detail.entries.map((entry) => (
                            <div
                              key={`${cid}-${entry.key}`}
                              className="flex items-center justify-between gap-1 text-[10px]"
                            >
                              <span className="truncate text-[var(--text-muted)]">
                                {entry.mode === 'missing-penalty' &&
                                !entry.label.startsWith('Missing ')
                                  ? `Missing ${entry.label}`
                                  : entry.label}
                              </span>
                              <span
                                className={`font-mono-num shrink-0 ${
                                  entry.mode === 'missing-penalty' || entry.delta < 0
                                    ? 'text-[var(--status-danger)]'
                                    : entry.delta > 0
                                      ? 'text-[var(--accent-primary-text)]'
                                      : 'text-[var(--text-muted)]'
                                }`}
                              >
                                {entry.delta > 0 ? '+' : ''}
                                {entry.delta.toFixed(2)}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Collapsible Team Combat Stats Inspector */}
          {breakdown.teamStats ? (
            <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)]">
              <button
                type="button"
                aria-expanded={statsOpen}
                onClick={() => setStatsOpen((prev) => !prev)}
                className="st-touch-adaptive flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                <span>
                  Team Combat Stats ({Object.keys(breakdown.teamStats).length} variables)
                </span>
                {statsOpen ? (
                  <ChevronUpIcon size={14} />
                ) : (
                  <ChevronDownIcon size={14} />
                )}
              </button>

              {statsOpen ? (
                <div className="space-y-2 border-t border-[var(--border-default)] p-2.5">
                  <SearchInput
                    value={statsSearch}
                    onChange={setStatsSearch}
                    placeholder="Filter team stats (e.g. StunUptime, Anomaly, Disorder)..."
                  />
                  <div className="max-h-60 divide-y divide-[var(--border-default)] overflow-y-auto rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)]">
                    {filteredTeamStats.map(([statKey, statVal]) => (
                      <div
                        key={statKey}
                        className="flex items-center justify-between gap-3 px-2.5 py-1.5 text-xs"
                      >
                        <span className="font-mono-num truncate text-[var(--text-secondary)]">
                          {statKey}
                        </span>
                        <span className="font-mono-num shrink-0 font-semibold text-[var(--text-primary)]">
                          {formatStatValue(statVal)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </AdaptiveDrawer>
  );
}
