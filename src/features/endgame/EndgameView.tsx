import { useEffect, useMemo, useState, type JSX } from 'react';
import {
  AttributeBadge,
  Badge,
  Button,
  Card,
  InvestmentModeToggle,
  SegmentedControl,
  SpecialtyBadge,
  Tabs,
  type TabItem,
} from '@/components/ui';
import { useOptimizer } from '@/context';
import {
  CANONICAL_EVENTS,
  CANONICAL_ROTATIONS,
  getActiveLimitedEvents,
} from '@/data';
import {
  CheckIcon,
  EndgameIcon,
  InfoIcon,
  PlusIcon,
  ResetIcon,
  SparklesIcon,
  TrashIcon,
} from '@/icons';
import { useMergedCharacters, useUserProfile } from '@/state';
import type { EndgamePreset, EndgameStageSlot } from '@/types';
import { BuffOptionsEditor } from './BuffOptionsEditor';
import { DistinctTeamsResultsList } from './DistinctTeamsResultsList';
import { StageSlotCard } from './StageSlotCard';
import {
  CUSTOM_TEAM_COUNTS,
  MAX_COMBINATIONS_OPTIONS,
  buildUserCustomPresetForSave,
  clearSlotPinAndBan,
  cloneEndgamePreset,
  findCrossStagePinConflicts,
  getAnnihilationSimulacrumPreset,
  getDeadlyAssaultPreset,
  getEventActs,
  getShiyuPreset,
  getThresholdSimulationNodes,
  getThresholdSimulationPreset,
  isPresetModified,
  resizePresetSlots,
  type DeadlyAssaultSubMode,
  type EndgameTopTabId,
} from './endgameHelpers';
import {
  markEventSeen,
  resetEndgameSessionMode,
  resetEndgameSessionPresetById,
  setEndgameSessionPreset,
  updateEndgameSessionPreset,
  updateEndgameSessionPresetById,
  useEndgameSessionState,
} from './endgameSessionStore';

export function EndgameView(): JSX.Element {
  const { characters, charactersById } = useMergedCharacters();
  const {
    builtIds,
    builtIdSet,
    customEndgamePresets,
    upsertCustomEndgamePreset,
    deleteCustomEndgamePreset,
    investments,
    applyInvestments,
    setApplyInvestments,
  } = useUserProfile();
  const {
    ready,
    activeEndgameTab,
    activeEventSlug,
    setActiveEndgameTab,
    openCharacterDetail,
  } = useOptimizer();

  const activeEvents = useMemo(
    () => getActiveLimitedEvents(CANONICAL_EVENTS.events),
    []
  );

  // Sub-mode states (Shiyu defaults to F5, DA defaults to Trial, TS defaults to Easy, AS defaults to Standard)
  const [shiyuSubMode, setShiyuSubMode] = useState<'frontier-5' | 'frontier-4'>(
    'frontier-5'
  );
  const [daSubMode, setDaSubMode] = useState<DeadlyAssaultSubMode>('trial');
  const [tsDifficulty, setTsDifficulty] = useState<'easy' | 'hard'>('easy');
  const [tsNodeIndex, setTsNodeIndex] = useState<number>(1);
  const [asDifficulty, setAsDifficulty] = useState<'standard' | 'extreme'>(
    'standard'
  );
  const [eventActIndex, setEventActIndex] = useState<number>(1);
  const [eventStageId, setEventStageId] = useState<string | null>(null);
  const [stageExpandSignal, setStageExpandSignal] = useState<{
    expanded: boolean;
    nonce: number;
  } | null>(null);

  const activeEvent = useMemo(() => {
    if (activeEvents.length === 0) return null;
    if (activeEventSlug) {
      const matched = activeEvents.find((e) => e.slug === activeEventSlug);
      if (matched) return matched;
    }
    return activeEvents[0]!;
  }, [activeEvents, activeEventSlug]);

  const eventActs = useMemo(
    () => (activeEvent ? getEventActs(activeEvent) : []),
    [activeEvent]
  );

  const activeAct = useMemo(() => {
    if (eventActs.length === 0) return null;
    return eventActs.find((a) => a.actIndex === eventActIndex) ?? eventActs[0]!;
  }, [eventActs, eventActIndex]);

  const activeEventStageBaseline = useMemo(() => {
    if (!activeAct || activeAct.stages.length === 0) return null;
    if (eventStageId) {
      const found = activeAct.stages.find((s) => s.id === eventStageId);
      if (found) return found;
    }
    return activeAct.stages[0]!;
  }, [activeAct, eventStageId]);

  useEffect(() => {
    if (activeAct && !activeAct.stages.some((s) => s.id === eventStageId)) {
      setEventStageId(activeAct.stages[0]?.id ?? null);
    }
  }, [activeAct, eventStageId]);

  const tsNodes = useMemo(
    () => getThresholdSimulationNodes(tsDifficulty, CANONICAL_ROTATIONS.rotations),
    [tsDifficulty]
  );

  const activeTsNodeBaseline = useMemo(() => {
    if (tsNodes.length === 0) return null;
    return tsNodes.find((n) => n.nodeIndex === tsNodeIndex) ?? tsNodes[0]!;
  }, [tsNodes, tsNodeIndex]);

  useEffect(() => {
    if (tsNodes.length > 0 && !tsNodes.some((n) => n.nodeIndex === tsNodeIndex)) {
      setTsNodeIndex(tsNodes[0]!.nodeIndex ?? 1);
    }
  }, [tsNodes, tsNodeIndex]);

  const canonicalShiyuPreset = useMemo(
    () => getShiyuPreset(shiyuSubMode, CANONICAL_ROTATIONS.rotations),
    [shiyuSubMode]
  );

  const canonicalDaTrialPreset = useMemo(
    () =>
      getDeadlyAssaultPreset('trial', CANONICAL_ROTATIONS.rotations) ??
      CANONICAL_ROTATIONS.rotations.find((r) => r.mode === 'deadly-assault')!,
    []
  );

  const canonicalDaAdversityPreset = useMemo(
    () => getDeadlyAssaultPreset('adversity', CANONICAL_ROTATIONS.rotations),
    []
  );

  const canonicalDaPreset =
    daSubMode === 'adversity'
      ? (canonicalDaAdversityPreset ?? canonicalDaTrialPreset)
      : canonicalDaTrialPreset;

  const canonicalAsPreset = useMemo(
    () =>
      getAnnihilationSimulacrumPreset(
        asDifficulty,
        CANONICAL_ROTATIONS.rotations
      ),
    [asDifficulty]
  );

  const { presetsByMode, presetsById } = useEndgameSessionState();

  const resolvedTab: EndgameTopTabId =
    activeEndgameTab === 'event' && activeEvents.length === 0
      ? 'shiyu-defense'
      : activeEndgameTab;

  useEffect(() => {
    if (resolvedTab === 'event' && activeEvent) {
      markEventSeen(activeEvent.id);
    }
  }, [resolvedTab, activeEvent]);

  const canonicalBaseline: EndgamePreset | null = useMemo(() => {
    switch (resolvedTab) {
      case 'shiyu-defense':
        return canonicalShiyuPreset;
      case 'deadly-assault':
        return canonicalDaPreset;
      case 'threshold-simulation':
        return activeTsNodeBaseline;
      case 'annihilation-simulacrum':
        return canonicalAsPreset;
      case 'event':
        return activeEventStageBaseline;
      case 'custom':
        return null;
    }
  }, [
    resolvedTab,
    canonicalShiyuPreset,
    canonicalDaPreset,
    activeTsNodeBaseline,
    canonicalAsPreset,
    activeEventStageBaseline,
  ]);

  const currentPreset: EndgamePreset = useMemo(() => {
    if (resolvedTab === 'custom') return presetsByMode.custom;
    if (resolvedTab === 'shiyu-defense') {
      return presetsByMode[
        shiyuSubMode === 'frontier-4' ? 'shiyu-frontier-4' : 'shiyu-frontier-5'
      ];
    }
    if (resolvedTab === 'deadly-assault') {
      if (daSubMode === 'adversity' && canonicalDaAdversityPreset) {
        return (
          presetsById[canonicalDaAdversityPreset.id] ??
          canonicalDaAdversityPreset
        );
      }
      return presetsByMode['deadly-assault'];
    }
    if (canonicalBaseline) {
      return presetsById[canonicalBaseline.id] ?? canonicalBaseline;
    }
    return presetsByMode.custom;
  }, [
    resolvedTab,
    shiyuSubMode,
    daSubMode,
    canonicalDaAdversityPreset,
    canonicalBaseline,
    presetsByMode,
    presetsById,
  ]);

  const isEdited =
    canonicalBaseline !== null &&
    isPresetModified(currentPreset, canonicalBaseline);

  // Custom mode preset save/load state
  const [customPresetName, setCustomPresetName] = useState<string>(
    () => presetsByMode.custom.name || 'Custom 3-Team Setup'
  );
  const [loadedCustomPresetId, setLoadedCustomPresetId] = useState<string | null>(
    null
  );
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  // Global solver controls
  const [onlyIncludeBuilt, setOnlyIncludeBuilt] = useState<boolean>(
    () => builtIds.length > 0
  );
  const [onlyIncludeReleased, setOnlyIncludeReleased] = useState<boolean>(true);
  const [minStrengthInput, setMinStrengthInput] = useState<string>('');
  const [maxOptions, setMaxOptions] = useState<10 | 25 | 50>(10);

  const [solveMeta, setSolveMeta] = useState<{
    solving: boolean;
    computeTimeMs: number | null;
    candidateTeamsEvaluated: number;
    combinationsCount: number;
  }>({
    solving: false,
    computeTimeMs: null,
    candidateTeamsEvaluated: 0,
    combinationsCount: 0,
  });

  const parsedMinStrength = useMemo(() => {
    const trimmed = minStrengthInput.trim();
    if (!trimmed) return undefined;
    const val = Number(trimmed);
    return Number.isFinite(val) ? val : undefined;
  }, [minStrengthInput]);

  const isTrialMode = currentPreset.trialInvestmentMode === 'm0w1';
  const allowReuse = currentPreset.allowAgentReuseAcrossSlots === true;
  const trialBuffByCharId = useMemo(
    () =>
      new Map(
        (currentPreset.trialAgentBuffs ?? []).map((tb) => [tb.characterId, tb])
      ),
    [currentPreset.trialAgentBuffs]
  );

  const crossStagePinConflicts = useMemo(
    () =>
      allowReuse
        ? new Map<string, number[]>()
        : findCrossStagePinConflicts(currentPreset.slots),
    [currentPreset.slots, allowReuse]
  );

  const updateCurrentPreset = (
    updater: (prev: EndgamePreset) => EndgamePreset
  ) => {
    if (resolvedTab === 'custom') {
      updateEndgameSessionPreset('custom', updater);
    } else if (resolvedTab === 'shiyu-defense') {
      updateEndgameSessionPreset(
        shiyuSubMode === 'frontier-4' ? 'shiyu-frontier-4' : 'shiyu-frontier-5',
        updater
      );
    } else if (resolvedTab === 'deadly-assault') {
      if (daSubMode === 'adversity' && canonicalDaAdversityPreset) {
        updateEndgameSessionPresetById(
          canonicalDaAdversityPreset.id,
          canonicalDaAdversityPreset,
          updater
        );
      } else {
        updateEndgameSessionPreset('deadly-assault', updater);
      }
    } else if (canonicalBaseline) {
      updateEndgameSessionPresetById(
        canonicalBaseline.id,
        canonicalBaseline,
        updater
      );
    }
  };

  const handleUpdateSlot = (slotIndex: number, nextSlot: EndgameStageSlot) => {
    updateCurrentPreset((prev) => ({
      ...prev,
      slots: prev.slots.map((s, idx) => (idx === slotIndex ? nextSlot : s)),
    }));
  };

  const handleResetToCanonical = () => {
    if (resolvedTab === 'custom') return;
    if (resolvedTab === 'shiyu-defense') {
      resetEndgameSessionMode(
        shiyuSubMode === 'frontier-4' ? 'shiyu-frontier-4' : 'shiyu-frontier-5'
      );
    } else if (resolvedTab === 'deadly-assault') {
      if (daSubMode === 'adversity' && canonicalDaAdversityPreset) {
        resetEndgameSessionPresetById(
          canonicalDaAdversityPreset.id,
          canonicalDaAdversityPreset
        );
      } else {
        resetEndgameSessionMode('deadly-assault');
      }
    } else if (canonicalBaseline) {
      resetEndgameSessionPresetById(canonicalBaseline.id, canonicalBaseline);
    }
  };

  const handleCustomTeamCountChange = (nextCount: 1 | 2 | 3 | 4 | 5) => {
    updateEndgameSessionPreset('custom', (prev) =>
      resizePresetSlots(prev, nextCount)
    );
  };

  const handleLoadThresholdSimulation = () => {
    const threshold = getThresholdSimulationPreset(CANONICAL_ROTATIONS.rotations);
    setEndgameSessionPreset('custom', threshold);
    setCustomPresetName(threshold.name);
    setLoadedCustomPresetId(null);
    setSaveFeedback('Loaded Threshold Simulation preset');
  };

  const handleSaveCustomPreset = (saveAsNew = false) => {
    const toSave = buildUserCustomPresetForSave(
      presetsByMode.custom,
      customPresetName,
      saveAsNew ? null : loadedCustomPresetId
    );
    upsertCustomEndgamePreset(toSave);
    setLoadedCustomPresetId(toSave.id);
    setCustomPresetName(toSave.name);
    setEndgameSessionPreset('custom', cloneEndgamePreset(toSave));
    setSaveFeedback(`Saved "${toSave.name}"`);
  };

  const handleLoadUserPreset = (preset: EndgamePreset) => {
    const cloned = cloneEndgamePreset(preset);
    setEndgameSessionPreset('custom', cloned);
    setCustomPresetName(cloned.name);
    setLoadedCustomPresetId(cloned.id);
    setSaveFeedback(`Loaded "${cloned.name}"`);
  };

  const handleDeleteUserPreset = (presetId: string) => {
    deleteCustomEndgamePreset(presetId);
    if (loadedCustomPresetId === presetId) {
      setLoadedCustomPresetId(null);
    }
  };

  const handleClearAllPinsAndBans = () => {
    updateCurrentPreset((prev) => ({
      ...prev,
      slots: prev.slots.map(clearSlotPinAndBan),
    }));
  };

  const modeTabs: TabItem<EndgameTopTabId>[] = useMemo(() => {
    const base: TabItem<EndgameTopTabId>[] = [
      {
        id: 'shiyu-defense',
        label: 'Shiyu Defense',
        badge: shiyuSubMode === 'frontier-4' ? 'F4' : 'F5',
      },
      {
        id: 'deadly-assault',
        label: 'Deadly Assault',
        badge: daSubMode === 'adversity' ? 'Adv' : 'Trial',
      },
      {
        id: 'threshold-simulation',
        label: 'Threshold Simulation',
        badge: tsDifficulty === 'easy' ? 'Easy' : 'Hard',
      },
      {
        id: 'annihilation-simulacrum',
        label: 'Annihilation Simulacrum',
        badge: asDifficulty === 'standard' ? 'Std' : 'Ext',
      },
    ];
    if (activeEvents.length > 0) {
      base.push({
        id: 'event',
        label: activeEvent ? `Event: ${activeEvent.name}` : 'Event',
        badge: 'Live',
      });
    }
    base.push({
      id: 'custom',
      label: 'Custom (1–5 Teams)',
      badge: `${presetsByMode.custom.teamCount}T`,
    });
    return base;
  }, [
    shiyuSubMode,
    daSubMode,
    tsDifficulty,
    asDifficulty,
    activeEvents.length,
    activeEvent,
    presetsByMode.custom.teamCount,
  ]);

  const maxOptionsControl = useMemo(
    () =>
      MAX_COMBINATIONS_OPTIONS.map((num) => ({
        value: String(num) as '10' | '25' | '50',
        label: String(num),
      })),
    []
  );

  const stageGridClass = useMemo(() => {
    const len = currentPreset.slots.length;
    if (len <= 1) {
      return 'grid grid-cols-1 gap-4';
    }
    if (len === 2 || len === 4) {
      return 'grid grid-cols-1 gap-4 min-[1080px]:grid-cols-2';
    }
    return 'grid grid-cols-1 gap-4 min-[1080px]:grid-cols-2 min-[1440px]:grid-cols-3';
  }, [currentPreset.slots.length]);

  const showBuffOptions =
    resolvedTab === 'deadly-assault' ||
    resolvedTab === 'threshold-simulation' ||
    resolvedTab === 'custom';

  const activeLoadedPresetExists = Boolean(
    loadedCustomPresetId &&
      customEndgamePresets.some((p) => p.id === loadedCustomPresetId)
  );

  return (
    <div className="space-y-4" data-testid="endgame-view">
      {/* Header & Top-Level Stage Tabs */}
      <Card variant="default" padding="md" hazardAccent>
        <div className="space-y-3 pt-0.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <EndgameIcon
                  size={20}
                  className="text-[var(--accent-primary-text)]"
                />
                <h1 className="font-display text-lg font-bold tracking-wider text-[var(--text-primary)] sm:text-xl">
                  Stages &amp; Endgame Optimizer
                </h1>
                {currentPreset.updatedAt ? (
                  <Badge variant="outline" mono>
                    Updated {currentPreset.updatedAt.slice(0, 10)}
                  </Badge>
                ) : null}
                {isTrialMode ? (
                  <Badge variant="info">Trial · Lv.60 M0W1</Badge>
                ) : null}
                {allowReuse ? (
                  <Badge variant="accent">Reuse Allowed</Badge>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {allowReuse
                  ? `Independent per-boss solver across ${currentPreset.teamCount} bosses — the same trial team can clear multiple bosses.`
                  : currentPreset.teamCount === 1
                    ? 'Ranks the strongest single-team lineups across boss weaknesses, mechanics, pins/bans, and selectable buffs.'
                    : `Branch-and-bound solver finding the strongest non-overlapping ${currentPreset.teamCount}-team clear across stage weaknesses, mechanics, pins/bans, and selectable buffs.`}
              </p>
            </div>

            {resolvedTab !== 'custom' ? (
              <div className="flex flex-wrap items-center gap-2">
                {isEdited ? (
                  <>
                    <Badge variant="warning">Edited</Badge>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleResetToCanonical}
                      leftIcon={<ResetIcon size={14} />}
                    >
                      Reset Stage to Canonical
                    </Button>
                  </>
                ) : (
                  <Badge variant="success" dot>
                    {resolvedTab === 'event'
                      ? 'Active Event'
                      : 'Canonical Rotation Active'}
                  </Badge>
                )}
              </div>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleLoadThresholdSimulation}
                leftIcon={<SparklesIcon size={14} />}
              >
                Load Threshold Simulation
              </Button>
            )}
          </div>

          <Tabs
            items={modeTabs}
            value={resolvedTab}
            onChange={(nextTab) => {
              if (nextTab === 'event' && activeEvent) {
                markEventSeen(activeEvent.id);
              }
              setActiveEndgameTab(
                nextTab,
                nextTab === 'event' ? activeEvent?.slug ?? null : null
              );
            }}
            variant="street"
            ariaLabel="Stage modes"
          />

          {/* Shiyu Defense Sub-Mode Toggle */}
          {resolvedTab === 'shiyu-defense' ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
              <SegmentedControl
                ariaLabel="Shiyu Defense frontier"
                size="sm"
                value={shiyuSubMode}
                onChange={setShiyuSubMode}
                options={[
                  { value: 'frontier-5', label: 'Frontier 5 (3 Teams)' },
                  { value: 'frontier-4', label: 'Frontier 4 (2 Teams)' },
                ]}
              />
              <span className="text-xs text-[var(--text-secondary)]">
                Requires {shiyuSubMode === 'frontier-4' ? 6 : 9} distinct agents with zero overlap.
              </span>
            </div>
          ) : null}

          {/* Deadly Assault Sub-Mode Toggle */}
          {resolvedTab === 'deadly-assault' ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
              <SegmentedControl
                ariaLabel="Deadly Assault mode"
                size="sm"
                value={daSubMode}
                onChange={setDaSubMode}
                options={[
                  { value: 'trial', label: 'Trial (3 Teams)' },
                  { value: 'adversity', label: 'Adversity (1 Team)' },
                ]}
              />
              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <InfoIcon size={13} className="shrink-0 text-[var(--status-info)]" />
                {daSubMode === 'adversity'
                  ? '1 High-Risk boss unlocked at 9★ Trial — reuse any agents from Trial with the same selectable buffs (30,000 pts for 3★).'
                  : 'Requires 9 distinct agents across 3 bosses with selectable buffs.'}
              </span>
            </div>
          ) : null}

          {/* Threshold Simulation Sub-Controls */}
          {resolvedTab === 'threshold-simulation' ? (
            <div className="space-y-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SegmentedControl
                  ariaLabel="Threshold Simulation difficulty"
                  size="sm"
                  value={tsDifficulty}
                  onChange={setTsDifficulty}
                  options={[
                    { value: 'easy', label: 'Easy Mode' },
                    {
                      value: 'hard',
                      label: `Hard Mode · ${
                        getThresholdSimulationNodes('hard', CANONICAL_ROTATIONS.rotations)[0]
                          ?.subtitle ?? 'Myriad Endgame'
                      }`,
                    },
                  ]}
                />
                <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                  <InfoIcon size={13} className="shrink-0 text-[var(--status-info)]" />
                  {tsDifficulty === 'easy'
                    ? 'Easy Mode offers in-game trial agents; toggle Only Built off to preview full options.'
                    : 'Hard Mode uses your personal roster with selectable buffs across 4–5 teams.'}
                </span>
              </div>
              {tsNodes.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Threshold Simulation nodes">
                  {tsNodes.map((node) => {
                    const idx = node.nodeIndex ?? 1;
                    const active = idx === (activeTsNodeBaseline?.nodeIndex ?? 1);
                    return (
                      <button
                        key={node.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setTsNodeIndex(idx)}
                        className={[
                          'st-touch-adaptive min-h-[34px] rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors',
                          active
                            ? 'border-[var(--border-active)] bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        ].join(' ')}
                      >
                        {node.nodeLabel ?? `Node ${idx} · ${node.teamCount}T`}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Annihilation Simulacrum Sub-Controls + Extreme 12-Agent Pool */}
          {resolvedTab === 'annihilation-simulacrum' ? (
            <div className="space-y-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SegmentedControl
                  ariaLabel="Annihilation Simulacrum difficulty"
                  size="sm"
                  value={asDifficulty}
                  onChange={setAsDifficulty}
                  options={[
                    { value: 'standard', label: 'Standard (All Released)' },
                    { value: 'extreme', label: 'Extreme (12 Trial Pool)' },
                  ]}
                />
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                  <Badge variant="info">100% Trial Agents · Lv.60 M0W1</Badge>
                  <Badge variant="outline">Same team may clear all 3 bosses</Badge>
                </div>
              </div>

              {asDifficulty === 'extreme' &&
              currentPreset.allowedCharacterIds &&
              currentPreset.allowedCharacterIds.length > 0 ? (
                <div className="space-y-2 border-t border-[var(--border-default)] pt-2.5">
                  <div className="text-xs font-bold tracking-wider text-[var(--text-secondary)]">
                    Trial Agent Pool ({currentPreset.allowedCharacterIds.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {currentPreset.allowedCharacterIds.map((cid) => {
                      const char = charactersById.get(cid);
                      const tb = trialBuffByCharId.get(cid);
                      return (
                        <button
                          key={cid}
                          type="button"
                          onClick={() => openCharacterDetail(cid)}
                          title={tb ? tb.description : `Open ${char?.name ?? cid} details`}
                          className={[
                            'inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 text-xs font-semibold transition-colors',
                            tb
                              ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--text-primary)]'
                              : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-active)]',
                          ].join(' ')}
                        >
                          {tb ? (
                            <SparklesIcon
                              size={12}
                              className="text-[var(--accent-primary-text)]"
                            />
                          ) : null}
                          <span>{char?.name ?? cid}</span>
                          {char ? (
                            <>
                              <AttributeBadge attribute={char.attribute} size="sm" iconOnly />
                              <SpecialtyBadge specialty={char.specialty} size="sm" iconOnly />
                            </>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                  {currentPreset.trialAgentBuffs &&
                  currentPreset.trialAgentBuffs.length > 0 ? (
                    <ul className="space-y-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--text-secondary)]">
                      {currentPreset.trialAgentBuffs.map((tb) => (
                        <li key={tb.characterId}>
                          <strong className="text-[var(--accent-primary-text)]">
                            {tb.characterName}:
                          </strong>{' '}
                          {tb.description}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Limited-Time Event Selector & Caveat Banner */}
          {resolvedTab === 'event' && activeEvent ? (
            <div className="space-y-3 rounded-sm border border-[var(--border-active)] bg-[var(--bg-subtle)] p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-sm font-bold text-[var(--text-primary)]">
                      {activeEvent.name}
                    </span>
                    {activeEvent.version ? (
                      <Badge variant="accent">v{activeEvent.version}</Badge>
                    ) : null}
                    <Badge variant="outline" mono>
                      {activeEvent.startDate} – {activeEvent.endDate}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {activeEvent.description}
                  </p>
                </div>
              </div>

              <div
                role="note"
                className="flex items-start gap-2 rounded-sm border border-[var(--status-warning)] bg-[color-mix(in_srgb,var(--status-warning)_10%,transparent)] px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                <InfoIcon
                  size={15}
                  className="mt-0.5 shrink-0 text-[var(--status-warning)]"
                />
                <span>{activeEvent.caveat}</span>
              </div>

              {eventActs.length > 0 ? (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Event acts">
                  {eventActs.map((act) => {
                    const active = act.actIndex === activeAct?.actIndex;
                    return (
                      <button
                        key={act.actIndex}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setEventActIndex(act.actIndex)}
                        className={[
                          'st-touch-adaptive min-h-[34px] rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors',
                          active
                            ? 'border-[var(--border-active)] bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        ].join(' ')}
                      >
                        Act {act.actIndex}: {act.actName}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {activeAct ? (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Act commissions">
                  {activeAct.stages.map((st) => {
                    const active = st.id === activeEventStageBaseline?.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setEventStageId(st.id)}
                        className={[
                          'inline-flex flex-wrap items-center gap-1.5 rounded-sm border px-2.5 py-1.5 text-left text-xs font-semibold transition-colors',
                          active
                            ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                        ].join(' ')}
                      >
                        <Badge
                          variant={st.commissionType === 'primary' ? 'accent' : 'default'}
                          size="sm"
                        >
                          {st.commissionType === 'primary' ? 'Primary' : 'Secondary'}
                        </Badge>
                        {st.archetype ? (
                          <Badge variant="info" size="sm">
                            {st.archetype}
                          </Badge>
                        ) : null}
                        <span>{st.name}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Custom Mode Preset Bar */}
          {resolvedTab === 'custom' ? (
            <div className="space-y-3 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
                    Team Count:
                  </span>
                  <div
                    role="group"
                    aria-label="Custom team count"
                    className="inline-flex rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-0.5 gap-0.5"
                  >
                    {CUSTOM_TEAM_COUNTS.map((count) => {
                      const active = currentPreset.teamCount === count;
                      return (
                        <button
                          key={count}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleCustomTeamCountChange(count)}
                          className={[
                            'st-touch-adaptive font-mono-num min-h-[36px] min-w-[38px] rounded-sm px-2.5 text-xs font-bold transition-colors',
                            active
                              ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]',
                          ].join(' ')}
                        >
                          {count}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
                  <input
                    type="text"
                    value={customPresetName}
                    onChange={(e) => {
                      setCustomPresetName(e.target.value);
                      setSaveFeedback(null);
                    }}
                    placeholder="Preset name..."
                    aria-label="Custom endgame preset name"
                    className="st-touch-adaptive min-h-[38px] min-w-[180px] flex-1 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none sm:max-w-xs"
                  />
                  {activeLoadedPresetExists ? (
                    <>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => handleSaveCustomPreset(false)}
                        leftIcon={<CheckIcon size={14} />}
                      >
                        Update Preset
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleSaveCustomPreset(true)}
                        leftIcon={<PlusIcon size={14} />}
                      >
                        Save as New
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleSaveCustomPreset(false)}
                      leftIcon={<PlusIcon size={14} />}
                    >
                      Save Preset
                    </Button>
                  )}
                </div>
              </div>

              {saveFeedback ? (
                <div className="text-xs font-medium text-[var(--status-success)]">
                  {saveFeedback}
                </div>
              ) : null}

              <div className="space-y-1.5 border-t border-[var(--border-default)] pt-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-display font-bold tracking-wider text-[var(--text-secondary)]">
                    Saved Custom Presets ({customEndgamePresets.length})
                  </span>
                  <span className="text-[var(--text-muted)]">
                    Synced with your User Profile
                  </span>
                </div>

                {customEndgamePresets.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No saved presets yet. Configure your stages and click &ldquo;Save Preset&rdquo; to store reusable setups.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {customEndgamePresets.map((saved) => {
                      const isLoaded = loadedCustomPresetId === saved.id;
                      return (
                        <div
                          key={saved.id}
                          className={[
                            'inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 text-xs',
                            isLoaded
                              ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)]'
                              : 'border-[var(--border-default)] bg-[var(--bg-surface)]',
                          ].join(' ')}
                        >
                          <button
                            type="button"
                            onClick={() => handleLoadUserPreset(saved)}
                            className="st-touch-adaptive inline-flex items-center gap-1.5 px-1 text-left font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary-text)]"
                          >
                            <span>{saved.name}</span>
                            <span className="font-mono-num rounded-sm bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)]">
                              {saved.teamCount}T
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteUserPreset(saved.id)}
                            aria-label={`Delete preset ${saved.name}`}
                            className="st-touch-adaptive-icon inline-flex min-h-[30px] min-w-[30px] items-center justify-center rounded-sm text-[var(--status-danger)] hover:bg-[color-mix(in_srgb,var(--status-danger)_14%,transparent)]"
                          >
                            <TrashIcon size={13} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* Global Solver Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {isTrialMode ? (
                <Badge variant="info">
                  Pool: {currentPreset.allowedCharacterIds
                    ? `${currentPreset.allowedCharacterIds.length} Trial Agents`
                    : 'All Released Trial Agents'}
                </Badge>
              ) : (
                <button
                  type="button"
                  role="switch"
                  aria-checked={onlyIncludeBuilt}
                  onClick={() => setOnlyIncludeBuilt((prev) => !prev)}
                  className={[
                    'st-touch-adaptive inline-flex items-center gap-2 rounded-sm border px-3 py-1.5 text-xs font-semibold transition-colors',
                    onlyIncludeBuilt
                      ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  ].join(' ')}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      onlyIncludeBuilt
                        ? 'bg-[var(--status-success)]'
                        : 'bg-[var(--border-strong)]'
                    }`}
                    aria-hidden="true"
                  />
                  <span>Only Built ({builtIds.length})</span>
                </button>
              )}

              <button
                type="button"
                role="switch"
                aria-checked={onlyIncludeReleased}
                onClick={() => setOnlyIncludeReleased((prev) => !prev)}
                className={[
                  'st-touch-adaptive inline-flex items-center gap-2 rounded-sm border px-3 py-1.5 text-xs font-semibold transition-colors',
                  onlyIncludeReleased
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    onlyIncludeReleased
                      ? 'bg-[var(--status-info)]'
                      : 'bg-[var(--border-strong)]'
                  }`}
                  aria-hidden="true"
                />
                <span>Only Released</span>
              </button>

              <label className="inline-flex items-center gap-1.5 text-xs">
                <span className="font-semibold text-[var(--text-secondary)]">
                  Min Team Strength
                </span>
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  value={minStrengthInput}
                  onChange={(e) => setMinStrengthInput(e.target.value)}
                  placeholder="Any (>3)"
                  aria-label="Min Team Strength"
                  className="st-touch-adaptive font-mono-num min-h-[36px] w-24 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
                />
              </label>

              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Max Combinations
                </span>
                <SegmentedControl
                  ariaLabel="Max Combinations"
                  size="sm"
                  options={maxOptionsControl}
                  value={String(maxOptions) as '10' | '25' | '50'}
                  onChange={(val) =>
                    setMaxOptions(Number(val) as 10 | 25 | 50)
                  }
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {isTrialMode ? (
                <Badge variant="outline">M0W1 Trial Baseline</Badge>
              ) : (
                <InvestmentModeToggle
                  applyInvestments={applyInvestments}
                  onToggle={setApplyInvestments}
                  investments={investments}
                  compact
                />
              )}
              <Badge
                variant={solveMeta.solving || !ready ? 'info' : 'default'}
                mono
                dot={solveMeta.solving || !ready}
              >
                {!ready
                  ? 'Engine Initializing'
                  : solveMeta.solving
                    ? 'Solving...'
                    : solveMeta.computeTimeMs !== null
                      ? `Solve: ${solveMeta.computeTimeMs.toFixed(1)} ms`
                      : 'Ready'}
              </Badge>
            </div>
          </div>
        </div>
      </Card>

      {/* Per-Stage Configuration Cards Grid (Condensed by Default on Canonical Presets) */}
      <section aria-label="Stage Configurations" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[var(--text-secondary)]">
              Stage Configurations
            </h2>
            <Badge variant="outline" size="sm" mono>
              {currentPreset.slots.length}{' '}
              {currentPreset.slots.length === 1 ? 'stage' : 'stages'}
            </Badge>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                setStageExpandSignal((prev) => ({
                  expanded: true,
                  nonce: (prev?.nonce ?? 0) + 1,
                }))
              }
            >
              Expand All
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                setStageExpandSignal((prev) => ({
                  expanded: false,
                  nonce: (prev?.nonce ?? 0) + 1,
                }))
              }
            >
              Condense All
            </Button>
          </div>
        </div>

        <div className={stageGridClass}>
          {currentPreset.slots.map((slot, index) => (
            <StageSlotCard
              key={`${currentPreset.id}-${slot.id}-${index}`}
              slot={slot}
              slotIndex={index}
              characters={characters}
              charactersById={charactersById}
              builtIdSet={builtIdSet}
              allowedCharacterIds={currentPreset.allowedCharacterIds}
              crossStagePinConflicts={crossStagePinConflicts}
              baselineSlot={canonicalBaseline?.slots[index] ?? null}
              defaultExpanded={resolvedTab === 'custom'}
              expandAllSignal={stageExpandSignal}
              onChange={(nextSlot) => handleUpdateSlot(index, nextSlot)}
            />
          ))}
        </div>
      </section>

      {/* Selectable Buff Options (Deadly Assault, Threshold Simulation & Custom) */}
      {showBuffOptions ? (
        <BuffOptionsEditor
          key={`buffs-${resolvedTab}-${currentPreset.id}`}
          buffOptions={currentPreset.buffOptions ?? []}
          allowDuplicateBuffOptions={
            currentPreset.allowDuplicateBuffOptions !== false
          }
          defaultOpen={resolvedTab === 'custom'}
          onChangeBuffOptions={(nextOpts) =>
            updateCurrentPreset((prev) => ({
              ...prev,
              buffOptions: nextOpts,
            }))
          }
          onChangeAllowDuplicates={(allow) =>
            updateCurrentPreset((prev) => ({
              ...prev,
              allowDuplicateBuffOptions: allow,
            }))
          }
        />
      ) : null}

      {/* Solver Results */}
      <DistinctTeamsResultsList
        slots={currentPreset.slots}
        buffOptions={showBuffOptions ? currentPreset.buffOptions : undefined}
        allowDuplicateBuffOptions={
          currentPreset.allowDuplicateBuffOptions !== false
        }
        allowedCharacterIds={currentPreset.allowedCharacterIds}
        allowAgentReuseAcrossSlots={currentPreset.allowAgentReuseAcrossSlots}
        trialInvestmentMode={currentPreset.trialInvestmentMode}
        onlyIncludeBuilt={isTrialMode ? false : onlyIncludeBuilt}
        onlyIncludeReleased={onlyIncludeReleased}
        minTeamStrength={parsedMinStrength}
        maxOptions={maxOptions}
        characters={characters}
        charactersById={charactersById}
        builtIdSet={builtIdSet}
        onSolveMetaChange={setSolveMeta}
        onPreviewAllAgents={() => setOnlyIncludeBuilt(false)}
        onIncludeUnreleased={() => setOnlyIncludeReleased(false)}
        onClearMinStrength={() => setMinStrengthInput('')}
        onClearPinsAndBans={handleClearAllPinsAndBans}
      />
    </div>
  );
}
