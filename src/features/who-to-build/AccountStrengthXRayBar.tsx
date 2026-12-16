import { useState } from 'react';
import { Badge, Card, CardContent } from '@/components/ui';
import {
  AttributeIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  SettingsIcon,
  SpecialtyIcon,
} from '@/icons';
import type {
  AccountStrengthCellReadiness,
  AccountStrengthRotationSummary,
  AccountStrengthSummary,
  Attribute,
  Specialty,
} from '@/types';
import type { AccountStrengthFocusTarget } from './whoToBuildHelpers';

export interface AccountStrengthXRayBarProps {
  summary: AccountStrengthSummary;
  focusTarget?: AccountStrengthFocusTarget | null;
  onSelectFocusTarget?: (target: AccountStrengthFocusTarget | null) => void;
  onOpenBenchmark?: () => void;
  isBenchmarkCustomized?: boolean;
}

const PILLAR_TO_SPECIALTY: Record<string, Specialty> = {
  attack: 'Attack',
  anomaly: 'Anomaly',
  rupture: 'Rupture',
  armorer: 'Armorer',
};

const VALID_ELEMENTS = new Set<string>([
  'Physical',
  'Fire',
  'Ice',
  'Electric',
  'Ether',
  'Wind',
  'Lumiflux',
]);

function getScoreTone(score: number): {
  textClass: string;
  barClass: string;
  badgeVariant: 'success' | 'info' | 'warning' | 'danger' | 'accent';
} {
  if (score >= 100) {
    return {
      textClass: 'text-[var(--accent-primary-text)]',
      barClass: 'bg-[var(--accent-primary)]',
      badgeVariant: 'accent',
    };
  }
  if (score >= 85) {
    return {
      textClass: 'text-[var(--status-success)]',
      barClass: 'bg-[var(--status-success)]',
      badgeVariant: 'success',
    };
  }
  if (score >= 60) {
    return {
      textClass: 'text-[var(--text-primary)]',
      barClass: 'bg-[var(--status-info)]',
      badgeVariant: 'info',
    };
  }
  if (score >= 35) {
    return {
      textClass: 'text-[var(--status-warning)]',
      barClass: 'bg-[var(--status-warning)]',
      badgeVariant: 'warning',
    };
  }
  return {
    textClass: 'text-[var(--status-danger)]',
    barClass: 'bg-[var(--status-danger)]',
    badgeVariant: 'danger',
  };
}

function findLowestGapId(
  cells: readonly AccountStrengthCellReadiness[]
): string | null {
  let lowestId: string | null = null;
  let lowestScore = 65;
  for (const cell of cells) {
    if (cell.score < lowestScore) {
      lowestScore = cell.score;
      lowestId = cell.id;
    }
  }
  return lowestId;
}

function groupRotations(
  rotations: readonly AccountStrengthRotationSummary[]
): Array<{ groupLabel: string; items: AccountStrengthRotationSummary[] }> {
  const order: string[] = [];
  const map = new Map<string, AccountStrengthRotationSummary[]>();
  for (const rot of rotations) {
    const key = rot.gauntletGroup ?? 'Evergreen Gauntlet';
    let arr = map.get(key);
    if (!arr) {
      arr = [];
      map.set(key, arr);
      order.push(key);
    }
    arr.push(rot);
  }
  return order.map((groupLabel) => ({
    groupLabel,
    items: map.get(groupLabel) ?? [],
  }));
}

export function AccountStrengthXRayBar({
  summary,
  focusTarget = null,
  onSelectFocusTarget,
  onOpenBenchmark,
  isBenchmarkCustomized = false,
}: AccountStrengthXRayBarProps) {
  const [rotationsExpanded, setRotationsExpanded] = useState(false);

  const overallTone = getScoreTone(summary.overallScore);
  const lowestPillarId = findLowestGapId(summary.pillars);
  const lowestElementId = findLowestGapId(summary.elements);
  const isHighPrecision = summary.gauntletMode === 'highPrecision';
  const rotationGroups = groupRotations(summary.rotations);

  const toggleFocus = (next: AccountStrengthFocusTarget) => {
    if (!onSelectFocusTarget) return;
    if (
      focusTarget &&
      focusTarget.kind === next.kind &&
      focusTarget.id === next.id
    ) {
      onSelectFocusTarget(null);
    } else {
      onSelectFocusTarget(next);
    }
  };

  return (
    <Card
      variant="elevated"
      padding="md"
      className="border-[var(--border-default)] bg-[var(--bg-surface)]"
      data-testid="account-strength-xray"
    >
      <CardContent className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5">
              <div className="text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                Account Strength
              </div>
              <div className="flex items-baseline gap-1.5">
                <span
                  className={`font-mono-num text-2xl font-bold leading-none ${overallTone.textClass}`}
                  data-testid="account-strength-overall"
                >
                  {summary.overallScore.toFixed(1)}
                </span>
                <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                  / 100+
                </span>
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <span>Evergreen Gauntlet Coverage</span>
                {isHighPrecision ? (
                  <Badge variant="info" size="sm">
                    High Precision (2×8)
                  </Badge>
                ) : null}
                {isBenchmarkCustomized ? (
                  <Badge variant="accent" size="sm">
                    Custom Benchmark
                  </Badge>
                ) : null}
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                {summary.slotCount}-matchup balanced test across{' '}
                {summary.rotationCount} rotations · 100 = full M0W0 released roster
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenBenchmark ? (
              <button
                type="button"
                onClick={onOpenBenchmark}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
              >
                <SettingsIcon size={13} />
                <span>Benchmark</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setRotationsExpanded((prev) => !prev)}
              aria-expanded={rotationsExpanded}
              className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <span>Rotations ({summary.rotationCount})</span>
              {rotationsExpanded ? (
                <ChevronUpIcon size={13} />
              ) : (
                <ChevronDownIcon size={13} />
              )}
            </button>
          </div>
        </div>

        {focusTarget ? (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-active)] bg-[color-mix(in_srgb,var(--accent-primary)_8%,var(--bg-elevated))] px-3 py-1.5 text-xs"
            data-testid="xray-focus-banner"
          >
            <span className="text-[var(--text-primary)]">
              <strong className="text-[var(--accent-primary-text)]">
                Focus: {focusTarget.label}
              </strong>{' '}
              — ranking every agent &amp; upgrade (including Support, Defense,
              Stun &amp; Lumiflux) by impact on {focusTarget.label} readiness.
            </span>
            {onSelectFocusTarget ? (
              <button
                type="button"
                onClick={() => onSelectFocusTarget(null)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-active)]"
              >
                <CloseIcon size={11} />
                <span>Clear Focus</span>
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="grid gap-3 md:grid-cols-2">
          {/* Archetype Pillars */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              <span>Archetype Pillars</span>
              <span>Click to rank fixes</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 md:grid-cols-2 xl:grid-cols-4">
              {summary.pillars.map((pillar) => {
                const specialty = PILLAR_TO_SPECIALTY[pillar.id];
                const isSelected =
                  focusTarget?.kind === 'pillar' && focusTarget.id === pillar.id;
                const isGap = lowestPillarId === pillar.id;
                const tone = getScoreTone(pillar.score);
                const clickable = onSelectFocusTarget !== undefined;

                return (
                  <button
                    key={pillar.id}
                    type="button"
                    disabled={!clickable}
                    aria-pressed={isSelected}
                    onClick={() =>
                      toggleFocus({
                        kind: 'pillar',
                        id: pillar.id,
                        label: pillar.label,
                      })
                    }
                    title={`Avg ${pillar.rawAvgStrength.toFixed(2)} vs ${pillar.benchAvgStrength.toFixed(2)} M0W0 bench across ${pillar.slotCount} matchups. Click to rank all agents (including Supports/Stun/Defense) by ${pillar.label} impact.`}
                    className={`group rounded-sm border px-2.5 py-1.5 text-left transition-all ${
                      clickable ? 'cursor-pointer' : 'cursor-default'
                    } ${
                      isSelected
                        ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] ring-1 ring-[var(--border-active)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1 truncate text-xs font-semibold text-[var(--text-primary)]">
                        {specialty ? (
                          <SpecialtyIcon
                            specialty={specialty}
                            size={12}
                            className="shrink-0 text-[var(--text-secondary)]"
                          />
                        ) : null}
                        <span className="truncate">{pillar.label}</span>
                      </span>
                      {isGap ? (
                        <Badge variant="warning" size="sm" className="px-1 py-0 text-[10px]">
                          Gap
                        </Badge>
                      ) : null}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-1">
                      <span className={`font-mono-num text-sm font-bold ${tone.textClass}`}>
                        {pillar.score.toFixed(1)}
                      </span>
                      <span className="font-mono-num text-[10px] text-[var(--text-muted)]">
                        {pillar.rawAvgStrength.toFixed(1)}/{pillar.benchAvgStrength.toFixed(1)}
                      </span>
                    </div>
                    <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                      <div
                        className={`h-full rounded-full transition-all ${tone.barClass}`}
                        style={{ width: `${Math.min(100, Math.max(0, pillar.score))}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Elements */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              <span>Elements (excl. Lumiflux)</span>
              <span>Click to rank fixes</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6 md:grid-cols-3 xl:grid-cols-6">
              {summary.elements.map((el) => {
                const attr = VALID_ELEMENTS.has(el.label)
                  ? (el.label as Attribute)
                  : undefined;
                const isSelected =
                  focusTarget?.kind === 'element' && focusTarget.id === el.id;
                const isGap = lowestElementId === el.id;
                const tone = getScoreTone(el.score);
                const clickable = onSelectFocusTarget !== undefined;

                return (
                  <button
                    key={el.id}
                    type="button"
                    disabled={!clickable}
                    aria-pressed={isSelected}
                    onClick={() =>
                      toggleFocus({
                        kind: 'element',
                        id: el.id,
                        label: el.label,
                      })
                    }
                    title={`Avg ${el.rawAvgStrength.toFixed(2)} vs ${el.benchAvgStrength.toFixed(2)} M0W0 bench across ${el.slotCount} matchups. Click to rank all agents (including Lumiflux & Supports) by ${el.label} impact.`}
                    className={`rounded-sm border px-2 py-1.5 text-left transition-all ${
                      clickable ? 'cursor-pointer' : 'cursor-default'
                    } ${
                      isSelected
                        ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] ring-1 ring-[var(--border-active)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1 truncate text-[11px] font-semibold text-[var(--text-primary)]">
                        {attr ? (
                          <AttributeIcon attribute={attr} size={12} className="shrink-0" />
                        ) : null}
                        <span className="truncate">{el.label}</span>
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-1">
                      <span className={`font-mono-num text-sm font-bold ${tone.textClass}`}>
                        {el.score.toFixed(1)}
                      </span>
                      {isGap ? (
                        <span className="text-[10px] font-semibold text-[var(--status-warning)]">
                          Gap
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                      <div
                        className={`h-full rounded-full transition-all ${tone.barClass}`}
                        style={{ width: `${Math.min(100, Math.max(0, el.score))}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {rotationsExpanded && summary.rotations.length > 0 ? (
          <div className="space-y-3 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5">
            {rotationGroups.map((group) => (
              <div key={group.groupLabel} className="space-y-2">
                <div className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                  {group.groupLabel} ({group.items.length} Disjoint 3-Team Checks)
                </div>
                <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                  {group.items.map((rot) => {
                    const rotTone = getScoreTone(rot.utilityScore);
                    return (
                      <div
                        key={rot.id}
                        className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {rot.name}
                          </span>
                          <span
                            className={`font-mono-num font-bold ${rotTone.textClass}`}
                          >
                            {rot.utilityScore.toFixed(1)}
                          </span>
                        </div>
                        <div
                          className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]"
                          title={rot.slotNames.join(' · ')}
                        >
                          {rot.slotNames.join(' · ')}
                        </div>
                        <div className="font-mono-num mt-0.5 text-[10px] text-[var(--text-muted)]">
                          {rot.sortScore.toFixed(2)} / {rot.benchSortScore.toFixed(2)}{' '}
                          Bench
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
