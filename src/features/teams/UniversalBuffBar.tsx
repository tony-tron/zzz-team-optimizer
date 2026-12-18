import { useEffect, useMemo, useState, type JSX } from 'react';
import {
  EffectBlockListEditor,
  ElementWeaknessBar,
  SampleBuffPicker,
  type SampleBuffApplyMeta,
} from '@/components/effects';
import { useFormFactor } from '@/components/layout';
import { Badge, Button, SegmentedControl } from '@/components/ui';
import { CANONICAL_SAMPLE_BUFFS } from '@/data';
import {
  FORMULA_SYMBOL_DOCS,
  lintFormula,
  previewEffectBlock,
} from '@/engine';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CodeIcon,
  SparklesIcon,
  TrashIcon,
} from '@/icons';
import type { Attribute, EffectBlock, ResistantDmgPct } from '@/types';
import {
  applySampleBuffToUniversalEffects,
  extractUniversalElementMod,
  syncElementModInEffects,
  type SampleBuffApplyMode,
} from './teamsHelpers';

export interface UniversalBuffBarProps {
  universalEffects: EffectBlock[];
  onChange: (effects: EffectBlock[]) => void;
  defaultExpanded?: boolean;
  defaultEditorOpen?: boolean;
  className?: string;
}

export function UniversalBuffBar({
  universalEffects,
  onChange,
  defaultExpanded = true,
  defaultEditorOpen = false,
  className = '',
}: UniversalBuffBarProps): JSX.Element {
  const { isPhone, isFoldable } = useFormFactor();
  const [expanded, setExpanded] = useState<boolean>(defaultExpanded);
  const [editorOpen, setEditorOpen] = useState<boolean>(defaultEditorOpen);
  const [applyMode, setApplyMode] = useState<SampleBuffApplyMode>('replace');
  const [appliedPresetLabel, setAppliedPresetLabel] = useState<string | null>(
    null
  );

  const elementMod = useMemo(
    () => extractUniversalElementMod(universalEffects),
    [universalEffects]
  );

  const [preferredResistPct, setPreferredResistPct] = useState<ResistantDmgPct>(
    elementMod.resistantDmgPct
  );

  useEffect(() => {
    if (elementMod.resistant.length > 0) {
      setPreferredResistPct(elementMod.resistantDmgPct);
    }
  }, [elementMod.resistant.length, elementMod.resistantDmgPct]);

  const activeResistPct =
    elementMod.resistant.length > 0
      ? elementMod.resistantDmgPct
      : preferredResistPct;

  const activeBlockCount = useMemo(
    () => universalEffects.filter((b) => b.enabled !== false).length,
    [universalEffects]
  );
  const customBlockCount = useMemo(
    () => universalEffects.filter((b) => b.type !== 'elementMod').length,
    [universalEffects]
  );

  const handleElementModChange = (next: {
    weak: Attribute[];
    resistant: Attribute[];
  }) => {
    onChange(
      syncElementModInEffects(universalEffects, {
        ...next,
        resistantDmgPct: next.resistant.length > 0 ? activeResistPct : undefined,
      })
    );
  };

  const handleResistantDmgPctChange = (pct: ResistantDmgPct) => {
    setPreferredResistPct(pct);
    if (elementMod.weak.length > 0 || elementMod.resistant.length > 0) {
      onChange(
        syncElementModInEffects(universalEffects, {
          weak: elementMod.weak,
          resistant: elementMod.resistant,
          resistantDmgPct: pct,
        })
      );
    }
  };

  const handleApplySampleBuff = (
    incomingEffects: EffectBlock[],
    meta: SampleBuffApplyMeta
  ) => {
    const next = applySampleBuffToUniversalEffects(
      universalEffects,
      incomingEffects,
      meta,
      applyMode
    );
    onChange(next);
    setAppliedPresetLabel(meta.label);
    if (meta.resistantDmgPct === 20 || meta.resistantDmgPct === 40) {
      setPreferredResistPct(meta.resistantDmgPct);
    }
    if (incomingEffects.some((b) => b.type !== 'elementMod')) {
      setExpanded(true);
    }
  };

  const handleClearUniversalBuffs = () => {
    setAppliedPresetLabel(null);
    setPreferredResistPct(20);
    onChange([]);
  };

  return (
    <section
      aria-label="Universal Buff & Boss Tester"
      data-testid="universal-buff-bar"
      className={`relative overflow-hidden rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)] ${className}`.trim()}
    >
      <div className="hazard-bar h-1 w-full" aria-hidden="true" />

      {/* Collapsible Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="st-touch-adaptive inline-flex items-center gap-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1 text-left transition-colors hover:border-[var(--border-active)]"
          >
            <SparklesIcon
              size={15}
              className="text-[var(--accent-primary-text)]"
            />
            <span className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)] sm:text-sm">
              Universal Buffs &amp; Boss Modifiers
            </span>
            {expanded ? (
              <ChevronUpIcon size={15} className="text-[var(--text-secondary)]" />
            ) : (
              <ChevronDownIcon size={15} className="text-[var(--text-secondary)]" />
            )}
          </button>

          {activeBlockCount > 0 ? (
            <Badge variant="accent" mono>
              {activeBlockCount} active
            </Badge>
          ) : (
            <Badge variant="default">No buffs active</Badge>
          )}

          {elementMod.weak.length > 0 ? (
            <Badge variant="success">
              Weak: {elementMod.weak.join(', ')}
            </Badge>
          ) : null}

          {elementMod.resistant.length > 0 ? (
            <Badge variant="danger">
              Resist{elementMod.resistantDmgPct === 40 ? ' (-40% DMG)' : ''}:{' '}
              {elementMod.resistant.join(', ')}
            </Badge>
          ) : null}

          {appliedPresetLabel && universalEffects.length > 0 ? (
            <Badge variant="info" className="max-w-[240px] truncate">
              {appliedPresetLabel}
            </Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SampleBuffPicker
            buffs={CANONICAL_SAMPLE_BUFFS.buffs}
            onApplyEffects={handleApplySampleBuff}
            presentation="drawer"
            triggerLabel={`Stage Buffs & Bosses (${CANONICAL_SAMPLE_BUFFS.buffs.length})`}
            title={`Stage Buffs & Boss Mechanics (${CANONICAL_SAMPLE_BUFFS.buffs.length})`}
          />

          {universalEffects.length > 0 ? (
            <Button
              variant="danger"
              size="sm"
              leftIcon={<TrashIcon size={14} />}
              onClick={handleClearUniversalBuffs}
            >
              Clear Universal Buffs
            </Button>
          ) : null}
        </div>
      </div>

      {/* Expanded Body: ElementWeaknessBar + Quick Controls + Expandable EffectBlockListEditor */}
      {expanded ? (
        <div className="space-y-3 border-t border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3 sm:p-4">
          <ElementWeaknessBar
            weak={elementMod.weak}
            resistant={elementMod.resistant}
            resistantDmgPct={activeResistPct}
            onChange={handleElementModChange}
            onChangeResistantDmgPct={handleResistantDmgPctChange}
            compact={isPhone || isFoldable}
            showClear={true}
            label="Enemy Element Weakness / Resistance"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={editorOpen ? 'primary' : 'secondary'}
                size="sm"
                aria-expanded={editorOpen}
                leftIcon={<CodeIcon size={14} />}
                onClick={() => setEditorOpen((prev) => !prev)}
              >
                {editorOpen
                  ? 'Hide Effect & Formula Editor'
                  : `Effect & Formula Editor (${universalEffects.length})`}
              </Button>

              {!editorOpen && customBlockCount > 0 ? (
                <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                  {customBlockCount} custom buff/formula block
                  {customBlockCount === 1 ? '' : 's'} active (Sum 4)
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Preset apply:
              </span>
              <SegmentedControl
                ariaLabel="Sample buff preset apply mode"
                size="sm"
                value={applyMode}
                onChange={setApplyMode}
                options={[
                  { value: 'replace', label: 'Replace' },
                  { value: 'stack', label: 'Stack' },
                ]}
              />
            </div>
          </div>

          {editorOpen ? (
            <EffectBlockListEditor
              blocks={universalEffects}
              onChange={(next) => {
                if (next.length === 0) setAppliedPresetLabel(null);
                onChange(next);
              }}
              title="Universal Buff Blocks (Sum 4)"
              emptyMessage="No universal effect blocks yet. Toggle enemy weaknesses above, pick from 133 Stage Buffs & Boss Mechanics, or click + Add Effect to test Stat Buffs & Formulas live."
              formulaScope="team"
              onLintFormula={lintFormula}
              onPreviewBlock={previewEffectBlock}
              symbolDocs={FORMULA_SYMBOL_DOCS}
              showCompiledMathToggle={true}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
