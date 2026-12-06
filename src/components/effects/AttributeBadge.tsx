import type { Attribute } from '@/types';

const ATTR_VAR_PREFIX: Record<Attribute, string> = {
  Physical: 'physical',
  Fire: 'fire',
  Ice: 'ice',
  Electric: 'electric',
  Ether: 'ether',
  Wind: 'wind',
  Lumiflux: 'lumiflux',
};

export function getAttributeCssVars(attribute: Attribute): {
  colorVar: string;
  bgVar: string;
  borderVar: string;
} {
  const key = ATTR_VAR_PREFIX[attribute];
  return {
    colorVar: `var(--attr-${key})`,
    bgVar: `var(--attr-${key}-bg)`,
    borderVar: `var(--attr-${key}-border)`,
  };
}

export interface AttributeGlyphProps {
  attribute: Attribute;
  size?: number;
  className?: string;
}

export function AttributeGlyph({
  attribute,
  size = 14,
  className = '',
}: AttributeGlyphProps) {
  const { colorVar } = getAttributeCssVars(attribute);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
      style={{ color: colorVar, flexShrink: 0 }}
    >
      {attribute === 'Physical' && (
        <path
          d="M8 1.5L13.5 8L8 14.5L2.5 8L8 1.5Z"
          stroke="currentColor"
          strokeWidth="1.6"
          fill="currentColor"
          fillOpacity="0.22"
        />
      )}
      {attribute === 'Fire' && (
        <path
          d="M8.4 1.5C9.2 4 12.2 5.4 12.2 8.9C12.2 11.7 10.3 14 8 14C5.7 14 3.8 11.9 3.8 9.2C3.8 7 5.2 5.4 6 4.4C6.2 5.6 6.9 6.3 7.4 6.6C7.1 4.8 7.5 3.1 8.4 1.5Z"
          stroke="currentColor"
          strokeWidth="1.4"
          fill="currentColor"
          fillOpacity="0.25"
        />
      )}
      {attribute === 'Ice' && (
        <path
          d="M8 1.5V14.5M2.4 4.8L13.6 11.2M13.6 4.8L2.4 11.2"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      )}
      {attribute === 'Electric' && (
        <path
          d="M9.4 1.5L3.8 8.6H7.8L6.6 14.5L12.2 7.4H8.2L9.4 1.5Z"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
          fill="currentColor"
          fillOpacity="0.25"
        />
      )}
      {attribute === 'Ether' && (
        <>
          <circle
            cx="8"
            cy="8"
            r="5.5"
            stroke="currentColor"
            strokeWidth="1.4"
            fill="currentColor"
            fillOpacity="0.16"
          />
          <circle cx="8" cy="8" r="2.1" fill="currentColor" />
        </>
      )}
      {attribute === 'Wind' && (
        <path
          d="M2.5 6H10.5C11.9 6 12.8 5.1 12.8 4C12.8 2.9 11.9 2.2 10.8 2.2C9.8 2.2 9.1 2.9 9 3.7M2.5 9.5H12C13.1 9.5 13.8 10.3 13.8 11.3C13.8 12.4 12.9 13.2 11.8 13.2C10.9 13.2 10.2 12.6 10 11.8"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      )}
      {attribute === 'Lumiflux' && (
        <path
          d="M8 1.5L9.7 6.3L14.5 8L9.7 9.7L8 14.5L6.3 9.7L1.5 8L6.3 6.3L8 1.5Z"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
          fill="currentColor"
          fillOpacity="0.25"
        />
      )}
    </svg>
  );
}
