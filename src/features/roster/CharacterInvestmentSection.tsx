import { useMemo, useState, type JSX } from 'react';
import { EffectBlockListEditor } from '@/components/effects';
import { Badge, Button, Card, CardContent } from '@/components/ui';
import {
  defaultInvestmentForRank,
  getEffectiveAgentInvestment,
  normalizeInvestmentTierModifier,
  resolveActiveInvestmentModifiers,
} from '@/engine';
import { ChevronDownIcon, ChevronUpIcon, ResetIcon } from '@/icons';
import type {
  AgentInvestment,
  Character,
  CompiledEffectPreview,
  EffectBlock,
  InvestmentModifiers,
  InvestmentTierModifier,
  MindscapeLevel,
  MindscapeTierKey,
} from '@/types';
import { formatAgentInvestmentBadge } from './rosterHelpers';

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
}

const MINDSCAPE_LEVELS: readonly MindscapeLevel[] = [0, 1, 2, 3, 4, 5, 6];
type TierTarget = 'sigWEngine' | MindscapeTierKey;
const TIER_TARGETS: ReadonlyArray<{ key: TierTarget; label: string }> = [
  { key: 'sigWEngine', label: 'Sig W-Engine' },
  { key: 1, label: 'M1' },
  { key: 2, label: 'M2' },
  { key: 3, label: 'M3' },
  { key: 4, label: 'M4' },
  { key: 5, label: 'M5' },
  { key: 6, label: 'M6' },
];

function getTierModifier(
  mods: InvestmentModifiers | undefined,
  target: TierTarget
): InvestmentTierModifier {
  if (!mods) return {};
  if (target === 'sigWEngine') {
    return normalizeInvestmentTierModifier(mods.sigWEngine);
  }
  return normalizeInvestmentTierModifier(mods.mindscapes?.[target]);
}

function getTierFieldPath(target: TierTarget): string {
  return target === 'sigWEngine'
    ? 'investmentModifiers.sigWEngine'
    : `investmentModifiers.mindscapes.${target}`;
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
}: CharacterInvestmentSectionProps): JSX.Element {
  const [mathExpandedKey, setMathExpandedKey] = useState<string | null>(null);
  const [customEditorOpen, setCustomEditorOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<TierTarget>('sigWEngine');

  const baseline = defaultInvestmentForRank(character.rank);
  const effective = getEffectiveAgentInvestment(
    character,
    investment ? { [character.id]: investment } : undefined,
    true
  );
  const resolvedActive = useMemo(
    () => resolveActiveInvestmentModifiers(character, effective, applyInvestments),
    [character, effective, applyInvestments]
  );

  const badgeText = formatAgentInvestmentBadge(character, effective);
  const sigName = character.investmentModifiers?.sigWEngineName;
  const hasPresetData = Boolean(
    character.investmentModifiers &&
      (character.investmentModifiers.sigWEngine ||
        (character.investmentModifiers.mindscapes &&
          Object.keys(character.investmentModifiers.mindscapes).length > 0))
  );
  const hasAnyInvestmentOverride = customizedFields.some((p) =>
    p.startsWith('investmentModifiers')
  );

  const populatedEntries = useMemo(() => {
    const entries: Array<{
      key: TierTarget;
      label: string;
      active: boolean;
      modifier: InvestmentTierModifier;
    }> = [];
    const mods = character.investmentModifiers;
    if (!mods) return entries;
    if (mods.sigWEngine) {
      entries.push({
        key: 'sigWEngine',
        label: mods.sigWEngineName ? `W1 · ${mods.sigWEngineName}` : 'W1 · Signature W-Engine',
        active: applyInvestments && effective.hasSigWEngine,
        modifier: normalizeInvestmentTierModifier(mods.sigWEngine),
      });
    }
    if (mods.mindscapes) {
      for (const m of [1, 2, 3, 4, 5, 6] as MindscapeTierKey[]) {
        const entry = mods.mindscapes[m];
        if (!entry) continue;
        entries.push({
          key: m,
          label: `M${m}`,
          active: applyInvestments && effective.mindscape >= m,
          modifier: normalizeInvestmentTierModifier(entry),
        });
      }
    }
    return entries;
  }, [character.investmentModifiers, applyInvestments, effective]);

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

    if (
      !cleaned.summary &&
      !cleaned.baseStrengthDelta &&
      !cleaned.tagsToAdd &&
      !cleaned.effects
    ) {
      const canonicalHas =
        target === 'sigWEngine'
          ? canonicalCharacter?.investmentModifiers?.sigWEngine !== undefined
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
              <Badge variant={applyInvestments ? 'info' : 'default'} size="sm" mono>
                {badgeText}
              </Badge>
            ) : (
              <Badge variant="default" size="sm" mono>
                M{baseline.mindscape} Baseline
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
            >
              Reset M{baseline.mindscape} / No Sig
            </Button>
          ) : null}
        </div>

        {!applyInvestments ? (
          <div className="rounded-sm border border-[var(--status-warning)] bg-[color-mix(in_srgb,var(--status-warning)_10%,transparent)] px-2.5 py-1.5 text-xs text-[var(--status-warning)]">
            Global baseline mode (M0 / No Sig) is currently active in views — saved Mindscape toggles below will resume when &ldquo;My Investments&rdquo; is enabled.
          </div>
        ) : null}

        {/* Interactive M0..M6 + Sig W-Engine selectors */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_auto] sm:items-end">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Mindscape Cinema ({character.rank}-Rank baseline: M{baseline.mindscape})
              </span>
            </div>
            <div
              role="group"
              aria-label={`Mindscape level for ${character.name}`}
              className="grid grid-cols-7 gap-1"
            >
              {MINDSCAPE_LEVELS.map((lvl) => {
                const selected = effective.mindscape === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    aria-pressed={selected}
                    disabled={!onSetInvestment}
                    onClick={() => onSetInvestment?.({ mindscape: lvl })}
                    className={[
                      'st-touch-adaptive font-mono-num min-h-[38px] rounded-sm border text-xs font-bold transition-colors disabled:opacity-60',
                      selected
                        ? 'border-[var(--border-active)] bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    M{lvl}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <span className="block text-xs font-medium text-[var(--text-secondary)]">
              Signature W-Engine
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={effective.hasSigWEngine}
              disabled={!onSetInvestment}
              onClick={() =>
                onSetInvestment?.({ hasSigWEngine: !effective.hasSigWEngine })
              }
              className={[
                'st-touch-adaptive flex min-h-[38px] w-full items-center justify-center gap-2 rounded-sm border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 sm:w-auto',
                effective.hasSigWEngine
                  ? 'border-[var(--status-info)] bg-[color-mix(in_srgb,var(--status-info)_15%,transparent)] text-[var(--status-info)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
              ].join(' ')}
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  effective.hasSigWEngine ? 'bg-current' : 'bg-[var(--border-strong)]'
                }`}
              />
              <span className="truncate max-w-[180px]">
                {effective.hasSigWEngine
                  ? sigName
                    ? `W1 · ${sigName}`
                    : 'W1 · Equipped'
                  : sigName
                    ? `No Sig (${sigName})`
                    : 'No Sig W-Engine'}
              </span>
            </button>
          </div>
        </div>

        {/* Preset / Active Breakdown */}
        {!hasPresetData ? (
          <div className="rounded-sm border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-muted)]">
            No preset data yet — add a custom modifier below.
          </div>
        ) : (
          <div className="space-y-1.5">
            {resolvedActive.hasActiveEffects ? (
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                <span>Active investment effects:</span>
                <span className="font-mono-num font-semibold text-[var(--accent-primary-text)]">
                  {resolvedActive.activeEntries.length} tier(s)
                </span>
                {resolvedActive.baseStrengthDelta !== 0 ? (
                  <Badge variant="accent" size="sm" mono>
                    +{resolvedActive.baseStrengthDelta.toFixed(2)} base delta
                  </Badge>
                ) : null}
                {resolvedActive.tagsToAdd.map((tag) => (
                  <Badge key={tag} variant="info" size="sm">
                    +{tag}
                  </Badge>
                ))}
              </div>
            ) : null}

            <div className="space-y-1.5">
              {populatedEntries.map((entry) => {
                const entryKey = String(entry.key);
                const expanded = mathExpandedKey === entryKey;
                const effects = entry.modifier.effects ?? [];
                return (
                  <div
                    key={entryKey}
                    className={[
                      'rounded-sm border px-2.5 py-2 text-xs transition-colors',
                      entry.active
                        ? 'border-[color-mix(in_srgb,var(--border-active)_55%,var(--border-default))] bg-[var(--bg-surface)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-subtle)] opacity-70',
                    ].join(' ')}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <Badge
                          variant={entry.active ? 'accent' : 'default'}
                          size="sm"
                          mono
                        >
                          {entry.label}
                        </Badge>
                        {entry.modifier.baseStrengthDelta ? (
                          <Badge variant="info" size="sm" mono>
                            +{entry.modifier.baseStrengthDelta.toFixed(2)} base
                          </Badge>
                        ) : null}
                        <span className="text-[var(--text-primary)]">
                          {entry.modifier.summary || `${effects.length} effect(s)`}
                        </span>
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

                    {expanded && effects.length > 0 ? (
                      <div className="mt-2 space-y-1.5 border-t border-[var(--border-default)] pt-2">
                        {effects.map((eff, idx) => {
                          const preview = onPreviewBlock(eff);
                          return (
                            <div
                              key={idx}
                              className="rounded-sm bg-[var(--bg-subtle)] px-2 py-1 font-mono-num text-[11px]"
                            >
                              <div className="text-[var(--text-secondary)]">
                                {preview.summary}
                              </div>
                              <code className="block break-all text-[var(--accent-primary-text)]">
                                {preview.compiledFormula}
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
                    if (!nextVal.trim() && !canonicalCharacter?.investmentModifiers?.sigWEngineName) {
                      onResetField(character.id, 'investmentModifiers.sigWEngineName');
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
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)]" />
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {/* Summary & Base Strength Delta */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px]">
                <div className="space-y-1">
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
                <div className="space-y-1">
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
                title={`${editTarget === 'sigWEngine' ? 'Sig W-Engine' : `M${editTarget}`} Effect Blocks`}
                blocks={currentTierMod.effects ?? []}
                onChange={(nextBlocks) =>
                  commitTierModifier(editTarget, {
                    ...currentTierMod,
                    effects: nextBlocks,
                  })
                }
                formulaScope="team"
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
