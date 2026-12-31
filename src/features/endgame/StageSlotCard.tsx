import { useEffect, useState } from 'react';
import {
  EffectBlockListEditor,
  ElementWeaknessBar,
  SampleBuffPicker,
  formatBossCombatProfileSubtext,
  formatEffectBlockSummary,
} from '@/components/effects';
import { Badge, Button, Card } from '@/components/ui';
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
  defaultEffectsExpanded?: boolean;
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
  defaultEffectsExpanded = false,
  onChange,
}: StageSlotCardProps) {
  const selectableCharacters =
    allowedCharacterIds && allowedCharacterIds.length > 0
      ? characters.filter((c) => allowedCharacterIds.includes(c.id))
      : characters;
  const [effectsExpanded, setEffectsExpanded] = useState<boolean>(
    defaultEffectsExpanded
  );

  const activeEffectsCount = slot.effects.filter((e) => e.enabled !== false).length;
  const isSlotModified = isStageSlotModified(slot, baselineSlot);

  return (
    <Card
      variant="default"
      padding="md"
      hazardAccent
      data-testid={`stage-slot-card-${slotIndex + 1}`}
      className={`@container min-w-0 flex flex-col gap-3 ${effectsExpanded ? 'col-span-full' : ''}`}
    >
      {/* Header: Stage Badge + Editable Stage / Boss Name + SampleBuffPicker */}
      <div className="space-y-2 pt-0.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="chamfer-sm bg-[var(--accent-primary)] px-2 py-0.5 font-display text-xs font-bold tracking-wider text-[var(--accent-primary-ink)]">
              STAGE {slotIndex + 1}
            </span>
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
                Reset Stage
              </Button>
            ) : null}

            <SampleBuffPicker
              presentation="drawer"
              triggerLabel="Apply Boss / Stage Preset"
              title={`Stage ${slotIndex + 1} — Boss & Buff Presets`}
              onApplyEffects={(effects, meta) =>
                onChange(applySampleBuffToSlot(slot, effects, meta))
              }
            />
          </div>
        </div>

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
      </div>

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
    </Card>
  );
}
