import type {
  CharacterTierEntry,
  CompactTeamSummary,
  TierListBreakpoint,
  TierListParams,
  TierListResult,
} from '@/types';
import type { OptimizerEngine } from './scoring';

export const AUTO_META_TOP_PERCENTS = [
  0.01, 0.025, 0.05, 0.1, 0.15, 0.2,
] as const;

export function resolveEffectiveMetaMode(
  params: Pick<TierListParams, 'metaThresholdMode' | 'metaStrengthThreshold'>
): 'auto' | 'custom' {
  return (
    params.metaThresholdMode ??
    (params.metaStrengthThreshold === 12 ? 'auto' : 'custom')
  );
}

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

function resolvePercentileThresholdFromIds(
  teamIds: Int32Array,
  strengths: Float64Array,
  percent: number,
  fallback: number
): number {
  if (teamIds.length === 0) return fallback;
  const pct = Math.max(0, Math.min(1, percent));
  const idx = Math.min(
    teamIds.length - 1,
    Math.max(0, Math.floor(teamIds.length * pct))
  );
  const raw = strengths[teamIds[idx]!] ?? fallback;
  return Number(raw.toFixed(3));
}

export function resolveEffectiveMetaThreshold(
  engine: OptimizerEngine,
  params: Pick<
    TierListParams,
    | 'metaStrengthThreshold'
    | 'metaThresholdMode'
    | 'metaAutoTopPercent'
    | 'onlyIncludeBuilt'
    | 'onlyIncludeReleased'
  >,
  overrideBuiltMask?: Uint32Array
): number {
  if (resolveEffectiveMetaMode(params) !== 'auto') {
    return params.metaStrengthThreshold;
  }

  const teamIds = engine.getFilteredValidTeamIds({
    onlyIncludeBuilt: params.onlyIncludeBuilt,
    onlyIncludeReleased: params.onlyIncludeReleased,
    overrideBuiltMask,
  });

  if (teamIds.length === 0) {
    return params.metaStrengthThreshold;
  }

  return resolvePercentileThresholdFromIds(
    teamIds,
    engine.getTeamStrengths(),
    params.metaAutoTopPercent ?? 0.05,
    params.metaStrengthThreshold
  );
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
      resolvedMetaThreshold: params.metaStrengthThreshold,
      autoThresholdsByPercent: {},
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

  const autoThresholdsByPercent: Record<string, number> = {};
  for (const pct of AUTO_META_TOP_PERCENTS) {
    autoThresholdsByPercent[String(pct)] = resolvePercentileThresholdFromIds(
      teamIds,
      strengths,
      pct,
      params.metaStrengthThreshold
    );
  }
  const activeAutoPct = params.metaAutoTopPercent ?? 0.05;
  if (autoThresholdsByPercent[String(activeAutoPct)] === undefined) {
    autoThresholdsByPercent[String(activeAutoPct)] =
      resolvePercentileThresholdFromIds(
        teamIds,
        strengths,
        activeAutoPct,
        params.metaStrengthThreshold
      );
  }

  const metaThreshold =
    resolveEffectiveMetaMode(params) === 'auto'
      ? autoThresholdsByPercent[String(activeAutoPct)]!
      : params.metaStrengthThreshold;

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
    resolvedMetaThreshold: metaThreshold,
    autoThresholdsByPercent,
    computeTimeMs: performance.now() - t0,
  };
}
