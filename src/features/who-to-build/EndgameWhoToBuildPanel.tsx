import { useEffect, useMemo, useState, type JSX } from 'react';
import {
  AttributeBadge,
  Badge,
  Button,
  Card,
  CardContent,
  SpecialtyBadge,
} from '@/components/ui';
import { useOptimizer } from '@/context';
import { CANONICAL_ROTATIONS } from '@/data';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  PlusIcon,
  ResetIcon,
  SparklesIcon,
  TeamsIcon,
} from '@/icons';
import { useMergedCharacters, useUserProfile } from '@/state';
import type {
  DistinctTeamsCombination,
  DistinctTeamsRequest,
  EndgamePreset,
  EndgameWhoToBuildResult,
} from '@/types';

export interface EndgameWhoToBuildPanelProps {
  selectedWhatIfIds: string[];
  onToggleWhatIf: (characterId: string) => void;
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
            <span className="font-semibold text-[var(--text-primary)] truncate">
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
  onToggleWhatIf,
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
  const { builtIdSet, customEndgamePresets } = useUserProfile();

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

  const [result, setResult] = useState<EndgameWhoToBuildResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedDiffId, setExpandedDiffId] = useState<string | null>(null);

  const validWhatIfIds = useMemo(
    () => selectedWhatIfIds.filter((id) => !builtIdSet.has(id)),
    [selectedWhatIfIds, builtIdSet]
  );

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
        validWhatIfIds.length > 0 ? validWhatIfIds : undefined,
      includeUnreleased,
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
    validWhatIfIds,
    includeUnreleased,
    computeEndgameWhoToBuild,
  ]);

  const unbuiltCandidatesCount = useMemo(
    () =>
      characters.filter(
        (c) => !builtIdSet.has(c.id) && (includeUnreleased || c.released)
      ).length,
    [characters, builtIdSet, includeUnreleased]
  );

  const recommendations = result?.recommendations ?? [];
  const impactfulRecs = useMemo(
    () =>
      recommendations.filter(
        (r) =>
          r.unlockedFirstClear ||
          r.deltaSortScore > 0.001 ||
          r.deltaTotalStrength > 0.001 ||
          r.deltaMinStrength > 0.001
      ),
    [recommendations]
  );
  const displayRecs =
    impactfulRecs.length > 0 ? recommendations : recommendations;

  return (
    <div className="space-y-4" data-testid="endgame-who-to-build-panel">
      {/* Rotation Selector & Compute Readout */}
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
                  'st-touch-adaptive min-h-[38px] rounded-sm border px-3 py-1.5 text-xs font-semibold transition-colors',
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
                    ? `${unbuiltCandidatesCount} tested · ${result.computeTimeMs.toFixed(0)} ms`
                    : 'Ready'}
              </Badge>
            </div>
          </div>

          {error ? (
            <div className="rounded-sm border border-[var(--status-danger)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] px-3 py-2 text-xs text-[var(--status-danger)]">
              {error}
            </div>
          ) : null}

          {/* Baseline Banner */}
          {activePreset ? (
            <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 space-y-2.5">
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
                      Total:{' '}
                      <strong className="text-[var(--accent-primary-text)]">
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
                    No full {activePreset.teamCount}-team clear yet — showing agents that unlock/strengthen a clear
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

      {/* Multi-Agent What-If Pull Simulation for Endgame */}
      <Card
        variant="elevated"
        padding="md"
        data-testid="endgame-what-if-panel"
      >
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SparklesIcon size={15} className="text-[var(--accent-primary-text)]" />
              <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
                Endgame What-If Pull Simulation
              </h3>
              <Badge variant="accent" mono size="sm">
                {validWhatIfIds.length} selected
              </Badge>
            </div>
            {validWhatIfIds.length > 0 ? (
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

          {validWhatIfIds.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              Click <strong>+ Sim</strong> on any candidate below to test pulling multiple agents together for {activePreset?.name ?? 'this rotation'}.
            </p>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {validWhatIfIds.map((cid) => (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => onToggleWhatIf(cid)}
                    className="inline-flex items-center gap-1 rounded-sm border border-[var(--border-active)] bg-[var(--accent-primary-soft)] px-2 py-1 text-xs font-semibold text-[var(--accent-primary-text)]"
                  >
                    <span>{charactersById.get(cid)?.name ?? cid}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                ))}
              </div>

              {result?.whatIfResult ? (
                <div className="rounded-sm border border-[var(--border-active)] bg-[var(--bg-subtle)] p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {result.whatIfResult.unlockedFirstClear ? (
                        <Badge variant="success" size="sm">
                          Unlocks First Clear!
                        </Badge>
                      ) : null}
                      <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                        Δ Total:{' '}
                        <strong className="text-[var(--status-success)]">
                          {formatSignedDelta(result.whatIfResult.deltaTotalStrength)}
                        </strong>
                      </span>
                      <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                        Δ Min Stage:{' '}
                        <strong className="text-[var(--text-primary)]">
                          {formatSignedDelta(result.whatIfResult.deltaMinStrength)}
                        </strong>
                      </span>
                    </div>
                    {result.whatIfResult.combination ? (
                      <span className="font-mono-num text-xs font-bold text-[var(--accent-primary-text)]">
                        New Total: {result.whatIfResult.combination.totalStrength.toFixed(2)}
                      </span>
                    ) : (
                      <span className="text-xs text-[var(--text-muted)]">
                        Still insufficient for {activePreset?.teamCount ?? 3}-team clear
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

      {/* Candidate Marginal Endgame Impact Cards */}
      <div className="space-y-2.5">
        {displayRecs.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-xs text-[var(--text-muted)]">
              {builtIdSet.size === characters.length
                ? 'All canonical agents are already marked Built!'
                : 'No unbuilt candidates match the current filter.'}
            </CardContent>
          </Card>
        ) : (
          displayRecs.map((rec, index) => {
            const char = charactersById.get(rec.characterId);
            if (!char) return null;
            const inSim = validWhatIfIds.includes(char.id);
            const expanded = expandedDiffId === char.id;
            const hasPositiveGain =
              rec.unlockedFirstClear ||
              rec.deltaSortScore > 0.001 ||
              rec.deltaTotalStrength > 0.001 ||
              rec.deltaMinStrength > 0.001;

            return (
              <Card
                key={char.id}
                variant={rec.unlockedFirstClear ? 'elevated' : 'default'}
                padding="sm"
                className={
                  rec.unlockedFirstClear
                    ? 'border-[var(--status-success)]'
                    : hasPositiveGain
                      ? 'border-[var(--border-strong)]'
                      : 'opacity-85'
                }
              >
                <CardContent className="space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="font-mono-num rounded-sm bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-bold text-[var(--text-muted)]">
                        #{index + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => openCharacterDetail(char.id)}
                        className="font-display text-sm font-bold text-[var(--text-primary)] hover:text-[var(--accent-primary-text)]"
                      >
                        {char.name}
                      </button>
                      <Badge
                        variant={char.rank === 'S' ? 'accent' : 'default'}
                        size="sm"
                        mono
                      >
                        {char.rank}
                      </Badge>
                      <AttributeBadge attribute={char.attribute} size="sm" shortLabel />
                      <SpecialtyBadge specialty={char.specialty} size="sm" shortLabel />
                      {!char.released ? (
                        <Badge variant="warning" size="sm">
                          Upcoming
                        </Badge>
                      ) : null}
                      {rec.unlockedFirstClear ? (
                        <Badge variant="success" size="sm">
                          Unlocks Clear!
                        </Badge>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-2 font-mono-num text-xs">
                        <span
                          className={`rounded-sm px-2 py-0.5 font-bold ${
                            rec.deltaTotalStrength > 0.001
                              ? 'bg-[rgba(34,197,94,0.14)] text-[var(--status-success)]'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {formatSignedDelta(rec.deltaTotalStrength)} Total
                        </span>
                        <span
                          className={`rounded-sm px-2 py-0.5 font-semibold ${
                            rec.deltaMinStrength > 0.001
                              ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {formatSignedDelta(rec.deltaMinStrength)} Min
                        </span>
                      </div>

                      <Button
                        variant={inSim ? 'primary' : 'outline'}
                        size="sm"
                        leftIcon={inSim ? undefined : <PlusIcon size={12} />}
                        onClick={() => onToggleWhatIf(char.id)}
                      >
                        {inSim ? 'In Sim' : 'Sim'}
                      </Button>

                      {rec.bestLineup ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setExpandedDiffId((prev) =>
                              prev === char.id ? null : char.id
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

                  {rec.improvedSlotNames.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-[var(--text-muted)]">Improves:</span>
                      {rec.improvedSlotNames.map((slotName) => (
                        <Badge key={slotName} variant="info" size="sm">
                          {slotName}
                        </Badge>
                      ))}
                    </div>
                  ) : null}

                  {expanded && rec.bestLineup ? (
                    <div className="space-y-3 border-t border-[var(--border-default)] pt-2.5">
                      {result?.baselineCombination ? (
                        <div className="space-y-1">
                          <div className="text-xs font-semibold text-[var(--text-muted)]">
                            Before ({result.baselineCombination.totalStrength.toFixed(2)} Total ·{' '}
                            {result.baselineCombination.minStrength.toFixed(2)} Min)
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
                          After Adding {char.name} ({rec.newTotalStrength.toFixed(2)} Total ·{' '}
                          {rec.newMinStrength.toFixed(2)} Min)
                        </div>
                        <LineupSlotChips
                          combination={rec.bestLineup}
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
