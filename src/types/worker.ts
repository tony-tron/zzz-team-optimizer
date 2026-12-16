import type { AccountBenchmarkConfig } from './accountBenchmark';
import type { Character } from './character';
import type {
  CalibrationOverrides,
  FormulaScope,
  LintDiagnostic,
} from './effects';
import type {
  AbBalanceDiffRequest,
  AbBalanceDiffResult,
  CharacterInvestmentBreakdownRequest,
  CharacterInvestmentBreakdownResult,
  DistinctTeamsRequest,
  DistinctTeamsResult,
  EndgameBreakdownContext,
  EndgameTierListRequest,
  EndgameTierListResult,
  EndgameWhoToBuildRequest,
  EndgameWhoToBuildResult,
  EngineComputeStats,
  GeneralPullAdvisorRequest,
  GeneralPullAdvisorResult,
  SandboxTeamRequest,
  SandboxTeamResult,
  TeamFilterQuery,
  TeamQueryResult,
  TeamScoreBreakdown,
  TierListParamsInput,
  TierListResult,
  UniversalEffectsInput,
  WhoToBuildResult,
} from './optimizer';
import type { AgentInvestment } from './user';

export type WorkerRequestPayload =
  | {
      type: 'INIT_ENGINE';
      characters: Character[];
      builtIds: string[];
      universalEffects?: UniversalEffectsInput;
      metaStrengthThreshold?: number;
      investments?: Record<string, AgentInvestment>;
      applyInvestments?: boolean;
      calibrationOverrides?: CalibrationOverrides;
    }
  | {
      type: 'UPDATE_CHARACTER';
      character: Character;
    }
  | {
      type: 'SET_UNIVERSAL_EFFECTS';
      universalEffects: UniversalEffectsInput;
    }
  | {
      type: 'SET_INVESTMENTS';
      investments: Record<string, AgentInvestment>;
      applyInvestments?: boolean;
    }
  | {
      type: 'SET_ROSTER_MASKS';
      builtIds: string[];
    }
  | {
      type: 'QUERY_TEAMS';
      query: TeamFilterQuery;
    }
  | {
      type: 'GET_TEAM_BREAKDOWN';
      teamId: number;
      includeTeamStats?: boolean;
      stageContext?: EndgameBreakdownContext;
    }
  | {
      type: 'COMPUTE_TIER_LIST';
      params: TierListParamsInput;
    }
  | {
      type: 'COMPUTE_ENDGAME_TIER_LIST';
      request: EndgameTierListRequest;
    }
  | {
      type: 'COMPUTE_WHO_TO_BUILD';
      params: TierListParamsInput;
      candidateIds: string[];
      whatIfCandidateIds?: string[];
      whatIfInvestments?: Record<string, AgentInvestment>;
      accountBenchmark?: AccountBenchmarkConfig;
    }
  | {
      type: 'COMPUTE_GENERAL_PULL_ADVISOR';
      request: GeneralPullAdvisorRequest;
    }
  | {
      type: 'COMPUTE_CHARACTER_INVESTMENT_BREAKDOWN';
      request: CharacterInvestmentBreakdownRequest;
    }
  | {
      type: 'COMPUTE_ENDGAME_WHO_TO_BUILD';
      request: EndgameWhoToBuildRequest;
    }
  | {
      type: 'EVALUATE_SANDBOX_TEAM';
      request: SandboxTeamRequest;
    }
  | {
      type: 'RUN_AB_BALANCE_DIFF';
      request: AbBalanceDiffRequest;
    }
  | {
      type: 'SOLVE_DISTINCT_TEAMS';
      request: DistinctTeamsRequest;
    }
  | {
      type: 'LINT_FORMULA';
      expression: string;
      scope: FormulaScope;
    };

export type WorkerRequest = WorkerRequestPayload & {
  requestId: string;
};

export type WorkerResponseMap = {
  INIT_ENGINE: EngineComputeStats;
  UPDATE_CHARACTER: EngineComputeStats;
  SET_UNIVERSAL_EFFECTS: EngineComputeStats;
  SET_INVESTMENTS: EngineComputeStats;
  SET_ROSTER_MASKS: { builtCount: number; computeTimeMs: number };
  QUERY_TEAMS: TeamQueryResult;
  GET_TEAM_BREAKDOWN: TeamScoreBreakdown | null;
  COMPUTE_TIER_LIST: TierListResult;
  COMPUTE_ENDGAME_TIER_LIST: EndgameTierListResult;
  COMPUTE_WHO_TO_BUILD: WhoToBuildResult;
  COMPUTE_GENERAL_PULL_ADVISOR: GeneralPullAdvisorResult;
  COMPUTE_CHARACTER_INVESTMENT_BREAKDOWN: CharacterInvestmentBreakdownResult;
  COMPUTE_ENDGAME_WHO_TO_BUILD: EndgameWhoToBuildResult;
  EVALUATE_SANDBOX_TEAM: SandboxTeamResult;
  RUN_AB_BALANCE_DIFF: AbBalanceDiffResult;
  SOLVE_DISTINCT_TEAMS: DistinctTeamsResult;
  LINT_FORMULA: { diagnostics: LintDiagnostic[] };
};

export type WorkerResponse<K extends keyof WorkerResponseMap = keyof WorkerResponseMap> =
  | {
      requestId: string;
      type: K;
      ok: true;
      data: WorkerResponseMap[K];
    }
  | {
      requestId: string;
      type: K;
      ok: false;
      error: string;
    };
