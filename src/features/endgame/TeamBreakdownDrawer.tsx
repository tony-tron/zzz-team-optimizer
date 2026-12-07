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
import { ChevronDownIcon, ChevronUpIcon, WarningIcon } from '@/icons';
import type {
  Character,
  DistinctTeamsSlotAssignment,
  TeamScoreBreakdown,
} from '@/types';
import { formatSignedNumber } from './endgameHelpers';

export interface TeamBreakdownDrawerProps {
  assignment: DistinctTeamsSlotAssignment | null;
  charactersById: ReadonlyMap<string, Character>;
  builtIdSet: ReadonlySet<string>;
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

export function TeamBreakdownDrawer({
  assignment,
  charactersById,
  builtIdSet,
  onClose,
}: TeamBreakdownDrawerProps) {
  const { client, ready, engineRevision, openCharacterDetail } = useOptimizer();
  const [breakdown, setBreakdown] = useState<TeamScoreBreakdown | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [statsOpen, setStatsOpen] = useState<boolean>(false);
  const [statsSearch, setStatsSearch] = useState<string>('');

  const teamId = assignment?.teamId ?? null;

  useEffect(() => {
    if (teamId === null || !ready) {
      setBreakdown(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    client
      .getTeamBreakdown(teamId, true)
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
  }, [client, ready, engineRevision, teamId]);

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

  return (
    <AdaptiveDrawer
      isOpen={assignment !== null}
      onClose={onClose}
      size="lg"
      title={
        assignment
          ? `6-Sum Team Breakdown — ${assignment.slotName}`
          : '6-Sum Team Breakdown'
      }
      subtitle={
        assignment ? (
          <span className="font-mono-num">
            Effective {assignment.effectiveStrength.toFixed(2)} = Base{' '}
            {assignment.baseStrength.toFixed(2)}{' '}
            {formatSignedNumber(assignment.slotBonus)} stage
            {assignment.chosenBuffOptionName || assignment.chosenBuffBonus !== 0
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
          Loading 6-sum team breakdown...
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
              <span className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
                Stage Clear Score
              </span>
              {assignment.chosenBuffOptionName ? (
                <Badge variant="accent">
                  Buff: {assignment.chosenBuffOptionName} (
                  {formatSignedNumber(assignment.chosenBuffBonus)})
                </Badge>
              ) : null}
            </div>

            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2">
                <div className="text-xs text-[var(--text-muted)]">Base Team</div>
                <div className="font-mono-num text-sm font-bold text-[var(--text-primary)]">
                  {assignment.baseStrength.toFixed(2)}
                </div>
              </div>
              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2">
                <div className="text-xs text-[var(--text-muted)]">Stage Bonus</div>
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
              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2">
                <div className="text-xs text-[var(--text-muted)]">Chosen Buff</div>
                <div className="font-mono-num text-sm font-bold text-[var(--status-info)]">
                  {formatSignedNumber(assignment.chosenBuffBonus)}
                </div>
              </div>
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

          {/* 6-Sum Base Strength Breakdown */}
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
                  Sum 2 — Additional Ability Synergy (¼-rounded)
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
                  <span>Sum 3b (Team Synergy, ¼-rounded)</span>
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
                  Sum 4 — Universal Buff (¼-rounded)
                </span>
                <span className="font-mono-num text-sm font-bold text-[var(--text-primary)]">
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
                  Sum 6 — Mindscapes &amp; Sig W-Engines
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
