import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type JSX,
} from 'react';
import { Badge, Button, Card, CardContent } from '@/components/ui';
import { useOptimizer } from '@/context';
import { CANONICAL_ROTATIONS, DEFAULT_TIER_LIST_PARAMS } from '@/data';
import {
  AUTO_META_TOP_PERCENTS,
  DEFAULT_META_AUTO_TOP_PERCENT,
  ENGINE_CONSTANT_KEYS,
  ENGINE_CONSTANT_SPECS,
  STAT_CALIBRATIONS,
  resolveEffectiveMetaFlexibilityCurve,
  resolveEffectiveMetaMode,
  resolveEffectiveTopTeamAggregation,
  resolveEffectiveTopTeamMode,
  resolveEffectiveWheelchairPenaltyTolerance,
  resolveEffectiveWheelchairPenaltyWeight,
} from '@/engine';
import { ResetIcon } from '@/icons';
import { useMergedCharacters, useUserProfile } from '@/state';
import type {
  AbBalanceDiffResult,
  Character,
  EndgamePreset,
  EngineConstantKey,
  MetaFlexibilityCurve,
  MetaThresholdMode,
  StatEffectKey,
  TopTeamAggregationMode,
  TopTeamSelectionMode,
} from '@/types';
import { LabCharacterDraftEditor } from './LabCharacterDraftEditor';
import {
  AB_DIFF_SCENARIOS,
  CALIBRATION_DISPLAY_SPECS,
  applyLabDraftPatches,
  applyLabDraftTierListOverrides,
  applySingleCharacterDraftPatch,
  buildAbDiffScenarioInvestments,
  formatCalibrationPercentDelta,
  formatUnitMultiplier,
  getReferenceStrengthValue,
  parseLabDraftImportJson,
  serializeLabDraftJson,
  unitMultiplierFromReferenceStrength,
  type AbDiffScenarioId,
} from './labHelpers';
import {
  resetAllAbDiffDrafts,
  resetAllLabCalibrationOverrides,
  resetAllLabEngineOverrides,
  resetAllLabTierListOverrides,
  resetLabCalibrationOverride,
  resetLabDraftCharacter,
  resetLabDraftCharacterField,
  resetLabEngineOverride,
  resetLabTierListOverride,
  setLabCalibrationOverride,
  setLabDraftCharacterField,
  setLabEngineOverride,
  setLabTierListOverride,
  updateAbDiffSession,
  useLabSessionState,
} from './labSessionStore';

const CALIBRATION_KEYS = Object.keys(STAT_CALIBRATIONS) as StatEffectKey[];

export interface AbBalanceDiffPanelProps {
  isActive?: boolean;
}

function downloadJsonFile(filename: string, content: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

interface CalibrationWeightInputProps {
  ariaLabel: string;
  step: number;
  value: number;
  onCommit: (nextReferenceStrength: number) => void;
}

function CalibrationWeightInput({
  ariaLabel,
  step,
  value,
  onCommit,
}: CalibrationWeightInputProps): JSX.Element {
  const formatted = String(value);
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(formatted);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  return (
    <input
      type="number"
      aria-label={ariaLabel}
      step={step}
      value={focused ? draft : formatted}
      onFocus={() => {
        setFocused(true);
        setDraft(formatted);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === '' || raw === '-' || raw === '.' || raw === '-.') {
          return;
        }
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) {
          onCommit(parsed);
        }
      }}
      onBlur={() => {
        setFocused(false);
        const trimmed = draft.trim();
        if (trimmed === '') {
          setDraft(formatted);
          return;
        }
        const parsed = Number(trimmed);
        if (Number.isFinite(parsed)) {
          onCommit(parsed);
        } else {
          setDraft(formatted);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      className="font-mono-num min-h-[32px] w-24 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 text-right text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
    />
  );
}

export function AbBalanceDiffPanel({
  isActive = true,
}: AbBalanceDiffPanelProps): JSX.Element {
  const { ready, engineRevision, runAbBalanceDiff } = useOptimizer();
  const { characters, charactersById } = useMergedCharacters();
  const {
    tierListParams,
    setTierListParams,
    customEndgamePresets,
    investments,
  } = useUserProfile();
  const { abDiff } = useLabSessionState();

  const {
    draftPatches,
    calibrationOverrides,
    engineOverrides,
    tierListOverrides,
    scenarioId,
    activeEditorTab,
  } = abDiff;

  const presets = useMemo<EndgamePreset[]>(() => {
    const active = CANONICAL_ROTATIONS.rotations.filter((r) => r.active);
    const seen = new Set(active.map((p) => p.id));
    const list = [...active];
    for (const c of customEndgamePresets) {
      if (!seen.has(c.id)) list.push(c);
    }
    return list;
  }, [customEndgamePresets]);

  const selectedCharId =
    abDiff.selectedCharId && charactersById.has(abDiff.selectedCharId)
      ? abDiff.selectedCharId
      : (characters[0]?.id ?? 'miyabi');

  const onlyIncludeBuilt =
    abDiff.onlyIncludeBuilt ?? tierListParams.onlyIncludeBuilt;
  const onlyIncludeReleased =
    abDiff.onlyIncludeReleased ?? tierListParams.onlyIncludeReleased;
  const defaultPresetId =
    presets.find((p) => p.active)?.id ?? presets[0]?.id ?? 'none';
  const selectedPresetId = abDiff.selectedPresetId ?? defaultPresetId;

  const [result, setResult] = useState<AbBalanceDiffResult | null>(null);
  const [lastRunScenario, setLastRunScenario] =
    useState<AbDiffScenarioId | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportCopied, setExportCopied] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importFeedback, setImportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    warnings: string[];
  } | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  const draftCharacters = useMemo<Character[]>(
    () => applyLabDraftPatches(characters, draftPatches),
    [characters, draftPatches]
  );

  const draftTierListParams = useMemo(
    () => applyLabDraftTierListOverrides(tierListParams, tierListOverrides),
    [tierListParams, tierListOverrides]
  );

  const activeBaseChar = charactersById.get(selectedCharId) ?? characters[0];
  const activePatch = activeBaseChar ? (draftPatches[activeBaseChar.id] ?? {}) : {};
  const activeDraftChar = useMemo<Character | undefined>(
    () =>
      activeBaseChar
        ? applySingleCharacterDraftPatch(activeBaseChar, activePatch)
        : undefined,
    [activeBaseChar, activePatch]
  );

  const draftCalibCount = Object.keys(calibrationOverrides).length;
  const draftEngineCount = Object.keys(engineOverrides).length;
  const draftTierKnobCount = Object.keys(tierListOverrides).length;
  const draftCharCount = Object.keys(draftPatches).length;
  const totalDraftFieldEdits = useMemo(
    () =>
      Object.values(draftPatches).reduce(
        (acc, patch) => acc + Object.keys(patch).length,
        0
      ),
    [draftPatches]
  );

  const selectedScenarioMeta =
    AB_DIFF_SCENARIOS.find((s) => s.id === scenarioId) ?? AB_DIFF_SCENARIOS[0]!;

  const selectedEndgame = useMemo(
    () => presets.find((p) => p.id === selectedPresetId),
    [presets, selectedPresetId]
  );

  const executeDiff = useCallback(
    (overrideScenarioId?: AbDiffScenarioId) => {
      if (!ready) return;
      const targetScenario = overrideScenarioId ?? scenarioId;
      const scenarioInv = buildAbDiffScenarioInvestments(
        targetScenario,
        draftCharacters,
        investments
      );

      setLoading(true);
      setError(null);

      runAbBalanceDiff({
        draftCharacters,
        draftCalibrationOverrides:
          draftCalibCount > 0 ? calibrationOverrides : undefined,
        draftEngineOverrides:
          draftEngineCount > 0 ? engineOverrides : undefined,
        draftTierListParams:
          draftTierKnobCount > 0 ? draftTierListParams : undefined,
        ...scenarioInv,
        tierListParams,
        onlyIncludeBuilt,
        onlyIncludeReleased,
        ...(selectedEndgame
          ? {
              endgameRequest: {
                presetId: selectedEndgame.id,
                presetName: selectedEndgame.name,
                request: {
                  slots: selectedEndgame.slots,
                  buffOptions: selectedEndgame.buffOptions,
                  allowDuplicateBuffOptions:
                    selectedEndgame.allowDuplicateBuffOptions,
                  onlyIncludeBuilt,
                  onlyIncludeReleased,
                  maxOptions: 1,
                },
              },
            }
          : {}),
      })
        .then((res) => {
          setResult(res);
          setLastRunScenario(targetScenario);
          setLoading(false);
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        });
    },
    [
      ready,
      scenarioId,
      draftCharacters,
      investments,
      draftCalibCount,
      calibrationOverrides,
      draftEngineCount,
      engineOverrides,
      draftTierKnobCount,
      draftTierListParams,
      tierListParams,
      onlyIncludeBuilt,
      onlyIncludeReleased,
      selectedEndgame,
      runAbBalanceDiff,
    ]
  );

  // Auto-run initial diff once panel is visible and engine becomes ready
  useEffect(() => {
    if (isActive && ready && result === null && !loading) {
      executeDiff();
    }
  }, [isActive, ready, engineRevision]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelectScenario = (nextScenario: AbDiffScenarioId) => {
    updateAbDiffSession((prev) => ({ ...prev, scenarioId: nextScenario }));
    if (ready) {
      executeDiff(nextScenario);
    }
  };

  const draftExportJson = useMemo(
    () =>
      serializeLabDraftJson({
        draftPatches,
        calibrationOverrides,
        engineOverrides,
        tierListOverrides,
        scenarioId,
      }),
    [
      draftPatches,
      calibrationOverrides,
      engineOverrides,
      tierListOverrides,
      scenarioId,
    ]
  );

  const handleCopyDraftJson = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(draftExportJson);
        setExportCopied(true);
        window.setTimeout(() => setExportCopied(false), 1800);
      }
    } catch {
      // Ignore clipboard permission errors cleanly
    }
  };

  const handleDownloadDraftJson = () => {
    downloadJsonFile('zzz-lab-balance-draft.json', draftExportJson);
  };

  const applyImportedDraft = (rawText: string, mode: 'replace' | 'merge') => {
    const parsed = parseLabDraftImportJson(rawText, charactersById);
    if (parsed.error) {
      setImportFeedback({
        type: 'error',
        message: parsed.error,
        warnings: parsed.warnings,
      });
      return;
    }

    updateAbDiffSession((prev) => {
      if (mode === 'replace') {
        return {
          ...prev,
          draftPatches: parsed.draftPatches,
          calibrationOverrides: parsed.calibrationOverrides,
          engineOverrides: parsed.engineOverrides,
          tierListOverrides: parsed.tierListOverrides,
          scenarioId: parsed.scenarioId ?? prev.scenarioId,
          selectedCharId:
            Object.keys(parsed.draftPatches)[0] ?? prev.selectedCharId,
        };
      }

      const mergedPatches = { ...prev.draftPatches };
      for (const [charId, patch] of Object.entries(parsed.draftPatches)) {
        mergedPatches[charId] = {
          ...(mergedPatches[charId] ?? {}),
          ...patch,
        };
      }
      return {
        ...prev,
        draftPatches: mergedPatches,
        calibrationOverrides: {
          ...prev.calibrationOverrides,
          ...parsed.calibrationOverrides,
        },
        engineOverrides: {
          ...prev.engineOverrides,
          ...parsed.engineOverrides,
        },
        tierListOverrides: {
          ...prev.tierListOverrides,
          ...parsed.tierListOverrides,
        },
        scenarioId: parsed.scenarioId ?? prev.scenarioId,
        selectedCharId:
          Object.keys(parsed.draftPatches)[0] ?? prev.selectedCharId,
      };
    });

    setImportFeedback({
      type: 'success',
      message: `Loaded ${parsed.appliedPatchCount} agent field edit(s), ${parsed.appliedCalibrationCount} calibration override(s), ${parsed.appliedEngineCount} engine constant(s), and ${parsed.appliedTierListCount} tier knob(s) (${mode}). Click Run A/B Diff to evaluate.`,
      warnings: parsed.warnings,
    });
  };

  const handleImportFileChange = async (
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setImportText(text);
      applyImportedDraft(text, 'replace');
    } catch (err) {
      setImportFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Failed to read JSON file.',
        warnings: [],
      });
    } finally {
      event.target.value = '';
    }
  };

  const hasAnyDraftChanges =
    draftCharCount > 0 ||
    draftCalibCount > 0 ||
    draftEngineCount > 0 ||
    draftTierKnobCount > 0 ||
    scenarioId !== 'custom';

  return (
    <div className="space-y-4" data-testid="ab-balance-diff-panel">
      {/* Draft Controls */}
      <Card variant="default" padding="md">
        <CardContent className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
                A/B Balance Diff (Isolated Worker Engine)
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Compare your live baseline against investment scenarios, full character draft edits, calibration weights, engine constants, and draft Tier List knobs without mutating active state.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default" mono>
                {draftCharCount} agent(s) ({totalDraftFieldEdits} edits) ·{' '}
                {draftCalibCount} calib · {draftEngineCount} engine ·{' '}
                {draftTierKnobCount} tier
              </Badge>
              {hasAnyDraftChanges ? (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<ResetIcon size={12} />}
                  onClick={resetAllAbDiffDrafts}
                >
                  Reset All Drafts
                </Button>
              ) : null}
              <Button
                variant="primary"
                size="sm"
                disabled={!ready || loading}
                onClick={() => executeDiff()}
              >
                {loading ? 'Running Diff...' : 'Run A/B Diff'}
              </Button>
            </div>
          </div>

          {/* 1-Click Comparison Scenarios */}
          <div
            className="space-y-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5"
            data-testid="ab-comparison-scenarios"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                Comparison Scenarios
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                {selectedScenarioMeta.description}
              </span>
            </div>
            <div
              className="flex flex-wrap gap-1.5"
              role="radiogroup"
              aria-label="A/B diff comparison scenario"
            >
              {AB_DIFF_SCENARIOS.map((sc) => {
                const active = sc.id === scenarioId;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleSelectScenario(sc.id)}
                    className={[
                      'st-touch-adaptive min-h-[34px] rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors',
                      active
                        ? 'border-[var(--border-active)] bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    {sc.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Full Character Draft Editor */}
          {activeBaseChar && activeDraftChar ? (
            <LabCharacterDraftEditor
              characters={characters}
              selectedCharId={activeBaseChar.id}
              onSelectCharId={(charId) =>
                updateAbDiffSession((prev) => ({
                  ...prev,
                  selectedCharId: charId,
                }))
              }
              activeTab={activeEditorTab}
              onChangeTab={(tab) =>
                updateAbDiffSession((prev) => ({
                  ...prev,
                  activeEditorTab: tab,
                }))
              }
              baseCharacter={activeBaseChar}
              draftCharacter={activeDraftChar}
              activePatch={activePatch}
              allDraftPatches={draftPatches}
              onSetField={(fieldPath, value) =>
                setLabDraftCharacterField(
                  activeBaseChar.id,
                  fieldPath,
                  value,
                  activeBaseChar
                )
              }
              onResetField={(fieldPath) =>
                resetLabDraftCharacterField(activeBaseChar.id, fieldPath)
              }
              onResetAgent={resetLabDraftCharacter}
            />
          ) : null}

          {/* Scope & Endgame Preset */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              aria-pressed={onlyIncludeBuilt}
              onClick={() =>
                updateAbDiffSession((prev) => ({
                  ...prev,
                  onlyIncludeBuilt: !(
                    prev.onlyIncludeBuilt ?? tierListParams.onlyIncludeBuilt
                  ),
                }))
              }
              className={`min-h-[38px] rounded-sm border px-3 text-xs font-semibold ${
                onlyIncludeBuilt
                  ? 'border-[var(--status-success)] bg-[color-mix(in_srgb,var(--status-success)_14%,transparent)] text-[var(--status-success)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              {onlyIncludeBuilt ? 'Scope: Only Built' : 'Scope: Full Roster'}
            </button>

            <button
              type="button"
              aria-pressed={onlyIncludeReleased}
              onClick={() =>
                updateAbDiffSession((prev) => ({
                  ...prev,
                  onlyIncludeReleased: !(
                    prev.onlyIncludeReleased ??
                    tierListParams.onlyIncludeReleased
                  ),
                }))
              }
              className={`min-h-[38px] rounded-sm border px-3 text-xs font-semibold ${
                onlyIncludeReleased
                  ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              {onlyIncludeReleased ? 'Released Only' : 'Include Unreleased'}
            </button>

            <select
              aria-label="Endgame preset for clear diff"
              value={selectedPresetId}
              onChange={(e) =>
                updateAbDiffSession((prev) => ({
                  ...prev,
                  selectedPresetId: e.target.value,
                }))
              }
              className="min-h-[38px] rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)]"
            >
              <option value="none">No Endgame Clear Diff</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  Endgame: {p.name}
                </option>
              ))}
            </select>
          </div>

          {/* Global Stat Calibration Weights (Advanced) */}
          <details
            className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3"
            data-testid="ab-calibration-weights"
          >
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <span>Global Stat Calibration Weights (Advanced)</span>
              <Badge
                variant={draftCalibCount > 0 ? 'accent' : 'default'}
                size="sm"
                mono
              >
                {draftCalibCount > 0
                  ? `${draftCalibCount} overridden`
                  : 'All Default'}
              </Badge>
            </summary>

            <div className="mt-2.5 space-y-2.5 border-t border-[var(--border-default)] pt-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                <span>
                  Controls how much Team Strength the engine awards per in-game stat value across all structured Stat Buff cards (e.g., +100% DMG Bonus = +1.00 strength by default).
                </span>
                {draftCalibCount > 0 ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<ResetIcon size={12} />}
                    onClick={resetAllLabCalibrationOverrides}
                  >
                    Reset Calibration Weights
                  </Button>
                ) : null}
              </div>

              <div className="grid max-h-80 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                {CALIBRATION_KEYS.map((key) => {
                  const entry = STAT_CALIBRATIONS[key];
                  const displayMeta = CALIBRATION_DISPLAY_SPECS[key];
                  const currentMult =
                    calibrationOverrides[key] ?? entry.multiplier;
                  const referenceStrength = getReferenceStrengthValue(
                    key,
                    currentMult
                  );
                  const deltaInfo = formatCalibrationPercentDelta(
                    key,
                    calibrationOverrides[key]
                  );

                  return (
                    <div
                      key={key}
                      className={[
                        'flex flex-col gap-1.5 rounded-sm border p-2.5 text-xs transition-colors',
                        deltaInfo.isChanged
                          ? 'border-[color-mix(in_srgb,var(--border-active)_60%,var(--border-default))] bg-[color-mix(in_srgb,var(--accent-primary-soft)_40%,var(--bg-surface))]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)]',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate font-semibold text-[var(--text-primary)]">
                          {entry.label}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span
                            className={[
                              'font-mono-num rounded-sm px-1.5 py-0.5 text-[11px] font-bold',
                              !deltaInfo.isChanged
                                ? 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                                : deltaInfo.deltaPct > 0
                                  ? 'bg-[color-mix(in_srgb,var(--status-success)_16%,transparent)] text-[var(--status-success)]'
                                  : 'bg-[color-mix(in_srgb,var(--status-danger)_16%,transparent)] text-[var(--status-danger)]',
                            ].join(' ')}
                          >
                            {deltaInfo.label}
                          </span>
                          {deltaInfo.isChanged ? (
                            <button
                              type="button"
                              onClick={() => resetLabCalibrationOverride(key)}
                              aria-label={`Reset ${entry.label} calibration`}
                              className="text-[11px] font-medium text-[var(--accent-primary-text)] hover:underline"
                            >
                              Reset
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <label className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                          {displayMeta.referenceUnitText}:
                        </span>
                        <CalibrationWeightInput
                          ariaLabel={`${entry.label} (${displayMeta.referenceUnitText})`}
                          step={displayMeta.inputStep}
                          value={referenceStrength}
                          onCommit={(val) =>
                            setLabCalibrationOverride(
                              key,
                              unitMultiplierFromReferenceStrength(key, val)
                            )
                          }
                        />
                      </label>

                      <div className="flex flex-wrap items-center justify-between gap-1 font-mono-num text-[11px] text-[var(--text-muted)]">
                        <span>
                          Weight ×{formatUnitMultiplier(currentMult)} (def ×
                          {formatUnitMultiplier(entry.multiplier)})
                        </span>
                        {entry.teamVar ? (
                          <span className="truncate">{entry.teamVar}</span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </details>

          {/* Global Engine Constants (Advanced) */}
          <details
            className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3"
            data-testid="ab-engine-constants"
          >
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <span>Global Engine Constants (Advanced)</span>
              <Badge
                variant={draftEngineCount > 0 ? 'accent' : 'default'}
                size="sm"
                mono
              >
                {draftEngineCount > 0
                  ? `${draftEngineCount} overridden`
                  : 'All Default'}
              </Badge>
            </summary>

            <div className="mt-2.5 space-y-2.5 border-t border-[var(--border-default)] pt-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                <span>
                  Overrides core engine multipliers and crowding/penalty thresholds in the isolated A/B worker (Laceration, Sharp, Damage Crowding, Stun Window, Elemental Mod, Sum 5 penalties).
                </span>
                {draftEngineCount > 0 ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<ResetIcon size={12} />}
                    onClick={resetAllLabEngineOverrides}
                  >
                    Reset Engine Constants
                  </Button>
                ) : null}
              </div>

              <div className="grid max-h-80 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                {ENGINE_CONSTANT_KEYS.map((key: EngineConstantKey) => {
                  const spec = ENGINE_CONSTANT_SPECS[key];
                  const overrideVal = engineOverrides[key];
                  const currentVal = overrideVal ?? spec.defaultValue;
                  const isChanged =
                    overrideVal !== undefined &&
                    Math.abs(overrideVal - spec.defaultValue) >= 1e-9;
                  const delta = currentVal - spec.defaultValue;
                  const deltaLabel = isChanged
                    ? `${delta >= 0 ? '+' : ''}${formatUnitMultiplier(delta)}`
                    : 'Default';

                  return (
                    <div
                      key={key}
                      className={[
                        'flex flex-col gap-1.5 rounded-sm border p-2.5 text-xs transition-colors',
                        isChanged
                          ? 'border-[color-mix(in_srgb,var(--border-active)_60%,var(--border-default))] bg-[color-mix(in_srgb,var(--accent-primary-soft)_40%,var(--bg-surface))]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)]',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className="truncate font-semibold text-[var(--text-primary)]"
                          title={spec.description}
                        >
                          {spec.label}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span
                            className={[
                              'font-mono-num rounded-sm px-1.5 py-0.5 text-[11px] font-bold',
                              !isChanged
                                ? 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                                : delta > 0
                                  ? 'bg-[color-mix(in_srgb,var(--status-success)_16%,transparent)] text-[var(--status-success)]'
                                  : 'bg-[color-mix(in_srgb,var(--status-danger)_16%,transparent)] text-[var(--status-danger)]',
                            ].join(' ')}
                          >
                            {deltaLabel}
                          </span>
                          {isChanged ? (
                            <button
                              type="button"
                              onClick={() => resetLabEngineOverride(key)}
                              aria-label={`Reset ${spec.label}`}
                              className="text-[11px] font-medium text-[var(--accent-primary-text)] hover:underline"
                            >
                              Reset
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <label className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                          Value:
                        </span>
                        <CalibrationWeightInput
                          ariaLabel={spec.label}
                          step={spec.step}
                          value={currentVal}
                          onCommit={(val) =>
                            setLabEngineOverride(
                              key,
                              Math.min(spec.max, Math.max(spec.min, val))
                            )
                          }
                        />
                      </label>

                      <div className="flex flex-wrap items-center justify-between gap-1 font-mono-num text-[11px] text-[var(--text-muted)]">
                        <span>
                          Default {formatUnitMultiplier(spec.defaultValue)}
                        </span>
                        <span className="truncate">{spec.key}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </details>

          {/* Draft Tier List Knobs (Advanced) */}
          {(() => {
            const baseMetaMode = resolveEffectiveMetaMode(tierListParams);
            const draftMetaMode = resolveEffectiveMetaMode(draftTierListParams);
            const baseAutoPct =
              tierListParams.metaAutoTopPercent ?? DEFAULT_META_AUTO_TOP_PERCENT;
            const draftAutoPct =
              draftTierListParams.metaAutoTopPercent ??
              DEFAULT_META_AUTO_TOP_PERCENT;
            const baseTopMode = resolveEffectiveTopTeamMode(tierListParams);
            const draftTopMode =
              resolveEffectiveTopTeamMode(draftTierListParams);
            const baseTopRank =
              tierListParams.topTeamRank ??
              DEFAULT_TIER_LIST_PARAMS.topTeamRank ??
              3;
            const draftTopRank =
              draftTierListParams.topTeamRank ??
              DEFAULT_TIER_LIST_PARAMS.topTeamRank ??
              3;
            const baseTopAgg =
              resolveEffectiveTopTeamAggregation(tierListParams);
            const draftTopAgg =
              resolveEffectiveTopTeamAggregation(draftTierListParams);
            const baseFlexCurve =
              resolveEffectiveMetaFlexibilityCurve(tierListParams);
            const draftFlexCurve =
              resolveEffectiveMetaFlexibilityCurve(draftTierListParams);
            const baseWcWeight =
              resolveEffectiveWheelchairPenaltyWeight(tierListParams);
            const draftWcWeight =
              resolveEffectiveWheelchairPenaltyWeight(draftTierListParams);
            const baseWcTol =
              resolveEffectiveWheelchairPenaltyTolerance(tierListParams);
            const draftWcTol =
              resolveEffectiveWheelchairPenaltyTolerance(draftTierListParams);

            const metaChanged =
              Object.hasOwn(tierListOverrides, 'metaThresholdMode') ||
              Object.hasOwn(tierListOverrides, 'metaAutoTopPercent') ||
              Object.hasOwn(tierListOverrides, 'metaStrengthThreshold');
            const flexChanged = Object.hasOwn(
              tierListOverrides,
              'metaFlexibilityCurve'
            );
            const weightChanged = Object.hasOwn(
              tierListOverrides,
              'tierScoreStrongerWeight'
            );
            const topModeChanged =
              Object.hasOwn(tierListOverrides, 'topTeamMode') ||
              Object.hasOwn(tierListOverrides, 'topTeamRank') ||
              Object.hasOwn(tierListOverrides, 'topXPercentStrongestTeam');
            const aggChanged = Object.hasOwn(
              tierListOverrides,
              'topTeamAggregation'
            );
            const wcChanged =
              Object.hasOwn(tierListOverrides, 'wheelchairPenaltyWeight') ||
              Object.hasOwn(tierListOverrides, 'wheelchairPenaltyTolerance');

            return (
              <details
                className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3"
                data-testid="ab-tier-list-knobs"
              >
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  <span>Draft Tier List Knobs (Advanced)</span>
                  <Badge
                    variant={draftTierKnobCount > 0 ? 'accent' : 'default'}
                    size="sm"
                    mono
                  >
                    {draftTierKnobCount > 0
                      ? `${draftTierKnobCount} overridden`
                      : 'Matches Live Profile'}
                  </Badge>
                </summary>

                <div className="mt-2.5 space-y-2.5 border-t border-[var(--border-default)] pt-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                    <span>
                      Override Tier List ranking parameters on the Draft side
                      only to A/B test Meta threshold, flexibility curve,
                      stronger-metric weight, Top-N team aggregation, and
                      wheelchair penalty against your live settings.
                    </span>
                    {draftTierKnobCount > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setTierListParams(draftTierListParams);
                            resetAllLabTierListOverrides();
                          }}
                        >
                          Apply to Live Tier List
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon={<ResetIcon size={12} />}
                          onClick={resetAllLabTierListOverrides}
                        >
                          Reset Tier Knobs
                        </Button>
                      </div>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {/* 1. Meta Threshold Mode & Cutoff */}
                    <div
                      className={[
                        'flex flex-col gap-1.5 rounded-sm border p-2.5 text-xs transition-colors',
                        metaChanged
                          ? 'border-[color-mix(in_srgb,var(--border-active)_60%,var(--border-default))] bg-[color-mix(in_srgb,var(--accent-primary-soft)_40%,var(--bg-surface))]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)]',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-semibold text-[var(--text-primary)]">
                          Meta Threshold
                        </span>
                        {metaChanged ? (
                          <button
                            type="button"
                            onClick={() => {
                              resetLabTierListOverride('metaThresholdMode');
                              resetLabTierListOverride('metaAutoTopPercent');
                              resetLabTierListOverride('metaStrengthThreshold');
                            }}
                            className="text-[11px] font-medium text-[var(--accent-primary-text)] hover:underline"
                          >
                            Reset
                          </button>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(['auto', 'custom'] as readonly MetaThresholdMode[]).map(
                          (m) => {
                            const active = draftMetaMode === m;
                            return (
                              <button
                                key={m}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  setLabTierListOverride(
                                    'metaThresholdMode',
                                    m,
                                    baseMetaMode
                                  )
                                }
                                className={[
                                  'rounded-sm border px-2 py-1 text-[11px] font-semibold transition-colors',
                                  active
                                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                                    : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]',
                                ].join(' ')}
                              >
                                {m === 'auto' ? 'Auto %' : 'Custom'}
                              </button>
                            );
                          }
                        )}
                        {draftMetaMode === 'auto' ? (
                          <select
                            aria-label="Draft auto meta threshold percentage"
                            value={String(draftAutoPct)}
                            onChange={(e) => {
                              setLabTierListOverride(
                                'metaThresholdMode',
                                'auto',
                                baseMetaMode
                              );
                              setLabTierListOverride(
                                'metaAutoTopPercent',
                                Number(e.target.value),
                                baseAutoPct
                              );
                            }}
                            className="font-mono-num min-h-[30px] rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 text-xs font-semibold text-[var(--text-primary)]"
                          >
                            {AUTO_META_TOP_PERCENTS.map((pct) => (
                              <option key={pct} value={String(pct)}>
                                Top {Number((pct * 100).toFixed(1))}%
                              </option>
                            ))}
                          </select>
                        ) : (
                          <CalibrationWeightInput
                            ariaLabel="Draft custom meta strength threshold"
                            step={0.5}
                            value={draftTierListParams.metaStrengthThreshold}
                            onCommit={(val) =>
                              setLabTierListOverride(
                                'metaStrengthThreshold',
                                Math.max(0, Math.min(100, val)),
                                tierListParams.metaStrengthThreshold
                              )
                            }
                          />
                        )}
                      </div>
                      <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                        Live:{' '}
                        {baseMetaMode === 'auto'
                          ? `Auto Top ${Number((baseAutoPct * 100).toFixed(1))}%`
                          : `Custom ≥ ${tierListParams.metaStrengthThreshold}`}
                      </span>
                    </div>

                    {/* 2. Meta Flexibility Curve */}
                    <div
                      className={[
                        'flex flex-col gap-1.5 rounded-sm border p-2.5 text-xs transition-colors',
                        flexChanged
                          ? 'border-[color-mix(in_srgb,var(--border-active)_60%,var(--border-default))] bg-[color-mix(in_srgb,var(--accent-primary-soft)_40%,var(--bg-surface))]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)]',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-semibold text-[var(--text-primary)]">
                          Meta Flexibility Curve
                        </span>
                        {flexChanged ? (
                          <button
                            type="button"
                            onClick={() =>
                              resetLabTierListOverride('metaFlexibilityCurve')
                            }
                            className="text-[11px] font-medium text-[var(--accent-primary-text)] hover:underline"
                          >
                            Reset
                          </button>
                        ) : null}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { curve: 'sqrt', label: 'Sqrt (√)' },
                            { curve: 'linear', label: 'Linear' },
                          ] as ReadonlyArray<{
                            curve: MetaFlexibilityCurve;
                            label: string;
                          }>
                        ).map(({ curve, label }) => {
                          const active = draftFlexCurve === curve;
                          return (
                            <button
                              key={curve}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setLabTierListOverride(
                                  'metaFlexibilityCurve',
                                  curve,
                                  baseFlexCurve
                                )
                              }
                              className={[
                                'rounded-sm border px-2 py-1 text-[11px] font-semibold transition-colors',
                                active
                                  ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                                  : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]',
                              ].join(' ')}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                      <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                        Live: {baseFlexCurve === 'sqrt' ? 'Sqrt (√)' : 'Linear'}
                      </span>
                    </div>

                    {/* 3. Stronger Metric Weight */}
                    <div
                      className={[
                        'flex flex-col gap-1.5 rounded-sm border p-2.5 text-xs transition-colors',
                        weightChanged
                          ? 'border-[color-mix(in_srgb,var(--border-active)_60%,var(--border-default))] bg-[color-mix(in_srgb,var(--accent-primary-soft)_40%,var(--bg-surface))]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)]',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-semibold text-[var(--text-primary)]">
                          Stronger Metric Weight
                        </span>
                        {weightChanged ? (
                          <button
                            type="button"
                            onClick={() =>
                              resetLabTierListOverride('tierScoreStrongerWeight')
                            }
                            className="text-[11px] font-medium text-[var(--accent-primary-text)] hover:underline"
                          >
                            Reset
                          </button>
                        ) : null}
                      </div>
                      <label className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          Blend ({Math.round(draftTierListParams.tierScoreStrongerWeight * 100)}/
                          {Math.round((1 - draftTierListParams.tierScoreStrongerWeight) * 100)}):
                        </span>
                        <CalibrationWeightInput
                          ariaLabel="Draft stronger metric weight"
                          step={0.05}
                          value={draftTierListParams.tierScoreStrongerWeight}
                          onCommit={(val) =>
                            setLabTierListOverride(
                              'tierScoreStrongerWeight',
                              Math.max(0, Math.min(1, val)),
                              tierListParams.tierScoreStrongerWeight
                            )
                          }
                        />
                      </label>
                      <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                        Live: {tierListParams.tierScoreStrongerWeight}
                      </span>
                    </div>

                    {/* 4. Representative Team Selection */}
                    <div
                      className={[
                        'flex flex-col gap-1.5 rounded-sm border p-2.5 text-xs transition-colors',
                        topModeChanged
                          ? 'border-[color-mix(in_srgb,var(--border-active)_60%,var(--border-default))] bg-[color-mix(in_srgb,var(--accent-primary-soft)_40%,var(--bg-surface))]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)]',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-semibold text-[var(--text-primary)]">
                          Representative Team Cutoff
                        </span>
                        {topModeChanged ? (
                          <button
                            type="button"
                            onClick={() => {
                              resetLabTierListOverride('topTeamMode');
                              resetLabTierListOverride('topTeamRank');
                              resetLabTierListOverride(
                                'topXPercentStrongestTeam'
                              );
                            }}
                            className="text-[11px] font-medium text-[var(--accent-primary-text)] hover:underline"
                          >
                            Reset
                          </button>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(['rank', 'percent'] as readonly TopTeamSelectionMode[]).map(
                          (m) => {
                            const active = draftTopMode === m;
                            return (
                              <button
                                key={m}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  setLabTierListOverride(
                                    'topTeamMode',
                                    m,
                                    baseTopMode
                                  )
                                }
                                className={[
                                  'rounded-sm border px-2 py-1 text-[11px] font-semibold transition-colors',
                                  active
                                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                                    : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]',
                                ].join(' ')}
                              >
                                {m === 'rank' ? 'Top N' : 'Top %'}
                              </button>
                            );
                          }
                        )}
                        {draftTopMode === 'rank' ? (
                          <CalibrationWeightInput
                            ariaLabel="Draft representative top team rank"
                            step={1}
                            value={draftTopRank}
                            onCommit={(val) =>
                              setLabTierListOverride(
                                'topTeamRank',
                                Math.max(1, Math.min(100, Math.round(val))),
                                baseTopRank
                              )
                            }
                          />
                        ) : (
                          <CalibrationWeightInput
                            ariaLabel="Draft representative top team percent"
                            step={0.1}
                            value={Number(
                              (
                                draftTierListParams.topXPercentStrongestTeam *
                                100
                              ).toFixed(3)
                            )}
                            onCommit={(val) =>
                              setLabTierListOverride(
                                'topXPercentStrongestTeam',
                                Math.max(0, Math.min(1, val / 100)),
                                tierListParams.topXPercentStrongestTeam
                              )
                            }
                          />
                        )}
                      </div>
                      <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                        Live:{' '}
                        {baseTopMode === 'rank'
                          ? `Top ${baseTopRank}`
                          : `Top ${Number((tierListParams.topXPercentStrongestTeam * 100).toFixed(2))}%`}
                      </span>
                    </div>

                    {/* 5. Top-Team Aggregation */}
                    <div
                      className={[
                        'flex flex-col gap-1.5 rounded-sm border p-2.5 text-xs transition-colors',
                        aggChanged
                          ? 'border-[color-mix(in_srgb,var(--border-active)_60%,var(--border-default))] bg-[color-mix(in_srgb,var(--accent-primary-soft)_40%,var(--bg-surface))]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)]',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-semibold text-[var(--text-primary)]">
                          Top-Team Aggregation
                        </span>
                        {aggChanged ? (
                          <button
                            type="button"
                            onClick={() =>
                              resetLabTierListOverride('topTeamAggregation')
                            }
                            className="text-[11px] font-medium text-[var(--accent-primary-text)] hover:underline"
                          >
                            Reset
                          </button>
                        ) : null}
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { mode: 'mean', label: 'Top N Mean' },
                            { mode: 'weightedMean', label: 'Weighted Mean' },
                            { mode: 'nth', label: 'Exact #N' },
                          ] as ReadonlyArray<{
                            mode: TopTeamAggregationMode;
                            label: string;
                          }>
                        ).map(({ mode, label }) => {
                          const active = draftTopAgg === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setLabTierListOverride(
                                  'topTeamAggregation',
                                  mode,
                                  baseTopAgg
                                )
                              }
                              className={[
                                'rounded-sm border px-2 py-1 text-[11px] font-semibold transition-colors',
                                active
                                  ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                                  : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]',
                              ].join(' ')}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                      <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                        Live:{' '}
                        {baseTopAgg === 'mean'
                          ? 'Top N Mean'
                          : baseTopAgg === 'weightedMean'
                            ? 'Weighted Mean'
                            : 'Exact #N'}
                      </span>
                    </div>

                    {/* 6. Wheelchair Penalty */}
                    <div
                      className={[
                        'flex flex-col gap-1.5 rounded-sm border p-2.5 text-xs transition-colors',
                        wcChanged
                          ? 'border-[color-mix(in_srgb,var(--border-active)_60%,var(--border-default))] bg-[color-mix(in_srgb,var(--accent-primary-soft)_40%,var(--bg-surface))]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)]',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-semibold text-[var(--text-primary)]">
                          Wheelchair Penalty
                        </span>
                        {wcChanged ? (
                          <button
                            type="button"
                            onClick={() => {
                              resetLabTierListOverride('wheelchairPenaltyWeight');
                              resetLabTierListOverride(
                                'wheelchairPenaltyTolerance'
                              );
                            }}
                            className="text-[11px] font-medium text-[var(--accent-primary-text)] hover:underline"
                          >
                            Reset
                          </button>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1.5">
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            Weight:
                          </span>
                          <CalibrationWeightInput
                            ariaLabel="Draft wheelchair penalty weight"
                            step={0.05}
                            value={draftWcWeight}
                            onCommit={(val) =>
                              setLabTierListOverride(
                                'wheelchairPenaltyWeight',
                                Math.max(0, Math.min(1, val)),
                                baseWcWeight
                              )
                            }
                          />
                        </label>
                        <label className="flex items-center gap-1.5">
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            Tol:
                          </span>
                          <CalibrationWeightInput
                            ariaLabel="Draft wheelchair penalty tolerance"
                            step={0.25}
                            value={draftWcTol}
                            onCommit={(val) =>
                              setLabTierListOverride(
                                'wheelchairPenaltyTolerance',
                                Math.max(0, Math.min(10, val)),
                                baseWcTol
                              )
                            }
                          />
                        </label>
                      </div>
                      <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                        Live: Weight {baseWcWeight} · Tol {baseWcTol}
                      </span>
                    </div>
                  </div>
                </div>
              </details>
            );
          })()}

          {/* Import / Export Draft JSON Toolbar */}
          <div className="space-y-2.5 border-t border-[var(--border-default)] pt-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={handleCopyDraftJson}>
                  {exportCopied
                    ? 'Copied Draft JSON!'
                    : 'Export Draft JSON'}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleDownloadDraftJson}
                >
                  Download .json
                </Button>
                <Button
                  variant={importOpen ? 'secondary' : 'outline'}
                  size="sm"
                  onClick={() => setImportOpen((prev) => !prev)}
                >
                  {importOpen ? 'Close Import' : 'Import Draft JSON'}
                </Button>
              </div>
              {result ? (
                <span className="font-mono-num text-xs text-[var(--text-muted)]">
                  Computed in {result.computeTimeMs.toFixed(1)} ms
                </span>
              ) : null}
            </div>

            {importOpen ? (
              <div
                className="space-y-2 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-3"
                data-testid="ab-import-draft-panel"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Import Lab Draft or Maintainer Overrides JSON
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      ref={importFileRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handleImportFileChange}
                      className="hidden"
                      aria-label="Upload draft JSON file"
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => importFileRef.current?.click()}
                    >
                      Choose .json File
                    </Button>
                  </div>
                </div>

                <textarea
                  rows={5}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder='Paste JSON (e.g. { "draftCharacterPatches": { "miyabi": { "baseStrength": 7.5 } }, "draftCalibrationOverrides": { "dmgBonusPct": 0.012 } })'
                  aria-label="Draft JSON input"
                  className="font-mono-num w-full rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => applyImportedDraft(importText, 'replace')}
                  >
                    Replace Current Draft
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => applyImportedDraft(importText, 'merge')}
                  >
                    Merge Into Draft
                  </Button>
                </div>

                {importFeedback ? (
                  <div
                    className={[
                      'space-y-1 rounded-sm border px-2.5 py-2 text-xs',
                      importFeedback.type === 'error'
                        ? 'border-[var(--status-danger)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] text-[var(--status-danger)]'
                        : 'border-[var(--status-success)] bg-[color-mix(in_srgb,var(--status-success)_12%,transparent)] text-[var(--status-success)]',
                    ].join(' ')}
                  >
                    <div>{importFeedback.message}</div>
                    {importFeedback.warnings.length > 0 ? (
                      <ul className="list-disc pl-4 text-[11px] text-[var(--status-warning)]">
                        {importFeedback.warnings.slice(0, 8).map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {error ? (
        <div className="rounded-sm border border-[var(--status-danger)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] px-3 py-2 text-xs text-[var(--status-danger)]">
          {error}
        </div>
      ) : null}

      {result ? (
        <div className="space-y-4">
          {lastRunScenario ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[var(--text-secondary)]">
                  Active Diff Result:
                </span>
                <Badge variant="accent" size="sm">
                  {AB_DIFF_SCENARIOS.find((s) => s.id === lastRunScenario)
                    ?.label ?? lastRunScenario}
                </Badge>
              </div>
              <span className="font-mono-num text-[var(--text-muted)]">
                {result.tierMovers.length} tier mover(s) ·{' '}
                {result.topTeamShakeups.length} top squad(s) tracked
              </span>
            </div>
          ) : null}

          {/* Endgame Clear Diff */}
          {result.endgameDiff ? (
            <Card variant="default" padding="md">
              <CardContent className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                    Active Endgame #1 Clear Diff —{' '}
                    {result.endgameDiff.presetName}
                  </h4>
                  <div className="flex flex-wrap items-center gap-2 font-mono-num text-xs">
                    <span>
                      Total:{' '}
                      {result.endgameDiff.baselineTotalStrength?.toFixed(2) ??
                        '—'}{' '}
                      →{' '}
                      <strong>
                        {result.endgameDiff.draftTotalStrength?.toFixed(2) ??
                          '—'}
                      </strong>{' '}
                      <span
                        className={
                          result.endgameDiff.deltaTotalStrength > 0
                            ? 'text-[var(--status-success)]'
                            : result.endgameDiff.deltaTotalStrength < 0
                              ? 'text-[var(--status-danger)]'
                              : 'text-[var(--text-muted)]'
                        }
                      >
                        (
                        {result.endgameDiff.deltaTotalStrength >= 0 ? '+' : ''}
                        {result.endgameDiff.deltaTotalStrength.toFixed(2)})
                      </span>
                    </span>
                    <span>
                      Min:{' '}
                      {result.endgameDiff.baselineMinStrength?.toFixed(2) ?? '—'}{' '}
                      →{' '}
                      <strong>
                        {result.endgameDiff.draftMinStrength?.toFixed(2) ?? '—'}
                      </strong>
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : null}

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {/* Tier List Movers */}
            <Card variant="default" padding="md">
              <CardContent className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                    Tier List Movers ({result.tierMovers.length})
                  </h4>
                </div>
                {result.tierMovers.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No Tier List changes under current draft settings.
                  </p>
                ) : (
                  <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                    {result.tierMovers.slice(0, 30).map((m) => (
                      <div
                        key={m.characterId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-semibold text-[var(--text-primary)]">
                            {charactersById.get(m.characterId)?.name ??
                              m.characterId}
                          </span>
                          <span className="font-mono-num text-[var(--text-muted)]">
                            {m.oldTier} →{' '}
                            <strong className="text-[var(--text-primary)]">
                              {m.newTier}
                            </strong>
                          </span>
                        </div>
                        <div className="flex items-center gap-2 font-mono-num">
                          <span
                            className={
                              m.deltaTierScore > 0
                                ? 'font-bold text-[var(--status-success)]'
                                : m.deltaTierScore < 0
                                  ? 'font-bold text-[var(--status-danger)]'
                                  : 'text-[var(--text-muted)]'
                            }
                          >
                            {m.deltaTierScore >= 0 ? '+' : ''}
                            {m.deltaTierScore.toFixed(3)}
                          </span>
                          <span className="text-[var(--text-secondary)]">
                            Meta {m.deltaMetaTeams >= 0 ? '+' : ''}
                            {m.deltaMetaTeams}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Top-25 Team Shakeup */}
            <Card variant="default" padding="md">
              <CardContent className="space-y-2.5">
                <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                  Top-25 Squad Shakeup ({result.topTeamShakeups.length})
                </h4>
                <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {result.topTeamShakeups.slice(0, 25).map((team) => (
                    <div
                      key={team.key}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="font-mono-num shrink-0 font-bold text-[var(--accent-primary-text)]">
                          {team.newRank ? `#${team.newRank}` : 'Out'}
                        </span>
                        <span className="truncate font-medium text-[var(--text-primary)]">
                          {team.characterIds
                            .map((cid) => charactersById.get(cid)?.name ?? cid)
                            .join(' / ')}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 font-mono-num">
                        <span className="text-[var(--text-muted)]">
                          was {team.oldRank ? `#${team.oldRank}` : 'Out'}
                        </span>
                        <span
                          className={
                            team.deltaStrength > 0
                              ? 'font-bold text-[var(--status-success)]'
                              : team.deltaStrength < 0
                                ? 'font-bold text-[var(--status-danger)]'
                                : 'text-[var(--text-secondary)]'
                          }
                        >
                          {team.newStrength?.toFixed(2) ?? '—'} (
                          {team.deltaStrength >= 0 ? '+' : ''}
                          {team.deltaStrength.toFixed(2)})
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}
