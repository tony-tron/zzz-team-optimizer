import { useEffect, useMemo, useState, type JSX } from 'react';
import {
  AttributeBadge,
  Badge,
  Button,
  Card,
  CardContent,
  SegmentedControl,
  SpecialtyBadge,
} from '@/components/ui';
import { useOptimizer } from '@/context';
import { CANONICAL_ROTATIONS } from '@/data';
import { getEffectiveAgentInvestment } from '@/engine';
import {
  AttributeIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  PlusIcon,
  ResetIcon,
  SparklesIcon,
  TeamsIcon,
} from '@/icons';
import { useMergedCharacters, useUserProfile } from '@/state';
import type {
  AgentInvestment,
  Character,
  DistinctTeamsCombination,
  DistinctTeamsRequest,
  EndgamePreset,
  EndgameWhoToBuildResult,
  MindscapeLevel,
} from '@/types';
import {
  buildDefaultWhatIfInvestment,
  formatAgentInvestmentShort,
  formatPullUpgradeBadgeLabel,
  getCharacterSigWEngineName,
  mergeAndSortEndgamePullOptions,
  type EndgamePullSortBy,
  type PullAdvisorScope,
} from './whoToBuildHelpers';

const MINDSCAPE_LEVELS: readonly MindscapeLevel[] = [0, 1, 2, 3, 4, 5, 6];

export interface EndgameWhoToBuildPanelProps {
  selectedWhatIfIds: string[];
  whatIfInvestments?: Readonly<Record<string, AgentInvestment>>;
  onToggleWhatIf: (
    characterId: string,
    presetInvestment?: Required<AgentInvestment>
  ) => void;
  onUpdateWhatIfInvestment?: (
    characterId: string,
    patch: Partial<AgentInvestment>
  ) => void;
  onClearWhatIf: () => void;
  includeUnreleased: boolean;
  onToggleIncludeUnreleased: (val: boolean) => void;
}

function buildRequestFromPreset(preset: EndgamePreset): DistinctTeamsRequest {
  return {
    slots: preset.slots,
    buffOptions: preset.buffOptions,
    allowDuplicateBuffOptions: preset.allowDuplicateBuffOptions,
    onlyIncludeBuilt: true,
    onlyIncludeReleased: false,
    maxOptions: 1,
  };
}

function formatSignedDelta(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '' : '±';
  return `${sign}${value.toFixed(2)}`;
}

function LineupSlotChips({
  combination,
  highlightCandidateId,
  charactersById,
  onJumpTeam,
}: {
  combination: DistinctTeamsCombination;
  highlightCandidateId?: string;
  charactersById: ReturnType<typeof useMergedCharacters>['charactersById'];
  onJumpTeam: (ids: string[]) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {combination.assignments.map((assign) => (
        <div
          key={assign.slotId}
          className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-semibold text-[var(--text-primary)]">
              {assign.slotName}
            </span>
            <span className="font-mono-num shrink-0 font-bold text-[var(--accent-primary-text)]">
              {assign.effectiveStrength.toFixed(2)}
            </span>
          </div>
          {assign.chosenBuffOptionName ? (
            <div className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
              Buff: {assign.chosenBuffOptionName}
            </div>
          ) : null}
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            {assign.characterIds.map((cid) => {
              const name = charactersById.get(cid)?.name ?? cid;
              const isNew = highlightCandidateId === cid;
              return (
                <span
                  key={cid}
                  className={[
                    'rounded-sm px-1.5 py-0.5 text-[11px] font-medium',
                    isNew
                      ? 'border border-[var(--border-active)] bg-[var(--accent-primary-soft)] font-bold text-[var(--accent-primary-text)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
                  ].join(' ')}
                >
                  {name}
                </span>
              );
            })}
            <button
              type="button"
              onClick={() => onJumpTeam([...assign.characterIds])}
              title="Inspect squad in Teams Explorer"
              className="ml-auto inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--accent-primary-text)] hover:underline"
            >
              <TeamsIcon size={11} />
              <span>Teams</span>
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function EndgameWhoToBuildPanel({
  selectedWhatIfIds,
  whatIfInvestments,
  onToggleWhatIf,
  onUpdateWhatIfInvestment,
  onClearWhatIf,
  includeUnreleased,
  onToggleIncludeUnreleased,
}: EndgameWhoToBuildPanelProps): JSX.Element {
  const {
    ready,
    engineRevision,
    computeEndgameWhoToBuild,
    openCharacterDetail,
    jumpToTeamsWithCharacters,
  } = useOptimizer();
  const { characters, charactersById } = useMergedCharacters();
  const {
    builtIdSet,
    toggleBuilt,
    investments,
    applyInvestments,
    setAgentInvestment,
    setApplyInvestments,
    customEndgamePresets,
  } = useUserProfile();

  const availablePresets = useMemo<EndgamePreset[]>(() => {
    const activeCanonical = CANONICAL_ROTATIONS.rotations.filter(
      (r) => r.active
    );
    const baseList =
      activeCanonical.length > 0
        ? activeCanonical
        : CANONICAL_ROTATIONS.rotations.slice(0, 3);
    const seen = new Set(baseList.map((p) => p.id));
    const merged = [...baseList];
    for (const custom of customEndgamePresets) {
      if (!seen.has(custom.id)) {
        merged.push(custom);
        seen.add(custom.id);
      }
    }
    return merged;
  }, [customEndgamePresets]);

  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    () => availablePresets[0]?.id ?? ''
  );
  const activePreset = useMemo(
    () =>
      availablePresets.find((p) => p.id === selectedPresetId) ??
      availablePresets[0],
    [availablePresets, selectedPresetId]
  );

  const [pullScope, setPullScope] = useState<PullAdvisorScope>('all');
  const [sortBy, setSortBy] = useState<EndgamePullSortBy>('deltaSortScore');
  const [includeTwoPullM2, setIncludeTwoPullM2] = useState<boolean>(true);

  const [result, setResult] = useState<EndgameWhoToBuildResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedDiffId, setExpandedDiffId] = useState<string | null>(null);

  const activeWhatIfInvestments = useMemo<
    Record<string, AgentInvestment> | undefined
  >(() => {
    if (selectedWhatIfIds.length === 0) return undefined;
    const out: Record<string, AgentInvestment> = {};
    for (const cid of selectedWhatIfIds) {
      const char = charactersById.get(cid);
      if (!char) continue;
      const override = whatIfInvestments?.[cid];
      if (override) {
        out[cid] = { ...override };
      } else if (builtIdSet.has(cid)) {
        out[cid] = buildDefaultWhatIfInvestment(
          char,
          builtIdSet,
          investments,
          applyInvestments
        );
      }
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }, [
    selectedWhatIfIds,
    whatIfInvestments,
    charactersById,
    builtIdSet,
    investments,
    applyInvestments,
  ]);

  useEffect(() => {
    if (!ready || !activePreset) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    computeEndgameWhoToBuild({
      presetId: activePreset.id,
      presetName: activePreset.name,
      request: buildRequestFromPreset(activePreset),
      whatIfCandidateIds:
        selectedWhatIfIds.length > 0 ? selectedWhatIfIds : undefined,
      whatIfInvestments: activeWhatIfInvestments,
      includeUnreleased,
      includeVerticalUpgrades: true,
    })
      .then((res) => {
        if (!cancelled) {
          setResult(res);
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
  }, [
    ready,
    engineRevision,
    activePreset,
    selectedWhatIfIds,
    activeWhatIfInvestments,
    includeUnreleased,
    computeEndgameWhoToBuild,
  ]);

  const unifiedOptions = useMemo(
    () =>
      mergeAndSortEndgamePullOptions(
        result?.recommendations ?? [],
        result?.verticalRecommendations,
        charactersById,
        {
          scope: pullScope,
          sortBy,
          includeTwoPullM2,
        }
      ),
    [
      result?.recommendations,
      result?.verticalRecommendations,
      charactersById,
      pullScope,
      sortBy,
      includeTwoPullM2,
    ]
  );

  const testedCount =
    (result?.recommendations.length ?? 0) +
    (result?.verticalRecommendations?.length ?? 0);

  const resolveSimInvestment = (char: Character): Required<AgentInvestment> => {
    const fallback = buildDefaultWhatIfInvestment(
      char,
      builtIdSet,
      investments,
      applyInvestments
    );
    const override = whatIfInvestments?.[char.id];
    if (!override) return fallback;
    return {
      mindscape: override.mindscape ?? fallback.mindscape,
      hasSigWEngine: override.hasSigWEngine ?? fallback.hasSigWEngine,
    };
  };

  const handleApplyUpgrade = (
    characterId: string,
    toInvestment: Required<AgentInvestment>
  ) => {
    setAgentInvestment(characterId, toInvestment);
    if (!applyInvestments) {
      setApplyInvestments(true);
    }
  };

  return (
    <div className="space-y-4" data-testid="endgame-who-to-build-panel">
      {/* Rotation Selector, Holistic Filters & Baseline Readout */}
      <Card variant="default" padding="md">
        <CardContent className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex-1 space-y-1">
              <label
                htmlFor="wtb-endgame-preset-select"
                className="font-display block text-xs font-bold tracking-wider text-[var(--text-secondary)]"
              >
                Target Endgame Rotation
              </label>
              <select
                id="wtb-endgame-preset-select"
                value={activePreset?.id ?? ''}
                onChange={(e) => {
                  setSelectedPresetId(e.target.value);
                  setExpandedDiffId(null);
                }}
                className="st-touch-adaptive min-h-[40px] w-full rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm font-medium text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none sm:max-w-md"
              >
                {availablePresets.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name} ({preset.teamCount}-team)
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={includeUnreleased}
                onClick={() => onToggleIncludeUnreleased(!includeUnreleased)}
                className={[
                  'st-touch-adaptive min-h-[36px] rounded-sm border px-3 py-1.5 text-xs font-semibold transition-colors',
                  includeUnreleased
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                {includeUnreleased ? 'Including Unreleased' : 'Released Only'}
              </button>

              <Badge variant={loading ? 'info' : 'default'} mono>
                {loading
                  ? 'Simulating...'
                  : result
                    ? `${testedCount} options · ${result.computeTimeMs.toFixed(0)} ms`
                    : 'Ready'}
              </Badge>
            </div>
          </div>

          {/* Unified Horizontal + Vertical Filter & Sort Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl<PullAdvisorScope>
                ariaLabel="Endgame pull scope filter"
                size="sm"
                value={pullScope}
                onChange={setPullScope}
                options={[
                  { value: 'all', label: 'All Pulls' },
                  { value: 'horizontal', label: 'New Agents' },
                  { value: 'vertical', label: 'Vertical Upgrades' },
                ]}
              />

              <button
                type="button"
                aria-pressed={includeTwoPullM2}
                onClick={() => setIncludeTwoPullM2((v) => !v)}
                className={[
                  'st-touch-adaptive inline-flex min-h-[34px] items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors',
                  includeTwoPullM2
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                <CheckIcon size={12} />
                <span>Include 2-Pull M2</span>
              </button>
            </div>

            <SegmentedControl<EndgamePullSortBy>
              ariaLabel="Endgame pull sort metric"
              size="sm"
              value={sortBy}
              onChange={setSortBy}
              options={[
                { value: 'deltaSortScore', label: 'Δ Endgame Score' },
                { value: 'deltaSortScorePerPull', label: 'Δ / Pull' },
              ]}
            />
          </div>

          {error ? (
            <div className="rounded-sm border border-[var(--status-danger)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] px-3 py-2 text-xs text-[var(--status-danger)]">
              {error}
            </div>
          ) : null}

          {/* Baseline Banner */}
          {activePreset ? (
            <div className="space-y-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant="default" size="sm">
                    Current Built Baseline
                  </Badge>
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {activePreset.name}
                  </span>
                </div>
                {result?.baselineCombination ? (
                  <div className="flex flex-wrap items-center gap-3 font-mono-num text-xs">
                    <span className="text-[var(--text-secondary)]">
                      Score:{' '}
                      <strong className="text-[var(--accent-primary-text)]">
                        {result.baselineCombination.sortScore.toFixed(2)}
                      </strong>
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      Total:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {result.baselineCombination.totalStrength.toFixed(2)}
                      </strong>
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      Min Stage:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {result.baselineCombination.minStrength.toFixed(2)}
                      </strong>
                    </span>
                  </div>
                ) : (
                  <span className="text-xs font-medium text-[var(--status-warning)]">
                    No full {activePreset.teamCount}-team clear yet — showing
                    pulls &amp; upgrades that unlock or strengthen a clear
                  </span>
                )}
              </div>

              {result?.baselineCombination ? (
                <LineupSlotChips
                  combination={result.baselineCombination}
                  charactersById={charactersById}
                  onJumpTeam={jumpToTeamsWithCharacters}
                />
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Multi-Agent Investment-Aware What-If Pull Simulation for Endgame */}
      <Card
        variant="elevated"
        padding="md"
        data-testid="endgame-what-if-panel"
      >
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SparklesIcon
                size={15}
                className="text-[var(--accent-primary-text)]"
              />
              <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
                Endgame What-If Pull Simulation
              </h3>
              <Badge variant="accent" mono size="sm">
                {selectedWhatIfIds.length} selected
              </Badge>
            </div>
            {selectedWhatIfIds.length > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<ResetIcon size={12} />}
                onClick={onClearWhatIf}
              >
                Clear Selection
              </Button>
            ) : null}
          </div>

          {selectedWhatIfIds.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              Click <strong>+ Sim</strong> on any new agent or vertical upgrade
              below to simulate combined pulls &amp; M0–M6 / W1 targets for{' '}
              {activePreset?.name ?? 'this rotation'}.
            </p>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-2">
                {selectedWhatIfIds.map((cid) => {
                  const char = charactersById.get(cid);
                  if (!char) return null;
                  const isBuilt = builtIdSet.has(cid);
                  const targetInv = resolveSimInvestment(char);
                  const curInv = isBuilt
                    ? getEffectiveAgentInvestment(
                        char,
                        investments,
                        applyInvestments
                      )
                    : null;
                  const sigName = getCharacterSigWEngineName(char);

                  return (
                    <div
                      key={cid}
                      className="inline-flex flex-wrap items-center gap-1.5 rounded-sm border border-[var(--border-active)] bg-[var(--bg-surface)] px-2 py-1 text-xs"
                    >
                      <AttributeIcon
                        attribute={char.attribute}
                        size={13}
                        useSemanticColor
                      />
                      <span className="font-semibold text-[var(--text-primary)]">
                        {char.name}
                      </span>
                      <Badge variant={isBuilt ? 'info' : 'accent'} size="sm">
                        {isBuilt ? 'Built' : 'New'}
                      </Badge>
                      {curInv &&
                      (curInv.mindscape !== targetInv.mindscape ||
                        curInv.hasSigWEngine !== targetInv.hasSigWEngine) ? (
                        <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                          {formatAgentInvestmentShort(curInv, char)}→
                          {formatAgentInvestmentShort(targetInv, char)}
                        </span>
                      ) : null}

                      {onUpdateWhatIfInvestment ? (
                        <>
                          <select
                            aria-label={`${char.name} endgame simulated Mindscape`}
                            value={targetInv.mindscape}
                            onChange={(e) =>
                              onUpdateWhatIfInvestment(cid, {
                                mindscape: Number(
                                  e.target.value
                                ) as MindscapeLevel,
                              })
                            }
                            className="font-mono-num min-h-[26px] rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1 text-[11px] font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                          >
                            {MINDSCAPE_LEVELS.map((m) => (
                              <option key={m} value={m}>
                                M{m}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            aria-pressed={targetInv.hasSigWEngine}
                            aria-label={`${char.name} endgame simulated W1`}
                            title={
                              sigName
                                ? `Toggle Signature W-Engine: ${sigName}`
                                : 'Toggle Signature W-Engine (W1)'
                            }
                            onClick={() =>
                              onUpdateWhatIfInvestment(cid, {
                                hasSigWEngine: !targetInv.hasSigWEngine,
                              })
                            }
                            className={[
                              'font-mono-num min-h-[26px] rounded-sm border px-1.5 text-[11px] font-bold transition-colors',
                              targetInv.hasSigWEngine
                                ? 'border-[var(--border-active)] bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                                : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
                            ].join(' ')}
                          >
                            W1
                          </button>
                        </>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => onToggleWhatIf(cid)}
                        aria-label={`Remove ${char.name} from Endgame What-If`}
                        className="inline-flex h-5 w-5 items-center justify-center rounded-sm text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                      >
                        <CloseIcon size={11} />
                      </button>
                    </div>
                  );
                })}
              </div>

              {result?.whatIfResult ? (
                <div className="space-y-2.5 rounded-sm border border-[var(--border-active)] bg-[var(--bg-subtle)] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      {result.whatIfResult.unlockedFirstClear ? (
                        <Badge variant="success" size="sm">
                          Unlocks First Clear!
                        </Badge>
                      ) : null}
                      <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                        Δ Score:{' '}
                        <strong className="text-[var(--status-success)]">
                          {formatSignedDelta(
                            result.whatIfResult.deltaSortScore
                          )}
                        </strong>
                      </span>
                      <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                        Δ Total:{' '}
                        <strong className="text-[var(--status-success)]">
                          {formatSignedDelta(
                            result.whatIfResult.deltaTotalStrength
                          )}
                        </strong>
                      </span>
                      <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                        Δ Min Stage:{' '}
                        <strong className="text-[var(--text-primary)]">
                          {formatSignedDelta(
                            result.whatIfResult.deltaMinStrength
                          )}
                        </strong>
                      </span>
                    </div>
                    {result.whatIfResult.combination ? (
                      <span className="font-mono-num text-xs font-bold text-[var(--accent-primary-text)]">
                        New Total:{' '}
                        {result.whatIfResult.combination.totalStrength.toFixed(
                          2
                        )}
                      </span>
                    ) : (
                      <span className="text-xs text-[var(--text-muted)]">
                        Still insufficient for {activePreset?.teamCount ?? 3}
                        -team clear
                      </span>
                    )}
                  </div>

                  {result.whatIfResult.combination ? (
                    <LineupSlotChips
                      combination={result.whatIfResult.combination}
                      charactersById={charactersById}
                      onJumpTeam={jumpToTeamsWithCharacters}
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Unified Horizontal + Vertical Endgame Pull Cards */}
      <div className="space-y-2.5" data-testid="endgame-unified-pull-list">
        {unifiedOptions.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-xs text-[var(--text-muted)]">
              {pullScope === 'vertical'
                ? 'No Built agent vertical upgrades available. Mark agents Built in Roster to compare +W1 and Mindscape upgrades.'
                : builtIdSet.size === characters.length &&
                    pullScope === 'horizontal'
                  ? 'All canonical agents are already marked Built!'
                  : 'No pull or upgrade options match the current filter.'}
            </CardContent>
          </Card>
        ) : (
          unifiedOptions.map((item) => {
            const char = item.character;
            const inSim = selectedWhatIfIds.includes(char.id);
            const expanded = expandedDiffId === item.id;
            const isVertical = item.category === 'vertical';
            const badgeLabel = formatPullUpgradeBadgeLabel(item, char);
            const hasPositiveGain =
              item.unlockedFirstClear ||
              item.deltaSortScore > 0.001 ||
              item.deltaTotalStrength > 0.001 ||
              item.deltaMinStrength > 0.001;

            return (
              <Card
                key={item.id}
                variant={item.unlockedFirstClear ? 'elevated' : 'default'}
                padding="sm"
                className={
                  item.unlockedFirstClear
                    ? 'border-[var(--status-success)]'
                    : hasPositiveGain
                      ? 'border-[var(--border-strong)]'
                      : 'opacity-85'
                }
              >
                <CardContent className="space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="font-mono-num rounded-sm bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-bold text-[var(--text-muted)]">
                        #{item.rank}
                      </span>
                      <button
                        type="button"
                        onClick={() => openCharacterDetail(char.id)}
                        className="font-display text-sm font-bold text-[var(--text-primary)] hover:text-[var(--accent-primary-text)]"
                      >
                        {char.name}
                      </button>
                      <Badge
                        variant={isVertical ? 'info' : 'accent'}
                        size="sm"
                      >
                        {badgeLabel}
                      </Badge>
                      {isVertical ? (
                        <Badge
                          variant={item.pullCost >= 2 ? 'warning' : 'outline'}
                          size="sm"
                          mono
                        >
                          {item.costLabel}
                        </Badge>
                      ) : null}
                      <Badge
                        variant={char.rank === 'S' ? 'accent' : 'default'}
                        size="sm"
                        mono
                      >
                        {char.rank}
                      </Badge>
                      <AttributeBadge
                        attribute={char.attribute}
                        size="sm"
                        shortLabel
                      />
                      <SpecialtyBadge
                        specialty={char.specialty}
                        size="sm"
                        shortLabel
                      />
                      {!char.released ? (
                        <Badge variant="warning" size="sm">
                          Upcoming
                        </Badge>
                      ) : null}
                      {item.unlockedFirstClear ? (
                        <Badge variant="success" size="sm">
                          Unlocks Clear!
                        </Badge>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-xs">
                      <span
                        className={`rounded-sm px-2 py-0.5 font-bold ${
                          item.deltaSortScore > 0.001
                            ? 'bg-[color-mix(in_srgb,var(--status-success)_14%,transparent)] text-[var(--status-success)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        {formatSignedDelta(item.deltaSortScore)} Score
                      </span>
                      <span
                        className={`rounded-sm px-2 py-0.5 font-semibold ${
                          item.deltaTotalStrength > 0.001
                            ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        {formatSignedDelta(item.deltaTotalStrength)} Total
                      </span>
                      <span
                        className={`rounded-sm px-2 py-0.5 font-semibold ${
                          item.deltaSortScorePerPull > 0.001
                            ? 'bg-[color-mix(in_srgb,var(--status-info)_14%,transparent)] text-[var(--status-info)]'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        {formatSignedDelta(item.deltaSortScorePerPull)} / Pull
                      </span>
                    </div>
                  </div>

                  {/* Improved Slots + Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      {item.improvedSlotNames.length > 0 ? (
                        <>
                          <span className="text-[var(--text-muted)]">
                            Improves:
                          </span>
                          {item.improvedSlotNames.map((slotName) => (
                            <Badge key={slotName} variant="info" size="sm">
                              {slotName}
                            </Badge>
                          ))}
                        </>
                      ) : (
                        <span className="text-[var(--text-muted)]">
                          No slot gain on current rotation
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {isVertical ? (
                        <Button
                          variant="primary"
                          size="sm"
                          leftIcon={<CheckIcon size={12} />}
                          onClick={() =>
                            handleApplyUpgrade(char.id, item.toInvestment)
                          }
                        >
                          Apply Upgrade
                        </Button>
                      ) : (
                        <Button
                          variant="primary"
                          size="sm"
                          leftIcon={<PlusIcon size={12} />}
                          onClick={() => toggleBuilt(char.id)}
                        >
                          Mark Built
                        </Button>
                      )}

                      <Button
                        variant={inSim ? 'secondary' : 'outline'}
                        size="sm"
                        leftIcon={inSim ? undefined : <PlusIcon size={12} />}
                        onClick={() =>
                          onToggleWhatIf(
                            char.id,
                            isVertical ? item.toInvestment : undefined
                          )
                        }
                      >
                        {inSim ? 'In Sim' : 'Sim'}
                      </Button>

                      {item.bestLineup ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setExpandedDiffId((prev) =>
                              prev === item.id ? null : item.id
                            )
                          }
                        >
                          {expanded ? (
                            <span className="inline-flex items-center gap-1">
                              Hide Diff <ChevronUpIcon size={13} />
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              Before vs After <ChevronDownIcon size={13} />
                            </span>
                          )}
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {expanded && item.bestLineup ? (
                    <div className="space-y-3 border-t border-[var(--border-default)] pt-2.5">
                      {result?.baselineCombination ? (
                        <div className="space-y-1">
                          <div className="text-xs font-semibold text-[var(--text-muted)]">
                            Before (
                            {result.baselineCombination.totalStrength.toFixed(2)}{' '}
                            Total ·{' '}
                            {result.baselineCombination.minStrength.toFixed(2)}{' '}
                            Min)
                          </div>
                          <LineupSlotChips
                            combination={result.baselineCombination}
                            charactersById={charactersById}
                            onJumpTeam={jumpToTeamsWithCharacters}
                          />
                        </div>
                      ) : null}
                      <div className="space-y-1">
                        <div className="text-xs font-semibold text-[var(--accent-primary-text)]">
                          {isVertical
                            ? `After ${char.name} ${badgeLabel}`
                            : `After Adding ${char.name}`}{' '}
                          ({item.newTotalStrength.toFixed(2)} Total ·{' '}
                          {item.newMinStrength.toFixed(2)} Min)
                        </div>
                        <LineupSlotChips
                          combination={item.bestLineup}
                          highlightCandidateId={char.id}
                          charactersById={charactersById}
                          onJumpTeam={jumpToTeamsWithCharacters}
                        />
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
