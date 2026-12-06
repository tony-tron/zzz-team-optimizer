import type { CSSProperties } from 'react';
import { ATTRIBUTE_ICON_DEFS, AttributeIcon } from '@/icons';
import type { Attribute } from '@/types';

export interface AttributeBadgeProps {
  attribute: Attribute;
  size?: 'sm' | 'md' | 'lg';
  iconOnly?: boolean;
  shortLabel?: boolean;
  selected?: boolean;
  muted?: boolean;
  onClick?: () => void;
  className?: string;
  ariaLabel?: string;
}

const SIZE_CLASSES: Record<NonNullable<AttributeBadgeProps['size']>, string> = {
  sm: 'px-2 py-0.5 text-xs gap-1',
  md: 'px-2.5 py-1 text-xs gap-1.5',
  lg: 'px-3 py-1.5 text-sm gap-2',
};

const ICON_SIZES: Record<NonNullable<AttributeBadgeProps['size']>, number> = {
  sm: 14,
  md: 16,
  lg: 18,
};

export function AttributeBadge({
  attribute,
  size = 'md',
  iconOnly = false,
  shortLabel = false,
  selected = false,
  muted = false,
  onClick,
  className = '',
  ariaLabel,
}: AttributeBadgeProps) {
  const def = ATTRIBUTE_ICON_DEFS[attribute];
  const label = shortLabel ? def.shortCode : attribute;

  const style: CSSProperties = {
    color: `var(${def.colorToken})`,
    backgroundColor: selected ? `var(${def.bgToken})` : `var(${def.bgToken})`,
    borderColor: selected ? `var(${def.colorToken})` : `var(${def.borderToken})`,
    opacity: muted ? 0.58 : 1,
  };

  const sharedClasses = [
    'inline-flex items-center justify-center rounded-sm border font-semibold leading-tight whitespace-nowrap transition-all',
    SIZE_CLASSES[size],
    onClick ? 'st-touch-adaptive cursor-pointer hover:brightness-110' : '',
    selected ? 'ring-1 ring-current' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const content = (
    <>
      <AttributeIcon attribute={attribute} size={ICON_SIZES[size]} useSemanticColor={false} />
      {!iconOnly ? <span>{label}</span> : null}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={selected}
        aria-label={ariaLabel ?? (iconOnly ? attribute : undefined)}
        title={iconOnly ? attribute : undefined}
        style={style}
        className={sharedClasses}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      style={style}
      aria-label={ariaLabel ?? (iconOnly ? attribute : undefined)}
      title={iconOnly ? attribute : undefined}
      className={sharedClasses}
    >
      {content}
    </span>
  );
}
