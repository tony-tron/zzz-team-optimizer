import type { EffectBlock, ResistantDmgPct } from './effects';
import type { Attribute } from './enums';

export type EndgameMode =
  | 'shiyu-frontier-4'
  | 'shiyu-frontier-5'
  | 'deadly-assault'
  | 'custom';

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
}

export interface RotationsCatalog {
  schemaVersion: 1;
  updatedAt: string;
  rotations: EndgamePreset[];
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
