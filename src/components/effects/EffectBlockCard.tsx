import { useEffect, useMemo, useState } from 'react';
import {
  ACTION_DAMAGE_TYPES,
  ASSIST_TYPES,
  ATTRIBUTES,
  KNOWN_TAGS,
  SPECIALTIES,
  type ActionDamageType,
  type AssistType,
  type Attribute,
  type CompiledEffectPreview,
  type EffectBlock,
  type EffectFilter,
  type EffectScope,
  type EffectTrigger,
  type FormulaScope,
  type FormulaSymbolDoc,
  type LintDiagnostic,
  type Specialty,
  type SquadThresholdMetric,
  type StatEffectKey,
  type UptimeSource,
} from '@/types';
import { AttributeGlyph, getAttributeCssVars } from './AttributeBadge';
import { ElementWeaknessBar } from './ElementWeaknessBar';
import { FormulaChipBar } from './FormulaChipBar';
import {
  ACTION_DAMAGE_LABELS,
  EFFECT_SCOPE_META,
  SQUAD_THRESHOLD_METRIC_META,
  STAT_EFFECT_KEYS,
  STAT_EFFECT_META,
  UPTIME_SOURCE_META,
  buildCompiledEffectPreviewFallback,
  convertEffectBlock,
  createDefaultTrigger,
  formatBriefFilterLabel,
  formatEffectBlockSummary,
} from './effectHelpers';

interface NumericFieldProps {
  value: number;
  onCommit: (nextValue: number) => void;
  step?: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  className?: string;
}

function NumericField({
  value,
  onCommit,
  step = 1,
  min,
  max,
  disabled = false,
  className = '',
}: NumericFieldProps) {
  const [draft, setDraft] = useState<string>(String(value));
  const [focused, setFocused] = useState<boolean>(false);

  const clampVal = (num: number): number => {
    let out = num;
    if (min !== undefined) out = Math.max(min, out);
    if (max !== undefined) out = Math.min(max, out);
    return out;
  };

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  return (
    <input
      type="number"
      step={step}
      min={min}
      max={max}
      disabled={disabled}
      value={focused ? draft : String(value)}
      onFocus={() => {
        setFocused(true);
        setDraft(String(value));
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === '' || raw === '-' || raw === '.' || raw === '-.') {
          return;
        }
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) {
          onCommit(clampVal(parsed));
        }
      }}
      onBlur={() => {
        setFocused(false);
        const parsed = Number(draft);
        if (draft.trim() === '' || !Number.isFinite(parsed)) {
          setDraft(String(value));
        } else {
          const normalized = clampVal(parsed);
          onCommit(normalized);
          setDraft(String(normalized));
        }
      }}
      className={className}
    />
  );
}

export interface EffectBlockCardProps {
  block: EffectBlock;
  onChange: (nextBlock: EffectBlock) => void;
  onDelete?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  index?: number;
  formulaScope?: FormulaScope;
  onLintFormula?: (expression: string, scope: FormulaScope) => LintDiagnostic[];
  onPreviewBlock?: (block: EffectBlock) => CompiledEffectPreview;
  symbolDocs?: readonly FormulaSymbolDoc[];
  allowedTypes?: readonly EffectBlock['type'][];
  allowSelfScope?: boolean;
  showCompiledMath?: boolean;
  onToggleCompiledMath?: (next: boolean) => void;
  defaultCompiledMath?: boolean;
  readOnly?: boolean;
  className?: string;
}

const BLOCK_TYPE_BADGE: Record<
  EffectBlock['type'],
  { label: string; tier: string; badgeClass: string }
> = {
  statEffect: {
    label: 'Stat Buff',
    tier: 'Tier 1',
    badgeClass:
      'border-[var(--accent-primary-text)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]',
  },
  formula: {
    label: 'Formula',
    tier: 'Tier 2',
    badgeClass:
      'border-[var(--status-info)] bg-[rgba(56,189,248,0.14)] text-[var(--status-info)]',
  },
  elementMod: {
    label: 'Element Mod',
    tier: 'Elements',
    badgeClass:
      'border-[var(--attr-ether-border)] bg-[var(--attr-ether-bg)] text-[var(--attr-ether)]',
  },
  flat: {
    label: 'Flat Score',
    tier: 'Scalar',
    badgeClass:
      'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
  },
};

function hasAnyFilterCriteria(filter?: EffectFilter): boolean {
  if (!filter) return false;
  return Boolean(
    (filter.attributes && filter.attributes.length > 0) ||
      (filter.specialties && filter.specialties.length > 0) ||
      (filter.actions && filter.actions.length > 0) ||
      (filter.tags && filter.tags.length > 0) ||
      (filter.assistTypes && filter.assistTypes.length > 0)
  );
}

function toggleArrayItem<T extends string>(
  list: readonly T[] | undefined,
  item: T
): T[] | undefined {
  const current = list ?? [];
  const next = current.includes(item)
    ? current.filter((x) => x !== item)
    : [...current, item];
  return next.length > 0 ? next : undefined;
}

interface EffectFilterEditorProps {
  filter?: EffectFilter;
  readOnly: boolean;
  onUpdateFilter: (updater: (prev: EffectFilter) => EffectFilter) => void;
}

function EffectFilterEditor({
  filter,
  readOnly,
  onUpdateFilter,
}: EffectFilterEditorProps) {
  const [customTagInput, setCustomTagInput] = useState<string>('');
  return (
    <div className="space-y-3 border-t border-[var(--border-default)] p-3 text-xs">
      {/* Attributes */}
      <div className="space-y-1">
        <div className="font-semibold text-[var(--text-muted)]">Attributes</div>
        <div className="flex flex-wrap gap-1.5">
          {ATTRIBUTES.map((attr: Attribute) => {
            const selected = Boolean(filter?.attributes?.includes(attr));
            const { bgVar, borderVar } = getAttributeCssVars(attr);
            return (
              <button
                key={attr}
                type="button"
                disabled={readOnly}
                aria-pressed={selected}
                onClick={() =>
                  onUpdateFilter((prev) => ({
                    ...prev,
                    attributes: toggleArrayItem(prev.attributes, attr),
                  }))
                }
                style={
                  selected
                    ? {
                        backgroundColor: bgVar,
                        borderColor: borderVar,
                      }
                    : undefined
                }
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium ${
                  selected
                    ? 'text-[var(--text-primary)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                <AttributeGlyph attribute={attr} size={13} />
                <span>{attr}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Specialties */}
      <div className="space-y-1">
        <div className="font-semibold text-[var(--text-muted)]">Specialties</div>
        <div className="flex flex-wrap gap-1.5">
          {SPECIALTIES.map((spec: Specialty) => {
            const selected = Boolean(filter?.specialties?.includes(spec));
            return (
              <button
                key={spec}
                type="button"
                disabled={readOnly}
                aria-pressed={selected}
                onClick={() =>
                  onUpdateFilter((prev) => ({
                    ...prev,
                    specialties: toggleArrayItem(prev.specialties, spec),
                  }))
                }
                className={`min-h-[36px] rounded border px-2.5 py-1 text-xs font-medium ${
                  selected
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                {spec}
              </button>
            );
          })}
        </div>
      </div>

      {/* Action Damage Types */}
      <div className="space-y-1">
        <div className="font-semibold text-[var(--text-muted)]">
          Action Damage Types
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ACTION_DAMAGE_TYPES.map((act: ActionDamageType) => {
            const selected = Boolean(filter?.actions?.includes(act));
            return (
              <button
                key={act}
                type="button"
                disabled={readOnly}
                aria-pressed={selected}
                onClick={() =>
                  onUpdateFilter((prev) => ({
                    ...prev,
                    actions: toggleArrayItem(prev.actions, act),
                  }))
                }
                className={`min-h-[36px] rounded border px-2.5 py-1 text-xs font-medium ${
                  selected
                    ? 'border-[var(--status-info)] bg-[rgba(56,189,248,0.14)] text-[var(--status-info)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                {ACTION_DAMAGE_LABELS[act]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Assist Types & Tags */}
      <div className="grid grid-cols-1 gap-3 @[480px]:grid-cols-2">
        <div className="min-w-0 space-y-1">
          <div className="font-semibold text-[var(--text-muted)]">
            Assist Types
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ASSIST_TYPES.map((assist: AssistType) => {
              const selected = Boolean(filter?.assistTypes?.includes(assist));
              return (
                <button
                  key={assist}
                  type="button"
                  disabled={readOnly}
                  aria-pressed={selected}
                  onClick={() =>
                    onUpdateFilter((prev) => ({
                      ...prev,
                      assistTypes: toggleArrayItem(prev.assistTypes, assist),
                    }))
                  }
                  className={`min-h-[36px] rounded border px-2.5 py-1 text-xs font-medium ${
                    selected
                      ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  {assist}
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-w-0 space-y-1">
          <div className="font-semibold text-[var(--text-muted)]">Tags</div>
          <div className="flex flex-wrap gap-1.5">
            {KNOWN_TAGS.map((tag) => {
              const selected = Boolean(filter?.tags?.includes(tag));
              return (
                <button
                  key={tag}
                  type="button"
                  disabled={readOnly}
                  aria-pressed={selected}
                  onClick={() =>
                    onUpdateFilter((prev) => ({
                      ...prev,
                      tags: toggleArrayItem(prev.tags, tag),
                    }))
                  }
                  className={`min-h-[34px] rounded border px-2 py-0.5 text-xs ${
                    selected
                      ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
          {!readOnly && (
            <div className="mt-1.5 flex gap-1.5">
              <input
                type="text"
                value={customTagInput}
                onChange={(e) => setCustomTagInput(e.target.value)}
                placeholder="Custom tag..."
                aria-label="Add custom filter tag"
                className="min-h-[36px] min-w-0 flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const trimmed = customTagInput.trim();
                  if (!trimmed) return;
                  onUpdateFilter((prev) => ({
                    ...prev,
                    tags: prev.tags?.includes(trimmed)
                      ? prev.tags
                      : [...(prev.tags ?? []), trimmed],
                  }));
                  setCustomTagInput('');
                }}
                className="min-h-[36px] rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-active)]"
              >
                Add Tag
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function EffectBlockCard({
  block,
  onChange,
  onDelete,
  onMoveUp,
  onMoveDown,
  canMoveUp = false,
  canMoveDown = false,
  index,
  formulaScope = 'team',
  onLintFormula,
  onPreviewBlock,
  symbolDocs,
  allowedTypes = ['statEffect', 'formula', 'elementMod', 'flat'],
  allowSelfScope = false,
  showCompiledMath,
  onToggleCompiledMath,
  defaultCompiledMath = false,
  readOnly = false,
  className = '',
}: EffectBlockCardProps) {
  const [internalCompiledOpen, setInternalCompiledOpen] =
    useState<boolean>(defaultCompiledMath);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState<boolean>(
    block.type === 'statEffect' && hasAnyFilterCriteria(block.filter)
  );
  const [openBonusFilterIndices, setOpenBonusFilterIndices] = useState<
    Record<number, boolean>
  >({});
  const [convertMenuOpen, setConvertMenuOpen] = useState<boolean>(false);

  const isCompiledOpen =
    showCompiledMath !== undefined ? showCompiledMath : internalCompiledOpen;
  const isEnabled = block.enabled !== false;

  const setCompiledOpen = (next: boolean) => {
    if (onToggleCompiledMath) {
      onToggleCompiledMath(next);
    } else {
      setInternalCompiledOpen(next);
    }
  };

  const compiledPreview = useMemo(() => {
    if (!isCompiledOpen) return null;
    if (onPreviewBlock) {
      return onPreviewBlock(block);
    }
    return buildCompiledEffectPreviewFallback(block, formulaScope, onLintFormula);
  }, [isCompiledOpen, onPreviewBlock, block, formulaScope, onLintFormula]);

  const badge = BLOCK_TYPE_BADGE[block.type];
  const summaryText = formatEffectBlockSummary(block);
  const convertibleTypes = allowedTypes.filter((t) => t !== block.type);

  const handleToggleEnabled = () => {
    if (readOnly) return;
    onChange({
      ...block,
      enabled: !isEnabled,
    });
  };

  const handleLabelChange = (nextLabel: string) => {
    if (readOnly) return;
    onChange({
      ...block,
      label: nextLabel.length > 0 ? nextLabel : undefined,
    });
  };

  const handleConvertType = (targetType: EffectBlock['type']) => {
    if (readOnly) return;
    setConvertMenuOpen(false);
    onChange(convertEffectBlock(block, targetType));
  };

  const updateFilter = (updater: (prev: EffectFilter) => EffectFilter) => {
    if (readOnly || block.type !== 'statEffect') return;
    const next = updater(block.filter ?? {});
    const clean: EffectFilter | undefined = hasAnyFilterCriteria(next)
      ? next
      : undefined;
    onChange({
      ...block,
      filter: clean,
    });
  };

  return (
    <article
      data-testid="effect-block-card"
      data-block-type={block.type}
      data-enabled={String(isEnabled)}
      className={`@container min-w-0 rounded-md border bg-[var(--bg-surface)] shadow-[var(--shadow-card)] transition-opacity ${
        isEnabled
          ? 'border-[var(--border-default)]'
          : 'border-dashed border-[var(--border-default)] opacity-65'
      } ${className}`}
    >
      {/* Card Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {index !== undefined && (
            <span className="font-mono-num rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-xs font-bold text-[var(--text-muted)]">
              #{index + 1}
            </span>
          )}

          {/* Enable / Disable Switch */}
          <button
            type="button"
            role="switch"
            aria-checked={isEnabled}
            aria-label={isEnabled ? 'Disable effect block' : 'Enable effect block'}
            disabled={readOnly}
            onClick={handleToggleEnabled}
            className={`inline-flex min-h-[40px] sm:min-h-[30px] items-center gap-1.5 rounded border px-2 text-xs font-semibold transition-colors ${
              isEnabled
                ? 'border-[var(--status-success)] bg-[rgba(34,197,94,0.12)] text-[var(--status-success)]'
                : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-muted)]'
            } ${readOnly ? 'cursor-not-allowed' : 'cursor-pointer'}`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isEnabled ? 'bg-[var(--status-success)]' : 'bg-[var(--text-muted)]'
              }`}
              aria-hidden="true"
            />
            <span>{isEnabled ? 'Active' : 'Muted'}</span>
          </button>

          {/* Type & Tier Badge */}
          <span
            className={`shrink-0 whitespace-nowrap rounded border px-2 py-0.5 text-xs font-semibold ${badge.badgeClass}`}
          >
            {badge.tier} · {badge.label}
          </span>

          {/* Editable Label */}
          {readOnly ? (
            <span className="truncate text-xs font-medium text-[var(--text-primary)]">
              {summaryText}
            </span>
          ) : (
            <input
              type="text"
              value={block.label ?? ''}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder={summaryText}
              aria-label="Effect label"
              className="min-h-[36px] min-w-[120px] w-full flex-1 rounded border border-transparent bg-transparent px-2 py-1 text-xs font-medium text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] hover:border-[var(--border-default)] focus:border-[var(--border-active)] focus:bg-[var(--bg-canvas)] focus:outline-none"
            />
          )}
        </div>

        {/* Right Controls: Compiled Math, Convert, Reorder, Delete */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={isCompiledOpen}
            onClick={() => setCompiledOpen(!isCompiledOpen)}
            className={`min-h-[40px] sm:min-h-[32px] rounded border px-2.5 text-xs font-semibold transition-colors ${
              isCompiledOpen
                ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            }`}
          >
            Compiled Math
          </button>

          {!readOnly && convertibleTypes.length > 0 && (
            <button
              type="button"
              aria-expanded={convertMenuOpen}
              aria-haspopup="menu"
              onClick={() => setConvertMenuOpen((prev) => !prev)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setConvertMenuOpen(false);
              }}
              className={`min-h-[40px] sm:min-h-[32px] rounded border px-2.5 text-xs font-medium transition-colors ${
                convertMenuOpen
                  ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              Convert ▾
            </button>
          )}

          {!readOnly && (onMoveUp || onMoveDown) && (
            <div className="inline-flex items-center overflow-hidden rounded border border-[var(--border-default)] bg-[var(--bg-surface)]">
              <button
                type="button"
                aria-label="Move effect up"
                disabled={!canMoveUp}
                onClick={onMoveUp}
                className="min-h-[40px] sm:min-h-[32px] min-w-[36px] px-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                ↑
              </button>
              <button
                type="button"
                aria-label="Move effect down"
                disabled={!canMoveDown}
                onClick={onMoveDown}
                className="min-h-[40px] sm:min-h-[32px] min-w-[36px] border-l border-[var(--border-default)] px-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                ↓
              </button>
            </div>
          )}

          {!readOnly && onDelete && (
            <button
              type="button"
              aria-label="Delete effect block"
              onClick={onDelete}
              className="min-h-[40px] sm:min-h-[32px] rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--status-danger)] hover:border-[var(--status-danger)] hover:bg-[rgba(239,68,68,0.1)]"
            >
              Delete
            </button>
          )}
        </div>
      </header>

      {/* Inline Collapsible Convert Bar */}
      {!readOnly && convertibleTypes.length > 0 && convertMenuOpen && (
        <div
          role="menu"
          aria-label="Convert effect block type"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setConvertMenuOpen(false);
          }}
          className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2"
        >
          <span className="text-xs font-semibold text-[var(--text-muted)]">
            Convert to:
          </span>
          {convertibleTypes.map((targetType) => (
            <button
              key={targetType}
              type="button"
              role="menuitem"
              onClick={() => handleConvertType(targetType)}
              className="inline-flex min-h-[36px] sm:min-h-[30px] items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-active)] hover:bg-[var(--accent-primary-soft)]"
            >
              <span className="font-medium">{BLOCK_TYPE_BADGE[targetType].label}</span>
              <span className="text-xs text-[var(--text-muted)]">
                ({BLOCK_TYPE_BADGE[targetType].tier})
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Card Body by Variant */}
      <div className="space-y-3 p-3">
        {block.type === 'flat' && (
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <span>Flat Team Score Delta:</span>
              <NumericField
                step={0.05}
                disabled={readOnly}
                value={block.value}
                onCommit={(nextValue) =>
                  onChange({
                    ...block,
                    value: nextValue,
                  })
                }
                className="font-mono-num min-h-[44px] sm:min-h-[36px] w-28 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
              />
            </label>
            <span className="text-xs text-[var(--text-muted)]">
              Directly adds to or subtracts from team strength (e.g. -1.0 for Threshold final stage).
            </span>
          </div>
        )}

        {block.type === 'elementMod' && (
          <ElementWeaknessBar
            weak={block.weak}
            resistant={block.resistant}
            resistantDmgPct={block.resistantDmgPct ?? 20}
            readOnly={readOnly}
            onChange={(next) =>
              onChange({
                ...block,
                weak: next.weak,
                resistant: next.resistant,
                ...(next.resistant.length === 0 ? { resistantDmgPct: undefined } : {}),
              })
            }
            onChangeResistantDmgPct={(pct) =>
              onChange({
                ...block,
                resistantDmgPct: pct,
              })
            }
          />
        )}

        {block.type === 'statEffect' && (
          <div className="space-y-3">
            {/* Primary Row: Stat, In-Game Amount, Scope */}
            <div className="grid grid-cols-1 gap-3 @[540px]:grid-cols-3">
              <label className="flex min-w-0 flex-col gap-1 text-xs">
                <span className="font-semibold text-[var(--text-secondary)]">
                  Stat Effect
                </span>
                <select
                  disabled={readOnly}
                  value={block.stat}
                  onChange={(e) => {
                    const nextStat = e.target.value as StatEffectKey;
                    onChange({
                      ...block,
                      stat: nextStat,
                    });
                  }}
                  className="min-h-[44px] sm:min-h-[38px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                >
                  {STAT_EFFECT_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {STAT_EFFECT_META[key].label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex min-w-0 flex-col gap-1 text-xs">
                <span className="font-semibold text-[var(--text-secondary)]">
                  In-Game Amount ({STAT_EFFECT_META[block.stat].unit})
                </span>
                <div className="flex min-w-0 items-center overflow-hidden rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] focus-within:border-[var(--border-active)]">
                  <NumericField
                    step={STAT_EFFECT_META[block.stat].step}
                    disabled={readOnly}
                    value={block.amount}
                    onCommit={(nextAmount) =>
                      onChange({
                        ...block,
                        amount: nextAmount,
                      })
                    }
                    className="font-mono-num min-h-[44px] sm:min-h-[38px] w-full min-w-0 border-0 bg-transparent px-2.5 py-1.5 text-sm text-[var(--text-primary)] focus:outline-none"
                  />
                  <span className="font-mono-num shrink-0 border-l border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-2 text-xs text-[var(--text-secondary)]">
                    {STAT_EFFECT_META[block.stat].unit}
                  </span>
                </div>
              </label>

              <label className="flex min-w-0 flex-col gap-1 text-xs">
                <span className="font-semibold text-[var(--text-secondary)]">
                  Target Scope
                </span>
                <select
                  disabled={readOnly}
                  value={block.scope}
                  onChange={(e) =>
                    onChange({
                      ...block,
                      scope: e.target.value as EffectScope,
                    })
                  }
                  className="min-h-[44px] sm:min-h-[38px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                >
                  {(Object.keys(EFFECT_SCOPE_META) as EffectScope[])
                    .filter((sc) => sc !== 'self' || allowSelfScope || block.scope === 'self')
                    .map((sc) => (
                      <option key={sc} value={sc}>
                        {EFFECT_SCOPE_META[sc].label}
                      </option>
                    ))}
                </select>
              </label>
            </div>

            {/* Additional Bonuses sharing the same condition/trigger */}
            <div className="space-y-2">
              {(block.additionalBonuses ?? []).map((bonus, bonusIdx) => {
                const bonusMeta = STAT_EFFECT_META[bonus.stat];
                const effectiveScope = bonus.scope ?? block.scope;
                const hasFilterOverride = bonus.filter !== undefined;
                const isBonusFilterOpen = Boolean(
                  openBonusFilterIndices[bonusIdx]
                );
                const updateBonusFilter = (
                  updater: (prev: EffectFilter) => EffectFilter
                ) => {
                  if (readOnly) return;
                  const baseFilter = bonus.filter ?? block.filter ?? {};
                  const next = updater(baseFilter);
                  const hasCriteria = hasAnyFilterCriteria(next);
                  const primaryHasCriteria = hasAnyFilterCriteria(block.filter);
                  const nextFilter: EffectFilter | undefined = hasCriteria
                    ? next
                    : primaryHasCriteria
                      ? {}
                      : undefined;
                  const nextBonuses = [...(block.additionalBonuses ?? [])];
                  nextBonuses[bonusIdx] = {
                    ...bonus,
                    filter: nextFilter,
                  };
                  onChange({
                    ...block,
                    additionalBonuses: nextBonuses,
                  });
                };

                return (
                  <div
                    key={`bonus-${bonusIdx}`}
                    data-testid={`additional-bonus-row-${bonusIdx}`}
                    className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5"
                  >
                    <div className="grid grid-cols-1 gap-2.5 @[560px]:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)_minmax(0,1.15fr)_auto] @[560px]:items-end">
                      <label className="flex min-w-0 flex-col gap-1 text-xs">
                        <span className="font-semibold text-[var(--text-secondary)]">
                          Bonus Stat #{bonusIdx + 2}
                        </span>
                        <select
                          disabled={readOnly}
                          value={bonus.stat}
                          onChange={(e) => {
                            const nextBonuses = [...(block.additionalBonuses ?? [])];
                            nextBonuses[bonusIdx] = {
                              ...bonus,
                              stat: e.target.value as StatEffectKey,
                            };
                            onChange({
                              ...block,
                              additionalBonuses: nextBonuses,
                            });
                          }}
                          className="min-h-[40px] sm:min-h-[34px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                        >
                          {STAT_EFFECT_KEYS.map((key) => (
                            <option key={key} value={key}>
                              {STAT_EFFECT_META[key].label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="flex min-w-0 flex-col gap-1 text-xs">
                        <span className="font-semibold text-[var(--text-secondary)]">
                          Amount ({bonusMeta.unit})
                        </span>
                        <div className="flex min-w-0 items-center overflow-hidden rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] focus-within:border-[var(--border-active)]">
                          <NumericField
                            step={bonusMeta.step}
                            disabled={readOnly}
                            value={bonus.amount}
                            onCommit={(nextAmount) => {
                              const nextBonuses = [...(block.additionalBonuses ?? [])];
                              nextBonuses[bonusIdx] = {
                                ...bonus,
                                amount: nextAmount,
                              };
                              onChange({
                                ...block,
                                additionalBonuses: nextBonuses,
                              });
                            }}
                            className="font-mono-num min-h-[40px] sm:min-h-[34px] w-full min-w-0 border-0 bg-transparent px-2.5 py-1 text-xs text-[var(--text-primary)] focus:outline-none"
                          />
                          <span className="font-mono-num shrink-0 border-l border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-1.5 text-xs text-[var(--text-secondary)]">
                            {bonusMeta.unit}
                          </span>
                        </div>
                      </label>

                      <label className="flex min-w-0 flex-col gap-1 text-xs">
                        <span className="font-semibold text-[var(--text-secondary)]">
                          Target Scope
                        </span>
                        <select
                          disabled={readOnly}
                          value={effectiveScope}
                          onChange={(e) => {
                            const nextScope = e.target.value as EffectScope;
                            const nextBonuses = [...(block.additionalBonuses ?? [])];
                            nextBonuses[bonusIdx] = {
                              ...bonus,
                              scope: nextScope === block.scope ? undefined : nextScope,
                            };
                            onChange({
                              ...block,
                              additionalBonuses: nextBonuses,
                            });
                          }}
                          className="min-h-[40px] sm:min-h-[34px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                        >
                          {(Object.keys(EFFECT_SCOPE_META) as EffectScope[])
                            .filter(
                              (sc) =>
                                sc !== 'self' || allowSelfScope || effectiveScope === 'self'
                            )
                            .map((sc) => (
                              <option key={sc} value={sc}>
                                {EFFECT_SCOPE_META[sc].label}
                              </option>
                            ))}
                        </select>
                      </label>

                      {!readOnly && (
                        <button
                          type="button"
                          data-testid={`remove-additional-bonus-${bonusIdx}`}
                          onClick={() => {
                            const nextBonuses = (block.additionalBonuses ?? []).filter(
                              (_, idx) => idx !== bonusIdx
                            );
                            setOpenBonusFilterIndices((prev) => {
                              const next: Record<number, boolean> = {};
                              for (const [k, v] of Object.entries(prev)) {
                                const n = Number(k);
                                if (n < bonusIdx) next[n] = v;
                                else if (n > bonusIdx) next[n - 1] = v;
                              }
                              return next;
                            });
                            onChange({
                              ...block,
                              additionalBonuses:
                                nextBonuses.length > 0 ? nextBonuses : undefined,
                            });
                          }}
                          className="min-h-[40px] sm:min-h-[34px] rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--status-danger)] hover:border-[var(--status-danger)]"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-[var(--border-default)] pt-2">
                      <button
                        type="button"
                        data-testid={`additional-bonus-filter-toggle-${bonusIdx}`}
                        aria-expanded={isBonusFilterOpen}
                        onClick={() =>
                          setOpenBonusFilterIndices((prev) => ({
                            ...prev,
                            [bonusIdx]: !prev[bonusIdx],
                          }))
                        }
                        className={`inline-flex min-h-[30px] items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium transition-colors ${
                          hasFilterOverride
                            ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span>
                          {hasFilterOverride
                            ? `Filter: ${formatBriefFilterLabel(bonus.filter)}`
                            : 'Filter: Inherits Primary'}
                        </span>
                        <span>{isBonusFilterOpen ? '▴' : '▾'}</span>
                      </button>

                      {hasFilterOverride && !readOnly && (
                        <button
                          type="button"
                          data-testid={`reset-additional-bonus-filter-${bonusIdx}`}
                          onClick={() => {
                            const nextBonuses = [...(block.additionalBonuses ?? [])];
                            const { filter: _removed, ...rest } = bonus;
                            nextBonuses[bonusIdx] = rest;
                            onChange({
                              ...block,
                              additionalBonuses: nextBonuses,
                            });
                          }}
                          className="min-h-[30px] rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        >
                          Inherit Primary
                        </button>
                      )}
                    </div>

                    {isBonusFilterOpen && (
                      <div
                        data-testid={`additional-bonus-filter-editor-${bonusIdx}`}
                        className="mt-2 rounded border border-[var(--border-default)] bg-[var(--bg-surface)]"
                      >
                        <EffectFilterEditor
                          filter={bonus.filter ?? block.filter}
                          readOnly={readOnly}
                          onUpdateFilter={updateBonusFilter}
                        />
                      </div>
                    )}
                  </div>
                );
              })}

              {!readOnly && (
                <button
                  type="button"
                  data-testid="add-same-condition-bonus"
                  onClick={() => {
                    const defaultStat: StatEffectKey =
                      block.stat === 'dmgBonusPct' ? 'atkPct' : 'dmgBonusPct';
                    const nextBonuses = [
                      ...(block.additionalBonuses ?? []),
                      {
                        stat: defaultStat,
                        amount: STAT_EFFECT_META[defaultStat].defaultAmount,
                      },
                    ];
                    onChange({
                      ...block,
                      additionalBonuses: nextBonuses,
                    });
                  }}
                  className="inline-flex min-h-[36px] sm:min-h-[28px] items-center rounded border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
                >
                  + Add Bonus (Same Condition)
                </button>
              )}
            </div>

            {/* Trigger Row */}
            <div className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
              <div className="grid grid-cols-1 gap-2.5 @[540px]:grid-cols-3">
                <label className="flex min-w-0 flex-col gap-1 text-xs">
                  <span className="font-semibold text-[var(--text-secondary)]">
                    Condition / Trigger
                  </span>
                  <select
                    disabled={readOnly}
                    value={block.trigger?.kind ?? 'always'}
                    onChange={(e) => {
                      const kind = e.target.value as EffectTrigger['kind'];
                      onChange({
                        ...block,
                        trigger: createDefaultTrigger(kind),
                      });
                    }}
                    className="min-h-[44px] sm:min-h-[36px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                  >
                    <option value="always">Always Active</option>
                    <option value="uptime">Trigger Uptime (Duration)</option>
                    <option value="stunWindow">Stun Window</option>
                    <option value="squadThreshold">Squad Threshold</option>
                    <option value="squadCountTable">Specialty Count Table [0..3]</option>
                    <option value="squadTag">Squad Has Tag (Tags.includes)</option>
                  </select>
                </label>

                {block.trigger?.kind === 'uptime' && (
                  <>
                    <label className="flex min-w-0 flex-col gap-1 text-xs">
                      <span className="font-semibold text-[var(--text-secondary)]">
                        Uptime Source
                      </span>
                      <select
                        disabled={readOnly}
                        value={block.trigger.source}
                        onChange={(e) => {
                          if (block.trigger?.kind !== 'uptime') return;
                          const nextSource = e.target.value as UptimeSource;
                          const supportsPerAgent =
                            nextSource === 'exSpecial' || nextSource === 'ultimate';
                          onChange({
                            ...block,
                            trigger: {
                              ...block.trigger,
                              source: nextSource,
                              ...(supportsPerAgent ? {} : { perAgent: undefined }),
                            },
                          });
                        }}
                        className="min-h-[44px] sm:min-h-[36px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                      >
                        {(Object.keys(UPTIME_SOURCE_META) as UptimeSource[]).map(
                          (src) => (
                            <option key={src} value={src}>
                              {UPTIME_SOURCE_META[src]}
                            </option>
                          )
                        )}
                      </select>
                    </label>

                    <div className="grid min-w-0 grid-cols-2 gap-2">
                      <label className="flex min-w-0 flex-col gap-1 text-xs">
                        <span className="font-semibold text-[var(--text-secondary)]">
                          Duration (s)
                        </span>
                        <NumericField
                          min={0}
                          step={1}
                          disabled={readOnly}
                          value={block.trigger.durationSec}
                          onCommit={(nextDuration) => {
                            if (block.trigger?.kind !== 'uptime') return;
                            onChange({
                              ...block,
                              trigger: {
                                ...block.trigger,
                                durationSec: nextDuration,
                              },
                            });
                          }}
                          className="font-mono-num min-h-[44px] sm:min-h-[36px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                        />
                      </label>

                      <label className="flex min-w-0 flex-col gap-1 text-xs">
                        <span className="font-semibold text-[var(--text-secondary)]">
                          Stacks (opt)
                        </span>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          disabled={readOnly}
                          value={block.trigger.stacks ?? ''}
                          placeholder="1"
                          onChange={(e) => {
                            if (block.trigger?.kind !== 'uptime') return;
                            const raw = e.target.value.trim();
                            const parsed = Number(raw);
                            onChange({
                              ...block,
                              trigger: {
                                ...block.trigger,
                                stacks:
                                  raw === '' || !Number.isFinite(parsed)
                                    ? undefined
                                    : Math.max(1, Math.round(parsed)),
                              },
                            });
                          }}
                          className="font-mono-num min-h-[44px] sm:min-h-[36px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                        />
                      </label>
                    </div>

                    {(block.trigger.source === 'exSpecial' ||
                      block.trigger.source === 'ultimate') && (
                      <label className="flex min-w-0 items-center gap-2 text-xs text-[var(--text-secondary)] @[540px]:col-span-3">
                        <input
                          type="checkbox"
                          disabled={readOnly}
                          checked={Boolean(block.trigger.perAgent)}
                          onChange={(e) => {
                            if (block.trigger?.kind !== 'uptime') return;
                            onChange({
                              ...block,
                              trigger: {
                                ...block.trigger,
                                perAgent: e.target.checked ? true : undefined,
                              },
                            });
                          }}
                          className="h-4 w-4 rounded border-[var(--border-strong)] bg-[var(--bg-canvas)] accent-[var(--border-active)]"
                        />
                        <span>
                          Per-agent uptime (evaluates{' '}
                          <code className="font-mono-num text-[var(--text-primary)]">
                            {block.trigger.source === 'exSpecial'
                              ? 'exSpecialBuffUptime'
                              : 'ultimateBuffUptime'}
                          </code>{' '}
                          inside <code className="font-mono-num">PerChar</code>)
                        </span>
                      </label>
                    )}

                    {/* Optional Secondary Uptime Sources (combined via Min(1, src1 + src2)) */}
                    <div className="min-w-0 space-y-2 @[540px]:col-span-3">
                      {(block.trigger.additionalSources ?? []).map((extra, extraIdx) => (
                        <div
                          key={`${extra.source}-${extraIdx}`}
                          className="grid grid-cols-1 gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2 @[500px]:grid-cols-[minmax(0,1fr)_120px_auto] @[500px]:items-end"
                        >
                          <label className="flex min-w-0 flex-col gap-1 text-xs">
                            <span className="font-semibold text-[var(--text-secondary)]">
                              + Combined Uptime Source (capped at 100%)
                            </span>
                            <select
                              disabled={readOnly}
                              value={extra.source}
                              onChange={(e) => {
                                if (block.trigger?.kind !== 'uptime') return;
                                const nextExtras = [
                                  ...(block.trigger.additionalSources ?? []),
                                ];
                                nextExtras[extraIdx] = {
                                  ...extra,
                                  source: e.target.value as UptimeSource,
                                };
                                onChange({
                                  ...block,
                                  trigger: {
                                    ...block.trigger,
                                    additionalSources: nextExtras,
                                  },
                                });
                              }}
                              className="min-h-[40px] sm:min-h-[34px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                            >
                              {(Object.keys(UPTIME_SOURCE_META) as UptimeSource[]).map(
                                (src) => (
                                  <option key={src} value={src}>
                                    {UPTIME_SOURCE_META[src]}
                                  </option>
                                )
                              )}
                            </select>
                          </label>

                          <label className="flex min-w-0 flex-col gap-1 text-xs">
                            <span className="font-semibold text-[var(--text-secondary)]">
                              Duration (s)
                            </span>
                            <NumericField
                              min={0}
                              step={1}
                              disabled={readOnly}
                              value={extra.durationSec}
                              onCommit={(nextDuration) => {
                                if (block.trigger?.kind !== 'uptime') return;
                                const nextExtras = [
                                  ...(block.trigger.additionalSources ?? []),
                                ];
                                nextExtras[extraIdx] = {
                                  ...extra,
                                  durationSec: nextDuration,
                                };
                                onChange({
                                  ...block,
                                  trigger: {
                                    ...block.trigger,
                                    additionalSources: nextExtras,
                                  },
                                });
                              }}
                              className="font-mono-num min-h-[40px] sm:min-h-[34px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                            />
                          </label>

                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => {
                                if (block.trigger?.kind !== 'uptime') return;
                                const nextExtras = (
                                  block.trigger.additionalSources ?? []
                                ).filter((_, idx) => idx !== extraIdx);
                                onChange({
                                  ...block,
                                  trigger: {
                                    ...block.trigger,
                                    additionalSources:
                                      nextExtras.length > 0 ? nextExtras : undefined,
                                  },
                                });
                              }}
                              className="min-h-[40px] sm:min-h-[34px] rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--status-danger)] hover:border-[var(--status-danger)]"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      ))}

                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            if (block.trigger?.kind !== 'uptime') return;
                            const nextExtras = [
                              ...(block.trigger.additionalSources ?? []),
                              {
                                source:
                                  block.trigger.source === 'stun'
                                    ? ('anomaly' as UptimeSource)
                                    : ('stun' as UptimeSource),
                                durationSec: 15,
                              },
                            ];
                            onChange({
                              ...block,
                              trigger: {
                                ...block.trigger,
                                additionalSources: nextExtras,
                              },
                            });
                          }}
                          className="inline-flex min-h-[36px] sm:min-h-[28px] items-center rounded border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
                        >
                          + Add Combined Uptime Source
                        </button>
                      )}
                    </div>
                  </>
                )}

                {block.trigger?.kind === 'stunWindow' && (
                  <div className="min-w-0 space-y-3 @[540px]:col-span-2 @[540px]:pt-3">
                    <div className="flex flex-wrap items-center gap-4">
                      <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-xs text-[var(--text-primary)]">
                        <input
                          type="checkbox"
                          disabled={readOnly}
                          className="accent-[var(--border-active)]"
                          checked={Boolean(block.trigger.outsideWindow)}
                          onChange={(e) => {
                            if (block.trigger?.kind !== 'stunWindow') return;
                            onChange({
                              ...block,
                              trigger: {
                                ...block.trigger,
                                outsideWindow: e.target.checked,
                                ...(e.target.checked
                                  ? { windowDurationSec: undefined }
                                  : {}),
                              },
                            });
                          }}
                        />
                        <span>Applies Outside Stun Window</span>
                      </label>
                      <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-xs text-[var(--text-primary)]">
                        <input
                          type="checkbox"
                          disabled={readOnly}
                          className="accent-[var(--border-active)]"
                          checked={Boolean(block.trigger.includeRecoveryReductionBonus)}
                          onChange={(e) => {
                            if (block.trigger?.kind !== 'stunWindow') return;
                            onChange({
                              ...block,
                              trigger: {
                                ...block.trigger,
                                includeRecoveryReductionBonus: e.target.checked,
                              },
                            });
                          }}
                        />
                        <span>Include Stun Recovery Reduction</span>
                      </label>
                    </div>

                    {!block.trigger.outsideWindow && (
                      <div className="rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text-secondary)]">
                            Stun Window Duration (s)
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {[7, 12, 15].map((sec) => {
                              const currentDur =
                                block.trigger?.kind === 'stunWindow'
                                  ? (block.trigger.windowDurationSec ?? 12)
                                  : 12;
                              const active = currentDur === sec;
                              return (
                                <button
                                  key={sec}
                                  type="button"
                                  disabled={readOnly}
                                  data-stun-window-preset={sec}
                                  onClick={() => {
                                    if (block.trigger?.kind !== 'stunWindow') return;
                                    onChange({
                                      ...block,
                                      trigger: {
                                        ...block.trigger,
                                        windowDurationSec:
                                          sec === 12 ? undefined : sec,
                                      },
                                    });
                                  }}
                                  className={`min-h-[32px] rounded border px-2 py-0.5 font-mono-num text-xs font-semibold transition-colors ${
                                    active
                                      ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                                  } ${readOnly ? 'cursor-not-allowed opacity-65' : 'cursor-pointer'}`}
                                >
                                  {sec}s
                                </button>
                              );
                            })}
                            <NumericField
                              min={1}
                              max={60}
                              step={1}
                              disabled={readOnly}
                              value={block.trigger.windowDurationSec ?? 12}
                              onCommit={(nextDur) => {
                                if (block.trigger?.kind !== 'stunWindow') return;
                                const clamped = Math.min(60, Math.max(1, nextDur));
                                onChange({
                                  ...block,
                                  trigger: {
                                    ...block.trigger,
                                    windowDurationSec:
                                      clamped === 12 ? undefined : clamped,
                                  },
                                });
                              }}
                              className="font-mono-num min-h-[32px] w-16 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                            />
                            <span className="font-mono-num text-[var(--text-muted)]">
                              s
                            </span>
                          </div>
                        </div>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                          Uses separated StunBuildup &amp; StunExtension deltas. A
                          0% multiplier delta with a non-12s duration models a
                          150% Stun DMG boss with a non-standard window.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {block.trigger?.kind === 'squadThreshold' && (
                  <>
                    <label className="flex min-w-0 flex-col gap-1 text-xs">
                      <span className="font-semibold text-[var(--text-secondary)]">
                        Squad Metric
                      </span>
                      <select
                        disabled={readOnly}
                        value={block.trigger.metric}
                        onChange={(e) => {
                          if (block.trigger?.kind !== 'squadThreshold') return;
                          onChange({
                            ...block,
                            trigger: {
                              ...block.trigger,
                              metric: e.target.value as SquadThresholdMetric,
                            },
                          });
                        }}
                        className="min-h-[44px] sm:min-h-[36px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                      >
                        {(
                          Object.keys(
                            SQUAD_THRESHOLD_METRIC_META
                          ) as SquadThresholdMetric[]
                        ).map((metric) => (
                          <option key={metric} value={metric}>
                            {SQUAD_THRESHOLD_METRIC_META[metric]}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid min-w-0 grid-cols-2 gap-2">
                      <label className="flex min-w-0 flex-col gap-1 text-xs">
                        <span className="font-semibold text-[var(--text-secondary)]">
                          Operator
                        </span>
                        <select
                          disabled={readOnly}
                          value={block.trigger.op}
                          onChange={(e) => {
                            if (block.trigger?.kind !== 'squadThreshold') return;
                            onChange({
                              ...block,
                              trigger: {
                                ...block.trigger,
                                op: e.target.value as '>=' | '==' | '>',
                              },
                            });
                          }}
                          className="font-mono-num min-h-[44px] sm:min-h-[36px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                        >
                          <option value=">=">&gt;=</option>
                          <option value="==">==</option>
                          <option value=">">&gt;</option>
                        </select>
                      </label>

                      <label className="flex min-w-0 flex-col gap-1 text-xs">
                        <span className="font-semibold text-[var(--text-secondary)]">
                          Value
                        </span>
                        <NumericField
                          step={1}
                          disabled={readOnly}
                          value={block.trigger.value}
                          onCommit={(nextVal) => {
                            if (block.trigger?.kind !== 'squadThreshold') return;
                            onChange({
                              ...block,
                              trigger: {
                                ...block.trigger,
                                value: nextVal,
                              },
                            });
                          }}
                          className="font-mono-num min-h-[44px] sm:min-h-[36px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                        />
                      </label>
                    </div>
                  </>
                )}

                {block.trigger?.kind === 'squadCountTable' && (
                  <>
                    <label className="flex min-w-0 flex-col gap-1 text-xs">
                      <span className="font-semibold text-[var(--text-secondary)]">
                        Count Specialty
                      </span>
                      <select
                        disabled={readOnly}
                        value={block.trigger.specialty}
                        onChange={(e) => {
                          if (block.trigger?.kind !== 'squadCountTable') return;
                          onChange({
                            ...block,
                            trigger: {
                              ...block.trigger,
                              specialty: e.target.value as Specialty,
                            },
                          });
                        }}
                        className="min-h-[44px] sm:min-h-[36px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                      >
                        {SPECIALTIES.map((spec) => (
                          <option key={spec} value={spec}>
                            {spec}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid min-w-0 grid-cols-2 gap-1.5 @[320px]:grid-cols-4">
                      {([0, 1, 2, 3] as const).map((cnt) => (
                        <label key={cnt} className="flex min-w-0 flex-col gap-1 text-xs">
                          <span className="font-mono-num text-[var(--text-muted)]">
                            {cnt}×
                          </span>
                          <NumericField
                            step={0.1}
                            disabled={readOnly}
                            value={
                              block.trigger?.kind === 'squadCountTable'
                                ? block.trigger.values[cnt]
                                : 0
                            }
                            onCommit={(nextVal) => {
                              if (block.trigger?.kind !== 'squadCountTable') return;
                              const nextVals: [number, number, number, number] = [
                                ...block.trigger.values,
                              ];
                              nextVals[cnt] = nextVal;
                              onChange({
                                ...block,
                                trigger: {
                                  ...block.trigger,
                                  values: nextVals,
                                },
                              });
                            }}
                            className="font-mono-num min-h-[44px] sm:min-h-[36px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                          />
                        </label>
                      ))}
                    </div>
                  </>
                )}

                {block.trigger?.kind === 'squadTag' && (
                  <label className="flex min-w-0 flex-col gap-1 text-xs @[540px]:col-span-2">
                    <span className="font-semibold text-[var(--text-secondary)]">
                      Required Squad Tag (<code className="font-mono-num">Tags.includes</code>)
                    </span>
                    <input
                      type="text"
                      list={`squad-tag-options-${block.id ?? 'new'}`}
                      disabled={readOnly}
                      value={block.trigger.tag}
                      placeholder="e.g. CounterAssist, EtherVeil, CritAnomaly"
                      onChange={(e) => {
                        if (block.trigger?.kind !== 'squadTag') return;
                        onChange({
                          ...block,
                          trigger: {
                            kind: 'squadTag',
                            tag: e.target.value,
                          },
                        });
                      }}
                      className="font-mono-num min-h-[44px] sm:min-h-[36px] w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                    />
                    <datalist id={`squad-tag-options-${block.id ?? 'new'}`}>
                      {KNOWN_TAGS.map((tag) => (
                        <option key={tag} value={tag} />
                      ))}
                    </datalist>
                  </label>
                )}
              </div>
            </div>

            {/* Agent / Action / Tag Filter Drawer */}
            <div className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)]">
              <button
                type="button"
                aria-expanded={filterDrawerOpen}
                onClick={() => setFilterDrawerOpen((prev) => !prev)}
                className="flex min-h-[40px] w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>
                  Agent &amp; Action Filters{' '}
                  {hasAnyFilterCriteria(block.filter) ? '(Active)' : '(Optional)'}
                </span>
                <span>{filterDrawerOpen ? '▴' : '▾'}</span>
              </button>

              {filterDrawerOpen && (
                <EffectFilterEditor
                  filter={block.filter}
                  readOnly={readOnly}
                  onUpdateFilter={updateFilter}
                />
              )}
            </div>
          </div>
        )}

        {block.type === 'formula' && (
          <FormulaChipBar
            value={block.expression}
            scope={formulaScope}
            onLintFormula={onLintFormula}
            symbolDocs={symbolDocs}
            readOnly={readOnly}
            onChange={(nextExpr) =>
              onChange({
                ...block,
                expression: nextExpr,
              })
            }
          />
        )}

        {/* Tier 2: Compiled Math Preview Panel */}
        {isCompiledOpen && compiledPreview && (
          <div
            data-testid="compiled-math-panel"
            className="space-y-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-display font-bold tracking-wider text-[var(--accent-primary-text)]">
                Compiled Math
              </span>
              <span className="text-[var(--text-secondary)]">
                {compiledPreview.summary}
              </span>
            </div>
            <pre className="font-mono-num overflow-x-auto whitespace-pre-wrap break-words rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
              {compiledPreview.compiledFormula}
            </pre>
            {compiledPreview.diagnostics.length > 0 && (
              <div className="space-y-1">
                {compiledPreview.diagnostics.map((d, i) => (
                  <div
                    key={`${d.code}-${i}`}
                    className={`font-mono-num text-xs ${
                      d.severity === 'error'
                        ? 'text-[var(--status-danger)]'
                        : d.severity === 'warning'
                          ? 'text-[var(--status-warning)]'
                          : 'text-[var(--status-info)]'
                    }`}
                  >
                    [{d.severity.toUpperCase()}] {d.code}: {d.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
