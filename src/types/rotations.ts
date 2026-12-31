import type { EffectBlock, ResistantDmgPct } from './effects';
import type { Attribute } from './enums';

export type EndgameMode =
  | 'shiyu-frontier-4'
  | 'shiyu-frontier-5'
  | 'deadly-assault'
  | 'threshold-simulation'
  | 'annihilation-simulacrum'
  | 'event'
  | 'custom';

export interface TrialAgentBuffEntry {
  characterId: string;
  characterName: string;
  description: string;
  effects: EffectBlock[];
}

export interface EndgameStageSlot {
  id: string;
  name: string;
  bossName?: string;
  weak: Attribute[];
  resistant: Attribute[];
  resistantDmgPct?: ResistantDmgPct;
  stunDurationSec?: number;
  stunDmgMultPct?: number;
  dazeBarPct?: number;
  effects: EffectBlock[];
  pinnedCharacterIds?: string[];
  bannedCharacterIds?: string[];
}

export interface SelectableBuffOption {
  id: string;
  name: string;
  description?: string;
  effects: EffectBlock[];
}

export interface EndgamePreset {
  id: string;
  mode: EndgameMode;
  name: string;
  version?: string;
  updatedAt?: string;
  active: boolean;
  teamCount: 1 | 2 | 3 | 4 | 5;
  slots: EndgameStageSlot[];
  buffOptions?: SelectableBuffOption[];
  allowDuplicateBuffOptions?: boolean;
  subMode?: string;
  nodeIndex?: number;
  nodeLabel?: string;
  subtitle?: string;
  startDate?: string;
  endDate?: string;
  allowedCharacterIds?: string[];
  allowAgentReuseAcrossSlots?: boolean;
  trialInvestmentMode?: 'm0w1';
  trialAgentBuffs?: TrialAgentBuffEntry[];
}

export interface RotationsCatalog {
  schemaVersion: 1;
  updatedAt: string;
  rotations: EndgamePreset[];
}

export interface LimitedEventStagePreset extends EndgamePreset {
  mode: 'event';
  actIndex: number;
  actName: string;
  commissionType: 'primary' | 'secondary';
  archetype?: string;
  stageNote?: string;
}

export interface LimitedEventDefinition {
  id: string;
  slug: string;
  name: string;
  version?: string;
  startDate: string;
  endDate: string;
  description: string;
  caveat: string;
  stages: LimitedEventStagePreset[];
}

export interface LimitedEventsCatalog {
  schemaVersion: 1;
  updatedAt: string;
  events: LimitedEventDefinition[];
}

export type SampleBuffCategory = 'stageBuff' | 'bossMechanic';

export interface SampleBuffPreset {
  id: string;
  name: string;
  subtitle?: string;
  description?: string;
  category: SampleBuffCategory;
  bossGroup?: string;
  resistantDmgPct?: ResistantDmgPct;
  stunDurationSec?: number;
  stunDmgMultPct?: number;
  dazeBarPct?: number;
  upstreamEnemyId?: string;
  upstreamDescIndex?: number;
  effects: EffectBlock[];
}

export interface SampleBuffsCatalog {
  schemaVersion: 1;
  updatedAt: string;
  buffs: SampleBuffPreset[];
}

export type ChangelogCategory =
  | 'characters'
  | 'balance'
  | 'engine'
  | 'rotations'
  | 'ui';

export interface ChangelogEntry {
  version: string;
  date?: string;
  categories: ChangelogCategory[];
  summary: string;
  details?: string[];
  affectedCharacterIds?: string[];
}

export interface ChangelogCatalog {
  schemaVersion: 1;
  latestVersion: string;
  entries: ChangelogEntry[];
}
