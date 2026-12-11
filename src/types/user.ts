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
export type TopTeamSelectionMode = 'rank' | 'percent';

export interface TierListParams {
  metaStrengthThreshold: number;
  metaThresholdMode?: MetaThresholdMode;
  metaAutoTopPercent?: number;
  tierScoreStrongerWeight: number;
  topTeamMode?: TopTeamSelectionMode;
  /** 1-indexed team rank when topTeamMode === 'rank' (e.g. 1 = peak team, 3 = 3rd strongest team). */
  topTeamRank?: number;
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

export type MindscapeLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type WEnginePhase = 0 | 1 | 2 | 3 | 4 | 5;

export type PotentialLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface AgentInvestment {
  mindscape?: MindscapeLevel;
  wEnginePhase?: WEnginePhase;
  hasSigWEngine?: boolean;
  potential?: PotentialLevel;
}

export interface ResolvedAgentInvestment {
  mindscape: MindscapeLevel;
  wEnginePhase: WEnginePhase;
  hasSigWEngine: boolean;
  potential?: PotentialLevel;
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
  investments?: Record<string, AgentInvestment>;
  applyInvestments?: boolean;
  customEndgamePresets?: EndgamePreset[];
  updatedAt: string;
}
