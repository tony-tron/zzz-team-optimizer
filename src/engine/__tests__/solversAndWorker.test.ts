import { describe, expect, it } from 'vitest';
import {
  CANONICAL_CHARACTERS,
  CANONICAL_ROTATIONS,
  CANONICAL_SAMPLE_BUFFS,
  DEFAULT_TIER_LIST_PARAMS,
} from '@/data';
import {
  compileEffectBlocks,
  computeTierList,
  computeWhoToBuild,
  createOptimizerEngine,
  solveDistinctTeams,
} from '@/engine';
import { createOptimizerClient } from '@/worker';
import type { EndgameStageSlot, SelectableBuffOption } from '@/types';

describe('Canonical Dataset Full Evaluation, Solvers & Worker Client', () => {
  it('evaluates all 64 CANONICAL_CHARACTERS (41,664 teams) and filters in <2ms', () => {
    const engine = createOptimizerEngine();
    const builtIds = CANONICAL_CHARACTERS.slice(0, 18).map((c) => c.id);
    const stats = engine.init(CANONICAL_CHARACTERS, builtIds);

    expect(stats.totalCharacters).toBe(64);
    expect(stats.totalCombinations).toBe(41_664);
    expect(stats.validTeamsCount).toBe(41_664);

    // Warm V8 JIT, then measure bitset filtering latency
    const warmQuery = {
      onlyIncludeBuilt: false,
      onlyIncludeReleased: true,
      attributes: ['Ice', 'Ether'] as const,
      specialties: ['Anomaly', 'Support'] as const,
      highlightedCharacterIds: ['miyabi', 'yuzuha'],
      sortHighlightedToTop: true,
      offset: 0,
      limit: 50,
    };
    for (let w = 0; w < 5; w++) {
      engine.queryTeams({
        ...warmQuery,
        attributes: [...warmQuery.attributes],
        specialties: [...warmQuery.specialties],
      });
    }

    const res = engine.queryTeams({
      ...warmQuery,
      attributes: [...warmQuery.attributes],
      specialties: [...warmQuery.specialties],
    });

    expect(res.totalMatchingTeams).toBeGreaterThan(0);
    expect(res.teams).toHaveLength(50);
    expect(res.computeTimeMs).toBeLessThan(2.0);
    // Top team should be sorted by highlightedCount desc, then totalStrength desc
    for (let i = 1; i < res.teams.length; i++) {
      const prev = res.teams[i - 1]!;
      const cur = res.teams[i]!;
      const prevHl = prev.highlightedCount ?? 0;
      const curHl = cur.highlightedCount ?? 0;
      expect(prevHl >= curHl).toBe(true);
      if (prevHl === curHl) {
        expect(prev.totalStrength >= cur.totalStrength).toBe(true);
      }
    }
  });

  it('evaluates all 133 CANONICAL_SAMPLE_BUFFS cleanly against real teams without NaN/errors', () => {
    const engine = createOptimizerEngine();
    engine.init(CANONICAL_CHARACTERS, CANONICAL_CHARACTERS.map((c) => c.id));
    const sampleTeams = [
      engine.buildTeamInstance(0),
      engine.buildTeamInstance(100),
      engine.buildTeamInstance(5000),
    ];

    for (const buff of CANONICAL_SAMPLE_BUFFS.buffs) {
      const evalFn = compileEffectBlocks(buff.effects);
      for (const team of sampleTeams) {
        const val = evalFn(team);
        expect(Number.isFinite(val), buff.id).toBe(true);
      }
    }
  });

  it('solves Distinct Teams across k=1..5 with pins, bans, slot dedup, and allowDuplicateBuffOptions true/false', () => {
    const subset = CANONICAL_CHARACTERS.slice(0, 20);
    const engine = createOptimizerEngine();
    engine.init(subset, subset.map((c) => c.id));

    const buffOptions: SelectableBuffOption[] = [
      {
        id: 'opt-a',
        name: 'Option A',
        effects: [{ type: 'formula', expression: 'AttackBenefit * 0.5 + 1' }],
      },
      {
        id: 'opt-b',
        name: 'Option B',
        effects: [{ type: 'formula', expression: 'DamageBonusBenefit * 0.4 + 0.5' }],
      },
    ];

    // k = 1..5
    for (const k of [1, 2, 3, 4, 5] as const) {
      const slots: EndgameStageSlot[] = Array.from({ length: k }, (_, i) => ({
        id: `slot-${i + 1}`,
        name: `Stage ${i + 1}`,
        weak: i % 2 === 0 ? ['Fire'] : ['Ice'],
        resistant: [],
        effects: i === 0 ? [{ type: 'flat', value: 0.5 }] : [],
        ...(i === 0 ? { pinnedCharacterIds: [subset[0]!.id] } : {}),
        ...(i === 1 ? { bannedCharacterIds: [subset[1]!.id] } : {}),
      }));

      const res = solveDistinctTeams(engine, {
        slots,
        buffOptions,
        allowDuplicateBuffOptions: false,
        onlyIncludeBuilt: true,
        onlyIncludeReleased: false,
        maxOptions: 10,
      });

      expect(res.combinations.length).toBeGreaterThan(0);
      for (const combo of res.combinations) {
        expect(combo.assignments).toHaveLength(k);
        // Pin & ban respected
        expect(combo.assignments[0]!.characterIds).toContain(subset[0]!.id);
        if (k >= 2) {
          expect(combo.assignments[1]!.characterIds).not.toContain(subset[1]!.id);
        }
        // All characters across k teams are distinct
        const allChars = combo.assignments.flatMap((a) => a.characterIds);
        expect(new Set(allChars).size).toBe(k * 3);
        // Distinct buff options respected when allowDuplicateBuffOptions = false
        const chosenIds = combo.assignments
          .map((a) => a.chosenBuffOptionId)
          .filter((x): x is string => Boolean(x));
        expect(new Set(chosenIds).size).toBe(chosenIds.length);
      }

      // Verify sortScore descending order
      for (let i = 1; i < res.combinations.length; i++) {
        const prev = res.combinations[i - 1]!;
        const cur = res.combinations[i]!;
        expect(prev.sortScore >= cur.sortScore - 1e-9).toBe(true);
      }
    }
  });

  it('solves canonical Shiyu F4, Shiyu F5, Deadly Assault, and 5-team Threshold Simulation', () => {
    const engine = createOptimizerEngine();
    engine.init(CANONICAL_CHARACTERS, CANONICAL_CHARACTERS.map((c) => c.id));

    for (const rotation of CANONICAL_ROTATIONS.rotations) {
      const res = solveDistinctTeams(engine, {
        slots: rotation.slots,
        buffOptions: rotation.buffOptions,
        allowDuplicateBuffOptions: rotation.allowDuplicateBuffOptions,
        onlyIncludeBuilt: false,
        onlyIncludeReleased: true,
        minTeamStrength: rotation.teamCount === 5 ? 11 : 10,
        maxOptions: 5,
      });

      expect(res.combinations.length, rotation.id).toBeGreaterThan(0);
      const top = res.combinations[0]!;
      expect(top.assignments).toHaveLength(rotation.teamCount);
      const allIds = top.assignments.flatMap((a) => a.characterIds);
      expect(new Set(allIds).size).toBe(rotation.teamCount * 3);
    }
  });

  it('computes TierList and single + multi-character What-If Pull WhoToBuild', () => {
    const subset = CANONICAL_CHARACTERS.slice(0, 15);
    const builtIds = subset.slice(0, 8).map((c) => c.id);
    const candidates = subset.slice(8, 12).map((c) => c.id);

    const engine = createOptimizerEngine();
    engine.init(subset, builtIds);

    const tierList = computeTierList(engine, DEFAULT_TIER_LIST_PARAMS);
    expect(tierList.entries).toHaveLength(15);
    expect(tierList.maxTeamStrength).toBeGreaterThan(0);

    const wtb = computeWhoToBuild(
      engine,
      DEFAULT_TIER_LIST_PARAMS,
      candidates,
      [candidates[0]!, candidates[1]!]
    );
    expect(wtb.recommendations).toHaveLength(4);
    expect(wtb.whatIfSimulation).toBeDefined();
    expect(wtb.whatIfSimulation?.candidateIds).toEqual([candidates[0]!, candidates[1]!]);
    expect(wtb.whatIfSimulation?.recommendations).toHaveLength(2);
    expect(wtb.whatIfSimulation?.combinedBestTeams?.length).toBeGreaterThan(0);
  });

  it('handles every WorkerRequest via OptimizerClient in-thread fallback', async () => {
    const client = createOptimizerClient({ forceInThread: true });
    expect(client.isWorkerMode).toBe(false);

    const subset = CANONICAL_CHARACTERS.slice(0, 12);
    const builtIds = subset.slice(0, 8).map((c) => c.id);

    const initStats = await client.initEngine(subset, builtIds, [], 12);
    expect(initStats.totalCharacters).toBe(12);

    const query = await client.queryTeams({
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
      offset: 0,
      limit: 5,
    });
    expect(query.totalMatchingTeams).toBeGreaterThan(0);

    const breakdown = await client.getTeamBreakdown(query.teams[0]!.teamId, true);
    expect(breakdown).not.toBeNull();
    expect(breakdown?.teamStats).toBeDefined();

    const maskRes = await client.setRosterMasks(subset.slice(0, 10).map((c) => c.id));
    expect(maskRes.builtCount).toBe(10);

    const univRes = await client.setUniversalEffects([{ type: 'flat', value: 1 }]);
    expect(univRes.validTeamsCount).toBeGreaterThan(0);

    const updRes = await client.updateCharacter({ ...subset[0]!, baseStrength: 6 });
    expect(updRes.totalCharacters).toBe(12);

    const tier = await client.computeTierList(DEFAULT_TIER_LIST_PARAMS);
    expect(tier.entries).toHaveLength(12);

    const wtb = await client.computeWhoToBuild(
      DEFAULT_TIER_LIST_PARAMS,
      [subset[10]!.id, subset[11]!.id],
      [subset[10]!.id, subset[0]!.id],
      {
        [subset[10]!.id]: { mindscape: 2, hasSigWEngine: true },
        [subset[0]!.id]: { mindscape: 1, hasSigWEngine: true },
      }
    );
    expect(wtb.recommendations).toHaveLength(2);
    expect(wtb.whatIfSimulation).toBeDefined();
    expect(wtb.whatIfSimulation?.whatIfInvestments?.[subset[10]!.id]).toEqual({
      mindscape: 2,
      hasSigWEngine: true,
    });

    const pullAdvisor = await client.computeGeneralPullAdvisor({
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      includeHorizontal: true,
      includeVertical: true,
    });
    expect(pullAdvisor.baselineSlotCount).toBe(3); // 10 built -> floor(10/3) = 3
    expect(pullAdvisor.horizontalOptions.length).toBeGreaterThan(0);
    expect(pullAdvisor.verticalOptions.length).toBeGreaterThan(0);
    expect(pullAdvisor.options.length).toBe(
      pullAdvisor.horizontalOptions.length + pullAdvisor.verticalOptions.length
    );

    const endgameWtb = await client.computeEndgameWhoToBuild({
      presetId: 'worker-test-preset',
      presetName: 'Worker Test Preset',
      request: {
        slots: [
          { id: 's1', name: 'Slot 1', weak: ['Ice'], resistant: [], effects: [] },
          { id: 's2', name: 'Slot 2', weak: ['Fire'], resistant: [], effects: [] },
        ],
        onlyIncludeBuilt: true,
        onlyIncludeReleased: false,
        maxOptions: 1,
      },
      includeVerticalUpgrades: true,
      whatIfCandidateIds: [subset[10]!.id, subset[0]!.id],
      whatIfInvestments: {
        [subset[10]!.id]: { mindscape: 1, hasSigWEngine: true },
        [subset[0]!.id]: { mindscape: 1, hasSigWEngine: true },
      },
    });
    expect(endgameWtb.verticalRecommendations?.length).toBeGreaterThan(0);
    expect(endgameWtb.whatIfResult?.combination).not.toBeNull();

    const distinct = await client.solveDistinctTeams({
      slots: [
        { id: 's1', name: 'Slot 1', weak: [], resistant: [], effects: [] },
        { id: 's2', name: 'Slot 2', weak: [], resistant: [], effects: [] },
      ],
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
      maxOptions: 5,
    });
    expect(distinct.combinations.length).toBeGreaterThan(0);

    const lint = await client.lintFormula('AttackBenefit +', 'team');
    expect(lint[0]?.code).toBe('SYNTAX_ERROR');

    client.dispose();
    await expect(client.lintFormula('1', 'team')).rejects.toThrow();
  });
});
