import type {
  AbBalanceDiffRequest,
  AbBalanceDiffResult,
  AccountBenchmarkConfig,
  AgentInvestment,
  CalibrationOverrides,
  Character,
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
  FormulaScope,
  GeneralPullAdvisorRequest,
  GeneralPullAdvisorResult,
  LintDiagnostic,
  SandboxTeamRequest,
  SandboxTeamResult,
  TeamFilterQuery,
  TeamQueryResult,
  TeamScoreBreakdown,
  TierListParamsInput,
  TierListResult,
  UniversalEffectsInput,
  WhoToBuildResult,
  WorkerRequest,
  WorkerRequestPayload,
  WorkerResponse,
  WorkerResponseMap,
} from '@/types';
import {
  createEngineWorkerHandler,
  type EngineWorkerHandler,
} from './requestHandler';

export interface OptimizerClientOptions {
  /** Force in-thread execution even in browser environments with Worker support. */
  forceInThread?: boolean;
}

interface PendingRequest<K extends keyof WorkerResponseMap = keyof WorkerResponseMap> {
  resolve: (value: WorkerResponseMap[K]) => void;
  reject: (reason?: unknown) => void;
}

export class OptimizerClient {
  private worker: Worker | null = null;
  private fallbackHandler: EngineWorkerHandler | null = null;
  private nextId = 1;
  private readonly pending = new Map<string, PendingRequest>();
  private disposed = false;

  constructor(options?: OptimizerClientOptions) {
    const canUseWorker =
      !options?.forceInThread && typeof Worker !== 'undefined';

    if (canUseWorker) {
      try {
        const worker = new Worker(
          new URL('./optimizer.worker.ts', import.meta.url),
          { type: 'module' }
        );
        worker.addEventListener(
          'message',
          (event: MessageEvent<WorkerResponse>) => {
            this.handleWorkerResponse(event.data);
          }
        );
        worker.addEventListener('error', (err) => {
          const error =
            err instanceof ErrorEvent
              ? new Error(err.message || 'Optimizer worker error')
              : new Error('Optimizer worker error');
          for (const [, entry] of this.pending) {
            entry.reject(error);
          }
          this.pending.clear();
        });
        this.worker = worker;
      } catch {
        this.fallbackHandler = createEngineWorkerHandler();
      }
    } else {
      this.fallbackHandler = createEngineWorkerHandler();
    }
  }

  get isWorkerMode(): boolean {
    return this.worker !== null;
  }

  private handleWorkerResponse(response: WorkerResponse): void {
    const entry = this.pending.get(response.requestId);
    if (!entry) return;
    this.pending.delete(response.requestId);
    if (response.ok) {
      entry.resolve(response.data);
    } else {
      entry.reject(new Error(response.error));
    }
  }

  request<P extends WorkerRequestPayload>(
    payload: P
  ): Promise<WorkerResponseMap[P['type']]> {
    if (this.disposed) {
      return Promise.reject(new Error('OptimizerClient has been disposed'));
    }

    const requestId = `req-${this.nextId++}`;
    const fullRequest = { ...payload, requestId } as WorkerRequest;

    if (this.worker) {
      return new Promise<WorkerResponseMap[P['type']]>((resolve, reject) => {
        this.pending.set(requestId, {
          resolve: resolve as (v: unknown) => void,
          reject,
        });
        this.worker!.postMessage(fullRequest);
      });
    }

    if (!this.fallbackHandler) {
      this.fallbackHandler = createEngineWorkerHandler();
    }
    const response = this.fallbackHandler.handle(fullRequest);
    if (response.ok) {
      return Promise.resolve(response.data as WorkerResponseMap[P['type']]);
    }
    return Promise.reject(new Error(response.error));
  }

  initEngine(
    characters: Character[],
    builtIds: string[],
    universalEffects?: UniversalEffectsInput,
    metaStrengthThreshold?: number,
    options?: {
      investments?: Record<string, AgentInvestment>;
      applyInvestments?: boolean;
      calibrationOverrides?: CalibrationOverrides;
    }
  ): Promise<EngineComputeStats> {
    return this.request({
      type: 'INIT_ENGINE',
      characters,
      builtIds,
      universalEffects,
      metaStrengthThreshold,
      ...(options?.investments ? { investments: options.investments } : {}),
      ...(options?.applyInvestments !== undefined
        ? { applyInvestments: options.applyInvestments }
        : {}),
      ...(options?.calibrationOverrides
        ? { calibrationOverrides: options.calibrationOverrides }
        : {}),
    });
  }

  updateCharacter(character: Character): Promise<EngineComputeStats> {
    return this.request({
      type: 'UPDATE_CHARACTER',
      character,
    });
  }

  setUniversalEffects(
    universalEffects: UniversalEffectsInput
  ): Promise<EngineComputeStats> {
    return this.request({
      type: 'SET_UNIVERSAL_EFFECTS',
      universalEffects,
    });
  }

  setInvestments(
    investments: Record<string, AgentInvestment>,
    applyInvestments = true
  ): Promise<EngineComputeStats> {
    return this.request({
      type: 'SET_INVESTMENTS',
      investments,
      applyInvestments,
    });
  }

  setRosterMasks(
    builtIds: string[]
  ): Promise<{ builtCount: number; computeTimeMs: number }> {
    return this.request({
      type: 'SET_ROSTER_MASKS',
      builtIds,
    });
  }

  queryTeams(query: TeamFilterQuery): Promise<TeamQueryResult> {
    return this.request({
      type: 'QUERY_TEAMS',
      query,
    });
  }

  getTeamBreakdown(
    teamId: number,
    includeTeamStats = false,
    stageContext?: EndgameBreakdownContext
  ): Promise<TeamScoreBreakdown | null> {
    return this.request({
      type: 'GET_TEAM_BREAKDOWN',
      teamId,
      includeTeamStats,
      ...(stageContext ? { stageContext } : {}),
    });
  }

  computeTierList(params: TierListParamsInput): Promise<TierListResult> {
    return this.request({
      type: 'COMPUTE_TIER_LIST',
      params,
    });
  }

  computeEndgameTierList(
    request: EndgameTierListRequest
  ): Promise<EndgameTierListResult> {
    return this.request({
      type: 'COMPUTE_ENDGAME_TIER_LIST',
      request,
    });
  }

  computeWhoToBuild(
    params: TierListParamsInput,
    candidateIds: string[],
    whatIfCandidateIds?: string[],
    whatIfInvestments?: Record<string, AgentInvestment>,
    accountBenchmark?: AccountBenchmarkConfig
  ): Promise<WhoToBuildResult> {
    return this.request({
      type: 'COMPUTE_WHO_TO_BUILD',
      params,
      candidateIds,
      whatIfCandidateIds,
      ...(whatIfInvestments ? { whatIfInvestments } : {}),
      ...(accountBenchmark ? { accountBenchmark } : {}),
    });
  }

  computeGeneralPullAdvisor(
    request: GeneralPullAdvisorRequest
  ): Promise<GeneralPullAdvisorResult> {
    return this.request({
      type: 'COMPUTE_GENERAL_PULL_ADVISOR',
      request,
    });
  }

  computeCharacterInvestmentBreakdown(
    request: CharacterInvestmentBreakdownRequest
  ): Promise<CharacterInvestmentBreakdownResult> {
    return this.request({
      type: 'COMPUTE_CHARACTER_INVESTMENT_BREAKDOWN',
      request,
    });
  }

  computeEndgameWhoToBuild(
    request: EndgameWhoToBuildRequest
  ): Promise<EndgameWhoToBuildResult> {
    return this.request({
      type: 'COMPUTE_ENDGAME_WHO_TO_BUILD',
      request,
    });
  }

  evaluateSandboxTeam(request: SandboxTeamRequest): Promise<SandboxTeamResult> {
    return this.request({
      type: 'EVALUATE_SANDBOX_TEAM',
      request,
    });
  }

  runAbBalanceDiff(request: AbBalanceDiffRequest): Promise<AbBalanceDiffResult> {
    return this.request({
      type: 'RUN_AB_BALANCE_DIFF',
      request,
    });
  }

  solveDistinctTeams(
    request: DistinctTeamsRequest
  ): Promise<DistinctTeamsResult> {
    return this.request({
      type: 'SOLVE_DISTINCT_TEAMS',
      request,
    });
  }

  async lintFormula(
    expression: string,
    scope: FormulaScope = 'team'
  ): Promise<LintDiagnostic[]> {
    const res = await this.request({
      type: 'LINT_FORMULA',
      expression,
      scope,
    });
    return res.diagnostics;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    const err = new Error('OptimizerClient disposed');
    for (const [, entry] of this.pending) {
      entry.reject(err);
    }
    this.pending.clear();
  }
}

export function createOptimizerClient(
  options?: OptimizerClientOptions
): OptimizerClient {
  return new OptimizerClient(options);
}
