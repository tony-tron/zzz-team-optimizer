import {
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import type {
  FormulaScope,
  FormulaSymbolDoc,
  LintDiagnostic,
} from '@/types';
import {
  DEFAULT_FORMULA_SYMBOL_DOCS,
  FORMULA_CHIP_CATEGORIES,
  applyDiagnosticSuggestion,
  buildFormulaChipCatalog,
  filterAutocompleteChips,
  getIdentifierPrefixAtCursor,
  insertFormulaChip,
  lintFormulaFallback,
  replaceIdentifierAtCursor,
  tokenizeFormula,
  type FormulaChipCategory,
  type FormulaChipEntry,
  type FormulaTokenKind,
} from './formulaHelpers';

export interface FormulaChipBarProps {
  value: string;
  onChange: (nextValue: string) => void;
  scope?: FormulaScope;
  onLintFormula?: (expression: string, scope: FormulaScope) => LintDiagnostic[];
  symbolDocs?: readonly FormulaSymbolDoc[];
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  id?: string;
  className?: string;
  autoFocus?: boolean;
  showChipPalette?: boolean;
}

const TOKEN_COLOR_CLASS: Record<FormulaTokenKind, string> = {
  whitespace: '',
  number: 'text-[var(--attr-physical)]',
  string: 'text-[var(--attr-wind)]',
  function: 'text-[var(--status-info)] font-semibold',
  identifier: 'text-[var(--accent-primary-text)]',
  operator: 'text-[var(--accent-secondary)] font-semibold',
  paren: 'text-[var(--text-secondary)]',
  unknown: 'text-[var(--status-danger)] font-bold',
};

const QUICK_OPERATORS: readonly { label: string; snippet: string; title: string }[] = [
  { label: '+', snippet: ' + ', title: 'Add' },
  { label: '-', snippet: ' - ', title: 'Subtract' },
  { label: '*', snippet: ' * ', title: 'Multiply' },
  { label: '/', snippet: ' / ', title: 'Divide' },
  { label: '(', snippet: '(', title: 'Open parenthesis' },
  { label: ')', snippet: ')', title: 'Close parenthesis' },
  { label: '>=', snippet: ' >= ', title: 'Greater or equal' },
  { label: '? :', snippet: ' ?  : ', title: 'Ternary conditional' },
];

export function FormulaChipBar({
  value,
  onChange,
  scope = 'team',
  onLintFormula,
  symbolDocs = DEFAULT_FORMULA_SYMBOL_DOCS,
  label,
  placeholder = "Type expression or tap chips below — e.g. TotalAnomalyDamage * 0.25 + PerChar('atkBenefit * 0.5')",
  disabled = false,
  readOnly = false,
  id,
  className = '',
  autoFocus = false,
  showChipPalette: initialShowPalette = true,
}: FormulaChipBarProps) {
  const generatedId = useId();
  const inputId = id ?? `formula-input-${generatedId}`;
  const listboxId = `formula-autocomplete-${generatedId}`;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);

  const [cursorPos, setCursorPos] = useState<number>(value.length);
  const [selectionRange, setSelectionRange] = useState<{ start: number; end: number }>({
    start: value.length,
    end: value.length,
  });
  const [paletteOpen, setPaletteOpen] = useState<boolean>(initialShowPalette);
  const [activeCategory, setActiveCategory] = useState<'All' | FormulaChipCategory>('All');
  const [chipSearch, setChipSearch] = useState<string>('');
  const [autocompleteDismissed, setAutocompleteDismissed] = useState<boolean>(false);
  const [activeAutocompleteIdx, setActiveAutocompleteIdx] = useState<number>(0);
  const [inspectedDoc, setInspectedDoc] = useState<FormulaSymbolDoc | null>(null);
  const [undoStack, setUndoStack] = useState<Array<{ value: string; cursor: number }>>([]);
  const [redoStack, setRedoStack] = useState<Array<{ value: string; cursor: number }>>([]);

  const isLocked = disabled || readOnly;

  const chipCatalog = useMemo(
    () => buildFormulaChipCatalog(symbolDocs, scope),
    [symbolDocs, scope]
  );

  const tokens = useMemo(() => tokenizeFormula(value), [value]);

  const diagnostics = useMemo(() => {
    if (onLintFormula) {
      return onLintFormula(value, scope);
    }
    return lintFormulaFallback(value, scope, symbolDocs);
  }, [onLintFormula, value, scope, symbolDocs]);

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;

  // Autocomplete based on identifier prefix right before caret
  const activePrefix = useMemo(
    () => getIdentifierPrefixAtCursor(value, cursorPos),
    [value, cursorPos]
  );

  const autocompleteItems = useMemo(() => {
    if (autocompleteDismissed || !activePrefix || isLocked) return [];
    const matches = filterAutocompleteChips(chipCatalog, activePrefix.prefix, scope, 10);
    // Hide exact complete match if it's the only item
    if (
      matches.length === 1 &&
      matches[0]?.doc.name === activePrefix.prefix
    ) {
      return [];
    }
    return matches;
  }, [autocompleteDismissed, activePrefix, chipCatalog, scope, isLocked]);

  const filteredPaletteChips = useMemo(() => {
    const q = chipSearch.trim().toLowerCase();
    return chipCatalog.filter((entry) => {
      if (activeCategory !== 'All' && entry.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        entry.doc.name.toLowerCase().includes(q) ||
        entry.pillLabel.toLowerCase().includes(q) ||
        entry.doc.description.toLowerCase().includes(q)
      );
    });
  }, [chipCatalog, activeCategory, chipSearch]);

  const syncSelectionFromTextarea = () => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? start;
    setCursorPos(start);
    setSelectionRange({ start, end });
  };

  const restoreCaret = (nextCursor: number) => {
    setCursorPos(nextCursor);
    setSelectionRange({ start: nextCursor, end: nextCursor });
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(nextCursor, nextCursor);
        }
      });
    }
  };

  const commitChange = (nextValue: string) => {
    if (nextValue === value) return;
    setUndoStack((prev) => {
      const next = [...prev, { value, cursor: selectionRange.start }];
      return next.length > 100 ? next.slice(next.length - 100) : next;
    });
    setRedoStack([]);
    onChange(nextValue);
  };

  const handleUndo = () => {
    if (isLocked || undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    if (!previous) return;
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, { value, cursor: cursorPos }]);
    onChange(previous.value);
    setAutocompleteDismissed(true);
    restoreCaret(Math.min(previous.cursor, previous.value.length));
  };

  const handleRedo = () => {
    if (isLocked || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, { value, cursor: cursorPos }]);
    onChange(next.value);
    setAutocompleteDismissed(true);
    restoreCaret(Math.min(next.cursor, next.value.length));
  };

  const handleChipClick = (entry: FormulaChipEntry) => {
    if (isLocked) return;
    const result = insertFormulaChip(
      value,
      selectionRange.start,
      selectionRange.end,
      entry.insertText,
      entry.cursorOffset
    );
    commitChange(result.nextValue);
    setInspectedDoc(entry.doc);
    setAutocompleteDismissed(true);
    restoreCaret(result.nextCursor);
  };

  const handleOperatorClick = (snippet: string) => {
    if (isLocked) return;
    const start = selectionRange.start;
    const end = selectionRange.end;
    const nextValue = `${value.slice(0, start)}${snippet}${value.slice(end)}`;
    const nextCursor =
      snippet === ' ?  : ' ? start + 3 : start + snippet.length;
    commitChange(nextValue);
    setAutocompleteDismissed(true);
    restoreCaret(nextCursor);
  };

  const handleAutocompleteSelect = (entry: FormulaChipEntry) => {
    if (isLocked) return;
    const result = replaceIdentifierAtCursor(
      value,
      cursorPos,
      entry.insertText,
      entry.cursorOffset
    );
    commitChange(result.nextValue);
    setInspectedDoc(entry.doc);
    setAutocompleteDismissed(true);
    setActiveAutocompleteIdx(0);
    restoreCaret(result.nextCursor);
  };

  const handleTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      const lower = e.key.toLowerCase();
      if (lower === 'z' && !e.shiftKey) {
        if (undoStack.length > 0) {
          e.preventDefault();
          handleUndo();
        }
        return;
      }
      if ((lower === 'z' && e.shiftKey) || (lower === 'y' && !e.shiftKey)) {
        if (redoStack.length > 0) {
          e.preventDefault();
          handleRedo();
        }
        return;
      }
    }

    if (autocompleteItems.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveAutocompleteIdx((prev) => (prev + 1) % autocompleteItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveAutocompleteIdx(
        (prev) => (prev - 1 + autocompleteItems.length) % autocompleteItems.length
      );
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      const selected = autocompleteItems[activeAutocompleteIdx] ?? autocompleteItems[0];
      if (selected) {
        e.preventDefault();
        handleAutocompleteSelect(selected);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setAutocompleteDismissed(true);
    }
  };

  const handleApplyFix = (diagnostic: LintDiagnostic) => {
    if (isLocked || !diagnostic.suggestion) return;
    const fixed = applyDiagnosticSuggestion(value, diagnostic);
    commitChange(fixed);
    restoreCaret(fixed.length);
  };

  const getTokenDiagnosticSeverity = (
    start: number,
    end: number
  ): 'error' | 'warning' | null => {
    let found: 'error' | 'warning' | null = null;
    for (const d of diagnostics) {
      if (d.start < end && d.end > start) {
        if (d.severity === 'error') return 'error';
        if (d.severity === 'warning') found = 'warning';
      }
    }
    return found;
  };

  return (
    <div
      className={`space-y-2.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 ${className}`}
      data-testid="formula-chip-bar"
    >
      {/* Top Bar: Label, Scope Badge, Lint Status, Toggle Chips */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {label ? (
            <label
              htmlFor={inputId}
              className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]"
            >
              {label}
            </label>
          ) : (
            <span className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
              Formula Expression
            </span>
          )}
          <span
            className="font-mono-num rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs text-[var(--text-secondary)]"
            title="Evaluation scope for identifiers"
          >
            scope: {scope}
          </span>
          {value.trim().length > 0 && (
            <span
              className={`font-mono-num rounded px-2 py-0.5 text-xs font-semibold ${
                errorCount > 0
                  ? 'bg-[rgba(239,68,68,0.16)] text-[var(--status-danger)]'
                  : warningCount > 0
                    ? 'bg-[rgba(245,158,11,0.16)] text-[var(--status-warning)]'
                    : 'bg-[rgba(34,197,94,0.14)] text-[var(--status-success)]'
              }`}
            >
              {errorCount > 0
                ? `${errorCount} error${errorCount === 1 ? '' : 's'}`
                : warningCount > 0
                  ? `${warningCount} warning${warningCount === 1 ? '' : 's'}`
                  : 'Valid'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {!isLocked && (
            <>
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Undo (Ctrl+Z)"
                aria-label="Undo formula edit"
                className="min-h-[36px] rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                ↶ Undo
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redo (Ctrl+Shift+Z)"
                aria-label="Redo formula edit"
                className="min-h-[36px] rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                ↷
              </button>
            </>
          )}
          {!isLocked && value.length > 0 && (
            <button
              type="button"
              onClick={() => {
                commitChange('');
                restoreCaret(0);
              }}
              className="min-h-[36px] rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            aria-expanded={paletteOpen}
            onClick={() => setPaletteOpen((prev) => !prev)}
            className={`min-h-[36px] rounded border px-2.5 text-xs font-semibold transition-colors ${
              paletteOpen
                ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {paletteOpen ? 'Hide Chips' : 'Show Chips'}
          </button>
        </div>
      </div>

      {/* Token-Highlighted Input + Live Autocomplete */}
      <div className="relative">
        <div
          className={`relative min-h-[68px] overflow-hidden rounded border bg-[var(--bg-canvas)] transition-colors focus-within:border-[var(--border-active)] ${
            errorCount > 0
              ? 'border-[var(--status-danger)]'
              : warningCount > 0
                ? 'border-[var(--status-warning)]'
                : 'border-[var(--border-strong)]'
          }`}
        >
          {/* Highlighted Token Backdrop */}
          <div
            ref={backdropRef}
            aria-hidden="true"
            className="font-mono-num pointer-events-none min-h-[68px] w-full whitespace-pre-wrap break-words px-3 py-2.5 text-sm leading-relaxed"
          >
            {value.length === 0 ? (
              <span className="text-[var(--text-muted)]">{placeholder}</span>
            ) : (
              tokens.map((tok) => {
                const sev = getTokenDiagnosticSeverity(tok.start, tok.end);
                const underlineClass =
                  sev === 'error'
                    ? 'underline decoration-wavy decoration-[var(--status-danger)] underline-offset-4'
                    : sev === 'warning'
                      ? 'underline decoration-wavy decoration-[var(--status-warning)] underline-offset-4'
                      : '';
                return (
                  <span
                    key={`${tok.start}-${tok.end}`}
                    data-token-kind={tok.kind}
                    className={`${TOKEN_COLOR_CLASS[tok.kind]} ${underlineClass}`}
                  >
                    {tok.text}
                  </span>
                );
              })
            )}
            {value.endsWith('\n') ? '\u200b' : null}
          </div>

          {/* Interactive Transparent Textarea Overlay */}
          <textarea
            ref={textareaRef}
            id={inputId}
            value={value}
            disabled={disabled}
            readOnly={readOnly}
            autoFocus={autoFocus}
            rows={Math.min(6, Math.max(2, Math.ceil((value.length + 1) / 56)))}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={autocompleteItems.length > 0}
            aria-controls={autocompleteItems.length > 0 ? listboxId : undefined}
            aria-label={label ?? 'Formula expression'}
            onChange={(e) => {
              const nextVal = e.target.value;
              const nextPos = e.target.selectionStart ?? nextVal.length;
              commitChange(nextVal);
              setCursorPos(nextPos);
              setSelectionRange({
                start: nextPos,
                end: e.target.selectionEnd ?? nextPos,
              });
              setAutocompleteDismissed(false);
              setActiveAutocompleteIdx(0);
            }}
            onClick={syncSelectionFromTextarea}
            onKeyUp={syncSelectionFromTextarea}
            onSelect={syncSelectionFromTextarea}
            onKeyDown={handleTextareaKeyDown}
            onScroll={(e) => {
              if (backdropRef.current) {
                backdropRef.current.scrollTop = e.currentTarget.scrollTop;
              }
            }}
            className="font-mono-num absolute inset-0 h-full w-full resize-none border-0 bg-transparent px-3 py-2.5 text-sm leading-relaxed text-transparent caret-[var(--text-primary)] selection:bg-[var(--accent-primary-soft)] focus:outline-none disabled:cursor-not-allowed"
          />
        </div>

        {/* Autocomplete Dropdown */}
        {autocompleteItems.length > 0 && (
          <div
            id={listboxId}
            role="listbox"
            aria-label="Formula symbol suggestions"
            className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-lg"
          >
            {autocompleteItems.map((entry, idx) => {
              const active = idx === activeAutocompleteIdx;
              return (
                <button
                  key={`${entry.doc.scope}-${entry.doc.name}`}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => {
                    setActiveAutocompleteIdx(idx);
                    setInspectedDoc(entry.doc);
                  }}
                  onClick={() => handleAutocompleteSelect(entry)}
                  className={`flex min-h-[44px] w-full items-start justify-between gap-3 border-b border-[var(--border-default)] px-3 py-2 text-left last:border-b-0 ${
                    active
                      ? 'bg-[var(--accent-primary-soft)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num text-xs font-semibold text-[var(--accent-primary-text)]">
                        {entry.doc.signature ?? entry.doc.name}
                      </span>
                      <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-xs text-[var(--text-muted)]">
                        {entry.doc.kind}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                      {entry.doc.description}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-[var(--text-muted)]">
                    {entry.category}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Real-Time Lint Diagnostics & 1-Click Suggestion Fixes */}
      {diagnostics.length > 0 && (
        <div
          className="space-y-1.5"
          role="region"
          aria-label="Formula diagnostics"
        >
          {diagnostics.map((diag, idx) => {
            const isError = diag.severity === 'error';
            const isWarning = diag.severity === 'warning';
            return (
              <div
                key={`${diag.code}-${diag.start}-${diag.end}-${idx}`}
                data-diagnostic-code={diag.code}
                data-diagnostic-severity={diag.severity}
                className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-2 text-xs ${
                  isError
                    ? 'border-[var(--status-danger)] bg-[rgba(239,68,68,0.1)] text-[var(--text-primary)]'
                    : isWarning
                      ? 'border-[var(--status-warning)] bg-[rgba(245,158,11,0.1)] text-[var(--text-primary)]'
                      : 'border-[var(--status-info)] bg-[rgba(56,189,248,0.1)] text-[var(--text-primary)]'
                }`}
              >
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <span
                    className={`font-mono-num rounded px-1.5 py-0.5 text-xs font-bold uppercase ${
                      isError
                        ? 'bg-[var(--status-danger)] text-white'
                        : isWarning
                          ? 'bg-[var(--status-warning)] text-[#111319]'
                          : 'bg-[var(--status-info)] text-[#0B0C10]'
                    }`}
                  >
                    {diag.severity}
                  </span>
                  <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                    {diag.code}
                  </span>
                  <span className="text-xs">{diag.message}</span>
                </div>

                {diag.suggestion && !isLocked && (
                  <button
                    type="button"
                    onClick={() => handleApplyFix(diag)}
                    className="font-mono-num inline-flex min-h-[44px] sm:min-h-[34px] shrink-0 items-center gap-1.5 rounded border border-[var(--accent-primary-text)] bg-[var(--accent-primary-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent-primary-text)] transition-colors hover:bg-[var(--accent-primary)] hover:text-[var(--accent-primary-ink)]"
                  >
                    <span>Apply Fix:</span>
                    <span>{diag.suggestion}</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Insertable Variable & Function Chip Palette */}
      {paletteOpen && !isLocked && (
        <div className="space-y-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5">
          {/* Quick Operators + Search Filter */}
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Quick operators">
              {QUICK_OPERATORS.map((op) => (
                <button
                  key={op.label}
                  type="button"
                  title={op.title}
                  onClick={() => handleOperatorClick(op.snippet)}
                  className="font-mono-num min-h-[44px] sm:min-h-[32px] min-w-[40px] sm:min-w-[32px] rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 text-xs font-semibold text-[var(--accent-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                >
                  {op.label}
                </button>
              ))}
            </div>

            <div className="relative flex-1 lg:max-w-xs">
              <input
                type="search"
                value={chipSearch}
                onChange={(e) => setChipSearch(e.target.value)}
                placeholder="Search chips (e.g. Stun, Anomaly, PerChar)..."
                aria-label="Filter formula chips"
                className="min-h-[44px] sm:min-h-[34px] w-full rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
              />
            </div>
          </div>

          {/* Category Filter Tabs */}
          <div
            className="flex flex-wrap gap-1.5"
            role="tablist"
            aria-label="Formula symbol categories"
          >
            {(['All', ...FORMULA_CHIP_CATEGORIES] as const).map((cat) => {
              const active = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveCategory(cat)}
                  className={`min-h-[40px] sm:min-h-[30px] rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                      : 'border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          {/* Scrollable Chip Pills */}
          <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto pr-1">
            {filteredPaletteChips.length === 0 ? (
              <p className="py-2 text-xs text-[var(--text-muted)]">
                No matching symbols in {scope} scope.
              </p>
            ) : (
              filteredPaletteChips.map((entry) => {
                const isInspected = inspectedDoc?.name === entry.doc.name;
                return (
                  <div
                    key={`${entry.doc.scope}-${entry.doc.name}`}
                    className={`inline-flex items-stretch overflow-hidden rounded border transition-colors ${
                      isInspected
                        ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)]'
                    }`}
                    onMouseEnter={() => setInspectedDoc(entry.doc)}
                  >
                    <button
                      type="button"
                      onClick={() => handleChipClick(entry)}
                      onFocus={() => setInspectedDoc(entry.doc)}
                      className="font-mono-num min-h-[44px] sm:min-h-[32px] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary-text)]"
                    >
                      <span
                        className={
                          entry.doc.kind === 'function'
                            ? 'text-[var(--status-info)]'
                            : 'text-[var(--accent-primary-text)]'
                        }
                      >
                        {entry.pillLabel}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Docs for ${entry.doc.name}`}
                      title={`Inspect ${entry.doc.name}`}
                      onClick={() =>
                        setInspectedDoc((prev) =>
                          prev?.name === entry.doc.name ? null : entry.doc
                        )
                      }
                      className="min-h-[44px] sm:min-h-[32px] border-l border-[var(--border-default)] px-2 text-xs font-semibold text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    >
                      ?
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Hover / Tap Parameter Docs Inspector */}
          {inspectedDoc && (
            <div
              className="flex flex-wrap items-start justify-between gap-2 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2.5 text-xs"
              data-testid="formula-symbol-docs"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono-num font-bold text-[var(--status-info)]">
                    {inspectedDoc.signature ?? inspectedDoc.name}
                  </span>
                  <span className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)]">
                    {inspectedDoc.kind} · {inspectedDoc.scope}
                  </span>
                </div>
                <p className="text-[var(--text-secondary)]">{inspectedDoc.description}</p>
                {inspectedDoc.example && (
                  <p className="font-mono-num text-[var(--text-muted)]">
                    Example: <code className="text-[var(--text-primary)]">{inspectedDoc.example}</code>
                  </p>
                )}
              </div>

              {inspectedDoc.example && (
                <button
                  type="button"
                  onClick={() => {
                    const res = insertFormulaChip(
                      value,
                      selectionRange.start,
                      selectionRange.end,
                      inspectedDoc.example!,
                      inspectedDoc.example!.length
                    );
                    onChange(res.nextValue);
                    restoreCaret(res.nextCursor);
                  }}
                  className="min-h-[36px] shrink-0 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--accent-primary-text)] hover:border-[var(--border-active)]"
                >
                  Insert Example
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
