import { useState, type ReactNode } from 'react';
import type {
  CompiledEffectPreview,
  EffectBlock,
  FormulaScope,
  FormulaSymbolDoc,
  LintDiagnostic,
} from '@/types';
import { EffectBlockCard } from './EffectBlockCard';
import { createEffectBlockByType, reorderEffectBlocks } from './effectHelpers';

export interface EffectBlockListEditorProps {
  blocks: readonly EffectBlock[];
  onChange: (nextBlocks: EffectBlock[]) => void;
  title?: string;
  emptyMessage?: string;
  formulaScope?: FormulaScope;
  onLintFormula?: (expression: string, scope: FormulaScope) => LintDiagnostic[];
  onPreviewBlock?: (block: EffectBlock) => CompiledEffectPreview;
  symbolDocs?: readonly FormulaSymbolDoc[];
  allowedTypes?: readonly EffectBlock['type'][];
  allowSelfScope?: boolean;
  readOnly?: boolean;
  showCompiledMathToggle?: boolean;
  defaultCompiledMath?: boolean;
  headerActions?: ReactNode;
  className?: string;
}

const ADD_MENU_META: Record<
  EffectBlock['type'],
  { title: string; subtitle: string; badge: string }
> = {
  statEffect: {
    title: 'Stat Buff',
    subtitle: 'Structured scope, filter, trigger & in-game amount',
    badge: 'Tier 1',
  },
  formula: {
    title: 'Formula Expression',
    subtitle: 'Free-form expression with chips, autocomplete & lint',
    badge: 'Tier 2',
  },
  elementMod: {
    title: 'Element Weak / Resist',
    subtitle: '7-Attribute boss weakness & resistance pills',
    badge: 'Elements',
  },
  flat: {
    title: 'Flat Score Delta',
    subtitle: 'Direct scalar team strength adjustment',
    badge: 'Scalar',
  },
};

export function EffectBlockListEditor({
  blocks,
  onChange,
  title = 'Effect Blocks',
  emptyMessage = 'No effect blocks configured yet. Use "Add Effect" to create a Stat Buff, Formula, Element Modifier, or Flat Score block.',
  formulaScope = 'team',
  onLintFormula,
  onPreviewBlock,
  symbolDocs,
  allowedTypes = ['statEffect', 'formula', 'elementMod', 'flat'],
  allowSelfScope = false,
  readOnly = false,
  showCompiledMathToggle = true,
  defaultCompiledMath = false,
  headerActions,
  className = '',
}: EffectBlockListEditorProps) {
  const [addMenuOpen, setAddMenuOpen] = useState<boolean>(false);
  const [globalCompiledMath, setGlobalCompiledMath] =
    useState<boolean>(defaultCompiledMath);
  const [perCardCompiledOverrides, setPerCardCompiledOverrides] = useState<
    Record<string, boolean>
  >({});

  const activeCount = blocks.filter((b) => b.enabled !== false).length;

  const getBlockKey = (block: EffectBlock, idx: number): string =>
    block.id ?? `idx-${idx}`;

  const handleToggleAllCompiledMath = () => {
    const next = !globalCompiledMath;
    setGlobalCompiledMath(next);
    setPerCardCompiledOverrides({});
  };

  const handleAddBlock = (type: EffectBlock['type']) => {
    if (readOnly) return;
    setAddMenuOpen(false);
    onChange([...blocks, createEffectBlockByType(type)]);
  };

  const handleUpdateAt = (index: number, nextBlock: EffectBlock) => {
    if (readOnly) return;
    const next = [...blocks];
    next[index] = nextBlock;
    onChange(next);
  };

  const handleDeleteAt = (index: number) => {
    if (readOnly) return;
    onChange(blocks.filter((_, idx) => idx !== index));
  };

  const handleMove = (fromIndex: number, toIndex: number) => {
    if (readOnly) return;
    onChange(reorderEffectBlocks(blocks, fromIndex, toIndex));
  };

  return (
    <section
      data-testid="effect-block-list-editor"
      className={`@container min-w-0 space-y-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 shadow-[var(--shadow-card)] ${className}`}
    >
      {/* Editor Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-default)] pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
            {title}
          </h3>
          <span className="font-mono-num rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs text-[var(--text-secondary)]">
            {activeCount}/{blocks.length} active
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {headerActions}

          {showCompiledMathToggle && (
            <button
              type="button"
              aria-pressed={globalCompiledMath}
              onClick={handleToggleAllCompiledMath}
              className={`min-h-[44px] sm:min-h-[34px] rounded border px-3 text-xs font-semibold transition-colors ${
                globalCompiledMath
                  ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              Compiled Math
            </button>
          )}

          {!readOnly && allowedTypes.length > 0 && (
            <button
              type="button"
              aria-expanded={addMenuOpen}
              aria-haspopup="menu"
              onClick={() => setAddMenuOpen((prev) => !prev)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setAddMenuOpen(false);
              }}
              className="chamfer-sm min-h-[44px] sm:min-h-[34px] bg-[var(--accent-primary)] px-3.5 text-xs font-bold text-[var(--accent-primary-ink)] transition-opacity hover:opacity-90"
            >
              {addMenuOpen ? '× Close Picker' : '+ Add Effect ▾'}
            </button>
          )}
        </div>
      </div>

      {/* Inline Collapsible Add Effect Tray (never clipped by ancestor overflow-hidden or off-screen on mobile) */}
      {!readOnly && allowedTypes.length > 0 && addMenuOpen && (
        <div
          role="menu"
          aria-label="Add new effect block"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setAddMenuOpen(false);
          }}
          className="grid grid-cols-1 gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2 shadow-[var(--shadow-card)] @[480px]:grid-cols-2"
        >
          {allowedTypes.map((type) => {
            const meta = ADD_MENU_META[type];
            return (
              <button
                key={type}
                type="button"
                role="menuitem"
                onClick={() => handleAddBlock(type)}
                className="flex min-h-[48px] w-full items-start justify-between gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-left transition-colors hover:border-[var(--border-active)] hover:bg-[var(--accent-primary-soft)]"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    {meta.title}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    {meta.subtitle}
                  </div>
                </div>
                <span className="shrink-0 rounded border border-[var(--border-default)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs font-medium text-[var(--accent-primary-text)]">
                  {meta.badge}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Effect Block Cards */}
      {blocks.length === 0 ? (
        <div className="rounded-md border border-dashed border-[var(--border-default)] bg-[var(--bg-subtle)] p-5 text-center text-xs text-[var(--text-secondary)]">
          {emptyMessage}
        </div>
      ) : (
        <div className="space-y-3">
          {blocks.map((block, index) => {
            const key = getBlockKey(block, index);
            const compiledValue =
              perCardCompiledOverrides[key] ?? globalCompiledMath;
            return (
              <EffectBlockCard
                key={key}
                index={index}
                block={block}
                formulaScope={formulaScope}
                onLintFormula={onLintFormula}
                onPreviewBlock={onPreviewBlock}
                symbolDocs={symbolDocs}
                allowedTypes={allowedTypes}
                allowSelfScope={allowSelfScope}
                readOnly={readOnly}
                showCompiledMath={compiledValue}
                onToggleCompiledMath={(next) =>
                  setPerCardCompiledOverrides((prev) => ({
                    ...prev,
                    [key]: next,
                  }))
                }
                canMoveUp={index > 0}
                canMoveDown={index < blocks.length - 1}
                onMoveUp={() => handleMove(index, index - 1)}
                onMoveDown={() => handleMove(index, index + 1)}
                onChange={(nextBlock) => handleUpdateAt(index, nextBlock)}
                onDelete={() => handleDeleteAt(index)}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
