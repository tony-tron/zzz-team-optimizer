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
  TeamScoreBreakdownPanel,
  TeamsExplorerView,
  UNIVERSAL_ELEMENT_MOD_ID,
  UniversalBuffBar,
  applySampleBuffToUniversalEffects,
  buildTeamFilterQuery,
  countActiveTeamFilters,
  createInitialTeamFilterState,
  extractUniversalElementMod,
  filterTeamStatsEntries,
  resolveMinStrength,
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
    });
    expect(added).toHaveLength(2);
    expect(added[0]).toMatchObject({
      type: 'elementMod',
      id: UNIVERSAL_ELEMENT_MOD_ID,
      enabled: true,
      weak: ['Ether'],
      resistant: ['Physical'],
    });
    expect(added[1]).toBe(formulaBlock);

    // 2. Update existing elementMod in-place without losing ID or formula block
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
    expect(explorerHtml).not.toContain('Sum 6');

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

    // 4. SSR Smoke Render of TeamScoreBreakdownPanel with full 6-Sum breakdown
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
    expect(breakdownHtml).toContain(
      'Sum 6 — Mindscapes &amp; Sig W-Engines'
    );
    expect(breakdownHtml).toContain('Team Combat Stats Inspector');
    expect(breakdownHtml).toContain('DamageCrowdingFactor');
  });
});
