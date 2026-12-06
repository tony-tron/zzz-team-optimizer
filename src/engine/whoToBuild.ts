import type {
  CompactTeamSummary,
  TierListParams,
  WhatIfSimulationResult,
  WhoToBuildRecommendation,
  WhoToBuildResult,
} from '@/types';
import { cloneMask, setBit } from './bitset';
import type { OptimizerEngine } from './scoring';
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

    for (let pos = 0; pos < combinedTeamIds.length; pos++) {
      const tid = combinedTeamIds[pos]!;
      const strength = strengths[tid]!;
      if (strength >= threshold) {
        combinedMetaTeamsCount++;
      }
      if (combinedBestTeams.length < 10) {
        const cOff = tid * 3;
        combinedBestTeams.push({
          teamId: tid,
          characterIds: [
            characters[teamChars[cOff]!]!.id,
            characters[teamChars[cOff + 1]!]!.id,
            characters[teamChars[cOff + 2]!]!.id,
          ],
          totalStrength: strength,
        });
      }
    }

    whatIfSimulation = {
      candidateIds: whatIfCandidateIds.slice(),
      recommendations: simRecs,
      combinedMetaTeamsCount,
      combinedBestTeams,
      computeTimeMs: performance.now() - wt0,
    };
  }

  return {
    recommendations,
    ...(whatIfSimulation ? { whatIfSimulation } : {}),
    computeTimeMs: performance.now() - t0,
  };
}
