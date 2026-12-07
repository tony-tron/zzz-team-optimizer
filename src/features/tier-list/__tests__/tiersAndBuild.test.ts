import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OptimizerProvider } from '@/context';
import {
  CANONICAL_CHARACTERS,
  CANONICAL_ROTATIONS,
  DEFAULT_TIER_LIST_PARAMS,
} from '@/data';
import {
  computeEndgameWhoToBuild,
  computeGeneralPullAdvisor,
  computeTierList,
  computeWhoToBuild,
  createOptimizerEngine,
  resolveEffectiveMetaThreshold,
} from '@/engine';
import { createDefaultUserProfile } from '@/schema';
import { UserProfileProvider } from '@/state';
import type { Character, TierListParams } from '@/types';
import {
  TierListView,
  TierParamsDrawer,
  buildTierListDisplayEntries,
  formatTopXPercentLabel,
  getBreakpointThresholdMap,
  groupEntriesByTier,
  resolveTierForScore,
  sortBreakpointsDescending,
  sortTierListDisplayEntries,
  validateTierListParams,
} from '../index';
import {
  EndgameWhoToBuildPanel,
  WhatIfPullSimulator,
  WhoToBuildView,
  buildBaselineRecommendationsFromTierList,
  buildDefaultWhatIfInvestment,
  buildEffectiveWhoToBuildCandidates,
  computeWhatIfSynergyComparisons,
  filterAndSortGeneralPullOptions,
  filterWhatIfPoolCharacters,
  filterWhoToBuildRecommendations,
  formatPullUpgradeBadgeLabel,
  getUnbuiltCandidateIds,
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
  });

  it('formats Top X% labels cleanly', () => {
    expect(formatTopXPercentLabel(0)).toBe('Peak (0%)');
    expect(formatTopXPercentLabel(0.005)).toBe('Top 0.5%');
    expect(formatTopXPercentLabel(0.02)).toBe('Top 2%');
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
    expect(omittedModeResolved).toBeCloseTo(pctMap['0.05']!, 3);

    const top10Res = computeTierList(engine, {
      ...DEFAULT_TIER_LIST_PARAMS,
      metaThresholdMode: 'auto',
      metaAutoTopPercent: 0.1,
    });
    expect(top10Res.resolvedMetaThreshold).toBeLessThanOrEqual(
      tierRes.resolvedMetaThreshold!
    );
    const baselineRecs = buildBaselineRecommendationsFromTierList(
      tierRes,
      builtSet
    );
    expect(baselineRecs.every((r) => !builtSet.has(r.characterId))).toBe(true);
  });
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
    expect(html).toContain('Tier Board');
    expect(html).toContain('Detailed Metrics Table');
    expect(html).toContain('Only Built');
    expect(html).toContain('Only Released');
    expect(html).toContain('Customized Weights');
    expect(html).toContain('Reset Params');
    expect(html).toContain('Customize Weights &amp; Breakpoints');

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
    expect(drawerHtml).toContain('Top X% Strongest Team Percentile');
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

    expect(fullHtml).toContain('Ranked Build Priorities');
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

describe('Holistic Horizontal + Vertical Pull Advisor & Investment-Aware What-If', () => {
  it('filters and sorts unified General Meta pull options across All Pulls, New Agents, Vertical Upgrades, 2-Pull M2 toggle, and sort metrics', () => {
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

    expect(advisor.horizontalOptions.length).toBe(unbuiltIds.length);
    expect(advisor.verticalOptions.length).toBeGreaterThan(0);
    expect(
      advisor.verticalOptions.some(
        (opt) => opt.upgradeKind === 'mindscapeJump' && opt.pullCost === 2
      )
    ).toBe(true);

    const baseFilter = {
      scope: 'all' as const,
      sortBy: 'deltaTop3' as const,
      includeTwoPullM2: true,
      onlyReleased: false,
      searchQuery: '',
      attributes: [] as const,
      specialties: [] as const,
    };

    const allPulls = filterAndSortGeneralPullOptions(
      advisor.options,
      CHARS_BY_ID,
      baseFilter
    );
    expect(allPulls.some((i) => i.option.category === 'horizontal')).toBe(true);
    expect(allPulls.some((i) => i.option.category === 'vertical')).toBe(true);
    for (let i = 1; i < allPulls.length; i += 1) {
      expect(allPulls[i - 1]!.option.deltaTop3Strength).toBeGreaterThanOrEqual(
        allPulls[i]!.option.deltaTop3Strength
      );
    }

    const onlyHorizontal = filterAndSortGeneralPullOptions(
      advisor.options,
      CHARS_BY_ID,
      { ...baseFilter, scope: 'horizontal' }
    );
    expect(onlyHorizontal.length).toBe(unbuiltIds.length);
    expect(
      onlyHorizontal.every((i) => i.option.category === 'horizontal')
    ).toBe(true);

    const onlyVertical = filterAndSortGeneralPullOptions(
      advisor.options,
      CHARS_BY_ID,
      { ...baseFilter, scope: 'vertical' }
    );
    expect(onlyVertical.length).toBeGreaterThan(0);
    expect(onlyVertical.every((i) => i.option.category === 'vertical')).toBe(
      true
    );

    // Toggle off 2-Pull M2: filters out S-rank mindscapeJump options
    const noTwoPullM2 = filterAndSortGeneralPullOptions(
      advisor.options,
      CHARS_BY_ID,
      { ...baseFilter, scope: 'vertical', includeTwoPullM2: false }
    );
    expect(
      noTwoPullM2.some(
        (i) =>
          i.option.upgradeKind === 'mindscapeJump' && i.character.rank === 'S'
      )
    ).toBe(false);
    expect(noTwoPullM2.length).toBeLessThan(onlyVertical.length);

    // Sort by Lift / Pull
    const byPerPull = filterAndSortGeneralPullOptions(
      advisor.options,
      CHARS_BY_ID,
      { ...baseFilter, sortBy: 'deltaTop3PerPull' }
    );
    for (let i = 1; i < byPerPull.length; i += 1) {
      expect(byPerPull[i - 1]!.option.deltaTop3PerPull).toBeGreaterThanOrEqual(
        byPerPull[i]!.option.deltaTop3PerPull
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

    // Endgame unified Horizontal + Vertical merge, scope, M2 filter, and sort
    const preset = CANONICAL_ROTATIONS.rotations.find((r) => r.teamCount === 2)!;
    const endgameRes = computeEndgameWhoToBuild(engine, {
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
      includeUnreleased: true,
      includeVerticalUpgrades: true,
    });
    expect(endgameRes.verticalRecommendations?.length).toBeGreaterThan(0);

    const unifiedEndgameAll = mergeAndSortEndgamePullOptions(
      endgameRes.recommendations,
      endgameRes.verticalRecommendations,
      CHARS_BY_ID,
      {
        scope: 'all',
        sortBy: 'deltaSortScore',
        includeTwoPullM2: true,
      }
    );
    expect(unifiedEndgameAll.some((o) => o.category === 'horizontal')).toBe(true);
    expect(unifiedEndgameAll.some((o) => o.category === 'vertical')).toBe(true);

    const unifiedEndgamePerPull = mergeAndSortEndgamePullOptions(
      endgameRes.recommendations,
      endgameRes.verticalRecommendations,
      CHARS_BY_ID,
      {
        scope: 'vertical',
        sortBy: 'deltaSortScorePerPull',
        includeTwoPullM2: false,
      }
    );
    expect(unifiedEndgamePerPull.every((o) => o.category === 'vertical')).toBe(
      true
    );
    expect(
      unifiedEndgamePerPull.some(
        (o) => o.upgradeKind === 'mindscapeJump' && o.character.rank === 'S'
      )
    ).toBe(false);
    for (let i = 1; i < unifiedEndgamePerPull.length; i += 1) {
      expect(
        unifiedEndgamePerPull[i - 1]!.deltaSortScorePerPull
      ).toBeGreaterThanOrEqual(unifiedEndgamePerPull[i]!.deltaSortScorePerPull);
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
      hasSigWEngine: true,
    });
    expect(buildDefaultWhatIfInvestment(trigger, builtSet, {}, true)).toEqual({
      mindscape: 0,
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

    expect(simHtml).toContain('Unbuilt');
    expect(simHtml).toContain('Built Upgrades');
    expect(simHtml).toContain('Trigger simulated Mindscape');
    expect(simHtml).toContain('Miyabi simulated Mindscape');
    expect(simHtml).toContain('Trigger simulated W1 Signature W-Engine');
    expect(simHtml).toContain('Miyabi simulated W1 Signature W-Engine');
    expect(simHtml).toContain('>M0<');
    expect(simHtml).toContain('>M2<');
    expect(simHtml).toContain('>M6<');
    expect(simHtml).toContain('>W1<');
    expect(simHtml).toContain('Built');
    expect(simHtml).toContain('New');
    expect(simHtml).toContain('Any Pull (1+)');
    expect(simHtml).toContain('2+ Pulls Together');
  });

  it('renders WhoToBuildView and EndgameWhoToBuildPanel holistic Pull Advisor controls cleanly via SSR', () => {
    const profile = createDefaultUserProfile('2026-12-06T00:00:00.000Z');
    profile.builtIds = SAMPLE_CHARS.slice(0, 9).map((c) => c.id);

    const generalHtml = renderToStaticMarkup(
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

    expect(generalHtml).toContain('All Pulls');
    expect(generalHtml).toContain('New Agents');
    expect(generalHtml).toContain('Vertical Upgrades');
    expect(generalHtml).toContain('Top-3 Lift');
    expect(generalHtml).toContain('Lift / Pull');
    expect(generalHtml).toContain('Peak Team');
    expect(generalHtml).toContain('Meta Flexibility');
    expect(generalHtml).toContain('Include 2-Pull M2');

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

    expect(endgameHtml).toContain('All Pulls');
    expect(endgameHtml).toContain('New Agents');
    expect(endgameHtml).toContain('Vertical Upgrades');
    expect(endgameHtml).toContain('Include 2-Pull M2');
    expect(endgameHtml).toContain('Δ Endgame Score');
    expect(endgameHtml).toContain('Δ / Pull');
    expect(endgameHtml).toContain('>M1<');
    expect(endgameHtml).toContain('>W1<');
  });
});

