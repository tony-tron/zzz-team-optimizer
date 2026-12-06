import { useState, type CSSProperties, type SVGProps } from 'react';
import type { Attribute } from '@/types';
import { ATTRIBUTE_ASSET_PATHS } from './assetPaths';

export { ATTRIBUTE_ASSET_PATHS };

export interface IconSvgPrimitive {
  tag: 'path';
  d: string;
  fillRule?: 'nonzero' | 'evenodd';
  opacity?: number;
}

export interface AttributeIconMeta {
  attribute: Attribute;
  label: string;
  shortCode: string;
  colorToken: `--attr-${string}`;
  bgToken: `--attr-${string}-bg`;
  borderToken: `--attr-${string}-border`;
  viewBox: string;
  primitives: readonly IconSvgPrimitive[];
}

export const ATTRIBUTE_ICON_DEFS: Record<Attribute, AttributeIconMeta> = {
  Physical: {
    attribute: 'Physical',
    label: 'Physical Attribute',
    shortCode: 'PHY',
    colorToken: '--attr-physical',
    bgToken: '--attr-physical-bg',
    borderToken: '--attr-physical-border',
    viewBox: '0 0 24 24',
    primitives: [
      {
        tag: 'path',
        d: 'M12 2.5L20.5 10L17.5 13L12 7.8L6.5 13L3.5 10L12 2.5Z',
      },
      {
        tag: 'path',
        d: 'M12 10L15.7 13.7L12 17.4L8.3 13.7L12 10Z',
      },
      {
        tag: 'path',
        d: 'M6.5 17L12 21.8L17.5 17L15.8 15.3L12 18.7L8.2 15.3L6.5 17Z',
      },
    ],
  },
  Fire: {
    attribute: 'Fire',
    label: 'Fire Attribute',
    shortCode: 'FIR',
    colorToken: '--attr-fire',
    bgToken: '--attr-fire-bg',
    borderToken: '--attr-fire-border',
    viewBox: '0 0 24 24',
    primitives: [
      {
        tag: 'path',
        fillRule: 'evenodd',
        d: 'M12.8 2.2C14.8 5.4 18.8 8.3 18.8 13.6C18.8 17.9 15.8 21.5 12 21.5C8.1 21.5 5.2 18.2 5.2 14.1C5.2 11.4 6.6 9.1 8.4 7.4L9.2 10.6C10.5 8.2 11.4 5.2 12.8 2.2ZM12 12.4C10.4 14.1 9.6 15.4 9.6 16.8C9.6 18.2 10.7 19.2 12 19.2C13.3 19.2 14.4 18.2 14.4 16.8C14.4 15.3 13.4 13.9 12 12.4Z',
      },
    ],
  },
  Ice: {
    attribute: 'Ice',
    label: 'Ice Attribute',
    shortCode: 'ICE',
    colorToken: '--attr-ice',
    bgToken: '--attr-ice-bg',
    borderToken: '--attr-ice-border',
    viewBox: '0 0 24 24',
    primitives: [
      {
        tag: 'path',
        fillRule: 'evenodd',
        d: 'M12 2L13.6 6.2L17.4 4.1L15.8 8.4L20.5 7.4L17.3 11L21.6 12L17.3 13L20.5 16.6L15.8 15.6L17.4 19.9L13.6 17.8L12 22L10.4 17.8L6.6 19.9L8.2 15.6L3.5 16.6L6.7 13L2.4 12L6.7 11L3.5 7.4L8.2 8.4L6.6 4.1L10.4 6.2L12 2ZM12 8.8L9.2 10.4V13.6L12 15.2L14.8 13.6V10.4L12 8.8Z',
      },
      {
        tag: 'path',
        d: 'M12 10.3L13.5 11.15V12.85L12 13.7L10.5 12.85V11.15L12 10.3Z',
      },
    ],
  },
  Electric: {
    attribute: 'Electric',
    label: 'Electric Attribute',
    shortCode: 'ELC',
    colorToken: '--attr-electric',
    bgToken: '--attr-electric-bg',
    borderToken: '--attr-electric-border',
    viewBox: '0 0 24 24',
    primitives: [
      {
        tag: 'path',
        d: 'M13.6 2L6.2 13.2H11.4L9.8 22L18 10.6H12.7L13.6 2Z',
      },
      {
        tag: 'path',
        d: 'M4.2 7.5L2.4 12L4.2 16.5L5.7 15.7L4.2 12L5.7 8.3L4.2 7.5Z',
        opacity: 0.78,
      },
      {
        tag: 'path',
        d: 'M19.8 7.5L18.3 8.3L19.8 12L18.3 15.7L19.8 16.5L21.6 12L19.8 7.5Z',
        opacity: 0.78,
      },
    ],
  },
  Ether: {
    attribute: 'Ether',
    label: 'Ether Attribute',
    shortCode: 'ETH',
    colorToken: '--attr-ether',
    bgToken: '--attr-ether-bg',
    borderToken: '--attr-ether-border',
    viewBox: '0 0 24 24',
    primitives: [
      {
        tag: 'path',
        d: 'M5.1 15.2C3.9 12.5 4.4 9.1 6.7 6.8C9.2 4.3 13 3.9 16 5.5L14.3 7.2C12.3 6.2 9.8 6.5 8.1 8.2C6.6 9.7 6.3 12 7.1 13.9L5.1 15.2Z',
      },
      {
        tag: 'path',
        d: 'M18.9 8.8C20.1 11.5 19.6 14.9 17.3 17.2C14.8 19.7 11 20.1 8 18.5L9.7 16.8C11.7 17.8 14.2 17.5 15.9 15.8C17.4 14.3 17.7 12 16.9 10.1L18.9 8.8Z',
      },
      {
        tag: 'path',
        fillRule: 'evenodd',
        d: 'M12 7.6L16.4 12L12 16.4L7.6 12L12 7.6ZM12 10.3L10.3 12L12 13.7L13.7 12L12 10.3Z',
      },
      {
        tag: 'path',
        d: 'M18.2 3.5L19.6 4.9L18.2 6.3L16.8 4.9L18.2 3.5ZM5.8 17.7L7.2 19.1L5.8 20.5L4.4 19.1L5.8 17.7Z',
        opacity: 0.8,
      },
    ],
  },
  Wind: {
    attribute: 'Wind',
    label: 'Wind Attribute',
    shortCode: 'WND',
    colorToken: '--attr-wind',
    bgToken: '--attr-wind-bg',
    borderToken: '--attr-wind-border',
    viewBox: '0 0 24 24',
    primitives: [
      {
        tag: 'path',
        d: 'M3 10.4C5.5 6.4 10.3 4.2 15.2 5.4C18.3 6.1 20.6 8.3 21.4 11.2L18.2 10.1C17.1 8.3 15.2 7.3 13 7.3C10.1 7.3 7.8 9.1 6.7 11.4L3 10.4Z',
      },
      {
        tag: 'path',
        d: 'M21 13.6C18.5 17.6 13.7 19.8 8.8 18.6C5.7 17.9 3.4 15.7 2.6 12.8L5.8 13.9C6.9 15.7 8.8 16.7 11 16.7C13.9 16.7 16.2 14.9 17.3 12.6L21 13.6Z',
      },
      {
        tag: 'path',
        d: 'M7.8 12L12 9.4L16.2 12L12 14.6L7.8 12Z',
      },
    ],
  },
  Lumiflux: {
    attribute: 'Lumiflux',
    label: 'Lumiflux Attribute',
    shortCode: 'LUM',
    colorToken: '--attr-lumiflux',
    bgToken: '--attr-lumiflux-bg',
    borderToken: '--attr-lumiflux-border',
    viewBox: '0 0 24 24',
    primitives: [
      {
        tag: 'path',
        fillRule: 'evenodd',
        d: 'M12 2L14.5 9.5L22 12L14.5 14.5L12 22L9.5 14.5L2 12L9.5 9.5L12 2ZM12 9.2L9.2 12L12 14.8L14.8 12L12 9.2Z',
      },
      {
        tag: 'path',
        d: 'M12 10.6L13.4 12L12 13.4L10.6 12L12 10.6Z',
      },
      {
        tag: 'path',
        d: 'M5.2 5.2L7.7 6.5L6.5 7.7L5.2 5.2ZM18.8 5.2L17.5 7.7L16.3 6.5L18.8 5.2ZM18.8 18.8L16.3 17.5L17.5 16.3L18.8 18.8ZM5.2 18.8L6.5 16.3L7.7 17.5L5.2 18.8Z',
        opacity: 0.8,
      },
    ],
  },
};

export interface AttributeIconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  attribute: Attribute;
  size?: number | string;
  decorative?: boolean;
  useSemanticColor?: boolean;
  title?: string;
  forceFallback?: boolean;
}

export function AttributeIcon({
  attribute,
  size = 18,
  decorative = true,
  useSemanticColor = true,
  title,
  forceFallback = false,
  style,
  className = '',
  ...rest
}: AttributeIconProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const def = ATTRIBUTE_ICON_DEFS[attribute];
  const accessibleTitle = title ?? (decorative ? undefined : def.label);
  const assetSrc = ATTRIBUTE_ASSET_PATHS[attribute];

  if (!forceFallback && !imgFailed && assetSrc) {
    return (
      <img
        id={rest.id}
        src={assetSrc}
        width={size}
        height={size}
        alt={accessibleTitle ?? ''}
        title={accessibleTitle}
        aria-hidden={decorative && !title ? true : undefined}
        aria-label={!decorative && !title ? def.label : rest['aria-label']}
        role={decorative && !title ? undefined : 'img'}
        data-attribute={attribute}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setImgFailed(true)}
        className={`attr-icon-img inline-block shrink-0 select-none object-contain ${className}`.trim()}
        style={{
          width: size,
          height: size,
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
      data-attribute={attribute}
      className={`inline-block shrink-0 ${className}`.trim()}
      style={
        useSemanticColor
          ? { color: `var(${def.colorToken})`, ...style }
          : style
      }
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
