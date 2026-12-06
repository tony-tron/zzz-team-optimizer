import { SPECIALTY_ICON_DEFS, SpecialtyIcon } from '@/icons';
import type { Specialty } from '@/types';

export interface SpecialtyBadgeProps {
  specialty: Specialty;
  size?: 'sm' | 'md' | 'lg';
  iconOnly?: boolean;
  shortLabel?: boolean;
  selected?: boolean;
  muted?: boolean;
  onClick?: () => void;
  className?: string;
  ariaLabel?: string;
}

const SIZE_CLASSES: Record<NonNullable<SpecialtyBadgeProps['size']>, string> = {
  sm: 'px-2 py-0.5 text-xs gap-1',
  md: 'px-2.5 py-1 text-xs gap-1.5',
  lg: 'px-3 py-1.5 text-sm gap-2',
};

const ICON_SIZES: Record<NonNullable<SpecialtyBadgeProps['size']>, number> = {
  sm: 14,
  md: 16,
  lg: 18,
};

export function SpecialtyBadge({
  specialty,
  size = 'md',
  iconOnly = false,
  shortLabel = false,
  selected = false,
  muted = false,
  onClick,
  className = '',
  ariaLabel,
}: SpecialtyBadgeProps) {
  const def = SPECIALTY_ICON_DEFS[specialty];
  const label = shortLabel ? def.shortCode : specialty;

  const sharedClasses = [
    'inline-flex items-center justify-center rounded-sm border font-medium leading-tight whitespace-nowrap transition-all',
    SIZE_CLASSES[size],
    selected
      ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)] border-[var(--border-active)]'
      : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-strong)]',
    onClick ? 'st-touch-adaptive cursor-pointer hover:border-[var(--border-active)]' : '',
    muted ? 'opacity-60' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const content = (
    <>
      <SpecialtyIcon
        specialty={specialty}
        size={ICON_SIZES[size]}
        className={selected ? 'text-[var(--accent-primary-text)]' : 'text-[var(--text-secondary)]'}
      />
      {!iconOnly ? <span>{label}</span> : null}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={selected}
        aria-label={ariaLabel ?? (iconOnly ? specialty : undefined)}
        title={iconOnly ? `${specialty} (${def.roleTag})` : def.roleTag}
        className={sharedClasses}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      aria-label={ariaLabel ?? (iconOnly ? specialty : undefined)}
      title={def.roleTag}
      className={sharedClasses}
    >
      {content}
    </span>
  );
}
