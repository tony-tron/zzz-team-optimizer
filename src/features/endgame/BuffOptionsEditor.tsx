import { useState } from 'react';
import {
  EffectBlockListEditor,
  SampleBuffPicker,
  formatEffectBlockSummary,
} from '@/components/effects';
import { Badge, Button, Card } from '@/components/ui';
import {
  FORMULA_SYMBOL_DOCS,
  lintFormula,
  previewEffectBlock,
} from '@/engine';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  PlusIcon,
  SparklesIcon,
  TrashIcon,
} from '@/icons';
import type { SelectableBuffOption } from '@/types';
import {
  createBlankBuffOption,
  createBuffOptionFromApplyMeta,
} from './endgameHelpers';

export interface BuffOptionsEditorProps {
  buffOptions: readonly SelectableBuffOption[];
  allowDuplicateBuffOptions: boolean;
  defaultOpen?: boolean;
  onChangeBuffOptions: (next: SelectableBuffOption[]) => void;
  onChangeAllowDuplicates: (allow: boolean) => void;
}

export function BuffOptionsEditor({
  buffOptions,
  allowDuplicateBuffOptions,
  defaultOpen = false,
  onChangeBuffOptions,
  onChangeAllowDuplicates,
}: BuffOptionsEditorProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [sectionOpen, setSectionOpen] = useState<boolean>(defaultOpen);

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleAddBlank = () => {
    const created = createBlankBuffOption(buffOptions.length);
    setSectionOpen(true);
    setExpandedIds((prev) => ({ ...prev, [created.id]: true }));
    onChangeBuffOptions([...buffOptions, created]);
  };

  const handleUpdateOption = (index: number, nextOpt: SelectableBuffOption) => {
    onChangeBuffOptions(
      buffOptions.map((opt, idx) => (idx === index ? nextOpt : opt))
    );
  };

  const handleDeleteOption = (index: number) => {
    onChangeBuffOptions(buffOptions.filter((_, idx) => idx !== index));
  };

  return (
    <Card
      variant="default"
      padding={sectionOpen ? 'md' : 'sm'}
      data-testid="buff-options-editor"
      className={sectionOpen ? 'space-y-3' : 'space-y-2'}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SparklesIcon size={15} className="shrink-0 text-[var(--accent-primary-text)]" />
          <h2 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)] sm:text-sm">
            Selectable Buff Options
          </h2>
          <Badge variant="accent" size="sm" mono>
            {buffOptions.length} option{buffOptions.length === 1 ? '' : 's'}
          </Badge>
          {!sectionOpen ? (
            <Badge variant="outline" size="sm">
              Dup: {allowDuplicateBuffOptions ? 'ON' : 'OFF'}
            </Badge>
          ) : (
            <span className="text-xs text-[var(--text-secondary)]">
              Solver assigns the highest-value buff per stage
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {sectionOpen ? (
            <>
              <button
                type="button"
                role="switch"
                aria-checked={allowDuplicateBuffOptions}
                onClick={() => onChangeAllowDuplicates(!allowDuplicateBuffOptions)}
                className={[
                  'st-touch-adaptive inline-flex items-center gap-2 rounded-sm border px-3 py-1.5 text-xs font-semibold transition-colors',
                  allowDuplicateBuffOptions
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    allowDuplicateBuffOptions
                      ? 'bg-[var(--accent-primary-text)]'
                      : 'bg-[var(--border-strong)]'
                  }`}
                  aria-hidden="true"
                />
                <span>Allow Duplicate Buffs: {allowDuplicateBuffOptions ? 'ON' : 'OFF'}</span>
              </button>

              <SampleBuffPicker
                presentation="drawer"
                initialCategory="stageBuff"
                triggerLabel="Import Buff Preset"
                title="Import Selectable Stage Buff Option"
                onApplyEffects={(appliedEffects, meta) => {
                  if (appliedEffects.length === 0 && meta.presets.length === 0) return;
                  const nextOpt = createBuffOptionFromApplyMeta(appliedEffects, meta);
                  setSectionOpen(true);
                  onChangeBuffOptions([...buffOptions, nextOpt]);
                }}
              />

              <Button
                variant="primary"
                size="sm"
                onClick={handleAddBlank}
                leftIcon={<PlusIcon size={14} />}
              >
                Add Buff
              </Button>
            </>
          ) : null}

          <Button
            variant={sectionOpen ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setSectionOpen((prev) => !prev)}
            aria-expanded={sectionOpen}
            rightIcon={
              sectionOpen ? <ChevronUpIcon size={13} /> : <ChevronDownIcon size={13} />
            }
          >
            {sectionOpen ? 'Done' : 'Edit'}
          </Button>
        </div>
      </div>

      {/* Collapsed 1-Line Summary Chip Strip */}
      {!sectionOpen && buffOptions.length > 0 ? (
        <div
          className="flex flex-wrap items-center gap-1.5"
          data-testid="buff-options-summary-strip"
        >
          {buffOptions.map((opt) => (
            <Badge
              key={opt.id}
              variant="secondary"
              size="sm"
              title={
                opt.effects.length > 0
                  ? opt.effects.map((e) => formatEffectBlockSummary(e)).join(' · ')
                  : opt.description ?? opt.name
              }
            >
              {opt.name}
            </Badge>
          ))}
        </div>
      ) : null}

      {sectionOpen ? (
        buffOptions.length === 0 ? (
          <div className="rounded-sm border border-dashed border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-center text-xs text-[var(--text-secondary)]">
            No selectable buff options configured. Add a custom buff or import presets like{' '}
            <strong className="text-[var(--text-primary)]">Temper</strong>,{' '}
            <strong className="text-[var(--text-primary)]">Encircle</strong>, or{' '}
            <strong className="text-[var(--text-primary)]">Blazing Oblivion</strong>.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 min-[1080px]:grid-cols-2 min-[1440px]:grid-cols-3">
            {buffOptions.map((opt, idx) => {
              const isExpanded = Boolean(expandedIds[opt.id]);
              return (
                <div
                  key={opt.id}
                  data-testid={`buff-option-${opt.id}`}
                  className={`flex min-w-0 flex-col gap-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 ${isExpanded ? 'col-span-full' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <input
                        type="text"
                        value={opt.name}
                        onChange={(e) =>
                          handleUpdateOption(idx, { ...opt, name: e.target.value })
                        }
                        aria-label={`Buff option ${idx + 1} name`}
                        placeholder="Buff name..."
                        className="st-touch-adaptive min-h-[38px] w-full rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-bold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={opt.description ?? ''}
                        onChange={(e) =>
                          handleUpdateOption(idx, {
                            ...opt,
                            description: e.target.value || undefined,
                          })
                        }
                        aria-label={`Buff option ${idx + 1} description`}
                        placeholder="Optional short note..."
                        className="min-h-[34px] w-full rounded-sm border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-secondary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteOption(idx)}
                      aria-label={`Delete buff option ${opt.name}`}
                      className="st-touch-adaptive-icon inline-flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--status-danger)] hover:border-[var(--status-danger)] hover:bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)]"
                    >
                      <TrashIcon size={15} />
                    </button>
                  </div>

                  {/* Summary / Expand Toggle */}
                  <div className="space-y-1.5">
                    {!isExpanded && opt.effects.length > 0 ? (
                      <div className="space-y-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2">
                        {opt.effects.map((eff, eIdx) => (
                          <p
                            key={eff.id ?? eIdx}
                            className="font-mono-num truncate text-xs text-[var(--text-secondary)]"
                            title={formatEffectBlockSummary(eff)}
                          >
                            {formatEffectBlockSummary(eff)}
                          </p>
                        ))}
                      </div>
                    ) : null}

                    <Button
                      variant="outline"
                      size="sm"
                      fullWidth
                      onClick={() => toggleExpanded(opt.id)}
                      aria-expanded={isExpanded}
                      rightIcon={
                        isExpanded ? (
                          <ChevronUpIcon size={13} />
                        ) : (
                          <ChevronDownIcon size={13} />
                        )
                      }
                    >
                      {isExpanded
                        ? 'Hide Buff Effects'
                        : `Edit Buff Effects (${opt.effects.length})`}
                    </Button>
                  </div>

                  {isExpanded ? (
                    <EffectBlockListEditor
                      blocks={opt.effects}
                      onChange={(nextEffects) =>
                        handleUpdateOption(idx, { ...opt, effects: nextEffects })
                      }
                      title={`${opt.name || 'Buff'} Effects`}
                      formulaScope="team"
                      onLintFormula={lintFormula}
                      onPreviewBlock={(block) => previewEffectBlock(block)}
                      symbolDocs={FORMULA_SYMBOL_DOCS}
                      allowedTypes={['statEffect', 'formula', 'flat']}
                      showCompiledMathToggle={true}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        )
      ) : null}
    </Card>
  );
}
