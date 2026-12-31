import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useFormFactor } from '@/components/layout';
import {
  AttributeBadge,
  Badge,
  Button,
  Card,
  CardContent,
  FilterPillBar,
  InvestmentModeToggle,
  SearchInput,
  SegmentedControl,
  SpecialtyBadge,
  TierStamp,
  TooltipChip,
  type FilterPillOption,
} from '@/components/ui';
import { useActionFeedback, useOptimizer } from '@/context';
import { CANONICAL_ROTATIONS } from '@/data';
import {
  getEffectiveAgentInvestment,
  resolveWEnginePhase,
} from '@/engine';
import { MetaThresholdInfoButton } from '@/features/tier-list/MetaThresholdControl';
import {
  ATTRIBUTE_ICON_DEFS,
  AttributeIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  FilterIcon,
  InfoIcon,
  PlusIcon,
  ResetIcon,
  RosterIcon,
  SettingsIcon,
  SparklesIcon,
  SpecialtyIcon,
  TeamsIcon,
  WhoToBuildIcon,
} from '@/icons';
import { cloneValue } from '@/schema';
import { useMergedCharacters, useUserProfile } from '@/state';
import {
  ATTRIBUTES,
  SPECIALTIES,
  type AgentInvestment,
  type Attribute,
  type GeneralPullAdvisorResult,
  type PullUpgradeOption,
  type ResolvedAgentInvestment,
  type Specialty,
  type TierListParams,
  type TierListResult,
  type AccountStrengthSummary,
  type WhoToBuildResult,
} from '@/types';
import { AccountBenchmarkDrawer } from './AccountBenchmarkDrawer';
import { AccountStrengthXRayBar } from './AccountStrengthXRayBar';
import { AgentShortlistPicker } from './AgentShortlistPicker';
import { EndgameWhoToBuildPanel } from './EndgameWhoToBuildPanel';
import { WhatIfPullSimulator } from './WhatIfPullSimulator';
import {
  COMBINED_SD5_DA_PRESET_ID,
  COMBINED_SD5_DA_PRESET_NAME,
  buildBaselineRecommendationsFromTierList,
  buildDefaultWhatIfInvestment,
  buildEffectiveWhoToBuildCandidates,
  buildEndgameAdvisorPresetCatalog,
  filterAndSortGeneralPullOptions,
  filterSynergyDuos,
  filterWhoToBuildRecommendations,
  formatAgentInvestmentShort,
  formatPullUpgradeBadgeLabel,
  getCharacterSigWEngineName,
  getOptionFocusCellDelta,
  getOptionFocusCellDeltaPerPull,
  getPullOptionBuildEase,
  getTopAccountStrengthCellGains,
  getUnbuiltCandidateIds,
  isOnBannerPullOption,
  toggleWhatIfCandidate,
  type AccountStrengthFocusTarget,
  type EndgamePullSortBy,
  type GeneralPullSortBy,
  type PullAdvisorScope,
  type RankedPullUpgradeItem,
  type RankedWhoToBuildItem,
  type WhatIfPresetPick,
} from './whoToBuildHelpers';

function formatSignedNumber(value: number, decimals = 2): string {
  const rounded = decimals > 0 ? value.toFixed(decimals) : String(Math.round(value));
  if (value > 0) return `+${rounded}`;
  if (value < 0) return rounded;
  return decimals > 0 ? `+${(0).toFixed(decimals)}` : '+0';
}

function formatSignedPercent(value: number, decimals = 1): string {
  const rounded = value.toFixed(decimals);
  if (value > 0) return `+${rounded}%`;
  if (value < 0) return `${rounded}%`;
  return `+${(0).toFixed(decimals)}%`;
}

function RecommendationCard({
  item,
  builtIdSet,
  charactersById,
  expanded,
  onToggleExpand,
  onMarkBuilt,
  onOpenDetail,
  onJumpToTeam,
}: {
  item: RankedWhoToBuildItem;
  builtIdSet: ReadonlySet<string>;
  charactersById: ReadonlyMap<string, { name: string }>;
  expanded: boolean;
  onToggleExpand: () => void;
  onMarkBuilt: (characterId: string) => void;
  onOpenDetail: (characterId: string) => void;
  onJumpToTeam: (characterIds: string[]) => void;
}) {
  const { rank, recommendation: rec, character, isBaselinePreview } = item;
  const topTeams = rec.strongestTeams.slice(0, 3);

  return (
    <Card
      padding="md"
      className="transition-colors hover:border-[var(--border-strong)]"
    >
      <div className="space-y-3">
        {/* Top Header Row */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-num rounded-sm bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-bold text-[var(--text-secondary)]">
                #{rank}
              </span>
              <button
                type="button"
                onClick={() => onOpenDetail(character.id)}
                className="text-left text-base font-bold text-[var(--text-primary)] underline-offset-2 hover:text-[var(--accent-primary-text)] hover:underline"
              >
                {character.name}
              </button>
              {isOnBannerPullOption(character, 'newAgent') ? (
                <Badge
                  variant="warning"
                  size="sm"
                  dot
                  data-testid="on-banner-badge"
                  title="Currently rate-up on Exclusive & W-Engine Signal Search"
                >
                  UP
                </Badge>
              ) : null}
              {!character.released ? (
                <Badge variant="secondary" size="sm">
                  Upcoming
                </Badge>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <AttributeBadge attribute={character.attribute} size="sm" />
              <SpecialtyBadge specialty={character.specialty} size="sm" />
              <span className="text-xs text-[var(--text-muted)]">
                {character.faction}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2 sm:justify-end sm:border-t-0 sm:pt-0">
            <div className="flex items-center gap-2 sm:flex-col sm:items-end sm:gap-0.5">
              <TierStamp tier={rec.tier} size="md" showFullLabel />
              <span className="text-xs font-medium text-[var(--text-muted)]">
                {isBaselinePreview
                  ? `${rec.tier} baseline`
                  : `${rec.tier} for you`}
              </span>
            </div>
          </div>
        </div>

        {/* Metrics Grid */}
        <div className="grid grid-cols-3 gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 text-xs">
          <div>
            <div className="text-xs text-[var(--text-muted)]">Tier Score</div>
            <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--accent-primary-text)]">
              {rec.tierScore.toFixed(3)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--text-muted)]">Meta Teams</div>
            <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--text-primary)]">
              {rec.numMetaTeams}
              <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">
                unlocked
              </span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--text-muted)]">
              Strongest Team
            </div>
            <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--text-primary)]">
              {rec.maxTeamStrength > 0 ? rec.maxTeamStrength.toFixed(2) : '—'}
            </div>
          </div>
        </div>

        {/* Actions Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => onMarkBuilt(character.id)}
            leftIcon={<PlusIcon size={14} />}
            className="min-h-[44px] sm:min-h-[36px]"
          >
            Mark Built
          </Button>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onOpenDetail(character.id)}
            >
              Inspect Kit
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-expanded={expanded}
              disabled={topTeams.length === 0}
              onClick={onToggleExpand}
              rightIcon={
                expanded ? (
                  <ChevronUpIcon size={14} />
                ) : (
                  <ChevronDownIcon size={14} />
                )
              }
            >
              Top {topTeams.length || 3} Teams
            </Button>
          </div>
        </div>

        {/* Expandable Top 3 Strongest Teams */}
        {expanded && topTeams.length > 0 ? (
          <div className="space-y-1.5 border-t border-[var(--border-default)] pt-2.5">
            <div className="text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              Top {topTeams.length} Strongest Teams{' '}
              {isBaselinePreview ? '(Global Baseline)' : 'With Your Roster'}
            </div>
            {topTeams.map((team, idx) => (
              <button
                key={team.teamId}
                type="button"
                onClick={() => onJumpToTeam([...team.characterIds])}
                className="st-touch-adaptive flex w-full items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-2 text-left text-xs transition-colors hover:border-[var(--border-active)] hover:bg-[var(--bg-elevated)]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono-num text-xs font-bold text-[var(--text-muted)]">
                    #{idx + 1}
                  </span>
                  <TeamsIcon
                    size={13}
                    className="shrink-0 text-[var(--text-muted)]"
                  />
                  <span className="truncate text-[var(--text-primary)]">
                    {team.characterIds.map((cid, pos) => {
                      const isCandidate = cid === character.id;
                      const isOwned = builtIdSet.has(cid);
                      const name = charactersById.get(cid)?.name ?? cid;
                      return (
                        <span key={cid}>
                          {pos > 0 ? (
                            <span className="mx-1 text-[var(--text-muted)]">
                              /
                            </span>
                          ) : null}
                          <span
                            className={
                              isCandidate
                                ? 'font-bold text-[var(--accent-primary-text)]'
                                : isOwned
                                  ? 'font-medium text-[var(--text-primary)]'
                                  : 'text-[var(--text-secondary)]'
                            }
                          >
                            {name}
                          </span>
                        </span>
                      );
                    })}
                  </span>
                </div>
                <span className="font-mono-num shrink-0 rounded-sm bg-[var(--bg-surface)] px-2 py-0.5 font-bold text-[var(--accent-primary-text)]">
                  {team.totalStrength.toFixed(2)}
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

export function PullUpgradeOptionCard({
  item,
  builtIdSet,
  charactersById,
  sortBy = 'deltaAccountStrengthPerPull',
  focusTarget = null,
  accountStrengthSummary = null,
  inSim,
  expanded,
  onToggleExpand,
  onMarkBuilt,
  onApplyUpgrade,
  onToggleSim,
  onOpenDetail,
  onJumpToTeam,
}: {
  item: RankedPullUpgradeItem;
  builtIdSet: ReadonlySet<string>;
  charactersById: ReadonlyMap<string, { name: string }>;
  sortBy?: GeneralPullSortBy;
  focusTarget?: AccountStrengthFocusTarget | null;
  accountStrengthSummary?: AccountStrengthSummary | null;
  inSim: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onMarkBuilt: (characterId: string) => void;
  onApplyUpgrade: (option: PullUpgradeOption) => void;
  onToggleSim: (
    characterId: string,
    presetInvestment?: ResolvedAgentInvestment
  ) => void;
  onOpenDetail: (characterId: string) => void;
  onJumpToTeam: (characterIds: string[]) => void;
}) {
  const { rank, option: opt, character } = item;
  const isVertical = opt.category === 'vertical';
  const badgeLabel = formatPullUpgradeBadgeLabel(opt, character);
  const buildEase = getPullOptionBuildEase(opt, character);
  const topTeams = opt.topImprovedTeams.slice(0, 3);

  const asBefore = opt.accountStrengthBefore ?? 0;
  const asAfter = opt.accountStrengthAfter ?? 0;
  const deltaAS = opt.deltaAccountStrength ?? 0;
  const deltaASPerPull = opt.deltaAccountStrengthPerPull ?? deltaAS;
  const focusDelta = focusTarget
    ? getOptionFocusCellDelta(opt, focusTarget)
    : null;
  const focusDeltaPerPull = focusTarget
    ? getOptionFocusCellDeltaPerPull(opt, focusTarget)
    : null;
  const primaryASValue = focusTarget
    ? sortBy === 'deltaAccountStrength'
      ? (focusDelta ?? 0)
      : (focusDeltaPerPull ?? 0)
    : sortBy === 'deltaAccountStrength'
      ? deltaAS
      : deltaASPerPull;
  const primaryASSuffix = focusTarget
    ? sortBy === 'deltaAccountStrength'
      ? ` ${focusTarget.label}`
      : ` / Pull · ${focusTarget.label}`
    : sortBy === 'deltaAccountStrength'
      ? ' Account'
      : ' / Pull';
  const topCellGains = getTopAccountStrengthCellGains(
    opt,
    accountStrengthSummary,
    3,
    0.35
  );

  const deltaASColor =
    primaryASValue > 0.05
      ? 'text-[var(--status-success)]'
      : primaryASValue < -0.05
        ? 'text-[var(--status-danger)]'
        : 'text-[var(--text-secondary)]';

  const deltaTierPct = opt.deltaTierScorePct ?? 0;
  const deltaTierPctPerPull = opt.deltaTierScorePctPerPull ?? deltaTierPct;
  const baselineTierScore = opt.baselineTierScore ?? 0;
  const newTierScore = opt.newTierScore ?? opt.tierScore ?? 0;
  const exceedsBaselineCeiling = Math.round(newTierScore * 1000) > 1000;
  const hasTierShift = Boolean(
    opt.baselineTier && opt.newTier && opt.baselineTier !== opt.newTier
  );
  const charMaxBefore = opt.charMaxTeamStrengthBefore ?? 0;
  const charMaxAfter =
    opt.charMaxTeamStrengthAfter ?? opt.characterMaxTeamStrength ?? 0;
  const charMaxDelta = opt.charDeltaMaxTeamStrength ?? 0;
  const charMetaBefore = opt.charMetaTeamsBefore ?? 0;
  const charMetaAfter =
    opt.charMetaTeamsAfter ?? opt.characterMetaTeamsCount ?? 0;
  const charMetaDelta = opt.charDeltaMetaTeams ?? 0;

  const deltaPctColor =
    deltaTierPct > 0.05
      ? 'text-[var(--status-success)]'
      : deltaTierPct < -0.05
        ? 'text-[var(--status-danger)]'
        : 'text-[var(--text-secondary)]';

  const charMaxDeltaColor =
    charMaxDelta > 0.005
      ? 'text-[var(--status-success)]'
      : charMaxDelta < -0.005
        ? 'text-[var(--status-danger)]'
        : 'text-[var(--text-muted)]';

  const charMetaDeltaColor =
    charMetaDelta > 0
      ? 'text-[var(--status-info)]'
      : charMetaDelta < 0
        ? 'text-[var(--status-danger)]'
        : 'text-[var(--text-muted)]';

  return (
    <Card
      padding="md"
      className="transition-colors hover:border-[var(--border-strong)]"
      data-testid={`pull-option-card-${opt.id}`}
    >
      <div className="space-y-3">
        {/* Top Header Row — stacks cleanly on phones so names & badges never crush */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono-num rounded-sm bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-bold text-[var(--text-secondary)]">
                #{rank}
              </span>
              <button
                type="button"
                onClick={() => onOpenDetail(character.id)}
                className="text-left text-base font-bold text-[var(--text-primary)] underline-offset-2 hover:text-[var(--accent-primary-text)] hover:underline"
              >
                {character.name}
              </button>
              <Badge variant={isVertical ? 'info' : 'accent'} size="sm">
                {badgeLabel}
              </Badge>
              {isVertical || opt.pullCost > 0 ? (
                <Badge
                  variant={
                    opt.pullCost === 0
                      ? 'success'
                      : opt.pullCost >= 2
                        ? 'warning'
                        : opt.pullCost < 1
                          ? 'accent'
                          : 'outline'
                  }
                  size="sm"
                  mono
                  title={
                    opt.pullCost === 0
                      ? 'Free / zero pull cost upgrade'
                      : opt.pullCost < 1
                        ? 'Expected ~62 pulls on 75/25 W-Engine Channel (~62.4 avg)'
                        : opt.pullCost > 1 && opt.pullCost < 2
                          ? 'Expected ~156 pulls (~93.5 Agent + ~62.4 Sig W-Engine)'
                          : opt.pullCost >= 2
                            ? 'Expected ~187 pulls (2× ~93.5 avg on 50/50 Agent Channel)'
                            : 'Expected ~93 pulls on 50/50 Agent Channel (~93.5 avg)'
                  }
                >
                  {opt.costLabel}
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
              {isOnBannerPullOption(character, opt.upgradeKind) ? (
                <Badge
                  variant="warning"
                  size="sm"
                  dot
                  data-testid="on-banner-badge"
                  title="Currently rate-up on Exclusive & W-Engine Signal Search"
                >
                  UP
                </Badge>
              ) : null}
              {!character.released ? (
                <Badge variant="secondary" size="sm">
                  Upcoming
                </Badge>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Badge
                variant={character.rank === 'S' ? 'accent' : 'default'}
                size="sm"
                mono
              >
                {character.rank}
              </Badge>
              <AttributeBadge attribute={character.attribute} size="sm" />
              <SpecialtyBadge specialty={character.specialty} size="sm" />
              <span className="text-xs text-[var(--text-muted)]">
                {character.faction}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border-default)] pt-2 sm:shrink-0 sm:flex-nowrap sm:justify-end sm:gap-3 sm:border-t-0 sm:pt-0">
            <div
              className="flex flex-col items-start sm:items-end"
              data-testid="pull-option-account-strength"
            >
              <div className="flex items-baseline gap-1">
                <span
                  className={`font-mono-num text-sm font-bold ${deltaASColor}`}
                >
                  {formatSignedNumber(primaryASValue, 2)}
                </span>
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                  {primaryASSuffix}
                </span>
              </div>
              <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                Acct {asBefore.toFixed(1)} → {asAfter.toFixed(1)} (
                {formatSignedNumber(deltaAS, 2)})
              </span>
            </div>

            {!isVertical && opt.tier ? (
              <div className="flex flex-col items-end">
                <TierStamp tier={opt.tier} size="md" showFullLabel />
                <span className="mt-0.5 text-xs font-medium text-[var(--text-muted)]">
                  {opt.tier} for you
                </span>
              </div>
            ) : isVertical ? (
              <div className="flex flex-col items-end gap-1">
                <div className="flex flex-wrap items-baseline justify-end gap-1.5">
                  <span
                    className={`font-mono-num text-xs font-semibold ${deltaPctColor}`}
                  >
                    {formatSignedPercent(deltaTierPct, 1)} Tier Score
                  </span>
                  {opt.pullCost > 0 && Math.abs(opt.pullCost - 1) > 1e-6 ? (
                    <span className="font-mono-num text-[11px] text-[var(--text-secondary)]">
                      ({formatSignedPercent(deltaTierPctPerPull, 1)} / Pull)
                    </span>
                  ) : null}
                </div>
                {opt.deltaTierScoreBaselinePct !== undefined &&
                opt.baselineInvestmentLabel &&
                Math.abs(opt.deltaTierScoreBaselinePct - deltaTierPct) >= 0.05 ? (
                  <TooltipChip
                    tooltip="Incremental % relative to this agent's default baseline (matches Roster sheet)"
                    className="font-mono-num text-[11px] text-[var(--text-muted)]"
                  >
                    <span>
                      {formatSignedPercent(opt.deltaTierScoreBaselinePct, 1)} from{' '}
                      {opt.baselineInvestmentLabel} baseline
                    </span>
                  </TooltipChip>
                ) : null}
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {hasTierShift ? (
                    <Badge
                      variant={deltaTierPct >= 0 ? 'success' : 'warning'}
                      size="sm"
                    >
                      {opt.baselineTier} → {opt.newTier}
                    </Badge>
                  ) : null}
                  {opt.fromInvestment ? (
                    <Badge variant="outline" size="sm" mono>
                      {formatAgentInvestmentShort(opt.fromInvestment, character)}{' '}
                      →{' '}
                      {formatAgentInvestmentShort(opt.toInvestment, character)}
                    </Badge>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* Primary KPIs Grid */}
        {!isVertical ? (
          <div className="grid grid-cols-2 gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 text-xs sm:grid-cols-4">
            <div>
              <div className="text-xs text-[var(--text-muted)]">
                Account Strength
              </div>
              <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                <span className="text-[var(--text-secondary)]">
                  {asBefore.toFixed(1)}
                </span>
                <span className="mx-1 text-[var(--text-muted)]">→</span>
                <span className="text-[var(--accent-primary-text)]">
                  {asAfter.toFixed(1)}
                </span>
              </div>
              <div className={`font-mono-num text-[11px] font-semibold ${deltaASColor}`}>
                {formatSignedNumber(deltaAS, 2)} ({formatSignedNumber(deltaASPerPull, 2)} / Pull)
              </div>
            </div>

            <div>
              <div className="text-xs text-[var(--text-muted)]">Tier Score</div>
              <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--accent-primary-text)]">
                {(opt.tierScore ?? 0).toFixed(3)}
              </div>
            </div>

            <div>
              <div className="text-xs text-[var(--text-muted)]">
                Meta Teams Unlocked
              </div>
              <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                {opt.characterMetaTeamsCount ?? 0}
              </div>
            </div>

            <div>
              <div className="text-xs text-[var(--text-muted)]">
                Strongest Team
              </div>
              <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                {(opt.characterMaxTeamStrength ?? 0) > 0
                  ? (opt.characterMaxTeamStrength ?? 0).toFixed(2)
                  : '—'}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 text-xs sm:grid-cols-4">
            <div>
              <div className="text-xs text-[var(--text-muted)]">
                Account Strength
              </div>
              <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                <span className="text-[var(--text-secondary)]">
                  {asBefore.toFixed(1)}
                </span>
                <span className="mx-1 text-[var(--text-muted)]">→</span>
                <span className="text-[var(--accent-primary-text)]">
                  {asAfter.toFixed(1)}
                </span>
              </div>
              <div className={`font-mono-num text-[11px] font-semibold ${deltaASColor}`}>
                {formatSignedNumber(deltaAS, 2)} ({formatSignedNumber(deltaASPerPull, 2)} / Pull)
              </div>
            </div>

            <div>
              <div className="text-xs text-[var(--text-muted)]">Tier Score</div>
              <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                <span className="text-[var(--text-secondary)]">
                  {baselineTierScore.toFixed(3)}
                </span>
                <span className="mx-1 text-[var(--text-muted)]">→</span>
                <span className="text-[var(--accent-primary-text)]">
                  {newTierScore.toFixed(3)}
                </span>
              </div>
              {opt.baselineTier ? (
                <div className="text-[11px] text-[var(--text-muted)]">
                  {hasTierShift
                    ? `${opt.baselineTier} → ${opt.newTier}`
                    : opt.baselineTier}
                </div>
              ) : null}
              {exceedsBaselineCeiling ? (
                <TooltipChip
                  data-testid="tier-score-ceiling-caption"
                  tooltip="Vertical upgrades use fixed baseline denominators from your current Built roster so even your #1 agent shows real % growth rather than clamping to 1.000."
                  showInfoIcon={false}
                  className="mt-0.5 text-[10px] font-medium text-[var(--status-info)]"
                >
                  <InfoIcon size={11} className="shrink-0" />
                  <span>Exceeds 1.000 baseline ceiling</span>
                </TooltipChip>
              ) : null}
            </div>

            <div>
              <div className="text-xs text-[var(--text-muted)]">Best Team</div>
              <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                <span className="text-[var(--text-secondary)]">
                  {charMaxBefore.toFixed(2)}
                </span>
                <span className="mx-1 text-[var(--text-muted)]">→</span>
                <span>{charMaxAfter.toFixed(2)}</span>
              </div>
              <div className={`font-mono-num text-[11px] font-semibold ${charMaxDeltaColor}`}>
                ({formatSignedNumber(charMaxDelta, 2)})
              </div>
            </div>

            <div>
              <div className="text-xs text-[var(--text-muted)]">Meta Teams</div>
              <div className="font-mono-num mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                <span className="text-[var(--text-secondary)]">
                  {charMetaBefore}
                </span>
                <span className="mx-1 text-[var(--text-muted)]">→</span>
                <span>{charMetaAfter}</span>
              </div>
              <div className={`font-mono-num text-[11px] font-semibold ${charMetaDeltaColor}`}>
                ({formatSignedNumber(charMetaDelta, 0)})
              </div>
            </div>
          </div>
        )}

        {topCellGains.length > 0 ? (
          <div
            className="flex flex-wrap items-center gap-1.5 text-[11px]"
            data-testid="pull-option-coverage-gains"
          >
            <span className="font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              Top Gains:
            </span>
            {topCellGains.map((gain) => {
              const isFocusedChip =
                focusTarget?.kind === gain.kind && focusTarget.id === gain.id;
              return (
                <span
                  key={`${gain.kind}:${gain.id}`}
                  className={`font-mono-num inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-semibold ${
                    isFocusedChip
                      ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                  }`}
                >
                  <span>{gain.label}</span>
                  <span className="text-[var(--status-success)]">
                    +{gain.delta.toFixed(1)}
                  </span>
                </span>
              );
            })}
          </div>
        ) : null}

        {/* Actions Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {isVertical ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => onApplyUpgrade(opt)}
                leftIcon={<CheckIcon size={14} />}
                className="min-h-[40px] sm:min-h-[34px]"
              >
                Apply Upgrade
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                onClick={() => onMarkBuilt(character.id)}
                leftIcon={<PlusIcon size={14} />}
                className="min-h-[40px] sm:min-h-[34px]"
              >
                Mark Built
              </Button>
            )}

            <Button
              variant={inSim ? 'secondary' : 'outline'}
              size="sm"
              leftIcon={inSim ? undefined : <PlusIcon size={12} />}
              onClick={() =>
                onToggleSim(
                  character.id,
                  isVertical ? opt.toInvestment : undefined
                )
              }
            >
              {inSim ? 'In Sim' : 'Sim'}
            </Button>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onOpenDetail(character.id)}
            >
              Inspect Kit
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-expanded={expanded}
              disabled={topTeams.length === 0}
              onClick={onToggleExpand}
              rightIcon={
                expanded ? (
                  <ChevronUpIcon size={14} />
                ) : (
                  <ChevronDownIcon size={14} />
                )
              }
            >
              {isVertical
                ? 'Top Improved Teams'
                : `Top ${topTeams.length || 3} Teams`}
            </Button>
          </div>
        </div>

        {/* Expandable Top Teams / Top Improved Teams */}
        {expanded && topTeams.length > 0 ? (
          <div className="space-y-1.5 border-t border-[var(--border-default)] pt-2.5">
            <div className="text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              {isVertical
                ? `Top ${topTeams.length} Improved Teams`
                : `Top ${topTeams.length} Strongest Teams With Your Roster`}
            </div>
            {topTeams.map((team, idx) => (
              <button
                key={team.teamId}
                type="button"
                onClick={() => onJumpToTeam([...team.characterIds])}
                className="st-touch-adaptive flex w-full flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-2 text-left text-xs transition-colors hover:border-[var(--border-active)] hover:bg-[var(--bg-elevated)]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono-num text-xs font-bold text-[var(--text-muted)]">
                    #{idx + 1}
                  </span>
                  <TeamsIcon
                    size={13}
                    className="shrink-0 text-[var(--text-muted)]"
                  />
                  <span className="truncate text-[var(--text-primary)]">
                    {team.characterIds.map((cid, pos) => {
                      const isTarget = cid === character.id;
                      const isOwned = builtIdSet.has(cid);
                      const name = charactersById.get(cid)?.name ?? cid;
                      return (
                        <span key={cid}>
                          {pos > 0 ? (
                            <span className="mx-1 text-[var(--text-muted)]">
                              /
                            </span>
                          ) : null}
                          <span
                            className={
                              isTarget
                                ? 'font-bold text-[var(--accent-primary-text)]'
                                : isOwned
                                  ? 'font-medium text-[var(--text-primary)]'
                                  : 'text-[var(--text-secondary)]'
                            }
                          >
                            {name}
                          </span>
                        </span>
                      );
                    })}
                  </span>
                </div>

                <span className="font-mono-num shrink-0 rounded-sm bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-bold">
                  {team.beforeStrength !== null ? (
                    <>
                      <span className="text-[var(--text-muted)]">
                        {team.beforeStrength.toFixed(2)}
                      </span>
                      <span className="mx-1 text-[var(--text-muted)]">→</span>
                      <span className="text-[var(--text-primary)]">
                        {team.afterStrength.toFixed(2)}
                      </span>
                      <span
                        className={`ml-1 ${
                          team.deltaStrength > 0.005
                            ? 'text-[var(--status-success)]'
                            : 'text-[var(--text-muted)]'
                        }`}
                      >
                        ({formatSignedNumber(team.deltaStrength, 2)})
                      </span>
                    </>
                  ) : (
                    <span className="text-[var(--accent-primary-text)]">
                      {team.afterStrength.toFixed(2)}
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

export function WhoToBuildView(): JSX.Element {
  const {
    client,
    ready,
    engineRevision,
    openCharacterDetail,
    jumpToTeamsWithCharacters,
    setActiveTab,
    tierList,
    whoToBuildMode: wtbMode,
    setWhoToBuildMode: setWtbMode,
    computeGeneralPullAdvisor,
  } = useOptimizer();
  const {
    profile,
    builtIds,
    builtIdSet,
    setBuiltIds,
    tierListParams,
    accountBenchmark,
    isAccountBenchmarkCustomized,
    setAccountBenchmark,
    resetAccountBenchmark,
    customEndgamePresets,
    investments,
    applyInvestments,
    setAgentInvestment,
    setApplyInvestments,
    restoreProfileFields,
  } = useUserProfile();
  const { confirmAction } = useActionFeedback();
  const { characters, charactersById } = useMergedCharacters();
  const { isPhone } = useFormFactor();

  const [onlyReleased, setOnlyReleased] = useState<boolean>(
    tierListParams.onlyIncludeReleased
  );
  const [onlyOnBanner, setOnlyOnBanner] = useState<boolean>(false);
  const [pullScope, setPullScope] = useState<PullAdvisorScope>('all');
  const [pullSortMode, setPullSortMode] = useState<'perPull' | 'total'>(
    'perPull'
  );
  const [includeTwoPulls, setIncludeTwoPulls] = useState<boolean>(false);
  const [isBenchmarkDrawerOpen, setIsBenchmarkDrawerOpen] = useState<boolean>(false);
  const [isRotationDrawerOpen, setIsRotationDrawerOpen] = useState<boolean>(false);

  const endgamePresetCatalog = useMemo(
    () =>
      buildEndgameAdvisorPresetCatalog(
        CANONICAL_ROTATIONS.rotations,
        customEndgamePresets
      ),
    [customEndgamePresets]
  );

  const [selectedEndgamePresetId, setSelectedEndgamePresetId] = useState<string>(
    () => endgamePresetCatalog.defaultPresetId
  );

  const isEndgameCombinedMode =
    endgamePresetCatalog.combinedPair.length >= 2 &&
    selectedEndgamePresetId === COMBINED_SD5_DA_PRESET_ID;
  const activeEndgameSinglePreset = useMemo(
    () =>
      endgamePresetCatalog.individualPresets.find(
        (p) => p.id === selectedEndgamePresetId
      ) ?? endgamePresetCatalog.individualPresets[0],
    [endgamePresetCatalog.individualPresets, selectedEndgamePresetId]
  );
  const endgameTargetLabel = isEndgameCombinedMode
    ? COMBINED_SD5_DA_PRESET_NAME
    : (activeEndgameSinglePreset?.name ?? 'Active Endgame Rotation');
  const isEndgameRotationCustomized =
    selectedEndgamePresetId !== endgamePresetCatalog.defaultPresetId;

  const [endgameStatus, setEndgameStatus] = useState<{
    loading: boolean;
    computeTimeMs?: number;
  }>({ loading: false });
  const handleEndgameStatusChange = useCallback(
    (status: { loading: boolean; computeTimeMs?: number }) => {
      setEndgameStatus(status);
    },
    []
  );

  const generalSortBy: GeneralPullSortBy =
    pullSortMode === 'total'
      ? 'deltaAccountStrength'
      : 'deltaAccountStrengthPerPull';
  const endgameSortBy: EndgamePullSortBy =
    pullSortMode === 'total' ? 'deltaSortScore' : 'deltaSortScorePerPull';

  const onBannerCount = useMemo(
    () =>
      characters.filter((c) => c.rank === 'S' && c.onBanner === true).length,
    [characters]
  );

  // Lifted investment-aware What-If state (shared across General Meta & Endgame Impact).
  // Built agents are intentionally retained so users can simulate vertical Mindscape/W1 upgrades.
  const [rawWhatIfIds, setRawWhatIfIds] = useState<string[]>([]);
  const [whatIfInvestments, setWhatIfInvestments] = useState<
    Record<string, AgentInvestment>
  >({});

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedAttributes, setSelectedAttributes] = useState<Attribute[]>([]);
  const [selectedSpecialties, setSelectedSpecialties] = useState<Specialty[]>(
    []
  );
  const [selectedFilterAgentIds, setSelectedFilterAgentIds] = useState<
    string[]
  >([]);
  const [focusTarget, setFocusTarget] =
    useState<AccountStrengthFocusTarget | null>(null);
  const [showFiltersMobile, setShowFiltersMobile] = useState<boolean>(false);
  const [previewBaseline, setPreviewBaseline] = useState<boolean>(false);
  const [expandedOptionIds, setExpandedOptionIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );

  const [advisorResult, setAdvisorResult] =
    useState<GeneralPullAdvisorResult | null>(null);
  const [wtbResult, setWtbResult] = useState<WhoToBuildResult | null>(null);
  const [baselineTierList, setBaselineTierList] =
    useState<TierListResult | null>(null);
  const [computingAdvisor, setComputingAdvisor] = useState<boolean>(false);
  const [computingWhatIf, setComputingWhatIf] = useState<boolean>(false);
  const [wtbError, setWtbError] = useState<string | null>(null);

  const advisorSeqRef = useRef<number>(0);
  const wtbSeqRef = useRef<number>(0);

  const poolCandidateIds = useMemo(
    () => getUnbuiltCandidateIds(characters, builtIdSet, onlyReleased),
    [characters, builtIdSet, onlyReleased]
  );

  const effectiveCandidateIds = useMemo(
    () =>
      buildEffectiveWhoToBuildCandidates(
        poolCandidateIds,
        rawWhatIfIds,
        builtIdSet
      ),
    [poolCandidateIds, rawWhatIfIds, builtIdSet]
  );

  const activeWhatIfInvestments = useMemo<
    Record<string, AgentInvestment> | undefined
  >(() => {
    if (rawWhatIfIds.length === 0) return undefined;
    const out: Record<string, AgentInvestment> = {};
    for (const cid of rawWhatIfIds) {
      const char = charactersById.get(cid);
      if (!char) continue;
      const override = whatIfInvestments[cid];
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
    rawWhatIfIds,
    whatIfInvestments,
    charactersById,
    builtIdSet,
    investments,
    applyInvestments,
  ]);

  const handleAddFilterAgent = useCallback((characterId: string) => {
    setSelectedFilterAgentIds((prev) =>
      prev.includes(characterId) ? prev : [...prev, characterId]
    );
  }, []);

  const handleRemoveFilterAgent = useCallback((characterId: string) => {
    setSelectedFilterAgentIds((prev) =>
      prev.filter((id) => id !== characterId)
    );
  }, []);

  const handleClearFilterAgents = useCallback(() => {
    setSelectedFilterAgentIds([]);
  }, []);

  const handleToggleWhatIf = useCallback(
    (characterId: string, presetInvestment?: ResolvedAgentInvestment) => {
      const isCurrentlySelected = rawWhatIfIds.includes(characterId);
      setRawWhatIfIds((prev) => toggleWhatIfCandidate(prev, characterId));

      if (isCurrentlySelected) {
        setWhatIfInvestments((prev) => {
          if (!(characterId in prev)) return prev;
          const next = { ...prev };
          delete next[characterId];
          return next;
        });
        return;
      }

      const char = charactersById.get(characterId);
      if (!char) return;
      const initialInv =
        presetInvestment ??
        buildDefaultWhatIfInvestment(
          char,
          builtIdSet,
          investments,
          applyInvestments
        );
      setWhatIfInvestments((prev) => ({
        ...prev,
        [characterId]: initialInv,
      }));
    },
    [rawWhatIfIds, charactersById, builtIdSet, investments, applyInvestments]
  );

  const handleSetWhatIfCandidates = useCallback(
    (
      ids: string[],
      presetInvestments?: Readonly<Record<string, AgentInvestment>>
    ) => {
      const deduped = Array.from(new Set(ids)).slice(0, 8);
      setRawWhatIfIds(deduped);
      setWhatIfInvestments((prev) => {
        const next: Record<string, AgentInvestment> = {};
        for (const cid of deduped) {
          if (presetInvestments?.[cid]) {
            const pInv = presetInvestments[cid]!;
            const wPhase = resolveWEnginePhase(pInv, 0);
            next[cid] = {
              mindscape: pInv.mindscape ?? 0,
              wEnginePhase: wPhase,
              hasSigWEngine: wPhase >= 1,
              ...(pInv.potential !== undefined
                ? { potential: pInv.potential }
                : {}),
            };
          } else if (!presetInvestments && prev[cid]) {
            next[cid] = prev[cid]!;
          } else {
            const char = charactersById.get(cid);
            if (char) {
              next[cid] = buildDefaultWhatIfInvestment(
                char,
                builtIdSet,
                investments,
                applyInvestments
              );
            }
          }
        }
        return next;
      });
    },
    [charactersById, builtIdSet, investments, applyInvestments]
  );

  const handleUpdateWhatIfInvestment = useCallback(
    (characterId: string, patch: Partial<AgentInvestment>) => {
      const char = charactersById.get(characterId);
      if (!char) return;
      setWhatIfInvestments((prev) => {
        const base =
          prev[characterId] ??
          buildDefaultWhatIfInvestment(
            char,
            builtIdSet,
            investments,
            applyInvestments
          );
        const merged: AgentInvestment = {
          ...base,
          ...patch,
        };
        if (patch.wEnginePhase !== undefined) {
          merged.hasSigWEngine = patch.wEnginePhase >= 1;
        } else if (patch.hasSigWEngine !== undefined) {
          merged.wEnginePhase = patch.hasSigWEngine ? 1 : 0;
        }
        return {
          ...prev,
          [characterId]: merged,
        };
      });
    },
    [charactersById, builtIdSet, investments, applyInvestments]
  );

  const handleClearWhatIf = useCallback(() => {
    setRawWhatIfIds([]);
    setWhatIfInvestments({});
  }, []);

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
    (opt: PullUpgradeOption) => {
      const char = charactersById.get(opt.characterId);
      if (!char) return;
      const fromInv =
        opt.fromInvestment ??
        getEffectiveAgentInvestment(char, investments, applyInvestments);
      const fromLabel = formatAgentInvestmentShort(fromInv, char);
      const toLabel = formatAgentInvestmentShort(opt.toInvestment, char);
      const sigName =
        opt.upgradeKind === 'sigWEngine' ||
        opt.toInvestment.wEnginePhase >= 1 ||
        opt.toInvestment.hasSigWEngine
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
          `Pull cost: ${opt.costLabel}`,
        ],
        confirmLabel: 'Apply Upgrade',
        onConfirm: () => {
          setAgentInvestment(opt.characterId, opt.toInvestment);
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
      charactersById,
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

  // 1. Holistic Horizontal + Vertical General Pull Advisor (when builtIds.length >= 3 & General Meta)
  useEffect(() => {
    if (!ready || builtIds.length < 3 || wtbMode !== 'general') {
      if (builtIds.length < 3) {
        setAdvisorResult(null);
      }
      return;
    }

    const seq = ++advisorSeqRef.current;
    setComputingAdvisor(true);
    setWtbError(null);

    const run = async () => {
      try {
        const res = await computeGeneralPullAdvisor({
          tierListParams: {
            ...tierListParams,
            onlyIncludeReleased: onlyReleased,
          },
          accountBenchmark,
          includeHorizontal: true,
          includeVertical: true,
          includeUnreleased: !onlyReleased,
        });
        if (seq !== advisorSeqRef.current) return;
        setAdvisorResult(res);
        setComputingAdvisor(false);
      } catch (err) {
        if (seq !== advisorSeqRef.current) return;
        setWtbError(err instanceof Error ? err.message : String(err));
        setComputingAdvisor(false);
      }
    };

    void run();
  }, [
    ready,
    builtIds.length,
    wtbMode,
    onlyReleased,
    tierListParams,
    accountBenchmark,
    engineRevision,
    computeGeneralPullAdvisor,
  ]);

  // 2. What-If Simulation (and sparse-roster < 3 onboarding / baseline preview)
  useEffect(() => {
    if (!ready || wtbMode !== 'general') return;

    const needsSparseCompute = builtIds.length < 3;
    const needsWhatIfCompute = rawWhatIfIds.length > 0;

    if (!needsSparseCompute && !needsWhatIfCompute) {
      setWtbResult(null);
      setBaselineTierList(null);
      setComputingWhatIf(false);
      return;
    }

    const seq = ++wtbSeqRef.current;
    const evalParams: TierListParams = {
      ...tierListParams,
      onlyIncludeReleased: onlyReleased,
    };

    // For built >= 3, only evaluate solo baselines for unbuilt agents inside the active What-If bundle
    const soloCandidates = needsSparseCompute
      ? effectiveCandidateIds
      : rawWhatIfIds.filter((id) => !builtIdSet.has(id));

    setComputingWhatIf(true);
    setWtbError(null);

    const run = async () => {
      try {
        const res = await client.computeWhoToBuild(
          evalParams,
          soloCandidates,
          rawWhatIfIds.length > 0 ? rawWhatIfIds : undefined,
          activeWhatIfInvestments,
          accountBenchmark
        );
        if (seq !== wtbSeqRef.current) return;
        setWtbResult(res);

        if (needsSparseCompute && previewBaseline) {
          const baseTier = await client.computeTierList({
            ...tierListParams,
            onlyIncludeBuilt: false,
            onlyIncludeReleased: onlyReleased,
          });
          if (seq !== wtbSeqRef.current) return;
          setBaselineTierList(baseTier);
        } else {
          setBaselineTierList(null);
        }

        setComputingWhatIf(false);
      } catch (err) {
        if (seq !== wtbSeqRef.current) return;
        setWtbError(err instanceof Error ? err.message : String(err));
        setComputingWhatIf(false);
      }
    };

    void run();
  }, [
    client,
    ready,
    wtbMode,
    builtIds.length,
    builtIdSet,
    onlyReleased,
    rawWhatIfIds,
    activeWhatIfInvestments,
    effectiveCandidateIds,
    engineRevision,
    tierListParams,
    accountBenchmark,
    previewBaseline,
  ]);

  const attributeOptions = useMemo<FilterPillOption<Attribute>[]>(
    () =>
      ATTRIBUTES.map((attr) => {
        const def = ATTRIBUTE_ICON_DEFS[attr];
        return {
          value: attr,
          label: attr,
          icon: (
            <AttributeIcon attribute={attr} size={14} useSemanticColor={false} />
          ),
          accentColorToken: def.colorToken,
          accentBgToken: def.bgToken,
          accentBorderToken: def.borderToken,
        };
      }),
    []
  );

  const specialtyOptions = useMemo<FilterPillOption<Specialty>[]>(
    () =>
      SPECIALTIES.map((spec) => ({
        value: spec,
        label: spec,
        icon: <SpecialtyIcon specialty={spec} size={14} />,
      })),
    []
  );

  const needsMoreBuilt = builtIds.length < 3;
  const showingBaseline = needsMoreBuilt && previewBaseline;
  const computing = computingAdvisor || computingWhatIf;

  const rankedPullOptions = useMemo(
    () =>
      filterAndSortGeneralPullOptions(
        advisorResult?.options ?? [],
        charactersById,
        {
          scope: pullScope,
          sortBy: generalSortBy,
          includeTwoPulls,
          onlyReleased,
          onlyOnBanner,
          searchQuery,
          attributes: selectedAttributes,
          specialties: selectedSpecialties,
          agentIds: selectedFilterAgentIds,
          focusTarget,
        }
      ),
    [
      advisorResult?.options,
      charactersById,
      pullScope,
      generalSortBy,
      includeTwoPulls,
      onlyReleased,
      onlyOnBanner,
      searchQuery,
      selectedAttributes,
      selectedSpecialties,
      selectedFilterAgentIds,
      focusTarget,
    ]
  );

  const activeSourceRecommendations = useMemo(() => {
    if (showingBaseline) {
      return buildBaselineRecommendationsFromTierList(
        baselineTierList,
        builtIdSet
      );
    }
    return wtbResult?.recommendations ?? [];
  }, [showingBaseline, baselineTierList, builtIdSet, wtbResult]);

  const sparseRankedItems = useMemo(
    () =>
      filterWhoToBuildRecommendations(
        activeSourceRecommendations,
        charactersById,
        builtIdSet,
        {
          onlyReleased,
          onlyOnBanner,
          searchQuery,
          attributes: selectedAttributes,
          specialties: selectedSpecialties,
          agentIds: selectedFilterAgentIds,
        },
        showingBaseline
      ),
    [
      activeSourceRecommendations,
      charactersById,
      builtIdSet,
      onlyReleased,
      onlyOnBanner,
      searchQuery,
      selectedAttributes,
      selectedSpecialties,
      selectedFilterAgentIds,
      showingBaseline,
    ]
  );

  const generalTopTwoPicks = useMemo<WhatIfPresetPick[]>(() => {
    const picks: WhatIfPresetPick[] = [];
    const seen = new Set<string>();
    const addPick = (
      characterId: string,
      label?: string,
      investment?: ResolvedAgentInvestment
    ) => {
      if (seen.has(characterId)) return;
      seen.add(characterId);
      picks.push({ characterId, label, investment });
    };

    for (const item of rankedPullOptions) {
      addPick(
        item.character.id,
        formatPullUpgradeBadgeLabel(item.option, item.character),
        item.option.toInvestment
      );
      if (picks.length >= 2) return picks;
    }

    if (advisorResult?.options) {
      const sortedAll = filterAndSortGeneralPullOptions(
        advisorResult.options,
        charactersById,
        {
          scope: 'all',
          sortBy: generalSortBy,
          includeTwoPulls,
          onlyReleased,
          searchQuery: '',
          attributes: [],
          specialties: [],
        }
      );
      for (const item of sortedAll) {
        addPick(
          item.character.id,
          formatPullUpgradeBadgeLabel(item.option, item.character),
          item.option.toInvestment
        );
        if (picks.length >= 2) return picks;
      }
    }

    for (const item of sparseRankedItems) {
      addPick(item.character.id);
      if (picks.length >= 2) return picks;
    }
    return picks;
  }, [
    rankedPullOptions,
    advisorResult?.options,
    charactersById,
    generalSortBy,
    includeTwoPulls,
    onlyReleased,
    sparseRankedItems,
  ]);

  const topUnbuiltFallbackIds = useMemo(
    () =>
      [...(advisorResult?.horizontalOptions ?? [])]
        .sort(
          (a, b) =>
            (b.deltaAccountStrengthPerPull ?? 0) -
              (a.deltaAccountStrengthPerPull ?? 0) ||
            (b.tierScore ?? 0) - (a.tierScore ?? 0) ||
            (b.characterMaxTeamStrength ?? 0) -
              (a.characterMaxTeamStrength ?? 0)
        )
        .slice(0, 2)
        .map((o) => o.characterId),
    [advisorResult?.horizontalOptions]
  );

  const filteredGeneralSynergyDuos = useMemo(
    () =>
      filterSynergyDuos(advisorResult?.synergyDuos, charactersById, {
        onlyReleased,
        onlyOnBanner,
        searchQuery,
        attributes: selectedAttributes,
        specialties: selectedSpecialties,
        agentIds: selectedFilterAgentIds,
      }),
    [
      advisorResult?.synergyDuos,
      charactersById,
      onlyReleased,
      onlyOnBanner,
      searchQuery,
      selectedAttributes,
      selectedSpecialties,
      selectedFilterAgentIds,
    ]
  );

  const toggleAttribute = (attr: Attribute) => {
    setSelectedAttributes((prev) =>
      prev.includes(attr) ? prev.filter((a) => a !== attr) : [...prev, attr]
    );
  };

  const toggleSpecialty = (spec: Specialty) => {
    setSelectedSpecialties((prev) =>
      prev.includes(spec) ? prev.filter((s) => s !== spec) : [...prev, spec]
    );
  };

  const toggleExpandOption = (optionId: string) => {
    setExpandedOptionIds((prev) => {
      const next = new Set(prev);
      if (next.has(optionId)) {
        next.delete(optionId);
      } else {
        next.add(optionId);
      }
      return next;
    });
  };

  const hasFilters =
    onlyOnBanner ||
    searchQuery.trim().length > 0 ||
    selectedAttributes.length > 0 ||
    selectedSpecialties.length > 0 ||
    selectedFilterAgentIds.length > 0 ||
    (wtbMode === 'general' && focusTarget !== null);

  const resetFilters = () => {
    setOnlyOnBanner(false);
    setSearchQuery('');
    setSelectedAttributes([]);
    setSelectedSpecialties([]);
    setSelectedFilterAgentIds([]);
    setFocusTarget(null);
  };

  const activeFilterCount =
    (onlyOnBanner ? 1 : 0) +
    selectedAttributes.length +
    selectedSpecialties.length +
    selectedFilterAgentIds.length +
    (wtbMode === 'general' && focusTarget ? 1 : 0);

  const hasNonZeroSoloRecommendations = sparseRankedItems.some(
    (item) => item.recommendation.maxTeamStrength > 0
  );

  const computeTimeMs = needsMoreBuilt
    ? wtbResult?.computeTimeMs
    : advisorResult?.computeTimeMs;
  const activeComputing =
    wtbMode === 'general' ? computing : endgameStatus.loading;
  const activeComputeTimeMs =
    wtbMode === 'general' ? computeTimeMs : endgameStatus.computeTimeMs;

  return (
    <div className="space-y-4">
      {/* Header & Filter Bar */}
      <Card hazardAccent className="!overflow-visible">
        <CardContent className="space-y-4 pt-1">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <WhoToBuildIcon
                  size={20}
                  className="shrink-0 text-[var(--accent-primary-text)]"
                />
                <h2 className="font-display text-lg font-bold tracking-wide text-[var(--text-primary)]">
                  Who To Build
                </h2>
                {wtbMode === 'general' && showingBaseline ? (
                  <Badge variant="info" dot>
                    Baseline Preview
                  </Badge>
                ) : null}
                {activeComputing ? (
                  <Badge variant="info" dot>
                    Simulating
                  </Badge>
                ) : null}
              </div>
              {wtbMode === 'general' ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                  <span>
                    Ranks New Agents and Built Vertical Upgrades together by{' '}
                    <strong>Account Strength</strong> (0–100+ across the
                    24-matchup Evergreen Gauntlet, Meta ≥{' '}
                    <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                      {(
                        advisorResult?.resolvedMetaThreshold ??
                        tierList?.resolvedMetaThreshold ??
                        tierListParams.metaStrengthThreshold
                      ).toFixed(2)}
                    </span>
                    ).
                  </span>
                  <MetaThresholdInfoButton />
                </div>
              ) : (
                <p className="text-xs text-[var(--text-secondary)]">
                  Ranks New Agents and Built Vertical Upgrades together by{' '}
                  <strong>% Score gain</strong> and first-clear unlock across{' '}
                  <strong>{endgameTargetLabel}</strong> ({builtIds.length}{' '}
                  currently Built).
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <SegmentedControl<'general' | 'endgame'>
                ariaLabel="Who To Build simulation mode"
                size="sm"
                value={wtbMode}
                onChange={setWtbMode}
                options={[
                  { value: 'general', label: 'General Meta' },
                  { value: 'endgame', label: 'Endgame Impact' },
                ]}
              />
              {wtbMode === 'general' ? (
                <Button
                  type="button"
                  variant={isAccountBenchmarkCustomized ? 'primary' : 'outline'}
                  size="sm"
                  data-testid="open-account-benchmark-btn"
                  leftIcon={<SettingsIcon size={14} />}
                  onClick={() => setIsBenchmarkDrawerOpen(true)}
                >
                  Benchmark
                </Button>
              ) : (
                <Button
                  type="button"
                  variant={isEndgameRotationCustomized ? 'primary' : 'outline'}
                  size="sm"
                  data-testid="open-endgame-rotation-btn"
                  leftIcon={<SettingsIcon size={14} />}
                  onClick={() => setIsRotationDrawerOpen(true)}
                >
                  Rotation
                </Button>
              )}
              <InvestmentModeToggle
                compact
                applyInvestments={applyInvestments}
                onToggle={setApplyInvestments}
                investments={investments}
              />
              <Badge variant="default" mono>
                {builtIds.length} Built
              </Badge>
              <Badge variant="default" mono>
                {poolCandidateIds.length} Unbuilt
              </Badge>
              {activeComputeTimeMs !== undefined ? (
                <Badge variant="outline" mono>
                  {activeComputeTimeMs.toFixed(wtbMode === 'general' ? 1 : 0)}{' '}
                  ms
                </Badge>
              ) : null}
            </div>
          </div>

          {/* Shared Controls Row (All Pulls | New Agents | Vertical Upgrades, Sort Toggle, 2-Pull & Release Controls) */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
            <div className="flex flex-wrap items-center gap-2">
              {wtbMode === 'endgame' || !needsMoreBuilt ? (
                <>
                  <SegmentedControl<PullAdvisorScope>
                    ariaLabel="Pull recommendation view"
                    size="sm"
                    value={pullScope}
                    onChange={setPullScope}
                    options={[
                      { value: 'all', label: 'All Pulls' },
                      { value: 'horizontal', label: 'New Agents' },
                      { value: 'vertical', label: 'Vertical Upgrades' },
                    ]}
                  />

                  <SegmentedControl<'perPull' | 'total'>
                    ariaLabel="Pull sort metric"
                    size="sm"
                    value={pullSortMode}
                    onChange={setPullSortMode}
                    options={[
                      { value: 'perPull', label: 'Δ / Pull' },
                      { value: 'total', label: 'Δ Score' },
                    ]}
                  />

                  <button
                    type="button"
                    aria-pressed={includeTwoPulls}
                    onClick={() => setIncludeTwoPulls((v) => !v)}
                    title="Include single-agent ~2-Pull stopping points (M0W1, M1W0, M0→M2, M0W0→M1W1). For 2-agent package deals, check Synergy Duos in the What-If Pull Simulator."
                    className={[
                      'st-touch-adaptive inline-flex min-h-[34px] items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors',
                      includeTwoPulls
                        ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    <CheckIcon size={12} />
                    <span>Include 2-Pull</span>
                  </button>
                </>
              ) : null}

              <button
                type="button"
                aria-pressed={onlyReleased}
                onClick={() => setOnlyReleased((v) => !v)}
                className={[
                  'st-touch-adaptive inline-flex min-h-[34px] items-center gap-1.5 rounded-sm border px-3 py-1 text-xs font-semibold transition-colors',
                  onlyReleased
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                <CheckIcon size={13} />
                <span>Only Released</span>
              </button>

              <button
                type="button"
                data-testid="wtb-on-banner-toggle"
                aria-pressed={onlyOnBanner}
                onClick={() => setOnlyOnBanner((v) => !v)}
                title="Show only currently featured S-Rank Exclusive & W-Engine banner agents/upgrades"
                className={[
                  'st-touch-adaptive inline-flex min-h-[34px] items-center gap-1.5 rounded-sm border px-3 py-1 text-xs font-semibold transition-colors',
                  onlyOnBanner
                    ? 'border-[var(--status-warning)] bg-[color-mix(in_srgb,var(--status-warning)_16%,transparent)] text-[var(--status-warning)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                <SparklesIcon size={13} />
                <span>
                  On Banner (UP){onBannerCount > 0 ? ` (${onBannerCount})` : ''}
                </span>
              </button>

              {isPhone ? (
                <Button
                  variant={activeFilterCount > 0 ? 'secondary' : 'outline'}
                  size="sm"
                  leftIcon={<FilterIcon size={14} />}
                  onClick={() => setShowFiltersMobile((v) => !v)}
                >
                  Filters
                  {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                </Button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                leftIcon={<RosterIcon size={14} />}
                onClick={() => setActiveTab('roster')}
              >
                Edit Built Roster
              </Button>
            </div>
          </div>

          {(wtbMode === 'endgame' || !needsMoreBuilt) &&
          (pullScope === 'vertical' || pullScope === 'all') ? (
            <p
              data-testid="vertical-pull-cost-note"
              className="text-xs text-[var(--text-muted)]"
            >
              Pull efficiency normalizes W-Engines (~62 expected pulls,
              75/25) against Agent copies/Mindscapes (~93 expected pulls,
              50/50) across{' '}
              {wtbMode === 'general'
                ? 'the Evergreen Gauntlet'
                : 'the target Endgame rotation'}
              .
            </p>
          ) : null}

          {wtbMode === 'general' && !needsMoreBuilt ? (
            <p
              data-testid="general-benchmark-note"
              className="text-xs text-[var(--text-muted)]"
            >
              <strong>Evergreen Gauntlet (6×4):</strong> 100.0 = full M0W0
              released roster across 24 balanced matchups.{' '}
              <button
                type="button"
                onClick={() => setIsBenchmarkDrawerOpen(true)}
                className="font-semibold text-[var(--accent-primary-text)] underline-offset-2 hover:underline"
              >
                Customize Benchmark
              </button>{' '}
              or switch to{' '}
              <button
                type="button"
                onClick={() => setWtbMode('endgame')}
                className="font-semibold text-[var(--accent-primary-text)] underline-offset-2 hover:underline"
              >
                Endgame Impact →
              </button>{' '}
              for active Shiyu / DA / Threshold buffs.
            </p>
          ) : wtbMode === 'endgame' ? (
            <p
              data-testid="endgame-rotation-note"
              className="text-xs text-[var(--text-muted)]"
            >
              <strong>Target Rotation:</strong> {endgameTargetLabel} — active
              boss matchups &amp; stage buffs.{' '}
              <button
                type="button"
                onClick={() => setIsRotationDrawerOpen(true)}
                className="font-semibold text-[var(--accent-primary-text)] underline-offset-2 hover:underline"
              >
                Configure Rotation
              </button>{' '}
              or switch to{' '}
              <button
                type="button"
                onClick={() => setWtbMode('general')}
                className="font-semibold text-[var(--accent-primary-text)] underline-offset-2 hover:underline"
              >
                General Meta →
              </button>{' '}
              for 24-matchup Evergreen Account Strength.
            </p>
          ) : null}

          {/* Shared Filter Bar (General Meta & Endgame Impact) */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Filter pulls & upgrades by agent, W-Engine, faction, or tag..."
                containerClassName="min-w-[220px] flex-1"
              />
              {hasFilters ? (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<ResetIcon size={13} />}
                  onClick={resetFilters}
                >
                  Clear Filters
                </Button>
              ) : null}
            </div>

            <AgentShortlistPicker
              characters={characters}
              charactersById={charactersById}
              builtIdSet={builtIdSet}
              selectedAgentIds={selectedFilterAgentIds}
              onAddAgent={handleAddFilterAgent}
              onRemoveAgent={handleRemoveFilterAgent}
              onClearAgents={handleClearFilterAgents}
            />

            {!isPhone || showFiltersMobile ? (
              <div className="space-y-2">
                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                  <span className="w-20 shrink-0 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                    Attribute
                  </span>
                  <FilterPillBar
                    ariaLabel="Filter build recommendations by attribute"
                    options={attributeOptions}
                    selectedValues={selectedAttributes}
                    onToggle={toggleAttribute}
                    onReset={() => setSelectedAttributes([])}
                  />
                </div>
                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                  <span className="w-20 shrink-0 text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                    Specialty
                  </span>
                  <FilterPillBar
                    ariaLabel="Filter build recommendations by specialty"
                    options={specialtyOptions}
                    selectedValues={selectedSpecialties}
                    onToggle={toggleSpecialty}
                    onReset={() => setSelectedSpecialties([])}
                  />
                </div>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {wtbMode === 'endgame' ? (
        <EndgameWhoToBuildPanel
          selectedWhatIfIds={rawWhatIfIds}
          whatIfInvestments={whatIfInvestments}
          onToggleWhatIf={handleToggleWhatIf}
          onSetWhatIfCandidates={handleSetWhatIfCandidates}
          onUpdateWhatIfInvestment={handleUpdateWhatIfInvestment}
          onClearWhatIf={handleClearWhatIf}
          includeUnreleased={!onlyReleased}
          onToggleIncludeUnreleased={(includeUnreleased) =>
            setOnlyReleased(!includeUnreleased)
          }
          onlyOnBanner={onlyOnBanner}
          onToggleOnlyOnBanner={() => setOnlyOnBanner((v) => !v)}
          onBannerCount={onBannerCount}
          searchQuery={searchQuery}
          selectedAttributes={selectedAttributes}
          selectedSpecialties={selectedSpecialties}
          selectedFilterAgentIds={selectedFilterAgentIds}
          onClearFilterAgents={handleClearFilterAgents}
          onClearAllFilters={resetFilters}
          selectedPresetId={selectedEndgamePresetId}
          onSelectPresetId={setSelectedEndgamePresetId}
          pullScope={pullScope}
          onSelectPullScope={setPullScope}
          sortBy={endgameSortBy}
          includeTwoPulls={includeTwoPulls}
          isRotationDrawerOpen={isRotationDrawerOpen}
          onOpenRotationDrawer={() => setIsRotationDrawerOpen(true)}
          onCloseRotationDrawer={() => setIsRotationDrawerOpen(false)}
          onComputeStatusChange={handleEndgameStatusChange}
        />
      ) : (
        <>
          {/* Onboarding Banner when builtIds.length < 3 */}
          {needsMoreBuilt ? (
            <div
              role="region"
              aria-label="Roster onboarding notice"
              className="rounded-sm border border-[color-mix(in_srgb,var(--status-info)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-info)_10%,transparent)] p-4"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5">
                  <InfoIcon
                    size={18}
                    className="mt-0.5 shrink-0 text-[var(--status-info)]"
                  />
                  <div className="space-y-1 text-xs">
                    <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                      Mark at least 3 Built agents for personalized Who To Build
                      rankings ({builtIds.length}/3 Built)
                    </h3>
                    <p className="text-[var(--text-secondary)]">
                      Who To Build simulates adding each unbuilt agent and
                      upgrading Built agents (+W1 / Mindscapes) against your
                      Built roster. Mark your current Built agents in Roster (or
                      from Baseline Preview below), or use the What-If Pull
                      Simulator to test 2–3 agents together!
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon={<RosterIcon size={14} />}
                    onClick={() => setActiveTab('roster')}
                  >
                    Mark Built in Roster
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setPreviewBaseline((v) => !v)}
                  >
                    {previewBaseline
                      ? 'Hide Baseline Preview'
                      : 'Preview Baseline Rankings'}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          {wtbError ? (
            <Card>
              <CardContent className="text-xs text-[var(--status-danger)]">
                Simulation error: {wtbError}
              </CardContent>
            </Card>
          ) : null}

          {/* Account Strength X-Ray & Top-Positioned What-If Pull Simulator + Ranked Pulls */}
          <div className="space-y-4">
            {!needsMoreBuilt && advisorResult?.accountStrength ? (
              <AccountStrengthXRayBar
                summary={advisorResult.accountStrength}
                focusTarget={focusTarget}
                onSelectFocusTarget={setFocusTarget}
                onOpenBenchmark={() => setIsBenchmarkDrawerOpen(true)}
                isBenchmarkCustomized={isAccountBenchmarkCustomized}
              />
            ) : null}

            {/* Top: Investment-Aware Multi-Character "What-If Pull" Simulator */}
            <section
              aria-label="Multi-character What-If Pull simulator"
              className="min-w-0"
            >
              <WhatIfPullSimulator
                characters={characters}
                charactersById={charactersById}
                builtIdSet={builtIdSet}
                selectedIds={rawWhatIfIds}
                whatIfInvestments={whatIfInvestments}
                currentInvestments={investments}
                applyInvestments={applyInvestments}
                onToggleCandidate={handleToggleWhatIf}
                onSetCandidates={handleSetWhatIfCandidates}
                onUpdateWhatIfInvestment={handleUpdateWhatIfInvestment}
                onClearSelection={handleClearWhatIf}
                soloRecommendations={wtbResult?.recommendations ?? []}
                topUnbuiltFallbackIds={topUnbuiltFallbackIds}
                topPicks={generalTopTwoPicks}
                synergyDuos={filteredGeneralSynergyDuos}
                simulation={wtbResult?.whatIfSimulation}
                loading={computingWhatIf}
                metaStrengthThreshold={
                  advisorResult?.resolvedMetaThreshold ??
                  tierList?.resolvedMetaThreshold ??
                  tierListParams.metaStrengthThreshold
                }
                onOpenCharacterDetail={openCharacterDetail}
                onJumpToTeam={jumpToTeamsWithCharacters}
              />
            </section>

            {/* Bottom: Ranked Pulls / New Agents / Vertical Upgrades */}
            <section
              aria-label="Ranked pull and upgrade recommendations"
              className="min-w-0 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
                  {showingBaseline
                    ? 'Baseline Global Rankings (Unbuilt Agents)'
                    : focusTarget
                      ? `Best Fixes for ${focusTarget.label} Coverage`
                      : pullScope === 'all'
                        ? 'Ranked Pulls & Upgrades'
                        : pullScope === 'vertical'
                          ? 'Ranked Vertical Upgrades'
                          : 'Ranked Build Priorities'}
                </h3>
                <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                  {needsMoreBuilt
                    ? `Showing ${sparseRankedItems.length} agents`
                    : pullScope === 'all'
                      ? `Showing ${rankedPullOptions.length} options`
                      : pullScope === 'vertical'
                        ? `Showing ${rankedPullOptions.length} upgrades`
                        : `Showing ${rankedPullOptions.length} agents`}
                </span>
              </div>

              {!ready && !advisorResult && !wtbResult ? (
                <Card>
                  <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
                    Initializing combat engine...
                  </CardContent>
                </Card>
              ) : needsMoreBuilt ? (
                poolCandidateIds.length === 0 ? (
                  <Card>
                    <CardContent className="space-y-3 py-8 text-center">
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        All {onlyReleased ? 'released ' : ''}agents are already
                        marked Built!
                      </p>
                      {onlyReleased ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setOnlyReleased(false)}
                        >
                          Include Upcoming Unreleased Agents
                        </Button>
                      ) : null}
                    </CardContent>
                  </Card>
                ) : !showingBaseline && !hasNonZeroSoloRecommendations ? (
                  <Card>
                    <CardContent className="space-y-3 py-8 text-center">
                      <p className="text-sm font-medium text-[var(--text-primary)]">
                        {builtIds.length < 2
                          ? `With ${builtIds.length} Built agent${builtIds.length === 1 ? '' : 's'}, adding 1 character cannot yet form a 3-agent team.`
                          : 'No valid 3-agent teams formed with your current 2 Built agents.'}
                      </p>
                      <p className="mx-auto max-w-md text-xs text-[var(--text-secondary)]">
                        Mark your Built agents in Roster, preview baseline
                        global rankings, or select 2–3 candidates in the What-If
                        Pull Simulator.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => setActiveTab('roster')}
                        >
                          Go to Roster
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setPreviewBaseline(true)}
                        >
                          Preview Baseline Rankings
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ) : sparseRankedItems.length === 0 ? (
                  <Card>
                    <CardContent className="space-y-3 py-8 text-center">
                      <p className="text-sm text-[var(--text-secondary)]">
                        No recommendations match your active search or filters.
                      </p>
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<ResetIcon size={13} />}
                        onClick={resetFilters}
                      >
                        Reset Filters
                      </Button>
                    </CardContent>
                  </Card>
                ) : (
                  <div className="space-y-2.5" data-testid="who-to-build-list">
                    {sparseRankedItems.map((item) => (
                      <RecommendationCard
                        key={item.character.id}
                        item={item}
                        builtIdSet={builtIdSet}
                        charactersById={charactersById}
                        expanded={expandedOptionIds.has(item.character.id)}
                        onToggleExpand={() =>
                          toggleExpandOption(item.character.id)
                        }
                        onMarkBuilt={handleRequestMarkBuilt}
                        onOpenDetail={openCharacterDetail}
                        onJumpToTeam={jumpToTeamsWithCharacters}
                      />
                    ))}
                  </div>
                )
              ) : computingAdvisor && !advisorResult ? (
                <Card>
                  <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
                    Evaluating horizontal pulls and vertical upgrades...
                  </CardContent>
                </Card>
              ) : rankedPullOptions.length === 0 ? (
                <Card>
                  <CardContent className="space-y-3 py-8 text-center">
                    <p className="text-sm text-[var(--text-secondary)]">
                      {pullScope === 'vertical'
                        ? 'No Built agent vertical upgrades match your active filters.'
                        : pullScope === 'all'
                          ? 'No New Agents or vertical upgrades match your active filters.'
                          : 'No unbuilt New Agent recommendations match your active filters.'}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {hasFilters ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          leftIcon={<ResetIcon size={13} />}
                          onClick={resetFilters}
                        >
                          Reset Filters
                        </Button>
                      ) : null}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setPullScope(
                            pullScope === 'all'
                              ? 'vertical'
                              : 'all'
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
                <div className="space-y-2.5" data-testid="who-to-build-list">
                  {rankedPullOptions.map((item) => (
                    <PullUpgradeOptionCard
                      key={item.option.id}
                      item={item}
                      builtIdSet={builtIdSet}
                      charactersById={charactersById}
                      sortBy={generalSortBy}
                      focusTarget={focusTarget}
                      accountStrengthSummary={
                        advisorResult?.accountStrength ?? null
                      }
                      inSim={rawWhatIfIds.includes(item.character.id)}
                      expanded={expandedOptionIds.has(item.option.id)}
                      onToggleExpand={() => toggleExpandOption(item.option.id)}
                      onMarkBuilt={handleRequestMarkBuilt}
                      onApplyUpgrade={handleRequestApplyUpgrade}
                      onToggleSim={handleToggleWhatIf}
                      onOpenDetail={openCharacterDetail}
                      onJumpToTeam={jumpToTeamsWithCharacters}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      <AccountBenchmarkDrawer
        isOpen={isBenchmarkDrawerOpen}
        onClose={() => setIsBenchmarkDrawerOpen(false)}
        config={accountBenchmark}
        characters={characters}
        isCustomized={isAccountBenchmarkCustomized}
        onApply={setAccountBenchmark}
        onReset={resetAccountBenchmark}
      />
    </div>
  );
}
