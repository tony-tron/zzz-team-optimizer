import { describe, expect, it } from 'vitest';
import {
  STAT_CALIBRATIONS,
  buildCharRuntimeParams,
  calibrateStatAmount,
  compileEffectBlock,
  compileEffectBlocks,
  createTeam,
  previewEffectBlock,
} from '@/engine';
import type { Character, EffectBlock, StatEffectKey } from '@/types';

function makeChar(overrides: Partial<Character> & { id: string; name: string }): Character {
  return {
    released: true,
    rank: 'S',
    specialty: 'Attack',
    attribute: 'Wind',
    coreStat: 'CRIT Rate',
    attackType: 'Slash',
    faction: 'Test',
    assistType: 'Defensive',
    additionalAbility: { any: [{ field: 'specialty', value: 'Support' }] },
    baseStrength: 3,
    tags: [],
    synergyBonus: [],
    teamSynergy: [],
    fieldTime: 2,
    stunBuildup: 0,
    stunExtension: 0,
    anomalyBuildup: 1,
    damageBreakdown: {
      basicAttack: 1,
      dashAttack: 0,
      dodgeCounter: 0,
      assistFollowup: 0,
      specialAttack: 0,
      exSpecialAttack: 0.5,
      chainAttack: 0,
      ultimate: 0.5,
      anomalyDamage: 0,
      otherDamage: 0,
    },
    focus: {
      shield: 0,
      healing: 0,
      quickAssist: 0,
      chain: 0,
      chainEnablement: 0,
      aftershock: 0,
      exSpecial: 1,
      ultimate: 1,
      ultimateEnablement: 0,
      critRate: 0.5,
      etherVeil: 0,
      abloom: 0,
      teamSheerForce: 0,
      gashBuildup: 0,
    },
    benefits: {
      hp: 1,
      atk: 1,
      def: 1,
      resShred: 1,
      defShred: 1,
      impact: 1,
      critRate: 1,
      critDamage: 1,
      energyRegen: 1,
      sharpnessRegen: 0,
    },
    ...overrides,
  };
}

describe('Unit Calibration & Effect Compiler', () => {
  it('calibrates every StatEffectKey to the exact required unit factor', () => {
    const expectations: Array<[StatEffectKey, number, number]> = [
      ['atkPct', 20, 0.35],
      ['defPct', 20, 0.4],
      ['hpPct', 25, 0.5],
      ['flatAtk', 500, 0.5],
      ['dmgBonusPct', 35, 0.35],
      ['critRatePct', 15, 0.15],
      ['critDmgPct', 30, 0.3],
      ['defShredPct', 25, 0.25],
      ['resShredPct', 20, 0.2],
      ['sheerDmgPct', 15, 0.15],
      ['anomalyDmgPct', 50, 0.5],
      ['anomalyProficiency', 30, 0.1],
      ['anomalyBuildupPct', 20, 0.2],
      ['abloomDmgPct', 10, 0.1],
      ['stunDmgMultPct', 30, 0.3],
      ['stunRecoveryReductionPct', 10, 0.1],
      ['stunBuildupPct', 25, 0.25],
      ['decibels', 1500, 0.5],
      ['energyRegen', 0.4, 0.4],
      ['lacerationDmgPct', 25, 0.25],
      ['sharpDmgPct', 15, 0.15],
      ['flatScore', 1.25, 1.25],
    ];

    expect(Object.keys(STAT_CALIBRATIONS)).toHaveLength(22);
    for (const [key, amount, expected] of expectations) {
      expect(calibrateStatAmount(key, amount), key).toBeCloseTo(expected, 8);
    }
  });

  it('compiles flat, formula, and statEffect blocks across team, perMatchingAgent, bestMatchingAgent, and triggers', () => {
    const windAtk = buildCharRuntimeParams(
      makeChar({
        id: 'wind-atk',
        name: 'WindCarry',
        specialty: 'Attack',
        attribute: 'Wind',
      }),
      0
    );
    const armorer = buildCharRuntimeParams(
      makeChar({
        id: 'armorer',
        name: 'ArmorerFire',
        specialty: 'Armorer',
        attribute: 'Fire',
        fieldTime: 0,
        stunBuildup: 1,
        damageBreakdown: {
          basicAttack: 0.5,
          dashAttack: 0,
          dodgeCounter: 0,
          assistFollowup: 0,
          specialAttack: 0,
          exSpecialAttack: 0.5,
          chainAttack: 0,
          ultimate: 0,
          anomalyDamage: 0,
          otherDamage: 0,
        },
        benefits: {
          hp: 0,
          atk: 0,
          def: 1.5,
          resShred: 1,
          defShred: 1,
          impact: 0,
          critRate: 1,
          critDamage: 0.5,
          energyRegen: 0,
          sharpnessRegen: 0.5,
        },
      }),
      1
    );
    const stunner = buildCharRuntimeParams(
      makeChar({
        id: 'stunner',
        name: 'StunnerElec',
        specialty: 'Stun',
        attribute: 'Electric',
        fieldTime: 0,
        stunBuildup: 2,
        stunExtension: 0.5,
        damageBreakdown: {
          basicAttack: 0,
          dashAttack: 0,
          dodgeCounter: 0,
          assistFollowup: 0,
          specialAttack: 0,
          exSpecialAttack: 0,
          chainAttack: 0,
          ultimate: 0,
          anomalyDamage: 0,
          otherDamage: 0,
        },
        benefits: {
          hp: 0,
          atk: 0,
          def: 0,
          resShred: 0,
          defShred: 0,
          impact: 1,
          critRate: 0,
          critDamage: 0,
          energyRegen: 0,
          sharpnessRegen: 0,
        },
      }),
      2
    );

    const team = createTeam([windAtk, armorer, stunner]);

    // 1. Flat block
    const flatCompiled = compileEffectBlock({ type: 'flat', value: 0.75 });
    expect(flatCompiled.evaluate(team)).toBeCloseTo(0.75, 6);

    // 2. StatEffect: team scope, stunRecoveryReductionPct with stun uptime
    const stunRecBlock: EffectBlock = {
      type: 'statEffect',
      scope: 'team',
      trigger: { kind: 'uptime', source: 'stun', durationSec: 15 },
      stat: 'stunRecoveryReductionPct',
      amount: 10,
    };
    const stunRecPreview = previewEffectBlock(stunRecBlock);
    expect(stunRecPreview.compiledFormula).toBe('StunBuffUptime(15) * StunUptime * 0.1');
    expect(stunRecPreview.diagnostics).toEqual([]);
    // StunUptime = 1 + 2 + 0.5 = 3.5 -> StunBuffUptime(15) = min(1, 3.5 * 15 / 60) = 0.875
    expect(compileEffectBlock(stunRecBlock).evaluate(team)).toBeCloseTo(
      0.875 * 3.5 * 0.1,
      6
    );

    // 3. StatEffect: perMatchingAgent with Wind filter & EX Special uptime
    const windResBlock: EffectBlock = {
      type: 'statEffect',
      scope: 'perMatchingAgent',
      filter: { attributes: ['Wind'] },
      trigger: { kind: 'uptime', source: 'exSpecial', durationSec: 15 },
      stat: 'resShredPct',
      amount: 20,
    };
    const windResPreview = previewEffectBlock(windResBlock);
    expect(windResPreview.compiledFormula).toBe(
      "EXSpecialBuffUptime(15) * PerChar('wind * resShredBenefit * 0.2')"
    );
    expect(windResPreview.diagnostics).toEqual([]);
    // EXSpecialFocus = 3 -> min(1, 3 * 15 / 10) = 1; windAtk resShredBenefit = 1 -> 0.2
    expect(compileEffectBlock(windResBlock).evaluate(team)).toBeCloseTo(0.2, 6);

    // 4. StatEffect: bestMatchingAgent (MaxChar)
    const maxCritBlock: EffectBlock = {
      type: 'statEffect',
      scope: 'bestMatchingAgent',
      filter: { specialties: ['Attack', 'Armorer'] },
      stat: 'critDmgPct',
      amount: 40,
    };
    const maxPreview = previewEffectBlock(maxCritBlock);
    expect(maxPreview.compiledFormula).toBe(
      "MaxChar('(attack + armorer) * critDamageBenefit * 0.4')"
    );
    expect(compileEffectBlock(maxCritBlock).evaluate(team)).toBeCloseTo(0.4, 6);

    // 5. StatEffect: decibels & squadThreshold & squadCountTable
    const decibelBlock: EffectBlock = {
      type: 'statEffect',
      scope: 'team',
      trigger: { kind: 'squadThreshold', metric: 'defensiveAssist', op: '>=', value: 2 },
      stat: 'decibels',
      amount: 1500,
    };
    expect(previewEffectBlock(decibelBlock).compiledFormula).toBe(
      '(NumDefensiveAssist >= 2) * UltimateFocus * 0.5'
    );
    expect(compileEffectBlock(decibelBlock).evaluate(team)).toBeCloseTo(3 * 0.5, 6);

    // 5b. StatEffect: abloomDmgPct with stacked uptime & dual-source combined uptime
    const abloomStackBlock: EffectBlock = {
      type: 'statEffect',
      scope: 'team',
      trigger: { kind: 'uptime', source: 'anomaly', durationSec: 5, stacks: 3 },
      stat: 'abloomDmgPct',
      amount: 10,
    };
    expect(previewEffectBlock(abloomStackBlock).compiledFormula).toBe(
      'AnomalyBuffUptime(5) * 3 * AbloomDamage * 0.1'
    );
    expect(previewEffectBlock(abloomStackBlock).diagnostics).toEqual([]);

    const dualUptimeBlock: EffectBlock = {
      type: 'statEffect',
      scope: 'team',
      trigger: {
        kind: 'uptime',
        source: 'anomaly',
        durationSec: 10,
        additionalSources: [{ source: 'stun', durationSec: 20 }],
      },
      stat: 'anomalyDmgPct',
      amount: 30,
    };
    expect(previewEffectBlock(dualUptimeBlock).compiledFormula).toBe(
      'Min(1, AnomalyBuffUptime(10) + StunBuffUptime(20)) * TotalAnomalyDamage * 0.3'
    );
    expect(previewEffectBlock(dualUptimeBlock).diagnostics).toEqual([]);

    const tableBlock: EffectBlock = {
      type: 'statEffect',
      scope: 'team',
      trigger: { kind: 'squadCountTable', specialty: 'Attack', values: [0, 0.5, 1, 2] },
      stat: 'atkPct',
      amount: 20,
    };
    expect(compileEffectBlock(tableBlock).evaluate(team)).toBeCloseTo(0.5 * 0.35, 6);

    // 5b. StatEffect: squadTag (Tags.includes) & per-agent uptime (ultimateBuffUptime inside PerChar)
    const tagBlock: EffectBlock = {
      type: 'statEffect',
      scope: 'team',
      trigger: { kind: 'squadTag', tag: 'CounterAssist' },
      stat: 'flatScore',
      amount: 0.5,
    };
    expect(previewEffectBlock(tagBlock).compiledFormula).toBe(
      'Tags.includes("CounterAssist") * 0.5'
    );
    expect(previewEffectBlock(tagBlock).diagnostics).toEqual([]);
    expect(compileEffectBlock(tagBlock).evaluate(team)).toBeCloseTo(
      team.Tags.includes('CounterAssist') ? 0.5 : 0,
      6
    );

    const perAgentUltDmg: EffectBlock = {
      type: 'statEffect',
      scope: 'perMatchingAgent',
      trigger: { kind: 'uptime', source: 'ultimate', durationSec: 30, perAgent: true },
      stat: 'dmgBonusPct',
      amount: 30,
    };
    const perAgentUltCrit: EffectBlock = {
      type: 'statEffect',
      scope: 'perMatchingAgent',
      trigger: { kind: 'uptime', source: 'ultimate', durationSec: 30, perAgent: true },
      stat: 'critDmgPct',
      amount: 40,
    };
    expect(previewEffectBlock(perAgentUltDmg).compiledFormula).toBe(
      "PerChar('ultimateBuffUptime(30) * damageBonusBenefit * 0.3')"
    );
    expect(previewEffectBlock(perAgentUltCrit).compiledFormula).toBe(
      "PerChar('ultimateBuffUptime(30) * critDamageBenefit * 0.4')"
    );
    expect(previewEffectBlock(perAgentUltDmg).diagnostics).toEqual([]);
    expect(previewEffectBlock(perAgentUltCrit).diagnostics).toEqual([]);
    const legacyPerAgentFormula = compileEffectBlock({
      type: 'formula',
      expression:
        "PerChar('ultimateBuffUptime(30) * (damageBonusBenefit * 0.30 + critDamageBenefit * 0.40)')",
    });
    expect(
      compileEffectBlocks([perAgentUltDmg, perAgentUltCrit])(team)
    ).toBeCloseTo(legacyPerAgentFormula.evaluate(team), 10);

    // 6. Disabled blocks are skipped
    expect(
      compileEffectBlocks([
        { type: 'flat', value: 5, enabled: false },
        { type: 'flat', value: 1.5, enabled: true },
      ])(team)
    ).toBeCloseTo(1.5, 6);
  });

  it('preserves Lumiflux wildcard Buff and Nerf rules in elementMod', () => {
    const lumi = buildCharRuntimeParams(
      makeChar({
        id: 'lumi',
        name: 'Lumi',
        attribute: 'Lumiflux',
        fieldTime: 0,
        stunBuildup: 0.5,
        anomalyBuildup: 1.5,
      }),
      0
    );
    const fire = buildCharRuntimeParams(
      makeChar({
        id: 'fire',
        name: 'FireUnit',
        attribute: 'Fire',
        fieldTime: 1,
        stunBuildup: 0,
        anomalyBuildup: 1,
      }),
      1
    );
    const ice = buildCharRuntimeParams(
      makeChar({
        id: 'ice',
        name: 'IceUnit',
        attribute: 'Ice',
        fieldTime: 0,
        stunBuildup: 0,
        anomalyBuildup: 1,
      }),
      2
    );
    const team = createTeam([lumi, fire, ice]);

    // lumi _buffVal = (2 + 0.5 + 1.5) * 0.2 = 0.8
    // fire _buffVal = (2 + 0 + 1) * 0.2 = 0.6
    // ice  _buffVal = (2 + 0 + 1) * 0.2 = 0.6
    // Weak to Fire ONLY: fire matches (+0.6) AND lumi gets wildcard because teammate fire matches (+0.8) = 1.4!
    const weakOnly = compileEffectBlock({
      type: 'elementMod',
      weak: ['Fire'],
      resistant: [],
    });
    expect(weakOnly.evaluate(team)).toBeCloseTo(1.4, 6);

    // Crowded on-field Lumiflux + Fire (rawOnFieldDamage = 4 -> factor 0.75) scales _buffVal -> 0.7 + 0.5 = 1.2
    const crowdedLumi = buildCharRuntimeParams(
      makeChar({
        id: 'lumi-on',
        name: 'LumiOn',
        attribute: 'Lumiflux',
        fieldTime: 1,
        stunBuildup: 0.5,
        anomalyBuildup: 1.5,
      }),
      3
    );
    expect(weakOnly.evaluate(createTeam([crowdedLumi, fire, ice]))).toBeCloseTo(1.2, 6);

    // Resistant to Lumiflux + Fire (NOT Ice):
    // fire is resisted (-0.6). lumi is Lumiflux and matches 'lumiflux',
    // BUT ice is NOT resisted, so Lumiflux is NOT penalized!
    const partialRes = compileEffectBlock({
      type: 'elementMod',
      weak: [],
      resistant: ['Lumiflux', 'Fire'],
    });
    expect(partialRes.evaluate(team)).toBeCloseTo(-0.6, 6);

    // Resistant to Lumiflux + Fire + Ice:
    // Now BOTH teammates are resisted, so Lumiflux IS penalized too (-0.8 - 0.6 - 0.6 = -2.0)!
    const fullRes = compileEffectBlock({
      type: 'elementMod',
      weak: [],
      resistant: ['Lumiflux', 'Fire', 'Ice'],
    });
    expect(fullRes.evaluate(team)).toBeCloseTo(-2.0, 6);
  });

  it('compiles and evaluates fieldTimeDistributed scope across single on-field, double on-field, and off-field teams', () => {
    const emptyDamage = {
      basicAttack: 0,
      dashAttack: 0,
      dodgeCounter: 0,
      assistFollowup: 0,
      specialAttack: 0,
      exSpecialAttack: 0,
      chainAttack: 0,
      ultimate: 0,
      anomalyDamage: 0,
      otherDamage: 0,
    };

    const armorerOn1 = buildCharRuntimeParams(
      makeChar({
        id: 'arm-on-1',
        name: 'ArmOn1',
        specialty: 'Armorer',
        attribute: 'Fire',
        fieldTime: 2,
      }),
      0
    );
    const armorerOn2 = buildCharRuntimeParams(
      makeChar({
        id: 'arm-on-2',
        name: 'ArmOn2',
        specialty: 'Armorer',
        attribute: 'Electric',
        fieldTime: 2,
      }),
      1
    );
    const armorerOff = buildCharRuntimeParams(
      makeChar({
        id: 'arm-off',
        name: 'ArmOff',
        specialty: 'Armorer',
        attribute: 'Ice',
        fieldTime: 0,
        damageBreakdown: { ...emptyDamage, basicAttack: 1 },
      }),
      2
    );
    const support1 = buildCharRuntimeParams(
      makeChar({
        id: 'sup-1',
        name: 'Sup1',
        specialty: 'Support',
        attribute: 'Ether',
        fieldTime: 0,
        damageBreakdown: emptyDamage,
      }),
      3
    );
    const support2 = buildCharRuntimeParams(
      makeChar({
        id: 'sup-2',
        name: 'Sup2',
        specialty: 'Support',
        attribute: 'Physical',
        fieldTime: -0.5,
        damageBreakdown: emptyDamage,
      }),
      4
    );

    const sharpBlock: EffectBlock = {
      type: 'statEffect',
      scope: 'fieldTimeDistributed',
      stat: 'sharpDmgPct',
      amount: 20,
    };

    const preview = previewEffectBlock(sharpBlock);
    expect(preview.compiledFormula).toBe(
      "PerChar('sharpDamageBonusBenefit * 0.2') / Max(1, (Max(2, PerChar('(sharpDamageBonusBenefit > 0) * Max(0, fieldTime)')) / 2) * DamageCrowdingFactor)"
    );
    expect(preview.diagnostics).toEqual([]);

    const compiled = compileEffectBlock(sharpBlock);

    // 1. Single on-field Armorer (ft=2, df=2 -> sharp=3.0): divisor = Max(1, 1 * 1) = 1 -> 3.0 * 0.2 = 0.60
    expect(compiled.evaluate(createTeam([armorerOn1, support1, support2]))).toBeCloseTo(
      0.6,
      6
    );

    // 2. Double on-field Armorer (ft=2+2=4, crowded 0.75 -> sharp=4.5): divisor = Max(1, 2 * 0.75) = 1.5 -> 4.5 * 0.2 / 1.5 = 0.60 (1.0x, no double-penalty)
    expect(compiled.evaluate(createTeam([armorerOn1, armorerOn2, support1]))).toBeCloseTo(
      0.6,
      6
    );

    // 3. On-field Armorer (ft=2, sharp=3.0) + Off-field Armorer (ft=0, sharp=1.5): divisor = Max(1, 1 * 1) = 1 -> 4.5 * 0.2 = 0.90
    expect(compiled.evaluate(createTeam([armorerOn1, armorerOff, support1]))).toBeCloseTo(
      0.9,
      6
    );

    // 4. On-field Armorer (ft=2, df=2) + On-field Attack (ft=2, df=2, crowded 0.75): divisor = Max(1, 1 * 0.75) = 1 -> 2.25 * 0.2 = 0.45
    const attackOn = buildCharRuntimeParams(
      makeChar({
        id: 'atk-on',
        name: 'AtkOn',
        specialty: 'Attack',
        attribute: 'Ice',
        fieldTime: 2,
      }),
      5
    );
    expect(compiled.evaluate(createTeam([armorerOn1, attackOn, support1]))).toBeCloseTo(
      0.45,
      6
    );

    // 5. Non-damage stat (stunBuildupPct, crowdedByDamage = false): does NOT multiply divisor by DamageCrowdingFactor
    const stunBlock: EffectBlock = {
      type: 'statEffect',
      scope: 'fieldTimeDistributed',
      stat: 'stunBuildupPct',
      amount: 20,
    };
    const stunPreview = previewEffectBlock(stunBlock);
    expect(stunPreview.compiledFormula).toBe(
      "PerChar('stunBuildup * 0.2') / (Max(2, PerChar('(stunBuildup > 0) * Max(0, fieldTime)')) / 2)"
    );
    expect(stunPreview.diagnostics).toEqual([]);

    const stunner1 = buildCharRuntimeParams(
      makeChar({
        id: 'stun-1',
        name: 'Stun1',
        specialty: 'Stun',
        fieldTime: 2,
        stunBuildup: 1,
        damageBreakdown: { ...emptyDamage, basicAttack: 1 },
      }),
      6
    );
    const stunner2 = buildCharRuntimeParams(
      makeChar({
        id: 'stun-2',
        name: 'Stun2',
        specialty: 'Stun',
        fieldTime: 2,
        stunBuildup: 1,
        damageBreakdown: { ...emptyDamage, basicAttack: 1 },
      }),
      7
    );
    // rawOnFieldDamage = 1 + 1 + 2 = 4 (crowding=0.75), but stunBuildup is NOT crowded -> (1 + 1) * 0.2 / (4 / 2) = 0.20
    expect(
      compileEffectBlock(stunBlock).evaluate(createTeam([stunner1, stunner2, attackOn]))
    ).toBeCloseTo(0.2, 6);
  });
});
