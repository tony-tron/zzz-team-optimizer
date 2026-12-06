import { useState } from 'react';
import {
  EffectBlockListEditor,
  ElementWeaknessBar,
  SampleBuffPicker,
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

export interface StageSlotCardProps {
  slot: EndgameStageSlot;
  slotIndex: number;
  characters: readonly Character[];
  charactersById: ReadonlyMap<string, Character>;
  builtIdSet: ReadonlySet<string>;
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
  crossStagePinConflicts,
  baselineSlot,
  defaultEffectsExpanded = false,
  onChange,
}: StageSlotCardProps) {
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
      className="flex flex-col gap-3"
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
        label="Stage Weak / Resist"
        onChange={({ weak, resistant }) =>
          onChange({
            ...slot,
            weak,
            resistant,
          })
        }
      />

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
              onPreviewBlock={(block) => previewEffectBlock(block)}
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
        characters={characters}
        charactersById={charactersById}
        builtIdSet={builtIdSet}
        crossStagePinConflicts={crossStagePinConflicts}
        onChange={onChange}
      />
    </Card>
  );
}
