import { describe, expect, it } from 'vitest';
import {
  CANONICAL_CHARACTERS,
  DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
  DEFAULT_TIER_LIST_PARAMS,
} from '@/data';
import {
  OptimizerEngine,
  anchoredAccountUtility,
  buildAccountBenchmarkGauntlet,
  computeGeneralPullAdvisor,
  computeWhoToBuild,
  evaluateAccountStrengthSnapshot,
} from '@/engine';
import { cloneMask, setBit } from '@/engine/bitset';
import { cloneValue } from '@/schema';
import type { Attribute, Character } from '@/types';

function createConfiguredEngine(
  builtIds: readonly string[],
  characters: readonly Character[] = CANONICAL_CHARACTERS
): OptimizerEngine {
  const engine = new OptimizerEngine();
  engine.init(characters, builtIds, []);
  return engine;
}

describe('Account Strength (6x4 Evergreen Gauntlet)', () => {
  it('builds a symmetric 24-slot, 8-rotation Evergreen Gauntlet excluding Lumiflux', () => {
    const gauntlet = buildAccountBenchmarkGauntlet(
      CANONICAL_CHARACTERS,
      DEFAULT_ACCOUNT_BENCHMARK_CONFIG
    );

    expect(gauntlet.elements).toHaveLength(6);
    expect(gauntlet.elements).not.toContain('Lumiflux');
    expect(gauntlet.pillars.map((p) => p.id)).toEqual([
      'attack',
      'anomaly',
      'rupture',
      'armorer',
    ]);
    expect(gauntlet.slots).toHaveLength(24);
    expect(gauntlet.rotations).toHaveLength(8);

    // Every rotation has 3 distinct elements and 3 distinct pillars
    for (const rot of gauntlet.rotations) {
      const slotObjs = rot.slotIndices.map((idx) => gauntlet.slots[idx]!);
      expect(new Set(slotObjs.map((s) => s.weakElement)).size).toBe(3);
      expect(new Set(slotObjs.map((s) => s.pillarId)).size).toBe(3);
    }

    // Balanced element exposure (4 weak slots and 8 resistances per element)
    const weakCounts = new Map<Attribute, number>();
    const resCounts = new Map<Attribute, number>();
    const anomalyVariantCounts = new Map<string, number>();

    for (const slot of gauntlet.slots) {
      expect(slot.resistantElements).toHaveLength(2);
      expect(slot.resistantElements).not.toContain(slot.weakElement);
      weakCounts.set(slot.weakElement, (weakCounts.get(slot.weakElement) ?? 0) + 1);
      for (const r of slot.resistantElements) {
        resCounts.set(r, (resCounts.get(r) ?? 0) + 1);
      }
      if (slot.pillarId === 'anomaly') {
        anomalyVariantCounts.set(
          slot.variantId,
          (anomalyVariantCounts.get(slot.variantId) ?? 0) + 1
        );
      }
    }

    for (const el of gauntlet.elements) {
      expect(weakCounts.get(el)).toBe(4);
      expect(resCounts.get(el)).toBe(8);
    }

    // Anomaly apportions 2:1 across 6 slots -> 4 Disorder, 2 Triple
    expect(anomalyVariantCounts.get('anomaly-disorder')).toBe(4);
    expect(anomalyVariantCounts.get('anomaly-triple')).toBe(2);
  });

  it('scores full released M0W0 roster at 100.0 and empty/sparse rosters monotonically', () => {
    const releasedIds = CANONICAL_CHARACTERS.filter((c) => c.released).map(
      (c) => c.id
    );
    const fullEngine = createConfiguredEngine(releasedIds);
    const fullSummary = evaluateAccountStrengthSnapshot(
      fullEngine,
      DEFAULT_ACCOUNT_BENCHMARK_CONFIG
    );
    expect(fullSummary.overallScore).toBeCloseTo(100, 1);
    for (const el of fullSummary.elements) {
      expect(el.score).toBeCloseTo(100, 1);
    }
    for (const pil of fullSummary.pillars) {
      expect(pil.score).toBeCloseTo(100, 1);
    }

    const emptyEngine = createConfiguredEngine([]);
    expect(
      evaluateAccountStrengthSnapshot(emptyEngine, DEFAULT_ACCOUNT_BENCHMARK_CONFIG)
        .overallScore
    ).toBe(0);

    // Concave utility sanity
    expect(anchoredAccountUtility(0, 10, 7, 0.4)).toBe(0);
    expect(anchoredAccountUtility(10, 10, 7, 0.4)).toBeCloseTo(1, 6);
    expect(anchoredAccountUtility(12, 10, 7, 0.4)).toBeGreaterThan(1);

    // Strictly monotonic 3 -> 6 -> 9 built agents (small roster fallback)
    const threeIds = releasedIds.slice(0, 3);
    const sixIds = releasedIds.slice(0, 6);
    const nineIds = releasedIds.slice(0, 9);

    const s3 = evaluateAccountStrengthSnapshot(
      createConfiguredEngine(threeIds)
    ).overallScore;
    const s6 = evaluateAccountStrengthSnapshot(
      createConfiguredEngine(sixIds)
    ).overallScore;
    const s9 = evaluateAccountStrengthSnapshot(
      createConfiguredEngine(nineIds)
    ).overallScore;

    expect(s3).toBeGreaterThan(0);
    expect(s6).toBeGreaterThan(s3);
    expect(s9).toBeGreaterThan(s6);
  });

  it('evaluates Lumiflux multi-resistance with a single combined bitmask rather than summing per element', () => {
    const lumiAgent = CANONICAL_CHARACTERS.find((c) => c.attribute === 'Lumiflux');
    const fireAgents = CANONICAL_CHARACTERS.filter(
      (c) => c.released && c.attribute === 'Fire'
    );
    const iceAgents = CANONICAL_CHARACTERS.filter(
      (c) => c.released && c.attribute === 'Ice'
    );
    const physAgent = CANONICAL_CHARACTERS.find(
      (c) => c.released && c.attribute === 'Physical'
    );

    if (!lumiAgent || fireAgents.length < 1 || iceAgents.length < 1 || !physAgent) {
      return;
    }

    // Check slot math directly via TeamInstance for combined bitmask vs teammates
    const engine = createConfiguredEngine([
      lumiAgent.id,
      fireAgents[0]!.id,
      iceAgents[0]!.id,
      physAgent.id,
    ]);
    const teamChars = engine.getTeamCharIndices();
    const lumiIdx = engine.getCharIndex(lumiAgent.id);
    const fireIdx = engine.getCharIndex(fireAgents[0]!.id);
    const iceIdx = engine.getCharIndex(iceAgents[0]!.id);
    const physIdx = engine.getCharIndex(physAgent.id);

    const valid = engine.getFilteredValidTeamIds({
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
    });

    let oneResTeamId = -1;
    let bothResTeamId = -1;
    for (let i = 0; i < valid.length; i++) {
      const tid = valid[i]!;
      const off = tid * 3;
      const set = new Set([teamChars[off], teamChars[off + 1], teamChars[off + 2]]);
      if (set.has(lumiIdx) && set.has(fireIdx) && set.has(physIdx)) {
        oneResTeamId = tid;
      }
      if (set.has(lumiIdx) && set.has(fireIdx) && set.has(iceIdx)) {
        bothResTeamId = tid;
      }
    }

    if (oneResTeamId >= 0 && bothResTeamId >= 0) {
      const oneResTeam = engine.buildTeamInstance(oneResTeamId);
      const bothResTeam = engine.buildTeamInstance(bothResTeamId);
      // Fire + Ice resistant bitmask: only BOTH resistant teammates nerf Lumiflux
      const fireIceNerfOnOne = oneResTeam.Nerf('fire, ice');
      const fireOnlyNerfOnOne = oneResTeam.Nerf('fire');
      const fireIceNerfOnBoth = bothResTeam.Nerf('fire, ice');

      // When only 1 teammate (Fire) is resistant and the other is Physical, Lumiflux is NOT nerfed
      expect(Math.abs(fireIceNerfOnOne - fireOnlyNerfOnOne)).toBeLessThan(1e-6);
      // When BOTH teammates (Fire & Ice) are resistant, Lumiflux IS nerfed in addition to teammates
      expect(fireIceNerfOnBoth).toBeLessThan(fireOnlyNerfOnOne);
    }
  });

  it('detects missing Armorer pillar coverage and prioritizes Armorer horizontal pulls over redundant upgrades', () => {
    // Veteran roster missing ALL Armorer agents
    const nonArmorerBuilt = CANONICAL_CHARACTERS.filter(
      (c) => c.released && c.specialty !== 'Armorer'
    )
      .slice(0, 18)
      .map((c) => c.id);

    const engine = createConfiguredEngine(nonArmorerBuilt);
    const advisor = computeGeneralPullAdvisor(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      accountBenchmark: DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
      includeHorizontal: true,
      includeVertical: true,
    });

    const armorerCell = advisor.accountStrength?.pillars.find(
      (p) => p.id === 'armorer'
    );
    const attackCell = advisor.accountStrength?.pillars.find(
      (p) => p.id === 'attack'
    );
    expect(armorerCell).toBeDefined();
    expect(attackCell).toBeDefined();
    expect(armorerCell!.score).toBeLessThan(90);
    expect(armorerCell!.score).toBeLessThan(attackCell!.score);

    const topArmorerPull = advisor.horizontalOptions
      .filter((o) => {
        const ch = CANONICAL_CHARACTERS.find((c) => c.id === o.characterId);
        return ch?.specialty === 'Armorer' && o.pullCost <= 1;
      })
      .sort(
        (a, b) => (b.deltaAccountStrength ?? 0) - (a.deltaAccountStrength ?? 0)
      )[0];

    expect(topArmorerPull).toBeDefined();
    expect(topArmorerPull!.deltaAccountStrength).toBeGreaterThan(0.5);
  });

  it('reflects enabled Evasive Assist trait shift in agent delta rankings', () => {
    const evasiveChar = CANONICAL_CHARACTERS.find(
      (c) => c.released && c.assistType === 'Evasive' && c.rank === 'S'
    );
    const defensiveChar = CANONICAL_CHARACTERS.find(
      (c) =>
        c.released &&
        c.assistType === 'Defensive' &&
        c.rank === 'S' &&
        c.specialty === evasiveChar?.specialty
    );
    if (!evasiveChar || !defensiveChar) return;

    const builtIds = CANONICAL_CHARACTERS.filter(
      (c) =>
        c.released &&
        c.id !== evasiveChar.id &&
        c.id !== defensiveChar.id
    )
      .slice(0, 12)
      .map((c) => c.id);

    const engine = createConfiguredEngine(builtIds);

    const baseAdvisor = computeGeneralPullAdvisor(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      accountBenchmark: DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
      candidateIds: [evasiveChar.id, defensiveChar.id],
      includeHorizontal: true,
      includeVertical: false,
    });

    const shiftedConfig = cloneValue(DEFAULT_ACCOUNT_BENCHMARK_CONFIG);
    for (const trait of shiftedConfig.traits ?? []) {
      if (trait.id === 'evasive-assist-shift') trait.enabled = true;
    }

    const shiftedAdvisor = computeGeneralPullAdvisor(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      accountBenchmark: shiftedConfig,
      candidateIds: [evasiveChar.id, defensiveChar.id],
      includeHorizontal: true,
      includeVertical: false,
    });

    const evBase =
      baseAdvisor.horizontalOptions.find(
        (o) => o.characterId === evasiveChar.id && o.pullCost <= 1
      )?.deltaAccountStrength ?? 0;
    const evShift =
      shiftedAdvisor.horizontalOptions.find(
        (o) => o.characterId === evasiveChar.id && o.pullCost <= 1
      )?.deltaAccountStrength ?? 0;

    expect(evShift).toBeGreaterThanOrEqual(evBase);
  });

  it('computes matching before/after Account Strength deltas in computeWhoToBuild What-If simulation', () => {
    const released = CANONICAL_CHARACTERS.filter((c) => c.released);
    const built = released.slice(0, 10).map((c) => c.id);
    const picks = released.slice(10, 12).map((c) => c.id);

    const engine = createConfiguredEngine(built);
    const wtb = computeWhoToBuild(
      engine,
      DEFAULT_TIER_LIST_PARAMS,
      picks,
      picks,
      undefined,
      DEFAULT_ACCOUNT_BENCHMARK_CONFIG
    );

    expect(wtb.whatIfSimulation).toBeDefined();
    const sim = wtb.whatIfSimulation!;
    expect(sim.accountStrengthBefore).toBeDefined();
    expect(sim.accountStrengthAfter).toBeDefined();

    const expectedBefore = evaluateAccountStrengthSnapshot(
      engine,
      DEFAULT_ACCOUNT_BENCHMARK_CONFIG
    ).overallScore;
    expect(sim.accountStrengthBefore!.overallScore).toBeCloseTo(
      expectedBefore,
      2
    );

    const afterMask = cloneMask(engine.getBuiltMask());
    for (const pid of picks) {
      setBit(afterMask, engine.getCharIndex(pid));
    }
    const expectedAfter = evaluateAccountStrengthSnapshot(
      engine,
      DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
      afterMask
    ).overallScore;
    expect(sim.accountStrengthAfter!.overallScore).toBeCloseTo(
      expectedAfter,
      2
    );
    expect(sim.deltaAccountStrength).toBeCloseTo(
      expectedAfter - expectedBefore,
      2
    );
    expect(sim.deltaAccountStrength!).toBeGreaterThan(0);
  });

  it('exposes per-element and per-pillar Account Strength deltas so Supports/Stun/Lumiflux rank for gaps they fix', () => {
    const builtIds = [
      'nicole',
      'anby',
      'billy',
      'lycaon',
      'lucy',
      'piper',
      'jane-doe',
      'yanagi',
      'harumasa',
      'pulchra',
      'pan-yinhu',
      'manato',
      'pyrois',
      'sunbringer',
    ];
    const engine = createConfiguredEngine(builtIds);
    const advisor = computeGeneralPullAdvisor(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      accountBenchmark: DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
      candidateIds: ['yixuan', 'lucia', 'yidhari'],
      includeHorizontal: true,
      includeVertical: false,
    });

    const yixuanOpt = advisor.horizontalOptions.find(
      (o) => o.characterId === 'yixuan' && o.pullCost <= 1
    );
    const luciaOpt = advisor.horizontalOptions.find(
      (o) => o.characterId === 'lucia' && o.pullCost <= 1
    );
    expect(yixuanOpt?.accountStrengthPillarDeltas?.rupture).toBeGreaterThan(2);
    expect(luciaOpt?.accountStrengthPillarDeltas?.rupture).toBeGreaterThan(1);
    expect(yixuanOpt?.accountStrengthElementDeltas?.ether).toBeDefined();
  });

  it('computes General Meta super-additive Synergy Duos with exact What-If parity and honors includeSynergyDuos: false', () => {
    const builtIds = [
      'nicole',
      'anby',
      'billy',
      'lycaon',
      'soukaku',
      'lucy',
      'piper',
      'pulchra',
      'pan-yinhu',
      'manato',
      'pyrois',
      'corin',
      'anton',
      'seth',
      'miyabi',
      'astra-yao',
      'yanagi',
      'caesar',
    ];
    const engine = createConfiguredEngine(builtIds);
    const advisor = computeGeneralPullAdvisor(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      accountBenchmark: DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
      includeHorizontal: true,
      includeVertical: false,
      includeUnreleased: false,
    });

    const duos = advisor.synergyDuos ?? [];
    expect(duos.length).toBeGreaterThan(0);

    for (let i = 0; i < duos.length; i++) {
      const d = duos[i]!;
      expect(d.synergyBonus).toBeGreaterThan(0.01);
      expect(d.totalSynergy).toBeGreaterThanOrEqual(d.synergyBonus);
      expect(d.squadSynergy).toBeGreaterThanOrEqual(d.synergyBonus);
      expect(d.synergyBonus).toBeCloseTo(
        Math.min(d.totalSynergy, d.squadSynergy),
        2
      );
      if (i > 0) {
        expect(duos[i - 1]!.synergyBonus).toBeGreaterThanOrEqual(
          d.synergyBonus - 1e-6
        );
      }
    }

    const topDuo = duos[0]!;
    const sim = computeWhoToBuild(
      engine,
      { ...DEFAULT_TIER_LIST_PARAMS, onlyIncludeReleased: true },
      [...topDuo.characterIds],
      [...topDuo.characterIds],
      {
        [topDuo.characterIds[0]]: topDuo.investments[0],
        [topDuo.characterIds[1]]: topDuo.investments[1],
      },
      DEFAULT_ACCOUNT_BENCHMARK_CONFIG
    );
    expect(sim.whatIfSimulation?.deltaAccountStrength).toBe(
      topDuo.combinedDelta
    );

    const noDuoAdvisor = computeGeneralPullAdvisor(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      accountBenchmark: DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
      includeHorizontal: true,
      includeVertical: false,
      includeUnreleased: false,
      includeSynergyDuos: false,
    });
    expect(noDuoAdvisor.synergyDuos).toBeUndefined();
  });

  it('defaults Evergreen Gauntlet resistantDmgPct to 40 and matches direct vs slow paths at both 40% and 20%', () => {
    expect(DEFAULT_ACCOUNT_BENCHMARK_CONFIG.resistantDmgPct).toBe(40);

    const released = CANONICAL_CHARACTERS.filter((c) => c.released);
    const built = released.slice(0, 12).map((c) => c.id);
    const engine = createConfiguredEngine(built);

    const cfg40 = cloneValue(DEFAULT_ACCOUNT_BENCHMARK_CONFIG);
    cfg40.resistancesPerSlot = 2;
    cfg40.resistantDmgPct = 40;

    const cfg20 = cloneValue(DEFAULT_ACCOUNT_BENCHMARK_CONFIG);
    cfg20.resistancesPerSlot = 2;
    cfg20.resistantDmgPct = 20;

    const snap40 = evaluateAccountStrengthSnapshot(engine, cfg40);
    const snap20 = evaluateAccountStrengthSnapshot(engine, cfg20);
    const totalSort40 = snap40.rotations.reduce((sum, r) => sum + r.sortScore, 0);
    const totalSort20 = snap20.rotations.reduce((sum, r) => sum + r.sortScore, 0);
    expect(totalSort40).toBeLessThan(totalSort20);

    // Force slow compiler path by adding an enabled no-op Tier 2 formula trait
    const forceSlowPathTrait = {
      id: 'noop-slow-path-check',
      label: 'Noop Slow Path',
      enabled: true,
      everyNSlots: 1,
      effects: [{ type: 'formula' as const, expression: '0' }],
    };

    const slowCfg40 = cloneValue(cfg40);
    slowCfg40.traits = [...(slowCfg40.traits ?? []), forceSlowPathTrait];
    const slowCfg20 = cloneValue(cfg20);
    slowCfg20.traits = [...(slowCfg20.traits ?? []), forceSlowPathTrait];

    const slowSnap40 = evaluateAccountStrengthSnapshot(engine, slowCfg40);
    const slowSnap20 = evaluateAccountStrengthSnapshot(engine, slowCfg20);

    expect(slowSnap40.overallScore).toBeCloseTo(snap40.overallScore, 6);
    expect(slowSnap40.rotations[0]!.sortScore).toBeCloseTo(
      snap40.rotations[0]!.sortScore,
      6
    );
    expect(slowSnap20.overallScore).toBeCloseTo(snap20.overallScore, 6);
    expect(slowSnap20.rotations[0]!.sortScore).toBeCloseTo(
      snap20.rotations[0]!.sortScore,
      6
    );
  });
});
