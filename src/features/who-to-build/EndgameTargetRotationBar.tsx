import { useState, type JSX } from 'react';
import { formatBossCombatProfileSubtext } from '@/components/effects';
import { Badge, Card, CardContent } from '@/components/ui';
import {
  AttributeIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  SettingsIcon,
  TeamsIcon,
} from '@/icons';
import type {
  Character,
  DistinctTeamsCombination,
  EndgamePreset,
  EndgameWhoToBuildResult,
} from '@/types';
import {
  COMBINED_SD5_DA_PRESET_NAME,
  formatEndgamePresetShortTag,
} from './whoToBuildHelpers';

export function LineupSlotChips({
  combination,
  highlightCandidateId,
  charactersById,
  onJumpTeam,
}: {
  combination: DistinctTeamsCombination;
  highlightCandidateId?: string;
  charactersById: ReadonlyMap<string, Character>;
  onJumpTeam: (ids: string[]) => void;
}): JSX.Element {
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

export interface EndgameTargetRotationBarProps {
  isCombinedMode: boolean;
  combinedPair: readonly EndgamePreset[];
  activeSinglePreset?: EndgamePreset;
  activeTargetLabel: string;
  result: EndgameWhoToBuildResult | null;
  combinedBaselineSummary: {
    clearedCount: number;
    totalCount: number;
    avgScore: number;
    avgTotal: number;
  } | null;
  loading: boolean;
  charactersById: ReadonlyMap<string, Character>;
  onJumpToTeam: (characterIds: string[]) => void;
  onOpenRotationDrawer: () => void;
  isRotationCustomized?: boolean;
}

export function EndgameTargetRotationBar({
  isCombinedMode,
  combinedPair,
  activeSinglePreset,
  activeTargetLabel,
  result,
  combinedBaselineSummary,
  loading,
  charactersById,
  onJumpToTeam,
  onOpenRotationDrawer,
  isRotationCustomized = false,
}: EndgameTargetRotationBarProps): JSX.Element {
  const [lineupsExpanded, setLineupsExpanded] = useState(false);

  const hasBaselineClear = isCombinedMode
    ? Boolean(combinedBaselineSummary && combinedBaselineSummary.clearedCount > 0)
    : Boolean(result?.baselineCombination);

  const baselineScore = isCombinedMode
    ? (combinedBaselineSummary?.avgScore ?? 0)
    : (result?.baselineCombination?.sortScore ?? 0);

  const baselineTotal = isCombinedMode
    ? (combinedBaselineSummary?.avgTotal ?? 0)
    : (result?.baselineCombination?.totalStrength ?? 0);

  const baselineEntries = result?.baselineCombinationsByPreset ?? [];
  const hasLineupDetails = isCombinedMode
    ? baselineEntries.some((entry) => entry.combination !== null)
    : Boolean(result?.baselineCombination);

  return (
    <Card
      variant="elevated"
      padding="md"
      className="border-[var(--border-default)] bg-[var(--bg-surface)]"
      data-testid="endgame-target-rotation-bar"
    >
      <CardContent className="space-y-3.5">
        {/* Top Row — mirrors AccountStrengthXRayBar header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5">
              <div className="text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                {isCombinedMode ? 'Avg Baseline' : 'Baseline Score'}
              </div>
              <div
                className="flex items-baseline gap-1.5"
                data-testid="endgame-baseline-score"
              >
                {loading && !result ? (
                  <span className="font-mono-num text-xl font-bold leading-none text-[var(--text-muted)]">
                    ...
                  </span>
                ) : hasBaselineClear ? (
                  <>
                    <span className="font-mono-num text-2xl font-bold leading-none text-[var(--accent-primary-text)]">
                      {baselineScore.toFixed(2)}
                    </span>
                    <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                      / {baselineTotal.toFixed(1)} Tot
                    </span>
                  </>
                ) : (
                  <span className="font-mono-num text-lg font-bold leading-none text-[var(--status-warning)]">
                    No Clear
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <span>Target Endgame Rotation</span>
                <Badge
                  variant={isRotationCustomized ? 'accent' : 'info'}
                  size="sm"
                >
                  {isCombinedMode
                    ? COMBINED_SD5_DA_PRESET_NAME
                    : activeTargetLabel}
                </Badge>
              </div>
              {isCombinedMode ? (
                <p
                  data-testid="endgame-combined-note"
                  className="text-xs text-[var(--text-secondary)]"
                >
                  Scores average the active Shiyu F5 and Deadly Assault
                  rotations (current boss matchups &amp; buffs).
                </p>
              ) : activeSinglePreset ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  {activeSinglePreset.teamCount === 1
                    ? `1-team stage check · 1 boss matchup${
                        activeSinglePreset.buffOptions &&
                        activeSinglePreset.buffOptions.length > 0
                          ? ' & selectable stage buffs'
                          : ''
                      }`
                    : `${activeSinglePreset.teamCount}-team disjoint stage check · ${activeSinglePreset.slots.length} boss matchups & selectable stage buffs`}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenRotationDrawer}
              data-testid="endgame-bar-open-rotation-btn"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
            >
              <SettingsIcon size={13} />
              <span>Rotation</span>
            </button>

            <button
              type="button"
              onClick={() => setLineupsExpanded((prev) => !prev)}
              aria-expanded={lineupsExpanded}
              data-testid="endgame-toggle-baseline-lineups"
              disabled={!hasLineupDetails}
              className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>
                {isCombinedMode
                  ? `Baseline Teams (${combinedPair.length} Modes)`
                  : `Baseline Teams (${activeSinglePreset?.teamCount ?? 3})`}
              </span>
              {lineupsExpanded ? (
                <ChevronUpIcon size={13} />
              ) : (
                <ChevronDownIcon size={13} />
              )}
            </button>
          </div>
        </div>

        {/* Compact Stage / Mode Summary Grid */}
        {isCombinedMode && combinedPair.length > 0 ? (
          <div className="grid gap-2 md:grid-cols-2">
            {combinedPair.map((preset) => {
              const tag = formatEndgamePresetShortTag(preset.id, preset.name);
              const entry = baselineEntries.find(
                (e) => e.presetId === preset.id
              );
              const combo = entry?.combination ?? null;

              return (
                <div
                  key={preset.id}
                  className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">
                      <span className="font-mono-num mr-1.5 text-[var(--accent-primary-text)]">
                        {tag}
                      </span>
                      {preset.name}
                    </span>
                    {combo ? (
                      <span className="font-mono-num text-[11px] text-[var(--text-secondary)]">
                        Score{' '}
                        <strong className="text-[var(--accent-primary-text)]">
                          {combo.sortScore.toFixed(2)}
                        </strong>{' '}
                        · Tot {combo.totalStrength.toFixed(2)} · Min{' '}
                        {combo.minStrength.toFixed(2)}
                      </span>
                    ) : result ? (
                      <span className="text-[11px] font-medium text-[var(--status-warning)]">
                        No {preset.teamCount}-team clear yet
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {preset.slots.map((slot) => {
                      const profileSubtext = formatBossCombatProfileSubtext({
                        resistant: slot.resistant,
                        resistantDmgPct: slot.resistantDmgPct,
                        stunDurationSec: slot.stunDurationSec,
                        stunDmgMultPct: slot.stunDmgMultPct,
                        dazeBarPct: slot.dazeBarPct,
                        includeDefaults: false,
                      });
                      const titleParts = [slot.bossName ?? slot.name];
                      if (slot.resistant.length > 0) {
                        titleParts.push(`Res: ${slot.resistant.join(', ')}`);
                      }
                      if (profileSubtext) {
                        titleParts.push(profileSubtext);
                      }
                      return (
                        <span
                          key={slot.id}
                          title={titleParts.join(' · ')}
                          className="inline-flex flex-wrap items-center gap-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]"
                        >
                          {slot.weak.map((attr) => (
                            <AttributeIcon
                              key={attr}
                              attribute={attr}
                              size={11}
                              useSemanticColor
                            />
                          ))}
                          <span className="max-w-[140px] truncate">
                            {slot.bossName ?? slot.name}
                          </span>
                          {profileSubtext ? (
                            <span className="font-mono-num text-[10px] text-[var(--accent-primary-text)]">
                              · {profileSubtext}
                            </span>
                          ) : null}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : activeSinglePreset ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {activeSinglePreset.slots.map((slot, idx) => {
              const assign =
                result?.baselineCombination?.assignments.find(
                  (a) => a.slotId === slot.id
                ) ?? result?.baselineCombination?.assignments[idx];
              const profileSubtext = formatBossCombatProfileSubtext({
                resistant: slot.resistant,
                resistantDmgPct: slot.resistantDmgPct,
                stunDurationSec: slot.stunDurationSec,
                stunDmgMultPct: slot.stunDmgMultPct,
                dazeBarPct: slot.dazeBarPct,
                includeDefaults: false,
              });

              return (
                <div
                  key={slot.id}
                  className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[var(--text-primary)]">
                      {slot.bossName ?? slot.name}
                    </span>
                    <span className="font-mono-num shrink-0 font-bold text-[var(--accent-primary-text)]">
                      {assign ? assign.effectiveStrength.toFixed(2) : '—'}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-1">
                      {slot.weak.map((attr) => (
                        <AttributeIcon
                          key={attr}
                          attribute={attr}
                          size={11}
                          useSemanticColor
                        />
                      ))}
                      {slot.resistant.length > 0 ? (
                        <span className="text-[10px] text-[var(--text-muted)]">
                          Res: {slot.resistant.join('/')}
                        </span>
                      ) : null}
                    </span>
                    {assign ? (
                      <span className="truncate text-[var(--text-muted)]">
                        {assign.characterIds
                          .map((cid) => charactersById.get(cid)?.name ?? cid)
                          .join(' / ')}
                      </span>
                    ) : null}
                  </div>
                  {profileSubtext ? (
                    <div className="mt-1 font-mono-num text-[10px] text-[var(--text-secondary)]">
                      {profileSubtext}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}

        {result && !hasBaselineClear ? (
          <p className="text-xs font-medium text-[var(--status-warning)]">
            No full{' '}
            {isCombinedMode
              ? '3-team'
              : `${activeSinglePreset?.teamCount ?? 3}-team`}{' '}
            clear with current Built agents yet — showing Pulls &amp; Upgrades
            that unlock or strengthen clears.
          </p>
        ) : null}

        {/* Expandable Current Built Baseline Teams */}
        {lineupsExpanded && hasLineupDetails ? (
          <div className="space-y-3 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3">
            {isCombinedMode ? (
              baselineEntries.map((entry) => {
                if (!entry.combination) return null;
                const tag = formatEndgamePresetShortTag(
                  entry.presetId,
                  entry.presetName
                );
                return (
                  <div key={entry.presetId} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--text-primary)]">
                        <span className="font-mono-num mr-1.5 text-[var(--accent-primary-text)]">
                          {tag}
                        </span>
                        {entry.presetName}
                      </span>
                      <span className="font-mono-num text-[var(--text-secondary)]">
                        Score {entry.combination.sortScore.toFixed(2)} · Total{' '}
                        {entry.combination.totalStrength.toFixed(2)} · Min{' '}
                        {entry.combination.minStrength.toFixed(2)}
                      </span>
                    </div>
                    <LineupSlotChips
                      combination={entry.combination}
                      charactersById={charactersById}
                      onJumpTeam={onJumpToTeam}
                    />
                  </div>
                );
              })
            ) : result?.baselineCombination ? (
              <LineupSlotChips
                combination={result.baselineCombination}
                charactersById={charactersById}
                onJumpTeam={onJumpToTeam}
              />
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
