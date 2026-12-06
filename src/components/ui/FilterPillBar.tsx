import type { CSSProperties, ReactNode } from 'react';
import { ResetIcon } from '@/icons';

export interface FilterPillOption<T extends string = string> {
  value: T;
  label: string;
  icon?: ReactNode;
  count?: number;
  accentColorToken?: string;
  accentBgToken?: string;
  accentBorderToken?: string;
  disabled?: boolean;
}

export interface FilterPillBarProps<T extends string = string> {
  options: readonly FilterPillOption<T>[];
  selectedValues: readonly T[];
  onToggle: (value: T) => void;
  onReset?: () => void;
  resetLabel?: string;
  wrap?: boolean;
  ariaLabel?: string;
  className?: string;
}

export function FilterPillBar<T extends string = string>({
  options,
  selectedValues,
  onToggle,
  onReset,
  resetLabel = 'Reset',
  wrap = true,
  ariaLabel = 'Filter options',
  className = '',
}: FilterPillBarProps<T>) {
  const selectedSet = new Set<T>(selectedValues);
  const hasSelection = selectedValues.length > 0;

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={[
        'min-w-0 items-center gap-1.5',
        wrap ? 'flex flex-wrap' : 'st-scroll-strip',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {options.map((opt) => {
        const active = selectedSet.has(opt.value);
        const customStyle: CSSProperties | undefined =
          active && opt.accentColorToken
            ? {
                color: `var(${opt.accentColorToken})`,
                backgroundColor: opt.accentBgToken
                  ? `var(${opt.accentBgToken})`
                  : 'var(--accent-primary-soft)',
                borderColor: opt.accentBorderToken
                  ? `var(${opt.accentBorderToken})`
                  : `var(${opt.accentColorToken})`,
              }
            : undefined;

        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            disabled={opt.disabled}
            onClick={() => onToggle(opt.value)}
            style={customStyle}
            className={[
              'st-touch-adaptive inline-flex shrink-0 items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap select-none',
              'disabled:opacity-45 disabled:pointer-events-none',
              !customStyle && active
                ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)] font-semibold'
                : '',
              !active
                ? 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {opt.count !== undefined ? (
              <span className="font-mono-num rounded-sm bg-[var(--bg-elevated)] px-1 text-xs text-[var(--text-muted)]">
                {opt.count}
              </span>
            ) : null}
          </button>
        );
      })}

      {onReset && hasSelection ? (
        <button
          type="button"
          onClick={onReset}
          className="st-touch-adaptive inline-flex shrink-0 items-center gap-1 rounded-sm border border-transparent px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
        >
          <ResetIcon size={13} />
          <span>{resetLabel}</span>
        </button>
      ) : null}
    </div>
  );
}
