import { useState, type CSSProperties } from 'react';
import type { AnomalySubtype } from '@/types';
import { ANOMALY_SUBTYPE_ASSET_PATHS } from './assetPaths';

export { ANOMALY_SUBTYPE_ASSET_PATHS };

export const ANOMALY_SUBTYPE_LABELS: Record<AnomalySubtype, string> = {
  frost: 'Frost',
  auricInk: 'Auric Ink',
  honedEdge: 'Honed Edge',
  genesisFlare: 'Genesis Flare',
};

const SUBTYPE_COLORS: Record<AnomalySubtype, string> = {
  frost: 'var(--attr-ice)',
  auricInk: 'var(--attr-ether)',
  honedEdge: 'var(--attr-physical)',
  genesisFlare: 'var(--attr-fire)',
};

export interface AnomalySubtypeIconProps {
  subtype: AnomalySubtype;
  size?: number;
  className?: string;
  title?: string;
  forceFallback?: boolean;
}

export function AnomalySubtypeIcon({
  subtype,
  size = 16,
  className,
  title,
  forceFallback = false,
}: AnomalySubtypeIconProps) {
  const [failed, setFailed] = useState(false);
  const label = title ?? ANOMALY_SUBTYPE_LABELS[subtype];
  const src = ANOMALY_SUBTYPE_ASSET_PATHS[subtype];

  if (forceFallback || failed || !src) {
    const color = SUBTYPE_COLORS[subtype];
    const svgStyle: CSSProperties = { color };
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        style={svgStyle}
        role={title ? 'img' : undefined}
        aria-label={title ? label : undefined}
        aria-hidden={title ? undefined : true}
      >
        <polygon
          points="12 2 20 12 12 22 4 12"
          stroke="currentColor"
          strokeWidth="1.8"
          fill="currentColor"
          fillOpacity="0.2"
        />
        <circle cx="12" cy="12" r="3" fill="currentColor" />
      </svg>
    );
  }

  return (
    <img
      src={src}
      alt={title ?? ''}
      aria-hidden={title ? undefined : true}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className={`attr-icon-img inline-block shrink-0 select-none object-contain ${className ?? ''}`}
      style={{ width: size, height: size }}
    />
  );
}
