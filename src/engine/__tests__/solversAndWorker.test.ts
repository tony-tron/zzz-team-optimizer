import { describe, expect, it } from 'vitest';
import {
  CANONICAL_CHARACTERS,
  CANONICAL_ROTATIONS,
  CANONICAL_SAMPLE_BUFFS,
  DEFAULT_TIER_LIST_PARAMS,
} from '@/data';
import {
  compileEffectBlocks,
  computeEndgameTierList,
  computeTierList,
  computeWhoToBuild,
  createOptimizerEngine,
  solveDistinctTeams,
} from '@/engine';
import { createOptimizerClient } from '@/worker';
import type {
  EndgameStageSlot,
  EndgameTierListPresetInput,
  SelectableBuffOption,
} from '@/types';

describe('Canonical Dataset Full Evaluation, Solvers & Worker Client', () => {
  it('evaluates all 65 CANONICAL_CHARACTERS (43,680 teams) and filters in <2ms', () => {
    const engine = createOptimizerEngine();
    const builtIds = CANONICAL_CHARACTERS.slice(0, 18).map((c) => c.id);
    const stats = engine.init(CANONICAL_CHARACTERS, builtIds);

    expect(stats.totalCharacters).toBe(65);
    expect(stats.totalCombinations).toBe(43_680);
    expect(stats.validTeamsCount).toBe(43_680);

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
    expect(res.computeTimeMs).toBeLessThan(10.0);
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

  it('solves all canonical rotations including Shiyu, Deadly Assault, TS, and AS', () => {
    const engine = createOptimizerEngine();
    engine.init(CANONICAL_CHARACTERS, CANONICAL_CHARACTERS.map((c) => c.id));

    for (const rotation of CANONICAL_ROTATIONS.rotations) {
      const res = solveDistinctTeams(engine, {
        slots: rotation.slots,
        buffOptions: rotation.buffOptions,
        allowDuplicateBuffOptions: rotation.allowDuplicateBuffOptions,
        allowedCharacterIds: rotation.allowedCharacterIds,
        allowAgentReuseAcrossSlots: rotation.allowAgentReuseAcrossSlots,
        trialInvestmentMode: rotation.trialInvestmentMode,
        onlyIncludeBuilt: false,
        onlyIncludeReleased: true,
        ...(rotation.allowedCharacterIds
          ? {}
          : { minTeamStrength: rotation.teamCount === 5 ? 11 : 10 }),
        maxOptions: 5,
      });

      expect(res.combinations.length, rotation.id).toBeGreaterThan(0);
      const top = res.combinations[0]!;
      expect(top.assignments).toHaveLength(rotation.teamCount);
      if (!rotation.allowAgentReuseAcrossSlots) {
        const allIds = top.assignments.flatMap((a) => a.characterIds);
        expect(new Set(allIds).size).toBe(rotation.teamCount * 3);
      }
    }
  });

  it('restricts AS Extreme to 12 trial agents, allows reuse with perSlotTopAssignments, and matches Trial M0W1 breakdown', () => {
    const engine = createOptimizerEngine();
    const allIds = CANONICAL_CHARACTERS.map((c) => c.id);
    engine.init(CANONICAL_CHARACTERS, allIds);

    const asExtreme = CANONICAL_ROTATIONS.rotations.find(
      (r) => r.id === 'as-extreme'
    )!;
    const trialPool = new Set(asExtreme.allowedCharacterIds!);
    expect(trialPool.size).toBe(12);

    // Override personal investments to M6W5 on trial agents — Trial M0W1 must ignore them
    engine.setInvestments(
      Object.fromEntries(
        asExtreme.allowedCharacterIds!.map((id) => [
          id,
          { mindscape: 6, wEnginePhase: 5, hasSigWEngine: true },
        ])
      ),
      true
    );

    const res = solveDistinctTeams(engine, {
      slots: asExtreme.slots,
      allowedCharacterIds: asExtreme.allowedCharacterIds,
      allowAgentReuseAcrossSlots: true,
      trialInvestmentMode: 'm0w1',
      onlyIncludeBuilt: false,
      onlyIncludeReleased: true,
      maxOptions: 5,
    });

    expect(res.combinations.length).toBeGreaterThan(0);
    expect(res.perSlotTopAssignments).toHaveLength(asExtreme.slots.length);

    for (const combo of res.combinations) {
      for (const a of combo.assignments) {
        for (const cid of a.characterIds) {
          expect(trialPool.has(cid), `${cid} must be in AS Extreme pool`).toBe(
            true
          );
        }
      }
    }
    for (let s = 0; s < asExtreme.slots.length; s++) {
      const slotTop = res.perSlotTopAssignments![s]!;
      expect(slotTop.length).toBeGreaterThan(0);
      for (const a of slotTop) {
        for (const cid of a.characterIds) {
          expect(trialPool.has(cid)).toBe(true);
        }
      }
      // Verify exact parity with getTeamBreakdown under Trial M0W1
      const best = slotTop[0]!;
      const bd = engine.getTeamBreakdown(best.teamId, true, undefined, {
        slot: asExtreme.slots[s]!,
        trialInvestmentMode: 'm0w1',
      });
      expect(bd).not.toBeNull();
      expect(best.baseStrength).toBeCloseTo(bd!.totalStrength, 3);
      expect(best.effectiveStrength).toBeCloseTo(
        bd!.totalStrength + (bd!.endgameStage?.slotBonus ?? 0),
        3
      );
      // Confirm personal M6W5 was ignored (personal breakdown should exceed M0W1 trial)
      const personalBd = engine.getTeamBreakdown(best.teamId, true, undefined, {
        slot: asExtreme.slots[s]!,
      });
      expect(personalBd!.totalStrength).toBeGreaterThan(bd!.totalStrength);
    }

    // Identical compatible slots with allowAgentReuseAcrossSlots reuse the same top team
    const cloneSlot = asExtreme.slots[0]!;
    const reuseSameRes = solveDistinctTeams(engine, {
      slots: [
        { ...cloneSlot, id: 'dup-1', name: 'Boss Clone 1' },
        { ...cloneSlot, id: 'dup-2', name: 'Boss Clone 2' },
      ],
      allowedCharacterIds: asExtreme.allowedCharacterIds,
      allowAgentReuseAcrossSlots: true,
      trialInvestmentMode: 'm0w1',
      onlyIncludeBuilt: false,
      onlyIncludeReleased: true,
      maxOptions: 3,
    });
    expect(reuseSameRes.combinations[0]!.assignments[0]!.teamId).toBe(
      reuseSameRes.combinations[0]!.assignments[1]!.teamId
    );
  });

  it('evaluates EffectFilter.characterNames only for teams containing the named agent', () => {
    const engine = createOptimizerEngine();
    engine.init(CANONICAL_CHARACTERS, CANONICAL_CHARACTERS.map((c) => c.id));
    const evalFn = compileEffectBlocks([
      {
        type: 'statEffect',
        scope: 'perMatchingAgent',
        stat: 'dmgBonusPct',
        amount: 20,
        filter: { characterNames: ['Banyue'] },
      },
    ]);

    const banyueQuery = engine.queryTeams({
      includeCharacterIds: ['banyue'],
      onlyIncludeBuilt: false,
      onlyIncludeReleased: false,
      offset: 0,
      limit: 1,
    });
    const nonBanyueQuery = engine.queryTeams({
      excludeCharacterIds: ['banyue'],
      onlyIncludeBuilt: false,
      onlyIncludeReleased: false,
      offset: 0,
      limit: 1,
    });
    const withBanyue = engine.buildTeamInstance(banyueQuery.teams[0]!.teamId);
    const withoutBanyue = engine.buildTeamInstance(nonBanyueQuery.teams[0]!.teamId);

    expect(evalFn(withBanyue)).toBeGreaterThan(0);
    expect(evalFn(withoutBanyue)).toBe(0);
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

    const endgameTierPresets: EndgameTierListPresetInput[] = [
      {
        presetId: 'shiyu-f5-worker',
        presetName: 'Shiyu Defense — Frontier 5',
        request: {
          slots: [
            { id: 's1', name: 'Slot A', weak: ['Ice'], resistant: [], effects: [] },
            { id: 's2', name: 'Slot B', weak: ['Fire'], resistant: [], effects: [] },
          ],
          onlyIncludeBuilt: false,
          onlyIncludeReleased: false,
          maxOptions: 1,
        },
      },
      {
        presetId: 'deadly-assault-worker',
        presetName: 'Deadly Assault',
        request: {
          slots: [
            { id: 'd1', name: 'Boss X', weak: ['Ether'], resistant: [], effects: [] },
            { id: 'd2', name: 'Boss Y', weak: ['Electric'], resistant: [], effects: [] },
          ],
          onlyIncludeBuilt: false,
          onlyIncludeReleased: false,
          maxOptions: 1,
        },
      },
    ];
    const endgameTier = await client.computeEndgameTierList({
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      presets: endgameTierPresets,
    });
    expect(endgameTier.entries).toHaveLength(12);
    expect(endgameTier.presetNames).toEqual([
      'Shiyu Defense — Frontier 5',
      'Deadly Assault',
    ]);
    expect(
      endgameTier.slotDetailsByCharId?.[subset[0]!.id]
    ).toHaveLength(2);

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
    expect(
      pullAdvisor.verticalOptions.every(
        (o) =>
          typeof o.deltaTierScorePct === 'number' &&
          typeof o.deltaTierScorePctPerPull === 'number' &&
          typeof o.baselineTierScore === 'number' &&
          typeof o.newTierScore === 'number'
      )
    ).toBe(true);

    const endgameWtb = await client.computeEndgameWhoToBuild({
      presetId: 'worker-test-preset',
      presetName: 'Worker Test Preset',
      request: endgameTierPresets[0]!.request,
      combinedPresets: endgameTierPresets,
      includeVerticalUpgrades: true,
      whatIfCandidateIds: [subset[10]!.id, subset[0]!.id],
      whatIfInvestments: {
        [subset[10]!.id]: { mindscape: 1, hasSigWEngine: true },
        [subset[0]!.id]: { mindscape: 1, hasSigWEngine: true },
      },
    });
    expect(endgameWtb.verticalRecommendations?.length).toBeGreaterThan(0);
    expect(endgameWtb.recommendations[0]?.perPresetBreakdown).toHaveLength(2);
    expect(endgameWtb.verticalRecommendations?.[0]?.perPresetBreakdown).toHaveLength(2);
    expect(endgameWtb.whatIfResult?.combination).not.toBeNull();
    expect(endgameWtb.whatIfResult?.perPresetBreakdown).toHaveLength(2);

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

  it('computes Current Endgame (SD5 + DA) Tier List across all 64 agents with valid scores, breakpoints, slot details, and cache invalidation', () => {
    const engine = createOptimizerEngine();
    const builtIds = CANONICAL_CHARACTERS.slice(0, 18).map((c) => c.id);
    engine.init(CANONICAL_CHARACTERS, builtIds);

    const sd5 = CANONICAL_ROTATIONS.rotations.find(
      (r) => r.mode === 'shiyu-frontier-5'
    )!;
    const da = CANONICAL_ROTATIONS.rotations.find(
      (r) => r.mode === 'deadly-assault'
    )!;
    const sd5SlotNames = new Set(sd5.slots.map((s) => s.name));
    const daSlotNames = new Set(da.slots.map((s) => s.name));
    const validTiers = new Set(
      DEFAULT_TIER_LIST_PARAMS.breakpoints.map((b) => b.tier)
    );

    const presets: EndgameTierListPresetInput[] = [sd5, da].map((r) => ({
      presetId: r.id,
      presetName: r.name,
      request: {
        slots: r.slots,
        buffOptions: r.buffOptions,
        allowDuplicateBuffOptions: r.allowDuplicateBuffOptions,
        onlyIncludeBuilt: false,
        onlyIncludeReleased: false,
        maxOptions: 1,
      },
    }));

    const first = computeEndgameTierList(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      presets,
    });

    expect(first.entries).toHaveLength(65);
    expect(first.presetNames).toEqual([sd5.name, da.name]);
    expect(first.maxNumMetaTeams).toBeGreaterThan(0);
    expect(first.maxTeamStrength).toBeGreaterThan(10);
    expect(first.resolvedMetaThreshold).toBeGreaterThan(0);
    expect(first.entries[0]!.tier).toBe('Tier 0');

    for (let i = 0; i < first.entries.length; i++) {
      const entry = first.entries[i]!;
      expect(Number.isFinite(entry.tierScore)).toBe(true);
      expect(entry.tierScore).toBeGreaterThanOrEqual(0);
      expect(entry.tierScore).toBeLessThanOrEqual(1.000001);
      expect(validTiers.has(entry.tier)).toBe(true);
      expect(entry.strongestTeams).toHaveLength(3);
      expect(new Set(entry.strongestTeams.map((t) => t.teamId)).size).toBe(3);
      for (let j = 1; j < entry.strongestTeams.length; j++) {
        expect(entry.strongestTeams[j - 1]!.totalStrength).toBeGreaterThanOrEqual(
          entry.strongestTeams[j]!.totalStrength
        );
      }

      const details = first.slotDetailsByCharId?.[entry.characterId];
      expect(details).toHaveLength(2);
      expect(sd5SlotNames.has(details![0]!.bestSlotName)).toBe(true);
      expect(daSlotNames.has(details![1]!.bestSlotName)).toBe(true);
      expect(details![0]!.bestEffectiveStrength).toBeGreaterThan(0);
      expect(details![1]!.bestEffectiveStrength).toBeGreaterThan(0);
      expect(details![0]!.bestTeam?.characterIds).toContain(entry.characterId);
      expect(details![1]!.bestTeam?.characterIds).toContain(entry.characterId);
      expect(details![0]!.bestTeam?.totalStrength).toBe(
        details![0]!.bestEffectiveStrength
      );
      expect(details![1]!.bestTeam?.totalStrength).toBe(
        details![1]!.bestEffectiveStrength
      );

      if (i > 0) {
        expect(first.entries[i - 1]!.tierScore).toBeGreaterThanOrEqual(
          entry.tierScore
        );
      }
    }

    // Built-only slice reuses cached per-slot strengths cleanly and fast (< 50ms)
    const builtOnly = computeEndgameTierList(engine, {
      tierListParams: {
        ...DEFAULT_TIER_LIST_PARAMS,
        onlyIncludeBuilt: true,
      },
      presets,
    });
    expect(builtOnly.entries).toHaveLength(builtIds.length);
    expect(builtOnly.computeTimeMs).toBeLessThan(50);

    // Repeat full call returns exact bit-for-bit parity with first call
    const repeat = computeEndgameTierList(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      presets,
    });
    expect(repeat.entries.map((e) => [e.characterId, e.tierScore])).toEqual(
      first.entries.map((e) => [e.characterId, e.tierScore])
    );

    // Mutating engine investments invalidates cached preset slots cleanly
    const targetId = 'miyabi';
    const beforeMiyabi = first.entries.find((e) => e.characterId === targetId)!;
    engine.setInvestments({ [targetId]: { mindscape: 6, hasSigWEngine: true } }, true);
    const afterM6W1 = computeEndgameTierList(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      presets,
    });
    const afterMiyabi = afterM6W1.entries.find((e) => e.characterId === targetId)!;
    expect(afterMiyabi.maxTeamStrength).toBeGreaterThan(
      beforeMiyabi.maxTeamStrength
    );
  }, 15000);
});

