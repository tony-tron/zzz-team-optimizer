import type { EffectBlock } from './effects';
import type { Attribute, Specialty } from './enums';
import type { EndgameStageSlot, SelectableBuffOption } from './rotations';
import type { TierListParams } from './user';

export interface CompactTeamSummary {
  teamId: number;
  characterIds: [string, string, string];
  totalStrength: number;
  highlightedCount?: number;
}

export interface TeamScoreBreakdown {
  teamId: number;
  characterIds: [string, string, string];
  totalStrength: number;

  sum1BaseStrength: number;
  sum1ByAgent: [number, number, number];

  sum2Synergy: number;
  sum2Activated: [boolean, boolean, boolean];
  sum2RawByAgent: [number, number, number];

  sum3ExtraSynergy: number;
  sum3aCharacterExtraSynergy: number;
  sum3aByAgent: [number, number, number];
  sum3bTeamSynergy: number;
  sum3bRawByAgent: [number, number, number];

  sum4UniversalBuff: number;

  sum5Penalties: number;
  damageFocusPenalty: number;
  fieldTimePenalty: number;
  totalDamageFocus: number;
  totalFieldTime: number;

  damageCrowdingFactor: number;
  highlightedCount: number;

  teamStats?: Record<string, number | boolean | string>;
}

export interface TeamFilterQuery {
  onlyIncludeBuilt: boolean;
  onlyIncludeReleased: boolean;
  includeCharacterIds?: string[];
  excludeCharacterIds?: string[];
  highlightedCharacterIds?: string[];
  sortHighlightedToTop?: boolean;
  attributes?: Attribute[];
  specialties?: Specialty[];
  minStrength?: number;
  searchQuery?: string;
  offset: number;
  limit: number;
}

export interface TeamQueryResult {
  totalMatchingTeams: number;
  metaTeamsCount: number;
  metaStrengthThreshold: number;
  teams: CompactTeamSummary[];
  computeTimeMs: number;
}

export interface DistinctTeamsRequest {
  slots: EndgameStageSlot[];
  buffOptions?: SelectableBuffOption[];
  allowDuplicateBuffOptions?: boolean;
  onlyIncludeBuilt: boolean;
  onlyIncludeReleased: boolean;
  minTeamStrength?: number;
  maxOptions?: number;
}

export interface DistinctTeamsSlotAssignment {
  slotId: string;
  slotName: string;
  teamId: number;
  characterIds: [string, string, string];
  baseStrength: number;
  slotBonus: number;
  chosenBuffOptionId?: string;
  chosenBuffOptionName?: string;
  chosenBuffBonus: number;
  effectiveStrength: number;
}

export interface DistinctTeamsCombination {
  rank: number;
  assignments: DistinctTeamsSlotAssignment[];
  totalStrength: number;
  minStrength: number;
  sortScore: number;
}

export interface DistinctTeamsResult {
  combinations: DistinctTeamsCombination[];
  candidateTeamsEvaluated: number;
  computeTimeMs: number;
}

export interface CharacterTierEntry {
  characterId: string;
  numMetaTeams: number;
  numMetaTeamsTierScore: number;
  maxTeamStrength: number;
  maxTeamStrengthTierScore: number;
  tierScore: number;
  tier: string;
  strongestTeams: CompactTeamSummary[];
}

export interface TierListResult {
  entries: CharacterTierEntry[];
  maxNumMetaTeams: number;
  maxTeamStrength: number;
  resolvedMetaThreshold?: number;
  autoThresholdsByPercent?: Record<string, number>;
  computeTimeMs: number;
}

export interface WhoToBuildRecommendation {
  characterId: string;
  numMetaTeams: number;
  maxTeamStrength: number;
  tierScore: number;
  tier: string;
  strongestTeams: CompactTeamSummary[];
}

export interface WhatIfSimulationResult {
  candidateIds: string[];
  recommendations: WhoToBuildRecommendation[];
  combinedMetaTeamsCount?: number;
  combinedBestTeams?: CompactTeamSummary[];
  computeTimeMs: number;
}

export interface WhoToBuildResult {
  recommendations: WhoToBuildRecommendation[];
  whatIfSimulation?: WhatIfSimulationResult;
  computeTimeMs: number;
}

export interface EngineComputeStats {
  totalCharacters: number;
  totalCombinations: number;
  validTeamsCount: number;
  computeTimeMs: number;
}

export type UniversalEffectsInput = EffectBlock[];
export type TierListParamsInput = TierListParams;
