import { useEffect, useMemo, useState, type JSX } from 'react';
import { EffectBlockListEditor } from '@/components/effects';
import { Badge, Button, Card, CardContent } from '@/components/ui';
import { DEFAULT_TIER_LIST_PARAMS } from '@/data';
import {
  defaultInvestmentForCharacter,
  formatInvestmentSummaryLabel,
  getEffectiveAgentInvestment,
  getWEnginePhaseModifierEntry,
  hasAwakenedPotential,
  isFreeInvestmentCharacter,
  normalizeInvestmentTierModifier,
  previewInvestmentSoloImpact,
  resolveActiveInvestmentModifiers,
  wEnginePhaseEntryKey,
} from '@/engine';
import { ChevronDownIcon, ChevronUpIcon, ResetIcon } from '@/icons';
import type {
  AgentInvestment,
  Character,
  CharacterInvestmentBreakdownResult,
  CompiledEffectPreview,
  EffectBlock,
  InvestmentEntryKey,
  InvestmentModifiers,
  InvestmentTierModifier,
  MindscapeLevel,
  MindscapeTierKey,
  PotentialEntryKey,
  PotentialLevel,
  PotentialTierKey,
  TierListParams,
  WEnginePhase,
  WEngineRefinementEntryKey,
  WEngineTierKey,
} from '@/types';
import type { OptimizerClient } from '@/worker';
import {
  formatAgentInvestmentBadge,
  formatSignedInvestmentDelta,
} from './rosterHelpers';

export interface CharacterInvestmentSectionProps {
  character: Character;
  canonicalCharacter?: Character;
  investment?: AgentInvestment;
  applyInvestments?: boolean;
  customizedFields: readonly string[];
  onSetInvestment?: (patch: Partial<AgentInvestment>) => void;
  onResetInvestment?: () => void;
  onSetOverride: (characterId: string, fieldPath: string, value: unknown) => void;
  onResetField: (characterId: string, fieldPath: string) => void;
  onPreviewBlock: (block: EffectBlock) => CompiledEffectPreview;
  tierListParams?: TierListParams;
  builtCharacterIds?: string[];
  investments?: Record<string, AgentInvestment>;
  investmentBreakdown?: CharacterInvestmentBreakdownResult | null;
  client?: OptimizerClient;
  engineReady?: boolean;
  engineRevision?: number;
}

const MINDSCAPE_LEVELS: readonly MindscapeLevel[] = [0, 1, 2, 3, 4, 5, 6];
const WENGINE_PHASES: readonly WEnginePhase[] = [0, 1, 2, 3, 4, 5];
const POTENTIAL_LEVELS: readonly PotentialLevel[] = [0, 1, 2, 3, 4, 5, 6];
type TierTarget = InvestmentEntryKey;
type TierDisplayStatus =
  | 'bonus-active'
  | 'missing-penalty'
  | 'included-baseline'
  | 'inactive';

function isPotentialTarget(target: TierTarget): target is PotentialEntryKey {
  return typeof target === 'string' && target.startsWith('P');
}

function potentialKeyToTier(key: PotentialEntryKey): PotentialTierKey {
  return Number(key.slice(1)) as PotentialTierKey;
}

function isWEnginePhaseTarget(
  target: TierTarget
): target is WEngineRefinementEntryKey {
  return typeof target === 'string' && /^W[2-5]$/.test(target);
}

function wEngineTargetToPhase(key: WEngineRefinementEntryKey): WEngineTierKey {
  return Number(key.slice(1)) as WEngineTierKey;
}

const TIER_TARGETS: ReadonlyArray<{ key: TierTarget; label: string }> = [
  { key: 'sigWEngine', label: 'W1' },
  { key: 'W2', label: 'W2' },
  { key: 'W3', label: 'W3' },
  { key: 'W4', label: 'W4' },
  { key: 'W5', label: 'W5' },
  { key: 1, label: 'M1' },
  { key: 2, label: 'M2' },
  { key: 3, label: 'M3' },
  { key: 4, label: 'M4' },
  { key: 5, label: 'M5' },
  { key: 6, label: 'M6' },
  { key: 'P1', label: 'P1' },
  { key: 'P2', label: 'P2' },
  { key: 'P3', label: 'P3' },
  { key: 'P4', label: 'P4' },
  { key: 'P5', label: 'P5' },
  { key: 'P6', label: 'P6' },
];

function getTierModifier(
  mods: InvestmentModifiers | undefined,
  target: TierTarget
): InvestmentTierModifier {
  if (!mods) return {};
  if (target === 'sigWEngine') {
    return normalizeInvestmentTierModifier(getWEnginePhaseModifierEntry(mods, 1));
  }
  if (isWEnginePhaseTarget(target)) {
    return normalizeInvestmentTierModifier(
      mods.wEnginePhases?.[wEngineTargetToPhase(target)]
    );
  }
  if (isPotentialTarget(target)) {
    return normalizeInvestmentTierModifier(
      mods.potentials?.[potentialKeyToTier(target)]
    );
  }
  return normalizeInvestmentTierModifier(mods.mindscapes?.[target]);
}

function getTierFieldPath(target: TierTarget): string {
  if (target === 'sigWEngine') return 'investmentModifiers.sigWEngine';
  if (isWEnginePhaseTarget(target)) {
    return `investmentModifiers.wEnginePhases.${wEngineTargetToPhase(target)}`;
  }
  if (isPotentialTarget(target)) {
    return `investmentModifiers.potentials.${potentialKeyToTier(target)}`;
  }
  return `investmentModifiers.mindscapes.${target}`;
}

function formatTierScoreImpactChip(
  impact: { deltaTierScore: number; deltaTierScorePct: number | null },
  baselineZero: boolean
): string {
  if (!baselineZero && impact.deltaTierScorePct !== null) {
    const absPct = Math.abs(impact.deltaTierScorePct);
    if (absPct < 0.05) return '0.0%';
    const sign = impact.deltaTierScorePct > 0 ? '+' : '−';
    return `${sign}${absPct.toFixed(1)}%`;
  }
  const absRaw = Math.abs(impact.deltaTierScore);
  if (absRaw < 0.0005) return '0.000 TS';
  const sign = impact.deltaTierScore > 0 ? '+' : '−';
  return `${sign}${absRaw.toFixed(3)} TS`;
}

export function CharacterInvestmentSection({
  character,
  canonicalCharacter,
  investment,
  applyInvestments = true,
  customizedFields,
  onSetInvestment,
  onResetInvestment,
  onSetOverride,
  onResetField,
  onPreviewBlock,
  tierListParams,
  builtCharacterIds,
  investments,
  investmentBreakdown,
  client,
  engineReady = false,
  engineRevision = 0,
}: CharacterInvestmentSectionProps): JSX.Element {
  const [mathExpandedKey, setMathExpandedKey] = useState<string | null>(null);
  const [customEditorOpen, setCustomEditorOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<TierTarget>('sigWEngine');
  const [workerBreakdown, setWorkerBreakdown] =
    useState<CharacterInvestmentBreakdownResult | null>(null);

  useEffect(() => {
    if (investmentBreakdown !== undefined) return;
    if (builtCharacterIds !== undefined && builtCharacterIds.length < 3) {
      setWorkerBreakdown(null);
      return;
    }
    if (!client || !engineReady) {
      setWorkerBreakdown(null);
      return;
    }

    let cancelled = false;
    const params = {
      ...(tierListParams ?? DEFAULT_TIER_LIST_PARAMS),
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
    };
    const effectiveInvestments = investments
      ? {
          ...investments,
          ...(investment !== undefined ? { [character.id]: investment } : {}),
        }
      : investment !== undefined
        ? { [character.id]: investment }
        : undefined;

    void client
      .computeCharacterInvestmentBreakdown({
        characterId: character.id,
        ...(builtCharacterIds ? { builtCharacterIds } : {}),
        tierListParams: params,
        ...(effectiveInvestments ? { investments: effectiveInvestments } : {}),
        applyInvestments,
      })
      .then((res) => {
        if (!cancelled) {
          setWorkerBreakdown(res);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWorkerBreakdown(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    investmentBreakdown,
    client,
    engineReady,
    engineRevision,
    character.id,
    builtCharacterIds,
    tierListParams,
    investments,
    investment,
    applyInvestments,
  ]);

  const activeBreakdown =
    investmentBreakdown !== undefined ? investmentBreakdown : workerBreakdown;

  const isARank = character.rank === 'A';
  const baseline = defaultInvestmentForCharacter(character);
  const isFreeBaseline = isFreeInvestmentCharacter(character);
  const hasPotentials = hasAwakenedPotential(character);
  const baselinePotential: PotentialLevel = baseline.potential ?? 6;
  const effective = getEffectiveAgentInvestment(
    character,
    investment ? { [character.id]: investment } : undefined,
    true
  );
  const resolvedActive = useMemo(
    () => resolveActiveInvestmentModifiers(character, effective, applyInvestments),
    [character, effective, applyInvestments]
  );
  const soloPreview = useMemo(
    () => previewInvestmentSoloImpact(character, resolvedActive),
    [character, resolvedActive]
  );
  const teamScaledKeySet = useMemo(
    () => new Set<TierTarget>(soloPreview.teamScaledEntryKeys),
    [soloPreview.teamScaledEntryKeys]
  );

  const badgeText = formatAgentInvestmentBadge(character, effective);
  const summaryLabel = formatInvestmentSummaryLabel(
    character.rank,
    resolvedActive.effective,
    resolvedActive.baseline
  );
  const isAtBaseline =
    resolvedActive.effective.mindscape === baseline.mindscape &&
    resolvedActive.effective.wEnginePhase === baseline.wEnginePhase &&
    resolvedActive.effective.potential === baseline.potential;
  const hasMissingPenaltyEntries = resolvedActive.activeEntries.some(
    (entry) => entry.mode === 'missing-penalty'
  );
  const hasBonusEntries = resolvedActive.activeEntries.some(
    (entry) => entry.mode === 'bonus'
  );

  const sigName = character.investmentModifiers?.sigWEngineName;
  const hasPresetData = Boolean(
    character.investmentModifiers &&
      (character.investmentModifiers.sigWEngine ||
        (character.investmentModifiers.wEnginePhases &&
          Object.keys(character.investmentModifiers.wEnginePhases).length > 0) ||
        (character.investmentModifiers.mindscapes &&
          Object.keys(character.investmentModifiers.mindscapes).length > 0) ||
        hasPotentials)
  );
  const hasAnyInvestmentOverride = customizedFields.some((p) =>
    p.startsWith('investmentModifiers')
  );

  const populatedEntries = useMemo(() => {
    const entries: Array<{
      key: TierTarget;
      label: string;
      status: TierDisplayStatus;
      modifier: InvestmentTierModifier;
    }> = [];
    const mods = character.investmentModifiers;
    if (!mods) return entries;

    for (const w of [1, 2, 3, 4, 5] as WEngineTierKey[]) {
      const rawWEntry = getWEnginePhaseModifierEntry(mods, w);
      if (!rawWEntry) continue;
      let status: TierDisplayStatus;
      if (w <= baseline.wEnginePhase) {
        status =
          !applyInvestments || effective.wEnginePhase >= w
            ? 'included-baseline'
            : 'missing-penalty';
      } else {
        status =
          applyInvestments && effective.wEnginePhase >= w
            ? 'bonus-active'
            : 'inactive';
      }
      const wBaseLabel =
        w === 1
          ? mods.sigWEngineName
            ? `W1 · ${mods.sigWEngineName}`
            : 'W1 · Signature W-Engine'
          : `W${w}`;
      entries.push({
        key: wEnginePhaseEntryKey(w),
        label: status === 'missing-penalty' ? `Missing ${wBaseLabel}` : wBaseLabel,
        status,
        modifier: normalizeInvestmentTierModifier(rawWEntry),
      });
    }

    if (mods.mindscapes) {
      for (const m of [1, 2, 3, 4, 5, 6] as MindscapeTierKey[]) {
        const entry = mods.mindscapes[m];
        if (!entry) continue;
        let status: TierDisplayStatus;
        if (m <= baseline.mindscape) {
          if (!applyInvestments || m <= effective.mindscape) {
            status = 'included-baseline';
          } else {
            status = 'missing-penalty';
          }
        } else {
          status =
            applyInvestments && effective.mindscape >= m
              ? 'bonus-active'
              : 'inactive';
        }
        entries.push({
          key: m,
          label: status === 'missing-penalty' ? `Missing M${m}` : `M${m}`,
          status,
          modifier: normalizeInvestmentTierModifier(entry),
        });
      }
    }
    if (mods.potentials && hasPotentials) {
      const effPot = effective.potential ?? baselinePotential;
      for (const p of [1, 2, 3, 4, 5, 6] as PotentialTierKey[]) {
        const entry = mods.potentials[p];
        if (!entry) continue;
        let status: TierDisplayStatus;
        if (p <= baselinePotential) {
          if (!applyInvestments || p <= effPot) {
            status = 'included-baseline';
          } else {
            status = 'missing-penalty';
          }
        } else {
          status =
            applyInvestments && effPot >= p ? 'bonus-active' : 'inactive';
        }
        entries.push({
          key: `P${p}`,
          label: status === 'missing-penalty' ? `Missing P${p}` : `P${p}`,
          status,
          modifier: normalizeInvestmentTierModifier(entry),
        });
      }
    }
    return entries;
  }, [
    character.investmentModifiers,
    applyInvestments,
    effective,
    baseline,
    hasPotentials,
    baselinePotential,
  ]);

  const currentTierMod = getTierModifier(character.investmentModifiers, editTarget);
  const currentTierPath = getTierFieldPath(editTarget);
  const isCurrentTierCustomized = customizedFields.includes(currentTierPath);
  const isSigNameCustomized = customizedFields.includes(
    'investmentModifiers.sigWEngineName'
  );

  const commitTierModifier = (
    target: TierTarget,
    nextMod: InvestmentTierModifier
  ) => {
    const path = getTierFieldPath(target);
    const cleaned: InvestmentTierModifier = {};
    if (nextMod.summary && nextMod.summary.trim().length > 0) {
      cleaned.summary = nextMod.summary;
    }
    if (
      typeof nextMod.baseStrengthDelta === 'number' &&
      Number.isFinite(nextMod.baseStrengthDelta) &&
      nextMod.baseStrengthDelta !== 0
    ) {
      cleaned.baseStrengthDelta = nextMod.baseStrengthDelta;
    }
    if (nextMod.tagsToAdd && nextMod.tagsToAdd.length > 0) {
      cleaned.tagsToAdd = nextMod.tagsToAdd;
    }
    if (nextMod.effects && nextMod.effects.length > 0) {
      cleaned.effects = nextMod.effects;
    }
    if (nextMod.buildEase === 'high' || nextMod.buildEase === 'moderate') {
      cleaned.buildEase = nextMod.buildEase;
    }
    if (nextMod.buildEaseNote && nextMod.buildEaseNote.trim().length > 0) {
      cleaned.buildEaseNote = nextMod.buildEaseNote.trim();
    }

    if (
      !cleaned.summary &&
      !cleaned.baseStrengthDelta &&
      !cleaned.tagsToAdd &&
      !cleaned.effects &&
      !cleaned.buildEase &&
      !cleaned.buildEaseNote
    ) {
      const canonicalHas =
        target === 'sigWEngine'
          ? canonicalCharacter?.investmentModifiers?.sigWEngine !== undefined
          : isWEnginePhaseTarget(target)
            ? canonicalCharacter?.investmentModifiers?.wEnginePhases?.[
                wEngineTargetToPhase(target)
              ] !== undefined
            : isPotentialTarget(target)
              ? canonicalCharacter?.investmentModifiers?.potentials?.[
                  potentialKeyToTier(target)
                ] !== undefined
              : canonicalCharacter?.investmentModifiers?.mindscapes?.[target] !==
                undefined;
      if (canonicalHas) {
        onSetOverride(character.id, path, {});
      } else {
        onResetField(character.id, path);
      }
      return;
    }
    onSetOverride(character.id, path, cleaned);
  };

  const headerBadgeVariant = !applyInvestments
    ? 'default'
    : hasMissingPenaltyEntries && !hasBonusEntries
      ? 'warning'
      : 'info';

  const wBaselineTag =
    baseline.wEnginePhase > 0 ? `W${baseline.wEnginePhase}` : '';
  const potBaselineTag = hasPotentials ? `P${baselinePotential}` : '';
  const baselineDisplayLabel = isFreeBaseline
    ? `M${baseline.mindscape}${wBaselineTag}${potBaselineTag} Baseline (Free)`
    : `M${baseline.mindscape}${wBaselineTag}${potBaselineTag} Baseline`;

  const summaryPreviewBadge = useMemo((): {
    variant: 'default' | 'success' | 'danger' | 'accent' | 'info';
    text: string;
  } => {
    if (activeBreakdown) {
      if (
        !applyInvestments ||
        isAtBaseline ||
        resolvedActive.activeEntries.length === 0
      ) {
        return {
          variant: 'default',
          text: activeBreakdown.baselineZero ? '0.000 TS' : '0.0% Tier Score',
        };
      }
      const delta = activeBreakdown.summary.deltaTierScore;
      const chip = formatTierScoreImpactChip(
        activeBreakdown.summary,
        activeBreakdown.baselineZero
      );
      return {
        variant: delta > 0 ? 'success' : delta < 0 ? 'danger' : 'default',
        text: activeBreakdown.baselineZero ? chip : `${chip} Tier Score`,
      };
    }

    if (isAtBaseline) {
      return { variant: 'default', text: '0.00' };
    }
    if (resolvedActive.activeEntries.length === 0) {
      return { variant: 'default', text: '0.00' };
    }
    const delta = soloPreview.soloDelta;
    if (delta !== 0) {
      const formatted = formatSignedInvestmentDelta(delta);
      return {
        variant: delta < 0 ? 'danger' : 'success',
        text: soloPreview.hasTeamScaledEffects
          ? `${formatted} + team-scaled`
          : `${formatted} est.`,
      };
    }
    if (soloPreview.hasTeamScaledEffects) {
      if (hasMissingPenaltyEntries && !hasBonusEntries) {
        return { variant: 'danger', text: 'Team-scaled (−)' };
      }
      if (hasBonusEntries && !hasMissingPenaltyEntries) {
        return { variant: 'success', text: 'Team-scaled (+)' };
      }
      return { variant: 'info', text: 'Team-scaled (±)' };
    }
    return { variant: 'default', text: '0.00' };
  }, [
    activeBreakdown,
    applyInvestments,
    isAtBaseline,
    resolvedActive.activeEntries.length,
    soloPreview.soloDelta,
    soloPreview.hasTeamScaledEffects,
    hasMissingPenaltyEntries,
    hasBonusEntries,
  ]);

  return (
    <Card
      variant="elevated"
      padding="sm"
      data-testid="character-investment-section"
    >
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
              Mindscapes &amp; Signature W-Engine
            </h4>
            {badgeText ? (
              <Badge variant={headerBadgeVariant} size="sm" mono>
                {badgeText}
              </Badge>
            ) : (
              <Badge variant="default" size="sm" mono>
                {baselineDisplayLabel}
              </Badge>
            )}
            {hasAnyInvestmentOverride ? (
              <Badge variant="accent" size="sm">
                Custom Modifiers
              </Badge>
            ) : null}
          </div>

          {onResetInvestment && badgeText ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<ResetIcon size={12} />}
              onClick={onResetInvestment}
              aria-label={`Reset ${character.name} investment to M${baseline.mindscape} / ${baseline.wEnginePhase > 0 ? `W${baseline.wEnginePhase}` : 'No Sig'}${hasPotentials ? ` / P${baselinePotential}` : ''}`}
              title={`Reset ${character.name}'s investment back to baseline`}
              data-testid="reset-investment-btn"
            >
              Reset M{baseline.mindscape} / {baseline.wEnginePhase > 0 ? `W${baseline.wEnginePhase}` : 'No Sig'}
              {hasPotentials ? ` / P${baselinePotential}` : ''}
            </Button>
          ) : null}
        </div>

        {!applyInvestments ? (
          <div className="rounded-sm border border-[var(--status-warning)] bg-[color-mix(in_srgb,var(--status-warning)_10%,transparent)] px-2.5 py-1.5 text-xs text-[var(--status-warning)]">
            Global baseline mode (Limited S-Rank M0W0 / Standard S-Rank M2W1 / A-Rank &amp; Free M6W5 / P6) is currently active in views — saved toggles below will resume when &ldquo;My Investments&rdquo; is enabled.
          </div>
        ) : null}

        {/* Interactive M0..M6 + Awakened Potential P0..P6 + Sig W-Engine selectors */}
        <div className="space-y-2">
          <div className="flex flex-col gap-2.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  {isFreeBaseline
                    ? `Mindscape Cinema (Free baseline: M${baseline.mindscape}W${baseline.wEnginePhase} = 0.00)`
                    : `Mindscape Cinema (${character.rank}-Rank baseline: M${baseline.mindscape}W${baseline.wEnginePhase} = 0.00)`}
                </span>
              </div>
              <div
                role="group"
                aria-label={`Mindscape level for ${character.name}`}
                className="grid grid-cols-7 gap-1"
              >
                {MINDSCAPE_LEVELS.map((lvl) => {
                  const selected = effective.mindscape === lvl;
                  const isBaselineBtn = lvl === baseline.mindscape;
                  return (
                    <button
                      key={lvl}
                      type="button"
                      aria-pressed={selected}
                      disabled={!onSetInvestment}
                      title={
                        isBaselineBtn
                          ? isFreeBaseline
                            ? `M${lvl} (Free M${baseline.mindscape}W1 baseline: 0.00)`
                            : `M${lvl} (${character.rank}-Rank baseline: 0.00)`
                          : lvl < baseline.mindscape
                            ? `M${lvl} (missing M${lvl + 1}${lvl + 1 < baseline.mindscape ? `–M${baseline.mindscape}` : ''} vs M${baseline.mindscape} baseline)`
                            : `M${lvl}`
                      }
                      onClick={() => onSetInvestment?.({ mindscape: lvl })}
                      className={[
                        'st-touch-adaptive font-mono-num min-h-[38px] rounded-sm border text-xs font-bold transition-colors disabled:opacity-60',
                        selected
                          ? 'border-[var(--border-active)] bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                          : isBaselineBtn
                            ? 'border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-active)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                      ].join(' ')}
                    >
                      M{lvl}
                    </button>
                  );
                })}
              </div>
            </div>

            {hasPotentials ? (
              <div className="space-y-1" data-testid="awakened-potential-section">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    Awakened Potential (P0–P6 · Free)
                  </span>
                  <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
                    P{baselinePotential} Baseline (Free) = 0.00
                  </span>
                </div>
                <div
                  role="group"
                  aria-label={`Awakened Potential level for ${character.name}`}
                  data-testid="awakened-potential-selector"
                  className="grid grid-cols-7 gap-1"
                >
                  {POTENTIAL_LEVELS.map((lvl) => {
                    const effPot = effective.potential ?? baselinePotential;
                    const selected = effPot === lvl;
                    const isBaselineBtn = lvl === baselinePotential;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        aria-pressed={selected}
                        disabled={!onSetInvestment}
                        title={
                          isBaselineBtn
                            ? `P${lvl} Baseline (Free): 0.00 delta`
                            : lvl < baselinePotential
                              ? `P${lvl} (missing P${lvl + 1}${lvl + 1 < baselinePotential ? `–P${baselinePotential}` : ''} vs P${baselinePotential} Baseline)`
                              : `P${lvl}`
                        }
                        onClick={() => onSetInvestment?.({ potential: lvl })}
                        className={[
                          'st-touch-adaptive font-mono-num min-h-[38px] rounded-sm border text-xs font-bold transition-colors disabled:opacity-60',
                          selected
                            ? 'border-[var(--border-active)] bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                            : isBaselineBtn
                              ? 'border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-active)]'
                              : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                        ].join(' ')}
                      >
                        P{lvl}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="block text-xs font-medium text-[var(--text-secondary)]">
                  Signature W-Engine
                  {baseline.wEnginePhase > 0
                    ? ` (Free W${baseline.wEnginePhase} Baseline)`
                    : ''}
                </span>
                {sigName ? (
                  <span className="max-w-full truncate text-[11px] font-medium text-[var(--text-muted)]">
                    {sigName}
                  </span>
                ) : null}
              </div>
              <div
                role="group"
                aria-label="Signature W-Engine overclock phase"
                className="grid grid-cols-6 gap-1.5"
              >
                {WENGINE_PHASES.map((phase) => {
                  const selected = effective.wEnginePhase === phase;
                  const isBaselineBtn = phase === baseline.wEnginePhase;
                  return (
                    <button
                      key={phase}
                      type="button"
                      aria-pressed={selected}
                      disabled={!onSetInvestment}
                      onClick={() =>
                        onSetInvestment?.({
                          wEnginePhase: phase,
                          hasSigWEngine: phase >= 1,
                        })
                      }
                      className={[
                        'st-touch-adaptive font-mono-num min-h-[38px] rounded-sm border text-xs font-bold transition-colors disabled:opacity-60',
                        selected
                          ? 'border-[var(--border-active)] bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                          : isBaselineBtn
                            ? 'border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-active)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                      ].join(' ')}
                    >
                      W{phase}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
            {isFreeBaseline || baseline.wEnginePhase > 0
              ? `${isFreeBaseline ? 'Free ' : 'A-Rank '}M${baseline.mindscape}W${baseline.wEnginePhase} baseline (0.00 delta). Lowering Mindscapes (M0–M${Math.max(0, baseline.mindscape - 1)}) or Overclock phases (W0–W${Math.max(0, baseline.wEnginePhase - 1)}) subtracts missing bonuses below baseline.`
              : isARank
                ? 'A-Rank base ratings assume M6 W5 (0.00 delta). Lowering below M6 or W5 subtracts the missing bonuses below baseline.'
                : 'S-Rank base ratings assume M0 W0 (0.00 delta). Selecting M1–M6 or W1–W5 stacks Mindscape and Signature W-Engine Overclock bonuses additively.'}
            {hasPotentials
              ? ` Awakened Potential is free and defaults to P${baselinePotential} Baseline (Free) = 0.00; lowering to P0–P${Math.max(0, baselinePotential - 1)} subtracts the missing P1–P${baselinePotential} bonuses.`
              : ''}
          </p>
        </div>

        {/* Active Investment Delta Summary Bar */}
        <div
          data-testid="investment-delta-summary"
          className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-2 text-xs"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-[var(--text-secondary)]">
              {applyInvestments ? 'Investment Delta:' : 'Global Baseline Active:'}
            </span>
            <span className="font-mono-num font-semibold text-[var(--text-primary)]">
              {summaryLabel}
            </span>
            {resolvedActive.tagsToAdd.map((tag) => (
              <Badge key={tag} variant="info" size="sm">
                +{tag}
              </Badge>
            ))}
          </div>

          <Badge variant={summaryPreviewBadge.variant} size="sm" mono>
            {summaryPreviewBadge.text}
          </Badge>
        </div>

        {/* Preset / Active Breakdown */}
        {!hasPresetData ? (
          <div className="rounded-sm border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-muted)]">
            No preset data yet — add a custom modifier below.
          </div>
        ) : (
          <div className="space-y-1.5">
            {populatedEntries.map((entry) => {
              const entryKey = String(entry.key);
              const expanded = mathExpandedKey === entryKey;
              const effects = entry.modifier.effects ?? [];
              const entrySoloDelta = soloPreview.deltaByEntryKey[entry.key];
              const isTeamScaled = teamScaledKeySet.has(entry.key);
              const tierImpact = activeBreakdown?.tiers[entry.key];

              const containerClass =
                entry.status === 'bonus-active'
                  ? 'border-[color-mix(in_srgb,var(--border-active)_55%,var(--border-default))] bg-[var(--bg-surface)]'
                  : entry.status === 'missing-penalty'
                    ? 'border-[color-mix(in_srgb,var(--status-danger)_50%,var(--border-default))] bg-[color-mix(in_srgb,var(--status-danger)_6%,var(--bg-surface))]'
                    : entry.status === 'included-baseline'
                      ? 'border-[var(--border-default)] bg-[var(--bg-subtle)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-subtle)] opacity-70';

              const tierBadgeVariant =
                entry.status === 'bonus-active'
                  ? 'accent'
                  : entry.status === 'missing-penalty'
                    ? 'danger'
                    : 'default';

              return (
                <div
                  key={entryKey}
                  data-tier-status={entry.status}
                  className={`rounded-sm border px-2.5 py-2 text-xs transition-colors ${containerClass}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <Badge variant={tierBadgeVariant} size="sm" mono>
                        {entry.label}
                      </Badge>

                      {activeBreakdown && tierImpact ? (
                        <Badge
                          variant={
                            entry.status === 'bonus-active'
                              ? 'success'
                              : entry.status === 'missing-penalty'
                                ? 'danger'
                                : 'default'
                          }
                          size="sm"
                          mono
                        >
                          {entry.status === 'included-baseline'
                            ? `In Baseline · ${formatTierScoreImpactChip(
                                tierImpact,
                                activeBreakdown.baselineZero
                              )}`
                            : formatTierScoreImpactChip(
                                tierImpact,
                                activeBreakdown.baselineZero
                              )}
                        </Badge>
                      ) : entry.status === 'bonus-active' ? (
                        entrySoloDelta !== undefined && entrySoloDelta !== 0 ? (
                          <Badge variant="success" size="sm" mono>
                            {formatSignedInvestmentDelta(entrySoloDelta)}
                            {isTeamScaled ? ' + team' : ''}
                          </Badge>
                        ) : isTeamScaled ? (
                          <Badge variant="info" size="sm">
                            Active (+) · team-scaled
                          </Badge>
                        ) : (
                          <Badge variant="success" size="sm">
                            Active (+)
                          </Badge>
                        )
                      ) : entry.status === 'missing-penalty' ? (
                        entrySoloDelta !== undefined && entrySoloDelta !== 0 ? (
                          <Badge variant="danger" size="sm" mono>
                            {formatSignedInvestmentDelta(entrySoloDelta)}
                            {isTeamScaled ? ' + team' : ''}
                          </Badge>
                        ) : isTeamScaled ? (
                          <Badge variant="danger" size="sm">
                            Missing (−) · team-scaled
                          </Badge>
                        ) : (
                          <Badge variant="danger" size="sm">
                            Missing (−)
                          </Badge>
                        )
                      ) : entry.status === 'included-baseline' ? (
                        <Badge variant="default" size="sm">
                          {entry.key === 'sigWEngine' ||
                          isWEnginePhaseTarget(entry.key)
                            ? `In W${baseline.wEnginePhase} Baseline`
                            : isPotentialTarget(entry.key)
                              ? `In P${baselinePotential} Baseline`
                              : `In M${baseline.mindscape} Baseline`}
                        </Badge>
                      ) : entry.modifier.baseStrengthDelta ? (
                        <Badge variant="default" size="sm" mono>
                          {formatSignedInvestmentDelta(entry.modifier.baseStrengthDelta)} base
                        </Badge>
                      ) : null}

                      <span className="text-[var(--text-primary)]">
                        {entry.modifier.summary || `${effects.length} effect(s)`}
                      </span>

                      {entry.key === 'sigWEngine' &&
                      (entry.modifier.buildEase === 'high' ||
                        entry.modifier.buildEase === 'moderate') ? (
                        <Badge
                          variant={
                            entry.modifier.buildEase === 'high'
                              ? 'success'
                              : 'default'
                          }
                          size="sm"
                          data-testid="build-ease-badge"
                          data-build-ease={entry.modifier.buildEase}
                          title={
                            entry.modifier.buildEaseNote?.trim() ||
                            (entry.modifier.buildEase === 'high'
                              ? 'Significantly reduces Drive Disc substat/cap requirements'
                              : 'Eases Drive Disc substat tuning')
                          }
                        >
                          {entry.modifier.buildEase === 'high'
                            ? 'High Build Ease'
                            : 'Eases Build'}
                        </Badge>
                      ) : null}
                    </div>

                    {effects.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setMathExpandedKey((prev) =>
                            prev === entryKey ? null : entryKey
                          )
                        }
                        className="shrink-0 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
                      >
                        {expanded ? 'Hide Math' : `Math (${effects.length})`}
                      </button>
                    ) : null}
                  </div>

                  {entry.key === 'sigWEngine' &&
                  (entry.modifier.buildEase === 'high' ||
                    entry.modifier.buildEase === 'moderate') &&
                  entry.modifier.buildEaseNote?.trim() ? (
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                      Build ease: {entry.modifier.buildEaseNote.trim()}
                    </p>
                  ) : null}

                  {expanded && effects.length > 0 ? (
                    <div className="mt-2 space-y-1.5 border-t border-[var(--border-default)] pt-2">
                      {entry.status === 'missing-penalty' ? (
                        <p className="text-[11px] text-[var(--status-danger)]">
                          Subtracted from {baselineDisplayLabel} while unowned.
                        </p>
                      ) : entry.status === 'included-baseline' ? (
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Already included in {baselineDisplayLabel} (0.00 delta while owned).
                        </p>
                      ) : null}
                      {effects.map((eff, idx) => {
                        const preview = onPreviewBlock(eff);
                        const formulaText =
                          entry.status === 'missing-penalty'
                            ? `-(${preview.compiledFormula})`
                            : preview.compiledFormula;
                        return (
                          <div
                            key={idx}
                            className="rounded-sm bg-[var(--bg-subtle)] px-2 py-1 font-mono-num text-[11px]"
                          >
                            <div className="text-[var(--text-secondary)]">
                              {preview.summary}
                            </div>
                            <code
                              className={`block break-all ${
                                entry.status === 'missing-penalty'
                                  ? 'text-[var(--status-danger)]'
                                  : 'text-[var(--accent-primary-text)]'
                              }`}
                            >
                              {formulaText}
                            </code>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        {/* Collapsible Custom Investment Modifier Editor */}
        <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)]">
          <button
            type="button"
            aria-expanded={customEditorOpen}
            onClick={() => setCustomEditorOpen((prev) => !prev)}
            className="st-touch-adaptive flex w-full items-center justify-between gap-2 bg-[var(--bg-subtle)] px-3 py-2 text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
          >
            <span>Customize Preset / Add Custom Modifier</span>
            {customEditorOpen ? (
              <ChevronUpIcon size={14} />
            ) : (
              <ChevronDownIcon size={14} />
            )}
          </button>

          {customEditorOpen ? (
            <div className="space-y-3 border-t border-[var(--border-default)] p-3">
              {/* Signature W-Engine Name */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={`sig-name-${character.id}`}
                    className="text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Signature W-Engine Name
                  </label>
                  {isSigNameCustomized ? (
                    <button
                      type="button"
                      onClick={() =>
                        onResetField(
                          character.id,
                          'investmentModifiers.sigWEngineName'
                        )
                      }
                      className="text-[11px] font-medium text-[var(--accent-primary-text)] hover:underline"
                    >
                      Reset Name
                    </button>
                  ) : null}
                </div>
                <input
                  id={`sig-name-${character.id}`}
                  type="text"
                  value={sigName ?? ''}
                  placeholder="e.g. Cloudcleave Radiance"
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    if (
                      !nextVal.trim() &&
                      !canonicalCharacter?.investmentModifiers?.sigWEngineName
                    ) {
                      onResetField(
                        character.id,
                        'investmentModifiers.sigWEngineName'
                      );
                    } else {
                      onSetOverride(
                        character.id,
                        'investmentModifiers.sigWEngineName',
                        nextVal
                      );
                    }
                  }}
                  className="st-touch-adaptive min-h-[36px] w-full rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                />
              </div>

              {/* Tier Target Selector */}
              <div className="flex flex-wrap gap-1">
                {TIER_TARGETS.map((t) => {
                  const selected = editTarget === t.key;
                  const customized = customizedFields.includes(
                    getTierFieldPath(t.key)
                  );
                  return (
                    <button
                      key={String(t.key)}
                      type="button"
                      onClick={() => setEditTarget(t.key)}
                      className={[
                        'inline-flex items-center gap-1 rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors',
                        selected
                          ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                          : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                      ].join(' ')}
                    >
                      <span>{t.label}</span>
                      {customized ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)] ring-1 ring-[var(--border-active)]" />
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {(editTarget === 'sigWEngine' && baseline.wEnginePhase >= 1) ||
              (isWEnginePhaseTarget(editTarget) &&
                wEngineTargetToPhase(editTarget) <= baseline.wEnginePhase) ||
              (isPotentialTarget(editTarget) &&
                potentialKeyToTier(editTarget) <= baselinePotential) ||
              (typeof editTarget === 'number' && editTarget <= baseline.mindscape) ? (
                <p className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
                  Author{' '}
                  {editTarget === 'sigWEngine'
                    ? 'W1'
                    : isWEnginePhaseTarget(editTarget)
                      ? editTarget
                      : isPotentialTarget(editTarget)
                        ? editTarget
                        : `M${editTarget}`}{' '}
                  as a positive in-game bonus — the engine automatically subtracts it whenever this agent is set below{' '}
                  {isPotentialTarget(editTarget)
                    ? `P${baselinePotential} Baseline (Free)`
                    : baselineDisplayLabel}
                  .
                </p>
              ) : null}

              {/* Summary & Base Strength Delta */}
              <div className="grid grid-cols-1 gap-2 @[440px]:grid-cols-[minmax(0,1fr)_140px]">
                <div className="min-w-0 space-y-1">
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Tier Summary
                  </label>
                  <input
                    type="text"
                    value={currentTierMod.summary ?? ''}
                    placeholder="Concise summary of effects..."
                    onChange={(e) =>
                      commitTierModifier(editTarget, {
                        ...currentTierMod,
                        summary: e.target.value,
                      })
                    }
                    className="st-touch-adaptive min-h-[36px] w-full rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Base Strength Delta
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    value={currentTierMod.baseStrengthDelta ?? 0}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      commitTierModifier(editTarget, {
                        ...currentTierMod,
                        baseStrengthDelta: Number.isFinite(val) ? val : 0,
                      });
                    }}
                    className="st-touch-adaptive font-mono-num min-h-[36px] w-full rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                  />
                </div>
              </div>

              {/* Tier EffectBlock[] Editor */}
              <EffectBlockListEditor
                title={`${
                  editTarget === 'sigWEngine'
                    ? 'W1 · Sig W-Engine'
                    : isWEnginePhaseTarget(editTarget)
                      ? `${editTarget} Overclock`
                      : isPotentialTarget(editTarget)
                        ? editTarget
                        : `M${editTarget}`
                } Effect Blocks`}
                blocks={currentTierMod.effects ?? []}
                onChange={(nextBlocks) =>
                  commitTierModifier(editTarget, {
                    ...currentTierMod,
                    effects: nextBlocks,
                  })
                }
                formulaScope="team"
                allowSelfScope
                onPreviewBlock={onPreviewBlock}
                showCompiledMathToggle
                emptyMessage="No effect blocks for this tier yet."
                headerActions={
                  isCurrentTierCustomized ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<ResetIcon size={12} />}
                      onClick={() => onResetField(character.id, currentTierPath)}
                    >
                      Reset Tier
                    </Button>
                  ) : null
                }
              />
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
