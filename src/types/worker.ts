import type { Character } from './character';
import type { FormulaScope, LintDiagnostic } from './effects';
import type {
  DistinctTeamsRequest,
  DistinctTeamsResult,
  EngineComputeStats,
  TeamFilterQuery,
  TeamQueryResult,
  TeamScoreBreakdown,
  TierListParamsInput,
  TierListResult,
  UniversalEffectsInput,
  WhoToBuildResult,
} from './optimizer';

export type WorkerRequestPayload =
  | {
      type: 'INIT_ENGINE';
      characters: Character[];
      builtIds: string[];
      universalEffects?: UniversalEffectsInput;
      metaStrengthThreshold?: number;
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
    }
  | {
      type: 'COMPUTE_TIER_LIST';
      params: TierListParamsInput;
    }
  | {
      type: 'COMPUTE_WHO_TO_BUILD';
      params: TierListParamsInput;
      candidateIds: string[];
      whatIfCandidateIds?: string[];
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
  SET_ROSTER_MASKS: { builtCount: number; computeTimeMs: number };
  QUERY_TEAMS: TeamQueryResult;
  GET_TEAM_BREAKDOWN: TeamScoreBreakdown | null;
  COMPUTE_TIER_LIST: TierListResult;
  COMPUTE_WHO_TO_BUILD: WhoToBuildResult;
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
