import { useEffect, useRef, useState } from 'react';
import {
  EffectBlockListEditor,
  ElementWeaknessBar,
  SampleBuffPicker,
  formatBossCombatProfileSubtext,
  formatEffectBlockSummary,
} from '@/components/effects';
import { AttributeBadge, Badge, Button, Card } from '@/components/ui';
import {
  FORMULA_SYMBOL_DOCS,
  lintFormula,
  previewEffectBlock,
} from '@/engine';
import { ChevronDownIcon, ChevronUpIcon, MathFormulaIcon, ResetIcon } from '@/icons';
import type { Character, EndgameStageSlot } from '@/types';
import { AgentChipSelector } from './AgentChipSelector';
import {
  applySampleBuffToSlot,
  cloneStageSlot,
  isStageSlotModified,
} from './endgameHelpers';

function formatCondensedStunProfile(slot: EndgameStageSlot): string | null {
  const dur = slot.stunDurationSec ?? 12;
  const mult = slot.stunDmgMultPct ?? 150;
  const daze = slot.dazeBarPct ?? 100;
  const parts: string[] = [];
  if (dur !== 12 && mult !== 150) {
    parts.push(`${dur}s · ${mult}% Stun`);
  } else if (mult !== 150) {
    parts.push(`${mult}% Stun`);
  } else if (dur !== 12) {
    parts.push(`${dur}s Stun`);
  }
  if (daze !== 100) {
    parts.push(`${daze}% Daze`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

interface ClampedNumericInputProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  ariaLabel: string;
  onCommit: (val: number) => void;
}

function ClampedNumericInput({
  value,
  min,
  max,
  step = 1,
  ariaLabel,
  onCommit,
}: ClampedNumericInputProps) {
  const [draft, setDraft] = useState<string>(String(value));
  const [focused, setFocused] = useState<boolean>(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  return (
    <input
      type="number"
      aria-label={ariaLabel}
      min={min}
      max={max}
      step={step}
      value={focused ? draft : String(value)}
      onFocus={() => {
        setFocused(true);
        setDraft(String(value));
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === '') return;
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
          onCommit(parsed);
        }
      }}
      onBlur={() => {
        setFocused(false);
        const parsed = Number(draft);
        if (draft.trim() === '' || !Number.isFinite(parsed)) {
          setDraft(String(value));
        } else {
          const clamped = Math.min(max, Math.max(min, parsed));
          onCommit(clamped);
          setDraft(String(clamped));
        }
      }}
      className="font-mono-num min-h-[32px] w-16 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
    />
  );
}

export interface StageSlotCardProps {
  slot: EndgameStageSlot;
  slotIndex: number;
  characters: readonly Character[];
  charactersById: ReadonlyMap<string, Character>;
  builtIdSet: ReadonlySet<string>;
  allowedCharacterIds?: readonly string[];
  crossStagePinConflicts: ReadonlyMap<string, number[]>;
  baselineSlot?: EndgameStageSlot | null;
  defaultExpanded?: boolean;
  defaultEffectsExpanded?: boolean;
  expandAllSignal?: { expanded: boolean; nonce: number } | null;
  onChange: (nextSlot: EndgameStageSlot) => void;
}

export function StageSlotCard({
  slot,
  slotIndex,
  characters,
  charactersById,
  builtIdSet,
  allowedCharacterIds,
  crossStagePinConflicts,
  baselineSlot,
  defaultExpanded,
  defaultEffectsExpanded = false,
  expandAllSignal = null,
  onChange,
}: StageSlotCardProps) {
  const selectableCharacters =
    allowedCharacterIds && allowedCharacterIds.length > 0
      ? characters.filter((c) => allowedCharacterIds.includes(c.id))
      : characters;
  const [isExpanded, setIsExpanded] = useState<boolean>(
    defaultExpanded ?? defaultEffectsExpanded
  );
  const [effectsExpanded, setEffectsExpanded] = useState<boolean>(
    defaultEffectsExpanded
  );

  const lastSignalNonceRef = useRef<number>(expandAllSignal?.nonce ?? 0);

  useEffect(() => {
    if (expandAllSignal && expandAllSignal.nonce !== lastSignalNonceRef.current) {
      lastSignalNonceRef.current = expandAllSignal.nonce;
      setIsExpanded(expandAllSignal.expanded);
    }
  }, [expandAllSignal]);

  const activeEffectsCount = slot.effects.filter((e) => e.enabled !== false).length;
  const isSlotModified = isStageSlotModified(slot, baselineSlot);
  const condensedStunText = formatCondensedStunProfile(slot);
  const pinnedIds = slot.pinnedCharacterIds ?? [];
  const bannedIds = slot.bannedCharacterIds ?? [];
  const hasCondensedMetaRow =
    slot.weak.length > 0 ||
    slot.resistant.length > 0 ||
    Boolean(condensedStunText) ||
    pinnedIds.length > 0 ||
    bannedIds.length > 0;

  return (
    <Card
      variant="default"
      padding={isExpanded ? 'md' : 'sm'}
      hazardAccent
      data-testid={`stage-slot-card-${slotIndex + 1}`}
      className={`@container min-w-0 flex flex-col ${isExpanded ? 'gap-3' : 'gap-2'} ${isExpanded && effectsExpanded ? 'col-span-full' : ''}`}
    >
      {/* Header: Stage Badge + Name (compact or editable) + Edit Toggle */}
      <div className="space-y-2 pt-0.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span className="chamfer-sm shrink-0 bg-[var(--accent-primary)] px-2 py-0.5 font-display text-xs font-bold tracking-wider text-[var(--accent-primary-ink)]">
              STAGE {slotIndex + 1}
            </span>
            {!isExpanded ? (
              <span className="truncate font-display text-sm font-bold text-[var(--text-primary)]">
                {slot.name || `Stage ${slotIndex + 1}`}
              </span>
            ) : null}
            {slot.bossName && slot.bossName !== slot.name ? (
              <Badge variant="secondary" size="sm">
                Boss: {slot.bossName}
              </Badge>
            ) : null}
            {isSlotModified ? (
              <Badge variant="warning" size="sm">
                Edited
              </Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isSlotModified && baselineSlot ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onChange(cloneStageSlot(baselineSlot))}
                leftIcon={<ResetIcon size={13} />}
                aria-label={`Reset Stage ${slotIndex + 1} to canonical`}
              >
                Reset
              </Button>
            ) : null}

            {isExpanded ? (
              <SampleBuffPicker
                presentation="drawer"
                triggerLabel="Apply Boss / Stage Preset"
                title={`Stage ${slotIndex + 1} — Boss & Buff Presets`}
                onApplyEffects={(effects, meta) =>
                  onChange(applySampleBuffToSlot(slot, effects, meta))
                }
              />
            ) : null}

            <Button
              variant={isExpanded ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => setIsExpanded((prev) => !prev)}
              aria-expanded={isExpanded}
              aria-label={
                isExpanded
                  ? `Hide Stage ${slotIndex + 1} editor`
                  : `Edit Stage ${slotIndex + 1}`
              }
              rightIcon={
                isExpanded ? (
                  <ChevronUpIcon size={13} />
                ) : (
                  <ChevronDownIcon size={13} />
                )
              }
            >
              {isExpanded ? 'Done' : 'Edit'}
            </Button>
          </div>
        </div>

        {/* Condensed Summary Body */}
        {!isExpanded ? (
          <div className="space-y-2" data-testid={`stage-slot-summary-${slotIndex + 1}`}>
            {hasCondensedMetaRow ? (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {slot.weak.length > 0 ? (
                  <span className="inline-flex flex-wrap items-center gap-1 rounded-sm border border-[color-mix(in_srgb,var(--status-success)_40%,transparent)] bg-[color-mix(in_srgb,var(--status-success)_10%,transparent)] px-1.5 py-0.5 text-[var(--status-success)]">
                    <span className="font-semibold">Weak:</span>
                    {slot.weak.map((attr) => (
                      <AttributeBadge key={attr} attribute={attr} size="sm" />
                    ))}
                  </span>
                ) : null}

                {slot.resistant.length > 0 ? (
                  <span className="inline-flex flex-wrap items-center gap-1 rounded-sm border border-[color-mix(in_srgb,var(--status-danger)_40%,transparent)] bg-[color-mix(in_srgb,var(--status-danger)_10%,transparent)] px-1.5 py-0.5 text-[var(--status-danger)]">
                    <span className="font-semibold">
                      Resist{slot.resistantDmgPct === 40 ? ' (-40%)' : ''}:
                    </span>
                    {slot.resistant.map((attr) => (
                      <AttributeBadge key={attr} attribute={attr} size="sm" />
                    ))}
                  </span>
                ) : null}

                {condensedStunText ? (
                  <Badge variant="outline" size="sm" mono>
                    {condensedStunText}
                  </Badge>
                ) : null}

                {pinnedIds.map((id) => {
                  const conflict = crossStagePinConflicts.has(id);
                  return (
                    <Badge
                      key={`pin-${id}`}
                      variant={conflict ? 'danger' : 'accent'}
                      size="sm"
                    >
                      Pin: {charactersById.get(id)?.name ?? id}
                    </Badge>
                  );
                })}

                {bannedIds.map((id) => (
                  <Badge key={`ban-${id}`} variant="danger" size="sm">
                    Ban: {charactersById.get(id)?.name ?? id}
                  </Badge>
                ))}
              </div>
            ) : null}

            {slot.effects.length > 0 ? (
              <div className="space-y-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
                  <MathFormulaIcon size={12} className="text-[var(--accent-primary-text)]" />
                  <span className="font-display tracking-wider uppercase">
                    Stage Effects &amp; Mechanics
                  </span>
                  <span className="font-mono-num">
                    ({activeEffectsCount}/{slot.effects.length})
                  </span>
                </div>
                {slot.effects.map((eff, idx) => (
                  <div
                    key={eff.id ?? `condensed-summary-${idx}`}
                    className={[
                      'truncate text-xs',
                      eff.enabled === false
                        ? 'text-[var(--text-muted)] line-through'
                        : 'text-[var(--text-secondary)]',
                    ].join(' ')}
                    title={formatEffectBlockSummary(eff)}
                  >
                    • {formatEffectBlockSummary(eff)}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <label
              htmlFor={`stage-name-${slot.id}-${slotIndex}`}
              className="text-xs font-semibold text-[var(--text-secondary)]"
            >
              Stage / Boss Name
            </label>
            <input
              id={`stage-name-${slot.id}-${slotIndex}`}
              type="text"
              value={slot.name}
              onChange={(e) =>
                onChange({
                  ...slot,
                  name: e.target.value,
                })
              }
              placeholder={`Stage ${slotIndex + 1} / Boss name...`}
              className="st-touch-adaptive min-h-[40px] w-full rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* Expanded Full Editor Controls */}
      {isExpanded ? (
        <>
          {/* 7-Attribute Weakness & Resistance Bar */}
          <ElementWeaknessBar
            weak={slot.weak}
            resistant={slot.resistant}
            resistantDmgPct={slot.resistantDmgPct ?? 20}
            label="Stage Weak / Resist"
            onChange={({ weak, resistant }) =>
              onChange({
                ...slot,
                weak,
                resistant,
                ...(resistant.length === 0 ? { resistantDmgPct: undefined } : {}),
              })
            }
            onChangeResistantDmgPct={(pct) =>
              onChange({
                ...slot,
                resistantDmgPct: pct,
              })
            }
          />

      {/* Boss Combat Profile (Stun Window & Multiplier, outside Stage Effects) */}
      <div
        className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5"
        data-testid={`stage-boss-profile-${slot.id}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
          <span className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
            Boss Stun Profile
          </span>
          <span className="font-mono-num text-xs text-[var(--text-secondary)]">
            {formatBossCombatProfileSubtext({
              resistant: slot.resistant,
              resistantDmgPct: slot.resistantDmgPct,
              stunDurationSec: slot.stunDurationSec,
              stunDmgMultPct: slot.stunDmgMultPct,
              dazeBarPct: slot.dazeBarPct,
              includeDefaults: true,
            })}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 @[560px]:grid-cols-2 @[860px]:grid-cols-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs">
            <span className="font-semibold text-[var(--text-secondary)]">
              Stun Window
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {[7, 12, 15].map((sec) => {
                const currentDur = slot.stunDurationSec ?? 12;
                const active = currentDur === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    data-slot-stun-dur={sec}
                    onClick={() =>
                      onChange({
                        ...slot,
                        stunDurationSec: sec,
                      })
                    }
                    className={`min-h-[30px] rounded border px-2 py-0.5 font-mono-num text-xs font-semibold transition-colors ${
                      active
                        ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {sec}s
                  </button>
                );
              })}
              <ClampedNumericInput
                value={slot.stunDurationSec ?? 12}
                min={1}
                max={60}
                step={1}
                ariaLabel={`Stage ${slotIndex + 1} stun window duration seconds`}
                onCommit={(val) =>
                  onChange({
                    ...slot,
                    stunDurationSec: val,
                  })
                }
              />
              <span className="font-mono-num text-[var(--text-muted)]">s</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs">
            <span className="font-semibold text-[var(--text-secondary)]">
              Stun Mult
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {[125, 150, 200].map((mult) => {
                const currentMult = slot.stunDmgMultPct ?? 150;
                const active = currentMult === mult;
                return (
                  <button
                    key={mult}
                    type="button"
                    data-slot-stun-mult={mult}
                    onClick={() =>
                      onChange({
                        ...slot,
                        stunDmgMultPct: mult,
                      })
                    }
                    className={`min-h-[30px] rounded border px-2 py-0.5 font-mono-num text-xs font-semibold transition-colors ${
                      active
                        ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {mult}%
                  </button>
                );
              })}
              <ClampedNumericInput
                value={slot.stunDmgMultPct ?? 150}
                min={100}
                max={500}
                step={5}
                ariaLabel={`Stage ${slotIndex + 1} stun DMG multiplier percent`}
                onCommit={(val) =>
                  onChange({
                    ...slot,
                    stunDmgMultPct: val,
                  })
                }
              />
              <span className="font-mono-num text-[var(--text-muted)]">%</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs @[560px]:col-span-2 @[860px]:col-span-1">
            <span className="font-semibold text-[var(--text-secondary)]">
              Daze Bar
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {[80, 100, 120].map((pct) => {
                const currentDaze = slot.dazeBarPct ?? 100;
                const active = currentDaze === pct;
                return (
                  <button
                    key={pct}
                    type="button"
                    data-slot-daze-bar={pct}
                    onClick={() =>
                      onChange({
                        ...slot,
                        dazeBarPct: pct === 100 ? undefined : pct,
                      })
                    }
                    className={`min-h-[30px] rounded border px-2 py-0.5 font-mono-num text-xs font-semibold transition-colors ${
                      active
                        ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {pct}%
                  </button>
                );
              })}
              <ClampedNumericInput
                value={slot.dazeBarPct ?? 100}
                min={25}
                max={300}
                step={5}
                ariaLabel={`Stage ${slotIndex + 1} relative daze bar percent`}
                onCommit={(val) =>
                  onChange({
                    ...slot,
                    dazeBarPct: val === 100 ? undefined : val,
                  })
                }
              />
              <span className="font-mono-num text-[var(--text-muted)]">%</span>
            </div>
          </div>
        </div>
      </div>

      {/* Collapsible EffectBlockListEditor */}
      <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)]">
        <button
          type="button"
          aria-expanded={effectsExpanded}
          onClick={() => setEffectsExpanded((prev) => !prev)}
          className="st-touch-adaptive flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-[var(--bg-elevated)]"
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <MathFormulaIcon size={15} className="text-[var(--accent-primary-text)]" />
            <span className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
              Stage Effects &amp; Mechanics
            </span>
            <span className="font-mono-num rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)]">
              {activeEffectsCount}/{slot.effects.length} active
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-primary-text)]">
            <span>{effectsExpanded ? 'Hide Editor' : 'Edit Formulas'}</span>
            {effectsExpanded ? <ChevronUpIcon size={14} /> : <ChevronDownIcon size={14} />}
          </span>
        </button>

        {!effectsExpanded && slot.effects.length > 0 ? (
          <div className="space-y-1 border-t border-[var(--border-default)] px-3 py-2">
            {slot.effects.map((eff, idx) => (
              <div
                key={eff.id ?? `summary-${idx}`}
                className={[
                  'truncate text-xs',
                  eff.enabled === false
                    ? 'text-[var(--text-muted)] line-through'
                    : 'text-[var(--text-secondary)]',
                ].join(' ')}
                title={formatEffectBlockSummary(eff)}
              >
                • {formatEffectBlockSummary(eff)}
              </div>
            ))}
          </div>
        ) : null}

        {effectsExpanded ? (
          <div className="border-t border-[var(--border-default)] p-2">
            <EffectBlockListEditor
              blocks={slot.effects}
              onChange={(nextEffects) =>
                onChange({
                  ...slot,
                  effects: nextEffects,
                })
              }
              title={`Stage ${slotIndex + 1} Effects`}
              emptyMessage="No stage mechanics or buffs configured yet. Apply a preset above or click '+ Add Effect'."
              formulaScope="team"
              onLintFormula={lintFormula}
              onPreviewBlock={(block) =>
                previewEffectBlock(block, {
                  bossStunProfile: {
                    stunDurationSec: slot.stunDurationSec,
                    stunDmgMultPct: slot.stunDmgMultPct,
                  },
                })
              }
              symbolDocs={FORMULA_SYMBOL_DOCS}
              allowedTypes={['statEffect', 'formula', 'flat']}
              showCompiledMathToggle={true}
            />
          </div>
        ) : null}
      </div>

          {/* Per-Stage Pin (up to 3) & Ban Agents */}
          <AgentChipSelector
            slot={slot}
            slotIndex={slotIndex}
            characters={selectableCharacters}
            charactersById={charactersById}
            builtIdSet={builtIdSet}
            crossStagePinConflicts={crossStagePinConflicts}
            onChange={onChange}
          />
        </>
      ) : null}
    </Card>
  );
}
