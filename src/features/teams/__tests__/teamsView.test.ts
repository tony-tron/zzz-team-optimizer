import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  buildFullBossEffectsPayload,
  createDefaultFlatBlock,
  createDefaultFormulaBlock,
  createDefaultStatEffectBlock,
} from '@/components/effects';
import { OptimizerProvider } from '@/context';
import { CANONICAL_CHARACTERS, CANONICAL_SAMPLE_BUFFS } from '@/data';
import { createOptimizerEngine } from '@/engine';
import { UserProfileProvider } from '@/state';
import type { EffectBlock } from '@/types';
import {
  DEFAULT_TEAM_FILTER_STATE,
  TEAMS_SCROLLBAR_MIN_THUMB_PX,
  TeamScoreBreakdownPanel,
  TeamsExplorerView,
  TeamsScrollbar,
  UNIVERSAL_ELEMENT_MOD_ID,
  UniversalBuffBar,
  applySampleBuffToUniversalEffects,
  buildTeamFilterQuery,
  clampScrollRatio,
  computeFloatingPillTop,
  computeKeyboardNextIndex,
  computeRatioFromPointerPosition,
  computeScrollRatioFromElement,
  computeScrollbarMetrics,
  computeScrollbarPageStep,
  computeTargetScrollTop,
  countActiveTeamFilters,
  createInitialTeamFilterState,
  extractUniversalElementMod,
  filterTeamStatsEntries,
  formatScrollbarReadout,
  indexToScrollRatio,
  resolveMinStrength,
  scrollRatioToIndex,
  syncElementModInEffects,
  syncPinnedCharactersIntoFilter,
  toggleExcludeCharacter,
  toggleFilterAttribute,
  toggleFilterSpecialty,
  toggleHighlightCharacter,
  toggleIncludeCharacter,
} from '../index';

describe('Universal Buff ElementWeaknessBar <-> EffectBlock[] Synchronization', () => {
  it('extracts and sanitizes active elementMod blocks into weak/resistant arrays', () => {
    const blocks: EffectBlock[] = [
      {
        type: 'elementMod',
        id: 'elem-1',
        enabled: true,
        weak: ['Ice', 'Fire'],
        resistant: ['Physical', 'Ice'], // Ice overlaps -> weak wins
      },
      {
        type: 'elementMod',
        id: 'elem-2',
        enabled: false,
        weak: ['Electric'],
        resistant: ['Wind'],
      },
      createDefaultFlatBlock({ value: 0.5 }),
    ];

    expect(extractUniversalElementMod(blocks)).toEqual({
      weak: ['Fire', 'Ice'],
      resistant: ['Physical'],
      resistantDmgPct: 20,
    });

    const blocks40: EffectBlock[] = [
      {
        type: 'elementMod',
        id: 'elem-40',
        enabled: true,
        weak: ['Fire'],
        resistant: ['Ice'],
        resistantDmgPct: 40,
      },
    ];
    expect(extractUniversalElementMod(blocks40)).toEqual({
      weak: ['Fire'],
      resistant: ['Ice'],
      resistantDmgPct: 40,
    });
  });

  it('inserts, updates, consolidates, and removes elementMod blocks while preserving other buffs', () => {
    const formulaBlock = createDefaultFormulaBlock({
      id: 'stage-1',
      expression: 'TotalAnomalyDamage * 0.2',
    });

    // 1. Insert new elementMod at front when none exists
    const added = syncElementModInEffects([formulaBlock], {
      weak: ['Ether'],
      resistant: ['Physical'],
      resistantDmgPct: 40,
    });
    expect(added).toHaveLength(2);
    expect(added[0]).toMatchObject({
      type: 'elementMod',
      id: UNIVERSAL_ELEMENT_MOD_ID,
      enabled: true,
      weak: ['Ether'],
      resistant: ['Physical'],
      resistantDmgPct: 40,
    });
    expect(added[1]).toBe(formulaBlock);

    // 2. Update existing elementMod in-place without losing ID, 40% resistance tier, or formula block
    const updated = syncElementModInEffects(added, {
      weak: ['Ice', 'Ether'],
      resistant: ['Fire'],
    });
    expect(updated).toHaveLength(2);
    expect(updated[0]).toMatchObject({
      type: 'elementMod',
      id: UNIVERSAL_ELEMENT_MOD_ID,
      weak: ['Ice', 'Ether'],
      resistant: ['Fire'],
      resistantDmgPct: 40,
    });
    expect(updated[1]).toBe(formulaBlock);

    // 3. Clearing both weak & resistant removes elementMod cleanly while preserving formulaBlock
    const cleared = syncElementModInEffects(updated, {
      weak: [],
      resistant: [],
    });
    expect(cleared).toEqual([formulaBlock]);
  });

  it('merges SampleBuffPicker presets in replace and stack modes cleanly', () => {
    const fullBoss = buildFullBossEffectsPayload(
      CANONICAL_SAMPLE_BUFFS.buffs,
      'the-defiler'
    );
    const stageBuffPreset = CANONICAL_SAMPLE_BUFFS.buffs.find(
      (b) => b.category === 'stageBuff'
    )!;

    // Full boss replaces all universal effects
    const afterFullBoss = applySampleBuffToUniversalEffects(
      [createDefaultFlatBlock({ value: 1 })],
      fullBoss.effects,
      { mode: 'fullBoss' },
      'replace'
    );
    expect(afterFullBoss).toHaveLength(2);
    expect(afterFullBoss[0]?.type).toBe('elementMod');

    // Stage buff in replace mode preserves existing ElementWeaknessBar while swapping non-element blocks
    const afterStageReplace = applySampleBuffToUniversalEffects(
      afterFullBoss,
      stageBuffPreset.effects,
      { mode: 'preset' },
      'replace'
    );
    expect(afterStageReplace[0]?.type).toBe('elementMod');
    expect(afterStageReplace[1]).toEqual(stageBuffPreset.effects[0]);

    // Stack mode appends stage buff alongside existing boss mechanics
    const afterStack = applySampleBuffToUniversalEffects(
      afterFullBoss,
      stageBuffPreset.effects,
      { mode: 'preset' },
      'stack'
    );
    expect(afterStack).toHaveLength(3);
  });
});

describe('Teams Filter State & TeamFilterQuery Builder', () => {
  it('enforces max 3 pinned agents and mutual exclusion across Pin / Ban / Highlight', () => {
    let state = createInitialTeamFilterState(['miyabi', 'yanagi', 'miyabi']);
    expect(state.includeCharacterIds).toEqual(['miyabi', 'yanagi']);

    // Pinning a 3rd succeeds; pinning a 4th is ignored
    state = toggleIncludeCharacter(state, 'astra-yao');
    expect(state.includeCharacterIds).toEqual([
      'miyabi',
      'yanagi',
      'astra-yao',
    ]);
    state = toggleIncludeCharacter(state, 'nicole');
    expect(state.includeCharacterIds).toEqual([
      'miyabi',
      'yanagi',
      'astra-yao',
    ]);

    // Highlighting nicole, then banning nicole removes her from highlights
    state = toggleHighlightCharacter(state, 'nicole');
    expect(state.highlightedCharacterIds).toEqual(['nicole']);
    state = toggleExcludeCharacter(state, 'nicole');
    expect(state.excludeCharacterIds).toEqual(['nicole']);
    expect(state.highlightedCharacterIds).toEqual([]);

    // Syncing incoming pinned IDs (e.g. jumpToTeamsWithCharacters) overrides bans
    state = syncPinnedCharactersIntoFilter(state, ['nicole', 'zhu-yuan']);
    expect(state.includeCharacterIds).toEqual(['nicole', 'zhu-yuan']);
    expect(state.excludeCharacterIds).toEqual([]);
  });

  it('builds accurate TeamFilterQuery payloads from filter state and strength presets', () => {
    let state = {
      ...DEFAULT_TEAM_FILTER_STATE,
      onlyIncludeBuilt: true,
      onlyIncludeReleased: true,
      searchQuery: '  miyabi  ',
    };
    state = toggleIncludeCharacter(state, 'miyabi');
    state = toggleExcludeCharacter(state, 'billy');
    state = toggleHighlightCharacter(state, 'astra-yao');
    state = toggleFilterAttribute(state, 'Ice');
    state = toggleFilterSpecialty(state, 'Anomaly');
    state = { ...state, strengthPreset: 'meta' };

    const query = buildTeamFilterQuery(state, {
      offset: 0,
      limit: 50_000,
      metaStrengthThreshold: 12.5,
    });

    expect(query).toEqual({
      onlyIncludeBuilt: true,
      onlyIncludeReleased: true,
      includeCharacterIds: ['miyabi'],
      excludeCharacterIds: ['billy'],
      highlightedCharacterIds: ['astra-yao'],
      sortHighlightedToTop: true,
      attributes: ['Ice'],
      specialties: ['Anomaly'],
      minStrength: 12.5,
      searchQuery: 'miyabi',
      offset: 0,
      limit: 50_000,
    });

    expect(countActiveTeamFilters(state)).toBe(9);
    expect(
      resolveMinStrength(
        { strengthPreset: 'custom', customMinStrength: '14.25' },
        12
      )
    ).toBe(14.25);
    expect(
      resolveMinStrength(
        { strengthPreset: 'custom', customMinStrength: '2' },
        12
      )
    ).toBe(2);
    expect(
      resolveMinStrength(
        { strengthPreset: 'custom', customMinStrength: '0' },
        12
      )
    ).toBe(0);
    expect(
      resolveMinStrength(
        { strengthPreset: 'custom', customMinStrength: '-2.5' },
        12
      )
    ).toBe(-2.5);
    expect(
      resolveMinStrength(
        { strengthPreset: 'custom', customMinStrength: '   ' },
        12
      )
    ).toBeUndefined();
    expect(
      resolveMinStrength(
        { strengthPreset: 'custom', customMinStrength: 'not-a-number' },
        12
      )
    ).toBeUndefined();
  });
});

describe('Engine Integration & SSR Smoke Render', () => {
  it('queries canonical teams and renders TeamsExplorerView, UniversalBuffBar, and TeamScoreBreakdownPanel cleanly in SSR', () => {
    // 1. Verify query + breakdown on real canonical roster
    const engine = createOptimizerEngine();
    const elementEffects = syncElementModInEffects([], {
      weak: ['Ice'],
      resistant: ['Physical'],
    });
    engine.init(
      CANONICAL_CHARACTERS,
      ['miyabi', 'yanagi', 'astra-yao'],
      elementEffects,
      12
    );

    const query = buildTeamFilterQuery(
      createInitialTeamFilterState(['miyabi']),
      { limit: 10 }
    );
    const res = engine.queryTeams(query);
    expect(res.totalMatchingTeams).toBeGreaterThan(100);
    expect(res.teams[0]?.characterIds).toContain('miyabi');

    // Pinning an agent preserves each team's original overall ranking number
    const unfiltered = engine.queryTeams({
      onlyIncludeBuilt: false,
      onlyIncludeReleased: false,
      offset: 0,
      limit: 200,
    });
    const expectedOverallRank =
      unfiltered.teams.findIndex((t) => t.teamId === res.teams[0]!.teamId) + 1;
    expect(expectedOverallRank).toBeGreaterThan(0);
    expect(res.teams[0]?.overallRank).toBe(expectedOverallRank);
    expect(res.teams[1]!.overallRank!).toBeGreaterThan(res.teams[0]!.overallRank!);

    const topTeamId = res.teams[0]!.teamId;
    const breakdown = engine.getTeamBreakdown(topTeamId, true, ['miyabi']);
    expect(breakdown).not.toBeNull();
    expect(breakdown!.teamStats).toBeDefined();
    expect(breakdown!.sum4UniversalBuff).not.toBe(0);

    // Filter teamStats helper check
    const anomalyStats = filterTeamStatsEntries(
      breakdown!.teamStats,
      'Anomaly'
    );
    expect(anomalyStats.length).toBeGreaterThan(0);

    // 2. SSR Smoke Render of full TeamsExplorerView inside providers
    const explorerHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'teams',
          forceInThread: true,
          children: createElement(TeamsExplorerView),
        }),
      })
    );
    expect(explorerHtml).toContain('teams-explorer-view');
    expect(explorerHtml).toContain('universal-buff-bar');
    expect(explorerHtml).toContain('Total Matching Teams:');
    expect(explorerHtml).toContain('Meta Teams');
    expect(explorerHtml).toContain('About Meta Threshold &amp; customize');
    expect(explorerHtml).not.toContain('&gt;=10');
    expect(explorerHtml).not.toContain('&gt;=15');
    expect(explorerHtml).toContain('Only Built');
    expect(explorerHtml).toContain('Only Released');
    expect(explorerHtml).toContain('Sort Highlighted to Top');
    expect(explorerHtml).toContain('Include / Pin');
    expect(explorerHtml).toContain('Exclude / Ban');
    expect(explorerHtml).toContain('Highlight');

    // 3. SSR Smoke Render of UniversalBuffBar with expanded EffectBlockListEditor
    const buffBarHtml = renderToStaticMarkup(
      createElement(UniversalBuffBar, {
        universalEffects: [
          ...elementEffects,
          createDefaultStatEffectBlock({ stat: 'atkPct', amount: 25 }),
        ],
        onChange: () => {},
        defaultExpanded: true,
        defaultEditorOpen: true,
      })
    );
    expect(buffBarHtml).toContain('effect-block-list-editor');
    expect(buffBarHtml).toContain('Compiled Math');
    expect(buffBarHtml).toContain('Clear Universal Buffs');
    expect(buffBarHtml).toContain('Weak: Ice');
    expect(buffBarHtml).toContain('Resist: Physical');

    // 4. SSR Smoke Render of TeamScoreBreakdownPanel with 6-Sum breakdown
    const breakdownHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'teams',
          forceInThread: true,
          children: createElement(TeamScoreBreakdownPanel, {
            teamId: topTeamId,
            rank: 1,
            highlightedCharacterIds: ['miyabi'],
            initialBreakdown: breakdown,
          }),
        }),
      })
    );
    expect(breakdownHtml).toContain('team-score-breakdown-panel');
    expect(breakdownHtml).toContain('Sum 1 — Base Strength');
    expect(breakdownHtml).toContain('Sum 2 — Additional Ability Synergy');
    expect(breakdownHtml).toContain('Sum 3 — Extra &amp; Team Synergy');
    expect(breakdownHtml).toContain('Sum 4 — Universal Buff');
    expect(breakdownHtml).toContain(
      'Sum 5 — Damage Focus &amp; Field Time Penalties'
    );
    expect(breakdownHtml).toContain('Sum 6 — Mindscapes &amp; Sig W-Engines');
    expect(breakdownHtml).toContain('Team Combat Stats Inspector');
    expect(breakdownHtml).toContain('DamageCrowdingFactor');
  });
});

describe('TeamsScrollbar Math, Clamping, Keyboard Navigation & SSR Render', () => {
  it('clamps scroll ratios and maps accurately between ratio and rank index across 40,114 teams', () => {
    expect(clampScrollRatio(-0.5)).toBe(0);
    expect(clampScrollRatio(0)).toBe(0);
    expect(clampScrollRatio(0.42)).toBe(0.42);
    expect(clampScrollRatio(1.75)).toBe(1);
    expect(clampScrollRatio(Number.NaN)).toBe(0);
    expect(clampScrollRatio(Number.POSITIVE_INFINITY)).toBe(1);
    expect(clampScrollRatio(Number.NEGATIVE_INFINITY)).toBe(0);

    expect(scrollRatioToIndex(0, 40_114)).toBe(0);
    expect(scrollRatioToIndex(0.5, 40_114)).toBe(20_057);
    expect(scrollRatioToIndex(1, 40_114)).toBe(40_113);
    expect(scrollRatioToIndex(1.5, 40_114)).toBe(40_113);
    expect(scrollRatioToIndex(0.5, 0)).toBe(0);
    expect(scrollRatioToIndex(0.5, 1)).toBe(0);

    expect(indexToScrollRatio(0, 40_114)).toBe(0);
    expect(indexToScrollRatio(40_113, 40_114)).toBe(1);
    expect(indexToScrollRatio(99_999, 40_114)).toBe(1);
    expect(indexToScrollRatio(-5, 40_114)).toBe(0);
    expect(indexToScrollRatio(0, 1)).toBe(0);
  });

  it('computes scrollbar metrics, enforces minimum thumb size on 40k+ lists, and hides when not overflowing', () => {
    // 40,114 teams -> proportional thumb would shrink to <1px, clamped to minThumbPx (40px)
    const bottomMetrics = computeScrollbarMetrics({
      ratio: 1,
      trackHeight: 664,
      viewportHeight: 680,
      contentHeight: 40_114 * 72,
      totalCount: 40_114,
      loadedCount: 40_114,
    });
    expect(bottomMetrics.overflows).toBe(true);
    expect(bottomMetrics.thumbHeight).toBe(TEAMS_SCROLLBAR_MIN_THUMB_PX);
    expect(bottomMetrics.maxThumbOffset).toBe(624);
    expect(bottomMetrics.thumbOffset).toBe(624);
    expect(bottomMetrics.currentIndex).toBe(40_113);
    expect(bottomMetrics.currentRank).toBe(40_114);

    // Moderately overflowing list uses proportional thumb height
    const mediumMetrics = computeScrollbarMetrics({
      ratio: 0.5,
      trackHeight: 664,
      viewportHeight: 680,
      contentHeight: 1080,
      totalCount: 15,
      loadedCount: 15,
    });
    expect(mediumMetrics.overflows).toBe(true);
    expect(mediumMetrics.thumbHeight).toBe(Math.round(664 * (680 / 1080)));
    expect(mediumMetrics.thumbOffset).toBe(mediumMetrics.maxThumbOffset * 0.5);
    expect(mediumMetrics.currentRank).toBe(8);

    // Tiny non-overflowing list disables scrollbar cleanly
    const shortMetrics = computeScrollbarMetrics({
      ratio: 0.5,
      trackHeight: 664,
      viewportHeight: 680,
      contentHeight: 3 * 72,
      totalCount: 3,
      loadedCount: 3,
    });
    expect(shortMetrics.overflows).toBe(false);
    expect(shortMetrics.ratio).toBe(0);
  });

  it('scales scroll ratio & target scrollTop cleanly when totalMatchingTeams exceeds initial loaded batch', () => {
    // E.g. custom 80-agent roster with 80,000 teams where first 50,000 are loaded
    const scrollHeight = 50_000 * 72;
    const clientHeight = 680;
    const maxScrollTop = scrollHeight - clientHeight;

    // At the bottom of the first 50k loaded items, overall ratio reflects 49,999 / 79,999 (~0.625)
    const ratioAtLoadedEnd = computeScrollRatioFromElement(
      maxScrollTop,
      scrollHeight,
      clientHeight,
      50_000,
      80_000
    );
    expect(ratioAtLoadedEnd).toBeCloseTo(49_999 / 79_999, 6);

    // Target scrollTop for ratio=0.5 (rank #40,000, within loaded 50k) maps proportionally
    const targetTopMid = computeTargetScrollTop(
      0.5,
      scrollHeight,
      clientHeight,
      50_000,
      80_000
    );
    expect(targetTopMid).toBeCloseTo((0.5 / (49_999 / 79_999)) * maxScrollTop, 2);

    // Target scrollTop beyond loaded batch clamps cleanly to maxScrollTop while worker loads more
    expect(
      computeTargetScrollTop(1, scrollHeight, clientHeight, 50_000, 80_000)
    ).toBe(maxScrollTop);

    // Metrics still reach final rank #80,000 when scrubbed to ratio=1
    const partialMetrics = computeScrollbarMetrics({
      ratio: 1,
      trackHeight: 640,
      viewportHeight: clientHeight,
      contentHeight: scrollHeight,
      totalCount: 80_000,
      loadedCount: 50_000,
    });
    expect(partialMetrics.overflows).toBe(true);
    expect(partialMetrics.currentRank).toBe(80_000);
  });

  it('maps pointer drag & track-click coordinates and clamps floating readout pill inside track bounds', () => {
    // Track [100 .. 700] (height 600), thumb 40px -> maxThumbOffset 560
    expect(computeRatioFromPointerPosition(120, 100, 600, 40, 20)).toBe(0);
    expect(computeRatioFromPointerPosition(400, 100, 600, 40, 20)).toBe(0.5);
    expect(computeRatioFromPointerPosition(680, 100, 600, 40, 20)).toBe(1);
    // Overshooting above/below track clamps cleanly to [0, 1]
    expect(computeRatioFromPointerPosition(20, 100, 600, 40, 20)).toBe(0);
    expect(computeRatioFromPointerPosition(900, 100, 600, 40, 20)).toBe(1);

    // Floating pill never clips past top or bottom padding
    expect(computeFloatingPillTop(0, 40, 600, 30, 6)).toBe(6);
    expect(computeFloatingPillTop(280, 40, 600, 30, 6)).toBe(285);
    expect(computeFloatingPillTop(560, 40, 600, 30, 6)).toBe(564);
  });

  it('computes keyboard scrollbar navigation steps and formats rank/strength readout pills', () => {
    expect(computeScrollbarPageStep(100, 10)).toBe(10);
    expect(computeScrollbarPageStep(40_114, 10)).toBe(Math.round(40_114 * 0.05));

    expect(computeKeyboardNextIndex('Home', 15_000, 40_114, 2_000)).toBe(0);
    expect(computeKeyboardNextIndex('End', 0, 40_114, 2_000)).toBe(40_113);
    expect(computeKeyboardNextIndex('ArrowUp', 0, 40_114, 2_000)).toBe(0);
    expect(computeKeyboardNextIndex('ArrowDown', 40_113, 40_114, 2_000)).toBe(
      40_113
    );
    expect(computeKeyboardNextIndex('PageDown', 100, 40_114, 2_000)).toBe(2_100);
    expect(computeKeyboardNextIndex('PageUp', 500, 40_114, 2_000)).toBe(0);
    expect(computeKeyboardNextIndex('Tab', 500, 40_114, 2_000)).toBeNull();

    expect(formatScrollbarReadout(24_100, 40_114, 7.5)).toBe(
      '#24,100 / 40,114 · 7.50'
    );
    expect(formatScrollbarReadout(40_114, 40_114, null)).toBe(
      '#40,114 / 40,114'
    );
  });

  it('renders TeamsScrollbar cleanly in SSR with ARIA scrollbar semantics, floating readout pill, and non-overflow hide', () => {
    const html = renderToStaticMarkup(
      createElement(TeamsScrollbar, {
        scrollElement: null,
        controlsId: 'teams-virtualized-list',
        totalCount: 40_114,
        loadedCount: 40_114,
        totalSize: 40_114 * 72,
        estimatedRowHeight: 72,
        getStrengthAtIndex: () => 7.5,
        onScrubRatio: () => {},
        initialRatio: 0.6,
        forceShowReadout: true,
      })
    );
    expect(html).toContain('data-testid="teams-scrollbar"');
    expect(html).toContain('role="scrollbar"');
    expect(html).toContain('aria-orientation="vertical"');
    expect(html).toContain('aria-controls="teams-virtualized-list"');
    expect(html).toContain('aria-valuemin="1"');
    expect(html).toContain('aria-valuemax="40114"');
    expect(html).toContain('aria-valuenow="24069"');
    expect(html).toContain('data-testid="teams-scrollbar-thumb"');
    expect(html).toContain('data-testid="teams-scrollbar-readout"');
    expect(html).toContain('#24,069');
    expect(html).toContain('40,114');
    expect(html).toContain('7.50');

    // Deep-scrub loading state renders Loading... readout when strength is not yet fetched
    const loadingHtml = renderToStaticMarkup(
      createElement(TeamsScrollbar, {
        scrollElement: null,
        controlsId: 'teams-virtualized-list',
        totalCount: 80_000,
        loadedCount: 50_000,
        totalSize: 50_000 * 72,
        estimatedRowHeight: 72,
        getStrengthAtIndex: () => null,
        onScrubRatio: () => {},
        isLoadingMore: true,
        initialRatio: 1,
        forceShowReadout: true,
      })
    );
    expect(loadingHtml).toContain('#80,000');
    expect(loadingHtml).toContain('Loading...');

    // Non-overflowing list hides scrollbar completely
    const hiddenHtml = renderToStaticMarkup(
      createElement(TeamsScrollbar, {
        scrollElement: null,
        controlsId: 'teams-virtualized-list',
        totalCount: 3,
        loadedCount: 3,
        totalSize: 3 * 72,
        estimatedRowHeight: 72,
        getStrengthAtIndex: () => 12.5,
        onScrubRatio: () => {},
        fallbackViewportHeight: 560,
      })
    );
    expect(hiddenHtml).toBe('');
  });
});

