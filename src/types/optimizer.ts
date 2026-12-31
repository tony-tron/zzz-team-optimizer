import type {
  AccountBenchmarkConfig,
  AccountStrengthSummary,
} from './accountBenchmark';
import type {
  Character,
  InvestmentContributionMode,
  InvestmentContributionSign,
  InvestmentEntryKey,
} from './character';
import type {
  CalibrationOverrides,
  EffectBlock,
  EngineOverrides,
  LintDiagnostic,
} from './effects';
import type { AgentRank, Attribute, Specialty } from './enums';
import type { EndgameStageSlot, SelectableBuffOption } from './rotations';
import type {
  AgentInvestment,
  MindscapeLevel,
  PotentialLevel,
  ResolvedAgentInvestment,
  TierListParams,
  WEnginePhase,
} from './user';

export interface CompactTeamSummary {
  teamId: number;
  characterIds: [string, string, string];
  totalStrength: number;
  highlightedCount?: number;
  /** 1-indexed rank within the active roster pool (All / Released / Built) before Pin/Ban/Search/Attr/Spec filters. */
  overallRank?: number;
}

export interface TeamAgentInvestmentEntryBreakdown {
  key: InvestmentEntryKey;
  label: string;
  sign: InvestmentContributionSign;
  mode: InvestmentContributionMode;
  delta: number;
  summary?: string;
}

export interface TeamAgentInvestmentBreakdown {
  characterId: string;
  rank: AgentRank;
  baselineMindscape: MindscapeLevel;
  baselineWEnginePhase?: WEnginePhase;
  baselineHasSigWEngine?: boolean;
  baselinePotential?: PotentialLevel;
  mindscape: MindscapeLevel;
  wEnginePhase?: WEnginePhase;
  hasSigWEngine: boolean;
  potential?: PotentialLevel;
  hasPotentials?: boolean;
  isModified: boolean;
  summaryLabel: string;
  totalDelta: number;
  entries: TeamAgentInvestmentEntryBreakdown[];
}

export interface CharacterInvestmentTierImpact {
  key: InvestmentEntryKey;
  deltaTierScore: number;
  deltaTierScorePct: number | null;
  fromTierScore: number;
  toTierScore: number;
}

export interface CharacterInvestmentBreakdownRequest {
  characterId: string;
  builtCharacterIds?: string[];
  tierListParams: TierListParams;
  investments?: Record<string, AgentInvestment>;
  applyInvestments?: boolean;
}

export interface CharacterInvestmentBreakdownResult {
  characterId: string;
  baselineTierScore: number;
  currentTierScore: number;
  baselineZero: boolean;
  summary: {
    deltaTierScore: number;
    deltaTierScorePct: number | null;
    fromTierScore: number;
    toTierScore: number;
  };
  tiers: Partial<Record<InvestmentEntryKey, CharacterInvestmentTierImpact>>;
  computeTimeMs: number;
}

export interface EndgameEffectEvaluation {
  index: number;
  id?: string;
  label?: string;
  type: EffectBlock['type'];
  enabled: boolean;
  rawScore: number;
  score: number;
  compiledFormula: string;
  summary: string;
}

export interface EndgameBuffOptionEvaluation {
  id: string;
  name: string;
  description?: string;
  isChosen: boolean;
  rawScore: number;
  clampedScore: number;
  effects: EndgameEffectEvaluation[];
}

export interface EndgameStageBreakdown {
  slotId: string;
  slotName: string;
  bossName?: string;
  weak: Attribute[];
  resistant: Attribute[];
  resistantDmgPct: 20 | 40;
  stunDurationSec: number;
  stunDmgMultPct: number;
  dazeBarPct: number;
  stunProfileDelta: number;
  stunProfileFormula: string;
  weakBonus: number;
  resistantPenalty: number;
  elementMatchupTotal: number;
  stageEffects: EndgameEffectEvaluation[];
  stageEffectsTotal: number;
  slotBonus: number;
  chosenBuffOptionId?: string;
  chosenBuffOptionName?: string;
  chosenBuffBonus: number;
  buffOptions: EndgameBuffOptionEvaluation[];
  effectiveStrength: number;
}

export interface EndgameBreakdownContext {
  slot: EndgameStageSlot;
  buffOptions?: SelectableBuffOption[];
  chosenBuffOptionId?: string;
  trialInvestmentMode?: 'm0w1';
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

  sumInvestment: number;
  sumInvestmentByAgent: [number, number, number];
  investmentDetailsByAgent?: [
    TeamAgentInvestmentBreakdown,
    TeamAgentInvestmentBreakdown,
    TeamAgentInvestmentBreakdown,
  ];

  damageCrowdingFactor: number;
  highlightedCount: number;

  endgameStage?: EndgameStageBreakdown;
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
  allowedCharacterIds?: string[];
  allowAgentReuseAcrossSlots?: boolean;
  trialInvestmentMode?: 'm0w1';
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
  perSlotTopAssignments?: DistinctTeamsSlotAssignment[][];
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
  /** Highest representative team strength across evaluated agents (used as the denominator for maxTeamStrengthTierScore). */
  maxRepStrength?: number;
  resolvedMetaThreshold?: number;
  autoThresholdsByPercent?: Record<string, number>;
  computeTimeMs: number;
}

export interface EndgameTierListPresetInput {
  presetId: string;
  presetName: string;
  request: DistinctTeamsRequest;
}

export interface EndgameTierListRequest {
  tierListParams: TierListParams;
  presets: EndgameTierListPresetInput[];
}

export interface EndgameTierSlotDetail {
  presetId: string;
  presetName: string;
  bestSlotName: string;
  bestEffectiveStrength: number;
  bestTeam: CompactTeamSummary | null;
}

export interface EndgameTierListResult extends TierListResult {
  presetNames: string[];
  slotDetailsByCharId?: Record<string, EndgameTierSlotDetail[]>;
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
  whatIfInvestments?: Record<string, AgentInvestment>;
  recommendations: WhoToBuildRecommendation[];
  combinedMetaTeamsCount?: number;
  combinedBestTeams?: CompactTeamSummary[];
  pairedMetaTeamsCount?: number;
  pairedBestTeams?: CompactTeamSummary[];
  accountStrengthBefore?: AccountStrengthSummary;
  accountStrengthAfter?: AccountStrengthSummary;
  deltaAccountStrength?: number;
  computeTimeMs: number;
}

export interface WhoToBuildResult {
  recommendations: WhoToBuildRecommendation[];
  whatIfSimulation?: WhatIfSimulationResult;
  computeTimeMs: number;
}

export type PullAdvisorCategory = 'horizontal' | 'vertical';

export type PullUpgradeKind =
  | 'newAgent'
  | 'sigWEngine'
  | 'mindscape'
  | 'mindscapeJump'
  | 'comboUpgrade'
  | 'potential';

export interface PullAdvisorImprovedTeam {
  teamId: number;
  characterIds: [string, string, string];
  beforeStrength: number | null;
  afterStrength: number;
  deltaStrength: number;
}

export interface PullUpgradeOption {
  id: string;
  category: PullAdvisorCategory;
  upgradeKind: PullUpgradeKind;
  characterId: string;
  label: string;
  pullCost: number;
  costLabel: string;
  fromInvestment: ResolvedAgentInvestment | null;
  toInvestment: ResolvedAgentInvestment;

  baselineTop3Strength: number;
  newTop3Strength: number;
  deltaTop3Strength: number;
  deltaTop3PerPull: number;
  baselineSlotCount: number;
  evaluatedSlotCount: number;
  unlockedNewSquadSlot: boolean;

  baselinePeakStrength: number;
  newPeakStrength: number;
  deltaPeakStrength: number;

  baselineMetaTeamsCount: number;
  newMetaTeamsCount: number;
  deltaMetaTeamsCount: number;

  newTop3Lineup: DistinctTeamsCombination | null;
  topImprovedTeams: PullAdvisorImprovedTeam[];

  tier?: string;
  tierScore?: number;
  characterMetaTeamsCount?: number;
  characterMaxTeamStrength?: number;

  accountStrengthBefore?: number;
  accountStrengthAfter?: number;
  deltaAccountStrength?: number;
  deltaAccountStrengthPerPull?: number;
  accountStrengthElementDeltas?: Record<string, number>;
  accountStrengthPillarDeltas?: Record<string, number>;

  baselineTier?: string;
  baselineTierScore?: number;
  newTier?: string;
  newTierScore?: number;
  deltaTierScore?: number;
  deltaTierScorePct?: number;
  deltaTierScorePctPerPull?: number;
  deltaTierScoreBaselinePct?: number;
  baselineInvestmentLabel?: string;
  charMaxTeamStrengthBefore?: number;
  charMaxTeamStrengthAfter?: number;
  charDeltaMaxTeamStrength?: number;
  charMetaTeamsBefore?: number;
  charMetaTeamsAfter?: number;
  charDeltaMetaTeams?: number;
}

export interface SynergyDuoRecommendation {
  id: string;
  characterIds: [string, string];
  investments: [ResolvedAgentInvestment, ResolvedAgentInvestment];
  pullCost: number;
  costLabel: string;
  baselineScore: number;
  deltaA: number;
  deltaB: number;
  separateDelta: number;
  combinedDelta: number;
  combinedPerPull: number;
  totalSynergy: number;
  squadSynergy: number;
  synergyBonus: number;
  beatsSoloPerPull: boolean;
  bestTeammateId?: string;
  bestSharedTeamStrength?: number;
  unlockedFirstClear?: boolean;
}

export interface GeneralPullAdvisorRequest {
  tierListParams: TierListParams;
  accountBenchmark?: AccountBenchmarkConfig;
  includeHorizontal?: boolean;
  includeVertical?: boolean;
  includeUnreleased?: boolean;
  includeSynergyDuos?: boolean;
  candidateIds?: string[];
  verticalCharacterIds?: string[];
  maxNeutralSlots?: number;
}

export interface GeneralPullAdvisorResult {
  baselineTop3Strength: number;
  baselinePeakStrength: number;
  baselineMetaTeamsCount: number;
  baselineSlotCount: number;
  resolvedMetaThreshold: number;
  baselineTop3Lineup: DistinctTeamsCombination | null;
  accountStrength?: AccountStrengthSummary;
  options: PullUpgradeOption[];
  horizontalOptions: PullUpgradeOption[];
  verticalOptions: PullUpgradeOption[];
  synergyDuos?: SynergyDuoRecommendation[];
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

export interface EndgamePresetBreakdownEntry {
  presetId: string;
  presetName: string;
  deltaSortScore: number;
  deltaTotalStrength: number;
  deltaMinStrength?: number;
  unlockedFirstClear: boolean;
  improvedSlotNames: string[];
  bestLineup?: DistinctTeamsCombination | null;
}

export interface EndgameWhoToBuildRequest {
  presetId: string;
  presetName: string;
  request: DistinctTeamsRequest;
  combinedPresets?: EndgameTierListPresetInput[];
  candidateIds?: string[];
  whatIfCandidateIds?: string[];
  whatIfInvestments?: Record<string, AgentInvestment>;
  includeUnreleased?: boolean;
  includeVerticalUpgrades?: boolean;
  includeSynergyDuos?: boolean;
  verticalCharacterIds?: string[];
}

export interface EndgameWhoToBuildEntry {
  characterId: string;
  baselineSortScore: number;
  newSortScore: number;
  deltaSortScore: number;
  baselineTotalStrength: number;
  newTotalStrength: number;
  deltaTotalStrength: number;
  baselineMinStrength: number;
  newMinStrength: number;
  deltaMinStrength: number;
  unlockedFirstClear: boolean;
  improvedSlotNames: string[];
  bestLineup: DistinctTeamsCombination | null;
  perPresetBreakdown?: EndgamePresetBreakdownEntry[];
}

export interface EndgameVerticalUpgradeEntry extends EndgameWhoToBuildEntry {
  id: string;
  upgradeKind: PullUpgradeKind;
  label: string;
  fromInvestment: ResolvedAgentInvestment;
  toInvestment: ResolvedAgentInvestment;
  pullCost: number;
  costLabel: string;
  deltaSortScorePerPull: number;
  deltaTotalStrengthPerPull: number;
}

export interface EndgameWhoToBuildResult {
  presetId: string;
  presetName: string;
  baselineCombination: DistinctTeamsCombination | null;
  baselineCombinationsByPreset?: Array<{
    presetId: string;
    presetName: string;
    combination: DistinctTeamsCombination | null;
  }>;
  recommendations: EndgameWhoToBuildEntry[];
  verticalRecommendations?: EndgameVerticalUpgradeEntry[];
  horizontalTwoPullRecommendations?: EndgameVerticalUpgradeEntry[];
  synergyDuos?: SynergyDuoRecommendation[];
  whatIfResult?: {
    candidateIds: string[];
    whatIfInvestments?: Record<string, AgentInvestment>;
    combination: DistinctTeamsCombination | null;
    deltaSortScore: number;
    deltaTotalStrength: number;
    deltaMinStrength: number;
    unlockedFirstClear: boolean;
    improvedSlotNames?: string[];
    perPresetBreakdown?: EndgamePresetBreakdownEntry[];
  };
  computeTimeMs: number;
}

export interface SandboxTeamRequest {
  characterIds: [string, string, string];
  effects: EffectBlock[];
  slotInvestments?: Partial<Record<string, AgentInvestment>>;
  applyInvestments?: boolean;
  calibrationOverrides?: CalibrationOverrides;
  engineOverrides?: EngineOverrides;
  preserveSlotOrder?: boolean;
}

export interface SandboxEffectEvaluation {
  index: number;
  id?: string;
  label?: string;
  type: EffectBlock['type'];
  enabled: boolean;
  score: number;
  compiledFormula: string;
  summary: string;
  diagnostics: LintDiagnostic[];
}

export interface SandboxVariableEntry {
  key: string;
  value: number | boolean | string;
}

export interface SandboxTeamResult {
  orderedCharacterIds: [string, string, string];
  breakdown: TeamScoreBreakdown;
  sandboxEffectsScore: number;
  effectEvaluations: SandboxEffectEvaluation[];
  teamVariables: SandboxVariableEntry[];
  perCharVariables: Array<{
    characterId: string;
    characterName: string;
    variables: SandboxVariableEntry[];
  }>;
  computeTimeMs: number;
}

export interface AbBalanceDiffRequest {
  draftCharacters: Character[];
  draftCalibrationOverrides?: CalibrationOverrides;
  draftEngineOverrides?: EngineOverrides;
  draftInvestments?: Record<string, AgentInvestment>;
  draftApplyInvestments?: boolean;
  baselineInvestments?: Record<string, AgentInvestment>;
  baselineApplyInvestments?: boolean;
  tierListParams: TierListParams;
  /** Optional Tier List parameters evaluated only on the Draft side of the A/B diff. */
  draftTierListParams?: TierListParams;
  endgameRequest?: {
    presetId: string;
    presetName: string;
    request: DistinctTeamsRequest;
  };
  onlyIncludeBuilt?: boolean;
  onlyIncludeReleased?: boolean;
}

export interface AbTierMoverEntry {
  characterId: string;
  oldTier: string;
  newTier: string;
  oldTierScore: number;
  newTierScore: number;
  deltaTierScore: number;
  oldMetaTeams: number;
  newMetaTeams: number;
  deltaMetaTeams: number;
}

export interface AbTeamShakeupEntry {
  key: string;
  characterIds: [string, string, string];
  oldRank: number | null;
  newRank: number | null;
  rankDelta: number | null;
  oldStrength: number | null;
  newStrength: number | null;
  deltaStrength: number;
}

export interface AbEndgameClearDiff {
  presetId: string;
  presetName: string;
  baselineTotalStrength: number | null;
  draftTotalStrength: number | null;
  deltaTotalStrength: number;
  baselineMinStrength: number | null;
  draftMinStrength: number | null;
  deltaMinStrength: number;
  baselineCombination: DistinctTeamsCombination | null;
  draftCombination: DistinctTeamsCombination | null;
}

export interface AbBalanceDiffResult {
  tierMovers: AbTierMoverEntry[];
  topTeamShakeups: AbTeamShakeupEntry[];
  endgameDiff?: AbEndgameClearDiff;
  computeTimeMs: number;
}
