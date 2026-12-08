import type { HTMLAttributes, ReactNode } from 'react';

export type CardVariant = 'default' | 'elevated' | 'subtle' | 'interactive';
export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  padding?: CardPadding;
  active?: boolean;
  chamfered?: boolean;
  hazardAccent?: boolean;
}

const CARD_VARIANT_CLASSES: Record<CardVariant, string> = {
  default: 'bg-[var(--bg-surface)] border-[var(--border-default)] shadow-[var(--shadow-card)]',
  elevated: 'bg-[var(--bg-elevated)] border-[var(--border-strong)] shadow-[var(--shadow-card)]',
  subtle: 'bg-[var(--bg-subtle)] border-[var(--border-default)]',
  interactive:
    'bg-[var(--bg-surface)] border-[var(--border-default)] shadow-[var(--shadow-card)] hover:border-[var(--border-active)] hover:bg-[var(--bg-elevated)] transition-colors',
};

const CARD_PADDING_CLASSES: Record<CardPadding, string> = {
  none: '',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-5',
};

export function Card({
  variant = 'default',
  padding = 'md',
  active = false,
  chamfered = false,
  hazardAccent = false,
  className = '',
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={[
        'relative min-w-0 rounded-sm border',
        CARD_VARIANT_CLASSES[variant],
        active
          ? 'border-[var(--border-active)] ring-1 ring-[color-mix(in_srgb,var(--border-active)_45%,transparent)]'
          : '',
        chamfered ? 'chamfer-md' : '',
        hazardAccent ? 'overflow-hidden' : '',
        CARD_PADDING_CLASSES[padding],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {hazardAccent ? (
        <div
          className="hazard-bar absolute inset-x-0 top-0 h-1 rounded-t-sm"
          aria-hidden="true"
        />
      ) : null}
      {children}
    </div>
  );
}

export interface CardHeaderProps extends HTMLAttributes<HTMLDivElement> {
  actions?: ReactNode;
}

export function CardHeader({
  actions,
  className = '',
  children,
  ...rest
}: CardHeaderProps) {
  return (
    <div
      className={`flex flex-wrap items-start justify-between gap-2 ${className}`.trim()}
      {...rest}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function CardTitle({
  className = '',
  children,
  ...rest
}: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={`font-display text-sm font-bold tracking-wide text-[var(--text-primary)] ${className}`.trim()}
      {...rest}
    >
      {children}
    </h3>
  );
}

export function CardContent({
  className = '',
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`min-w-0 ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
}

export function CardFooter({
  className = '',
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3 ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}
