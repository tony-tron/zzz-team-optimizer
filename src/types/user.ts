import type { ThemePreference } from './enums';
import type { EndgamePreset } from './rotations';

export interface OverrideEntry<T = unknown> {
  value: T;
  baseAtEdit: T;
  editedAt: string;
}

export interface TierListBreakpoint {
  minScore: number;
  tier: string;
}

export type MetaThresholdMode = 'auto' | 'custom';

export interface TierListParams {
  metaStrengthThreshold: number;
  metaThresholdMode?: MetaThresholdMode;
  metaAutoTopPercent?: number;
  tierScoreStrongerWeight: number;
  topXPercentStrongestTeam: number;
  onlyIncludeBuilt: boolean;
  onlyIncludeReleased: boolean;
  breakpoints: TierListBreakpoint[];
}

export interface OverrideConflict<T = unknown> {
  characterId: string;
  fieldPath: string;
  userValue: T;
  baseAtEdit: T;
  currentCanonicalBase: T;
  editedAt: string;
  upstreamVersion?: string;
}

export type RosterSortKey = 'releaseDate' | 'tier' | 'name';

export interface RosterSortPreference {
  by: RosterSortKey;
  direction: 'asc' | 'desc';
}

export interface UserProfile {
  schemaVersion: 1;
  lastSeenChangelogVersion?: string;
  theme: ThemePreference;
  rosterSort?: RosterSortPreference;
  builtIds: string[];
  overrides: {
    characters: Record<string, Record<string, OverrideEntry>>;
    tierListParams?: OverrideEntry<TierListParams>;
  };
  customEndgamePresets?: EndgamePreset[];
  updatedAt: string;
}
