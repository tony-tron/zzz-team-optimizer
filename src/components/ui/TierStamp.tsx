import type { CSSProperties } from 'react';
import type { TierName } from '@/types';

export interface TierStampMeta {
  tier: TierName;
  code: 'T0' | 'T0.5' | 'T1' | 'T1.5' | 'T2' | 'T3' | 'T4';
  label: string;
  bgToken: string;
  fgToken: string;
  rank: number;
}

export const TIER_STAMP_META: Record<TierName, TierStampMeta> = {
  'Tier 0': {
    tier: 'Tier 0',
    code: 'T0',
    label: 'Tier 0',
    bgToken: '--tier-0-bg',
    fgToken: '--tier-0-fg',
    rank: 0,
  },
  'Tier 0.5': {
    tier: 'Tier 0.5',
    code: 'T0.5',
    label: 'Tier 0.5',
    bgToken: '--tier-0-5-bg',
    fgToken: '--tier-0-5-fg',
    rank: 1,
  },
  'Tier 1': {
    tier: 'Tier 1',
    code: 'T1',
    label: 'Tier 1',
    bgToken: '--tier-1-bg',
    fgToken: '--tier-1-fg',
    rank: 2,
  },
  'Tier 1.5': {
    tier: 'Tier 1.5',
    code: 'T1.5',
    label: 'Tier 1.5',
    bgToken: '--tier-1-5-bg',
    fgToken: '--tier-1-5-fg',
    rank: 3,
  },
  'Tier 2': {
    tier: 'Tier 2',
    code: 'T2',
    label: 'Tier 2',
    bgToken: '--tier-2-bg',
    fgToken: '--tier-2-fg',
    rank: 4,
  },
  'Tier 3': {
    tier: 'Tier 3',
    code: 'T3',
    label: 'Tier 3',
    bgToken: '--tier-3-bg',
    fgToken: '--tier-3-fg',
    rank: 5,
  },
  'Tier 4': {
    tier: 'Tier 4',
    code: 'T4',
    label: 'Tier 4',
    bgToken: '--tier-4-bg',
    fgToken: '--tier-4-fg',
    rank: 6,
  },
};

const SHORT_CODE_TO_TIER: Record<string, TierName> = {
  T0: 'Tier 0',
  'T0.5': 'Tier 0.5',
  T1: 'Tier 1',
  'T1.5': 'Tier 1.5',
  T2: 'Tier 2',
  T3: 'Tier 3',
  T4: 'Tier 4',
};

export function getTierStampMeta(tier: TierName | string): TierStampMeta {
  const normalized = tier.trim();
  if (normalized in TIER_STAMP_META) {
    return TIER_STAMP_META[normalized as TierName];
  }
  const upper = normalized.toUpperCase();
  if (upper in SHORT_CODE_TO_TIER) {
    return TIER_STAMP_META[SHORT_CODE_TO_TIER[upper]];
  }
  return TIER_STAMP_META['Tier 4'];
}

export interface TierStampProps {
  tier: TierName | string;
  size?: 'sm' | 'md' | 'lg';
  showFullLabel?: boolean;
  chamfered?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<TierStampProps['size']>, string> = {
  sm: 'min-w-[2.25rem] px-2 py-0.5 text-xs',
  md: 'min-w-[2.75rem] px-2.5 py-1 text-xs',
  lg: 'min-w-[3.25rem] px-3 py-1.5 text-sm',
};

export function TierStamp({
  tier,
  size = 'md',
  showFullLabel = false,
  chamfered = true,
  className = '',
}: TierStampProps) {
  const meta = getTierStampMeta(tier);
  const style: CSSProperties = {
    backgroundColor: `var(${meta.bgToken})`,
    color: `var(${meta.fgToken})`,
  };

  return (
    <span
      style={style}
      data-tier={meta.tier}
      aria-label={meta.label}
      title={meta.label}
      className={[
        'font-display font-mono-num inline-flex items-center justify-center font-bold tracking-wider uppercase select-none whitespace-nowrap',
        chamfered ? 'chamfer-sm' : 'rounded-sm',
        SIZE_CLASSES[size],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {showFullLabel ? meta.label : meta.code}
    </span>
  );
}
