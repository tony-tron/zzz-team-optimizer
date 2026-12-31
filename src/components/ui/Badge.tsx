import { useRef, type HTMLAttributes, type ReactNode } from 'react';
import { InfoIcon } from '@/icons';
import {
  FloatingTooltipPopover,
  useFloatingTooltip,
} from './TooltipPopover';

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

export interface BadgeProps extends HTMLAttributes<HTMLElement> {
  variant?: BadgeVariant;
  size?: BadgeSize;
  chamfered?: boolean;
  mono?: boolean;
  dot?: boolean;
  icon?: ReactNode;
  /** Set false when rendering inside an outer <button> to avoid nested buttons. */
  interactiveTooltip?: boolean;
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
  interactiveTooltip = true,
  title,
  onClick,
  className = '',
  children,
  ...rest
}: BadgeProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const tooltipText = typeof title === 'string' ? title.trim() : '';
  const isTappableTooltip = interactiveTooltip && tooltipText.length > 0;
  const { open, toggle, tooltipId, popoverRef, position } = useFloatingTooltip(
    triggerRef,
    isTappableTooltip
  );

  const sharedClasses = [
    'inline-flex items-center rounded-sm border font-medium leading-tight whitespace-nowrap',
    BADGE_VARIANT_CLASSES[variant],
    BADGE_SIZE_CLASSES[size],
    chamfered ? 'chamfer-sm' : '',
    mono ? 'font-mono-num' : '',
    isTappableTooltip
      ? 'cursor-pointer transition-opacity hover:opacity-90 active:opacity-80'
      : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const content = (
    <>
      {dot ? (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-current"
        />
      ) : null}
      {icon}
      {children}
      {isTappableTooltip ? (
        <InfoIcon
          size={11}
          className="shrink-0 opacity-75"
          aria-hidden="true"
        />
      ) : null}
    </>
  );

  if (isTappableTooltip) {
    return (
      <>
        <button
          ref={triggerRef}
          type="button"
          title={tooltipText}
          aria-expanded={open}
          aria-describedby={open ? tooltipId : undefined}
          data-tooltip-trigger="true"
          className={sharedClasses}
          onClick={(e) => {
            toggle(e);
            onClick?.(e);
          }}
          {...rest}
        >
          {content}
        </button>
        <FloatingTooltipPopover
          id={tooltipId}
          open={open}
          text={tooltipText}
          popoverRef={popoverRef}
          position={position}
        />
      </>
    );
  }

  return (
    <span className={sharedClasses} title={title} onClick={onClick} {...rest}>
      {content}
    </span>
  );
}
