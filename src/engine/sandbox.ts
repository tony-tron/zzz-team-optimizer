import type {
  AbBalanceDiffRequest,
  AbBalanceDiffResult,
  AbEndgameClearDiff,
  AbTeamShakeupEntry,
  AbTierMoverEntry,
  Character,
  SandboxEffectEvaluation,
  SandboxTeamRequest,
  SandboxTeamResult,
  SandboxVariableEntry,
} from '@/types';
import { solveDistinctTeams } from './distinctTeams';
import { compileEffectBlocks, previewEffectBlock } from './effectCompiler';
import {
  OptimizerEngine,
  computeTeamScoreBreakdown,
  roundToCent,
} from './scoring';
import {
  buildCharRuntimeParams,
  createFormulaCacheContext,
  orderTeamIndices,
  TeamInstance,
  type CharRuntimeParams,
} from './team';
import { computeTierList } from './tierList';

function extractPerCharVariables(param: CharRuntimeParams): SandboxVariableEntry[] {
  const keys: Array<keyof CharRuntimeParams> = [
    'specialty',
    'attribute',
    'tags',
    'fieldTime',
    'stunBuildup',
    'stunExtension',
    'anomalyBuildup',
    'damageFocus',
    'offFieldDamage',
    'onFieldDamage',
    'physicalDamage',
    'etherDamage',
    'fireDamage',
    'iceDamage',
    'electricDamage',
    'windDamage',
    'lumifluxDamage',
    'sheerDamage',
    'basicAttack',
    'dashAttack',
    'dodgeCounter',
    'assistFollowup',
    'specialAttack',
    'exSpecialAttack',
    'chainAttack',
    'ultimate',
    'anomalyDamage',
    'shieldFocus',
    'healingFocus',
    'quickAssistFocus',
    'chainFocus',
    'chainEnablement',
    'aftershockFocus',
    'aftershockDamage',
    'exSpecialFocus',
    'energyRegenBenefit',
    'sharpnessRegenBenefit',
    'ultimateFocus',
    'ultimateEnablement',
    'hpBenefit',
    'atkBenefit',
    'defBenefit',
    'resShredBenefit',
    'defShredBenefit',
    'damageBonusBenefit',
    'lacerationDamageBonusBenefit',
    'sharpDamageBonusBenefit',
    'impactBenefit',
    'critRateBenefit',
    'critDamageBenefit',
    'critRateFocus',
    'etherVeilFocus',
    'abloomFocus',
    'abloomDamage',
    'teamSheerForce',
    'gashBuildup',
  ];

  const entries: SandboxVariableEntry[] = [];
  for (const key of keys) {
    const val = param[key];
    if (
      typeof val === 'number' ||
      typeof val === 'boolean' ||
      typeof val === 'string'
    ) {
      entries.push({ key: String(key), value: val });
    }
  }
  return entries;
}

export function evaluateSandboxTeam(
  engine: OptimizerEngine,
  request: SandboxTeamRequest
): SandboxTeamResult {
  const t0 = performance.now();
  const characters = engine.getCharacters();
  const byId = new Map<string, Character>();
  for (const c of characters) {
    byId.set(c.id, c);
  }

  const applyInvestments =
    request.applyInvestments ?? engine.getApplyInvestments();
  const baseInvestments = engine.getInvestments();
  const calibrationOverrides =
    request.calibrationOverrides ?? engine.getCalibrationOverrides();
  const engineOverrides =
    request.engineOverrides ?? engine.getEngineOverrides();

  const rawParams: [CharRuntimeParams, CharRuntimeParams, CharRuntimeParams] = [
    (() => {
      const id = request.characterIds[0];
      const char = byId.get(id);
      if (!char) throw new Error(`Unknown sandbox character "${id}"`);
      return buildCharRuntimeParams(char, 0, {
        investment: request.slotInvestments?.[id] ?? baseInvestments[id],
        applyInvestments,
        calibrationOverrides,
        engineOverrides,
      });
    })(),
    (() => {
      const id = request.characterIds[1];
      const char = byId.get(id);
      if (!char) throw new Error(`Unknown sandbox character "${id}"`);
      return buildCharRuntimeParams(char, 1, {
        investment: request.slotInvestments?.[id] ?? baseInvestments[id],
        applyInvestments,
        calibrationOverrides,
        engineOverrides,
      });
    })(),
    (() => {
      const id = request.characterIds[2];
      const char = byId.get(id);
      if (!char) throw new Error(`Unknown sandbox character "${id}"`);
      return buildCharRuntimeParams(char, 2, {
        investment: request.slotInvestments?.[id] ?? baseInvestments[id],
        applyInvestments,
        calibrationOverrides,
        engineOverrides,
      });
    })(),
  ];

  const orderedIdx: [number, number, number] = request.preserveSlotOrder
    ? [0, 1, 2]
    : orderTeamIndices([0, 1, 2], rawParams);
  const trio: [CharRuntimeParams, CharRuntimeParams, CharRuntimeParams] = [
    rawParams[orderedIdx[0]]!,
    rawParams[orderedIdx[1]]!,
    rawParams[orderedIdx[2]]!,
  ];

  const cacheCtx = createFormulaCacheContext();
  const breakdown = computeTeamScoreBreakdown(trio, request.effects, {
    cacheCtx,
    rosterSize: 3,
    includeTeamStats: true,
    calibrationOverrides,
    engineOverrides,
  });

  const team = new TeamInstance(
    trio[0],
    trio[1],
    trio[2],
    cacheCtx,
    3,
    engineOverrides
  );

  const effectEvaluations: SandboxEffectEvaluation[] = request.effects.map(
    (block, index) => {
      const preview = previewEffectBlock(block, { calibrationOverrides });
      const enabled = block.enabled !== false;
      const evaluator = enabled
        ? compileEffectBlocks([block], { calibrationOverrides })
        : () => 0;
      const score = enabled ? roundToCent(evaluator(team)) : 0;
      return {
        index,
        id: block.id,
        label: block.label,
        type: block.type,
        enabled,
        score,
        compiledFormula: preview.compiledFormula,
        summary: preview.summary,
        diagnostics: preview.diagnostics,
      };
    }
  );

  const snapshot = breakdown.teamStats ?? team.toStatsSnapshot();
  const teamVariables: SandboxVariableEntry[] = Object.entries(snapshot).map(
    ([key, value]) => ({ key, value })
  );

  const perCharVariables = [team.p1, team.p2, team.p3].map((p) => ({
    characterId: p.character.id,
    characterName: p.character.name,
    variables: extractPerCharVariables(p),
  }));

  return {
    orderedCharacterIds: [
      trio[0].character.id,
      trio[1].character.id,
      trio[2].character.id,
    ],
    breakdown,
    sandboxEffectsScore: breakdown.sum4UniversalBuff,
    effectEvaluations,
    teamVariables,
    perCharVariables,
    computeTimeMs: performance.now() - t0,
  };
}

function canonicalSquadKey(ids: readonly [string, string, string]): string {
  return [...ids].sort().join('|');
}

export function runAbBalanceDiff(
  baselineEngine: OptimizerEngine,
  request: AbBalanceDiffRequest
): AbBalanceDiffResult {
  const t0 = performance.now();

  const hasBaselineOverride =
    request.baselineInvestments !== undefined ||
    request.baselineApplyInvestments !== undefined;

  let effectiveBaselineEngine: OptimizerEngine = baselineEngine;
  if (hasBaselineOverride) {
    const baseApply =
      request.baselineApplyInvestments ??
      (request.baselineInvestments !== undefined
        ? true
        : baselineEngine.getApplyInvestments());
    const baseInvestments =
      request.baselineInvestments ??
      (baseApply ? baselineEngine.getInvestments() : {});

    // Reuse baselineEngine directly when both disable investments; otherwise spin up an isolated baseline.
    if (baseApply || baselineEngine.getApplyInvestments()) {
      effectiveBaselineEngine = new OptimizerEngine();
      effectiveBaselineEngine.init(
        baselineEngine.getCharacters(),
        baselineEngine.getBuiltIds(),
        baselineEngine.getUniversalEffects(),
        request.tierListParams.metaStrengthThreshold,
        {
          investments: baseInvestments,
          applyInvestments: baseApply,
          calibrationOverrides: baselineEngine.getCalibrationOverrides(),
          engineOverrides: baselineEngine.getEngineOverrides(),
        }
      );
    }
  }

  const draftApply =
    request.draftApplyInvestments ??
    (request.draftInvestments !== undefined
      ? true
      : baselineEngine.getApplyInvestments());
  const draftInvestments =
    request.draftInvestments ?? baselineEngine.getInvestments();
  const draftCalibrationOverrides =
    request.draftCalibrationOverrides ?? baselineEngine.getCalibrationOverrides();
  const draftEngineOverrides =
    request.draftEngineOverrides ?? baselineEngine.getEngineOverrides();

  const draftMetaThreshold = (
    request.draftTierListParams ?? request.tierListParams
  ).metaStrengthThreshold;

  const draftEngine = new OptimizerEngine();
  draftEngine.init(
    request.draftCharacters,
    baselineEngine.getBuiltIds(),
    baselineEngine.getUniversalEffects(),
    draftMetaThreshold,
    {
      investments: draftInvestments,
      applyInvestments: draftApply,
      calibrationOverrides: draftCalibrationOverrides,
      engineOverrides: draftEngineOverrides,
    }
  );

  const scopeOverrides = {
    ...(request.onlyIncludeBuilt !== undefined
      ? { onlyIncludeBuilt: request.onlyIncludeBuilt }
      : {}),
    ...(request.onlyIncludeReleased !== undefined
      ? { onlyIncludeReleased: request.onlyIncludeReleased }
      : {}),
  };

  const baseEvalTierParams = {
    ...request.tierListParams,
    ...scopeOverrides,
  };
  const draftEvalTierParams = {
    ...(request.draftTierListParams ?? request.tierListParams),
    ...scopeOverrides,
  };

  const baseTier = computeTierList(effectiveBaselineEngine, baseEvalTierParams);
  const draftTier = computeTierList(draftEngine, draftEvalTierParams);

  const baseById = new Map(baseTier.entries.map((e) => [e.characterId, e]));
  const draftById = new Map(draftTier.entries.map((e) => [e.characterId, e]));
  const allIds = new Set([...baseById.keys(), ...draftById.keys()]);

  const tierMovers: AbTierMoverEntry[] = [];
  for (const characterId of allIds) {
    const b = baseById.get(characterId);
    const d = draftById.get(characterId);
    const oldTier = b?.tier ?? '—';
    const newTier = d?.tier ?? '—';
    const oldTierScore = b?.tierScore ?? 0;
    const newTierScore = d?.tierScore ?? 0;
    const deltaTierScore = Math.round((newTierScore - oldTierScore) * 1000) / 1000;
    const oldMetaTeams = b?.numMetaTeams ?? 0;
    const newMetaTeams = d?.numMetaTeams ?? 0;
    const deltaMetaTeams = newMetaTeams - oldMetaTeams;

    if (
      oldTier !== newTier ||
      Math.abs(deltaTierScore) >= 0.001 ||
      deltaMetaTeams !== 0
    ) {
      tierMovers.push({
        characterId,
        oldTier,
        newTier,
        oldTierScore,
        newTierScore,
        deltaTierScore,
        oldMetaTeams,
        newMetaTeams,
        deltaMetaTeams,
      });
    }
  }

  tierMovers.sort(
    (a, b) =>
      Math.abs(b.deltaTierScore) - Math.abs(a.deltaTierScore) ||
      Math.abs(b.deltaMetaTeams) - Math.abs(a.deltaMetaTeams) ||
      a.characterId.localeCompare(b.characterId)
  );

  const teamQuery = {
    onlyIncludeBuilt: baseEvalTierParams.onlyIncludeBuilt,
    onlyIncludeReleased: baseEvalTierParams.onlyIncludeReleased,
    offset: 0,
    limit: 25,
  };
  const baseTop = effectiveBaselineEngine.queryTeams(teamQuery).teams;
  const draftTop = draftEngine.queryTeams(teamQuery).teams;

  const baseTopMap = new Map(
    baseTop.map((t, i) => [canonicalSquadKey(t.characterIds), { rank: i + 1, team: t }])
  );
  const draftTopMap = new Map(
    draftTop.map((t, i) => [canonicalSquadKey(t.characterIds), { rank: i + 1, team: t }])
  );

  const shakeupKeys = new Set<string>([
    ...baseTopMap.keys(),
    ...draftTopMap.keys(),
  ]);
  const topTeamShakeups: AbTeamShakeupEntry[] = [];
  for (const key of shakeupKeys) {
    const bInfo = baseTopMap.get(key);
    const dInfo = draftTopMap.get(key);
    const characterIds =
      dInfo?.team.characterIds ?? bInfo?.team.characterIds!;
    const oldRank = bInfo?.rank ?? null;
    const newRank = dInfo?.rank ?? null;
    const oldStrength = bInfo?.team.totalStrength ?? null;
    const newStrength = dInfo?.team.totalStrength ?? null;
    const deltaStrength =
      oldStrength !== null && newStrength !== null
        ? roundToCent(newStrength - oldStrength)
        : 0;
    const rankDelta =
      oldRank !== null && newRank !== null ? oldRank - newRank : null;

    topTeamShakeups.push({
      key,
      characterIds,
      oldRank,
      newRank,
      rankDelta,
      oldStrength,
      newStrength,
      deltaStrength,
    });
  }

  topTeamShakeups.sort((a, b) => {
    const ar = a.newRank ?? 999;
    const br = b.newRank ?? 999;
    if (ar !== br) return ar - br;
    return (a.oldRank ?? 999) - (b.oldRank ?? 999);
  });

  let endgameDiff: AbEndgameClearDiff | undefined;
  if (request.endgameRequest) {
    const egReq = { ...request.endgameRequest.request, maxOptions: 1 };
    const baseCombo =
      solveDistinctTeams(effectiveBaselineEngine, egReq).combinations[0] ?? null;
    const draftCombo =
      solveDistinctTeams(draftEngine, egReq).combinations[0] ?? null;

    const baselineTotalStrength = baseCombo?.totalStrength ?? null;
    const draftTotalStrength = draftCombo?.totalStrength ?? null;
    const baselineMinStrength = baseCombo?.minStrength ?? null;
    const draftMinStrength = draftCombo?.minStrength ?? null;

    endgameDiff = {
      presetId: request.endgameRequest.presetId,
      presetName: request.endgameRequest.presetName,
      baselineTotalStrength,
      draftTotalStrength,
      deltaTotalStrength: roundToCent(
        (draftTotalStrength ?? 0) - (baselineTotalStrength ?? 0)
      ),
      baselineMinStrength,
      draftMinStrength,
      deltaMinStrength: roundToCent(
        (draftMinStrength ?? 0) - (baselineMinStrength ?? 0)
      ),
      baselineCombination: baseCombo,
      draftCombination: draftCombo,
    };
  }

  return {
    tierMovers,
    topTeamShakeups,
    ...(endgameDiff ? { endgameDiff } : {}),
    computeTimeMs: performance.now() - t0,
  };
}
