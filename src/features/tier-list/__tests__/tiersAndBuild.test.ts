import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OptimizerProvider } from '@/context';
import {
  CANONICAL_CHARACTERS,
  CANONICAL_ROTATIONS,
  DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
  DEFAULT_TIER_LIST_PARAMS,
} from '@/data';
import {
  EXPECTED_PULLS_LIMITED_CHARACTER,
  EXPECTED_PULLS_LIMITED_WENGINE,
  LIMITED_WENGINE_PULL_COST,
  computeEndgameWhoToBuild,
  computeGeneralPullAdvisor,
  computeTierList,
  computeWhoToBuild,
  createOptimizerEngine,
  evaluateAccountStrengthSnapshot,
  resolveEffectiveMetaThreshold,
  resolveRepresentativeTeamIndex,
  computeEndgameTierList,
} from '@/engine';
import { createDefaultUserProfile } from '@/schema';
import { UserProfileProvider } from '@/state';
import type { Character, SynergyDuoRecommendation, TierListParams } from '@/types';
import {
  TierBoardTile,
  TierListView,
  TierParamsDrawer,
  buildEndgameTierListPresetInputs,
  buildTierListDisplayEntries,
  formatEndgamePresetShortTag,
  formatTopTeamLabel,
  formatTopXPercentLabel,
  getActiveEndgameThreeTeamRotations,
  getBreakpointThresholdMap,
  groupEntriesByTier,
  resolveTierForScore,
  resolveTierInvestmentTag,
  sortBreakpointsDescending,
  sortTierListDisplayEntries,
  validateTierListParams,
} from '../index';
import {
  AccountBenchmarkDrawer,
  AccountStrengthXRayBar,
  AgentShortlistPicker,
  COMBINED_SD5_DA_PRESET_ID,
  COMBINED_SD5_DA_PRESET_NAME,
  EndgameRotationDrawer,
  EndgameTargetRotationBar,
  EndgameWhoToBuildPanel,
  PullUpgradeOptionCard,
  WhatIfBundlePanel,
  WhatIfPullSimulator,
  WhoToBuildView,
  buildBaselineRecommendationsFromTierList,
  buildDefaultWhatIfInvestment,
  buildEffectiveWhoToBuildCandidates,
  buildEndgameAdvisorPresetCatalog,
  computeEndgameDeltaPct,
  computeWhatIfSynergyComparisons,
  estimateWhatIfBundleExpectedPulls,
  filterAndSortGeneralPullOptions,
  filterSynergyDuos,
  filterWhatIfPoolCharacters,
  filterWhoToBuildRecommendations,
  formatEndgameSignedPct,
  formatPullUpgradeBadgeLabel,
  getPullOptionBuildEase,
  getUnbuiltCandidateIds,
  isOnBannerPullOption,
  mergeAndSortEndgamePullOptions,
  pruneBuiltCandidateIds,
  toggleWhatIfCandidate,
} from '@/features/who-to-build';

const SAMPLE_CHARS = CANONICAL_CHARACTERS.slice(0, 18);
const CHARS_BY_ID = new Map<string, Character>(
  CANONICAL_CHARACTERS.map((c) => [c.id, c])
);

describe('Tier List Breakpoint Validation & Sorting Helpers', () => {
  it('sorts breakpoints descending and resolves exact score boundaries', () => {
    const unsorted = [
      { tier: 'Tier 4', minScore: 0 },
      { tier: 'Tier 1', minScore: 0.8 },
      { tier: 'Tier 0', minScore: 0.9 },
      { tier: 'Tier 2', minScore: 0.7 },
      { tier: 'Tier 0.5', minScore: 0.85 },
    ];

    const sorted = sortBreakpointsDescending(unsorted);
    expect(sorted.map((b) => b.tier)).toEqual([
      'Tier 0',
      'Tier 0.5',
      'Tier 1',
      'Tier 2',
      'Tier 4',
    ]);

    expect(resolveTierForScore(0.95, unsorted)).toBe('Tier 0');
    expect(resolveTierForScore(0.9, unsorted)).toBe('Tier 0');
    expect(resolveTierForScore(0.85, unsorted)).toBe('Tier 0.5');
    expect(resolveTierForScore(0.849, unsorted)).toBe('Tier 1');
    expect(resolveTierForScore(0.1, unsorted)).toBe('Tier 4');

    const map = getBreakpointThresholdMap(unsorted);
    expect(map.get('Tier 0')).toBe(0.9);
    expect(map.get('Tier 2')).toBe(0.7);
  });

  it('validates TierListParams bounds and detects invalid or duplicate breakpoints', () => {
    const validRes = validateTierListParams({
      ...DEFAULT_TIER_LIST_PARAMS,
      metaStrengthThreshold: 13.5,
      tierScoreStrongerWeight: 0.85,
      topXPercentStrongestTeam: 0.01,
      breakpoints: [
        { tier: 'Tier 4', minScore: 0 },
        { tier: 'Tier 0', minScore: 0.92 },
      ],
    });
    expect(validRes.valid).toBe(true);
    expect(validRes.errors).toHaveLength(0);
    expect(validRes.normalized.breakpoints.map((b) => b.tier)).toEqual([
      'Tier 0',
      'Tier 4',
    ]);

    const invalidRes = validateTierListParams({
      ...DEFAULT_TIER_LIST_PARAMS,
      metaStrengthThreshold: -2,
      tierScoreStrongerWeight: 1.5,
      topTeamMode: 'percent',
      topXPercentStrongestTeam: -0.1,
      breakpoints: [
        { tier: 'Tier 0', minScore: 0.9 },
        { tier: 'tier 0', minScore: 1.2 },
        { tier: '  ', minScore: 0.5 },
      ],
    });
    expect(invalidRes.valid).toBe(false);
    expect(invalidRes.errors.length).toBeGreaterThanOrEqual(6);
    expect(invalidRes.fieldErrors.metaStrengthThreshold).toBeDefined();
    expect(invalidRes.fieldErrors.tierScoreStrongerWeight).toBeDefined();
    expect(invalidRes.fieldErrors.topXPercentStrongestTeam).toBeDefined();
    expect(invalidRes.fieldErrors['breakpoint.1.tier']).toBeDefined();
    expect(invalidRes.fieldErrors['breakpoint.1.minScore']).toBeDefined();
    expect(invalidRes.fieldErrors['breakpoint.2.tier']).toBeDefined();

    const invalidRankRes = validateTierListParams({
      ...DEFAULT_TIER_LIST_PARAMS,
      topTeamMode: 'rank',
      topTeamRank: 0,
    });
    expect(invalidRankRes.valid).toBe(false);
    expect(invalidRankRes.fieldErrors.topTeamRank).toBeDefined();

    const invalidWcWeightLow = validateTierListParams({
      ...DEFAULT_TIER_LIST_PARAMS,
      wheelchairPenaltyWeight: -0.1,
    });
    expect(invalidWcWeightLow.valid).toBe(false);
    expect(invalidWcWeightLow.fieldErrors.wheelchairPenaltyWeight).toBeDefined();

    const invalidWcWeightHigh = validateTierListParams({
      ...DEFAULT_TIER_LIST_PARAMS,
      wheelchairPenaltyWeight: 1.5,
    });
    expect(invalidWcWeightHigh.valid).toBe(false);
    expect(invalidWcWeightHigh.fieldErrors.wheelchairPenaltyWeight).toBeDefined();

    const invalidWcTolLow = validateTierListParams({
      ...DEFAULT_TIER_LIST_PARAMS,
      wheelchairPenaltyTolerance: -0.1,
    });
    expect(invalidWcTolLow.valid).toBe(false);
    expect(invalidWcTolLow.fieldErrors.wheelchairPenaltyTolerance).toBeDefined();

    const invalidWcTolHigh = validateTierListParams({
      ...DEFAULT_TIER_LIST_PARAMS,
      wheelchairPenaltyTolerance: 15,
    });
    expect(invalidWcTolHigh.valid).toBe(false);
    expect(invalidWcTolHigh.fieldErrors.wheelchairPenaltyTolerance).toBeDefined();

    for (const [wcW, wcT] of [
      [0, 0],
      [0.25, 0.5],
      [1, 10],
    ] as const) {
      const validWc = validateTierListParams({
        ...DEFAULT_TIER_LIST_PARAMS,
        wheelchairPenaltyWeight: wcW,
        wheelchairPenaltyTolerance: wcT,
      });
      expect(validWc.valid).toBe(true);
      expect(validWc.normalized.wheelchairPenaltyWeight).toBe(wcW);
      expect(validWc.normalized.wheelchairPenaltyTolerance).toBe(wcT);
    }
  });

  it('formats Top X% and Top N Rank labels cleanly and resolves representative team indices', () => {
    expect(formatTopXPercentLabel(0)).toBe('Peak (0%)');
    expect(formatTopXPercentLabel(0.005)).toBe('Top 0.5%');
    expect(formatTopXPercentLabel(0.02)).toBe('Top 2%');

    expect(
      formatTopTeamLabel({
        topTeamMode: 'rank',
        topTeamRank: 1,
        topTeamAggregation: 'mean',
        topXPercentStrongestTeam: 0.005,
      })
    ).toBe('Peak (#1)');
    expect(
      formatTopTeamLabel({
        topTeamMode: 'rank',
        topTeamRank: 3,
        topTeamAggregation: 'mean',
        topXPercentStrongestTeam: 0.005,
      })
    ).toBe('Top 3 Avg');
    expect(
      formatTopTeamLabel({
        topTeamMode: 'rank',
        topTeamRank: 3,
        topTeamAggregation: 'weightedMean',
        topXPercentStrongestTeam: 0.005,
      })
    ).toBe('Top 3 Wtd');
    expect(
      formatTopTeamLabel({
        topTeamMode: 'rank',
        topTeamRank: 3,
        topTeamAggregation: 'nth',
        topXPercentStrongestTeam: 0.005,
      })
    ).toBe('Top #3');
    expect(
      formatTopTeamLabel({
        topTeamMode: 'percent',
        topTeamRank: 3,
        topTeamAggregation: 'nth',
        topXPercentStrongestTeam: 0.005,
      })
    ).toBe('Top 0.5%');
    expect(
      formatTopTeamLabel({
        topTeamMode: 'percent',
        topTeamRank: 3,
        topTeamAggregation: 'mean',
        topXPercentStrongestTeam: 0.005,
      })
    ).toBe('Top 0.5% Avg');

    // Rank mode: 1-indexed rank -> 0-indexed array position, clamped to teamCount - 1
    expect(
      resolveRepresentativeTeamIndex(2016, {
        topTeamMode: 'rank',
        topTeamRank: 3,
        topXPercentStrongestTeam: 0.005,
      })
    ).toBe(2);
    expect(
      resolveRepresentativeTeamIndex(2, {
        topTeamMode: 'rank',
        topTeamRank: 5,
        topXPercentStrongestTeam: 0.005,
      })
    ).toBe(1);
    // Percent mode: round(teamCount * topX)
    expect(
      resolveRepresentativeTeamIndex(2016, {
        topTeamMode: 'percent',
        topTeamRank: 3,
        topXPercentStrongestTeam: 0.005,
      })
    ).toBe(10);
  });
});

describe('Tier List Grouping, Filtering & Sorting Helpers', () => {
  it('groups TierListResult entries by configured tier rows and filters/sorts accurately', () => {
    const engine = createOptimizerEngine();
    engine.init(
      SAMPLE_CHARS,
      SAMPLE_CHARS.slice(0, 10).map((c) => c.id)
    );
    const tierResult = computeTierList(engine, DEFAULT_TIER_LIST_PARAMS);
    const builtSet = new Set(SAMPLE_CHARS.slice(0, 10).map((c) => c.id));

    const allDisplay = buildTierListDisplayEntries(
      tierResult,
      CHARS_BY_ID,
      builtSet,
      { [SAMPLE_CHARS[0]!.id]: ['baseStrength'] },
      { searchQuery: '', attributes: [], specialties: [] }
    );

    expect(allDisplay.length).toBe(SAMPLE_CHARS.length);
    expect(allDisplay[0]!.rank).toBe(1);
    expect(allDisplay.some((e) => e.isBuilt)).toBe(true);
    expect(allDisplay.some((e) => e.isCustomized)).toBe(true);

    const groups = groupEntriesByTier(
      allDisplay,
      DEFAULT_TIER_LIST_PARAMS.breakpoints
    );
    expect(groups.map((g) => g.tier)).toEqual([
      'Tier 0',
      'Tier 0.5',
      'Tier 1',
      'Tier 1.5',
      'Tier 2',
      'Tier 3',
      'Tier 4',
    ]);
    const totalGrouped = groups.reduce((acc, g) => acc + g.entries.length, 0);
    expect(totalGrouped).toBe(allDisplay.length);

    // Filter by Attribute
    const targetAttr = SAMPLE_CHARS[0]!.attribute;
    const attrFiltered = buildTierListDisplayEntries(
      tierResult,
      CHARS_BY_ID,
      builtSet,
      {},
      { searchQuery: '', attributes: [targetAttr], specialties: [] }
    );
    expect(attrFiltered.length).toBeGreaterThan(0);
    expect(
      attrFiltered.every((item) => item.character.attribute === targetAttr)
    ).toBe(true);

    // Sort by name asc vs numMetaTeams desc
    const byName = sortTierListDisplayEntries(allDisplay, 'name', 'asc');
    for (let i = 1; i < byName.length; i += 1) {
      expect(
        byName[i - 1]!.character.name.localeCompare(byName[i]!.character.name)
      ).toBeLessThanOrEqual(0);
    }

    const byMeta = sortTierListDisplayEntries(allDisplay, 'numMetaTeams', 'desc');
    for (let i = 1; i < byMeta.length; i += 1) {
      expect(byMeta[i - 1]!.entry.numMetaTeams).toBeGreaterThanOrEqual(
        byMeta[i]!.entry.numMetaTeams
      );
    }
  });
});

describe('Who To Build & What-If Candidate Selection Helpers', () => {
  it('selects unbuilt candidates, toggles/prunes What-If selections, and computes solo vs combined synergy jumps', () => {
    const builtIds = SAMPLE_CHARS.slice(0, 8).map((c) => c.id);
    const builtSet = new Set(builtIds);

    const unbuiltAll = getUnbuiltCandidateIds(SAMPLE_CHARS, builtSet, false);
    expect(unbuiltAll.length).toBe(SAMPLE_CHARS.length - 8);
    expect(unbuiltAll.every((id) => !builtSet.has(id))).toBe(true);

    // Toggling built agent is supported for vertical upgrade simulation; toggling again removes it
    let selected = toggleWhatIfCandidate([], builtIds[0]!, builtSet);
    expect(selected).toEqual([builtIds[0]!]);
    selected = toggleWhatIfCandidate(selected, builtIds[0]!, builtSet);
    expect(selected).toEqual([]);

    const candA = unbuiltAll[0]!;
    const candB = unbuiltAll[1]!;
    selected = toggleWhatIfCandidate(selected, candA, builtSet);
    selected = toggleWhatIfCandidate(selected, candB, builtSet);
    expect(selected).toEqual([candA, candB]);

    // Effective candidates deduplicate and preserve What-If entries
    const effective = buildEffectiveWhoToBuildCandidates(
      [candA],
      selected,
      builtSet
    );
    expect(effective).toEqual([candA, candB]);

    // Pruning after marking candA as Built removes it automatically
    const updatedBuiltSet = new Set([...builtIds, candA]);
    expect(pruneBuiltCandidateIds(selected, updatedBuiltSet)).toEqual([candB]);

    // Toggling off existing selection
    selected = toggleWhatIfCandidate(selected, candA, builtSet);
    expect(selected).toEqual([candB]);

    // Run real engine computeWhoToBuild and compare solo vs combined
    const engine = createOptimizerEngine();
    engine.init(SAMPLE_CHARS, builtIds);
    const wtb = computeWhoToBuild(
      engine,
      DEFAULT_TIER_LIST_PARAMS,
      unbuiltAll,
      [candA, candB]
    );
    expect(wtb.whatIfSimulation).toBeDefined();

    const comparisons = computeWhatIfSynergyComparisons(
      wtb.recommendations,
      wtb.whatIfSimulation,
      CHARS_BY_ID
    );
    expect(comparisons).toHaveLength(2);
    for (const cmp of comparisons) {
      expect(cmp.solo).not.toBeNull();
      expect(cmp.metaTeamsDelta).toBe(
        cmp.combined.numMetaTeams - cmp.solo!.numMetaTeams
      );
      expect(cmp.maxStrengthDelta).toBeCloseTo(
        cmp.combined.maxTeamStrength - cmp.solo!.maxTeamStrength,
        6
      );
    }

    // Pool filtering
    const unreleasedPool = filterWhatIfPoolCharacters(
      CANONICAL_CHARACTERS,
      builtSet,
      'upcoming',
      ''
    );
    expect(unreleasedPool.every((c) => !c.released && !builtSet.has(c.id))).toBe(
      true
    );

    const filteredRecs = filterWhoToBuildRecommendations(
      wtb.recommendations,
      CHARS_BY_ID,
      builtSet,
      {
        onlyReleased: false,
        searchQuery: '',
        attributes: [],
        specialties: [],
      }
    );
    expect(filteredRecs.length).toBe(unbuiltAll.length);
    expect(filteredRecs[0]!.rank).toBe(1);

    const tierRes = computeTierList(engine, DEFAULT_TIER_LIST_PARAMS);
    expect(tierRes.resolvedMetaThreshold).toBeGreaterThan(0);
    expect(tierRes.autoThresholdsByPercent).toBeDefined();
    expect(Object.keys(tierRes.autoThresholdsByPercent ?? {}).sort()).toEqual([
      '0.01',
      '0.025',
      '0.05',
      '0.1',
      '0.15',
      '0.2',
    ]);
    const pctMap = tierRes.autoThresholdsByPercent!;
    expect(pctMap['0.01']).toBeGreaterThanOrEqual(pctMap['0.025']!);
    expect(pctMap['0.025']).toBeGreaterThanOrEqual(pctMap['0.05']!);
    expect(pctMap['0.05']).toBeGreaterThanOrEqual(pctMap['0.1']!);
    expect(pctMap['0.1']).toBeGreaterThanOrEqual(pctMap['0.15']!);
    expect(pctMap['0.15']).toBeGreaterThanOrEqual(pctMap['0.2']!);

    const omittedModeResolved = resolveEffectiveMetaThreshold(engine, {
      metaStrengthThreshold: 12,
      onlyIncludeBuilt: false,
      onlyIncludeReleased: false,
    });
    expect(omittedModeResolved).toBeCloseTo(pctMap['0.01']!, 3);
    expect(tierRes.maxRepStrength).toBeDefined();
    expect(tierRes.maxRepStrength!).toBeGreaterThan(0);
    expect(tierRes.maxRepStrength!).toBeLessThanOrEqual(tierRes.maxTeamStrength);

    const top10Res = computeTierList(engine, {
      ...DEFAULT_TIER_LIST_PARAMS,
      metaThresholdMode: 'auto',
      metaAutoTopPercent: 0.1,
    });
    expect(top10Res.resolvedMetaThreshold).toBeLessThanOrEqual(
      tierRes.resolvedMetaThreshold!
    );

    const linearNthRes = computeTierList(engine, {
      ...DEFAULT_TIER_LIST_PARAMS,
      topTeamAggregation: 'nth',
      metaFlexibilityCurve: 'linear',
    });
    const weightedRes = computeTierList(engine, {
      ...DEFAULT_TIER_LIST_PARAMS,
      topTeamAggregation: 'weightedMean',
      metaFlexibilityCurve: 'sqrt',
    });
    expect(linearNthRes.entries.length).toBe(tierRes.entries.length);
    expect(weightedRes.entries.length).toBe(tierRes.entries.length);
    // Top-ranked character by repStrength must normalize to 1.0 under maxRepStrength denominator
    expect(
      Math.max(...tierRes.entries.map((e) => e.maxTeamStrengthTierScore))
    ).toBeCloseTo(1, 8);
    expect(
      Math.max(...weightedRes.entries.map((e) => e.maxTeamStrengthTierScore))
    ).toBeCloseTo(1, 8);

    const baselineRecs = buildBaselineRecommendationsFromTierList(
      tierRes,
      builtSet
    );
    expect(baselineRecs.every((r) => !builtSet.has(r.characterId))).toBe(true);
  });
});

describe('Wheelchair Penalty Scoring Invariants', () => {
  it('applies wheelchairPenaltyWeight in Tier List and Endgame Tier List while leaving raw team strengths unmutated', () => {
    const engine = createOptimizerEngine();
    engine.init(
      CANONICAL_CHARACTERS,
      CANONICAL_CHARACTERS.slice(0, 12).map((c) => c.id)
    );
    const rawStrengthsBefore = Float64Array.from(engine.getTeamStrengths());

    const noWcParams: TierListParams = {
      ...DEFAULT_TIER_LIST_PARAMS,
      onlyIncludeReleased: true,
      wheelchairPenaltyWeight: 0,
      wheelchairPenaltyTolerance: 0.5,
    };
    const highTolParams: TierListParams = {
      ...DEFAULT_TIER_LIST_PARAMS,
      onlyIncludeReleased: true,
      wheelchairPenaltyWeight: 0.25,
      wheelchairPenaltyTolerance: 10,
    };
    const wcParams: TierListParams = {
      ...DEFAULT_TIER_LIST_PARAMS,
      onlyIncludeReleased: true,
      wheelchairPenaltyWeight: 0.25,
      wheelchairPenaltyTolerance: 0.5,
    };

    const resNoWc = computeTierList(engine, noWcParams);
    const resHighTol = computeTierList(engine, highTolParams);
    const resWc = computeTierList(engine, wcParams);

    // 1. Engine raw strengths are never mutated
    const rawStrengthsAfter = engine.getTeamStrengths();
    expect(rawStrengthsAfter.length).toBe(rawStrengthsBefore.length);
    for (let i = 0; i < rawStrengthsBefore.length; i += 1) {
      expect(rawStrengthsAfter[i]).toBe(rawStrengthsBefore[i]);
    }

    // 2. Weight 0 cleanly disables penalty (matches tolerance=10 where no gap triggers)
    const byIdHighTol = new Map(resHighTol.entries.map((e) => [e.characterId, e]));
    for (const noWcEntry of resNoWc.entries) {
      expect(byIdHighTol.get(noWcEntry.characterId)?.tierScore).toBeCloseTo(
        noWcEntry.tierScore,
        6
      );
    }

    // 3. Entry raw maxTeamStrength and strongestTeams stay identical; carried agents lose tierScore
    const byIdWc = new Map(resWc.entries.map((e) => [e.characterId, e]));
    let loweredCount = 0;
    for (const noWcEntry of resNoWc.entries) {
      const wcEntry = byIdWc.get(noWcEntry.characterId)!;
      expect(wcEntry.maxTeamStrength).toBe(noWcEntry.maxTeamStrength);
      expect(wcEntry.strongestTeams.map((t) => [t.teamId, t.totalStrength])).toEqual(
        noWcEntry.strongestTeams.map((t) => [t.teamId, t.totalStrength])
      );
      if (wcEntry.tierScore < noWcEntry.tierScore - 1e-6) {
        loweredCount += 1;
      }
    }
    expect(loweredCount).toBeGreaterThan(0);

    // 4. computeEndgameTierList also discounts carried scores while keeping slotDetails raw strengths untouched
    const active3Team = getActiveEndgameThreeTeamRotations(
      CANONICAL_ROTATIONS.rotations
    );
    const presets = buildEndgameTierListPresetInputs(
      active3Team.presets,
      noWcParams
    );
    const egNoWc = computeEndgameTierList(engine, {
      tierListParams: noWcParams,
      presets,
    });
    const egWc = computeEndgameTierList(engine, {
      tierListParams: wcParams,
      presets,
    });

    const egByIdWc = new Map(egWc.entries.map((e) => [e.characterId, e]));
    let egLoweredCount = 0;
    for (const noWcEntry of egNoWc.entries) {
      const wcEntry = egByIdWc.get(noWcEntry.characterId)!;
      expect(wcEntry.strongestTeams.map((t) => [t.teamId, t.totalStrength])).toEqual(
        noWcEntry.strongestTeams.map((t) => [t.teamId, t.totalStrength])
      );
      const noWcDetails = egNoWc.slotDetailsByCharId?.[noWcEntry.characterId] ?? [];
      const wcDetails = egWc.slotDetailsByCharId?.[noWcEntry.characterId] ?? [];
      expect(wcDetails).toHaveLength(noWcDetails.length);
      let sumBestEff = 0;
      for (let s = 0; s < wcDetails.length; s += 1) {
        const wcDetail = wcDetails[s]!;
        const noWcDetail = noWcDetails[s]!;
        expect(wcDetail.bestTeam?.totalStrength).toBe(wcDetail.bestEffectiveStrength);
        if (wcDetail.bestSlotName === noWcDetail.bestSlotName) {
          expect(wcDetail.bestEffectiveStrength).toBe(noWcDetail.bestEffectiveStrength);
          expect(wcDetail.bestTeam?.teamId).toBe(noWcDetail.bestTeam?.teamId);
        }
        sumBestEff += wcDetail.bestEffectiveStrength;
      }
      if (wcDetails.length > 0) {
        const avgBestEff = Number((sumBestEff / wcDetails.length).toFixed(2));
        expect(Math.abs(wcEntry.maxTeamStrength - avgBestEff)).toBeLessThanOrEqual(
          0.015
        );
      }
      if (wcEntry.tierScore < noWcEntry.tierScore - 1e-6) {
        egLoweredCount += 1;
      }
    }
    expect(egLoweredCount).toBeGreaterThan(0);
  }, 15000);
});

describe('SSR Smoke Renders for TierListView & WhoToBuildView', () => {
  it('renders TierListView and TierParamsDrawer cleanly via SSR', () => {
    const customParams: TierListParams = {
      ...DEFAULT_TIER_LIST_PARAMS,
      metaStrengthThreshold: 13,
    };
    const profile = createDefaultUserProfile('2026-12-05T00:00:00.000Z');
    profile.builtIds = SAMPLE_CHARS.slice(0, 6).map((c) => c.id);
    profile.overrides.tierListParams = {
      value: customParams,
      baseAtEdit: DEFAULT_TIER_LIST_PARAMS,
      editedAt: '2026-12-05T00:00:00.000Z',
    };

    const html = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile: profile,
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'tier-list',
          forceInThread: true,
          children: createElement(TierListView),
        }),
      })
    );

    expect(html).toContain('Agent Tier List');
    expect(html).toContain('General Meta');
    expect(html).toContain('Current Endgame (SD5 + DA)');
    expect(html).toContain('Tier Board');
    expect(html).toContain('Detailed Metrics Table');
    expect(html).toContain('Only Built');
    expect(html).toContain('Only Released');
    expect(html).toContain('Customized Weights');
    expect(html).toContain('Reset Params');
    expect(html).toContain('Customize Weights &amp; Breakpoints');
    expect(html).toContain('Top 3 Avg');

    const active3Team = getActiveEndgameThreeTeamRotations(
      CANONICAL_ROTATIONS.rotations
    );
    expect(active3Team.presets.map((p) => p.mode)).toEqual([
      'shiyu-frontier-5',
      'deadly-assault',
    ]);
    expect(active3Team.presets.every((p) => p.teamCount === 3)).toBe(true);
    expect(active3Team.latestUpdatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const presetInputs = buildEndgameTierListPresetInputs(
      active3Team.presets,
      customParams
    );
    expect(presetInputs).toHaveLength(2);
    expect(
      formatEndgamePresetShortTag(
        presetInputs[0]!.presetId,
        presetInputs[0]!.presetName
      )
    ).toBe('SD5');
    expect(
      formatEndgamePresetShortTag(
        presetInputs[1]!.presetId,
        presetInputs[1]!.presetName
      )
    ).toBe('DA');

    const drawerHtml = renderToStaticMarkup(
      createElement(TierParamsDrawer, {
        isOpen: true,
        onClose: () => {},
        params: customParams,
        isCustomized: true,
        onApply: () => {},
        onReset: () => {},
      })
    );
    expect(drawerHtml).toContain('Meta Team Strength Threshold');
    expect(drawerHtml).toContain('Tier Score Weight');
    expect(drawerHtml).toContain('Wheelchair Penalty');
    expect(drawerHtml).toContain('Representative Strongest Team');
    expect(drawerHtml).toContain('Top N Rank');
    expect(drawerHtml).toContain('Top X% Percentile');
    expect(drawerHtml).toContain('Tier Breakpoints');
    expect(drawerHtml).toContain('Reset to Defaults');
  });

  it('renders WhoToBuildView (onboarding & built states) and WhatIfPullSimulator cleanly via SSR', () => {
    const sparseProfile = createDefaultUserProfile('2026-12-05T00:00:00.000Z');
    sparseProfile.builtIds = [SAMPLE_CHARS[0]!.id];

    const sparseHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile: sparseProfile,
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'who-to-build',
          forceInThread: true,
          children: createElement(WhoToBuildView),
        }),
      })
    );

    expect(sparseHtml).toContain('Who To Build');
    expect(sparseHtml).toContain('Mark at least 3 Built agents');
    expect(sparseHtml).toContain('Mark Built in Roster');
    expect(sparseHtml).toContain('Preview Baseline Rankings');
    expect(sparseHtml).toContain('What-If Pull Simulator');

    const fullProfile = createDefaultUserProfile('2026-12-05T00:00:00.000Z');
    fullProfile.builtIds = SAMPLE_CHARS.slice(0, 8).map((c) => c.id);

    const fullHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile: fullProfile,
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'who-to-build',
          forceInThread: true,
          children: createElement(WhoToBuildView),
        }),
      })
    );

    expect(fullHtml).toContain('Ranked Pulls &amp; Upgrades');
    expect(fullHtml).not.toContain('Mark at least 3 Built agents');
    expect(fullHtml).toContain('Only Released');

    // Direct WhatIfPullSimulator smoke render with real computed simulation data
    const engine = createOptimizerEngine();
    engine.init(SAMPLE_CHARS, fullProfile.builtIds);
    const unbuilt = SAMPLE_CHARS.slice(8, 14).map((c) => c.id);
    const selectedCandidates = unbuilt.slice(0, 2);
    const selectedSet = new Set(selectedCandidates);
    const simResult = computeWhoToBuild(
      engine,
      DEFAULT_TIER_LIST_PARAMS,
      unbuilt,
      selectedCandidates
    );

    expect(simResult.whatIfSimulation).toBeDefined();
    for (const team of simResult.whatIfSimulation!.combinedBestTeams ?? []) {
      expect(team.characterIds.some((id) => selectedSet.has(id))).toBe(true);
    }
    for (const team of simResult.whatIfSimulation!.pairedBestTeams ?? []) {
      const pullCount = team.characterIds.filter((id) => selectedSet.has(id)).length;
      expect(pullCount).toBeGreaterThanOrEqual(2);
    }

    const simHtml = renderToStaticMarkup(
      createElement(WhatIfPullSimulator, {
        characters: SAMPLE_CHARS,
        charactersById: CHARS_BY_ID,
        builtIdSet: new Set(fullProfile.builtIds),
        selectedIds: selectedCandidates,
        onToggleCandidate: () => {},
        onSetCandidates: () => {},
        onClearSelection: () => {},
        soloRecommendations: simResult.recommendations,
        simulation: simResult.whatIfSimulation,
        loading: false,
        metaStrengthThreshold: DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
        onOpenCharacterDetail: () => {},
        onJumpToTeam: () => {},
      })
    );

    expect(simHtml).toContain('Teams w/ Pull(s)');
    expect(simHtml).toContain('Any Pull (1+)');
    expect(simHtml).toContain('2+ Pulls Together');
    expect(simHtml).toContain('Synergistic Jump vs Building Solo');
    expect(simHtml).toContain('Combined Best Teams Unlocked');
  });

  it('computes Endgame Who-To-Build marginal gains, unlockedFirstClear, whatIfCandidateIds, and renders EndgameWhoToBuildPanel', () => {
    const preset = CANONICAL_ROTATIONS.rotations.find((r) => r.teamCount === 2)!;
    const pool = CANONICAL_CHARACTERS.slice(0, 12);

    // 1. Sparse roster (5 built agents -> cannot clear 2 teams of 3 -> unlockedFirstClear = true when adding 6th)
    const sparseBuilt = pool.slice(0, 5).map((c) => c.id);
    const sparseEngine = createOptimizerEngine();
    sparseEngine.init(pool, sparseBuilt);

    const unlockRes = computeEndgameWhoToBuild(sparseEngine, {
      presetId: preset.id,
      presetName: preset.name,
      request: {
        slots: preset.slots,
        buffOptions: preset.buffOptions,
        allowDuplicateBuffOptions: preset.allowDuplicateBuffOptions,
        onlyIncludeBuilt: true,
        onlyIncludeReleased: false,
        maxOptions: 1,
      },
      candidateIds: [pool[5]!.id, pool[6]!.id],
      whatIfCandidateIds: [pool[5]!.id],
      includeUnreleased: true,
    });

    expect(unlockRes.baselineCombination).toBeNull();
    expect(unlockRes.recommendations.length).toBe(2);
    expect(unlockRes.recommendations.some((r) => r.unlockedFirstClear)).toBe(true);
    expect(unlockRes.whatIfResult?.unlockedFirstClear).toBe(true);
    expect(unlockRes.whatIfResult?.combination).not.toBeNull();

    // 2. Existing baseline (8 built agents) -> measures positive deltaTotalStrength / improvedSlotNames
    const fullBuilt = pool.slice(0, 8).map((c) => c.id);
    const fullEngine = createOptimizerEngine();
    fullEngine.init(pool, fullBuilt);
    const upgradeRes = computeEndgameWhoToBuild(fullEngine, {
      presetId: preset.id,
      presetName: preset.name,
      request: {
        slots: preset.slots,
        buffOptions: preset.buffOptions,
        allowDuplicateBuffOptions: preset.allowDuplicateBuffOptions,
        onlyIncludeBuilt: true,
        onlyIncludeReleased: false,
        maxOptions: 1,
      },
      candidateIds: [pool[8]!.id, pool[9]!.id],
      includeUnreleased: true,
    });

    expect(upgradeRes.baselineCombination).not.toBeNull();
    expect(upgradeRes.recommendations).toHaveLength(2);
    for (const rec of upgradeRes.recommendations) {
      expect(typeof rec.deltaSortScore).toBe('number');
      expect(typeof rec.deltaTotalStrength).toBe('number');
      expect(Array.isArray(rec.improvedSlotNames)).toBe(true);
    }

    // 3. SSR render of EndgameWhoToBuildPanel and WhoToBuildView mode toggle
    const profile = createDefaultUserProfile('2026-12-06T00:00:00.000Z');
    profile.builtIds = fullBuilt;
    const panelHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile: profile,
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'who-to-build',
          forceInThread: true,
          children: createElement(EndgameWhoToBuildPanel, {
            selectedWhatIfIds: [],
            onToggleWhatIf: () => {},
            onClearWhatIf: () => {},
            includeUnreleased: true,
            onToggleIncludeUnreleased: () => {},
          }),
        }),
      })
    );
    expect(panelHtml).toContain('endgame-who-to-build-panel');
    expect(panelHtml).toContain('Target Endgame Rotation');

    const wtbViewHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile: profile,
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'who-to-build',
          forceInThread: true,
          children: createElement(WhoToBuildView),
        }),
      })
    );
    expect(wtbViewHtml).toContain('General Meta');
    expect(wtbViewHtml).toContain('Endgame Impact');
  });
});

describe('2-Lens Pull Advisor (General Meta Tier-Score + Combined SD5+DA Endgame) & Investment-Aware What-If', () => {
  it('ranks General Meta New Agents strictly by Tier Score, Vertical Upgrades by fixed-denominator % Tier Score, and merges combined SD5+DA Endgame pulls', () => {
    const builtIds = [
      'miyabi',
      'trigger',
      'astra-yao',
      'nicole',
      'soukaku',
      'yanagi',
      'lighter',
      'evelyn',
      'lucy',
    ];
    const unbuiltIds = ['ye-shunguang', 'yixuan', 'vivian', 'jane-doe'];
    const subset = [...builtIds, ...unbuiltIds]
      .map((id) => CHARS_BY_ID.get(id)!)
      .filter(Boolean);

    const engine = createOptimizerEngine();
    engine.init(subset, builtIds);

    const advisor = computeGeneralPullAdvisor(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      includeHorizontal: true,
      includeVertical: true,
      includeUnreleased: true,
    });

    expect(
      advisor.horizontalOptions.filter((o) => o.pullCost <= 1).length
    ).toBe(unbuiltIds.length);
    expect(advisor.verticalOptions.length).toBeGreaterThan(0);
    expect(
      advisor.verticalOptions.some(
        (opt) => opt.upgradeKind === 'mindscapeJump' && opt.pullCost === 2
      )
    ).toBe(true);

    // 1. General Meta -> New Agents: sorted by deltaAccountStrengthPerPull descending (with optional Δ Score mode)
    const onlyHorizontal = filterAndSortGeneralPullOptions(
      advisor.options,
      CHARS_BY_ID,
      {
        scope: 'horizontal',
        sortBy: 'deltaAccountStrengthPerPull',
        includeTwoPulls: false,
        onlyReleased: false,
        searchQuery: '',
        attributes: [],
        specialties: [],
      }
    );
    expect(onlyHorizontal.length).toBe(unbuiltIds.length);
    expect(
      onlyHorizontal.every((i) => i.option.category === 'horizontal')
    ).toBe(true);
    expect(
      onlyHorizontal.some(
        (i) => i.character.rank === 'S' && i.option.pullCost > 1
      )
    ).toBe(false);
    for (let i = 1; i < onlyHorizontal.length; i += 1) {
      const prev = onlyHorizontal[i - 1]!.option;
      const cur = onlyHorizontal[i]!.option;
      expect(prev.deltaAccountStrengthPerPull ?? 0).toBeGreaterThanOrEqual(
        cur.deltaAccountStrengthPerPull ?? 0
      );
    }

    const allUnified = filterAndSortGeneralPullOptions(
      advisor.options,
      CHARS_BY_ID,
      {
        scope: 'all',
        sortBy: 'deltaAccountStrength',
        includeTwoPulls: false,
        onlyReleased: false,
        searchQuery: '',
        attributes: [],
        specialties: [],
      }
    );
    expect(allUnified.some((i) => i.option.category === 'horizontal')).toBe(true);
    expect(allUnified.some((i) => i.option.category === 'vertical')).toBe(true);
    for (let i = 1; i < allUnified.length; i += 1) {
      const prev = allUnified[i - 1]!.option;
      const cur = allUnified[i]!.option;
      expect(prev.deltaAccountStrength ?? 0).toBeGreaterThanOrEqual(
        cur.deltaAccountStrength ?? 0
      );
    }

    const horizontalWithTwoPulls = filterAndSortGeneralPullOptions(
      advisor.options,
      CHARS_BY_ID,
      {
        scope: 'horizontal',
        includeTwoPulls: true,
        onlyReleased: false,
        searchQuery: '',
        attributes: [],
        specialties: [],
      }
    );
    expect(horizontalWithTwoPulls.length).toBeGreaterThan(onlyHorizontal.length);
    expect(
      horizontalWithTwoPulls.some(
        (i) => i.character.rank === 'S' && i.option.pullCost > 1 && i.option.pullCost < 2
      )
    ).toBe(true);
    expect(
      horizontalWithTwoPulls.some(
        (i) => i.character.rank === 'S' && i.option.pullCost === 2
      )
    ).toBe(true);

    // 2. General Meta -> Vertical Upgrades (default includeTwoPulls = false):
    //    excludes >1-pull S-rank options (M0->M2 & M0W0->M1W1) and sorts strictly by deltaAccountStrengthPerPull
    const verticalDefault = filterAndSortGeneralPullOptions(
      advisor.options,
      CHARS_BY_ID,
      {
        scope: 'vertical',
        includeTwoPulls: false,
        onlyReleased: false,
        searchQuery: '',
        attributes: [],
        specialties: [],
      }
    );
    expect(verticalDefault.length).toBeGreaterThan(0);
    expect(verticalDefault.every((i) => i.option.category === 'vertical')).toBe(
      true
    );
    expect(
      verticalDefault.some(
        (i) =>
          i.character.rank === 'S' &&
          (i.option.upgradeKind === 'mindscapeJump' ||
            i.option.upgradeKind === 'comboUpgrade')
      )
    ).toBe(false);
    const sRankSigs = verticalDefault.filter(
      (i) =>
        i.character.rank === 'S' && i.option.upgradeKind === 'sigWEngine'
    );
    expect(sRankSigs.length).toBeGreaterThan(0);
    for (const sig of sRankSigs) {
      expect(sig.option.pullCost).toBe(LIMITED_WENGINE_PULL_COST);
      expect(sig.option.costLabel).toBe('~62 pulls');
    }
    for (let i = 1; i < verticalDefault.length; i += 1) {
      expect(
        verticalDefault[i - 1]!.option.deltaAccountStrengthPerPull ?? 0
      ).toBeGreaterThanOrEqual(
        verticalDefault[i]!.option.deltaAccountStrengthPerPull ?? 0
      );
    }

    // 3. General Meta -> Vertical Upgrades with Include 2-Pull = true:
    //    includes 2-pull M2 jumps and M0W0->M1W1 combos and sorts strictly by deltaAccountStrengthPerPull
    const verticalWithTwoPulls = filterAndSortGeneralPullOptions(
      advisor.options,
      CHARS_BY_ID,
      {
        scope: 'vertical',
        includeTwoPulls: true,
        onlyReleased: false,
        searchQuery: '',
        attributes: [],
        specialties: [],
      }
    );
    expect(verticalWithTwoPulls.length).toBeGreaterThan(verticalDefault.length);
    expect(
      verticalWithTwoPulls.some(
        (i) =>
          i.option.upgradeKind === 'mindscapeJump' && i.character.rank === 'S'
      )
    ).toBe(true);
    expect(
      verticalWithTwoPulls.some(
        (i) =>
          i.option.upgradeKind === 'comboUpgrade' && i.character.rank === 'S'
      )
    ).toBe(true);
    for (let i = 1; i < verticalWithTwoPulls.length; i += 1) {
      expect(
        verticalWithTwoPulls[i - 1]!.option.deltaAccountStrengthPerPull ?? 0
      ).toBeGreaterThanOrEqual(
        verticalWithTwoPulls[i]!.option.deltaAccountStrengthPerPull ?? 0
      );
    }

    // Trigger W1 badge includes real signature W-Engine name
    const triggerW1 = advisor.verticalOptions.find(
      (o) => o.characterId === 'trigger' && o.upgradeKind === 'sigWEngine'
    );
    expect(triggerW1).toBeDefined();
    expect(
      formatPullUpgradeBadgeLabel(triggerW1!, CHARS_BY_ID.get('trigger')!)
    ).toBe('W0 → W1 · Spectral Gaze');

    // 4. Combined SD5 + DA preset catalog defaults to combined-sd5-da and skips Frontier 4 in combined pair
    const catalog = buildEndgameAdvisorPresetCatalog(
      CANONICAL_ROTATIONS.rotations,
      []
    );
    expect(catalog.defaultPresetId).toBe(COMBINED_SD5_DA_PRESET_ID);
    expect(catalog.combinedPair.map((p) => p.mode)).toEqual([
      'shiyu-frontier-5',
      'deadly-assault',
    ]);
    expect(catalog.combinedPair.map((p) => p.id)).toEqual([
      'shiyu-f5-current',
      'deadly-assault-current',
    ]);
    expect(catalog.individualPresets.map((p) => p.id)).toEqual([
      'deadly-assault-current',
      'deadly-assault-adversity',
      'shiyu-f5-current',
      'shiyu-f4-current',
    ]);

    // 5. Combined SD5 + DA Endgame unified All Pulls merge preserves perPresetBreakdown and sorts cleanly
    const combinedInputs = catalog.combinedPair.map((preset) => ({
      presetId: preset.id,
      presetName: preset.name,
      request: {
        slots: preset.slots,
        buffOptions: preset.buffOptions,
        allowDuplicateBuffOptions: preset.allowDuplicateBuffOptions,
        onlyIncludeBuilt: true,
        onlyIncludeReleased: false,
        maxOptions: 1,
      },
    }));
    const endgameRes = computeEndgameWhoToBuild(engine, {
      presetId: COMBINED_SD5_DA_PRESET_ID,
      presetName: COMBINED_SD5_DA_PRESET_NAME,
      request: combinedInputs[0]!.request,
      combinedPresets: combinedInputs,
      includeUnreleased: true,
      includeVerticalUpgrades: true,
    });
    expect(endgameRes.baselineCombinationsByPreset).toHaveLength(2);
    expect(endgameRes.verticalRecommendations?.length).toBeGreaterThan(0);

    const unifiedEndgameAll = mergeAndSortEndgamePullOptions(
      endgameRes.recommendations,
      endgameRes.verticalRecommendations,
      CHARS_BY_ID,
      {
        scope: 'all',
        sortBy: 'deltaSortScore',
        includeTwoPulls: false,
        horizontalTwoPullRecommendations:
          endgameRes.horizontalTwoPullRecommendations,
      }
    );
    expect(unifiedEndgameAll.some((o) => o.category === 'horizontal')).toBe(
      true
    );
    expect(unifiedEndgameAll.some((o) => o.category === 'vertical')).toBe(true);
    expect(
      unifiedEndgameAll.every((o) => (o.perPresetBreakdown?.length ?? 0) === 2)
    ).toBe(true);
    expect(
      unifiedEndgameAll.some(
        (o) =>
          o.character.rank === 'S' &&
          (o.pullCost > 1 || o.upgradeKind === 'mindscapeJump')
      )
    ).toBe(false);
    for (let i = 1; i < unifiedEndgameAll.length; i += 1) {
      const prev = unifiedEndgameAll[i - 1]!;
      const cur = unifiedEndgameAll[i]!;
      if (prev.unlockedFirstClear === cur.unlockedFirstClear) {
        expect(prev.deltaSortScore).toBeGreaterThanOrEqual(cur.deltaSortScore);
      }
    }

    const unifiedEndgameAllWithTwoPulls = mergeAndSortEndgamePullOptions(
      endgameRes.recommendations,
      endgameRes.verticalRecommendations,
      CHARS_BY_ID,
      {
        scope: 'all',
        sortBy: 'deltaSortScorePerPull',
        includeTwoPulls: true,
        horizontalTwoPullRecommendations:
          endgameRes.horizontalTwoPullRecommendations,
      }
    );
    expect(
      unifiedEndgameAllWithTwoPulls.some(
        (o) => o.category === 'horizontal' && o.pullCost > 1
      )
    ).toBe(true);
    expect(
      unifiedEndgameAllWithTwoPulls.some(
        (o) => o.category === 'vertical' && o.upgradeKind === 'comboUpgrade'
      )
    ).toBe(true);

    const unifiedEndgamePerPull = mergeAndSortEndgamePullOptions(
      endgameRes.recommendations,
      endgameRes.verticalRecommendations,
      CHARS_BY_ID,
      {
        scope: 'vertical',
        sortBy: 'deltaSortScorePerPull',
        includeTwoPulls: true,
      }
    );
    expect(unifiedEndgamePerPull.every((o) => o.category === 'vertical')).toBe(
      true
    );
    for (let i = 1; i < unifiedEndgamePerPull.length; i += 1) {
      const prev = unifiedEndgamePerPull[i - 1]!;
      const cur = unifiedEndgamePerPull[i]!;
      if (prev.unlockedFirstClear === cur.unlockedFirstClear) {
        expect(prev.deltaSortScorePerPull).toBeGreaterThanOrEqual(
          cur.deltaSortScorePerPull
        );
      }
    }
  });

  it('supports Built Upgrades + Unbuilt What-If pool filtering, auto-upgrade defaults, and inline M0-M6 / W1 SSR controls', () => {
    const builtIds = ['miyabi', 'astra-yao', 'nicole', 'soukaku', 'yanagi', 'lighter'];
    const builtSet = new Set(builtIds);
    const miyabi = CHARS_BY_ID.get('miyabi')!;
    const trigger = CHARS_BY_ID.get('trigger')!;

    // Pool filtering: Built Upgrades vs Unbuilt vs All
    const builtPool = filterWhatIfPoolCharacters(
      CANONICAL_CHARACTERS,
      builtSet,
      'built',
      ''
    );
    expect(builtPool).toHaveLength(builtIds.length);
    expect(builtPool.every((c) => builtSet.has(c.id))).toBe(true);

    const unbuiltPool = filterWhatIfPoolCharacters(
      CANONICAL_CHARACTERS,
      builtSet,
      'unbuilt',
      ''
    );
    expect(unbuiltPool).toHaveLength(CANONICAL_CHARACTERS.length - builtIds.length);
    expect(unbuiltPool.every((c) => !builtSet.has(c.id))).toBe(true);

    const allPool = filterWhatIfPoolCharacters(
      CANONICAL_CHARACTERS,
      builtSet,
      'all',
      ''
    );
    expect(allPool).toHaveLength(CANONICAL_CHARACTERS.length);

    // Auto-initialization defaults for Built vs Unbuilt What-If selections
    expect(buildDefaultWhatIfInvestment(miyabi, builtSet, {}, true)).toEqual({
      mindscape: 0,
      wEnginePhase: 1,
      hasSigWEngine: true,
    });
    expect(
      buildDefaultWhatIfInvestment(
        miyabi,
        builtSet,
        { miyabi: { mindscape: 0, hasSigWEngine: true } },
        true
      )
    ).toEqual({
      mindscape: 1,
      wEnginePhase: 1,
      hasSigWEngine: true,
    });
    expect(buildDefaultWhatIfInvestment(trigger, builtSet, {}, true)).toEqual({
      mindscape: 0,
      wEnginePhase: 0,
      hasSigWEngine: false,
    });

    // Run real investment-aware What-If with Trigger M0W1 (unbuilt) + Miyabi M2W1 (built)
    const subset = [...builtIds, 'trigger', 'ye-shunguang']
      .map((id) => CHARS_BY_ID.get(id)!)
      .filter(Boolean);
    const engine = createOptimizerEngine();
    engine.init(subset, builtIds);
    const whatIfInvestments = {
      trigger: { mindscape: 0 as const, hasSigWEngine: true },
      miyabi: { mindscape: 2 as const, hasSigWEngine: true },
    };
    const simResult = computeWhoToBuild(
      engine,
      DEFAULT_TIER_LIST_PARAMS,
      ['trigger', 'ye-shunguang'],
      ['trigger', 'miyabi'],
      whatIfInvestments
    );

    const simHtml = renderToStaticMarkup(
      createElement(WhatIfPullSimulator, {
        characters: subset,
        charactersById: CHARS_BY_ID,
        builtIdSet: builtSet,
        selectedIds: ['trigger', 'miyabi'],
        whatIfInvestments,
        currentInvestments: {},
        applyInvestments: true,
        onToggleCandidate: () => {},
        onSetCandidates: () => {},
        onUpdateWhatIfInvestment: () => {},
        onClearSelection: () => {},
        soloRecommendations: simResult.recommendations,
        simulation: simResult.whatIfSimulation,
        loading: false,
        metaStrengthThreshold: DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
        onOpenCharacterDetail: () => {},
        onJumpToTeam: () => {},
      })
    );

    expect(simHtml).toContain('what-if-toggle-pool');
    expect(simHtml).toContain('Browse &amp; Add Agents');
    expect(simHtml).toContain('Trigger simulated Mindscape');
    expect(simHtml).toContain('Miyabi simulated Mindscape');
    expect(simHtml).toContain('Trigger simulated W-Engine phase');
    expect(simHtml).toContain('Miyabi simulated W-Engine phase');
    expect(simHtml).toContain('>M0<');
    expect(simHtml).toContain('>M2<');
    expect(simHtml).toContain('>M6<');
    expect(simHtml).toContain('>W0<');
    expect(simHtml).toContain('>W1<');
    expect(simHtml).toContain('>W5<');
    expect(simHtml).toContain('Built');
    expect(simHtml).toContain('New');
    expect(simHtml).toContain('Any Pull (1+)');
    expect(simHtml).toContain('2+ Pulls Together');
  });

  it('renders Option A WhoToBuildView with unified General Meta & Endgame Impact filter order, X-Ray / Target Rotation panels, and drawers via SSR', () => {
    const profile = createDefaultUserProfile('2026-12-06T00:00:00.000Z');
    profile.builtIds = SAMPLE_CHARS.slice(0, 9).map((c) => c.id);

    const generalHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile: profile,
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'who-to-build',
          initialWhoToBuildMode: 'general',
          forceInThread: true,
          children: createElement(WhoToBuildView),
        }),
      })
    );

    const endgameViewHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile: profile,
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'who-to-build',
          initialWhoToBuildMode: 'endgame',
          forceInThread: true,
          children: createElement(WhoToBuildView),
        }),
      })
    );

    // Identical control & filter sequence across both General Meta and Endgame Impact
    const sharedControlOrder = [
      'All Pulls',
      'New Agents',
      'Vertical Upgrades',
      'Δ / Pull',
      'Δ Score',
      'Include 2-Pull',
      'Only Released',
      'On Banner (UP)',
      'Edit Built Roster',
      'Filter pulls &amp; upgrades',
      'Filter by Agents',
      'Attribute',
      'Specialty',
    ];
    for (const renderedHtml of [generalHtml, endgameViewHtml]) {
      const rowStart = renderedHtml.indexOf('Pull recommendation view');
      expect(rowStart).toBeGreaterThan(-1);
      let cursor = rowStart;
      for (const token of sharedControlOrder) {
        const idx = renderedHtml.indexOf(token, cursor);
        expect(idx).toBeGreaterThan(cursor);
        cursor = idx;
      }
      expect(renderedHtml).toContain('aria-pressed="false"');
      expect(renderedHtml).toContain('agent-shortlist-picker');
      expect(renderedHtml).toContain('what-if-toggle-pool');
    }

    // Mode-specific config buttons, notes, and dedicated overview panels
    expect(generalHtml).toContain('open-account-benchmark-btn');
    expect(generalHtml).toContain('Benchmark');
    expect(generalHtml).toContain('general-benchmark-note');
    expect(generalHtml).not.toContain('wtb-general-sort-select');
    expect(generalHtml).not.toContain('Top-3 Neutral Squads');

    expect(endgameViewHtml).toContain('open-endgame-rotation-btn');
    expect(endgameViewHtml).toContain('Rotation');
    expect(endgameViewHtml).toContain('endgame-rotation-note');
    expect(endgameViewHtml).toContain('endgame-target-rotation-bar');
    expect(endgameViewHtml).toContain('Target Endgame Rotation');
    expect(endgameViewHtml).toContain('endgame-combined-note');
    expect(endgameViewHtml).toContain('endgame-bar-open-rotation-btn');
    expect(endgameViewHtml).toContain('endgame-toggle-baseline-lineups');

    const engine = createOptimizerEngine();
    engine.init(SAMPLE_CHARS, profile.builtIds, []);
    const snapshot = evaluateAccountStrengthSnapshot(
      engine,
      DEFAULT_ACCOUNT_BENCHMARK_CONFIG
    );
    const xrayHtml = renderToStaticMarkup(
      createElement(AccountStrengthXRayBar, {
        summary: snapshot,
        focusTarget: { kind: 'pillar', id: 'rupture', label: 'Rupture' },
        onSelectFocusTarget: () => {},
        isBenchmarkCustomized: true,
      })
    );
    expect(xrayHtml).toContain('account-strength-xray');
    expect(xrayHtml).toContain('Archetype Pillars');
    expect(xrayHtml).toContain('Custom Benchmark');
    expect(xrayHtml).toContain('xray-focus-banner');
    expect(xrayHtml).toContain('Focus: Rupture');

    const drawerHtml = renderToStaticMarkup(
      createElement(AccountBenchmarkDrawer, {
        isOpen: true,
        onClose: () => {},
        config: DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
        characters: SAMPLE_CHARS,
        isCustomized: false,
        onApply: () => {},
        onReset: () => {},
      })
    );
    expect(drawerHtml).toContain('Account Benchmark');
    expect(drawerHtml).not.toContain('benchmark-gauntlet-mode');
    expect(drawerHtml).not.toContain('High Precision');
    expect(drawerHtml).toContain('Evasive Assist Check');

    const presetCatalog = buildEndgameAdvisorPresetCatalog(
      CANONICAL_ROTATIONS.rotations,
      []
    );
    const singleRotationBarHtml = renderToStaticMarkup(
      createElement(EndgameTargetRotationBar, {
        isCombinedMode: false,
        combinedPair: presetCatalog.combinedPair,
        activeSinglePreset: presetCatalog.individualPresets[0],
        activeTargetLabel: presetCatalog.individualPresets[0]!.name,
        result: null,
        combinedBaselineSummary: null,
        loading: false,
        charactersById: CHARS_BY_ID,
        onJumpToTeam: () => {},
        onOpenRotationDrawer: () => {},
        isRotationCustomized: true,
      })
    );
    expect(singleRotationBarHtml).toContain('endgame-target-rotation-bar');
    expect(singleRotationBarHtml).toContain('Baseline Score');
    expect(singleRotationBarHtml).toContain('Target Endgame Rotation');
    expect(singleRotationBarHtml).toContain('disjoint stage check');

    const rotationDrawerHtml = renderToStaticMarkup(
      createElement(EndgameRotationDrawer, {
        isOpen: true,
        onClose: () => {},
        catalog: presetCatalog,
        selectedPresetId: COMBINED_SD5_DA_PRESET_ID,
        onSelectPresetId: () => {},
        onJumpToEndgameTab: () => {},
      })
    );
    expect(rotationDrawerHtml).toContain('Target Endgame Rotation');
    expect(rotationDrawerHtml).toContain(
      `<option value="${COMBINED_SD5_DA_PRESET_ID}" selected="">${COMBINED_SD5_DA_PRESET_NAME}</option>`
    );
    expect(rotationDrawerHtml).toContain('Deadly Assault (3-team)');
    expect(rotationDrawerHtml).toContain('Deadly Assault — Adversity (1-team)');
    expect(rotationDrawerHtml).toContain('Shiyu Defense — Frontier 5 (3-team)');
    expect(rotationDrawerHtml).toContain('Shiyu Defense — Frontier 4 (2-team)');
    expect(rotationDrawerHtml).toContain('Edit Presets in Endgame');

    // Verify 1-team Adversity advisor evaluation completes cleanly
    const advPreset = presetCatalog.individualPresets.find(
      (p) => p.id === 'deadly-assault-adversity'
    )!;
    const advAdvisor = computeEndgameWhoToBuild(engine, {
      presetId: advPreset.id,
      presetName: advPreset.name,
      request: {
        slots: advPreset.slots,
        buffOptions: advPreset.buffOptions,
        allowDuplicateBuffOptions: advPreset.allowDuplicateBuffOptions,
        onlyIncludeBuilt: true,
        onlyIncludeReleased: false,
        maxOptions: 1,
      },
      includeUnreleased: true,
    });
    expect(advAdvisor.recommendations.length).toBeGreaterThan(0);

    // Impact-based X-Ray focus includes all roles (Support/Stun/etc.) with positive pillar delta
    const sampleAdvisor = computeGeneralPullAdvisor(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      accountBenchmark: DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
      includeHorizontal: true,
      includeVertical: false,
    });
    const focusedAttack = filterAndSortGeneralPullOptions(
      sampleAdvisor.options,
      CHARS_BY_ID,
      {
        scope: 'horizontal',
        sortBy: 'deltaAccountStrength',
        includeTwoPulls: false,
        onlyReleased: false,
        searchQuery: '',
        attributes: [],
        specialties: [],
        focusTarget: { kind: 'pillar', id: 'attack', label: 'Attack' },
      }
    );
    expect(focusedAttack.length).toBeGreaterThan(0);
    for (let i = 1; i < focusedAttack.length; i++) {
      const prev =
        focusedAttack[i - 1]!.option.accountStrengthPillarDeltas?.attack ?? 0;
      const curr =
        focusedAttack[i]!.option.accountStrengthPillarDeltas?.attack ?? 0;
      expect(prev).toBeGreaterThanOrEqual(curr);
    }

    const endgameHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile: profile,
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'who-to-build',
          forceInThread: true,
          children: createElement(EndgameWhoToBuildPanel, {
            selectedWhatIfIds: [profile.builtIds[0]!],
            whatIfInvestments: {
              [profile.builtIds[0]!]: { mindscape: 1, hasSigWEngine: true },
            },
            onToggleWhatIf: () => {},
            onUpdateWhatIfInvestment: () => {},
            onClearWhatIf: () => {},
            includeUnreleased: true,
            onToggleIncludeUnreleased: () => {},
          }),
        }),
      })
    );

    // Separate Target Endgame Rotation panel, combined note & shared What-If bundle simulator
    expect(endgameHtml).toContain('endgame-who-to-build-panel');
    expect(endgameHtml).toContain('endgame-target-rotation-bar');
    expect(endgameHtml).toContain('Target Endgame Rotation');
    expect(endgameHtml).toContain('endgame-combined-note');
    expect(endgameHtml).toContain(
      'Scores average the active Shiyu F5 and Deadly Assault rotations'
    );
    expect(endgameHtml).toContain('endgame-bar-open-rotation-btn');
    expect(endgameHtml).toContain('endgame-toggle-baseline-lineups');
    expect(endgameHtml).toContain('what-if-toggle-pool');
    expect(endgameHtml).toContain('Browse &amp; Add Agents');
    expect(endgameHtml).toContain('What-If Pull Simulator');
    expect(endgameHtml).toContain('endgame-what-if-expected-pulls');
    expect(endgameHtml).toContain('>M1<');
    expect(endgameHtml).toContain('>W1<');
    expect(endgameHtml).toContain('endgame-unified-pull-list');
    expect(endgameHtml).toContain('Ranked Pulls &amp; Upgrades');

    // Shared Filter by Agents shortlist picker & capital Pull wording render in WhoToBuildView
    expect(generalHtml).toContain('agent-shortlist-picker');
    expect(generalHtml).toContain('Filter by Agents');
    expect(generalHtml).toContain(' / Pull');

    // Try Top 2 Picks renders for mixed Built vertical upgrade + New agent preset picks
    const bundleTopPicksHtml = renderToStaticMarkup(
      createElement(WhatIfBundlePanel, {
        characters: SAMPLE_CHARS,
        charactersById: CHARS_BY_ID,
        builtIdSet: new Set(profile.builtIds),
        selectedIds: [],
        onToggleCandidate: () => {},
        onSetCandidates: () => {},
        onClearSelection: () => {},
        onOpenCharacterDetail: () => {},
        topPicks: [
          {
            characterId: profile.builtIds[0]!,
            label: 'Sig W1',
            investment: { mindscape: 0, wEnginePhase: 1, hasSigWEngine: true },
          },
          {
            characterId: SAMPLE_CHARS[9]!.id,
            label: 'New Agent · M0W0',
          },
        ],
      })
    );
    expect(bundleTopPicksHtml).toContain('Try Top 2 Picks');
    expect(bundleTopPicksHtml).toContain('what-if-try-top-picks');
    expect(bundleTopPicksHtml).not.toContain('Try Top 2 Unbuilt');

    // Endgame % gain helpers & shared search/attribute/specialty filtering on mergeAndSortEndgamePullOptions
    expect(computeEndgameDeltaPct(0.29, 14.0)).toBeCloseTo(2.0714, 3);
    expect(formatEndgameSignedPct(2.0714)).toBe('+2.1%');
    expect(formatEndgameSignedPct(-1.54)).toBe('-1.5%');
    expect(formatEndgameSignedPct(0)).toBe('0.0%');
    expect(computeEndgameDeltaPct(10.5, 0)).toBeNull();

    const endgameRaw = computeEndgameWhoToBuild(engine, {
      presetId: CANONICAL_ROTATIONS.rotations[0]!.id,
      presetName: CANONICAL_ROTATIONS.rotations[0]!.name,
      request: {
        slots: CANONICAL_ROTATIONS.rotations[0]!.slots,
        buffOptions: CANONICAL_ROTATIONS.rotations[0]!.buffOptions,
        onlyIncludeBuilt: true,
        onlyIncludeReleased: false,
      },
      includeUnreleased: true,
      includeVerticalUpgrades: true,
    });
    const firstCand = CHARS_BY_ID.get(endgameRaw.recommendations[0]!.characterId)!;
    const filteredEndgameBySearchAndAttr = mergeAndSortEndgamePullOptions(
      endgameRaw.recommendations,
      endgameRaw.verticalRecommendations,
      CHARS_BY_ID,
      {
        scope: 'all',
        sortBy: 'deltaSortScorePerPull',
        includeTwoPulls: false,
        searchQuery: firstCand.name.slice(0, 4),
        attributes: [firstCand.attribute],
        specialties: [firstCand.specialty],
      }
    );
    expect(filteredEndgameBySearchAndAttr.length).toBeGreaterThan(0);
    expect(
      filteredEndgameBySearchAndAttr.every(
        (item) =>
          item.character.attribute === firstCand.attribute &&
          item.character.specialty === firstCand.specialty
      )
    ).toBe(true);
  });

  it('filters General Meta (New Agents & Vertical Upgrades) and Endgame Impact by specific-agent shortlist and renders AgentShortlistPicker chips cleanly', () => {
    const builtIds = SAMPLE_CHARS.slice(0, 9).map((c) => c.id);
    const engine = createOptimizerEngine();
    engine.init(SAMPLE_CHARS, builtIds);

    const generalRes = computeGeneralPullAdvisor(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      includeHorizontal: true,
      includeVertical: true,
    });

    const targetNewIds = SAMPLE_CHARS.slice(9, 11).map((c) => c.id);
    const targetBuiltIds = builtIds
      .filter((id) => CHARS_BY_ID.get(id)?.rank === 'S')
      .slice(0, 2);
    const shortlist = [...targetNewIds, ...targetBuiltIds];

    const filteredHorizontal = filterAndSortGeneralPullOptions(
      generalRes.options,
      CHARS_BY_ID,
      {
        scope: 'horizontal',
        includeTwoPulls: false,
        onlyReleased: false,
        searchQuery: '',
        attributes: [],
        specialties: [],
        agentIds: shortlist,
      }
    );
    expect(filteredHorizontal.length).toBe(targetNewIds.length);
    expect(
      filteredHorizontal.every((item) =>
        shortlist.includes(item.option.characterId)
      )
    ).toBe(true);

    const filteredVertical = filterAndSortGeneralPullOptions(
      generalRes.options,
      CHARS_BY_ID,
      {
        scope: 'vertical',
        includeTwoPulls: false,
        onlyReleased: false,
        searchQuery: '',
        attributes: [],
        specialties: [],
        agentIds: shortlist,
      }
    );
    expect(filteredVertical.length).toBeGreaterThan(0);
    expect(
      filteredVertical.every((item) =>
        targetBuiltIds.includes(item.option.characterId)
      )
    ).toBe(true);

    // Works cleanly alongside Attribute filters
    const firstNewAttr = CHARS_BY_ID.get(targetNewIds[0]!)!.attribute;
    const combinedAttrShortlist = filterAndSortGeneralPullOptions(
      generalRes.options,
      CHARS_BY_ID,
      {
        scope: 'horizontal',
        includeTwoPulls: false,
        onlyReleased: false,
        searchQuery: '',
        attributes: [firstNewAttr],
        specialties: [],
        agentIds: shortlist,
      }
    );
    expect(
      combinedAttrShortlist.every(
        (item) =>
          shortlist.includes(item.character.id) &&
          item.character.attribute === firstNewAttr
      )
    ).toBe(true);

    // Endgame Impact filtering with the exact same shortlist
    const sd5 = CANONICAL_ROTATIONS.rotations.find(
      (r) => r.active && r.mode === 'shiyu-frontier-5'
    )!;
    const endgameRes = computeEndgameWhoToBuild(engine, {
      presetId: sd5.id,
      presetName: sd5.name,
      request: {
        slots: sd5.slots,
        buffOptions: sd5.buffOptions,
        allowDuplicateBuffOptions: sd5.allowDuplicateBuffOptions,
        onlyIncludeBuilt: true,
        onlyIncludeReleased: false,
        maxOptions: 1,
      },
      includeVerticalUpgrades: true,
    });
    const endgameShortlistedAll = mergeAndSortEndgamePullOptions(
      endgameRes.recommendations,
      endgameRes.verticalRecommendations,
      CHARS_BY_ID,
      {
        scope: 'all',
        sortBy: 'deltaSortScore',
        includeTwoPulls: false,
        agentIds: shortlist,
      }
    );
    expect(endgameShortlistedAll.length).toBeGreaterThan(0);
    expect(
      endgameShortlistedAll.every((item) => shortlist.includes(item.characterId))
    ).toBe(true);

    // SSR of AgentShortlistPicker with 2 shortlisted agents
    const pickerHtml = renderToStaticMarkup(
      createElement(AgentShortlistPicker, {
        characters: SAMPLE_CHARS,
        charactersById: CHARS_BY_ID,
        builtIdSet: new Set(builtIds),
        selectedAgentIds: targetNewIds,
        onAddAgent: () => {},
        onRemoveAgent: () => {},
        onClearAgents: () => {},
      })
    );
    expect(pickerHtml).toContain('Filter by Agents');
    expect(pickerHtml).toContain('Shortlist: 2 agents');
    expect(pickerHtml).toContain('Clear Agents');
    expect(pickerHtml).toContain(CHARS_BY_ID.get(targetNewIds[0]!)!.name);
    expect(pickerHtml).toContain(CHARS_BY_ID.get(targetNewIds[1]!)!.name);
  });

  it('renders >1.000 Tier Score baseline ceiling clarity caption on PullUpgradeOptionCard and P0-P6 selector in WhatIfPullSimulator for Potential agents', () => {
    const ellenBase = CANONICAL_CHARACTERS.find((c) => c.id === 'ellen')!;
    const miyabiBase = CANONICAL_CHARACTERS.find((c) => c.id === 'miyabi')!;
    const potentialEllen: Character = {
      ...ellenBase,
      investmentModifiers: {
        ...ellenBase.investmentModifiers,
        potentials: {
          1: { summary: 'P1 Permafrost Zone', baseStrengthDelta: 0.5 },
          6: { summary: 'P6 Awakening Lv.6', baseStrengthDelta: 0.1 },
        },
      },
    };

    const charsMap = new Map(CHARS_BY_ID);
    charsMap.set('ellen', potentialEllen);

    // 1. Vertical upgrade card with newTierScore > 1.000 renders clarity caption + tooltip
    const aboveCeilingHtml = renderToStaticMarkup(
      createElement(PullUpgradeOptionCard, {
        item: {
          rank: 1,
          character: miyabiBase,
          option: {
            id: 'ver:miyabi:sigWEngine',
            category: 'vertical',
            upgradeKind: 'sigWEngine',
            characterId: miyabiBase.id,
            label: '+W1',
            pullCost: 1,
            costLabel: '1 Pull',
            fromInvestment: {
              mindscape: 0,
              wEnginePhase: 0,
              hasSigWEngine: false,
            },
            toInvestment: {
              mindscape: 0,
              wEnginePhase: 1,
              hasSigWEngine: true,
            },
            baselineTop3Strength: 45,
            newTop3Strength: 46,
            deltaTop3Strength: 1,
            deltaTop3PerPull: 1,
            baselineSlotCount: 3,
            evaluatedSlotCount: 3,
            unlockedNewSquadSlot: false,
            baselinePeakStrength: 16,
            newPeakStrength: 17,
            deltaPeakStrength: 1,
            baselineMetaTeamsCount: 20,
            newMetaTeamsCount: 25,
            deltaMetaTeamsCount: 5,
            newTop3Lineup: null,
            topImprovedTeams: [],
            baselineTier: 'Tier 0',
            baselineTierScore: 0.9,
            newTier: 'Tier 0',
            newTierScore: 1.058,
            deltaTierScore: 0.158,
            deltaTierScorePct: 17.56,
            deltaTierScorePctPerPull: 17.56,
            charMaxTeamStrengthBefore: 16,
            charMaxTeamStrengthAfter: 17,
            charDeltaMaxTeamStrength: 1,
            charMetaTeamsBefore: 20,
            charMetaTeamsAfter: 25,
            charDeltaMetaTeams: 5,
          },
        },
        builtIdSet: new Set([miyabiBase.id]),
        charactersById: charsMap,
        inSim: false,
        expanded: false,
        onToggleExpand: () => {},
        onMarkBuilt: () => {},
        onApplyUpgrade: () => {},
        onToggleSim: () => {},
        onOpenDetail: () => {},
        onJumpToTeam: () => {},
      })
    );
    expect(aboveCeilingHtml).toContain('0.900');
    expect(aboveCeilingHtml).toContain('1.058');
    expect(aboveCeilingHtml).toContain('tier-score-ceiling-caption');
    expect(aboveCeilingHtml).toContain('Exceeds 1.000 baseline ceiling');
    expect(aboveCeilingHtml).toContain('fixed baseline denominators');

    // 2. Vertical upgrade card with newTierScore <= 1.000 (Free Potential) omits ceiling caption and renders Free (Potential)
    const freePotentialHtml = renderToStaticMarkup(
      createElement(PullUpgradeOptionCard, {
        item: {
          rank: 2,
          character: potentialEllen,
          option: {
            id: 'ver:ellen:P3->P6',
            category: 'vertical',
            upgradeKind: 'potential',
            characterId: potentialEllen.id,
            label: 'P3→P6',
            pullCost: 0,
            costLabel: 'Free (Potential)',
            fromInvestment: {
              mindscape: 0,
              wEnginePhase: 0,
              hasSigWEngine: false,
              potential: 3,
            },
            toInvestment: {
              mindscape: 0,
              wEnginePhase: 0,
              hasSigWEngine: false,
              potential: 6,
            },
            baselineTop3Strength: 42,
            newTop3Strength: 42.6,
            deltaTop3Strength: 0.6,
            deltaTop3PerPull: 0.6,
            baselineSlotCount: 3,
            evaluatedSlotCount: 3,
            unlockedNewSquadSlot: false,
            baselinePeakStrength: 15,
            newPeakStrength: 15,
            deltaPeakStrength: 0,
            baselineMetaTeamsCount: 15,
            newMetaTeamsCount: 18,
            deltaMetaTeamsCount: 3,
            newTop3Lineup: null,
            topImprovedTeams: [],
            baselineTier: 'Tier 2',
            baselineTierScore: 0.81,
            newTier: 'Tier 1.5',
            newTierScore: 0.885,
            deltaTierScore: 0.075,
            deltaTierScorePct: 9.26,
            deltaTierScorePctPerPull: 9.26,
            charMaxTeamStrengthBefore: 12.6,
            charMaxTeamStrengthAfter: 13.2,
            charDeltaMaxTeamStrength: 0.6,
            charMetaTeamsBefore: 10,
            charMetaTeamsAfter: 13,
            charDeltaMetaTeams: 3,
          },
        },
        builtIdSet: new Set([potentialEllen.id]),
        charactersById: charsMap,
        inSim: false,
        expanded: false,
        onToggleExpand: () => {},
        onMarkBuilt: () => {},
        onApplyUpgrade: () => {},
        onToggleSim: () => {},
        onOpenDetail: () => {},
        onJumpToTeam: () => {},
      })
    );
    expect(freePotentialHtml).toContain('P3 → P6 · Awakened Potential');
    expect(freePotentialHtml).toContain('Free (Potential)');
    expect(freePotentialHtml).toContain('M0W0P3');
    expect(freePotentialHtml).toContain('M0W0P6');
    expect(freePotentialHtml).not.toContain('tier-score-ceiling-caption');

    // 3. WhatIfPullSimulator renders P0-P6 select ONLY for Awakened Potential agents
    const simPotHtml = renderToStaticMarkup(
      createElement(WhatIfPullSimulator, {
        characters: [potentialEllen, miyabiBase],
        charactersById: charsMap,
        builtIdSet: new Set([potentialEllen.id]),
        selectedIds: [potentialEllen.id, miyabiBase.id],
        whatIfInvestments: {
          [potentialEllen.id]: {
            mindscape: 0,
            wEnginePhase: 0,
            hasSigWEngine: false,
            potential: 4,
          },
        },
        currentInvestments: {
          [potentialEllen.id]: { potential: 2 },
        },
        applyInvestments: true,
        onToggleCandidate: () => {},
        onSetCandidates: () => {},
        onUpdateWhatIfInvestment: () => {},
        onClearSelection: () => {},
        soloRecommendations: [],
        simulation: undefined,
        loading: false,
        metaStrengthThreshold: 12,
        onOpenCharacterDetail: () => {},
        onJumpToTeam: () => {},
      })
    );
    expect(simPotHtml).toContain('Ellen simulated Awakened Potential');
    expect(simPotHtml).not.toContain('Miyabi simulated Awakened Potential');
    expect(simPotHtml).toContain('>P0<');
    expect(simPotHtml).toContain('>P6<');
    expect(simPotHtml).toContain('Ellen simulated W-Engine phase');
    expect(simPotHtml).toContain('>W5<');
  });

  it('computes expected pull counts (93.45 agent / 62.37 Sig W-Engine) for What-If bundles and renders M2 / M6W5 baseline tags on TierListView', () => {
    const builtSet = new Set(['roxy', 'nicole', 'pyrois']);

    const unbuiltWithSig = estimateWhatIfBundleExpectedPulls({
      selectedIds: ['miyabi'],
      charactersById: CHARS_BY_ID,
      builtIdSet: builtSet,
      whatIfInvestments: {
        miyabi: { mindscape: 0, wEnginePhase: 1, hasSigWEngine: true },
      },
    });
    expect(unbuiltWithSig.characterPullUnits).toBe(1);
    expect(unbuiltWithSig.wEnginePullUnits).toBe(1);
    expect(unbuiltWithSig.totalPullUnits).toBe(1.67);
    expect(unbuiltWithSig.totalExpectedPulls).toBeCloseTo(
      EXPECTED_PULLS_LIMITED_CHARACTER + EXPECTED_PULLS_LIMITED_WENGINE,
      2
    );

    const builtSigOnly = estimateWhatIfBundleExpectedPulls({
      selectedIds: ['roxy'],
      charactersById: CHARS_BY_ID,
      builtIdSet: builtSet,
      whatIfInvestments: {
        roxy: { mindscape: 0, wEnginePhase: 1, hasSigWEngine: true },
      },
    });
    expect(builtSigOnly.characterPullUnits).toBe(0);
    expect(builtSigOnly.wEnginePullUnits).toBe(1);
    expect(builtSigOnly.totalPullUnits).toBe(0.67);
    expect(builtSigOnly.totalExpectedPulls).toBeCloseTo(
      EXPECTED_PULLS_LIMITED_WENGINE,
      2
    );

    const freeAgentsOnly = estimateWhatIfBundleExpectedPulls({
      selectedIds: ['nicole', 'pyrois'],
      charactersById: CHARS_BY_ID,
      builtIdSet: builtSet,
      whatIfInvestments: {
        nicole: { mindscape: 6, wEnginePhase: 5, hasSigWEngine: true },
      },
    });
    expect(freeAgentsOnly.totalPullUnits).toBe(0);
    expect(freeAgentsOnly.totalExpectedPulls).toBe(0);

    // TierListView in Baseline mode shows M2 / M6W5 tooltip + active Baseline toggle
    const baselineProfile = createDefaultUserProfile('2026-12-08T00:00:00.000Z');
    baselineProfile.builtIds = SAMPLE_CHARS.slice(0, 6).map((c) => c.id);
    baselineProfile.investments = {
      lycaon: { mindscape: 0 },
      rina: { mindscape: 0 },
    };
    baselineProfile.applyInvestments = false;

    const baselineTierHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile: baselineProfile,
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'tier-list',
          forceInThread: true,
          children: createElement(TierListView),
        }),
      })
    );
    expect(baselineTierHtml).toContain('Standard S-Rank M2W1');
    expect(baselineTierHtml).toContain('aria-pressed="true"');

    const lycaon = CHARS_BY_ID.get('lycaon')!;
    const nicole = CHARS_BY_ID.get('nicole')!;
    const pyrois = CHARS_BY_ID.get('pyrois')!;
    const miyabi = CHARS_BY_ID.get('miyabi')!;

    expect(
      resolveTierInvestmentTag(lycaon, { mindscape: 0 }, false)
    ).toMatchObject({ label: 'M2W1', isBaseline: true });
    expect(
      resolveTierInvestmentTag(nicole, { mindscape: 0 }, false)
    ).toMatchObject({ label: 'M6W5', isBaseline: true });
    expect(
      resolveTierInvestmentTag(pyrois, undefined, false)
    ).toMatchObject({ label: 'M6W5', isBaseline: true });
    expect(resolveTierInvestmentTag(miyabi, undefined, false)).toBeNull();
    expect(
      resolveTierInvestmentTag(
        lycaon,
        { mindscape: 0, wEnginePhase: 0, hasSigWEngine: false },
        true
      )
    ).toMatchObject({ label: 'M0W0', isBaseline: false });

    const subsetChars = [lycaon, pyrois, miyabi, CHARS_BY_ID.get('astra-yao')!];
    const subsetIds = subsetChars.map((c) => c.id);
    const tierEngine = createOptimizerEngine();
    tierEngine.init(subsetChars, subsetIds);
    const computedTierList = computeTierList(tierEngine, {
      ...DEFAULT_TIER_LIST_PARAMS,
      onlyIncludeBuilt: false,
      onlyIncludeReleased: false,
    });
    const displayEntries = buildTierListDisplayEntries(
      computedTierList,
      CHARS_BY_ID,
      new Set(subsetIds),
      {},
      { searchQuery: '', attributes: [], specialties: [] }
    );
    const lycaonEntry = displayEntries.find((d) => d.character.id === 'lycaon')!;
    const pyroisEntry = displayEntries.find((d) => d.character.id === 'pyrois')!;

    const lycaonTileHtml = renderToStaticMarkup(
      createElement(TierBoardTile, {
        item: lycaonEntry,
        charactersById: CHARS_BY_ID,
        investmentBadge: resolveTierInvestmentTag(
          lycaon,
          { mindscape: 0 },
          false
        ),
        onOpenDetail: () => {},
        onJumpTeam: () => {},
      })
    );
    const pyroisTileHtml = renderToStaticMarkup(
      createElement(TierBoardTile, {
        item: pyroisEntry,
        charactersById: CHARS_BY_ID,
        investmentBadge: resolveTierInvestmentTag(pyrois, undefined, false),
        onOpenDetail: () => {},
        onJumpTeam: () => {},
      })
    );
    expect(lycaonTileHtml).toContain('>M2W1<');
    expect(pyroisTileHtml).toContain('>M6W5<');
  });
});

describe('On Banner (UP) S-Rank Filtering & Badges', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('identifies featured S-Rank pull options only (excluding A-Ranks and free Potentials)', () => {
    const sunbringer = CHARS_BY_ID.get('sunbringer')!;
    const alice = CHARS_BY_ID.get('alice')!;
    const kafka = CHARS_BY_ID.get('kafka')!;
    const miyabi = CHARS_BY_ID.get('miyabi')!;
    const anby = CHARS_BY_ID.get('anby')!;

    expect(isOnBannerPullOption(sunbringer, 'newAgent')).toBe(true);
    expect(isOnBannerPullOption(sunbringer, 'sigWEngine')).toBe(true);
    expect(isOnBannerPullOption(sunbringer, 'mindscape')).toBe(true);
    expect(isOnBannerPullOption(sunbringer, 'comboUpgrade')).toBe(true);
    expect(isOnBannerPullOption(sunbringer, 'potential')).toBe(false);
    expect(isOnBannerPullOption(miyabi, 'newAgent')).toBe(false);
    expect(
      isOnBannerPullOption({ rank: anby.rank, onBanner: true }, 'newAgent')
    ).toBe(false);
    expect(
      isOnBannerPullOption({ rank: anby.rank, onBanner: true }, 'mindscape')
    ).toBe(false);

    // Staggered bannerEndDate auto-expiry
    expect(isOnBannerPullOption(sunbringer, 'newAgent', '2027-01-12')).toBe(true);
    expect(isOnBannerPullOption(alice, 'newAgent', '2027-01-12')).toBe(true);
    expect(isOnBannerPullOption(kafka, 'newAgent', '2027-01-12')).toBe(true);
    expect(isOnBannerPullOption(sunbringer, 'newAgent', '2027-01-13')).toBe(false);
    expect(isOnBannerPullOption(alice, 'newAgent', '2027-01-13')).toBe(false);
    expect(isOnBannerPullOption(kafka, 'newAgent', '2027-01-13')).toBe(true);
    expect(isOnBannerPullOption(kafka, 'newAgent', '2027-01-21')).toBe(true);
    expect(isOnBannerPullOption(kafka, 'newAgent', '2027-01-22')).toBe(false);
  });

  it('filters General Meta and Endgame Impact recommendations strictly by onlyOnBanner for S-Ranks only', () => {
    const sunbringer = CHARS_BY_ID.get('sunbringer')!;
    const robinBase = CHARS_BY_ID.get('robin')!;
    const miyabi = CHARS_BY_ID.get('miyabi')!;
    const anbyBase = CHARS_BY_ID.get('anby')!;

    // Synthetic potential on banner S-Rank & tagged A-Rank confirm both exclusions hold in filters.
    const robinWithPotential: Character = {
      ...robinBase,
      investmentModifiers: {
        ...robinBase.investmentModifiers,
        potentials: {
          1: { summary: 'P1 Test UP Potential', baseStrengthDelta: 0.2 },
          6: { summary: 'P6 Test UP Potential', baseStrengthDelta: 0.5 },
        },
      },
    };
    const taggedAnby: Character = { ...anbyBase, onBanner: true };

    const baseBuilt = CANONICAL_CHARACTERS.filter(
      (c) =>
        c.id !== sunbringer.id &&
        c.id !== robinBase.id &&
        c.id !== miyabi.id &&
        c.id !== anbyBase.id
    ).slice(0, 9);
    const pool: Character[] = [
      ...baseBuilt,
      robinWithPotential,
      sunbringer,
      miyabi,
      taggedAnby,
    ];
    const poolMap = new Map(pool.map((c) => [c.id, c]));
    const builtIds = [...baseBuilt.map((c) => c.id), robinWithPotential.id];
    const builtSet = new Set(builtIds);

    const engine = createOptimizerEngine();
    engine.init(pool, builtIds);

    const wtbRes = computeWhoToBuild(
      engine,
      DEFAULT_TIER_LIST_PARAMS,
      [sunbringer.id, miyabi.id, taggedAnby.id]
    );
    const filteredRecs = filterWhoToBuildRecommendations(
      wtbRes.recommendations,
      poolMap,
      builtSet,
      {
        onlyReleased: false,
        onlyOnBanner: true,
        searchQuery: '',
        attributes: [],
        specialties: [],
      }
    );
    expect(filteredRecs.map((item) => item.character.id)).toEqual([
      sunbringer.id,
    ]);

    const generalRes = computeGeneralPullAdvisor(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      includeHorizontal: true,
      includeVertical: true,
    });
    const generalHoriz = filterAndSortGeneralPullOptions(
      generalRes.options,
      poolMap,
      {
        scope: 'horizontal',
        includeTwoPulls: false,
        onlyReleased: false,
        onlyOnBanner: true,
        searchQuery: '',
        attributes: [],
        specialties: [],
      }
    );
    expect(generalHoriz.map((item) => item.character.id)).toEqual([
      sunbringer.id,
    ]);

    const generalVert = filterAndSortGeneralPullOptions(
      generalRes.options,
      poolMap,
      {
        scope: 'vertical',
        includeTwoPulls: false,
        onlyReleased: false,
        onlyOnBanner: true,
        searchQuery: '',
        attributes: [],
        specialties: [],
      }
    );
    expect(generalVert.length).toBeGreaterThan(0);
    expect(
      generalVert.every(
        (item) =>
          item.character.id === robinWithPotential.id &&
          item.option.upgradeKind !== 'potential'
      )
    ).toBe(true);

    const sd5 = CANONICAL_ROTATIONS.rotations.find(
      (r) => r.active && r.mode === 'shiyu-frontier-5'
    )!;
    const endgameRes = computeEndgameWhoToBuild(engine, {
      presetId: sd5.id,
      presetName: sd5.name,
      request: {
        slots: sd5.slots,
        buffOptions: sd5.buffOptions,
        allowDuplicateBuffOptions: sd5.allowDuplicateBuffOptions,
        onlyIncludeBuilt: true,
        onlyIncludeReleased: false,
        maxOptions: 1,
      },
      includeVerticalUpgrades: true,
    });
    const endgameBannerOnly = mergeAndSortEndgamePullOptions(
      endgameRes.recommendations,
      endgameRes.verticalRecommendations,
      poolMap,
      {
        scope: 'all',
        sortBy: 'deltaSortScore',
        includeTwoPulls: false,
        onlyOnBanner: true,
      }
    );
    expect(endgameBannerOnly.length).toBeGreaterThan(0);
    expect(
      endgameBannerOnly.every(
        (item) =>
          (item.characterId === sunbringer.id ||
            item.characterId === robinWithPotential.id) &&
          item.upgradeKind !== 'potential'
      )
    ).toBe(true);
  });

  it('renders On Banner (UP) toggle in WhoToBuildView and UP badges on featured S-Rank tiles/pull cards only', () => {
    const profile = createDefaultUserProfile('2026-12-08T00:00:00.000Z');
    profile.builtIds = SAMPLE_CHARS.slice(0, 9).map((c) => c.id);

    const wtbHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile: profile,
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'who-to-build',
          forceInThread: true,
          children: createElement(WhoToBuildView),
        }),
      })
    );
    expect(wtbHtml).toContain('data-testid="wtb-on-banner-toggle"');
    expect(wtbHtml).toContain('On Banner (UP) (4)');
    expect(wtbHtml).toContain(
      'For 2-agent package deals, check Synergy Duos in the What-If Pull Simulator.'
    );

    const sunbringer = CHARS_BY_ID.get('sunbringer')!;
    const miyabi = CHARS_BY_ID.get('miyabi')!;
    const robin = CHARS_BY_ID.get('robin')!;
    const kafka = CHARS_BY_ID.get('kafka')!;
    const tierChars = [
      ...SAMPLE_CHARS.slice(0, 4),
      sunbringer,
      miyabi,
      robin,
      kafka,
    ];
    const tierIds = tierChars.map((c) => c.id);
    const tierEngine = createOptimizerEngine();
    tierEngine.init(tierChars, tierIds);
    const tierResult = computeTierList(tierEngine, {
      ...DEFAULT_TIER_LIST_PARAMS,
      onlyIncludeBuilt: false,
      onlyIncludeReleased: false,
    });
    const tierEntries = buildTierListDisplayEntries(
      tierResult,
      CHARS_BY_ID,
      new Set(tierIds),
      {},
      { searchQuery: '', attributes: [], specialties: [] }
    );
    const sunbringerEntry = tierEntries.find(
      (entry) => entry.character.id === sunbringer.id
    )!;
    const kafkaEntry = tierEntries.find(
      (entry) => entry.character.id === kafka.id
    )!;
    const miyabiEntry = tierEntries.find(
      (entry) => entry.character.id === miyabi.id
    )!;

    const sunbringerTileHtml = renderToStaticMarkup(
      createElement(TierBoardTile, {
        item: sunbringerEntry,
        charactersById: CHARS_BY_ID,
        investmentBadge: null,
        onOpenDetail: () => {},
        onJumpTeam: () => {},
      })
    );
    const kafkaTileHtml = renderToStaticMarkup(
      createElement(TierBoardTile, {
        item: kafkaEntry,
        charactersById: CHARS_BY_ID,
        investmentBadge: null,
        onOpenDetail: () => {},
        onJumpTeam: () => {},
      })
    );
    const miyabiTileHtml = renderToStaticMarkup(
      createElement(TierBoardTile, {
        item: miyabiEntry,
        charactersById: CHARS_BY_ID,
        investmentBadge: null,
        onOpenDetail: () => {},
        onJumpTeam: () => {},
      })
    );
    expect(sunbringerTileHtml).toContain('data-testid="on-banner-badge"');
    expect(sunbringerTileHtml).toContain('>UP<');
    expect(sunbringerTileHtml).toContain('ends Jan 12');
    expect(kafkaTileHtml).toContain('data-testid="on-banner-badge"');
    expect(kafkaTileHtml).toContain('>UP<');
    expect(kafkaTileHtml).toContain('ends Jan 21');
    expect(miyabiTileHtml).not.toContain('data-testid="on-banner-badge"');

    const sharedOptionBase = {
      characterId: robin.id,
      pullCost: 1,
      costLabel: '1 Pull',
      fromInvestment: {
        mindscape: 0 as const,
        wEnginePhase: 0 as const,
        hasSigWEngine: false,
      },
      toInvestment: {
        mindscape: 0 as const,
        wEnginePhase: 1 as const,
        hasSigWEngine: true,
      },
      baselineTop3Strength: 45,
      newTop3Strength: 46,
      deltaTop3Strength: 1,
      deltaTop3PerPull: 1,
      baselineSlotCount: 3,
      evaluatedSlotCount: 3,
      unlockedNewSquadSlot: false,
      baselinePeakStrength: 16,
      newPeakStrength: 17,
      deltaPeakStrength: 1,
      baselineMetaTeamsCount: 20,
      newMetaTeamsCount: 25,
      deltaMetaTeamsCount: 5,
      newTop3Lineup: null,
      topImprovedTeams: [],
      baselineTier: 'Tier 0' as const,
      baselineTierScore: 0.9,
      newTier: 'Tier 0' as const,
      newTierScore: 0.95,
      deltaTierScore: 0.05,
      deltaTierScorePct: 5.5,
      deltaTierScorePctPerPull: 5.5,
      charMaxTeamStrengthBefore: 16,
      charMaxTeamStrengthAfter: 17,
      charDeltaMaxTeamStrength: 1,
      charMetaTeamsBefore: 20,
      charMetaTeamsAfter: 25,
      charDeltaMetaTeams: 5,
    };

    const sigCardHtml = renderToStaticMarkup(
      createElement(PullUpgradeOptionCard, {
        item: {
          rank: 1,
          character: robin,
          option: {
            ...sharedOptionBase,
            id: 'ver:robin:sigWEngine',
            category: 'vertical',
            upgradeKind: 'sigWEngine',
            label: '+W1',
          },
        },
        builtIdSet: new Set([robin.id]),
        charactersById: CHARS_BY_ID,
        inSim: false,
        expanded: false,
        onToggleExpand: () => {},
        onMarkBuilt: () => {},
        onApplyUpgrade: () => {},
        onToggleSim: () => {},
        onOpenDetail: () => {},
        onJumpToTeam: () => {},
      })
    );
    const potentialCardHtml = renderToStaticMarkup(
      createElement(PullUpgradeOptionCard, {
        item: {
          rank: 2,
          character: robin,
          option: {
            ...sharedOptionBase,
            id: 'ver:robin:P0->P6',
            category: 'vertical',
            upgradeKind: 'potential',
            label: 'P0→P6',
            pullCost: 0,
            costLabel: 'Free (Potential)',
          },
        },
        builtIdSet: new Set([robin.id]),
        charactersById: CHARS_BY_ID,
        inSim: false,
        expanded: false,
        onToggleExpand: () => {},
        onMarkBuilt: () => {},
        onApplyUpgrade: () => {},
        onToggleSim: () => {},
        onOpenDetail: () => {},
        onJumpToTeam: () => {},
      })
    );
    expect(sigCardHtml).toContain('data-testid="on-banner-badge"');
    expect(sigCardHtml).toContain('>UP<');
    expect(potentialCardHtml).not.toContain('data-testid="on-banner-badge"');
  });

  it('renders Synergy Duos in WhatIfBundlePanel across accountStrength and endgame modes and filters duos by either member', () => {
    const baseInv = {
      mindscape: 0 as const,
      wEnginePhase: 0 as const,
      hasSigWEngine: false,
    };
    const releasedChars = CANONICAL_CHARACTERS.filter((c) => c.released);
    const makeMockDuo = (
      charA: Character,
      charB: Character,
      idx: number
    ): SynergyDuoRecommendation => ({
      id: `duo:${charA.id}+${charB.id}`,
      characterIds: [charA.id, charB.id],
      investments: [baseInv, baseInv],
      pullCost: 2,
      costLabel: '2 Pulls',
      baselineScore: 10,
      deltaA: 0.5,
      deltaB: 0.4,
      separateDelta: 0.9,
      combinedDelta: 1.89 - idx * 0.1,
      combinedPerPull: (1.89 - idx * 0.1) / 2,
      totalSynergy: 0.99 - idx * 0.05,
      squadSynergy: 0.99 - idx * 0.05,
      synergyBonus: 0.99 - idx * 0.05,
      beatsSoloPerPull: true,
      bestTeammateId: releasedChars[14]?.id,
      bestSharedTeamStrength: 18.4,
    });

    const sixDuos = Array.from({ length: 6 }, (_, idx) =>
      makeMockDuo(releasedChars[idx * 2]!, releasedChars[idx * 2 + 1]!, idx)
    );

    const overflowHtml = renderToStaticMarkup(
      createElement(WhatIfBundlePanel, {
        characters: CANONICAL_CHARACTERS,
        charactersById: CHARS_BY_ID,
        builtIdSet: new Set<string>(),
        selectedIds: [],
        onToggleCandidate: () => {},
        onSetCandidates: () => {},
        onClearSelection: () => {},
        onOpenCharacterDetail: () => {},
        synergyDuos: sixDuos,
        synergyMetricMode: 'accountStrength',
      })
    );
    expect(overflowHtml).toContain('data-testid="what-if-synergy-duos"');
    expect(overflowHtml).toContain('+0.99 syn');
    expect(overflowHtml).toContain('data-testid="what-if-toggle-all-synergy-duos"');
    expect(overflowHtml).toContain('+2 more');
    for (let i = 0; i < 4; i++) {
      const [idA, idB] = sixDuos[i]!.characterIds;
      expect(overflowHtml).toContain(`data-testid="what-if-synergy-duo-${idA}-${idB}"`);
    }
    for (let i = 4; i < 6; i++) {
      const [idA, idB] = sixDuos[i]!.characterIds;
      expect(overflowHtml).not.toContain(`data-testid="what-if-synergy-duo-${idA}-${idB}"`);
    }

    const endgameTwoDuos = sixDuos.slice(0, 2);
    const firstPair = endgameTwoDuos[0]!.characterIds;
    const endgamePanelHtml = renderToStaticMarkup(
      createElement(WhatIfBundlePanel, {
        characters: CANONICAL_CHARACTERS,
        charactersById: CHARS_BY_ID,
        builtIdSet: new Set<string>(),
        selectedIds: [...firstPair],
        onToggleCandidate: () => {},
        onSetCandidates: () => {},
        onClearSelection: () => {},
        onOpenCharacterDetail: () => {},
        synergyDuos: endgameTwoDuos,
        synergyMetricMode: 'endgame',
      })
    );
    expect(endgamePanelHtml).toContain('data-testid="what-if-synergy-duos"');
    expect(endgamePanelHtml).toContain('+9.9% syn');
    expect(endgamePanelHtml).not.toContain('data-testid="what-if-toggle-all-synergy-duos"');
    expect(endgamePanelHtml).toContain(
      `data-testid="what-if-synergy-duo-${firstPair[0]}-${firstPair[1]}" aria-pressed="true"`
    );

    // filterSynergyDuos preserves cross-attribute/cross-specialty duos when either member matches,
    // while onlyReleased requires both members to be released.
    const onBannerChar = releasedChars.find((c) =>
      isOnBannerPullOption(c, 'newAgent')
    )!;
    const partnerChar = releasedChars.find(
      (c) =>
        !isOnBannerPullOption(c, 'newAgent') &&
        c.attribute !== onBannerChar.attribute &&
        c.specialty !== onBannerChar.specialty
    )!;
    const otherPool = releasedChars.filter(
      (c) =>
        !isOnBannerPullOption(c, 'newAgent') &&
        c.id !== partnerChar.id &&
        c.attribute !== onBannerChar.attribute &&
        c.specialty !== partnerChar.specialty
    );
    expect(otherPool.length).toBeGreaterThanOrEqual(2);
    const [otherA, otherB] = otherPool;

    const unreleasedPartner: Character = {
      ...partnerChar,
      id: 'mock-unreleased-synergy-partner',
      name: 'Mock Unreleased Duo Partner',
      released: false,
    };
    const filterCharsById = new Map(CHARS_BY_ID);
    filterCharsById.set(unreleasedPartner.id, unreleasedPartner);

    const duoCross = makeMockDuo(onBannerChar, partnerChar, 0);
    const duoOther = makeMockDuo(otherA!, otherB!, 1);
    const duoWithUnreleased = makeMockDuo(onBannerChar, unreleasedPartner, 2);

    expect(
      filterSynergyDuos([duoCross, duoOther], filterCharsById, {
        attributes: [onBannerChar.attribute],
      }).map((d) => d.id)
    ).toEqual([duoCross.id]);

    expect(
      filterSynergyDuos([duoCross, duoOther], filterCharsById, {
        specialties: [partnerChar.specialty],
      }).map((d) => d.id)
    ).toEqual([duoCross.id]);

    expect(
      filterSynergyDuos([duoCross, duoOther], filterCharsById, {
        agentIds: [partnerChar.id],
      }).map((d) => d.id)
    ).toEqual([duoCross.id]);

    expect(
      filterSynergyDuos([duoCross, duoOther], filterCharsById, {
        onlyOnBanner: true,
      }).map((d) => d.id)
    ).toEqual([duoCross.id]);

    expect(
      filterSynergyDuos([duoCross, duoOther], filterCharsById, {
        searchQuery: `${onBannerChar.name} + ${partnerChar.name}`,
      }).map((d) => d.id)
    ).toEqual([duoCross.id]);

    expect(
      filterSynergyDuos([duoCross, duoOther], filterCharsById, {
        searchQuery: partnerChar.name,
      }).map((d) => d.id)
    ).toEqual([duoCross.id]);

    expect(
      filterSynergyDuos([duoCross, duoWithUnreleased], filterCharsById, {
        onlyReleased: true,
      }).map((d) => d.id)
    ).toEqual([duoCross.id]);

    expect(
      filterSynergyDuos([duoCross, duoWithUnreleased], filterCharsById, {
        onlyReleased: false,
      }).map((d) => d.id)
    ).toEqual([duoCross.id, duoWithUnreleased.id]);
  });

  it('surfaces Build Ease info only for pull options that acquire W1 from W0 on S-Ranks', () => {
    const norma = CHARS_BY_ID.get('norma')!;
    const miyabi = CHARS_BY_ID.get('miyabi')!;
    const pyrois = CHARS_BY_ID.get('pyrois')!;
    const m0w0 = {
      mindscape: 0 as const,
      wEnginePhase: 0 as const,
      hasSigWEngine: false,
    };
    const m0w1 = {
      mindscape: 0 as const,
      wEnginePhase: 1 as const,
      hasSigWEngine: true,
    };
    const m0w2 = {
      mindscape: 0 as const,
      wEnginePhase: 2 as const,
      hasSigWEngine: true,
    };
    const m1w0 = {
      mindscape: 1 as const,
      wEnginePhase: 0 as const,
      hasSigWEngine: false,
    };
    const m1w1 = {
      mindscape: 1 as const,
      wEnginePhase: 1 as const,
      hasSigWEngine: true,
    };

    const w1Ease = getPullOptionBuildEase(
      { upgradeKind: 'sigWEngine', fromInvestment: m0w0, toInvestment: m0w1 },
      norma
    );
    expect(w1Ease?.level).toBe('high');
    expect(w1Ease?.label).toBe('High Build Ease');
    expect(w1Ease?.note.length).toBeGreaterThan(0);

    expect(
      getPullOptionBuildEase(
        { upgradeKind: 'sigWEngine', fromInvestment: m0w1, toInvestment: m0w2 },
        norma
      )
    ).toBeNull();

    expect(
      getPullOptionBuildEase(
        { upgradeKind: 'comboUpgrade', fromInvestment: m0w0, toInvestment: m1w1 },
        miyabi
      )?.level
    ).toBe('high');

    expect(
      getPullOptionBuildEase(
        { upgradeKind: 'newAgent', fromInvestment: null, toInvestment: m0w1 },
        norma
      )?.level
    ).toBe('high');

    expect(
      getPullOptionBuildEase(
        { upgradeKind: 'newAgent', fromInvestment: null, toInvestment: m0w0 },
        norma
      )
    ).toBeNull();

    expect(
      getPullOptionBuildEase(
        { upgradeKind: 'mindscape', fromInvestment: m0w0, toInvestment: m1w0 },
        norma
      )
    ).toBeNull();

    expect(
      getPullOptionBuildEase(
        { upgradeKind: 'newAgent', fromInvestment: null, toInvestment: m0w1 },
        pyrois
      )
    ).toBeNull();
  });
});


