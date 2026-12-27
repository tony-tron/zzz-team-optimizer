import { describe, expect, it } from 'vitest';
import {
  STAT_CALIBRATIONS,
  buildCharRuntimeParams,
  calibrateStatAmount,
  compileEffectBlock,
  compileEffectBlocks,
  compileEndgameStageSlotEvaluator,
  computeBossStunProfileDeltas,
  computeEndgameStageBreakdown,
  createFormulaCacheContext,
  createTeam,
  previewEffectBlock,
  tryCompileDirectTripleBlockList,
} from '@/engine';
import type {
  Character,
  EffectBlock,
  EndgameStageSlot,
  StatEffectKey,
} from '@/types';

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
      ['flatDazePct', 15, 0.015],
      ['decibels', 1500, 0.5],
      ['energyRegen', 0.4, 0.4],
      ['lacerationDmgPct', 25, 0.25],
      ['sharpDmgPct', 15, 0.15],
      ['flatScore', 1.25, 1.25],
    ];

    expect(Object.keys(STAT_CALIBRATIONS)).toHaveLength(23);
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

  it('field-time distributes on-field stunBuildup and anomalyBuildup in Buff/Nerf while keeping damageFocus on DamageCrowdingFactor and off-field unscaled', () => {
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
    const oneDamage = { ...emptyDamage, basicAttack: 1 };

    const fireCarry = buildCharRuntimeParams(
      makeChar({
        id: 'ftd-fire-carry',
        name: 'FireCarry',
        attribute: 'Fire',
        fieldTime: 2,
        stunBuildup: 0,
        anomalyBuildup: 1,
      }),
      0
    );
    const elecCarry = buildCharRuntimeParams(
      makeChar({
        id: 'ftd-elec-carry',
        name: 'ElecCarry',
        attribute: 'Electric',
        fieldTime: 2,
        stunBuildup: 0,
        anomalyBuildup: 1,
      }),
      1
    );
    const offSup = buildCharRuntimeParams(
      makeChar({
        id: 'ftd-off-sup',
        name: 'OffSup',
        attribute: 'Ether',
        specialty: 'Support',
        fieldTime: 0,
        stunBuildup: 0,
        anomalyBuildup: 1,
        damageBreakdown: emptyDamage,
      }),
      2
    );
    const nonMatchStun = buildCharRuntimeParams(
      makeChar({
        id: 'ftd-wind-stun',
        name: 'WindStun',
        attribute: 'Wind',
        specialty: 'Stun',
        fieldTime: 1,
        stunBuildup: 1,
        anomalyBuildup: 1,
        damageBreakdown: oneDamage,
      }),
      3
    );
    const fireStunner1 = buildCharRuntimeParams(
      makeChar({
        id: 'ftd-fire-stun-1',
        name: 'FireStun1',
        attribute: 'Fire',
        specialty: 'Stun',
        fieldTime: 1.5,
        stunBuildup: 1.5,
        anomalyBuildup: 1,
        damageBreakdown: emptyDamage,
      }),
      4
    );
    const fireStunner2 = buildCharRuntimeParams(
      makeChar({
        id: 'ftd-fire-stun-2',
        name: 'FireStun2',
        attribute: 'Fire',
        specialty: 'Stun',
        fieldTime: 1.5,
        stunBuildup: 2,
        anomalyBuildup: 1,
        damageBreakdown: emptyDamage,
      }),
      5
    );
    const fireOff = buildCharRuntimeParams(
      makeChar({
        id: 'ftd-fire-off',
        name: 'FireOff',
        attribute: 'Fire',
        specialty: 'Stun',
        fieldTime: 0,
        stunBuildup: 1.75,
        anomalyBuildup: 2,
        damageBreakdown: oneDamage,
      }),
      6
    );
    const lumiOn = buildCharRuntimeParams(
      makeChar({
        id: 'ftd-lumi-on',
        name: 'LumiOn',
        attribute: 'Lumiflux',
        fieldTime: 2,
        stunBuildup: 0.5,
        anomalyBuildup: 1.5,
      }),
      7
    );
    const iceOn = buildCharRuntimeParams(
      makeChar({
        id: 'ftd-ice-on',
        name: 'IceOn',
        attribute: 'Ice',
        specialty: 'Stun',
        fieldTime: 1,
        stunBuildup: 1,
        anomalyBuildup: 1,
        damageBreakdown: emptyDamage,
      }),
      8
    );

    // 1. Double on-field competing carries (ft=2+2=4, DCF=0.75):
    //    dmg = 1.5 + 1.5 = 3.0, anomEff = (1 + 1) * 2 / 4 = 1.0
    const dualCarryTeam = createTeam([fireCarry, elecCarry, offSup]);
    const soloCarryTeam = createTeam([fireCarry, nonMatchStun, offSup]);
    expect(dualCarryTeam.Buff('fire, electric')).toBeCloseTo(0.8, 6);
    expect(soloCarryTeam.Buff('fire, electric')).toBeCloseTo(0.6, 6);
    expect(dualCarryTeam.Nerf('fire, electric', 20)).toBeCloseTo(-0.8, 6);
    expect(dualCarryTeam.Nerf('fire, electric', 40)).toBeCloseTo(-1.4, 6);

    // 2. Independent stunBuildup vs anomalyBuildup field-time budgets
    const carryPlusStunner = createTeam([fireCarry, fireStunner1, offSup]);
    expect(carryPlusStunner.Buff('fire')).toBeCloseTo(
      0.2 * (2 + 1.5 + (2 * 2) / 3.5),
      6
    );
    const dualStunner = createTeam([fireStunner1, fireStunner2, offSup]);
    expect(dualStunner.Buff('fire')).toBeCloseTo(
      0.2 * ((3.5 * 2) / 3 + (2 * 2) / 3),
      6
    );

    // 3. Off-field preservation & monotonicity
    const mixedOffTeam = createTeam([fireOff, fireCarry, elecCarry]);
    expect(mixedOffTeam.Buff('fire')).toBeCloseTo(1.45, 6);
    expect(mixedOffTeam.Buff('fire, electric')).toBeCloseTo(1.75, 6);
    expect(mixedOffTeam.Buff('fire, electric')).toBeGreaterThan(
      mixedOffTeam.Buff('fire')
    );

    // 4. Lumiflux wildcard + FTD interaction (Buff, Nerf 20%, Nerf 40%)
    const lumiTeam = createTeam([lumiOn, fireCarry, iceOn]);
    expect(lumiTeam.Buff('fire')).toBeCloseTo(0.95, 6);
    expect(lumiTeam.Nerf('lumiflux, fire', 20)).toBeCloseTo(-0.5, 6);
    expect(lumiTeam.Nerf('lumiflux, fire, ice', 20)).toBeCloseTo(-1.08, 6);
    expect(lumiTeam.Nerf('lumiflux, fire, ice', 40)).toBeCloseTo(-1.68, 6);

    // 5. Exact parity between tryCompileDirectTripleBlockList and compileEffectBlock
    const blocks: EffectBlock[] = [
      { type: 'elementMod', weak: ['Fire', 'Electric'], resistant: [] },
      {
        type: 'elementMod',
        weak: ['Fire'],
        resistant: ['Lumiflux', 'Fire', 'Ice'],
        resistantDmgPct: 20,
      },
      {
        type: 'elementMod',
        weak: ['Fire', 'Electric'],
        resistant: ['Lumiflux', 'Fire', 'Ice'],
        resistantDmgPct: 40,
      },
      {
        type: 'elementMod',
        weak: ['Fire'],
        resistant: ['Fire', 'Electric'],
        resistantDmgPct: 40,
      },
    ];
    const trios = [
      [fireCarry, elecCarry, offSup],
      [fireCarry, nonMatchStun, offSup],
      [fireCarry, fireStunner1, offSup],
      [fireStunner1, fireStunner2, offSup],
      [fireOff, fireCarry, elecCarry],
      [lumiOn, fireCarry, iceOn],
    ] as const;
    const cacheCtx = createFormulaCacheContext();
    for (const weight of [0.2, 0.3]) {
      for (const block of blocks) {
        const directFn = tryCompileDirectTripleBlockList([block]);
        expect(directFn).not.toBeNull();
        const compiled = compileEffectBlock(block);
        for (const trio of trios) {
          const team = createTeam(trio, cacheCtx, 9, {
            elementalModWeight: weight,
          });
          const rawOnField =
            trio[0].onFieldDamage +
            trio[1].onFieldDamage +
            trio[2].onFieldDamage;
          const cf = rawOnField > 3 ? 3 / rawOnField : 1;
          const f0 = cf < 1 && trio[0].onFieldDamage > 0 ? cf : 1;
          const f1 = cf < 1 && trio[1].onFieldDamage > 0 ? cf : 1;
          const f2 = cf < 1 && trio[2].onFieldDamage > 0 ? cf : 1;
          expect(
            directFn!(trio[0], trio[1], trio[2], f0, f1, f2, cf, weight)
          ).toBeCloseTo(compiled.evaluate(team), 10);
        }
      }
    }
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

  it('distinguishes 20% vs 40% DMG RES in Nerf and elementMod while keeping Daze/Anomaly RES at 20%', () => {
    const baseDmg = {
      basicAttack: 1,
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
    const zeroDmg = { ...baseDmg, basicAttack: 0 };
    const baseBenefits = {
      hp: 0,
      atk: 0,
      def: 0,
      resShred: 0,
      defShred: 0,
      impact: 0,
      critRate: 0,
      critDamage: 0,
      energyRegen: 0,
      sharpnessRegen: 0,
    };

    const iceCarry = buildCharRuntimeParams(
      makeChar({
        id: 'ice-carry',
        name: 'IceCarry',
        attribute: 'Ice',
        specialty: 'Attack',
        fieldTime: 2,
        stunBuildup: 0.5,
        anomalyBuildup: 1,
        damageBreakdown: baseDmg,
        benefits: baseBenefits,
      }),
      0
    );
    const iceStunOnly = buildCharRuntimeParams(
      makeChar({
        id: 'ice-stun-only',
        name: 'IceStunOnly',
        attribute: 'Ice',
        specialty: 'Stun',
        fieldTime: 1,
        stunBuildup: 2,
        anomalyBuildup: 1,
        damageBreakdown: zeroDmg,
        benefits: baseBenefits,
      }),
      1
    );
    const fireSupport = buildCharRuntimeParams(
      makeChar({
        id: 'fire-sup',
        name: 'FireSup',
        attribute: 'Fire',
        specialty: 'Support',
        fieldTime: 0,
        damageBreakdown: zeroDmg,
        benefits: baseBenefits,
      }),
      2
    );
    const physSupport = buildCharRuntimeParams(
      makeChar({
        id: 'phys-sup',
        name: 'PhysSup',
        attribute: 'Physical',
        specialty: 'Support',
        fieldTime: 0,
        damageBreakdown: zeroDmg,
        benefits: baseBenefits,
      }),
      3
    );

    const dmgTeam = createTeam([iceCarry, fireSupport, physSupport]);
    const nerf20 = dmgTeam.Nerf('ice', 20);
    const nerf40 = dmgTeam.Nerf('ice', 40);
    expect(nerf20).toBeLessThan(0);
    expect(nerf40).toBeLessThan(nerf20);
    expect(dmgTeam.Nerf('ice')).toBeCloseTo(nerf20, 8);

    // Zero damage / pure Daze+Anomaly Ice unit keeps identical 20% Daze & Anomaly RES at 20% and 40% DMG tiers
    const dazeOnlyTeam = createTeam([iceStunOnly, fireSupport, physSupport]);
    expect(dazeOnlyTeam.Nerf('ice', 40)).toBeCloseTo(
      dazeOnlyTeam.Nerf('ice', 20),
      8
    );

    const elem40: EffectBlock = {
      type: 'elementMod',
      weak: ['Fire'],
      resistant: ['Ice'],
      resistantDmgPct: 40,
    };
    const elem20: EffectBlock = {
      type: 'elementMod',
      weak: ['Fire'],
      resistant: ['Ice'],
      resistantDmgPct: 20,
    };
    expect(previewEffectBlock(elem40).compiledFormula).toBe(
      "Buff('fire') + Nerf('ice', 40)"
    );
    expect(previewEffectBlock(elem20).compiledFormula).toBe(
      "Buff('fire') + Nerf('ice')"
    );
    expect(compileEffectBlock(elem40).evaluate(dmgTeam)).toBeCloseTo(
      dmgTeam.Buff('fire') + nerf40,
      8
    );
    expect(compileEffectBlock(elem20).evaluate(dmgTeam)).toBeCloseTo(
      dmgTeam.Buff('fire') + nerf20,
      8
    );
  });

  it('models separated StunBuildup/StunExtension boss stun profiles and stunWindow.windowDurationSec', () => {
    const d12m150 = computeBossStunProfileDeltas(12, 150);
    expect(d12m150.buildupDelta).toBeCloseTo(0, 8);
    expect(d12m150.extDelta).toBeCloseTo(0, 8);

    const d12m125 = computeBossStunProfileDeltas(12, 125);
    expect(d12m125.buildupDelta).toBeCloseTo(-0.25, 8);
    expect(d12m125.extDelta).toBeCloseTo(-0.25, 8);

    const d12m200 = computeBossStunProfileDeltas(12, 200);
    expect(d12m200.buildupDelta).toBeCloseTo(0.5, 8);
    expect(d12m200.extDelta).toBeCloseTo(0.5, 8);

    const d15m150 = computeBossStunProfileDeltas(15, 150);
    expect(d15m150.buildupDelta).toBeCloseTo(0.125, 8);
    expect(d15m150.extDelta).toBeCloseTo(0, 8);

    // On a short 7s 200% window, extending stun window keeps +0.50 delta while buildup drops to +1/12 (+0.0833)
    const d7m200 = computeBossStunProfileDeltas(7, 200);
    expect(d7m200.buildupDelta).toBeCloseTo(7 / 12 - 0.5, 8);
    expect(d7m200.extDelta).toBeCloseTo(0.5, 8);
    expect(d7m200.extDelta).toBeGreaterThan(d7m200.buildupDelta);

    const zeroDmg = {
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
    const carry = buildCharRuntimeParams(
      makeChar({
        id: 'stun-profile-carry',
        name: 'Carry',
        specialty: 'Attack',
        attribute: 'Fire',
        fieldTime: 2,
        damageBreakdown: { ...zeroDmg, basicAttack: 2 },
      }),
      0
    );
    const buildupStunner = buildCharRuntimeParams(
      makeChar({
        id: 'buildup-stunner',
        name: 'BuildupStunner',
        specialty: 'Stun',
        attribute: 'Electric',
        fieldTime: 0,
        stunBuildup: 2,
        stunExtension: 0,
        damageBreakdown: zeroDmg,
      }),
      1
    );
    const extStunner = buildCharRuntimeParams(
      makeChar({
        id: 'ext-stunner',
        name: 'ExtStunner',
        specialty: 'Stun',
        attribute: 'Physical',
        fieldTime: 0,
        stunBuildup: 0,
        stunExtension: 2,
        damageBreakdown: zeroDmg,
      }),
      2
    );

    const otherSupport = buildCharRuntimeParams(
      makeChar({
        id: 'neutral-support',
        name: 'NeutralSupport',
        specialty: 'Support',
        attribute: 'Ice',
        fieldTime: 0,
        damageBreakdown: zeroDmg,
      }),
      3
    );
    const team = createTeam([carry, buildupStunner, extStunner]);
    expect(team.evalBossStunProfile(12, 150)).toBeCloseTo(0, 8);
    expect(team.evalBossStunProfile(12, 125)).toBeLessThan(0);
    expect(team.evalBossStunProfile(12, 200)).toBeGreaterThan(0);
    expect(team.evalBossStunProfile(15, 150)).toBeGreaterThan(0);
    expect(team.evalBossStunProfile(7, 200)).toBeGreaterThan(0);

    // Pure extension vs pure buildup at 15s/150%: buildup benefits (+0.125) while extension stays 0
    const buildupOnlyTeam = createTeam([carry, buildupStunner, otherSupport]);
    const extOnlyTeam = createTeam([carry, extStunner, otherSupport]);
    expect(buildupOnlyTeam.evalBossStunProfile(15, 150)).toBeGreaterThan(0);
    expect(extOnlyTeam.evalBossStunProfile(15, 150)).toBeCloseTo(0, 8);
    // At 7s/200%, extension gains far more per unit than buildup
    expect(extOnlyTeam.evalBossStunProfile(7, 200)).toBeGreaterThan(
      buildupOnlyTeam.evalBossStunProfile(7, 200)
    );

    // Tier 1 StatEffect stunWindow.windowDurationSec compilation parity
    const mult7s200Block: EffectBlock = {
      type: 'statEffect',
      scope: 'team',
      stat: 'stunDmgMultPct',
      amount: 50,
      trigger: { kind: 'stunWindow', windowDurationSec: 7 },
    };
    expect(compileEffectBlock(mult7s200Block).evaluate(team)).toBeCloseTo(
      team.evalBossStunProfile(7, 200),
      8
    );

    // 0% multiplier + 15s windowDurationSec models a 150% boss with a 15s stun window
    const zeroAmt15sBlock: EffectBlock = {
      type: 'statEffect',
      scope: 'team',
      stat: 'stunDmgMultPct',
      amount: 0,
      trigger: { kind: 'stunWindow', windowDurationSec: 15 },
    };
    expect(compileEffectBlock(zeroAmt15sBlock).evaluate(team)).toBeCloseTo(
      team.evalBossStunProfile(15, 150),
      8
    );

    // outsideWindow ignores windowDurationSec
    const outsideWithDurBlock: EffectBlock = {
      type: 'statEffect',
      scope: 'team',
      stat: 'stunDmgMultPct',
      amount: 25,
      trigger: {
        kind: 'stunWindow',
        outsideWindow: true,
        windowDurationSec: 7,
      },
    };
    const outsidePlainBlock: EffectBlock = {
      type: 'statEffect',
      scope: 'team',
      stat: 'stunDmgMultPct',
      amount: 25,
      trigger: { kind: 'stunWindow', outsideWindow: true },
    };
    expect(previewEffectBlock(outsideWithDurBlock).compiledFormula).toContain(
      'StunDamageMultiplierOutsideWindow'
    );
    expect(compileEffectBlock(outsideWithDurBlock).evaluate(team)).toBeCloseTo(
      compileEffectBlock(outsidePlainBlock).evaluate(team),
      8
    );

    // Stage slot evaluator matches computeEndgameStageBreakdown with 40% RES + custom stun profile
    const iceCarry = buildCharRuntimeParams(
      makeChar({
        id: 'ice-slot-carry',
        name: 'IceSlotCarry',
        specialty: 'Attack',
        attribute: 'Ice',
        fieldTime: 2,
        damageBreakdown: { ...zeroDmg, basicAttack: 2 },
      }),
      4
    );
    const stageTeam = createTeam([iceCarry, buildupStunner, extStunner]);
    const slot: EndgameStageSlot = {
      id: 'test-slot',
      name: 'Test Boss',
      weak: ['Fire'],
      resistant: ['Ice'],
      resistantDmgPct: 40,
      stunDurationSec: 7,
      stunDmgMultPct: 200,
      effects: [
        {
          type: 'statEffect',
          label: 'CRIT DMG +20% (In 7s Stun)',
          scope: 'team',
          stat: 'critDmgPct',
          amount: 20,
          trigger: { kind: 'stunWindow', windowDurationSec: 7 },
        },
      ],
    };
    const fastSlotEval = compileEndgameStageSlotEvaluator(slot);
    expect(fastSlotEval).not.toBeNull();
    const bd = computeEndgameStageBreakdown(stageTeam, 0, { slot });
    expect(bd.resistantDmgPct).toBe(40);
    expect(bd.stunDurationSec).toBe(7);
    expect(bd.stunDmgMultPct).toBe(200);
    expect(bd.stunProfileDelta).toBeCloseTo(stageTeam.evalBossStunProfile(7, 200), 3);
    expect(fastSlotEval!(stageTeam)).toBeCloseTo(bd.slotBonus, 3);
  });

  it('maintains exact parity for flatDazePct, additionalBonuses, and relative dazeBarPct', () => {
    const zeroDmg = {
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
    const carryA = buildCharRuntimeParams(
      makeChar({
        id: 'carry-a',
        name: 'CarryA',
        specialty: 'Attack',
        attribute: 'Physical',
        fieldTime: 2,
        damageBreakdown: { ...zeroDmg, basicAttack: 1.5, exSpecialAttack: 0.5 },
      }),
      0
    );
    const carryB = buildCharRuntimeParams(
      makeChar({
        id: 'carry-b',
        name: 'CarryB',
        specialty: 'Armorer',
        attribute: 'Fire',
        fieldTime: 1,
        damageBreakdown: { ...zeroDmg, basicAttack: 0.75, ultimate: 0.25 },
        benefits: {
          hp: 0,
          atk: 0,
          def: 1,
          resShred: 1,
          defShred: 1,
          impact: 0,
          critRate: 1,
          critDamage: 1,
          energyRegen: 0,
          sharpnessRegen: 1,
        },
      }),
      1
    );
    const stunner = buildCharRuntimeParams(
      makeChar({
        id: 'daze-stunner',
        name: 'DazeStunner',
        specialty: 'Stun',
        attribute: 'Ice',
        fieldTime: 0.5,
        stunBuildup: 2,
        stunExtension: 0.5,
        damageBreakdown: zeroDmg,
      }),
      2
    );
    const team = createTeam([carryA, carryB, stunner]);

    // 1. flatDazePct parity across team, perMatchingAgent, bestMatchingAgent, fieldTimeDistributed, and filter.actions
    const flatDazeVariants: EffectBlock[] = [
      {
        type: 'statEffect',
        scope: 'team',
        stat: 'flatDazePct',
        amount: 15,
        trigger: { kind: 'uptime', source: 'anomaly', durationSec: 15, stacks: 2 },
      },
      {
        type: 'statEffect',
        scope: 'perMatchingAgent',
        stat: 'flatDazePct',
        amount: 15,
        filter: { attributes: ['Physical', 'Fire'] },
      },
      {
        type: 'statEffect',
        scope: 'bestMatchingAgent',
        stat: 'flatDazePct',
        amount: 20,
      },
      {
        type: 'statEffect',
        scope: 'fieldTimeDistributed',
        stat: 'flatDazePct',
        amount: 15,
        filter: { actions: ['basicAttack'] },
      },
    ];
    for (const block of flatDazeVariants) {
      const compiled = compileEffectBlock(block);
      const viaFormula = compileEffectBlock({
        type: 'formula',
        expression: compiled.compiledFormula,
      });
      expect(compiled.evaluate(team)).toBeCloseTo(viaFormula.evaluate(team), 9);
    }

    // 2. additionalBonuses with mixed per-bonus scope override equals sum of separate blocks and formula parity
    const combinedBlock: EffectBlock = {
      type: 'statEffect',
      scope: 'team',
      trigger: {
        kind: 'squadThreshold',
        metric: 'defensiveAssist',
        op: '>=',
        value: 2,
      },
      stat: 'stunDmgMultPct',
      amount: 35,
      additionalBonuses: [
        {
          stat: 'lacerationDmgPct',
          amount: 30,
          scope: 'fieldTimeDistributed',
        },
      ],
    };
    const separateSum = compileEffectBlocks([
      {
        type: 'statEffect',
        scope: 'team',
        trigger: {
          kind: 'squadThreshold',
          metric: 'defensiveAssist',
          op: '>=',
          value: 2,
        },
        stat: 'stunDmgMultPct',
        amount: 35,
      },
      {
        type: 'statEffect',
        scope: 'fieldTimeDistributed',
        trigger: {
          kind: 'squadThreshold',
          metric: 'defensiveAssist',
          op: '>=',
          value: 2,
        },
        stat: 'lacerationDmgPct',
        amount: 30,
      },
    ]);
    const compiledCombined = compileEffectBlock(combinedBlock);
    const combinedFormula = compileEffectBlock({
      type: 'formula',
      expression: compiledCombined.compiledFormula,
    });
    expect(compiledCombined.evaluate(team)).toBeCloseTo(separateSum(team), 9);
    expect(compiledCombined.evaluate(team)).toBeCloseTo(
      combinedFormula.evaluate(team),
      9
    );

    // 3. Relative dazeBarPct: softer 80% bar rewards stunners > 100% > tougher 120% bar
    const d80 = computeBossStunProfileDeltas(12, 150, 80);
    const d100 = computeBossStunProfileDeltas(12, 150, 100);
    const d120 = computeBossStunProfileDeltas(12, 150, 120);
    expect(d80.buildupDelta).toBeGreaterThan(d100.buildupDelta);
    expect(d100.buildupDelta).toBeCloseTo(0, 9);
    expect(d120.buildupDelta).toBeLessThan(d100.buildupDelta);

    const mkSlot = (dazeBarPct: number): EndgameStageSlot => ({
      id: `daze-${dazeBarPct}`,
      name: `Boss ${dazeBarPct}`,
      weak: [],
      resistant: [],
      dazeBarPct,
      effects: [],
    });
    const bd80 = computeEndgameStageBreakdown(team, 0, { slot: mkSlot(80) });
    const bd100 = computeEndgameStageBreakdown(team, 0, { slot: mkSlot(100) });
    const bd120 = computeEndgameStageBreakdown(team, 0, { slot: mkSlot(120) });
    expect(bd80.dazeBarPct).toBe(80);
    expect(bd120.dazeBarPct).toBe(120);
    expect(bd80.stunProfileDelta).toBeGreaterThan(bd100.stunProfileDelta);
    expect(bd120.stunProfileDelta).toBeLessThan(bd100.stunProfileDelta);
    expect(compileEndgameStageSlotEvaluator(mkSlot(80))!(team)).toBeCloseTo(
      team.evalBossStunProfile(12, 150, 80),
      9
    );
    expect(compileEndgameStageSlotEvaluator(mkSlot(120))!(team)).toBeCloseTo(
      team.evalBossStunProfile(12, 150, 120),
      9
    );
    expect(compileEndgameStageSlotEvaluator(mkSlot(80))!(team)).toBeCloseTo(
      bd80.slotBonus,
      2
    );
    expect(compileEndgameStageSlotEvaluator(mkSlot(120))!(team)).toBeCloseTo(
      bd120.slotBonus,
      2
    );
  });

  it('supports per-bonus filter overrides and scales flatDazePct with bossStunProfile and StunExtension', () => {
    const zeroDmg = {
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
    const windAnom = buildCharRuntimeParams(
      makeChar({
        id: 'wind-anom',
        name: 'WindAnom',
        specialty: 'Anomaly',
        attribute: 'Wind',
        anomalyBuildup: 2,
        fieldTime: 1,
        damageBreakdown: { ...zeroDmg, anomalyDamage: 2 },
      }),
      0
    );
    const fireAnom = buildCharRuntimeParams(
      makeChar({
        id: 'fire-anom',
        name: 'FireAnom',
        specialty: 'Anomaly',
        attribute: 'Fire',
        anomalyBuildup: 2,
        fieldTime: 1,
        damageBreakdown: { ...zeroDmg, anomalyDamage: 1.5 },
      }),
      1
    );
    const extStunner = buildCharRuntimeParams(
      makeChar({
        id: 'ext-stunner',
        name: 'ExtStunner',
        specialty: 'Stun',
        attribute: 'Ice',
        stunBuildup: 1.5,
        stunExtension: 0.5,
        fieldTime: 0,
        damageBreakdown: zeroDmg,
      }),
      2
    );
    const noExtStunner = buildCharRuntimeParams(
      makeChar({
        id: 'no-ext-stunner',
        name: 'NoExtStunner',
        specialty: 'Stun',
        attribute: 'Ice',
        stunBuildup: 1.5,
        stunExtension: 0,
        fieldTime: 0,
        damageBreakdown: zeroDmg,
      }),
      3
    );
    const teamWithExt = createTeam([windAnom, fireAnom, extStunner]);
    const teamNoExt = createTeam([windAnom, fireAnom, noExtStunner]);

    // 1. Combined Girtablullu Shadow block (unfiltered +7.5% Anomaly DMG + Wind-filtered +5%) equals separate blocks
    const combinedShadow: EffectBlock = {
      type: 'statEffect',
      scope: 'team',
      trigger: {
        kind: 'uptime',
        source: 'perAttributeAnomaly',
        durationSec: 10,
        stacks: 3,
      },
      stat: 'anomalyDmgPct',
      amount: 7.5,
      additionalBonuses: [
        {
          stat: 'anomalyDmgPct',
          amount: 5,
          filter: { attributes: ['Wind'] },
        },
      ],
    };
    const separateShadow = compileEffectBlocks([
      {
        type: 'statEffect',
        scope: 'team',
        trigger: {
          kind: 'uptime',
          source: 'perAttributeAnomaly',
          durationSec: 10,
          stacks: 3,
        },
        stat: 'anomalyDmgPct',
        amount: 7.5,
      },
      {
        type: 'statEffect',
        scope: 'team',
        trigger: {
          kind: 'uptime',
          source: 'perAttributeAnomaly',
          durationSec: 10,
          stacks: 3,
        },
        filter: { attributes: ['Wind'] },
        stat: 'anomalyDmgPct',
        amount: 5,
      },
    ]);
    const compiledShadow = compileEffectBlock(combinedShadow);
    const shadowFormula = compileEffectBlock({
      type: 'formula',
      expression: compiledShadow.compiledFormula,
    });
    expect(compiledShadow.evaluate(teamWithExt)).toBeCloseTo(
      separateShadow(teamWithExt),
      9
    );
    expect(compiledShadow.evaluate(teamWithExt)).toBeCloseTo(
      shadowFormula.evaluate(teamWithExt),
      9
    );

    // 2. flatDazePct formula-vs-fast parity across custom bossStunProfile values and scopes
    const profiles = [
      { stunDurationSec: 7, stunDmgMultPct: 200 },
      { stunDurationSec: 12, stunDmgMultPct: 125 },
      { stunDurationSec: 15, stunDmgMultPct: 150 },
      { stunDurationSec: 12, stunDmgMultPct: 100 },
    ];
    const dazeBlocks: EffectBlock[] = [
      {
        type: 'statEffect',
        scope: 'team',
        stat: 'flatDazePct',
        amount: 15,
        trigger: { kind: 'uptime', source: 'anomaly', durationSec: 15, stacks: 2 },
      },
      {
        type: 'statEffect',
        scope: 'perMatchingAgent',
        stat: 'flatDazePct',
        amount: 15,
        filter: { attributes: ['Wind', 'Fire'] },
      },
      {
        type: 'statEffect',
        scope: 'bestMatchingAgent',
        stat: 'flatDazePct',
        amount: 20,
      },
      {
        type: 'statEffect',
        scope: 'fieldTimeDistributed',
        stat: 'flatDazePct',
        amount: 15,
        filter: { actions: ['anomalyDamage'] },
      },
    ];
    for (const bossStunProfile of profiles) {
      for (const block of dazeBlocks) {
        const compiled = compileEffectBlock(block, { bossStunProfile });
        const viaFormula = compileEffectBlock({
          type: 'formula',
          expression: compiled.compiledFormula,
        });
        expect(compiled.evaluate(teamWithExt)).toBeCloseTo(
          viaFormula.evaluate(teamWithExt),
          9
        );
      }
    }

    // 3. StunExtension boosts flatDazePct by exact (d/12 + 0.5*E) / (d/12) ratio
    const daze7s200: EffectBlock = {
      type: 'statEffect',
      scope: 'team',
      stat: 'flatDazePct',
      amount: 30,
    };
    const withExtVal = compileEffectBlock(daze7s200, {
      bossStunProfile: { stunDurationSec: 7, stunDmgMultPct: 200 },
    }).evaluate(teamWithExt);
    const noExtVal = compileEffectBlock(daze7s200, {
      bossStunProfile: { stunDurationSec: 7, stunDmgMultPct: 200 },
    }).evaluate(teamNoExt);
    expect(withExtVal / noExtVal).toBeCloseTo(
      (7 / 12 + 0.5 * 0.5) / (7 / 12),
      6
    );

    // 4. 100% Stun DMG Multiplier makes flatDazePct evaluate to 0
    expect(
      compileEffectBlock(daze7s200, {
        bossStunProfile: { stunDurationSec: 12, stunDmgMultPct: 100 },
      }).evaluate(teamWithExt)
    ).toBe(0);

    // 5. compileEndgameStageSlotEvaluator matches computeEndgameStageBreakdown with flatDazePct + custom stun profile
    const slot7s200: EndgameStageSlot = {
      id: 'daze-7s-200',
      name: 'Short Burst Boss',
      weak: [],
      resistant: [],
      stunDurationSec: 7,
      stunDmgMultPct: 200,
      effects: [daze7s200],
    };
    const bd7s = computeEndgameStageBreakdown(teamWithExt, 0, {
      slot: slot7s200,
    });
    const fastEval = compileEndgameStageSlotEvaluator(slot7s200)!;
    expect(fastEval(teamWithExt)).toBeCloseTo(bd7s.slotBonus, 2);
    expect(bd7s.stageEffects[0]!.rawScore).toBeCloseTo(withExtVal, 9);
  });
});
