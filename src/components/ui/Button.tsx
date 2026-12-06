import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger'
  | 'accent';

export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  chamfered?: boolean;
  fullWidth?: boolean;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] border border-transparent hover:brightness-95 active:brightness-90 font-semibold',
  accent:
    'bg-[var(--accent-secondary)] text-white border border-transparent hover:brightness-95 active:brightness-90 font-semibold',
  secondary:
    'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-strong)] hover:border-[var(--border-active)] hover:bg-[var(--bg-subtle)] font-medium',
  outline:
    'bg-transparent text-[var(--text-primary)] border border-[var(--border-default)] hover:border-[var(--border-active)] hover:bg-[var(--accent-primary-soft)] font-medium',
  ghost:
    'bg-transparent text-[var(--text-secondary)] border border-transparent hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] font-medium',
  danger:
    'bg-[color-mix(in_srgb,var(--status-danger)_14%,transparent)] text-[var(--status-danger)] border border-[color-mix(in_srgb,var(--status-danger)_45%,transparent)] hover:bg-[color-mix(in_srgb,var(--status-danger)_22%,transparent)] font-medium',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'st-touch-adaptive min-h-[34px] px-3 py-1.5 text-xs gap-1.5',
  md: 'st-touch-adaptive min-h-[40px] px-4 py-2 text-sm gap-2',
  lg: 'min-h-[44px] px-5 py-2.5 text-sm gap-2',
  icon: 'st-touch-adaptive-icon min-h-[38px] min-w-[38px] p-2 text-sm',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  chamfered,
  fullWidth = false,
  loading = false,
  leftIcon,
  rightIcon,
  disabled,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  const isChamfered = chamfered ?? (variant === 'primary' || variant === 'accent');

  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={[
        'inline-flex items-center justify-center rounded-sm transition-all duration-150 select-none',
        'disabled:opacity-50 disabled:pointer-events-none',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        isChamfered ? 'chamfer-sm' : '',
        fullWidth ? 'w-full' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : (
        leftIcon
      )}
      {children}
      {!loading ? rightIcon : null}
    </button>
  );
}
