import { useMemo, useState, type JSX } from 'react';
import {
  Badge,
  Button,
  Card,
  InvestmentModeToggle,
  SegmentedControl,
  Tabs,
  type TabItem,
} from '@/components/ui';
import { useOptimizer } from '@/context';
import { CANONICAL_ROTATIONS } from '@/data';
import {
  CheckIcon,
  EndgameIcon,
  PlusIcon,
  ResetIcon,
  SparklesIcon,
  TrashIcon,
} from '@/icons';
import { useMergedCharacters, useUserProfile } from '@/state';
import type {
  EndgameMode,
  EndgamePreset,
  EndgameStageSlot,
} from '@/types';
import { BuffOptionsEditor } from './BuffOptionsEditor';
import { DistinctTeamsResultsList } from './DistinctTeamsResultsList';
import { StageSlotCard } from './StageSlotCard';
import {
  CUSTOM_TEAM_COUNTS,
  ENDGAME_MODE_METAS,
  MAX_COMBINATIONS_OPTIONS,
  buildUserCustomPresetForSave,
  clearSlotPinAndBan,
  cloneEndgamePreset,
  createDefaultCustomPreset,
  findCrossStagePinConflicts,
  getCanonicalPresetForMode,
  getLatestEndgameMode,
  getThresholdSimulationPreset,
  isPresetModified,
  resizePresetSlots,
} from './endgameHelpers';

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
  const { ready } = useOptimizer();

  const [activeMode, setActiveMode] = useState<EndgameMode>(() =>
    getLatestEndgameMode(CANONICAL_ROTATIONS.rotations)
  );

  const canonicalByMode = useMemo<Record<Exclude<EndgameMode, 'custom'>, EndgamePreset>>(
    () => ({
      'shiyu-frontier-4': getCanonicalPresetForMode(
        'shiyu-frontier-4',
        CANONICAL_ROTATIONS.rotations
      ),
      'shiyu-frontier-5': getCanonicalPresetForMode(
        'shiyu-frontier-5',
        CANONICAL_ROTATIONS.rotations
      ),
      'deadly-assault': getCanonicalPresetForMode(
        'deadly-assault',
        CANONICAL_ROTATIONS.rotations
      ),
    }),
    []
  );

  const [presetsByMode, setPresetsByMode] = useState<Record<EndgameMode, EndgamePreset>>(
    () => ({
      'shiyu-frontier-4': cloneEndgamePreset(canonicalByMode['shiyu-frontier-4']),
      'shiyu-frontier-5': cloneEndgamePreset(canonicalByMode['shiyu-frontier-5']),
      'deadly-assault': cloneEndgamePreset(canonicalByMode['deadly-assault']),
      custom: createDefaultCustomPreset(3),
    })
  );

  // Custom mode preset save/load state
  const [customPresetName, setCustomPresetName] = useState<string>(
    'Custom 3-Team Setup'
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

  const currentPreset = presetsByMode[activeMode];
  const canonicalBaseline =
    activeMode === 'custom' ? null : canonicalByMode[activeMode];
  const isEdited =
    canonicalBaseline !== null &&
    isPresetModified(currentPreset, canonicalBaseline);

  const parsedMinStrength = useMemo(() => {
    const trimmed = minStrengthInput.trim();
    if (!trimmed) return undefined;
    const val = Number(trimmed);
    return Number.isFinite(val) ? val : undefined;
  }, [minStrengthInput]);

  const crossStagePinConflicts = useMemo(
    () => findCrossStagePinConflicts(currentPreset.slots),
    [currentPreset.slots]
  );

  const updateCurrentPreset = (
    updater: (prev: EndgamePreset) => EndgamePreset
  ) => {
    setPresetsByMode((prev) => ({
      ...prev,
      [activeMode]: updater(prev[activeMode]),
    }));
  };

  const handleUpdateSlot = (slotIndex: number, nextSlot: EndgameStageSlot) => {
    updateCurrentPreset((prev) => ({
      ...prev,
      slots: prev.slots.map((s, idx) => (idx === slotIndex ? nextSlot : s)),
    }));
  };

  const handleResetToCanonical = () => {
    if (activeMode === 'custom') return;
    setPresetsByMode((prev) => ({
      ...prev,
      [activeMode]: cloneEndgamePreset(canonicalByMode[activeMode]),
    }));
  };

  const handleCustomTeamCountChange = (nextCount: 1 | 2 | 3 | 4 | 5) => {
    setPresetsByMode((prev) => ({
      ...prev,
      custom: resizePresetSlots(prev.custom, nextCount),
    }));
  };

  const handleLoadThresholdSimulation = () => {
    const threshold = getThresholdSimulationPreset(CANONICAL_ROTATIONS.rotations);
    setPresetsByMode((prev) => ({
      ...prev,
      custom: threshold,
    }));
    setCustomPresetName(threshold.name);
    setLoadedCustomPresetId(null);
    setSaveFeedback('Loaded Threshold Simulation (5 Teams)');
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
    setPresetsByMode((prev) => ({
      ...prev,
      custom: cloneEndgamePreset(toSave),
    }));
    setSaveFeedback(`Saved "${toSave.name}"`);
  };

  const handleLoadUserPreset = (preset: EndgamePreset) => {
    const cloned = cloneEndgamePreset(preset);
    setPresetsByMode((prev) => ({
      ...prev,
      custom: cloned,
    }));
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

  const modeTabs: TabItem<EndgameMode>[] = useMemo(
    () =>
      ENDGAME_MODE_METAS.map((meta) => ({
        id: meta.id,
        label: meta.label,
        shortLabel: meta.shortLabel,
        badge:
          meta.id === 'custom'
            ? `${presetsByMode.custom.teamCount}T`
            : `${meta.defaultTeamCount}T`,
      })),
    [presetsByMode.custom.teamCount]
  );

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
      return 'grid grid-cols-1 gap-4 min-[600px]:grid-cols-2';
    }
    return 'grid grid-cols-1 gap-4 min-[600px]:grid-cols-2 min-[1200px]:grid-cols-3';
  }, [currentPreset.slots.length]);

  const showBuffOptions =
    activeMode === 'deadly-assault' || activeMode === 'custom';

  const activeLoadedPresetExists = Boolean(
    loadedCustomPresetId &&
      customEndgamePresets.some((p) => p.id === loadedCustomPresetId)
  );

  return (
    <div className="space-y-4" data-testid="endgame-view">
      {/* Header & Mode Tabs */}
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
                  Endgame Multi-Team Optimizer
                </h1>
                {currentPreset.updatedAt ? (
                  <Badge variant="outline" mono>
                    Updated {currentPreset.updatedAt.slice(0, 10)}
                  </Badge>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Branch-and-bound solver finding the strongest non-overlapping{' '}
                {currentPreset.teamCount}-team clear across stage weaknesses,
                mechanics, pins/bans, and selectable buffs.
              </p>
            </div>

            {activeMode !== 'custom' ? (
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
                    Canonical Rotation Active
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
                Load Threshold Simulation (5 Teams)
              </Button>
            )}
          </div>

          <Tabs
            items={modeTabs}
            value={activeMode}
            onChange={setActiveMode}
            variant="street"
            ariaLabel="Endgame modes"
          />

          {/* Custom Mode Preset Bar */}
          {activeMode === 'custom' ? (
            <div className="space-y-3 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Team Count Selector 1..5 */}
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

                {/* Save Custom Preset Input & Actions */}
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

              {/* Saved User Presets List */}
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

            {/* Investment Mode Toggle + Live Solver Compute-Time Readout */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <InvestmentModeToggle
                applyInvestments={applyInvestments}
                onToggle={setApplyInvestments}
                investments={investments}
                compact
              />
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

      {/* Per-Stage Configuration Cards Grid */}
      <section aria-label="Stage Configurations" className={stageGridClass}>
        {currentPreset.slots.map((slot, index) => (
          <StageSlotCard
            key={`${activeMode}-${slot.id}-${index}`}
            slot={slot}
            slotIndex={index}
            characters={characters}
            charactersById={charactersById}
            builtIdSet={builtIdSet}
            crossStagePinConflicts={crossStagePinConflicts}
            baselineSlot={canonicalBaseline?.slots[index] ?? null}
            onChange={(nextSlot) => handleUpdateSlot(index, nextSlot)}
          />
        ))}
      </section>

      {/* Selectable Buff Options (Deadly Assault & Custom) */}
      {showBuffOptions ? (
        <BuffOptionsEditor
          buffOptions={currentPreset.buffOptions ?? []}
          allowDuplicateBuffOptions={
            currentPreset.allowDuplicateBuffOptions !== false
          }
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

      {/* Branch-and-Bound Optimal Clear Results */}
      <DistinctTeamsResultsList
        slots={currentPreset.slots}
        buffOptions={showBuffOptions ? currentPreset.buffOptions : undefined}
        allowDuplicateBuffOptions={
          currentPreset.allowDuplicateBuffOptions !== false
        }
        onlyIncludeBuilt={onlyIncludeBuilt}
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
