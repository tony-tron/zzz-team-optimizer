import type { AccountBenchmarkConfig } from './accountBenchmark';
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
export type TopTeamAggregationMode = 'nth' | 'mean' | 'weightedMean';
export type MetaFlexibilityCurve = 'linear' | 'sqrt';

export interface TierListParams {
  metaStrengthThreshold: number;
  metaThresholdMode?: MetaThresholdMode;
  metaAutoTopPercent?: number;
  tierScoreStrongerWeight: number;
  topTeamMode?: TopTeamSelectionMode;
  /** 1-indexed team rank when topTeamMode === 'rank' (e.g. 1 = peak team, 3 = 3rd strongest team). */
  topTeamRank?: number;
  /** How top representative teams are aggregated ('mean' = Top N average, 'weightedMean' = linearly weighted Top N, 'nth' = exact Nth team). */
  topTeamAggregation?: TopTeamAggregationMode;
  /** Diminishing-returns curve applied to normalized Meta Teams count ('sqrt' = square-root curve, 'linear' = raw ratio). */
  metaFlexibilityCurve?: MetaFlexibilityCurve;
  /** Discount weight applied when a character's team trails the other two teammates' BiS 3rd partner by more than wheelchairPenaltyTolerance (0 disables; default 0.25). */
  wheelchairPenaltyWeight?: number;
  /** Sidegrade gap tolerance before wheelchair penalty applies (default 0.5). */
  wheelchairPenaltyTolerance?: number;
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
    accountBenchmark?: OverrideEntry<AccountBenchmarkConfig>;
  };
  investments?: Record<string, AgentInvestment>;
  applyInvestments?: boolean;
  customEndgamePresets?: EndgamePreset[];
  updatedAt: string;
}
