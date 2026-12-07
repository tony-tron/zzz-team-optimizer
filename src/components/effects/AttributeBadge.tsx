import { AttributeIcon } from '@/icons';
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
  return <AttributeIcon attribute={attribute} size={size} className={className} />;
}
