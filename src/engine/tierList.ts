import type {
  CharacterTierEntry,
  CompactTeamSummary,
  TierListBreakpoint,
  TierListParams,
  TierListResult,
} from '@/types';
import type { OptimizerEngine } from './scoring';

function resolveTier(
  tierScore: number,
  sortedBreakpoints: readonly TierListBreakpoint[]
): string {
  for (let i = 0; i < sortedBreakpoints.length; i++) {
    const bp = sortedBreakpoints[i]!;
    if (bp.minScore <= tierScore) {
      return bp.tier;
    }
  }
  return sortedBreakpoints[sortedBreakpoints.length - 1]?.tier ?? 'Tier 4';
}

export function computeTierList(
  engine: OptimizerEngine,
  params: TierListParams,
  options?: { overrideBuiltMask?: Uint32Array }
): TierListResult {
  const t0 = performance.now();

  const teamIds = engine.getFilteredValidTeamIds({
    onlyIncludeBuilt: params.onlyIncludeBuilt,
    onlyIncludeReleased: params.onlyIncludeReleased,
    overrideBuiltMask: options?.overrideBuiltMask,
  });

  if (teamIds.length === 0) {
    return {
      entries: [],
      maxNumMetaTeams: 0,
      maxTeamStrength: 0,
      computeTimeMs: performance.now() - t0,
    };
  }

  const characters = engine.getCharacters();
  const strengths = engine.getTeamStrengths();
  const teamChars = engine.getTeamCharIndices();
  const n = characters.length;

  const maxTeamStrength = strengths[teamIds[0]!]!;
  let maxNumMetaTeams = 0;

  const numMetaTeams = new Int32Array(n);
  const charTeamStrengths: number[][] = Array.from({ length: n }, () => []);
  const charStrongestTeams: CompactTeamSummary[][] = Array.from(
    { length: n },
    () => []
  );

  const metaThreshold = params.metaStrengthThreshold;

  for (let pos = 0; pos < teamIds.length; pos++) {
    const teamId = teamIds[pos]!;
    const strength = strengths[teamId]!;
    const cOff = teamId * 3;
    const i0 = teamChars[cOff]!;
    const i1 = teamChars[cOff + 1]!;
    const i2 = teamChars[cOff + 2]!;

    const summary: CompactTeamSummary = {
      teamId,
      characterIds: [
        characters[i0]!.id,
        characters[i1]!.id,
        characters[i2]!.id,
      ],
      totalStrength: strength,
    };

    const indices = [i0, i1, i2] as const;
    for (let k = 0; k < 3; k++) {
      const ci = indices[k]!;
      if (strength >= metaThreshold) {
        const count = ++numMetaTeams[ci]!;
        if (count > maxNumMetaTeams) maxNumMetaTeams = count;
      }
      const list = charTeamStrengths[ci]!;
      list.push(strength);
      if (list.length < 3 || strength >= list[2]!) {
        charStrongestTeams[ci]!.push(summary);
      }
    }
  }

  const sortedBreakpoints = [...params.breakpoints].sort(
    (a, b) => b.minScore - a.minScore
  );

  const weight = params.tierScoreStrongerWeight;
  const topX = params.topXPercentStrongestTeam;
  const entries: CharacterTierEntry[] = [];

  for (let i = 0; i < n; i++) {
    const charStrengths = charTeamStrengths[i]!;
    if (charStrengths.length === 0) continue;

    const metaCount = numMetaTeams[i]!;
    const numMetaTeamsTierScore =
      maxNumMetaTeams > 0 ? metaCount / maxNumMetaTeams : 0;

    const topIdx = Math.min(
      charStrengths.length - 1,
      Math.max(0, Math.round(charStrengths.length * topX))
    );
    const repStrength = charStrengths[topIdx]!;
    const maxTeamStrengthTierScore =
      maxTeamStrength > 0 ? repStrength / maxTeamStrength : 0;

    const maxScore = Math.max(numMetaTeamsTierScore, maxTeamStrengthTierScore);
    const minScore = Math.min(numMetaTeamsTierScore, maxTeamStrengthTierScore);
    const tierScore = maxScore * weight + minScore * (1 - weight);

    entries.push({
      characterId: characters[i]!.id,
      numMetaTeams: metaCount,
      numMetaTeamsTierScore,
      maxTeamStrength: charStrengths[0]!,
      maxTeamStrengthTierScore,
      tierScore,
      tier: resolveTier(tierScore, sortedBreakpoints),
      strongestTeams: charStrongestTeams[i]!,
    });
  }

  entries.sort(
    (a, b) =>
      b.tierScore - a.tierScore ||
      b.maxTeamStrength - a.maxTeamStrength ||
      a.characterId.localeCompare(b.characterId)
  );

  return {
    entries,
    maxNumMetaTeams,
    maxTeamStrength,
    computeTimeMs: performance.now() - t0,
  };
}
