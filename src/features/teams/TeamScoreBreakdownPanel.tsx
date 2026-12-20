import { useEffect, useMemo, useState, type JSX } from 'react';
import {
  Badge,
  Card,
  CardContent,
  SearchInput,
} from '@/components/ui';
import { useOptimizer } from '@/context';
import { MetaThresholdInfoButton } from '@/features/tier-list/MetaThresholdControl';
import {
  AttributeIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  InfoIcon,
  SpecialtyIcon,
  WarningIcon,
} from '@/icons';
import { useMergedCharacters, useUserProfile } from '@/state';
import type { TeamScoreBreakdown } from '@/types';
import {
  filterTeamStatsEntries,
  formatScore,
  formatSignedScore,
  formatStatSnapshotValue,
} from './teamsHelpers';

export interface TeamScoreBreakdownPanelProps {
  teamId: number | null;
  rank?: number | null;
  highlightedCharacterIds?: readonly string[];
  metaStrengthThreshold?: number;
  initialBreakdown?: TeamScoreBreakdown | null;
}

export function TeamScoreBreakdownPanel({
  teamId,
  rank,
  highlightedCharacterIds = [],
  metaStrengthThreshold = 12,
  initialBreakdown,
}: TeamScoreBreakdownPanelProps): JSX.Element {
  const { client, ready, engineRevision, openCharacterDetail } = useOptimizer();
  const { charactersById } = useMergedCharacters();
  const { builtIdSet } = useUserProfile();

  const [breakdown, setBreakdown] = useState<TeamScoreBreakdown | null>(
    initialBreakdown ?? null
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [statsExpanded, setStatsExpanded] = useState<boolean>(false);
  const [statsSearch, setStatsSearch] = useState<string>('');

  useEffect(() => {
    if (initialBreakdown !== undefined) {
      setBreakdown(initialBreakdown);
      return;
    }
    if (teamId === null || !ready) {
      setBreakdown(null);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    client
      .getTeamBreakdown(teamId, true)
      .then((res) => {
        if (cancelled) return;
        setBreakdown(res);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [client, ready, teamId, engineRevision, initialBreakdown]);

  const highlightedSet = useMemo(
    () => new Set(highlightedCharacterIds),
    [highlightedCharacterIds]
  );

  const filteredStats = useMemo(
    () => filterTeamStatsEntries(breakdown?.teamStats, statsSearch),
    [breakdown?.teamStats, statsSearch]
  );

  const totalStatsCount = useMemo(
    () => (breakdown?.teamStats ? Object.keys(breakdown.teamStats).length : 0),
    [breakdown?.teamStats]
  );

  if (teamId === null) {
    return (
      <div className="flex min-h-[240px] flex-col items-center justify-center text-center">
        <span className="chamfer-sm bg-[var(--bg-elevated)] px-2.5 py-1 font-display text-xs font-semibold tracking-wider text-[var(--text-muted)]">
          INSPECTOR STANDBY
        </span>
        <p className="mt-2 max-w-[30ch] text-xs text-[var(--text-secondary)]">
          Tap any ranked team row to inspect its 6-Sum Score Breakdown, Quick Assist slot order, and Team Combat Stats.
        </p>
      </div>
    );
  }

  if (loading && !breakdown) {
    return (
      <div className="space-y-3 py-6 text-center" role="status">
        <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-[var(--border-active)] border-t-transparent" />
        <p className="text-xs text-[var(--text-secondary)]">
          Computing 6-Sum breakdown &amp; combat stats...
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-sm border border-[var(--status-danger)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] p-3 text-xs text-[var(--status-danger)]">
        Failed to compute team breakdown: {error}
      </div>
    );
  }

  if (!breakdown) {
    return (
      <div className="rounded-sm border border-dashed border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-center text-xs text-[var(--text-secondary)]">
        Team breakdown unavailable for the current roster.
      </div>
    );
  }

  const slotAgents = breakdown.characterIds.map((id) => ({
    id,
    char: charactersById.get(id),
    isBuilt: builtIdSet.has(id),
    isHighlighted: highlightedSet.has(id),
  }));

  const isCrowded = breakdown.damageCrowdingFactor < 0.9999;
  const isMeta = breakdown.totalStrength >= metaStrengthThreshold;

  return (
    <div
      className="@container min-w-0 space-y-3.5"
      data-testid="team-score-breakdown-panel"
    >
      {/* Ordered 3-Agent Squad Header + Total Strength + Crowding Factor */}
      <div className="space-y-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {rank ? (
              <Badge variant="default" mono>
                Rank #{rank}
              </Badge>
            ) : null}
            <span className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
              Ordered 3-Agent Squad
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isMeta ? (
              <div className="inline-flex items-center gap-1">
                <Badge variant="accent" chamfered>
                  META (&ge;{Number(metaStrengthThreshold.toFixed(2))})
                </Badge>
                <MetaThresholdInfoButton />
              </div>
            ) : null}
            <span
              className={`chamfer-sm font-mono-num inline-flex items-center px-2.5 py-1 text-base font-bold ${
                isMeta
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                  : 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
              }`}
            >
              {formatScore(breakdown.totalStrength)}
            </span>
          </div>
        </div>

        {/* Ordered Squad Slots 1 -> 2 -> 3 */}
        <div className="grid grid-cols-1 gap-1.5 @[440px]:grid-cols-3">
          {slotAgents.map((slot, idx) => {
            const name = slot.char?.name ?? slot.id;
            const qa = slot.char?.focus.quickAssist ?? 0;
            return (
              <button
                key={`${slot.id}-${idx}`}
                type="button"
                onClick={() => openCharacterDetail(slot.id)}
                title={`Open ${name} in Roster Inspector`}
                className={`st-touch-adaptive flex min-w-0 flex-col justify-between gap-1 rounded-sm border p-2 text-left transition-colors hover:border-[var(--border-active)] ${
                  slot.isHighlighted
                    ? 'border-[var(--status-info)] bg-[color-mix(in_srgb,var(--status-info)_10%,var(--bg-surface))]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono-num text-xs font-bold text-[var(--text-muted)]">
                    {idx === 0 ? 'SLOT 1 · LEAD' : `SLOT ${idx + 1}`}
                  </span>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      slot.isBuilt
                        ? 'bg-[var(--status-success)]'
                        : 'border border-[var(--border-strong)] bg-transparent'
                    }`}
                    title={slot.isBuilt ? 'Built' : 'Not built'}
                  />
                </div>

                <div className="flex items-center gap-1.5 min-w-0">
                  {slot.char ? (
                    <>
                      <AttributeIcon attribute={slot.char.attribute} size={15} />
                      <SpecialtyIcon
                        specialty={slot.char.specialty}
                        size={14}
                        className="text-[var(--text-secondary)]"
                      />
                    </>
                  ) : null}
                  <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    {name}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-1 text-xs text-[var(--text-secondary)]">
                  <span>{slot.char?.specialty ?? 'Agent'}</span>
                  {qa !== 0 ? (
                    <span className="font-mono-num text-[var(--accent-primary-text)]">
                      {qa > 0 ? `QA +${qa} →` : `← ${qa} QA`}
                    </span>
                  ) : (
                    <ChevronRightIcon size={12} className="text-[var(--text-muted)]" />
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Slot Order & DamageCrowdingFactor Explanations */}
        <div className="flex flex-col gap-1.5 border-t border-[var(--border-default)] pt-2">
          <p className="flex items-start gap-1.5 text-xs text-[var(--text-secondary)]">
            <InfoIcon size={14} className="mt-0.5 shrink-0 text-[var(--text-muted)]" />
            <span>
              Slot order optimizes Quick Assist flow (forward/backward assist chains into the lead carry) and honors force-lead traits. Click an agent to inspect or override stats.
            </span>
          </p>

          <div className="flex flex-wrap items-center gap-2">
            {isCrowded ? (
              <Badge
                variant="warning"
                mono
                icon={<WarningIcon size={12} />}
              >
                DamageCrowdingFactor ×{breakdown.damageCrowdingFactor.toFixed(2)} (Multi-Carry Scaled)
              </Badge>
            ) : (
              <Badge variant="success" mono>
                DamageCrowdingFactor ×1.00 (Unthrottled)
              </Badge>
            )}
          </div>

          {isCrowded ? (
            <p className="text-xs text-[var(--status-warning)]">
              On-field damage focus exceeds 3.0; overlapping carries are scaled by{' '}
              <span className="font-mono-num font-semibold">
                ×{breakdown.damageCrowdingFactor.toFixed(3)}
              </span>{' '}
              to prevent overcounting shared field time.
            </p>
          ) : null}
        </div>
      </div>

      {/* 5-Sum Breakdown Cards */}
      <div className="space-y-2.5">
        {/* Sum 1 — Base Strength */}
        <Card variant="subtle" padding="sm">
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                  Sum 1 — Base Strength
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Sum of individual agent Base Strength ratings
                </p>
              </div>
              <span className="font-mono-num text-sm font-bold text-[var(--text-primary)]">
                {formatSignedScore(breakdown.sum1BaseStrength)}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {slotAgents.map((slot, idx) => (
                <div
                  key={`sum1-${slot.id}-${idx}`}
                  className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1.5"
                >
                  <div className="truncate text-xs text-[var(--text-secondary)]">
                    {slot.char?.name ?? slot.id}
                  </div>
                  <div className="font-mono-num text-xs font-semibold text-[var(--text-primary)]">
                    {formatScore(breakdown.sum1ByAgent[idx] ?? 0)}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Sum 2 — Additional Ability Synergy */}
        <Card variant="subtle" padding="sm">
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                  Sum 2 — Additional Ability Synergy
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Rounded to nearest 0.01 across active Additional Abilities
                </p>
              </div>
              <span className="font-mono-num text-sm font-bold text-[var(--accent-primary-text)]">
                {formatSignedScore(breakdown.sum2Synergy)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-1.5">
              {slotAgents.map((slot, idx) => {
                const active = breakdown.sum2Activated[idx] ?? false;
                const rawVal = breakdown.sum2RawByAgent[idx] ?? 0;
                return (
                  <div
                    key={`sum2-${slot.id}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-medium text-[var(--text-primary)]">
                        {slot.char?.name ?? slot.id}
                      </span>
                      <Badge variant={active ? 'success' : 'default'}>
                        {active ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    <span className="font-mono-num shrink-0 font-semibold text-[var(--text-primary)]">
                      {formatSignedScore(rawVal, 3)}
                    </span>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* Sum 3 — Extra & Team Synergy */}
        <Card variant="subtle" padding="sm">
          <CardContent className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                  Sum 3 — Extra &amp; Team Synergy
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Sum 3a (Character Extra) + Sum 3b (Team Synergy, rounded 0.01)
                </p>
              </div>
              <span className="font-mono-num text-sm font-bold text-[var(--accent-primary-text)]">
                {formatSignedScore(breakdown.sum3ExtraSynergy)}
              </span>
            </div>

            {/* Sum 3a */}
            <div className="space-y-1.5 border-t border-[var(--border-default)] pt-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-secondary)]">
                  Sum 3a — Character Extra Synergy
                </span>
                <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                  {formatSignedScore(breakdown.sum3aCharacterExtraSynergy)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {slotAgents.map((slot, idx) => (
                  <div
                    key={`sum3a-${slot.id}-${idx}`}
                    className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1"
                  >
                    <div className="truncate text-xs text-[var(--text-secondary)]">
                      {slot.char?.name ?? slot.id}
                    </div>
                    <div className="font-mono-num text-xs font-semibold text-[var(--text-primary)]">
                      {formatSignedScore(breakdown.sum3aByAgent[idx] ?? 0)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Sum 3b */}
            <div className="space-y-1.5 border-t border-[var(--border-default)] pt-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-secondary)]">
                  Sum 3b — Team Synergy (rounded 0.01)
                </span>
                <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                  {formatSignedScore(breakdown.sum3bTeamSynergy)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {slotAgents.map((slot, idx) => (
                  <div
                    key={`sum3b-${slot.id}-${idx}`}
                    className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1"
                  >
                    <div className="truncate text-xs text-[var(--text-secondary)]">
                      {slot.char?.name ?? slot.id}
                    </div>
                    <div className="font-mono-num text-xs font-semibold text-[var(--text-primary)]">
                      {formatSignedScore(breakdown.sum3bRawByAgent[idx] ?? 0, 3)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Sum 4 — Universal Buff */}
        <Card variant="subtle" padding="sm">
          <CardContent className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                Sum 4 — Universal Buff
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Rounded to nearest 0.01 from active element &amp; stage buffs
              </p>
            </div>
            <span
              className={`font-mono-num text-sm font-bold ${
                breakdown.sum4UniversalBuff > 0
                  ? 'text-[var(--status-success)]'
                  : breakdown.sum4UniversalBuff < 0
                    ? 'text-[var(--status-danger)]'
                    : 'text-[var(--text-secondary)]'
              }`}
            >
              {formatSignedScore(breakdown.sum4UniversalBuff)}
            </span>
          </CardContent>
        </Card>

        {/* Sum 5 — Damage Focus & Field Time Penalties */}
        <Card variant="subtle" padding="sm">
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                  Sum 5 — Damage Focus &amp; Field Time Penalties
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Penalizes Damage Focus &lt; 2.0 or Field Time &gt; 2.4 / &le; 0
                </p>
              </div>
              <span
                className={`font-mono-num text-sm font-bold ${
                  breakdown.sum5Penalties < 0
                    ? 'text-[var(--status-danger)]'
                    : 'text-[var(--status-success)]'
                }`}
              >
                {formatSignedScore(breakdown.sum5Penalties)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                <div className="text-xs text-[var(--text-secondary)]">
                  TotalDamageFocus
                </div>
                <div className="font-mono-num text-xs font-semibold text-[var(--text-primary)]">
                  {formatScore(breakdown.totalDamageFocus)}
                </div>
              </div>
              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                <div className="text-xs text-[var(--text-secondary)]">
                  damageFocusPenalty
                </div>
                <div
                  className={`font-mono-num text-xs font-semibold ${
                    breakdown.damageFocusPenalty < 0
                      ? 'text-[var(--status-danger)]'
                      : 'text-[var(--text-primary)]'
                  }`}
                >
                  {formatSignedScore(breakdown.damageFocusPenalty)}
                </div>
              </div>
              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                <div className="text-xs text-[var(--text-secondary)]">
                  TotalFieldTime
                </div>
                <div className="font-mono-num text-xs font-semibold text-[var(--text-primary)]">
                  {formatScore(breakdown.totalFieldTime)}
                </div>
              </div>
              <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                <div className="text-xs text-[var(--text-secondary)]">
                  fieldTimePenalty
                </div>
                <div
                  className={`font-mono-num text-xs font-semibold ${
                    breakdown.fieldTimePenalty < 0
                      ? 'text-[var(--status-danger)]'
                      : 'text-[var(--text-primary)]'
                  }`}
                >
                  {formatSignedScore(breakdown.fieldTimePenalty)}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Sum 6 — Mindscapes & Signature W-Engines */}
        <Card variant="subtle" padding="sm" data-testid="breakdown-sum-6">
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                  Sum 6 — Mindscapes &amp; Sig W-Engines
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Cumulative M1–M6, Sig W-Engine &amp; Awakened Potential deltas vs baseline
                </p>
              </div>
              <span
                className={`font-mono-num text-sm font-bold ${
                  breakdown.sumInvestment > 0
                    ? 'text-[var(--accent-primary-text)]'
                    : breakdown.sumInvestment < 0
                      ? 'text-[var(--status-danger)]'
                      : 'text-[var(--text-muted)]'
                }`}
              >
                {formatSignedScore(breakdown.sumInvestment)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-1.5 @[440px]:grid-cols-3">
              {slotAgents.map((slot, idx) => {
                const agentDelta = breakdown.sumInvestmentByAgent[idx as 0 | 1 | 2];
                const detail = breakdown.investmentDetailsByAgent?.[idx];
                return (
                  <div
                    key={`sum6-${slot.id}-${idx}`}
                    className="space-y-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-[var(--text-secondary)]">
                        {slot.char?.name ?? slot.id}
                      </span>
                      <span
                        className={`font-mono-num text-xs font-semibold ${
                          agentDelta > 0
                            ? 'text-[var(--accent-primary-text)]'
                            : agentDelta < 0
                              ? 'text-[var(--status-danger)]'
                              : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {formatSignedScore(agentDelta)}
                      </span>
                    </div>
                    {detail ? (
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {detail.summaryLabel}
                      </div>
                    ) : null}
                    {detail && detail.entries.length > 0 ? (
                      <div className="space-y-0.5 border-t border-[var(--border-default)] pt-1">
                        {detail.entries.map((entry) => (
                          <div
                            key={`${slot.id}-${entry.key}`}
                            className="flex items-center justify-between gap-1 text-[11px]"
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
                              {formatSignedScore(entry.delta)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Collapsible Team Combat Stats Inspector */}
      {breakdown.teamStats ? (
        <div
          data-testid="team-combat-stats-inspector"
          className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)]"
        >
          <button
            type="button"
            aria-expanded={statsExpanded}
            onClick={() => setStatsExpanded((prev) => !prev)}
            className="st-touch-adaptive flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-[var(--bg-elevated)]"
          >
            <div className="flex items-center gap-2">
              <span className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                Team Combat Stats Inspector
              </span>
              <Badge variant="default" mono>
                {totalStatsCount} stats
              </Badge>
            </div>
            {statsExpanded ? (
              <ChevronUpIcon size={16} className="text-[var(--text-secondary)]" />
            ) : (
              <ChevronDownIcon size={16} className="text-[var(--text-secondary)]" />
            )}
          </button>

          {statsExpanded ? (
            <div className="space-y-2 border-t border-[var(--border-default)] p-3">
              <SearchInput
                value={statsSearch}
                onChange={setStatsSearch}
                placeholder="Filter teamStats (e.g. Anomaly, Disorder, Stun)..."
                aria-label="Filter team combat stats"
              />

              <div className="max-h-72 overflow-y-auto rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)]">
                {filteredStats.length === 0 ? (
                  <p className="p-3 text-center text-xs text-[var(--text-muted)]">
                    No combat stats match &ldquo;{statsSearch}&rdquo;.
                  </p>
                ) : (
                  <table className="w-full border-collapse text-xs">
                    <tbody>
                      {filteredStats.map(([statKey, statVal]) => (
                        <tr
                          key={statKey}
                          className="border-b border-[var(--border-default)] last:border-b-0"
                        >
                          <th
                            scope="row"
                            className="font-mono-num px-2.5 py-1.5 text-left font-medium text-[var(--text-secondary)] break-all"
                          >
                            {statKey}
                          </th>
                          <td className="font-mono-num px-2.5 py-1.5 text-right font-semibold text-[var(--text-primary)]">
                            {typeof statVal === 'boolean' ? (
                              <Badge
                                variant={statVal ? 'success' : 'default'}
                                mono
                              >
                                {formatStatSnapshotValue(statVal)}
                              </Badge>
                            ) : (
                              formatStatSnapshotValue(statVal)
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
