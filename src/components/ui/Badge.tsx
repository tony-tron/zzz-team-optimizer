import type { HTMLAttributes, ReactNode } from 'react';

export type BadgeVariant =
  | 'default'
  | 'accent'
  | 'secondary'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'outline';

export type BadgeSize = 'sm' | 'md';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  size?: BadgeSize;
  chamfered?: boolean;
  mono?: boolean;
  dot?: boolean;
  icon?: ReactNode;
}

const BADGE_VARIANT_CLASSES: Record<BadgeVariant, string> = {
  default:
    'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-default)]',
  accent:
    'bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)] border-[color-mix(in_srgb,var(--border-active)_45%,transparent)]',
  secondary:
    'bg-[var(--accent-secondary-soft)] text-[var(--accent-secondary)] border-[color-mix(in_srgb,var(--accent-secondary)_42%,transparent)]',
  success:
    'bg-[color-mix(in_srgb,var(--status-success)_14%,transparent)] text-[var(--status-success)] border-[color-mix(in_srgb,var(--status-success)_40%,transparent)]',
  warning:
    'bg-[color-mix(in_srgb,var(--status-warning)_14%,transparent)] text-[var(--status-warning)] border-[color-mix(in_srgb,var(--status-warning)_42%,transparent)]',
  danger:
    'bg-[color-mix(in_srgb,var(--status-danger)_14%,transparent)] text-[var(--status-danger)] border-[color-mix(in_srgb,var(--status-danger)_42%,transparent)]',
  info:
    'bg-[color-mix(in_srgb,var(--status-info)_14%,transparent)] text-[var(--status-info)] border-[color-mix(in_srgb,var(--status-info)_42%,transparent)]',
  outline:
    'bg-transparent text-[var(--text-primary)] border-[var(--border-strong)]',
};

const BADGE_SIZE_CLASSES: Record<BadgeSize, string> = {
  sm: 'px-2 py-0.5 text-xs gap-1',
  md: 'px-2.5 py-1 text-xs gap-1.5',
};

export function Badge({
  variant = 'default',
  size = 'sm',
  chamfered = false,
  mono = false,
  dot = false,
  icon,
  className = '',
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={[
        'inline-flex items-center rounded-sm border font-medium leading-tight whitespace-nowrap',
        BADGE_VARIANT_CLASSES[variant],
        BADGE_SIZE_CLASSES[size],
        chamfered ? 'chamfer-sm' : '',
        mono ? 'font-mono-num' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-current"
        />
      ) : null}
      {icon}
      {children}
    </span>
  );
}
