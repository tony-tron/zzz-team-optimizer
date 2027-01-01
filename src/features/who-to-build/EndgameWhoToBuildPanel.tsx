import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import {
  AttributeBadge,
  Badge,
  Button,
  Card,
  CardContent,
  SpecialtyBadge,
  TooltipChip,
} from '@/components/ui';
import { useActionFeedback, useOptimizer } from '@/context';
import { CANONICAL_ROTATIONS } from '@/data';
import {
  getEffectiveAgentInvestment,
  resolveWEnginePhase,
} from '@/engine';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  PlusIcon,
  ResetIcon,
} from '@/icons';
import { cloneValue } from '@/schema';
import { useMergedCharacters, useUserProfile } from '@/state';
import {
  getOnBannerTooltip,
  type AgentInvestment,
  type Attribute,
  type DistinctTeamsCombination,
  type DistinctTeamsRequest,
  type EndgamePreset,
  type EndgamePresetBreakdownEntry,
  type EndgameTierListPresetInput,
  type EndgameWhoToBuildResult,
  type ResolvedAgentInvestment,
  type Specialty,
  type SynergyDuoRecommendation,
} from '@/types';
import { EndgameRotationDrawer } from './EndgameRotationDrawer';
import {
  EndgameTargetRotationBar,
  LineupSlotChips,
} from './EndgameTargetRotationBar';
import { WhatIfBundlePanel } from './WhatIfBundlePanel';
import {
  COMBINED_SD5_DA_PRESET_ID,
  COMBINED_SD5_DA_PRESET_NAME,
  buildDefaultWhatIfInvestment,
  buildEndgameAdvisorPresetCatalog,
  computeEndgameDeltaPct,
  estimateWhatIfBundleExpectedPulls,
  filterSynergyDuos,
  formatAgentInvestmentShort,
  formatEndgamePresetShortTag,
  formatEndgameSignedPct,
  formatPullUpgradeBadgeLabel,
  getCharacterSigWEngineName,
  getPullOptionBuildEase,
  isOnBannerPullOption,
  mergeAndSortEndgamePullOptions,
  type EndgamePullSortBy,
  type PullAdvisorScope,
  type UnifiedEndgamePullItem,
  type WhatIfPresetPick,
} from './whoToBuildHelpers';

export interface EndgameWhoToBuildPanelProps {
  selectedWhatIfIds: string[];
  whatIfInvestments?: Readonly<Record<string, AgentInvestment>>;
  onToggleWhatIf: (
    characterId: string,
    presetInvestment?: ResolvedAgentInvestment
  ) => void;
  onSetWhatIfCandidates?: (
    ids: string[],
    presetInvestments?: Readonly<Record<string, AgentInvestment>>
  ) => void;
  onUpdateWhatIfInvestment?: (
    characterId: string,
    patch: Partial<AgentInvestment>
  ) => void;
  onClearWhatIf: () => void;
  includeUnreleased: boolean;
  onToggleIncludeUnreleased?: (val: boolean) => void;
  onlyOnBanner?: boolean;
  onToggleOnlyOnBanner?: () => void;
  onBannerCount?: number;
  searchQuery?: string;
  selectedAttributes?: readonly Attribute[];
  selectedSpecialties?: readonly Specialty[];
  selectedFilterAgentIds?: readonly string[];
  onClearFilterAgents?: () => void;
  onClearAllFilters?: () => void;
  selectedPresetId?: string;
  onSelectPresetId?: (presetId: string) => void;
  pullScope?: PullAdvisorScope;
  onSelectPullScope?: (scope: PullAdvisorScope) => void;
  sortBy?: EndgamePullSortBy;
  includeTwoPulls?: boolean;
  isRotationDrawerOpen?: boolean;
  onOpenRotationDrawer?: () => void;
  onCloseRotationDrawer?: () => void;
  onComputeStatusChange?: (status: {
    loading: boolean;
    computeTimeMs?: number;
  }) => void;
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

function PerPresetBreakdownStrip({
  breakdown,
  baselineByPresetId,
}: {
  breakdown: readonly EndgamePresetBreakdownEntry[];
  baselineByPresetId?: ReadonlyMap<string, DistinctTeamsCombination | null>;
}) {
  if (breakdown.length < 2) return null;

  return (
    <div
      data-testid="endgame-per-preset-breakdown"
      className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 font-mono-num text-xs"
    >
      {breakdown.map((entry, idx) => {
        const tag = formatEndgamePresetShortTag(
          entry.presetId,
          entry.presetName
        );
        const baselineScore =
          baselineByPresetId?.get(entry.presetId)?.sortScore ?? 0;
        const deltaPct = computeEndgameDeltaPct(
          entry.deltaSortScore,
          baselineScore
        );
        const deltaColor =
          entry.deltaSortScore > 0.001
            ? 'text-[var(--status-success)]'
            : entry.deltaSortScore < -0.001
              ? 'text-[var(--status-danger)]'
              : 'text-[var(--text-muted)]';

        return (
          <span
            key={entry.presetId}
            className="inline-flex items-center gap-1.5"
          >
            {idx > 0 ? (
              <span aria-hidden="true" className="text-[var(--text-muted)]">
                ·
              </span>
            ) : null}
            <span className="font-bold text-[var(--text-secondary)]">
              {tag}:
            </span>
            <span className={`font-bold ${deltaColor}`}>
              {deltaPct !== null
                ? formatEndgameSignedPct(deltaPct)
                : formatSignedDelta(entry.deltaSortScore)}
            </span>
            {deltaPct !== null ? (
              <span className="text-[11px] text-[var(--text-muted)]">
                ({formatSignedDelta(entry.deltaSortScore)})
              </span>
            ) : null}
            {entry.unlockedFirstClear ? (
              <Badge variant="success" size="sm">
                Unlocks Clear
              </Badge>
            ) : null}
          </span>
        );
      })}
    </div>
  );
}

export function EndgameWhoToBuildPanel({
  selectedWhatIfIds,
  whatIfInvestments,
  onToggleWhatIf,
  onSetWhatIfCandidates,
  onUpdateWhatIfInvestment,
  onClearWhatIf,
  includeUnreleased,
  onToggleIncludeUnreleased,
  onlyOnBanner = false,
  onToggleOnlyOnBanner,
  searchQuery = '',
  selectedAttributes = [],
  selectedSpecialties = [],
  selectedFilterAgentIds = [],
  onClearFilterAgents,
  onClearAllFilters,
  selectedPresetId: controlledPresetId,
  onSelectPresetId: onControlledSelectPresetId,
  pullScope: controlledPullScope,
  onSelectPullScope: onControlledSelectPullScope,
  sortBy: controlledSortBy,
  includeTwoPulls: controlledIncludeTwoPulls,
  isRotationDrawerOpen: controlledDrawerOpen,
  onOpenRotationDrawer: onControlledOpenDrawer,
  onCloseRotationDrawer: onControlledCloseDrawer,
  onComputeStatusChange,
}: EndgameWhoToBuildPanelProps): JSX.Element {
  const {
    ready,
    engineRevision,
    computeEndgameWhoToBuild,
    openCharacterDetail,
    jumpToTeamsWithCharacters,
    setActiveTab,
  } = useOptimizer();
  const { confirmAction } = useActionFeedback();
  const { characters, charactersById } = useMergedCharacters();
  const {
    profile,
    builtIds,
    builtIdSet,
    setBuiltIds,
    investments,
    applyInvestments,
    setAgentInvestment,
    setApplyInvestments,
    restoreProfileFields,
    customEndgamePresets,
  } = useUserProfile();

  const presetCatalog = useMemo(
    () =>
      buildEndgameAdvisorPresetCatalog(
        CANONICAL_ROTATIONS.rotations,
        customEndgamePresets
      ),
    [customEndgamePresets]
  );

  const hasCombinedOption = presetCatalog.combinedPair.length >= 2;

  const [internalPresetId, setInternalPresetId] = useState<string>(
    () => presetCatalog.defaultPresetId
  );
  const selectedPresetId = controlledPresetId ?? internalPresetId;
  const isRotationCustomized = selectedPresetId !== presetCatalog.defaultPresetId;

  const isCombinedMode =
    hasCombinedOption && selectedPresetId === COMBINED_SD5_DA_PRESET_ID;

  const activeSinglePreset = useMemo(
    () =>
      presetCatalog.individualPresets.find((p) => p.id === selectedPresetId) ??
      presetCatalog.individualPresets[0],
    [presetCatalog.individualPresets, selectedPresetId]
  );

  const activeTargetLabel = isCombinedMode
    ? COMBINED_SD5_DA_PRESET_NAME
    : (activeSinglePreset?.name ?? 'this rotation');

  const [internalPullScope, setInternalPullScope] =
    useState<PullAdvisorScope>('all');
  const pullScope = controlledPullScope ?? internalPullScope;
  const handleSelectPullScope = useCallback(
    (next: PullAdvisorScope) => {
      if (onControlledSelectPullScope) {
        onControlledSelectPullScope(next);
      } else {
        setInternalPullScope(next);
      }
    },
    [onControlledSelectPullScope]
  );

  const sortBy: EndgamePullSortBy = controlledSortBy ?? 'deltaSortScorePerPull';
  const includeTwoPulls = controlledIncludeTwoPulls ?? false;

  const [internalDrawerOpen, setInternalDrawerOpen] = useState(false);
  const isRotationDrawerOpen = controlledDrawerOpen ?? internalDrawerOpen;
  const handleOpenRotationDrawer = useCallback(() => {
    if (onControlledOpenDrawer) {
      onControlledOpenDrawer();
    } else {
      setInternalDrawerOpen(true);
    }
  }, [onControlledOpenDrawer]);
  const handleCloseRotationDrawer = useCallback(() => {
    if (onControlledCloseDrawer) {
      onControlledCloseDrawer();
    } else {
      setInternalDrawerOpen(false);
    }
  }, [onControlledCloseDrawer]);

  const [result, setResult] = useState<EndgameWhoToBuildResult | null>(null);
  const [synergyDuos, setSynergyDuos] = useState<SynergyDuoRecommendation[]>([]);
  const synergyDuosCacheRef = useRef<{
    key: string;
    duos: SynergyDuoRecommendation[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedDiffId, setExpandedDiffId] = useState<string | null>(null);
  const computeSeqRef = useRef<number>(0);

  const handleSelectPresetId = useCallback(
    (nextId: string) => {
      if (onControlledSelectPresetId) {
        onControlledSelectPresetId(nextId);
      } else {
        setInternalPresetId(nextId);
      }
      setExpandedDiffId(null);
    },
    [onControlledSelectPresetId]
  );

  useEffect(() => {
    onComputeStatusChange?.({
      loading,
      computeTimeMs: result?.computeTimeMs,
    });
  }, [onComputeStatusChange, loading, result?.computeTimeMs]);

  const effectiveSortBy: EndgamePullSortBy =
    pullScope === 'horizontal' && !includeTwoPulls ? 'deltaSortScore' : sortBy;

  const endgameBundlePullEstimate = useMemo(
    () =>
      estimateWhatIfBundleExpectedPulls({
        selectedIds: selectedWhatIfIds,
        charactersById,
        builtIdSet,
        whatIfInvestments,
        currentInvestments: investments,
        applyInvestments,
      }),
    [
      selectedWhatIfIds,
      charactersById,
      builtIdSet,
      whatIfInvestments,
      investments,
      applyInvestments,
    ]
  );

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

  const duoCacheKey = useMemo(() => {
    const presetKey = isCombinedMode
      ? presetCatalog.combinedPair.map((p) => p.id).join('+')
      : (activeSinglePreset?.id ?? '');
    return `${presetKey}|rev:${engineRevision}|unrel:${includeUnreleased ? 1 : 0}`;
  }, [
    isCombinedMode,
    presetCatalog.combinedPair,
    activeSinglePreset?.id,
    engineRevision,
    includeUnreleased,
  ]);

  useEffect(() => {
    if (!ready) return;
    if (!isCombinedMode && !activeSinglePreset) return;

    const seq = ++computeSeqRef.current;
    const reqDuoCacheKey = duoCacheKey;
    const cachedDuos = synergyDuosCacheRef.current;
    const isDuoCacheHit = cachedDuos?.key === reqDuoCacheKey;
    if (isDuoCacheHit) {
      setSynergyDuos(cachedDuos.duos);
    } else {
      setSynergyDuos([]);
    }

    setLoading(true);
    setError(null);

    const combinedPresets: EndgameTierListPresetInput[] | undefined =
      isCombinedMode
        ? presetCatalog.combinedPair.map((preset) => ({
            presetId: preset.id,
            presetName: preset.name,
            request: buildRequestFromPreset(preset),
          }))
        : undefined;

    const primaryPreset = isCombinedMode
      ? presetCatalog.combinedPair[0]!
      : activeSinglePreset!;

    computeEndgameWhoToBuild({
      presetId: isCombinedMode ? COMBINED_SD5_DA_PRESET_ID : primaryPreset.id,
      presetName: isCombinedMode
        ? COMBINED_SD5_DA_PRESET_NAME
        : primaryPreset.name,
      request: buildRequestFromPreset(primaryPreset),
      combinedPresets,
      whatIfCandidateIds:
        selectedWhatIfIds.length > 0 ? selectedWhatIfIds : undefined,
      whatIfInvestments: activeWhatIfInvestments,
      includeUnreleased,
      includeVerticalUpgrades: true,
      includeSynergyDuos: !isDuoCacheHit,
    })
      .then((res) => {
        if (seq !== computeSeqRef.current) return;
        if (res.synergyDuos !== undefined) {
          synergyDuosCacheRef.current = {
            key: reqDuoCacheKey,
            duos: res.synergyDuos,
          };
          setSynergyDuos(res.synergyDuos);
        }
        setResult(res);
        setLoading(false);
      })
      .catch((err) => {
        if (seq !== computeSeqRef.current) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
  }, [
    ready,
    engineRevision,
    duoCacheKey,
    isCombinedMode,
    activeSinglePreset,
    presetCatalog.combinedPair,
    selectedWhatIfIds,
    activeWhatIfInvestments,
    includeUnreleased,
    computeEndgameWhoToBuild,
  ]);

  const filteredEndgameSynergyDuos = useMemo(
    () =>
      filterSynergyDuos(synergyDuos, charactersById, {
        onlyReleased: !includeUnreleased,
        onlyOnBanner,
        searchQuery,
        attributes: selectedAttributes,
        specialties: selectedSpecialties,
        agentIds: selectedFilterAgentIds,
      }),
    [
      synergyDuos,
      charactersById,
      includeUnreleased,
      onlyOnBanner,
      searchQuery,
      selectedAttributes,
      selectedSpecialties,
      selectedFilterAgentIds,
    ]
  );

  const unifiedOptions = useMemo(
    () =>
      mergeAndSortEndgamePullOptions(
        result?.recommendations ?? [],
        result?.verticalRecommendations,
        charactersById,
        {
          scope: pullScope,
          sortBy: effectiveSortBy,
          includeTwoPulls,
          onlyOnBanner,
          searchQuery,
          attributes: selectedAttributes,
          specialties: selectedSpecialties,
          agentIds: selectedFilterAgentIds,
          currentInvestments: investments,
          applyInvestments,
          horizontalTwoPullRecommendations:
            result?.horizontalTwoPullRecommendations,
        }
      ),
    [
      result?.recommendations,
      result?.verticalRecommendations,
      result?.horizontalTwoPullRecommendations,
      charactersById,
      pullScope,
      effectiveSortBy,
      includeTwoPulls,
      onlyOnBanner,
      searchQuery,
      selectedAttributes,
      selectedSpecialties,
      selectedFilterAgentIds,
      investments,
      applyInvestments,
    ]
  );

  const endgameTopTwoPicks = useMemo<WhatIfPresetPick[]>(() => {
    const seen = new Set<string>();
    const picks: WhatIfPresetPick[] = [];
    for (const item of unifiedOptions) {
      if (seen.has(item.characterId)) continue;
      seen.add(item.characterId);
      picks.push({
        characterId: item.characterId,
        label: formatPullUpgradeBadgeLabel(item, item.character),
        investment: item.toInvestment,
      });
      if (picks.length >= 2) break;
    }
    return picks;
  }, [unifiedOptions]);

  const handleSetCandidates = useCallback(
    (
      ids: string[],
      presetInvestments?: Readonly<Record<string, AgentInvestment>>
    ) => {
      if (onSetWhatIfCandidates) {
        onSetWhatIfCandidates(ids, presetInvestments);
        return;
      }
      onClearWhatIf();
      for (const cid of ids) {
        const inv = presetInvestments?.[cid];
        if (inv) {
          const wPhase = resolveWEnginePhase(inv, 0);
          onToggleWhatIf(cid, {
            mindscape: inv.mindscape ?? 0,
            wEnginePhase: wPhase,
            hasSigWEngine: wPhase >= 1,
            ...(inv.potential !== undefined ? { potential: inv.potential } : {}),
          });
        } else {
          onToggleWhatIf(cid);
        }
      }
    },
    [onSetWhatIfCandidates, onClearWhatIf, onToggleWhatIf]
  );

  const handleRequestMarkBuilt = useCallback(
    (characterId: string) => {
      const char = charactersById.get(characterId);
      if (!char) return;
      const prevBuiltIds = [...builtIds];
      confirmAction({
        title: `Mark ${char.name} as Built?`,
        description: `Adds ${char.name} to your Built roster. Team filters, Tier List (Built), and Who To Build recommendations will recalculate immediately.`,
        confirmLabel: 'Mark Built',
        onConfirm: () => {
          if (!prevBuiltIds.includes(char.id)) {
            setBuiltIds([...prevBuiltIds, char.id]);
          }
        },
        undoLabel: `Marked ${char.name} as Built`,
        onUndo: () => {
          restoreProfileFields({ builtIds: prevBuiltIds });
        },
      });
    },
    [charactersById, builtIds, confirmAction, setBuiltIds, restoreProfileFields]
  );

  const handleRequestApplyUpgrade = useCallback(
    (item: UnifiedEndgamePullItem) => {
      const char = item.character;
      const fromInv =
        item.fromInvestment ??
        getEffectiveAgentInvestment(char, investments, applyInvestments);
      const fromLabel = formatAgentInvestmentShort(fromInv, char);
      const toLabel = formatAgentInvestmentShort(item.toInvestment, char);
      const sigName =
        item.upgradeKind === 'sigWEngine' ||
        item.toInvestment.wEnginePhase >= 1 ||
        item.toInvestment.hasSigWEngine
          ? getCharacterSigWEngineName(char)
          : undefined;
      const prevInvestments = profile.investments
        ? cloneValue(profile.investments)
        : undefined;
      const prevApply = profile.applyInvestments;

      confirmAction({
        title: `Apply ${char.name} Upgrade?`,
        description: `Updates ${char.name} from ${fromLabel} to ${toLabel} in your saved investments and enables Invested scoring across Teams, Tier List, Endgame, and Who To Build.`,
        details: [
          `Current: ${fromLabel}`,
          `New: ${toLabel}${sigName ? ` (${sigName})` : ''}`,
          `Pull cost: ${item.costLabel}`,
        ],
        confirmLabel: 'Apply Upgrade',
        onConfirm: () => {
          setAgentInvestment(item.characterId, item.toInvestment);
          if (!applyInvestments) {
            setApplyInvestments(true);
          }
        },
        undoLabel: `Updated ${char.name} to ${toLabel}`,
        onUndo: () => {
          restoreProfileFields({
            investments: prevInvestments,
            applyInvestments: prevApply,
          });
        },
      });
    },
    [
      investments,
      applyInvestments,
      profile.investments,
      profile.applyInvestments,
      confirmAction,
      setAgentInvestment,
      setApplyInvestments,
      restoreProfileFields,
    ]
  );

  const baselineByPresetId = useMemo(() => {
    const map = new Map<string, DistinctTeamsCombination | null>();
    if (result?.baselineCombinationsByPreset) {
      for (const entry of result.baselineCombinationsByPreset) {
        map.set(entry.presetId, entry.combination);
      }
    }
    return map;
  }, [result?.baselineCombinationsByPreset]);

  const combinedBaselineSummary = useMemo(() => {
    const entries = result?.baselineCombinationsByPreset;
    if (!isCombinedMode || !entries || entries.length === 0) return null;
    const cleared = entries.filter((e) => e.combination !== null);
    if (cleared.length === 0) {
      return { clearedCount: 0, totalCount: entries.length, avgScore: 0, avgTotal: 0 };
    }
    const sumScore = cleared.reduce(
      (acc, e) => acc + (e.combination?.sortScore ?? 0),
      0
    );
    const sumTotal = cleared.reduce(
      (acc, e) => acc + (e.combination?.totalStrength ?? 0),
      0
    );
    return {
      clearedCount: cleared.length,
      totalCount: entries.length,
      avgScore: sumScore / entries.length,
      avgTotal: sumTotal / entries.length,
    };
  }, [isCombinedMode, result?.baselineCombinationsByPreset]);

  return (
    <div className="space-y-4" data-testid="endgame-who-to-build-panel">
      {error ? (
        <Card>
          <CardContent className="text-xs text-[var(--status-danger)]">
            {error}
          </CardContent>
        </Card>
      ) : null}

      {/* Separate Target Endgame Rotation & Baseline Overview (mirrors Account Strength X-Ray) */}
      <EndgameTargetRotationBar
        isCombinedMode={isCombinedMode}
        combinedPair={presetCatalog.combinedPair}
        activeSinglePreset={activeSinglePreset}
        activeTargetLabel={activeTargetLabel}
        result={result}
        combinedBaselineSummary={combinedBaselineSummary}
        loading={loading}
        charactersById={charactersById}
        onJumpToTeam={jumpToTeamsWithCharacters}
        onOpenRotationDrawer={handleOpenRotationDrawer}
        isRotationCustomized={isRotationCustomized}
      />

      {/* Multi-Agent Investment-Aware What-If Pull Simulation for Endgame */}
      <WhatIfBundlePanel
        cardTestId="endgame-what-if-panel"
        expectedPullsTestId="endgame-what-if-expected-pulls"
        title="What-If Pull Simulator"
        description={`Combine unbuilt Pulls and Built agent upgrades with inline M0–M6, P0–P6 & W0–W5 targets to preview ${activeTargetLabel} lineups and % impact.`}
        emptyTrayHint={
          <>
            Pick unbuilt agents or Built Upgrades below (or click{' '}
            <strong>+ Sim</strong> on any card) to test combined Pulls &amp;
            M0–M6 / W0–W5 targets for {activeTargetLabel}.
          </>
        }
        characters={characters}
        charactersById={charactersById}
        builtIdSet={builtIdSet}
        selectedIds={selectedWhatIfIds}
        whatIfInvestments={whatIfInvestments}
        currentInvestments={investments}
        applyInvestments={applyInvestments}
        onToggleCandidate={onToggleWhatIf}
        onSetCandidates={handleSetCandidates}
        onUpdateWhatIfInvestment={onUpdateWhatIfInvestment}
        onClearSelection={onClearWhatIf}
        topPicks={endgameTopTwoPicks}
        synergyDuos={filteredEndgameSynergyDuos}
        synergyMetricMode="endgame"
        onOpenCharacterDetail={openCharacterDetail}
      >
        {loading && selectedWhatIfIds.length > 0 && !result?.whatIfResult ? (
          <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-4 text-center text-xs text-[var(--text-secondary)]">
            Simulating combined Endgame lineups &amp; investments...
          </div>
        ) : selectedWhatIfIds.length > 0 && result?.whatIfResult ? (() => {
          const whatIf = result.whatIfResult;
          const whatIfBaselineScore = isCombinedMode
            ? (combinedBaselineSummary?.avgScore ?? 0)
            : (result.baselineCombination?.sortScore ?? 0);
          const whatIfBaselineTotal = isCombinedMode
            ? (combinedBaselineSummary?.avgTotal ?? 0)
            : (result.baselineCombination?.totalStrength ?? 0);
          const whatIfScorePct = computeEndgameDeltaPct(
            whatIf.deltaSortScore,
            whatIfBaselineScore
          );
          const whatIfScorePctPerPull =
            whatIfScorePct !== null &&
            endgameBundlePullEstimate.totalPullUnits > 0
              ? whatIfScorePct / endgameBundlePullEstimate.totalPullUnits
              : null;
          const whatIfTotalPct = computeEndgameDeltaPct(
            whatIf.deltaTotalStrength,
            whatIfBaselineTotal
          );

          return (
            <div className="space-y-2.5 rounded-sm border border-[var(--border-active)] bg-[var(--bg-subtle)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  {whatIf.unlockedFirstClear ? (
                    <Badge variant="success" size="sm">
                      Unlocks First Clear!
                    </Badge>
                  ) : null}
                  <span
                    className="font-mono-num text-xs text-[var(--text-secondary)]"
                    title={`Baseline Score ${whatIfBaselineScore.toFixed(2)} (${formatSignedDelta(whatIf.deltaSortScore)})`}
                  >
                    {isCombinedMode ? 'Avg Δ Score:' : 'Δ Score:'}{' '}
                    <strong className="text-[var(--status-success)]">
                      {whatIfScorePct !== null
                        ? formatEndgameSignedPct(whatIfScorePct)
                        : formatSignedDelta(whatIf.deltaSortScore)}
                    </strong>
                    {whatIfScorePct !== null ? (
                      <span className="ml-1 text-[11px] text-[var(--text-muted)]">
                        ({formatSignedDelta(whatIf.deltaSortScore)})
                      </span>
                    ) : null}
                  </span>
                  {whatIfScorePctPerPull !== null ? (
                    <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                      Efficiency:{' '}
                      <strong className="text-[var(--accent-primary-text)]">
                        {formatEndgameSignedPct(whatIfScorePctPerPull)} / Pull
                      </strong>
                    </span>
                  ) : null}
                  <span
                    className="font-mono-num text-xs text-[var(--text-secondary)]"
                    title={`Baseline Total ${whatIfBaselineTotal.toFixed(2)} (${formatSignedDelta(whatIf.deltaTotalStrength)})`}
                  >
                    {isCombinedMode ? 'Avg Δ Total:' : 'Δ Total:'}{' '}
                    <strong className="text-[var(--status-success)]">
                      {whatIfTotalPct !== null
                        ? formatEndgameSignedPct(whatIfTotalPct)
                        : formatSignedDelta(whatIf.deltaTotalStrength)}
                    </strong>
                    {whatIfTotalPct !== null ? (
                      <span className="ml-1 text-[11px] text-[var(--text-muted)]">
                        ({formatSignedDelta(whatIf.deltaTotalStrength)})
                      </span>
                    ) : null}
                  </span>
                  <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                    Δ Min Stage:{' '}
                    <strong className="text-[var(--text-primary)]">
                      {formatSignedDelta(whatIf.deltaMinStrength)}
                    </strong>
                  </span>
                </div>
                {!isCombinedMode ? (
                  whatIf.combination ? (
                    <span className="font-mono-num text-xs font-bold text-[var(--accent-primary-text)]">
                      New Total:{' '}
                      {whatIf.combination.totalStrength.toFixed(2)}
                    </span>
                  ) : (
                    <span className="text-xs text-[var(--text-muted)]">
                      Still insufficient for{' '}
                      {activeSinglePreset?.teamCount ?? 3}-team clear
                    </span>
                  )
                ) : null}
              </div>

              {whatIf.perPresetBreakdown &&
              whatIf.perPresetBreakdown.length >= 2 ? (
                <div className="space-y-2.5">
                  <PerPresetBreakdownStrip
                    breakdown={whatIf.perPresetBreakdown}
                    baselineByPresetId={baselineByPresetId}
                  />
                  {whatIf.perPresetBreakdown.map((sub) => {
                    const tag = formatEndgamePresetShortTag(
                      sub.presetId,
                      sub.presetName
                    );
                    const subBeforeScore =
                      baselineByPresetId.get(sub.presetId)?.sortScore ?? 0;
                    const subPct = computeEndgameDeltaPct(
                      sub.deltaSortScore,
                      subBeforeScore
                    );
                    return (
                      <div key={sub.presetId} className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[var(--text-primary)]">
                            <span className="font-mono-num mr-1.5 text-[var(--accent-primary-text)]">
                              {tag}
                            </span>
                            {sub.presetName}
                          </span>
                          {sub.bestLineup ? (
                            <span className="font-mono-num text-[var(--text-secondary)]">
                              New Total:{' '}
                              <strong className="text-[var(--accent-primary-text)]">
                                {sub.bestLineup.totalStrength.toFixed(2)}
                              </strong>{' '}
                              (
                              {subPct !== null
                                ? `${formatEndgameSignedPct(subPct)} · ${formatSignedDelta(sub.deltaSortScore)}`
                                : `${formatSignedDelta(sub.deltaSortScore)} Score`}
                              )
                            </span>
                          ) : (
                            <span className="text-[var(--text-muted)]">
                              Still insufficient for 3-team clear
                            </span>
                          )}
                        </div>
                        {sub.bestLineup ? (
                          <LineupSlotChips
                            combination={sub.bestLineup}
                            charactersById={charactersById}
                            onJumpTeam={jumpToTeamsWithCharacters}
                          />
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : whatIf.combination ? (
                <LineupSlotChips
                  combination={whatIf.combination}
                  charactersById={charactersById}
                  onJumpTeam={jumpToTeamsWithCharacters}
                />
              ) : null}
            </div>
          );
        })() : null}
      </WhatIfBundlePanel>

      {/* Bottom: Ranked Pulls / New Agents / Vertical Upgrades */}
      <section
        aria-label="Ranked pull and upgrade recommendations"
        className="min-w-0 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
            {pullScope === 'all'
              ? 'Ranked Pulls & Upgrades'
              : pullScope === 'vertical'
                ? 'Ranked Vertical Upgrades'
                : 'Ranked Build Priorities'}
          </h3>
          <span className="font-mono-num text-xs text-[var(--text-secondary)]">
            {loading && !result
              ? 'Evaluating...'
              : pullScope === 'all'
                ? `Showing ${unifiedOptions.length} options`
                : pullScope === 'vertical'
                  ? `Showing ${unifiedOptions.length} upgrades`
                  : `Showing ${unifiedOptions.length} agents`}
          </span>
        </div>

        <div className="space-y-2.5" data-testid="endgame-unified-pull-list">
          {unifiedOptions.length === 0 ? (
            <Card>
              <CardContent className="space-y-2.5 py-8 text-center text-xs text-[var(--text-muted)]">
                <p>
                  {onlyOnBanner
                    ? 'No currently featured UP banner pulls or upgrades match this scope.'
                    : selectedFilterAgentIds.length > 0 ||
                        searchQuery.trim().length > 0 ||
                        selectedAttributes.length > 0 ||
                        selectedSpecialties.length > 0
                      ? 'No endgame pull or upgrade options match your active filters in this scope.'
                      : pullScope === 'vertical'
                        ? 'No Built agent vertical upgrades available. Mark agents Built in Roster to compare W1–W5, Mindscape, and Awakened Potential upgrades.'
                        : builtIdSet.size === characters.length &&
                            pullScope === 'horizontal'
                          ? 'All canonical agents are already marked Built!'
                          : 'No pull or upgrade options match the current filter.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {onlyOnBanner && onToggleOnlyOnBanner ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<ResetIcon size={12} />}
                      onClick={onToggleOnlyOnBanner}
                    >
                      Show All Agents
                    </Button>
                  ) : null}
                  {!includeUnreleased && onToggleIncludeUnreleased ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onToggleIncludeUnreleased(true)}
                    >
                      Include Upcoming Unreleased Agents
                    </Button>
                  ) : null}
                  {(searchQuery.trim().length > 0 ||
                    selectedAttributes.length > 0 ||
                    selectedSpecialties.length > 0 ||
                    selectedFilterAgentIds.length > 0) &&
                  onClearAllFilters ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<ResetIcon size={12} />}
                      onClick={onClearAllFilters}
                    >
                      Clear Filters
                    </Button>
                  ) : selectedFilterAgentIds.length > 0 && onClearFilterAgents ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<ResetIcon size={12} />}
                      onClick={onClearFilterAgents}
                    >
                      Clear Agents
                    </Button>
                  ) : null}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      handleSelectPullScope(
                        pullScope === 'all' ? 'vertical' : 'all'
                      )
                    }
                  >
                    {pullScope === 'all'
                      ? 'View Vertical Upgrades'
                      : 'View All Pulls'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
          unifiedOptions.map((item) => {
            const char = item.character;
            const inSim = selectedWhatIfIds.includes(char.id);
            const expanded = expandedDiffId === item.id;
            const isVertical = item.category === 'vertical';
            const badgeLabel = formatPullUpgradeBadgeLabel(item, char);
            const buildEase = getPullOptionBuildEase(item, char);
            const hasCombinedBreakdown = Boolean(
              item.perPresetBreakdown && item.perPresetBreakdown.length >= 2
            );
            const hasDiffLineup = Boolean(
              item.bestLineup ||
                item.perPresetBreakdown?.some((b) => b.bestLineup !== null)
            );
            const hasPositiveGain =
              item.unlockedFirstClear ||
              item.deltaSortScore > 0.001 ||
              item.deltaTotalStrength > 0.001 ||
              item.deltaMinStrength > 0.001;
            const showPerPullBadge =
              (item.pullCost > 0 && Math.abs(item.pullCost - 1) > 1e-6) ||
              (effectiveSortBy === 'deltaSortScorePerPull' && item.pullCost > 0);
            const scorePct = computeEndgameDeltaPct(
              item.deltaSortScore,
              item.baselineSortScore
            );
            const scorePctPerPull =
              scorePct !== null && item.pullCost > 0
                ? scorePct / item.pullCost
                : null;
            const totalPct = computeEndgameDeltaPct(
              item.deltaTotalStrength,
              item.baselineTotalStrength
            );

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
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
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
                      {isVertical || item.pullCost > 0 ? (
                        <Badge
                          variant={
                            item.pullCost === 0
                              ? 'success'
                              : item.pullCost >= 2
                                ? 'warning'
                                : item.pullCost < 1
                                  ? 'accent'
                                  : 'outline'
                          }
                          size="sm"
                          mono
                          title={
                            item.pullCost === 0
                              ? 'Free / zero pull cost upgrade'
                              : item.pullCost < 1
                                ? 'Expected ~62 pulls on 75/25 W-Engine Channel (~62.4 avg)'
                                : item.pullCost > 1 && item.pullCost < 2
                                  ? 'Expected ~156 pulls (~93.5 Agent + ~62.4 Sig W-Engine)'
                                  : item.pullCost >= 2
                                    ? 'Expected ~187 pulls (2× ~93.5 avg on 50/50 Agent Channel)'
                                    : 'Expected ~93 pulls on 50/50 Agent Channel (~93.5 avg)'
                          }
                        >
                          {item.costLabel}
                        </Badge>
                      ) : null}
                      {buildEase ? (
                        <Badge
                          variant={buildEase.level === 'high' ? 'success' : 'default'}
                          size="sm"
                          data-testid="build-ease-badge"
                          data-build-ease={buildEase.level}
                          title={buildEase.note}
                        >
                          {buildEase.label}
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
                      {isOnBannerPullOption(char, item.upgradeKind) ? (
                        <Badge
                          variant="warning"
                          size="sm"
                          dot
                          data-testid="on-banner-badge"
                          title={getOnBannerTooltip(char)}
                        >
                          UP
                        </Badge>
                      ) : null}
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

                    <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-xs sm:shrink-0 sm:justify-end">
                      {scorePct !== null ? (
                        <>
                          <TooltipChip
                            data-testid="endgame-card-delta-pct"
                            tooltip={`Score ${item.baselineSortScore.toFixed(2)} → ${item.newSortScore.toFixed(2)} (${formatSignedDelta(item.deltaSortScore)})`}
                            className={`rounded-sm px-2 py-0.5 font-bold ${
                              item.deltaSortScore > 0.001
                                ? 'bg-[color-mix(in_srgb,var(--status-success)_14%,transparent)] text-[var(--status-success)]'
                                : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                            }`}
                          >
                            <span>
                              {formatEndgameSignedPct(scorePct)}{' '}
                              <span className="font-normal opacity-80">
                                ({formatSignedDelta(item.deltaSortScore)} Score)
                              </span>
                            </span>
                          </TooltipChip>
                          <TooltipChip
                            tooltip={`Total Strength ${item.baselineTotalStrength.toFixed(2)} → ${item.newTotalStrength.toFixed(2)} (${formatSignedDelta(item.deltaTotalStrength)})`}
                            className={`rounded-sm px-2 py-0.5 font-semibold ${
                              item.deltaTotalStrength > 0.001
                                ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                                : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                            }`}
                          >
                            <span>
                              {totalPct !== null
                                ? formatEndgameSignedPct(totalPct)
                                : formatSignedDelta(item.deltaTotalStrength)}{' '}
                              Total
                            </span>
                          </TooltipChip>
                          {showPerPullBadge ? (
                            <TooltipChip
                              tooltip={`${formatSignedDelta(item.deltaSortScorePerPull)} Score / Pull`}
                              className={`rounded-sm px-2 py-0.5 font-semibold ${
                                item.deltaSortScorePerPull > 0.001
                                  ? 'bg-[color-mix(in_srgb,var(--status-info)_14%,transparent)] text-[var(--status-info)]'
                                  : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                              }`}
                            >
                              <span>
                                {scorePctPerPull !== null
                                  ? formatEndgameSignedPct(scorePctPerPull)
                                  : formatSignedDelta(item.deltaSortScorePerPull)}{' '}
                                / Pull
                              </span>
                            </TooltipChip>
                          ) : null}
                        </>
                      ) : (
                        <>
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
                          {showPerPullBadge ? (
                            <span
                              className={`rounded-sm px-2 py-0.5 font-semibold ${
                                item.deltaSortScorePerPull > 0.001
                                  ? 'bg-[color-mix(in_srgb,var(--status-info)_14%,transparent)] text-[var(--status-info)]'
                                  : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                              }`}
                            >
                              {formatSignedDelta(item.deltaSortScorePerPull)} / Pull
                            </span>
                          ) : null}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Per-Mode Breakdown Strip in Combined SD5 + DA Mode */}
                  {hasCombinedBreakdown && item.perPresetBreakdown ? (
                    <PerPresetBreakdownStrip
                      breakdown={item.perPresetBreakdown}
                      baselineByPresetId={baselineByPresetId}
                    />
                  ) : null}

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
                          onClick={() => handleRequestApplyUpgrade(item)}
                        >
                          Apply Upgrade
                        </Button>
                      ) : (
                        <Button
                          variant="primary"
                          size="sm"
                          leftIcon={<PlusIcon size={12} />}
                          onClick={() => handleRequestMarkBuilt(char.id)}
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

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openCharacterDetail(char.id)}
                      >
                        Inspect Kit
                      </Button>

                      {hasDiffLineup ? (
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

                  {expanded && hasDiffLineup ? (
                    hasCombinedBreakdown && item.perPresetBreakdown ? (
                      <div className="space-y-3 border-t border-[var(--border-default)] pt-2.5">
                        {item.perPresetBreakdown.map((sub) => {
                          const tag = formatEndgamePresetShortTag(
                            sub.presetId,
                            sub.presetName
                          );
                          const beforeCombo =
                            baselineByPresetId.get(sub.presetId) ?? null;
                          const afterCombo = sub.bestLineup ?? null;
                          const subPct = computeEndgameDeltaPct(
                            sub.deltaSortScore,
                            beforeCombo?.sortScore ?? 0
                          );
                          return (
                            <div
                              key={sub.presetId}
                              className="space-y-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-semibold text-[var(--text-primary)]">
                                  <span className="font-mono-num mr-1.5 text-[var(--accent-primary-text)]">
                                    {tag}
                                  </span>
                                  {sub.presetName}
                                </span>
                                <span className="font-mono-num font-semibold text-[var(--status-success)]">
                                  {subPct !== null
                                    ? `${formatEndgameSignedPct(subPct)} (${formatSignedDelta(sub.deltaSortScore)} Score)`
                                    : `${formatSignedDelta(sub.deltaSortScore)} Score`}
                                </span>
                              </div>
                              {beforeCombo ? (
                                <div className="space-y-1">
                                  <div className="text-xs font-semibold text-[var(--text-muted)]">
                                    Before ({beforeCombo.totalStrength.toFixed(2)}{' '}
                                    Total · {beforeCombo.minStrength.toFixed(2)}{' '}
                                    Min)
                                  </div>
                                  <LineupSlotChips
                                    combination={beforeCombo}
                                    charactersById={charactersById}
                                    onJumpTeam={jumpToTeamsWithCharacters}
                                  />
                                </div>
                              ) : null}
                              {afterCombo ? (
                                <div className="space-y-1">
                                  <div className="text-xs font-semibold text-[var(--accent-primary-text)]">
                                    {isVertical
                                      ? `After ${char.name} ${badgeLabel}`
                                      : `After Adding ${char.name}`}{' '}
                                    ({afterCombo.totalStrength.toFixed(2)} Total
                                    · {afterCombo.minStrength.toFixed(2)} Min)
                                  </div>
                                  <LineupSlotChips
                                    combination={afterCombo}
                                    highlightCandidateId={char.id}
                                    charactersById={charactersById}
                                    onJumpTeam={jumpToTeamsWithCharacters}
                                  />
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : item.bestLineup ? (
                      <div className="space-y-3 border-t border-[var(--border-default)] pt-2.5">
                        {result?.baselineCombination ? (
                          <div className="space-y-1">
                            <div className="text-xs font-semibold text-[var(--text-muted)]">
                              Before (
                              {result.baselineCombination.totalStrength.toFixed(
                                2
                              )}{' '}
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
                    ) : null
                  ) : null}
                </CardContent>
              </Card>
            );
          })
        )}
        </div>
      </section>

      <EndgameRotationDrawer
        isOpen={isRotationDrawerOpen}
        onClose={handleCloseRotationDrawer}
        catalog={presetCatalog}
        selectedPresetId={selectedPresetId}
        onSelectPresetId={handleSelectPresetId}
        onJumpToEndgameTab={() => setActiveTab('endgame')}
      />
    </div>
  );
}
