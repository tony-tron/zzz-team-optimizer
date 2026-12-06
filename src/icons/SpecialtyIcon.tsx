import { useEffect, useState, type CSSProperties, type SVGProps } from 'react';
import type { Specialty } from '@/types';
import { SPECIALTY_ASSET_PATHS } from './assetPaths';
import type { IconSvgPrimitive } from './AttributeIcon';

export { SPECIALTY_ASSET_PATHS };

export interface SpecialtyIconMeta {
  specialty: Specialty;
  label: string;
  shortCode: string;
  roleTag: string;
  viewBox: string;
  primitives: readonly IconSvgPrimitive[];
}

export const SPECIALTY_ICON_DEFS: Record<Specialty, SpecialtyIconMeta> = {
  Attack: {
    specialty: 'Attack',
    label: 'Attack Specialty',
    shortCode: 'ATK',
    roleTag: 'Direct Carry',
    viewBox: '0 0 24 24',
    primitives: [
      {
        tag: 'path',
        fillRule: 'evenodd',
        d: 'M12 2.2L15.4 9.2L21.5 12L15.4 14.8L12 21.8L8.6 14.8L2.5 12L8.6 9.2L12 2.2ZM12 7.5L10.3 11L7 12L10.3 13L12 16.5L13.7 13L17 12L13.7 11L12 7.5Z',
      },
      {
        tag: 'path',
        d: 'M12 10.4L13.6 12L12 13.6L10.4 12L12 10.4Z',
      },
    ],
  },
  Anomaly: {
    specialty: 'Anomaly',
    label: 'Anomaly Specialty',
    shortCode: 'ANM',
    roleTag: 'Attribute Disorder',
    viewBox: '0 0 24 24',
    primitives: [
      {
        tag: 'path',
        d: 'M12 2.5L21 11.5L18.5 14L12 7.5L5.5 14L3 11.5L12 2.5Z',
      },
      {
        tag: 'path',
        d: 'M7.5 12L10.5 9.5L12.5 13.2L14.5 10.5L16.8 12L14 14.8L11.8 11L9.5 14L7.5 12Z',
      },
      {
        tag: 'path',
        d: 'M6.5 15.8L12 21.3L17.5 15.8L15.5 13.8L12 17.3L8.5 13.8L6.5 15.8Z',
      },
    ],
  },
  Stun: {
    specialty: 'Stun',
    label: 'Stun Specialty',
    shortCode: 'STN',
    roleTag: 'Daze & Window',
    viewBox: '0 0 24 24',
    primitives: [
      {
        tag: 'path',
        d: 'M4 7.5L12 3L20 7.5L17.5 10.5L12 7.2L6.5 10.5L4 7.5Z',
      },
      {
        tag: 'path',
        d: 'M12 9.5L16.5 12L15 16.5H9L7.5 12L12 9.5Z',
      },
      {
        tag: 'path',
        d: 'M5.5 18.5H18.5V21H5.5V18.5Z',
      },
    ],
  },
  Support: {
    specialty: 'Support',
    label: 'Support Specialty',
    shortCode: 'SUP',
    roleTag: 'Squad Amplifier',
    viewBox: '0 0 24 24',
    primitives: [
      {
        tag: 'path',
        d: 'M12 3L19.5 8.6L17.6 11L12 6.8L6.4 11L4.5 8.6L12 3Z',
      },
      {
        tag: 'path',
        d: 'M12 9L19.5 14.6L17.6 17L12 12.8L6.4 17L4.5 14.6L12 9Z',
      },
      {
        tag: 'path',
        d: 'M12 15.6L15.2 18.8L12 22L8.8 18.8L12 15.6Z',
      },
    ],
  },
  Defense: {
    specialty: 'Defense',
    label: 'Defense Specialty',
    shortCode: 'DEF',
    roleTag: 'Bastion & Parry',
    viewBox: '0 0 24 24',
    primitives: [
      {
        tag: 'path',
        fillRule: 'evenodd',
        d: 'M12 2.5L20 5.5V12.2C20 16.9 16.6 20.4 12 22C7.4 20.4 4 16.9 4 12.2V5.5L12 2.5ZM12 6.8L7.4 8.6V12.1C7.4 14.9 9.3 17.2 12 18.4C14.7 17.2 16.6 14.9 16.6 12.1V8.6L12 6.8Z',
      },
      {
        tag: 'path',
        d: 'M12 9.2L14.5 10.3V12.4C14.5 13.8 13.5 15 12 15.7C10.5 15 9.5 13.8 9.5 12.4V10.3L12 9.2Z',
      },
    ],
  },
  Rupture: {
    specialty: 'Rupture',
    label: 'Rupture Specialty',
    shortCode: 'RUP',
    roleTag: 'Sheer Pierce',
    viewBox: '0 0 24 24',
    primitives: [
      {
        tag: 'path',
        d: 'M12 2L15.2 9.5L13.3 10.6V21.5H10.7V10.6L8.8 9.5L12 2Z',
      },
      {
        tag: 'path',
        d: 'M4.2 8.2L7.5 9.8V14.4L4.2 16V8.2Z',
        opacity: 0.85,
      },
      {
        tag: 'path',
        d: 'M19.8 8.2L16.5 9.8V14.4L19.8 16V8.2Z',
        opacity: 0.85,
      },
    ],
  },
  Armorer: {
    specialty: 'Armorer',
    label: 'Armorer Specialty',
    shortCode: 'ARM',
    roleTag: 'Laceration & Sharp',
    viewBox: '0 0 24 24',
    primitives: [
      {
        tag: 'path',
        d: 'M3.5 7L8.5 4.2L12 6.8L15.5 4.2L20.5 7L18.5 11.2L12 9.2L5.5 11.2L3.5 7Z',
      },
      {
        tag: 'path',
        fillRule: 'evenodd',
        d: 'M6 12.5L12 10.6L18 12.5L16.4 18.8L12 21.5L7.6 18.8L6 12.5ZM12 13.8L9.8 16L12 18.2L14.2 16L12 13.8Z',
      },
    ],
  },
};

export interface SpecialtyIconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  specialty: Specialty;
  size?: number | string;
  decorative?: boolean;
  title?: string;
  forceFallback?: boolean;
}

export function SpecialtyIcon({
  specialty,
  size = 18,
  decorative = true,
  title,
  forceFallback = false,
  style,
  className = '',
  ...rest
}: SpecialtyIconProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const def = SPECIALTY_ICON_DEFS[specialty];
  const accessibleTitle = title ?? (decorative ? undefined : def.label);
  const assetSrc = SPECIALTY_ASSET_PATHS[specialty];

  useEffect(() => {
    if (forceFallback || !assetSrc || typeof Image === 'undefined') return;
    let cancelled = false;
    const probe = new Image();
    probe.onerror = () => {
      if (!cancelled) setImgFailed(true);
    };
    probe.src = assetSrc;
    return () => {
      cancelled = true;
    };
  }, [assetSrc, forceFallback]);

  if (!forceFallback && !imgFailed && assetSrc) {
    return (
      <span
        id={rest.id}
        role={decorative && !title ? undefined : 'img'}
        aria-hidden={decorative && !title ? true : undefined}
        aria-label={!decorative && !title ? def.label : rest['aria-label']}
        title={accessibleTitle}
        data-specialty={specialty}
        data-specialty-src={assetSrc}
        className={`specialty-mask-icon ${className}`.trim()}
        style={{
          width: size,
          height: size,
          WebkitMaskImage: `url(${assetSrc})`,
          maskImage: `url(${assetSrc})`,
          ...(style as CSSProperties),
        }}
      />
    );
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={def.viewBox}
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden={decorative && !title ? true : undefined}
      aria-label={!decorative && !title ? def.label : rest['aria-label']}
      role={decorative && !title ? undefined : 'img'}
      data-specialty={specialty}
      className={`inline-block shrink-0 ${className}`.trim()}
      style={style}
      {...rest}
    >
      {accessibleTitle ? <title>{accessibleTitle}</title> : null}
      {def.primitives.map((primitive, index) => (
        <path
          key={index}
          d={primitive.d}
          fillRule={primitive.fillRule}
          clipRule={primitive.fillRule}
          opacity={primitive.opacity}
        />
      ))}
    </svg>
  );
}
