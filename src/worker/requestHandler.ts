import {
  computeCharacterInvestmentBreakdown,
  computeEndgameTierList,
  computeEndgameWhoToBuild,
  computeGeneralPullAdvisor,
  computeTierList,
  computeWhoToBuild,
  createOptimizerEngine,
  evaluateSandboxTeam,
  lintFormula,
  runAbBalanceDiff,
  solveDistinctTeams,
  type OptimizerEngine,
} from '@/engine';
import type {
  WorkerRequest,
  WorkerResponse,
  WorkerResponseMap,
} from '@/types';

export class EngineWorkerHandler {
  private readonly engine: OptimizerEngine = createOptimizerEngine();

  handle(request: WorkerRequest): WorkerResponse {
    try {
      switch (request.type) {
        case 'INIT_ENGINE': {
          const data = this.engine.init(
            request.characters,
            request.builtIds,
            request.universalEffects ?? [],
            request.metaStrengthThreshold ?? 12,
            {
              investments: request.investments,
              applyInvestments: request.applyInvestments ?? true,
              calibrationOverrides: request.calibrationOverrides,
            }
          );
          return this.ok(request.requestId, 'INIT_ENGINE', data);
        }
        case 'UPDATE_CHARACTER': {
          const data = this.engine.updateCharacter(request.character);
          return this.ok(request.requestId, 'UPDATE_CHARACTER', data);
        }
        case 'SET_UNIVERSAL_EFFECTS': {
          const data = this.engine.setUniversalEffects(request.universalEffects);
          return this.ok(request.requestId, 'SET_UNIVERSAL_EFFECTS', data);
        }
        case 'SET_INVESTMENTS': {
          const data = this.engine.setInvestments(
            request.investments,
            request.applyInvestments ?? true
          );
          return this.ok(request.requestId, 'SET_INVESTMENTS', data);
        }
        case 'SET_ROSTER_MASKS': {
          const data = this.engine.setBuiltIds(request.builtIds);
          return this.ok(request.requestId, 'SET_ROSTER_MASKS', data);
        }
        case 'QUERY_TEAMS': {
          const data = this.engine.queryTeams(request.query);
          return this.ok(request.requestId, 'QUERY_TEAMS', data);
        }
        case 'GET_TEAM_BREAKDOWN': {
          const data = this.engine.getTeamBreakdown(
            request.teamId,
            request.includeTeamStats ?? false,
            undefined,
            request.stageContext
          );
          return this.ok(request.requestId, 'GET_TEAM_BREAKDOWN', data);
        }
        case 'COMPUTE_TIER_LIST': {
          const data = computeTierList(this.engine, request.params);
          if (data.resolvedMetaThreshold !== undefined) {
            this.engine.setMetaStrengthThreshold(data.resolvedMetaThreshold);
          }
          return this.ok(request.requestId, 'COMPUTE_TIER_LIST', data);
        }
        case 'COMPUTE_ENDGAME_TIER_LIST': {
          const data = computeEndgameTierList(this.engine, request.request);
          return this.ok(request.requestId, 'COMPUTE_ENDGAME_TIER_LIST', data);
        }
        case 'COMPUTE_WHO_TO_BUILD': {
          const data = computeWhoToBuild(
            this.engine,
            request.params,
            request.candidateIds,
            request.whatIfCandidateIds,
            request.whatIfInvestments,
            request.accountBenchmark
          );
          return this.ok(request.requestId, 'COMPUTE_WHO_TO_BUILD', data);
        }
        case 'COMPUTE_GENERAL_PULL_ADVISOR': {
          const data = computeGeneralPullAdvisor(this.engine, request.request);
          return this.ok(request.requestId, 'COMPUTE_GENERAL_PULL_ADVISOR', data);
        }
        case 'COMPUTE_CHARACTER_INVESTMENT_BREAKDOWN': {
          const data = computeCharacterInvestmentBreakdown(
            this.engine,
            request.request
          );
          return this.ok(
            request.requestId,
            'COMPUTE_CHARACTER_INVESTMENT_BREAKDOWN',
            data
          );
        }
        case 'COMPUTE_ENDGAME_WHO_TO_BUILD': {
          const data = computeEndgameWhoToBuild(this.engine, request.request);
          return this.ok(request.requestId, 'COMPUTE_ENDGAME_WHO_TO_BUILD', data);
        }
        case 'EVALUATE_SANDBOX_TEAM': {
          const data = evaluateSandboxTeam(this.engine, request.request);
          return this.ok(request.requestId, 'EVALUATE_SANDBOX_TEAM', data);
        }
        case 'RUN_AB_BALANCE_DIFF': {
          const data = runAbBalanceDiff(this.engine, request.request);
          return this.ok(request.requestId, 'RUN_AB_BALANCE_DIFF', data);
        }
        case 'SOLVE_DISTINCT_TEAMS': {
          const data = solveDistinctTeams(this.engine, request.request);
          return this.ok(request.requestId, 'SOLVE_DISTINCT_TEAMS', data);
        }
        case 'LINT_FORMULA': {
          const diagnostics = lintFormula(request.expression, request.scope);
          return this.ok(request.requestId, 'LINT_FORMULA', { diagnostics });
        }
      }
    } catch (err) {
      return {
        requestId: request.requestId,
        type: request.type,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private ok<K extends keyof WorkerResponseMap>(
    requestId: string,
    type: K,
    data: WorkerResponseMap[K]
  ): WorkerResponse<K> {
    return {
      requestId,
      type,
      ok: true,
      data,
    };
  }
}

export function createEngineWorkerHandler(): EngineWorkerHandler {
  return new EngineWorkerHandler();
}
