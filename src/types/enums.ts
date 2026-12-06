export const ATTRIBUTES = [
  'Physical',
  'Fire',
  'Ice',
  'Electric',
  'Ether',
  'Wind',
  'Lumiflux',
] as const;

export type Attribute = (typeof ATTRIBUTES)[number];

export const SPECIALTIES = [
  'Support',
  'Stun',
  'Attack',
  'Anomaly',
  'Defense',
  'Rupture',
  'Armorer',
] as const;

export type Specialty = (typeof SPECIALTIES)[number];

export const ASSIST_TYPES = ['Defensive', 'Evasive'] as const;

export type AssistType = (typeof ASSIST_TYPES)[number];

export const ANOMALY_SUBTYPES = [
  'frost',
  'honedEdge',
  'auricInk',
  'genesisFlare',
] as const;

export type AnomalySubtype = (typeof ANOMALY_SUBTYPES)[number];

export const DYNAMIC_ATTRIBUTE_MODES = ['sunna', 'yuzuha'] as const;

export type DynamicAttributeMode = (typeof DYNAMIC_ATTRIBUTE_MODES)[number];

export const ACTION_DAMAGE_TYPES = [
  'basicAttack',
  'dashAttack',
  'dodgeCounter',
  'assistFollowup',
  'specialAttack',
  'exSpecialAttack',
  'chainAttack',
  'ultimate',
  'anomalyDamage',
  'otherDamage',
] as const;

export type ActionDamageType = (typeof ACTION_DAMAGE_TYPES)[number];

export const KNOWN_TAGS = [
  'Abloom',
  'PolarDisorder',
  'CritAnomaly',
  'CounterAssist',
  'WantsHealing',
  '50%HP',
  'EtherVeil',
  'EtherVeilWellspring',
  'EtherVeilVerdict',
  'EtherVeilDelusion',
  'EtherVeilColdBlooded',
] as const;

export type KnownTag = (typeof KNOWN_TAGS)[number];

export const TIER_NAMES = [
  'Tier 0',
  'Tier 0.5',
  'Tier 1',
  'Tier 1.5',
  'Tier 2',
  'Tier 3',
  'Tier 4',
] as const;

export type TierName = (typeof TIER_NAMES)[number];

export const AGENT_RANKS = ['S', 'A'] as const;

export type AgentRank = (typeof AGENT_RANKS)[number];

export type ThemePreference = 'dark' | 'light' | 'system';
