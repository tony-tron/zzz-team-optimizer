import type { ReactNode } from 'react';

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  ariaLabel: string;
  className?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  size = 'md',
  fullWidth = false,
  ariaLabel,
  className = '',
}: SegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={[
        'inline-flex max-w-full items-center rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-1 gap-1',
        fullWidth ? 'w-full' : 'w-fit',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {options.map((opt) => {
        const checked = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={checked}
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
            className={[
              'st-touch-adaptive inline-flex items-center justify-center gap-1.5 rounded-sm font-medium transition-colors whitespace-nowrap select-none',
              'disabled:opacity-45 disabled:pointer-events-none',
              size === 'sm' ? 'min-h-[32px] px-2.5 py-1 text-xs' : 'min-h-[36px] px-3 py-1.5 text-xs',
              fullWidth ? 'flex-1' : '',
              checked
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
