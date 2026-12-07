import type {
  CompactTeamSummary,
  DistinctTeamsCombination,
  DistinctTeamsRequest,
  EndgameWhoToBuildEntry,
  EndgameWhoToBuildRequest,
  EndgameWhoToBuildResult,
  TierListParams,
  WhatIfSimulationResult,
  WhoToBuildRecommendation,
  WhoToBuildResult,
} from '@/types';
import { cloneMask, hasBit, setBit } from './bitset';
import { precomputeEndgameSlotCache, solveDistinctTeams } from './distinctTeams';
import { roundToCent, type OptimizerEngine } from './scoring';
import { computeTierList, resolveEffectiveMetaThreshold } from './tierList';

function lowestTierName(params: TierListParams): string {
  if (params.breakpoints.length === 0) return 'Tier 4';
  const sorted = [...params.breakpoints].sort((a, b) => a.minScore - b.minScore);
  return sorted[0]?.tier ?? 'Tier 4';
}

function emptyRecommendation(
  characterId: string,
  params: TierListParams
): WhoToBuildRecommendation {
  return {
    characterId,
    numMetaTeams: 0,
    maxTeamStrength: 0,
    tierScore: 0,
    tier: lowestTierName(params),
    strongestTeams: [],
  };
}

export function computeWhoToBuild(
  engine: OptimizerEngine,
  params: TierListParams,
  candidateIds: readonly string[],
  whatIfCandidateIds?: readonly string[]
): WhoToBuildResult {
  const t0 = performance.now();
  const baseBuiltMask = engine.getBuiltMask();

  const evalParams: TierListParams = {
    ...params,
    onlyIncludeBuilt: true,
    onlyIncludeReleased: false,
  };

  const recommendations: WhoToBuildRecommendation[] = [];

  for (const candidateId of candidateIds) {
    const idx = engine.getCharIndex(candidateId);
    if (idx < 0) {
      recommendations.push(emptyRecommendation(candidateId, params));
      continue;
    }

    const tempMask = cloneMask(baseBuiltMask);
    setBit(tempMask, idx);

    const tierResult = computeTierList(engine, evalParams, {
      overrideBuiltMask: tempMask,
    });
    const entry = tierResult.entries.find((e) => e.characterId === candidateId);

    if (!entry) {
      recommendations.push(emptyRecommendation(candidateId, params));
    } else {
      recommendations.push({
        characterId: entry.characterId,
        numMetaTeams: entry.numMetaTeams,
        maxTeamStrength: entry.maxTeamStrength,
        tierScore: entry.tierScore,
        tier: entry.tier,
        strongestTeams: entry.strongestTeams,
      });
    }
  }

  recommendations.sort(
    (a, b) =>
      b.tierScore - a.tierScore ||
      b.maxTeamStrength - a.maxTeamStrength ||
      a.characterId.localeCompare(b.characterId)
  );

  let whatIfSimulation: WhatIfSimulationResult | undefined;
  if (whatIfCandidateIds && whatIfCandidateIds.length > 0) {
    const wt0 = performance.now();
    const combinedMask = cloneMask(baseBuiltMask);
    for (const cid of whatIfCandidateIds) {
      const idx = engine.getCharIndex(cid);
      if (idx >= 0) setBit(combinedMask, idx);
    }

    const combinedTierResult = computeTierList(engine, evalParams, {
      overrideBuiltMask: combinedMask,
    });
    const byId = new Map(
      combinedTierResult.entries.map((e) => [e.characterId, e])
    );

    const simRecs: WhoToBuildRecommendation[] = whatIfCandidateIds.map((cid) => {
      const entry = byId.get(cid);
      if (!entry) return emptyRecommendation(cid, params);
      return {
        characterId: entry.characterId,
        numMetaTeams: entry.numMetaTeams,
        maxTeamStrength: entry.maxTeamStrength,
        tierScore: entry.tierScore,
        tier: entry.tier,
        strongestTeams: entry.strongestTeams,
      };
    });

    simRecs.sort(
      (a, b) =>
        b.tierScore - a.tierScore ||
        b.maxTeamStrength - a.maxTeamStrength ||
        a.characterId.localeCompare(b.characterId)
    );

    const combinedTeamIds = engine.getFilteredValidTeamIds({
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
      overrideBuiltMask: combinedMask,
    });

    const candidateIndexSet = new Set<number>();
    for (const cid of whatIfCandidateIds) {
      const idx = engine.getCharIndex(cid);
      if (idx >= 0) candidateIndexSet.add(idx);
    }

    const strengths = engine.getTeamStrengths();
    const teamChars = engine.getTeamCharIndices();
    const characters = engine.getCharacters();
    const threshold = resolveEffectiveMetaThreshold(
      engine,
      { ...params, onlyIncludeBuilt: true, onlyIncludeReleased: false },
      combinedMask
    );

    let combinedMetaTeamsCount = 0;
    const combinedBestTeams: CompactTeamSummary[] = [];
    let pairedMetaTeamsCount = 0;
    const pairedBestTeams: CompactTeamSummary[] = [];

    for (let pos = 0; pos < combinedTeamIds.length; pos++) {
      const tid = combinedTeamIds[pos]!;
      const cOff = tid * 3;
      const i0 = teamChars[cOff]!;
      const i1 = teamChars[cOff + 1]!;
      const i2 = teamChars[cOff + 2]!;

      let matchedCount = 0;
      if (candidateIndexSet.has(i0)) matchedCount++;
      if (candidateIndexSet.has(i1)) matchedCount++;
      if (candidateIndexSet.has(i2)) matchedCount++;

      // Exclude pre-existing built-only teams that contain zero pulled candidates
      if (matchedCount === 0) continue;

      const strength = strengths[tid]!;
      if (strength >= threshold) {
        combinedMetaTeamsCount++;
      }
      if (combinedBestTeams.length < 10) {
        combinedBestTeams.push({
          teamId: tid,
          characterIds: [
            characters[i0]!.id,
            characters[i1]!.id,
            characters[i2]!.id,
          ],
          totalStrength: strength,
        });
      }

      if (candidateIndexSet.size >= 2 && matchedCount >= 2) {
        if (strength >= threshold) {
          pairedMetaTeamsCount++;
        }
        if (pairedBestTeams.length < 10) {
          pairedBestTeams.push({
            teamId: tid,
            characterIds: [
              characters[i0]!.id,
              characters[i1]!.id,
              characters[i2]!.id,
            ],
            totalStrength: strength,
          });
        }
      }
    }

    whatIfSimulation = {
      candidateIds: whatIfCandidateIds.slice(),
      recommendations: simRecs,
      combinedMetaTeamsCount,
      combinedBestTeams,
      ...(candidateIndexSet.size >= 2
        ? { pairedMetaTeamsCount, pairedBestTeams }
        : {}),
      computeTimeMs: performance.now() - wt0,
    };
  }

  return {
    recommendations,
    ...(whatIfSimulation ? { whatIfSimulation } : {}),
    computeTimeMs: performance.now() - t0,
  };
}

function getImprovedSlotNames(
  baselineCombo: DistinctTeamsCombination | null,
  nextCombo: DistinctTeamsCombination | null
): string[] {
  if (!nextCombo) return [];
  if (!baselineCombo) {
    return nextCombo.assignments.map((a) => a.slotName);
  }
  const baseBySlotId = new Map(
    baselineCombo.assignments.map((a) => [a.slotId, a])
  );
  const improved: string[] = [];
  for (const nextAssign of nextCombo.assignments) {
    const prevAssign = baseBySlotId.get(nextAssign.slotId);
    if (!prevAssign) {
      improved.push(nextAssign.slotName);
      continue;
    }
    if (nextAssign.effectiveStrength > prevAssign.effectiveStrength + 1e-6) {
      improved.push(nextAssign.slotName);
    }
  }
  return improved;
}

export function computeEndgameWhoToBuild(
  engine: OptimizerEngine,
  req: EndgameWhoToBuildRequest
): EndgameWhoToBuildResult {
  const t0 = performance.now();
  const baseBuiltMask = engine.getBuiltMask();
  const characters = engine.getCharacters();
  const includeUnreleased = req.includeUnreleased ?? true;

  const candidateIds: string[] = [];
  if (req.candidateIds && req.candidateIds.length > 0) {
    for (const cid of req.candidateIds) {
      const idx = engine.getCharIndex(cid);
      if (idx >= 0) candidateIds.push(cid);
    }
  } else {
    for (let i = 0; i < characters.length; i++) {
      const char = characters[i]!;
      if (hasBit(baseBuiltMask, i)) continue;
      if (!includeUnreleased && !char.released) continue;
      candidateIds.push(char.id);
    }
  }

  const unionMask = cloneMask(baseBuiltMask);
  for (const cid of candidateIds) {
    const idx = engine.getCharIndex(cid);
    if (idx >= 0) setBit(unionMask, idx);
  }
  if (req.whatIfCandidateIds) {
    for (const cid of req.whatIfCandidateIds) {
      const idx = engine.getCharIndex(cid);
      if (idx >= 0) setBit(unionMask, idx);
    }
  }

  const baseDistinctReq: DistinctTeamsRequest = {
    ...req.request,
    onlyIncludeBuilt: true,
    onlyIncludeReleased: false,
    maxOptions: 1,
  };

  const precomputedSlotCache = precomputeEndgameSlotCache(
    engine,
    baseDistinctReq,
    {
      allowedMask: unionMask,
      onlyIncludeReleased: false,
    }
  );

  const baselineResult = solveDistinctTeams(engine, baseDistinctReq, {
    overrideBuiltMask: baseBuiltMask,
    precomputedSlotCache,
  });
  const baselineCombination = baselineResult.combinations[0] ?? null;

  const baselineSortScore = baselineCombination?.sortScore ?? 0;
  const baselineTotalStrength = baselineCombination?.totalStrength ?? 0;
  const baselineMinStrength = baselineCombination?.minStrength ?? 0;

  const recommendations: EndgameWhoToBuildEntry[] = candidateIds.map((cid) => {
    const idx = engine.getCharIndex(cid);
    if (idx < 0) {
      return {
        characterId: cid,
        baselineSortScore,
        newSortScore: baselineSortScore,
        deltaSortScore: 0,
        baselineTotalStrength,
        newTotalStrength: baselineTotalStrength,
        deltaTotalStrength: 0,
        baselineMinStrength,
        newMinStrength: baselineMinStrength,
        deltaMinStrength: 0,
        unlockedFirstClear: false,
        improvedSlotNames: [],
        bestLineup: baselineCombination,
      };
    }

    const tempMask = cloneMask(baseBuiltMask);
    setBit(tempMask, idx);
    const res = solveDistinctTeams(engine, baseDistinctReq, {
      overrideBuiltMask: tempMask,
      precomputedSlotCache,
    });
    const bestLineup = res.combinations[0] ?? null;
    const unlockedFirstClear = baselineCombination === null && bestLineup !== null;
    const newSortScore = bestLineup?.sortScore ?? baselineSortScore;
    const newTotalStrength = bestLineup?.totalStrength ?? baselineTotalStrength;
    const newMinStrength = bestLineup?.minStrength ?? baselineMinStrength;

    return {
      characterId: cid,
      baselineSortScore,
      newSortScore,
      deltaSortScore: roundToCent(newSortScore - baselineSortScore),
      baselineTotalStrength,
      newTotalStrength,
      deltaTotalStrength: roundToCent(newTotalStrength - baselineTotalStrength),
      baselineMinStrength,
      newMinStrength,
      deltaMinStrength: roundToCent(newMinStrength - baselineMinStrength),
      unlockedFirstClear,
      improvedSlotNames: getImprovedSlotNames(baselineCombination, bestLineup),
      bestLineup,
    };
  });

  recommendations.sort(
    (a, b) =>
      Number(b.unlockedFirstClear) - Number(a.unlockedFirstClear) ||
      b.deltaSortScore - a.deltaSortScore ||
      b.deltaMinStrength - a.deltaMinStrength ||
      b.deltaTotalStrength - a.deltaTotalStrength ||
      a.characterId.localeCompare(b.characterId)
  );

  let whatIfResult: EndgameWhoToBuildResult['whatIfResult'];
  if (req.whatIfCandidateIds && req.whatIfCandidateIds.length > 0) {
    const combinedMask = cloneMask(baseBuiltMask);
    for (const cid of req.whatIfCandidateIds) {
      const idx = engine.getCharIndex(cid);
      if (idx >= 0) setBit(combinedMask, idx);
    }
    const whatIfSolve = solveDistinctTeams(engine, baseDistinctReq, {
      overrideBuiltMask: combinedMask,
      precomputedSlotCache,
    });
    const combo = whatIfSolve.combinations[0] ?? null;
    const nextSortScore = combo?.sortScore ?? baselineSortScore;
    const nextTotalStrength = combo?.totalStrength ?? baselineTotalStrength;
    const nextMinStrength = combo?.minStrength ?? baselineMinStrength;

    whatIfResult = {
      candidateIds: req.whatIfCandidateIds.slice(),
      combination: combo,
      deltaSortScore: roundToCent(nextSortScore - baselineSortScore),
      deltaTotalStrength: roundToCent(nextTotalStrength - baselineTotalStrength),
      deltaMinStrength: roundToCent(nextMinStrength - baselineMinStrength),
      unlockedFirstClear: baselineCombination === null && combo !== null,
    };
  }

  return {
    presetId: req.presetId,
    presetName: req.presetName,
    baselineCombination,
    recommendations,
    ...(whatIfResult ? { whatIfResult } : {}),
    computeTimeMs: performance.now() - t0,
  };
}
