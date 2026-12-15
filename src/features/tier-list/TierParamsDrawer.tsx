import { useEffect, useMemo, useState, type JSX } from 'react';
import { AdaptiveDrawer, Badge, Button, TierStamp } from '@/components/ui';
import { DEFAULT_TIER_LIST_PARAMS } from '@/data';
import {
  DEFAULT_WHEELCHAIR_PENALTY_TOLERANCE,
  DEFAULT_WHEELCHAIR_PENALTY_WEIGHT,
  resolveEffectiveMetaFlexibilityCurve,
  resolveEffectiveMetaMode,
  resolveEffectiveTopTeamAggregation,
  resolveEffectiveTopTeamMode,
  resolveEffectiveWheelchairPenaltyTolerance,
  resolveEffectiveWheelchairPenaltyWeight,
} from '@/engine';
import { PlusIcon, ResetIcon, TrashIcon, WarningIcon } from '@/icons';
import type {
  MetaFlexibilityCurve,
  TierListBreakpoint,
  TierListParams,
  TopTeamAggregationMode,
  TopTeamSelectionMode,
} from '@/types';
import { MetaThresholdFields } from './MetaThresholdControl';
import {
  sortBreakpointsDescending,
  validateTierListParams,
} from './tierListHelpers';

export interface TierParamsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  params: TierListParams;
  resolvedMetaThreshold?: number;
  autoThresholdsByPercent?: Readonly<Record<string, number>>;
  isCustomized: boolean;
  onApply: (next: TierListParams) => void;
  onReset: () => void;
}

interface BreakpointDraftRow {
  key: string;
  tier: string;
  minScore: string;
}

function toDraftRows(
  breakpoints: readonly TierListBreakpoint[]
): BreakpointDraftRow[] {
  return sortBreakpointsDescending(breakpoints).map((bp, idx) => ({
    key: `${bp.tier}-${idx}`,
    tier: bp.tier,
    minScore: String(bp.minScore),
  }));
}

export function TierParamsDrawer({
  isOpen,
  onClose,
  params,
  resolvedMetaThreshold,
  autoThresholdsByPercent,
  isCustomized,
  onApply,
  onReset,
}: TierParamsDrawerProps): JSX.Element {
  const [metaMode, setMetaMode] = useState<'auto' | 'custom'>(() =>
    resolveEffectiveMetaMode(params)
  );
  const [metaAutoTopPercent, setMetaAutoTopPercent] = useState<number>(
    () =>
      params.metaAutoTopPercent ??
      DEFAULT_TIER_LIST_PARAMS.metaAutoTopPercent ??
      0.01
  );
  const [thresholdStr, setThresholdStr] = useState<string>(() =>
    String(params.metaStrengthThreshold)
  );
  const [weightStr, setWeightStr] = useState<string>(() =>
    String(params.tierScoreStrongerWeight)
  );
  const [topTeamMode, setTopTeamMode] = useState<TopTeamSelectionMode>(() =>
    resolveEffectiveTopTeamMode(params)
  );
  const [topTeamRankStr, setTopTeamRankStr] = useState<string>(() =>
    String(params.topTeamRank ?? DEFAULT_TIER_LIST_PARAMS.topTeamRank ?? 3)
  );
  const [topTeamAggregation, setTopTeamAggregation] =
    useState<TopTeamAggregationMode>(() =>
      resolveEffectiveTopTeamAggregation(params)
    );
  const [metaFlexibilityCurve, setMetaFlexibilityCurve] =
    useState<MetaFlexibilityCurve>(() =>
      resolveEffectiveMetaFlexibilityCurve(params)
    );
  const [wcWeightStr, setWcWeightStr] = useState<string>(() =>
    String(resolveEffectiveWheelchairPenaltyWeight(params))
  );
  const [wcTolStr, setWcTolStr] = useState<string>(() =>
    String(resolveEffectiveWheelchairPenaltyTolerance(params))
  );
  const [topXPctStr, setTopXPctStr] = useState<string>(() =>
    String(Number((params.topXPercentStrongestTeam * 100).toFixed(3)))
  );
  const [breakpointRows, setBreakpointRows] = useState<BreakpointDraftRow[]>(() =>
    toDraftRows(params.breakpoints)
  );

  // Sync draft state whenever drawer opens or params change externally (e.g. Reset)
  useEffect(() => {
    if (!isOpen) return;
    setMetaMode(resolveEffectiveMetaMode(params));
    setMetaAutoTopPercent(
      params.metaAutoTopPercent ??
        DEFAULT_TIER_LIST_PARAMS.metaAutoTopPercent ??
        0.01
    );
    setThresholdStr(String(params.metaStrengthThreshold));
    setWeightStr(String(params.tierScoreStrongerWeight));
    setTopTeamMode(resolveEffectiveTopTeamMode(params));
    setTopTeamRankStr(
      String(params.topTeamRank ?? DEFAULT_TIER_LIST_PARAMS.topTeamRank ?? 3)
    );
    setTopTeamAggregation(resolveEffectiveTopTeamAggregation(params));
    setMetaFlexibilityCurve(resolveEffectiveMetaFlexibilityCurve(params));
    setWcWeightStr(String(resolveEffectiveWheelchairPenaltyWeight(params)));
    setWcTolStr(String(resolveEffectiveWheelchairPenaltyTolerance(params)));
    setTopXPctStr(
      String(Number((params.topXPercentStrongestTeam * 100).toFixed(3)))
    );
    setBreakpointRows(toDraftRows(params.breakpoints));
  }, [isOpen, params]);

  const draftParams = useMemo<TierListParams>(() => {
    const parsedThreshold =
      thresholdStr.trim() === '' ? Number.NaN : Number(thresholdStr);
    const parsedWeight =
      weightStr.trim() === '' ? Number.NaN : Number(weightStr);
    const parsedTopRank =
      topTeamRankStr.trim() === '' ? Number.NaN : Number(topTeamRankStr);
    const parsedTopXPct =
      topXPctStr.trim() === '' ? Number.NaN : Number(topXPctStr);
    const parsedWcWeight =
      wcWeightStr.trim() === '' ? Number.NaN : Number(wcWeightStr);
    const parsedWcTol =
      wcTolStr.trim() === '' ? Number.NaN : Number(wcTolStr);

    return {
      metaStrengthThreshold: parsedThreshold,
      metaThresholdMode: metaMode,
      metaAutoTopPercent,
      tierScoreStrongerWeight: parsedWeight,
      topTeamMode,
      topTeamRank: parsedTopRank,
      topTeamAggregation,
      metaFlexibilityCurve,
      wheelchairPenaltyWeight: parsedWcWeight,
      wheelchairPenaltyTolerance: parsedWcTol,
      topXPercentStrongestTeam: Number.isFinite(parsedTopXPct)
        ? parsedTopXPct / 100
        : Number.NaN,
      onlyIncludeBuilt: params.onlyIncludeBuilt,
      onlyIncludeReleased: params.onlyIncludeReleased,
      breakpoints: breakpointRows.map((row) => ({
        tier: row.tier,
        minScore: row.minScore.trim() === '' ? Number.NaN : Number(row.minScore),
      })),
    };
  }, [
    metaMode,
    metaAutoTopPercent,
    thresholdStr,
    weightStr,
    topTeamMode,
    topTeamRankStr,
    topTeamAggregation,
    metaFlexibilityCurve,
    wcWeightStr,
    wcTolStr,
    topXPctStr,
    breakpointRows,
    params.onlyIncludeBuilt,
    params.onlyIncludeReleased,
  ]);

  const validation = useMemo(
    () => validateTierListParams(draftParams),
    [draftParams]
  );

  const clampedWeight = Number.isFinite(draftParams.tierScoreStrongerWeight)
    ? Math.max(0, Math.min(1, draftParams.tierScoreStrongerWeight))
    : DEFAULT_TIER_LIST_PARAMS.tierScoreStrongerWeight;

  const clampedWcWeight = Number.isFinite(draftParams.wheelchairPenaltyWeight)
    ? Math.max(0, Math.min(1, draftParams.wheelchairPenaltyWeight!))
    : DEFAULT_WHEELCHAIR_PENALTY_WEIGHT;

  const strongerPct = Math.round(clampedWeight * 100);
  const weakerPct = 100 - strongerPct;

  const handleSortBreakpoints = () => {
    const parsed: TierListBreakpoint[] = breakpointRows.map((r) => ({
      tier: r.tier,
      minScore: Number.isFinite(Number(r.minScore)) ? Number(r.minScore) : 0,
    }));
    setBreakpointRows(toDraftRows(parsed));
  };

  const handleAddBreakpoint = () => {
    setBreakpointRows((prev) => [
      ...prev,
      {
        key: `custom-${Date.now()}-${prev.length}`,
        tier: `Tier ${prev.length + 1}`,
        minScore: '0.5',
      },
    ]);
  };

  const handleRemoveBreakpoint = (idx: number) => {
    setBreakpointRows((prev) =>
      prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)
    );
  };

  const handleApply = () => {
    if (!validation.valid) return;
    onApply(validation.normalized);
    onClose();
  };

  const handleReset = () => {
    onReset();
    setMetaMode(DEFAULT_TIER_LIST_PARAMS.metaThresholdMode ?? 'auto');
    setMetaAutoTopPercent(DEFAULT_TIER_LIST_PARAMS.metaAutoTopPercent ?? 0.01);
    setThresholdStr(String(DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold));
    setWeightStr(String(DEFAULT_TIER_LIST_PARAMS.tierScoreStrongerWeight));
    setTopTeamMode(DEFAULT_TIER_LIST_PARAMS.topTeamMode ?? 'rank');
    setTopTeamRankStr(String(DEFAULT_TIER_LIST_PARAMS.topTeamRank ?? 3));
    setTopTeamAggregation(
      DEFAULT_TIER_LIST_PARAMS.topTeamAggregation ?? 'mean'
    );
    setMetaFlexibilityCurve(
      DEFAULT_TIER_LIST_PARAMS.metaFlexibilityCurve ?? 'sqrt'
    );
    setWcWeightStr(
      String(
        DEFAULT_TIER_LIST_PARAMS.wheelchairPenaltyWeight ??
          DEFAULT_WHEELCHAIR_PENALTY_WEIGHT
      )
    );
    setWcTolStr(
      String(
        DEFAULT_TIER_LIST_PARAMS.wheelchairPenaltyTolerance ??
          DEFAULT_WHEELCHAIR_PENALTY_TOLERANCE
      )
    );
    setTopXPctStr(
      String(
        Number((DEFAULT_TIER_LIST_PARAMS.topXPercentStrongestTeam * 100).toFixed(3))
      )
    );
    setBreakpointRows(toDraftRows(DEFAULT_TIER_LIST_PARAMS.breakpoints));
  };

  return (
    <AdaptiveDrawer
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title="Customize Weights & Breakpoints"
      subtitle="Tune meta threshold, flexibility curve, Tier Score weighting, Top N team aggregation, and tier cutoffs"
      headerExtra={
        isCustomized ? (
          <Badge variant="accent" dot>
            Customized
          </Badge>
        ) : null
      }
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button
            variant="danger"
            size="sm"
            onClick={handleReset}
            leftIcon={<ResetIcon size={14} />}
          >
            Reset to Defaults
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!validation.valid}
              onClick={handleApply}
            >
              Apply Weights &amp; Breakpoints
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        {!validation.valid ? (
          <div
            role="alert"
            className="rounded-sm border border-[color-mix(in_srgb,var(--status-danger)_50%,transparent)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] p-3 text-xs text-[var(--status-danger)]"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <WarningIcon size={15} />
              <span>Fix parameter validation errors before applying:</span>
            </div>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
              {validation.errors.map((err, idx) => (
                <li key={idx}>{err}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* 1. Meta Team Strength Threshold */}
        <section className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
          <MetaThresholdFields
            inputId="tier-meta-threshold"
            mode={metaMode}
            autoTopPercent={metaAutoTopPercent}
            customThresholdStr={thresholdStr}
            resolvedMetaThreshold={resolvedMetaThreshold}
            autoThresholdsByPercent={autoThresholdsByPercent}
            onModeChange={setMetaMode}
            onAutoTopPercentChange={setMetaAutoTopPercent}
            onCustomThresholdChange={setThresholdStr}
          />

          <div className="mt-3.5 space-y-2 border-t border-[var(--border-default)] pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                Meta Flexibility Curve
              </span>
              <span className="font-mono-num text-xs text-[var(--text-muted)]">
                Default: Square Root (√)
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Applies diminishing returns to raw Meta Teams count (
              <code className="font-mono-num">√(meta / maxMeta)</code>) so
              strong carries aren&apos;t overly penalized against ultra-flexible
              supports.
            </p>
            <div
              role="radiogroup"
              aria-label="Meta flexibility normalization curve"
              className="grid grid-cols-2 gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-1"
            >
              {(
                [
                  { curve: 'sqrt', label: 'Square Root (√)' },
                  { curve: 'linear', label: 'Linear (Raw Ratio)' },
                ] as const
              ).map(({ curve, label }) => {
                const active = metaFlexibilityCurve === curve;
                return (
                  <button
                    key={curve}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setMetaFlexibilityCurve(curve)}
                    className={[
                      'st-touch-adaptive rounded-sm px-2.5 py-1.5 text-xs font-semibold transition-colors',
                      active
                        ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)] shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 2. Tier Score Weight */}
        <section className="space-y-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="tier-stronger-weight"
              className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]"
            >
              Tier Score Weight (Stronger Metric)
            </label>
            <span className="font-mono-num text-xs text-[var(--text-muted)]">
              Default: {DEFAULT_TIER_LIST_PARAMS.tierScoreStrongerWeight}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Blends normalized Meta Teams flexibility and Representative Team
            strength. Higher weight favors whichever metric is stronger for an
            agent.
          </p>

          <div className="flex items-center gap-3">
            <input
              aria-label="Tier score stronger weight slider"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={clampedWeight}
              onChange={(e) => setWeightStr(e.target.value)}
              className="h-2 min-w-0 flex-1 accent-[var(--accent-primary)]"
            />
            <input
              id="tier-stronger-weight"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={weightStr}
              onChange={(e) => setWeightStr(e.target.value)}
              className="st-touch-adaptive font-mono-num w-24 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
            <span className="text-[var(--text-secondary)]">
              Stronger Metric:{' '}
              <strong className="font-mono-num text-[var(--accent-primary-text)]">
                {strongerPct}%
              </strong>
            </span>
            <span className="text-[var(--text-secondary)]">
              Weaker Metric:{' '}
              <strong className="font-mono-num text-[var(--text-primary)]">
                {weakerPct}%
              </strong>
            </span>
          </div>
        </section>

        {/* 3. Representative Strongest Team (Top N Rank / Top X% Percentile + Aggregation) */}
        <section className="space-y-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={
                topTeamMode === 'rank' ? 'tier-topx-rank' : 'tier-topx-percent'
              }
              className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]"
            >
              Representative Strongest Team
            </label>
            <span className="font-mono-num text-xs text-[var(--text-muted)]">
              Default: Top {DEFAULT_TIER_LIST_PARAMS.topTeamRank ?? 3} Avg
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label="Representative team selection mode"
            className="grid grid-cols-2 gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-1"
          >
            {(
              [
                { mode: 'rank', label: 'Top N Rank' },
                { mode: 'percent', label: 'Top X% Percentile' },
              ] as const
            ).map(({ mode, label }) => {
              const active = topTeamMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setTopTeamMode(mode)}
                  className={[
                    'st-touch-adaptive rounded-sm px-2.5 py-1.5 text-xs font-semibold transition-colors',
                    active
                      ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  ].join(' ')}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {topTeamMode === 'rank' ? (
            <>
              <p className="text-xs text-[var(--text-secondary)]">
                Evaluates each agent&apos;s top{' '}
                <strong className="text-[var(--text-primary)]">N teams</strong>{' '}
                (<code className="font-mono-num">#1</code> = absolute peak
                single team; <code className="font-mono-num">Top 3 Avg</code> =
                default blend of peak ceiling &amp; consistency).
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex items-center">
                  <span className="pointer-events-none absolute left-2.5 text-xs font-semibold text-[var(--text-muted)]">
                    #
                  </span>
                  <input
                    id="tier-topx-rank"
                    type="number"
                    min={1}
                    max={100}
                    step={1}
                    value={topTeamRankStr}
                    onChange={(e) => setTopTeamRankStr(e.target.value)}
                    className="st-touch-adaptive font-mono-num w-24 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1.5 pr-3 pl-6 text-sm font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 3, 5, 10].map((rank) => {
                    const active = Number(topTeamRankStr) === rank;
                    return (
                      <button
                        key={rank}
                        type="button"
                        onClick={() => setTopTeamRankStr(String(rank))}
                        className={[
                          'st-touch-adaptive font-mono-num rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors',
                          active
                            ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                        ].join(' ')}
                      >
                        {rank === 1 ? 'Peak (#1)' : `Top ${rank}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <>
              <p className="text-xs text-[var(--text-secondary)]">
                Evaluates teams up to rank{' '}
                <code className="font-mono-num">round(N_teams × X%)</code> for
                each agent (0% = absolute peak single team; 0.5% = legacy
                percentile).
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex items-center">
                  <input
                    id="tier-topx-percent"
                    type="number"
                    min={0}
                    max={100}
                    step={0.1}
                    value={topXPctStr}
                    onChange={(e) => setTopXPctStr(e.target.value)}
                    className="st-touch-adaptive font-mono-num w-28 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1.5 pr-7 pl-3 text-sm font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                  />
                  <span className="pointer-events-none absolute right-2.5 text-xs font-semibold text-[var(--text-muted)]">
                    %
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[0, 0.1, 0.5, 1, 2, 5].map((pct) => {
                    const active = Math.abs(Number(topXPctStr) - pct) < 1e-6;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setTopXPctStr(String(pct))}
                        className={[
                          'st-touch-adaptive font-mono-num rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors',
                          active
                            ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                        ].join(' ')}
                      >
                        {pct === 0 ? 'Peak (0%)' : `${pct}%`}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* Aggregation mode across top teams */}
          <div className="space-y-1.5 border-t border-[var(--border-default)] pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Top-Team Aggregation
              </span>
              <span className="font-mono-num text-xs text-[var(--text-muted)]">
                Default: Mean
              </span>
            </div>
            <div
              role="radiogroup"
              aria-label="Top team aggregation mode"
              className="grid grid-cols-3 gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-1"
            >
              {(
                [
                  { mode: 'mean', label: 'Top N Mean' },
                  { mode: 'weightedMean', label: 'Weighted Mean' },
                  { mode: 'nth', label: 'Exact #N' },
                ] as const
              ).map(({ mode, label }) => {
                const active = topTeamAggregation === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setTopTeamAggregation(mode)}
                    className={[
                      'st-touch-adaptive rounded-sm px-2 py-1.5 text-xs font-semibold transition-colors',
                      active
                        ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)] shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 4. Wheelchair Penalty (BiS-Gap Discount) */}
        <section className="space-y-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="tier-wheelchair-weight"
              className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]"
            >
              Wheelchair Penalty (BiS-Gap Discount)
            </label>
            <span className="font-mono-num text-xs text-[var(--text-muted)]">
              Default: {DEFAULT_WHEELCHAIR_PENALTY_WEIGHT} weight /{' '}
              {DEFAULT_WHEELCHAIR_PENALTY_TOLERANCE} tol
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Discounts Tier List credit when a team trails the other two
            teammates&apos; best-in-slot 3rd partner by more than the sidegrade
            tolerance. Raw team strengths in Teams &amp; Endgame are unaffected.
          </p>

          <div className="flex items-center gap-3">
            <input
              aria-label="Wheelchair penalty weight slider"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={clampedWcWeight}
              onChange={(e) => setWcWeightStr(e.target.value)}
              className="h-2 min-w-0 flex-1 accent-[var(--accent-primary)]"
            />
            <input
              id="tier-wheelchair-weight"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={wcWeightStr}
              onChange={(e) => setWcWeightStr(e.target.value)}
              className="st-touch-adaptive font-mono-num w-24 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {[0, 0.15, 0.25, 0.35, 0.5].map((wVal) => {
                const active = Math.abs(Number(wcWeightStr) - wVal) < 1e-6;
                return (
                  <button
                    key={wVal}
                    type="button"
                    onClick={() => setWcWeightStr(String(wVal))}
                    className={[
                      'st-touch-adaptive font-mono-num rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors',
                      active
                        ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    {wVal === 0 ? 'Off (0)' : String(wVal)}
                  </button>
                );
              })}
            </div>

            <label
              htmlFor="tier-wheelchair-tolerance"
              className="flex items-center gap-2 text-xs text-[var(--text-secondary)]"
            >
              <span>Sidegrade Tol:</span>
              <input
                id="tier-wheelchair-tolerance"
                type="number"
                min={0}
                max={3}
                step={0.25}
                value={wcTolStr}
                onChange={(e) => setWcTolStr(e.target.value)}
                className="st-touch-adaptive font-mono-num w-20 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-sm font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
              />
            </label>
          </div>
        </section>

        {/* 5. Tier Breakpoints */}
        <section className="space-y-3 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                Tier Breakpoints (Min Tier Score)
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Agents receive the highest tier whose min score is ≤ their Tier
                Score (0.00–1.00).
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={handleSortBreakpoints}
              >
                Sort
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<PlusIcon size={13} />}
                onClick={handleAddBreakpoint}
              >
                Add Tier
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            {breakpointRows.map((row, idx) => {
              const tierErr = validation.fieldErrors[`breakpoint.${idx}.tier`];
              const scoreErr =
                validation.fieldErrors[`breakpoint.${idx}.minScore`];
              return (
                <div
                  key={row.key}
                  className="flex flex-wrap items-center gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2"
                >
                  <TierStamp tier={row.tier || 'Tier 4'} size="sm" />
                  <input
                    type="text"
                    aria-label={`Breakpoint ${idx + 1} tier name`}
                    value={row.tier}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBreakpointRows((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, tier: val } : item
                        )
                      );
                    }}
                    className={[
                      'st-touch-adaptive min-w-0 flex-1 rounded-sm border bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] focus:outline-none',
                      tierErr
                        ? 'border-[var(--status-danger)]'
                        : 'border-[var(--border-default)] focus:border-[var(--border-active)]',
                    ].join(' ')}
                  />
                  <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <span>Min ≥</span>
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.01}
                      aria-label={`Breakpoint ${row.tier || idx + 1} minimum score`}
                      value={row.minScore}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBreakpointRows((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, minScore: val } : item
                          )
                        );
                      }}
                      className={[
                        'st-touch-adaptive font-mono-num w-20 rounded-sm border bg-[var(--bg-elevated)] px-2 py-1 text-xs font-semibold text-[var(--text-primary)] focus:outline-none',
                        scoreErr
                          ? 'border-[var(--status-danger)]'
                          : 'border-[var(--border-default)] focus:border-[var(--border-active)]',
                      ].join(' ')}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={breakpointRows.length <= 1}
                    onClick={() => handleRemoveBreakpoint(idx)}
                    aria-label={`Remove breakpoint ${row.tier || idx + 1}`}
                    className="st-touch-adaptive-icon inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-sm border border-transparent text-[var(--text-muted)] hover:border-[var(--border-default)] hover:text-[var(--status-danger)] disabled:opacity-35"
                  >
                    <TrashIcon size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </AdaptiveDrawer>
  );
}
