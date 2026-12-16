import { useMemo, useState, type JSX, type ReactNode } from 'react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  SearchInput,
  SegmentedControl,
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
} from '@/icons';
import type {
  AgentInvestment,
  Character,
  MindscapeLevel,
  PotentialLevel,
  ResolvedAgentInvestment,
  WEnginePhase,
} from '@/types';
import {
  buildDefaultWhatIfInvestment,
  estimateWhatIfBundleExpectedPulls,
  filterWhatIfPoolCharacters,
  formatAgentInvestmentShort,
  getCharacterSigWEngineName,
  type WhatIfPoolFilter,
  type WhatIfPresetPick,
} from './whoToBuildHelpers';

const MINDSCAPE_LEVELS: readonly MindscapeLevel[] = [0, 1, 2, 3, 4, 5, 6];
const POTENTIAL_LEVELS: readonly PotentialLevel[] = [0, 1, 2, 3, 4, 5, 6];

export interface WhatIfBundlePanelProps {
  title?: string;
  description?: string;
  emptyTrayHint?: ReactNode;
  cardTestId?: string;
  expectedPullsTestId?: string;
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
  topPicks?: readonly WhatIfPresetPick[];
  onOpenCharacterDetail: (characterId: string) => void;
  children?: ReactNode;
}

export function WhatIfBundlePanel({
  title = 'What-If Pull Simulator',
  description = 'Combine unbuilt Pulls and Built agent upgrades with inline M0–M6, P0–P6 & W0–W5 targets to preview combined impact.',
  emptyTrayHint,
  cardTestId,
  expectedPullsTestId = 'what-if-expected-pulls',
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
  topPicks = [],
  onOpenCharacterDetail,
  children,
}: WhatIfBundlePanelProps): JSX.Element {
  const [poolSearch, setPoolSearch] = useState<string>('');
  const [poolFilter, setPoolFilter] = useState<WhatIfPoolFilter>('unbuilt');
  const [poolExpanded, setPoolExpanded] = useState<boolean>(false);

  const isPoolVisible = poolExpanded || poolSearch.trim().length > 0;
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

  const normalizedTopPicks = useMemo(() => {
    const seen = new Set<string>();
    const list: WhatIfPresetPick[] = [];
    for (const pick of topPicks) {
      if (seen.has(pick.characterId)) continue;
      if (!charactersById.has(pick.characterId)) continue;
      seen.add(pick.characterId);
      list.push(pick);
      if (list.length >= 2) break;
    }
    return list;
  }, [topPicks, charactersById]);

  const topPicksTitle = useMemo(() => {
    if (normalizedTopPicks.length < 2) return undefined;
    return normalizedTopPicks
      .map((pick) => {
        const name = charactersById.get(pick.characterId)?.name ?? pick.characterId;
        return pick.label ? `${name} (${pick.label})` : name;
      })
      .join(' + ');
  }, [normalizedTopPicks, charactersById]);

  const handleApplyTopPicks = () => {
    if (normalizedTopPicks.length === 0) return;
    const ids = normalizedTopPicks.map((p) => p.characterId);
    const presetMap: Record<string, AgentInvestment> = {};
    for (const pick of normalizedTopPicks) {
      if (pick.investment) {
        presetMap[pick.characterId] = { ...pick.investment };
      }
    }
    onSetCandidates(
      ids,
      Object.keys(presetMap).length > 0 ? presetMap : undefined
    );
  };

  return (
    <Card hazardAccent className="h-fit" data-testid={cardTestId}>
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
          <CardTitle>{title}</CardTitle>
        </div>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          {description}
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
                  data-testid={expectedPullsTestId}
                  title={`${bundlePullEstimate.characterPullUnits} agent copy (~93.5 pulls ea) + ${bundlePullEstimate.wEnginePullUnits} Sig W-Engine (~62.4 pulls ea)`}
                >
                  Est. ~{Math.round(bundlePullEstimate.totalExpectedPulls)} pulls
                </Badge>
              ) : null}
            </div>
            {selectedIds.length === 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {normalizedTopPicks.length >= 2 ? (
                  <Button
                    variant="outline"
                    size="sm"
                    data-testid="what-if-try-top-picks"
                    title={
                      topPicksTitle
                        ? `Simulate top 2 ranked picks: ${topPicksTitle}`
                        : undefined
                    }
                    onClick={handleApplyTopPicks}
                  >
                    Try Top 2 Picks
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
              {emptyTrayHint ?? (
                <>
                  Pick unbuilt agents or Built Upgrades below (or click{' '}
                  <strong>+ Sim</strong> on any card below) to test new Pulls
                  (e.g. M0W1) alongside vertical Mindscape / W0–W5 Overclock
                  investments.
                </>
              )}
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
              more agent to preview multi-Pull combos.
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

        {children}
      </CardContent>
    </Card>
  );
}
