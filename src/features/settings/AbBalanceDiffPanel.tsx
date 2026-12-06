import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import { Badge, Button, Card, CardContent } from '@/components/ui';
import { useOptimizer } from '@/context';
import { CANONICAL_ROTATIONS } from '@/data';
import { STAT_CALIBRATIONS } from '@/engine';
import { ResetIcon } from '@/icons';
import { useMergedCharacters, useUserProfile } from '@/state';
import type {
  AbBalanceDiffResult,
  CalibrationOverrides,
  Character,
  EndgamePreset,
  StatEffectKey,
} from '@/types';

type DraftScalarPatch = Partial<
  Pick<Character, 'baseStrength' | 'fieldTime' | 'stunBuildup' | 'anomalyBuildup'>
>;

const CALIBRATION_KEYS = Object.keys(STAT_CALIBRATIONS) as StatEffectKey[];

export function AbBalanceDiffPanel(): JSX.Element {
  const { ready, engineRevision, runAbBalanceDiff } = useOptimizer();
  const { characters, charactersById } = useMergedCharacters();
  const { tierListParams, customEndgamePresets } = useUserProfile();

  const [selectedCharId, setSelectedCharId] = useState<string>(
    () => characters[0]?.id ?? 'miyabi'
  );
  const [draftPatches, setDraftPatches] = useState<
    Record<string, DraftScalarPatch>
  >({});
  const [calibrationOverrides, setCalibrationOverrides] =
    useState<CalibrationOverrides>({});
  const [onlyIncludeBuilt, setOnlyIncludeBuilt] = useState(
    tierListParams.onlyIncludeBuilt
  );
  const [onlyIncludeReleased, setOnlyIncludeReleased] = useState(
    tierListParams.onlyIncludeReleased
  );
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    () => CANONICAL_ROTATIONS.rotations.find((r) => r.active)?.id ?? 'none'
  );

  const [result, setResult] = useState<AbBalanceDiffResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportCopied, setExportCopied] = useState(false);

  const presets = useMemo<EndgamePreset[]>(() => {
    const active = CANONICAL_ROTATIONS.rotations.filter((r) => r.active);
    const seen = new Set(active.map((p) => p.id));
    const list = [...active];
    for (const c of customEndgamePresets) {
      if (!seen.has(c.id)) list.push(c);
    }
    return list;
  }, [customEndgamePresets]);

  const draftCharacters = useMemo<Character[]>(() => {
    return characters.map((char) => {
      const patch = draftPatches[char.id];
      if (!patch) return char;
      return { ...char, ...patch };
    });
  }, [characters, draftPatches]);

  const activeChar = charactersById.get(selectedCharId) ?? characters[0];
  const activePatch = activeChar ? draftPatches[activeChar.id] ?? {} : {};
  const draftCalibCount = Object.keys(calibrationOverrides).length;
  const draftCharCount = Object.keys(draftPatches).length;

  const selectedEndgame = useMemo(
    () => presets.find((p) => p.id === selectedPresetId),
    [presets, selectedPresetId]
  );

  const handleRunDiff = useCallback(() => {
    if (!ready) return;
    setLoading(true);
    setError(null);

    runAbBalanceDiff({
      draftCharacters,
      draftCalibrationOverrides:
        draftCalibCount > 0 ? calibrationOverrides : undefined,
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
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
  }, [
    ready,
    runAbBalanceDiff,
    draftCharacters,
    draftCalibCount,
    calibrationOverrides,
    tierListParams,
    onlyIncludeBuilt,
    onlyIncludeReleased,
    selectedEndgame,
  ]);

  // Auto-run initial diff cleanly once engine becomes ready
  useEffect(() => {
    if (ready && result === null && !loading) {
      handleRunDiff();
    }
  }, [ready, engineRevision]); // eslint-disable-line react-hooks/exhaustive-deps

  const draftExportJson = useMemo(
    () =>
      JSON.stringify(
        {
          draftCharacterPatches: draftPatches,
          draftCalibrationOverrides: calibrationOverrides,
        },
        null,
        2
      ),
    [draftPatches, calibrationOverrides]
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

  return (
    <div className="space-y-4" data-testid="ab-balance-diff-panel">
      {/* Draft Controls */}
      <Card variant="default" padding="md">
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
                A/B Balance Diff (Isolated Worker Engine)
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Compare your live baseline against draft stat patches and calibration factors without mutating active state.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default" mono>
                {draftCharCount} agent patch(es) · {draftCalibCount} calib override(s)
              </Badge>
              <Button
                variant="primary"
                size="sm"
                disabled={!ready || loading}
                onClick={handleRunDiff}
              >
                {loading ? 'Running Diff...' : 'Run A/B Diff'}
              </Button>
            </div>
          </div>

          {/* Agent Draft Override Editor */}
          {activeChar ? (
            <div className="space-y-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="ab-draft-agent-select"
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Draft Agent Edit
                  </label>
                  <select
                    id="ab-draft-agent-select"
                    value={activeChar.id}
                    onChange={(e) => setSelectedCharId(e.target.value)}
                    className="min-h-[36px] rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)]"
                  >
                    {characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (base {c.baseStrength})
                      </option>
                    ))}
                  </select>
                </div>

                {draftCharCount > 0 || draftCalibCount > 0 ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<ResetIcon size={12} />}
                    onClick={() => {
                      setDraftPatches({});
                      setCalibrationOverrides({});
                    }}
                  >
                    Reset All Drafts
                  </Button>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(
                  [
                    ['baseStrength', 'Base Strength', 0.25],
                    ['fieldTime', 'Field Time', 0.25],
                    ['stunBuildup', 'Stun Buildup', 0.25],
                    ['anomalyBuildup', 'Anomaly Buildup', 0.25],
                  ] as const
                ).map(([field, label, step]) => {
                  const val = activePatch[field] ?? activeChar[field];
                  const modified =
                    activePatch[field] !== undefined &&
                    activePatch[field] !== activeChar[field];
                  return (
                    <label
                      key={field}
                      className="space-y-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2 text-xs"
                    >
                      <span className="flex items-center justify-between text-[var(--text-secondary)]">
                        <span>{label}</span>
                        {modified ? (
                          <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)]" />
                        ) : null}
                      </span>
                      <input
                        type="number"
                        step={step}
                        value={val}
                        onChange={(e) => {
                          const num = Number(e.target.value);
                          if (!Number.isFinite(num)) return;
                          setDraftPatches((prev) => ({
                            ...prev,
                            [activeChar.id]: {
                              ...prev[activeChar.id],
                              [field]: num,
                            },
                          }));
                        }}
                        className="font-mono-num min-h-[34px] w-full rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 text-xs text-[var(--text-primary)]"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Scope & Calibration Overrides */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              aria-pressed={onlyIncludeBuilt}
              onClick={() => setOnlyIncludeBuilt((prev) => !prev)}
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
              onClick={() => setOnlyIncludeReleased((prev) => !prev)}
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
              onChange={(e) => setSelectedPresetId(e.target.value)}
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

          <details className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
            <summary className="cursor-pointer text-xs font-semibold text-[var(--text-primary)]">
              Draft Calibration Unit Overrides ({draftCalibCount} modified)
            </summary>
            <div className="mt-2.5 grid max-h-60 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
              {CALIBRATION_KEYS.map((key) => {
                const entry = STAT_CALIBRATIONS[key];
                const currentScale =
                  calibrationOverrides[key] ?? entry.multiplier;
                const isChanged = calibrationOverrides[key] !== undefined;
                return (
                  <label
                    key={key}
                    className="flex flex-col gap-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2 text-xs"
                  >
                    <span className="flex items-center justify-between gap-1">
                      <span className="truncate font-medium text-[var(--text-primary)]">
                        {entry.label}
                      </span>
                      {isChanged ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            setCalibrationOverrides((prev) => {
                              const next = { ...prev };
                              delete next[key];
                              return next;
                            });
                          }}
                          className="text-[11px] text-[var(--accent-primary-text)] hover:underline"
                        >
                          Reset
                        </button>
                      ) : null}
                    </span>
                    <input
                      type="number"
                      step="0.001"
                      value={currentScale}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isFinite(val)) return;
                        setCalibrationOverrides((prev) => ({
                          ...prev,
                          [key]: val,
                        }));
                      }}
                      className="font-mono-num min-h-[32px] rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 text-xs text-[var(--text-primary)]"
                    />
                  </label>
                );
              })}
            </div>
          </details>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button variant="outline" size="sm" onClick={handleCopyDraftJson}>
              {exportCopied
                ? 'Copied Draft JSON!'
                : 'Export Draft Changes JSON'}
            </Button>
            {result ? (
              <span className="font-mono-num text-xs text-[var(--text-muted)]">
                Computed in {result.computeTimeMs.toFixed(1)} ms
              </span>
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
          {/* Endgame Clear Diff */}
          {result.endgameDiff ? (
            <Card variant="default" padding="md">
              <CardContent className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                    Active Endgame #1 Clear Diff — {result.endgameDiff.presetName}
                  </h4>
                  <div className="flex flex-wrap items-center gap-2 font-mono-num text-xs">
                    <span>
                      Total:{' '}
                      {result.endgameDiff.baselineTotalStrength?.toFixed(2) ?? '—'} →{' '}
                      <strong>
                        {result.endgameDiff.draftTotalStrength?.toFixed(2) ?? '—'}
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
                        ({result.endgameDiff.deltaTotalStrength >= 0 ? '+' : ''}
                        {result.endgameDiff.deltaTotalStrength.toFixed(2)})
                      </span>
                    </span>
                    <span>
                      Min:{' '}
                      {result.endgameDiff.baselineMinStrength?.toFixed(2) ?? '—'} →{' '}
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
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold text-[var(--text-primary)] truncate">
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
