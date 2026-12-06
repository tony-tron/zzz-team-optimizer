import type { ReactNode } from 'react';

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  shortLabel?: string;
  icon?: ReactNode;
  badge?: string | number;
  disabled?: boolean;
}

export type TabsVariant = 'underline' | 'pill' | 'street';

export interface TabsProps<T extends string = string> {
  items: readonly TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  variant?: TabsVariant;
  fullWidth?: boolean;
  ariaLabel?: string;
  className?: string;
}

export function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  variant = 'street',
  fullWidth = false,
  ariaLabel = 'Tabs',
  className = '',
}: TabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={[
        'st-scroll-strip items-center gap-1',
        variant === 'underline' ? 'border-b border-[var(--border-default)]' : '',
        variant === 'pill'
          ? 'rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-1'
          : '',
        variant === 'street' ? 'gap-1.5' : '',
        fullWidth ? 'w-full' : 'w-fit max-w-full',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {items.map((item) => {
        const active = item.id === value;
        const baseClasses = [
          'st-touch-adaptive inline-flex shrink-0 items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap select-none',
          'disabled:opacity-45 disabled:pointer-events-none',
          fullWidth ? 'flex-1' : '',
        ];

        let variantClasses = '';
        if (variant === 'underline') {
          variantClasses = active
            ? 'border-b-2 border-[var(--border-active)] text-[var(--accent-primary-text)]'
            : 'border-b-2 border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]';
        } else if (variant === 'pill') {
          variantClasses = active
            ? 'rounded-sm bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] shadow-xs'
            : 'rounded-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]';
        } else {
          variantClasses = active
            ? 'chamfer-sm bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] font-display tracking-wide'
            : 'rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]';
        }

        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            className={[...baseClasses, variantClasses].filter(Boolean).join(' ')}
          >
            {item.icon}
            {item.shortLabel ? (
              <>
                <span className="sm:hidden">{item.shortLabel}</span>
                <span className="hidden sm:inline">{item.label}</span>
              </>
            ) : (
              <span>{item.label}</span>
            )}
            {item.badge !== undefined ? (
              <span
                className={[
                  'font-mono-num rounded-sm px-1.5 py-0.5 text-xs font-bold leading-none',
                  active
                    ? 'bg-black/15 text-current'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
                ].join(' ')}
              >
                {item.badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
