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
  type FilterPillOption,
} from '@/components/ui';
import { useOptimizer } from '@/context';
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
  SpecialtyIcon,
  TeamsIcon,
  WhoToBuildIcon,
} from '@/icons';
import { useMergedCharacters, useUserProfile } from '@/state';
import {
  ATTRIBUTES,
  SPECIALTIES,
  type AgentInvestment,
  type Attribute,
  type GeneralPullAdvisorResult,
  type Specialty,
  type TierListParams,
  type TierListResult,
  type WhoToBuildResult,
} from '@/types';
import { EndgameWhoToBuildPanel } from './EndgameWhoToBuildPanel';
import { WhatIfPullSimulator } from './WhatIfPullSimulator';
import {
  buildBaselineRecommendationsFromTierList,
  buildDefaultWhatIfInvestment,
  buildEffectiveWhoToBuildCandidates,
  filterAndSortGeneralPullOptions,
  filterWhoToBuildRecommendations,
  formatAgentInvestmentShort,
  formatPullUpgradeBadgeLabel,
  getUnbuiltCandidateIds,
  toggleWhatIfCandidate,
  type GeneralPullSortBy,
  type PullAdvisorScope,
  type RankedPullUpgradeItem,
  type RankedWhoToBuildItem,
} from './whoToBuildHelpers';

function formatSignedNumber(value: number, decimals = 2): string {
  const rounded = decimals > 0 ? value.toFixed(decimals) : String(Math.round(value));
  if (value > 0) return `+${rounded}`;
  if (value < 0) return rounded;
  return decimals > 0 ? `+${(0).toFixed(decimals)}` : '+0';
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
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-num rounded-sm bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-bold text-[var(--text-secondary)]">
                #{rank}
              </span>
              <button
                type="button"
                onClick={() => onOpenDetail(character.id)}
                className="truncate text-left text-base font-bold text-[var(--text-primary)] underline-offset-2 hover:text-[var(--accent-primary-text)] hover:underline"
              >
                {character.name}
              </button>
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

          <div className="flex shrink-0 items-center gap-2">
            <div className="flex flex-col items-end">
              <TierStamp tier={rec.tier} size="md" showFullLabel />
              <span className="mt-0.5 text-xs font-medium text-[var(--text-muted)]">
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

function PullUpgradeOptionCard({
  item,
  builtIdSet,
  charactersById,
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
  inSim: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onMarkBuilt: (characterId: string) => void;
  onApplyUpgrade: (
    characterId: string,
    toInvestment: Required<AgentInvestment>
  ) => void;
  onToggleSim: (
    characterId: string,
    presetInvestment?: Required<AgentInvestment>
  ) => void;
  onOpenDetail: (characterId: string) => void;
  onJumpToTeam: (characterIds: string[]) => void;
}) {
  const { rank, option: opt, character } = item;
  const isVertical = opt.category === 'vertical';
  const badgeLabel = formatPullUpgradeBadgeLabel(opt, character);
  const topTeams = opt.topImprovedTeams.slice(0, 3);

  const deltaTop3Color =
    opt.deltaTop3Strength > 0.005
      ? 'text-[var(--status-success)]'
      : opt.deltaTop3Strength < -0.005
        ? 'text-[var(--status-danger)]'
        : 'text-[var(--text-secondary)]';

  const deltaPeakColor =
    opt.deltaPeakStrength > 0.005
      ? 'text-[var(--accent-primary-text)]'
      : opt.deltaPeakStrength < -0.005
        ? 'text-[var(--status-danger)]'
        : 'text-[var(--text-secondary)]';

  const deltaMetaColor =
    opt.deltaMetaTeamsCount > 0
      ? 'text-[var(--status-info)]'
      : 'text-[var(--text-secondary)]';

  return (
    <Card
      padding="md"
      className="transition-colors hover:border-[var(--border-strong)]"
    >
      <div className="space-y-3">
        {/* Top Header Row */}
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono-num rounded-sm bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-bold text-[var(--text-secondary)]">
                #{rank}
              </span>
              <button
                type="button"
                onClick={() => onOpenDetail(character.id)}
                className="truncate text-left text-base font-bold text-[var(--text-primary)] underline-offset-2 hover:text-[var(--accent-primary-text)] hover:underline"
              >
                {character.name}
              </button>
              <Badge variant={isVertical ? 'info' : 'accent'} size="sm">
                {badgeLabel}
              </Badge>
              {isVertical ? (
                <Badge
                  variant={opt.pullCost >= 2 ? 'warning' : 'outline'}
                  size="sm"
                  mono
                >
                  {opt.costLabel}
                </Badge>
              ) : null}
              {!character.released ? (
                <Badge variant="secondary" size="sm">
                  Upcoming
                </Badge>
              ) : null}
              {opt.unlockedNewSquadSlot ? (
                <Badge variant="success" size="sm">
                  Unlocks Squad #{opt.evaluatedSlotCount}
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

          <div className="flex shrink-0 items-center gap-2">
            {!isVertical && opt.tier ? (
              <div className="flex flex-col items-end">
                <TierStamp tier={opt.tier} size="md" showFullLabel />
                <span className="mt-0.5 text-xs font-medium text-[var(--text-muted)]">
                  {opt.tier} for you
                </span>
              </div>
            ) : isVertical && opt.fromInvestment ? (
              <div className="flex flex-col items-end gap-1">
                <Badge variant="outline" size="sm" mono>
                  {formatAgentInvestmentShort(opt.fromInvestment, character)} →{' '}
                  {formatAgentInvestmentShort(opt.toInvestment, character)}
                </Badge>
                <span className="font-mono-num text-xs font-semibold text-[var(--status-success)]">
                  {formatSignedNumber(opt.deltaTop3PerPull, 2)} / pull
                </span>
              </div>
            ) : null}
          </div>
        </div>

        {/* Primary KPIs Grid */}
        <div className="grid grid-cols-3 gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 text-xs">
          <div>
            <div className="text-xs text-[var(--text-muted)]">Top-3 Lift</div>
            <div
              className={`font-mono-num mt-0.5 text-sm font-bold ${deltaTop3Color}`}
            >
              {formatSignedNumber(opt.deltaTop3Strength, 2)}
            </div>
            <div className="font-mono-num text-[11px] text-[var(--text-muted)]">
              {isVertical
                ? `${formatSignedNumber(opt.deltaTop3PerPull, 2)} / pull`
                : `→ ${opt.newTop3Strength.toFixed(2)}`}
            </div>
          </div>

          <div>
            <div className="text-xs text-[var(--text-muted)]">Peak Gain</div>
            <div
              className={`font-mono-num mt-0.5 text-sm font-bold ${deltaPeakColor}`}
            >
              {formatSignedNumber(opt.deltaPeakStrength, 2)}
            </div>
            <div className="font-mono-num text-[11px] text-[var(--text-muted)]">
              Peak {opt.newPeakStrength.toFixed(2)}
            </div>
          </div>

          <div>
            <div className="text-xs text-[var(--text-muted)]">Meta Pool</div>
            <div
              className={`font-mono-num mt-0.5 text-sm font-bold ${deltaMetaColor}`}
            >
              Meta {formatSignedNumber(opt.deltaMetaTeamsCount, 0)}
            </div>
            <div className="font-mono-num text-[11px] text-[var(--text-muted)]">
              {opt.newMetaTeamsCount} total
            </div>
          </div>
        </div>

        {/* Actions Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {isVertical ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => onApplyUpgrade(character.id, opt.toInvestment)}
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
              Top Improved Teams
            </Button>
          </div>
        </div>

        {/* Expandable Top Improved Teams */}
        {expanded && topTeams.length > 0 ? (
          <div className="space-y-1.5 border-t border-[var(--border-default)] pt-2.5">
            <div className="text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              Top {topTeams.length} Improved Teams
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
                    <>
                      <span className="text-[var(--text-muted)]">New → </span>
                      <span className="text-[var(--accent-primary-text)]">
                        {team.afterStrength.toFixed(2)}
                      </span>
                    </>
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
    builtIds,
    builtIdSet,
    toggleBuilt,
    tierListParams,
    investments,
    applyInvestments,
    setAgentInvestment,
    setApplyInvestments,
  } = useUserProfile();
  const { characters, charactersById } = useMergedCharacters();
  const { isPhone } = useFormFactor();

  const [onlyReleased, setOnlyReleased] = useState<boolean>(
    tierListParams.onlyIncludeReleased
  );
  const [pullScope, setPullScope] = useState<PullAdvisorScope>('all');
  const [sortBy, setSortBy] = useState<GeneralPullSortBy>('deltaTop3');
  const [includeTwoPullM2, setIncludeTwoPullM2] = useState<boolean>(true);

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

  const handleToggleWhatIf = useCallback(
    (characterId: string, presetInvestment?: Required<AgentInvestment>) => {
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
    (ids: string[]) => {
      const deduped = Array.from(new Set(ids)).slice(0, 8);
      setRawWhatIfIds(deduped);
      setWhatIfInvestments((prev) => {
        const next: Record<string, AgentInvestment> = {};
        for (const cid of deduped) {
          if (prev[cid]) {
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
        return {
          ...prev,
          [characterId]: {
            ...base,
            ...patch,
          },
        };
      });
    },
    [charactersById, builtIdSet, investments, applyInvestments]
  );

  const handleClearWhatIf = useCallback(() => {
    setRawWhatIfIds([]);
    setWhatIfInvestments({});
  }, []);

  const handleApplyVerticalUpgrade = useCallback(
    (characterId: string, toInvestment: Required<AgentInvestment>) => {
      setAgentInvestment(characterId, toInvestment);
      if (!applyInvestments) {
        setApplyInvestments(true);
      }
    },
    [setAgentInvestment, applyInvestments, setApplyInvestments]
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
          activeWhatIfInvestments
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
          sortBy,
          includeTwoPullM2,
          onlyReleased,
          searchQuery,
          attributes: selectedAttributes,
          specialties: selectedSpecialties,
        }
      ),
    [
      advisorResult?.options,
      charactersById,
      pullScope,
      sortBy,
      includeTwoPullM2,
      onlyReleased,
      searchQuery,
      selectedAttributes,
      selectedSpecialties,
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
          searchQuery,
          attributes: selectedAttributes,
          specialties: selectedSpecialties,
        },
        showingBaseline
      ),
    [
      activeSourceRecommendations,
      charactersById,
      builtIdSet,
      onlyReleased,
      searchQuery,
      selectedAttributes,
      selectedSpecialties,
      showingBaseline,
    ]
  );

  const topUnbuiltFallbackIds = useMemo(
    () =>
      (advisorResult?.horizontalOptions ?? [])
        .slice(0, 2)
        .map((o) => o.characterId),
    [advisorResult?.horizontalOptions]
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
    searchQuery.trim().length > 0 ||
    selectedAttributes.length > 0 ||
    selectedSpecialties.length > 0;

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedAttributes([]);
    setSelectedSpecialties([]);
  };

  const activeFilterCount =
    selectedAttributes.length + selectedSpecialties.length;

  const hasNonZeroSoloRecommendations = sparseRankedItems.some(
    (item) => item.recommendation.maxTeamStrength > 0
  );

  const computeTimeMs = needsMoreBuilt
    ? wtbResult?.computeTimeMs
    : advisorResult?.computeTimeMs;

  return (
    <div className="space-y-4">
      {/* Header & Filter Bar */}
      <Card hazardAccent>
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
                {wtbMode === 'general' && computing ? (
                  <Badge variant="info" dot>
                    Simulating
                  </Badge>
                ) : null}
              </div>
              {wtbMode === 'general' ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                  <span>
                    Compares new M0W0 agents against Built agent +W1 / Mindscape
                    upgrades on Top-3 Neutral Roster Lift, Peak Team, and Meta
                    Pool (≥{' '}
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
                  Compares new agents and Built vertical upgrades by exact
                  marginal score gain and first-clear unlock across any Shiyu
                  Frontier or Deadly Assault rotation ({builtIds.length}{' '}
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
              {wtbMode === 'general' && computeTimeMs !== undefined ? (
                <Badge variant="outline" mono>
                  {computeTimeMs.toFixed(1)} ms
                </Badge>
              ) : null}
            </div>
          </div>

          {wtbMode === 'general' ? (
            <>
              {/* Pull Scope, Sort By, 2-Pull M2 & Release Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  {!needsMoreBuilt ? (
                    <>
                      <SegmentedControl<PullAdvisorScope>
                        ariaLabel="Pull advisor scope filter"
                        size="sm"
                        value={pullScope}
                        onChange={setPullScope}
                        options={[
                          { value: 'all', label: 'All Pulls' },
                          { value: 'horizontal', label: 'New Agents' },
                          { value: 'vertical', label: 'Vertical Upgrades' },
                        ]}
                      />

                      <div className="inline-flex items-center gap-1.5">
                        <label
                          htmlFor="wtb-general-sort-select"
                          className="text-xs font-semibold text-[var(--text-muted)]"
                        >
                          Sort
                        </label>
                        <select
                          id="wtb-general-sort-select"
                          aria-label="Sort pull advisor recommendations"
                          value={sortBy}
                          onChange={(e) =>
                            setSortBy(e.target.value as GeneralPullSortBy)
                          }
                          className="st-touch-adaptive min-h-[34px] rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                        >
                          <option value="deltaTop3">Top-3 Lift</option>
                          <option value="deltaTop3PerPull">Lift / Pull</option>
                          <option value="deltaPeak">Peak Team</option>
                          <option value="deltaMeta">Meta Flexibility</option>
                        </select>
                      </div>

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
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-default)] pt-3">
              <Button
                variant="outline"
                size="sm"
                leftIcon={<RosterIcon size={14} />}
                onClick={() => setActiveTab('roster')}
              >
                Edit Built Roster
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {wtbMode === 'endgame' ? (
        <EndgameWhoToBuildPanel
          selectedWhatIfIds={rawWhatIfIds}
          whatIfInvestments={whatIfInvestments}
          onToggleWhatIf={handleToggleWhatIf}
          onUpdateWhatIfInvestment={handleUpdateWhatIfInvestment}
          onClearWhatIf={handleClearWhatIf}
          includeUnreleased={!onlyReleased}
          onToggleIncludeUnreleased={(includeUnreleased) =>
            setOnlyReleased(!includeUnreleased)
          }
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

          {/* Main Split Workspace: Ranked Pull Priorities + Investment-Aware What-If Pull Simulator */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(390px,0.85fr)] xl:items-start">
            {/* Left: Unified Ranked Horizontal + Vertical Pull Advisor */}
            <section
              aria-label="Ranked pull and upgrade recommendations"
              className="min-w-0 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
                  {showingBaseline
                    ? 'Baseline Global Rankings (Unbuilt Agents)'
                    : 'Ranked Build Priorities'}
                </h3>
                <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                  {needsMoreBuilt
                    ? `Showing ${sparseRankedItems.length} agents`
                    : `Showing ${rankedPullOptions.length} options`}
                </span>
              </div>

              {/* Compact Account Baseline Bar */}
              {!needsMoreBuilt && advisorResult ? (
                <div
                  data-testid="account-baseline-bar"
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-num">
                    <span className="text-[var(--text-secondary)]">
                      Top-3 Neutral Squads:{' '}
                      <strong className="text-[var(--accent-primary-text)]">
                        {advisorResult.baselineTop3Strength.toFixed(2)}
                      </strong>
                      {advisorResult.baselineSlotCount < 3 ? (
                        <span className="ml-1 text-[11px] text-[var(--text-muted)]">
                          ({advisorResult.baselineSlotCount}/3)
                        </span>
                      ) : null}
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-muted)]"
                    >
                      ·
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      Peak:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {advisorResult.baselinePeakStrength.toFixed(2)}
                      </strong>
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-muted)]"
                    >
                      ·
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      Meta Pool:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {advisorResult.baselineMetaTeamsCount}
                      </strong>
                    </span>
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Current Built Account Baseline
                  </span>
                </div>
              ) : null}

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
                        onMarkBuilt={toggleBuilt}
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
                      No pull or upgrade options match your active scope or
                      filters.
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
                      {pullScope !== 'all' ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setPullScope('all')}
                        >
                          Show All Pulls
                        </Button>
                      ) : null}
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
                      inSim={rawWhatIfIds.includes(item.character.id)}
                      expanded={expandedOptionIds.has(item.option.id)}
                      onToggleExpand={() => toggleExpandOption(item.option.id)}
                      onMarkBuilt={toggleBuilt}
                      onApplyUpgrade={handleApplyVerticalUpgrade}
                      onToggleSim={handleToggleWhatIf}
                      onOpenDetail={openCharacterDetail}
                      onJumpToTeam={jumpToTeamsWithCharacters}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Right: Investment-Aware Multi-Character "What-If Pull" Simulator */}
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
          </div>
        </>
      )}
    </div>
  );
}
