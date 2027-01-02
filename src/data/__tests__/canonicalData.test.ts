import { describe, expect, it } from 'vitest';
import {
  CANONICAL_CHANGELOG,
  CANONICAL_CHARACTERS,
  CANONICAL_EVENTS,
  CANONICAL_ROTATIONS,
  CANONICAL_SAMPLE_BUFFS,
  CHARACTERS_BY_ID,
  DEFAULT_TIER_LIST_PARAMS,
  LATEST_DATA_VERSION,
  getActiveLimitedEvents,
} from '@/data';
import {
  buildCharRuntimeParams,
  compileEffectBlocks,
  computeTeamScoreBreakdown,
  createFormulaCacheContext,
  createOptimizerEngine,
} from '@/engine';
import { validateCharacterSchema } from '@/schema';
import {
  ASSIST_TYPES,
  ATTRIBUTES,
  SPECIALTIES,
  getDerivedDamageFocus,
  getEffectiveDamageBonusBenefit,
  isCharacterOnBanner,
  type EffectBlock,
} from '@/types';

function collectFormulaExpressions(): Array<{ source: string; expression: string }> {
  const formulas: Array<{ source: string; expression: string }> = [];

  const pushBlocks = (source: string, blocks: EffectBlock[]) => {
    for (const block of blocks) {
      if (block.type === 'formula') {
        formulas.push({ source, expression: block.expression });
      }
    }
  };

  for (const char of CANONICAL_CHARACTERS) {
    pushBlocks(`character:${char.id}:synergyBonus`, char.synergyBonus);
    pushBlocks(`character:${char.id}:teamSynergy`, char.teamSynergy);
  }

  for (const rotation of CANONICAL_ROTATIONS.rotations) {
    for (const slot of rotation.slots) {
      pushBlocks(`rotation:${rotation.id}:${slot.id}`, slot.effects);
    }
    for (const opt of rotation.buffOptions ?? []) {
      pushBlocks(`rotation:${rotation.id}:option:${opt.id}`, opt.effects);
    }
  }

  for (const buff of CANONICAL_SAMPLE_BUFFS.buffs) {
    pushBlocks(`sampleBuff:${buff.id}`, buff.effects);
  }

  return formulas;
}

describe('Canonical Characters Data', () => {
  it('loads all 65 characters with unique kebab-case IDs and valid enums', () => {
    expect(CANONICAL_CHARACTERS).toHaveLength(65);
    expect(CHARACTERS_BY_ID.size).toBe(65);

    const seenIds = new Set<string>();
    for (const char of CANONICAL_CHARACTERS) {
      expect(char.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(seenIds.has(char.id)).toBe(false);
      seenIds.add(char.id);

      expect(char.name.length).toBeGreaterThan(0);
      expect(char.name).not.toMatch(/\(TBD\)$/);
      expect(ATTRIBUTES).toContain(char.attribute);
      expect(SPECIALTIES).toContain(char.specialty);
      expect(ASSIST_TYPES).toContain(char.assistType);

      expect(Number.isInteger(Math.round(char.baseStrength * 4))).toBe(true);
      expect(char.baseStrength * 4).toBeCloseTo(Math.round(char.baseStrength * 4), 6);
      expect(char.fieldTime).toBeLessThanOrEqual(2.0);
      expect(char.additionalAbility.any.length).toBeGreaterThan(0);
      expect(char.investmentModifiers).toBeDefined();
      expect(validateCharacterSchema(char), char.id).toEqual([]);
    }

    expect(CHARACTERS_BY_ID.get('phoenix')?.attackType).toBe('Slash');
  });

  it('assigns exact data-driven traits to special mechanic agents', () => {
    expect(CHARACTERS_BY_ID.get('miyabi')?.traits).toEqual({
      anomalySubtype: 'frost',
    });
    expect(CHARACTERS_BY_ID.get('ye-shunguang')?.traits).toEqual({
      anomalySubtype: 'honedEdge',
      ignoreStunWindowForMultiplier: true,
    });
    expect(CHARACTERS_BY_ID.get('yixuan')?.traits).toEqual({
      anomalySubtype: 'auricInk',
    });
    expect(CHARACTERS_BY_ID.get('sunbringer')?.traits).toEqual({
      anomalySubtype: 'genesisFlare',
    });
    expect(CHARACTERS_BY_ID.get('sunna')?.traits).toEqual({
      dynamicAttributeMode: 'sunna',
    });
    expect(CHARACTERS_BY_ID.get('yuzuha')?.traits).toEqual({
      dynamicAttributeMode: 'yuzuha',
    });
    expect(CHARACTERS_BY_ID.get('remielle')?.traits).toEqual({
      forceLeadSlot: true,
    });
  });

  it('parses Extra Character Synergy predicates cleanly for all 5 agents', () => {
    const expectedIds = [
      'seth',
      'soldier-0-anby',
      'hugo',
      'seed',
      'cissia',
    ];
    for (const id of expectedIds) {
      const char = CHARACTERS_BY_ID.get(id);
      expect(char?.extraSynergy).toBeDefined();
      expect(char?.extraSynergy?.bonuses).toHaveLength(2);
    }

    expect(CHARACTERS_BY_ID.get('seed')?.extraSynergy).toEqual({
      condition: {
        kind: 'and',
        predicates: [
          { kind: 'fieldEquals', field: 'specialty', value: 'Attack' },
          {
            kind: 'numericCompare',
            field: 'benefits.energyRegen',
            op: '>=',
            value: 0.5,
          },
        ],
      },
      bonuses: [0.5, 0],
    });
  });

  it('derives damageFocus from damageBreakdown and preserves custom benefits.damageBonus overrides', () => {
    const pyrois = CHARACTERS_BY_ID.get('pyrois');
    expect(pyrois).toBeDefined();
    expect(getDerivedDamageFocus(pyrois!.damageBreakdown)).toBeCloseTo(2, 6);
    expect(pyrois!.benefits.damageBonus).toBeUndefined();
    expect(getEffectiveDamageBonusBenefit(pyrois!)).toBeCloseTo(2, 6);
    expect(
      getEffectiveDamageBonusBenefit({
        ...pyrois!,
        benefits: { ...pyrois!.benefits, damageBonus: 1 },
      })
    ).toBe(1);

    const billy = CHARACTERS_BY_ID.get('billy');
    expect(billy).toBeDefined();
    expect(billy!.benefits.damageBonus).toBeUndefined();
    expect(getDerivedDamageFocus(billy!.damageBreakdown)).toBeCloseTo(2, 6);
    expect(getEffectiveDamageBonusBenefit(billy!)).toBeCloseTo(2, 6);
  });
});

describe('Rotations, Sample Buffs & Formula Hygiene', () => {
  it('loads active Shiyu F4, Shiyu F5, Deadly Assault, Threshold Simulation, and Annihilation Simulacrum presets', () => {
    const active = CANONICAL_ROTATIONS.rotations.filter((r) => r.active);
    const coreActive = active.filter(
      (r) =>
        r.mode === 'shiyu-frontier-4' ||
        r.mode === 'shiyu-frontier-5' ||
        r.mode === 'deadly-assault'
    );
    expect(coreActive.map((r) => `${r.mode}:${r.subMode ?? 'default'}`)).toEqual([
      'shiyu-frontier-4:default',
      'shiyu-frontier-5:default',
      'deadly-assault:trial',
      'deadly-assault:adversity',
    ]);

    const tsEasy = active.filter(
      (r) => r.mode === 'threshold-simulation' && r.subMode === 'easy'
    );
    const tsHard = active.filter(
      (r) => r.mode === 'threshold-simulation' && r.subMode === 'hard'
    );
    expect(tsEasy).toHaveLength(4);
    expect(tsHard).toHaveLength(4);

    const asStd = active.find(
      (r) => r.mode === 'annihilation-simulacrum' && r.subMode === 'standard'
    );
    const asExt = active.find(
      (r) => r.mode === 'annihilation-simulacrum' && r.subMode === 'extreme'
    );
    expect(asStd?.slots).toHaveLength(3);
    expect(asStd?.allowAgentReuseAcrossSlots).toBe(true);
    expect(asStd?.trialInvestmentMode).toBe('m0w1');
    expect(asExt?.allowedCharacterIds).toHaveLength(12);
    expect(asExt?.trialAgentBuffs?.length).toBeGreaterThan(0);

    const f4 = coreActive.find((r) => r.mode === 'shiyu-frontier-4');
    const f5 = coreActive.find((r) => r.mode === 'shiyu-frontier-5');
    const daTrial = coreActive.find(
      (r) => r.mode === 'deadly-assault' && r.subMode === 'trial'
    );
    const daAdv = coreActive.find(
      (r) => r.mode === 'deadly-assault' && r.subMode === 'adversity'
    );

    expect(f4?.slots).toHaveLength(2);
    expect(f5?.slots).toHaveLength(3);
    expect(daTrial?.slots).toHaveLength(3);
    expect(daTrial?.buffOptions).toHaveLength(3);
    expect(daAdv?.id).toBe('deadly-assault-adversity');
    expect(daAdv?.slots).toHaveLength(1);
    expect(daAdv?.slots[0]?.name).toBe('Integrated: Stagnant Aberrant');
    expect(daAdv?.buffOptions).toHaveLength(3);
  });

  it('loads all 154 Sample Buffs with unique IDs and valid categories', () => {
    expect(CANONICAL_SAMPLE_BUFFS.buffs).toHaveLength(154);
    const ids = new Set(CANONICAL_SAMPLE_BUFFS.buffs.map((b) => b.id));
    expect(ids.size).toBe(154);
    for (const buff of CANONICAL_SAMPLE_BUFFS.buffs) {
      expect(['stageBuff', 'bossMechanic']).toContain(buff.category);
      expect(buff.effects.length).toBeGreaterThan(0);
    }
  });

  it('loads changelog history starting at v4.4.3 with default Tier List params', () => {
    expect(LATEST_DATA_VERSION).toBe('4.4.3');
    expect(CANONICAL_CHANGELOG.entries).toHaveLength(74);
    expect(CANONICAL_CHANGELOG.entries[0]?.version).toBe('4.4.3');
    expect(DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold).toBe(12);
    expect(DEFAULT_TIER_LIST_PARAMS.metaAutoTopPercent).toBe(0.01);
    expect(DEFAULT_TIER_LIST_PARAMS.topTeamAggregation).toBe('mean');
    expect(DEFAULT_TIER_LIST_PARAMS.metaFlexibilityCurve).toBe('sqrt');
    expect(DEFAULT_TIER_LIST_PARAMS.breakpoints).toHaveLength(7);
  });

  it('marks only featured S-Rank agents with onBanner: true', () => {
    const onBannerChars = CANONICAL_CHARACTERS.filter((c) => c.onBanner === true);
    expect(onBannerChars.map((c) => c.id)).toEqual([
      'alice',
      'sunbringer',
      'robin',
      'kafka',
    ]);
    for (const char of onBannerChars) {
      expect(char.rank).toBe('S');
      expect(char.released).toBe(true);
    }
    expect(CHARACTERS_BY_ID.get('kafka')?.released).toBe(true);
    expect(CHARACTERS_BY_ID.get('alice')?.bannerEndDate).toBe('2027-01-12');
    expect(CHARACTERS_BY_ID.get('sunbringer')?.bannerEndDate).toBe('2027-01-12');
    expect(CHARACTERS_BY_ID.get('robin')?.bannerEndDate).toBe('2027-01-12');
    expect(CHARACTERS_BY_ID.get('kafka')?.bannerEndDate).toBe('2027-01-21');

    expect(
      CANONICAL_CHARACTERS.filter((c) => isCharacterOnBanner(c, '2027-01-01')).map(
        (c) => c.id
      )
    ).toEqual(['alice', 'sunbringer', 'robin', 'kafka']);
    expect(
      CANONICAL_CHARACTERS.filter((c) => isCharacterOnBanner(c, '2027-01-12')).map(
        (c) => c.id
      )
    ).toEqual(['alice', 'sunbringer', 'robin', 'kafka']);
    expect(
      CANONICAL_CHARACTERS.filter((c) => isCharacterOnBanner(c, '2027-01-13')).map(
        (c) => c.id
      )
    ).toEqual(['kafka']);
    expect(
      CANONICAL_CHARACTERS.filter((c) => isCharacterOnBanner(c, '2027-01-21')).map(
        (c) => c.id
      )
    ).toEqual(['kafka']);
    expect(
      CANONICAL_CHARACTERS.filter((c) => isCharacterOnBanner(c, '2027-01-22')).map(
        (c) => c.id
      )
    ).toEqual([]);
  });

  it('assigns valid S/A rank, investmentModifiers, W2-W5 overclock phases, Trigger M0W0 balance, and Pyrois free M6W5 baseline across all 65 canonical characters', () => {
    const aRanks = CANONICAL_CHARACTERS.filter((c) => c.rank === 'A');
    const sRanks = CANONICAL_CHARACTERS.filter((c) => c.rank === 'S');
    expect(aRanks).toHaveLength(13);
    expect(sRanks).toHaveLength(CANONICAL_CHARACTERS.length - 13);
    expect(CANONICAL_CHARACTERS.every((c) => Boolean(c.investmentModifiers))).toBe(true);
    for (const char of CANONICAL_CHARACTERS) {
      expect(
        typeof char.investmentModifiers?.sigWEngineName === 'string' &&
          char.investmentModifiers.sigWEngineName.trim().length > 0,
        `${char.id} missing investmentModifiers.sigWEngineName`
      ).toBe(true);
      const phases = char.investmentModifiers?.wEnginePhases;
      expect(phases, `${char.id} missing investmentModifiers.wEnginePhases`).toBeDefined();
      for (const p of [2, 3, 4, 5] as const) {
        const entry = phases?.[p];
        expect(entry, `${char.id} missing wEnginePhases[${p}]`).toBeDefined();
        const mod = Array.isArray(entry) ? { effects: entry } : entry!;
        expect(mod.tagsToAdd ?? [], `${char.id} wEnginePhases[${p}] should not inject tagsToAdd`).toEqual([]);
        const hasPassiveContent =
          (mod.effects?.length ?? 0) > 0 ||
          (typeof mod.baseStrengthDelta === 'number' && mod.baseStrengthDelta > 0);
        expect(hasPassiveContent, `${char.id} wEnginePhases[${p}] has no passive modifier`).toBe(true);
      }
    }

    const trigger = CHARACTERS_BY_ID.get('trigger');
    expect(trigger?.baseStrength).toBe(1);
    expect(trigger?.synergyBonus).toEqual([{ type: 'flat', value: 0.75 }]);

    const pyrois = CHARACTERS_BY_ID.get('pyrois');
    expect(pyrois?.investmentModifiers?.baselineInvestment).toEqual({
      mindscape: 6,
      wEnginePhase: 5,
      hasSigWEngine: true,
    });

    for (const stdId of [
      'lycaon',
      'nekomata',
      'rina',
      'koleda',
      'grace',
      'soldier-11',
    ]) {
      const stdChar = CHARACTERS_BY_ID.get(stdId);
      expect(
        stdChar?.investmentModifiers?.baselineInvestment,
        `${stdId} should have M2W1 baselineInvestment`
      ).toEqual({
        mindscape: 2,
        wEnginePhase: 1,
        hasSigWEngine: true,
      });
    }

    const rina = CHARACTERS_BY_ID.get('rina')!;
    const rinaSig = Array.isArray(rina.investmentModifiers?.sigWEngine)
      ? rina.investmentModifiers.sigWEngine
      : rina.investmentModifiers?.sigWEngine?.effects ?? [];
    expect(rinaSig).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ stat: 'defShredPct', amount: 4 }),
        expect.objectContaining({ stat: 'dmgBonusPct', amount: 3 }),
        expect.objectContaining({ stat: 'energyRegen', amount: 0.05 }),
      ])
    );
    const rinaM4Mod = rina.investmentModifiers?.mindscapes?.[4];
    const rinaM4Effects = Array.isArray(rinaM4Mod)
      ? rinaM4Mod
      : rinaM4Mod?.effects ?? [];
    expect(rinaM4Effects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ stat: 'energyRegen', amount: 0.15 }),
      ])
    );

    // Awakened Potential (P1-P6) coverage: exact 13 live Potential Vision agents through v3.4
    const expectedPotentialAgentIds = new Set([
      'ellen',
      'soldier-0-anby',
      'burnice',
      'grace',
      'soldier-11',
      'harumasa',
      'lycaon',
      'rina',
      'jane-doe',
      'nekomata',
      'koleda',
      'ju-fufu',
      'vivian',
    ]);
    const actualPotentialAgents = CANONICAL_CHARACTERS.filter(
      (c) => c.investmentModifiers?.potentials !== undefined
    );
    expect(actualPotentialAgents).toHaveLength(13);
    expect(new Set(actualPotentialAgents.map((c) => c.id))).toEqual(
      expectedPotentialAgentIds
    );
    for (const char of actualPotentialAgents) {
      const potKeys = Object.keys(char.investmentModifiers!.potentials!)
        .map(Number)
        .sort((a, b) => a - b);
      expect(potKeys, `${char.id} potentials keys`).toEqual([1, 2, 3, 4, 5, 6]);
    }
  });

  it('contains zero legacy JS workarounds, unparenthesized precedence traps, or wrong-scope identifiers', () => {
    const formulas = collectFormulaExpressions();
    expect(formulas.length).toBeGreaterThan(100);

    for (const { source, expression } of formulas) {
      expect(expression, `${source}: arrow function`).not.toContain('=>');
      expect(expression, `${source}: unmigrated Buff()`).not.toMatch(/\bBuff\(/);
      expect(expression, `${source}: unmigrated Nerf()`).not.toMatch(/\bNerf\(/);
      expect(expression, `${source}: unnormalized Math.*`).not.toMatch(/\bMath\./);
      expect(expression, `${source}: leading operator`).not.toMatch(/^\s*[+*/]/);

      if (expression.includes('PerChar(')) {
        expect(expression, `${source}: wrong-scope attackBenefit`).not.toContain(
          'attackBenefit'
        );
      }

      if (/NumDefensiveAssist\s*>=\s*2/.test(expression)) {
        expect(expression, `${source}: unparenthesized NumDefensiveAssist >= 2`).toMatch(
          /\(\s*NumDefensiveAssist\s*>=\s*2\s*\)/
        );
      }
    }
  });

  it('validates canonical buildEase metadata and preserves strict W0..W5 monotonicity on recalibrated S-Ranks', () => {
    let highCount = 0;
    let moderateCount = 0;
    for (const char of CANONICAL_CHARACTERS) {
      const sig = char.investmentModifiers?.sigWEngine;
      if (!sig || Array.isArray(sig)) continue;
      if (sig.buildEase !== undefined) {
        expect(['high', 'moderate'], `${char.id} invalid buildEase`).toContain(
          sig.buildEase
        );
        expect(
          typeof sig.buildEaseNote === 'string' && sig.buildEaseNote.trim().length > 0,
          `${char.id} missing buildEaseNote`
        ).toBe(true);
        if (sig.buildEase === 'high') highCount++;
        if (sig.buildEase === 'moderate') moderateCount++;
      }
    }
    expect(highCount).toBe(15);
    expect(moderateCount).toBe(9);

    const engine = createOptimizerEngine();
    engine.init(
      CANONICAL_CHARACTERS,
      CANONICAL_CHARACTERS.map((c) => c.id),
      [],
      12,
      { applyInvestments: false }
    );
    const recalibratedIds = [
      'norma',
      'dialyn',
      'ju-fufu',
      'roxy',
      'cissia',
      'yuzuha',
      'promeia',
      'nangong',
      'lucia',
      'orphie-and-magus',
    ];
    for (const id of recalibratedIds) {
      const topTeam = engine.queryTeams({
        includeCharacterIds: [id],
        onlyIncludeBuilt: false,
        onlyIncludeReleased: false,
        offset: 0,
        limit: 1,
      }).teams[0]!;
      const trio = topTeam.characterIds.map(
        (cid) => CHARACTERS_BY_ID.get(cid)!
      ) as [
        (typeof CANONICAL_CHARACTERS)[number],
        (typeof CANONICAL_CHARACTERS)[number],
        (typeof CANONICAL_CHARACTERS)[number],
      ];
      const scores: number[] = [];
      for (const phase of [0, 1, 2, 3, 4, 5] as const) {
        const params = trio.map((ch, idx) =>
          buildCharRuntimeParams(ch, idx, {
            investment:
              ch.id === id
                ? { mindscape: 0, wEnginePhase: phase, hasSigWEngine: phase >= 1 }
                : undefined,
            applyInvestments: true,
          })
        ) as [
          ReturnType<typeof buildCharRuntimeParams>,
          ReturnType<typeof buildCharRuntimeParams>,
          ReturnType<typeof buildCharRuntimeParams>,
        ];
        const res = computeTeamScoreBreakdown(params, [], {
          cacheCtx: createFormulaCacheContext(),
          rosterSize: 3,
        });
        scores.push(res.totalStrength);
      }
      for (let w = 1; w <= 5; w++) {
        expect(
          scores[w]!,
          `${id} expected W${w} (${scores[w]}) > W${w - 1} (${scores[w - 1]})`
        ).toBeGreaterThan(scores[w - 1]!);
      }
    }
  });

  it('loads CANONICAL_EVENTS with Opening Act: Enter the Knight stages and compiles all stage effects', () => {
    expect(CANONICAL_EVENTS.events.length).toBeGreaterThanOrEqual(1);
    const openingAct = CANONICAL_EVENTS.events.find(
      (e) => e.slug === 'opening-act-enter-the-knight'
    )!;
    expect(openingAct).toBeDefined();
    expect(openingAct.stages).toHaveLength(12);
    expect(new Set(openingAct.stages.map((s) => s.actIndex))).toEqual(
      new Set([1, 2, 3, 4])
    );
    expect(
      getActiveLimitedEvents(CANONICAL_EVENTS.events, '2026-12-31').map(
        (e) => e.slug
      )
    ).toContain('opening-act-enter-the-knight');
    expect(
      getActiveLimitedEvents(CANONICAL_EVENTS.events, '2027-02-01')
    ).toEqual([]);

    const engine = createOptimizerEngine();
    engine.init(
      CANONICAL_CHARACTERS,
      CANONICAL_CHARACTERS.map((c) => c.id)
    );
    const sampleTeam = engine.buildTeamInstance(0);
    for (const stage of openingAct.stages) {
      for (const slot of stage.slots) {
        const evalFn = compileEffectBlocks(slot.effects);
        expect(Number.isFinite(evalFn(sampleTeam)), `${stage.id}:${slot.id}`).toBe(
          true
        );
      }
    }
  });
});
