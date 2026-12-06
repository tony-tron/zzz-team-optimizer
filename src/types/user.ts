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

export interface TierListParams {
  metaStrengthThreshold: number;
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

export interface UserProfile {
  schemaVersion: 1;
  lastSeenChangelogVersion?: string;
  theme: ThemePreference;
  builtIds: string[];
  overrides: {
    characters: Record<string, Record<string, OverrideEntry>>;
    tierListParams?: OverrideEntry<TierListParams>;
  };
  customEndgamePresets?: EndgamePreset[];
  updatedAt: string;
}
