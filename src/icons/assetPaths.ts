import type { AnomalySubtype, Attribute, Specialty } from '@/types';

export const ATTRIBUTE_ASSET_PATHS: Record<Attribute, string> = {
  Physical: '/icons/attributes/physical.png',
  Fire: '/icons/attributes/fire.png',
  Ice: '/icons/attributes/ice.png',
  Electric: '/icons/attributes/electric.png',
  Ether: '/icons/attributes/ether.png',
  Wind: '/icons/attributes/wind.png',
  Lumiflux: '/icons/attributes/lumiflux.png',
};

export const SPECIALTY_ASSET_PATHS: Record<Specialty, string> = {
  Attack: '/icons/specialties/attack.png',
  Anomaly: '/icons/specialties/anomaly.png',
  Stun: '/icons/specialties/stun.png',
  Support: '/icons/specialties/support.png',
  Defense: '/icons/specialties/defense.png',
  Rupture: '/icons/specialties/rupture.png',
  Armorer: '/icons/specialties/armorer.png',
};

export const ANOMALY_SUBTYPE_ASSET_PATHS: Record<AnomalySubtype, string> = {
  frost: '/icons/subtypes/frost.png',
  auricInk: '/icons/subtypes/auric-ink.png',
  honedEdge: '/icons/subtypes/honed-edge.png',
  genesisFlare: '/icons/subtypes/genesis-flare.png',
};
