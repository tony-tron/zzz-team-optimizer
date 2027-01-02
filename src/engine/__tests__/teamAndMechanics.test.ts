import { describe, expect, it } from 'vitest';
import { CHARACTERS_BY_ID } from '@/data';
import {
  buildCharRuntimeParams,
  computeSum5Penalties,
  computeTeamScoreBreakdown,
  createOptimizerEngine,
  createTeam,
  orderTeamCharacters,
  roundToCent,
  roundToQuarter,
} from '@/engine';
import type { Character } from '@/types';

function cloneChar(id: string, overrides?: Partial<Character>): Character {
  const base = CHARACTERS_BY_ID.get(id);
  if (!base) throw new Error(`Missing canonical character ${id}`);
  return { ...base, ...overrides };
}

describe('Team Ordering, Special Mechanics & 6-Sum Scoring', () => {
  it('orders teams using quickAssist flow, damageFocus, fieldTime, and traits.forceLeadSlot', () => {
    const remielle = cloneChar('remielle');
    const astra = cloneChar('astra-yao');
    const miyabi = cloneChar('miyabi');

    // Remielle has traits.forceLeadSlot = true -> MUST be placed in slot 0
    const ordered = orderTeamCharacters([miyabi, astra, remielle]);
    expect(ordered[0].id).toBe('remielle');

    // Renamed Remielle clone without hardcoded name still enforces forceLeadSlot!
    const customLead = cloneChar('remielle', { id: 'custom-lead', name: 'CustomLead' });
    const orderedCustom = orderTeamCharacters([miyabi, astra, customLead]);
    expect(orderedCustom[0].id).toBe('custom-lead');

    // Standard quickAssist ordering: Astra (+quickAssist) -> DPS (Zhu Yuan)
    const zhu = cloneChar('zhu-yuan');
    const nicole = cloneChar('nicole');
    const orderedZhu = orderTeamCharacters([zhu, nicole, astra]);
    // Astra has quickAssist = 2 (positive -> forwards to next slot), Nicole has quickAssist = 1.5
    // DPS is Zhu Yuan (quickAssist 0). Forward assist before Zhu Yuan maximizes score.
    expect(orderedZhu.indexOf(zhu)).toBeGreaterThan(-1);
    const astraIdx = orderedZhu.indexOf(astra);
    expect(orderedZhu[(astraIdx + 1) % 3]).toBe(zhu);
  });

  it('keeps Yixuan auricInk, Miyabi frost, and Ye Shunguang honedEdge as independent Disorder gauges', () => {
    const yixuan = buildCharRuntimeParams(cloneChar('yixuan', { anomalyBuildup: 2 }), 0);
    const etherMate = buildCharRuntimeParams(cloneChar('nicole', { anomalyBuildup: 2 }), 1);
    const support = buildCharRuntimeParams(cloneChar('caesar', { anomalyBuildup: 0 }), 2);

    const yixuanTeam = createTeam([yixuan, etherMate, support]);
    expect(yixuanTeam.AuricInkAnomalyBuildup).toBe(2);
    expect(yixuanTeam.EtherAnomalyBuildup).toBe(2);
    expect(yixuanTeam.TotalAnomaly).toBe(4);
    expect(yixuanTeam.DisorderFocus).toBeCloseTo(1, 6);
    expect(yixuanTeam.PerAttributeAnomalyBuffUptime(30)).toBeCloseTo(2, 6);

    const miyabi = buildCharRuntimeParams(cloneChar('miyabi'), 0); // Ice + frost, anomalyBuildup 2
    const iceMate = buildCharRuntimeParams(cloneChar('soukaku', { anomalyBuildup: 2 }), 1);
    const miyabiTeam = createTeam([miyabi, iceMate, support]);
    expect(miyabiTeam.FrostAnomalyBuildup).toBe(2);
    expect(miyabiTeam.IceAnomalyBuildup).toBe(2);
    expect(miyabiTeam.DisorderFocus).toBeCloseTo(1, 6);

    const ysg = buildCharRuntimeParams(cloneChar('ye-shunguang', { anomalyBuildup: 2 }), 0);
    const physMate = buildCharRuntimeParams(cloneChar('piper'), 1); // Physical anomalyBuildup 2
    const ysgTeam = createTeam([ysg, physMate, support]);
    expect(ysgTeam.HonedEdgeAnomalyBuildup).toBe(2);
    expect(ysgTeam.PhysicalAnomalyBuildup).toBe(2);
    expect(ysgTeam.DisorderFocus).toBeCloseTo(1, 6);

    // Ye Shunguang ignoreStunWindowForMultiplier receives 1.0 factor in StunDamageMultiplierOutsideWindow
    // vs standard stunFactor (StunUptime * 0.1). Caesar has stunBuildup = 0.5 -> StunUptime = 0.5.
    // Also ysg (ft 2, df 2) + piper (ft 2, df 2) -> DamageCrowdingFactor = 0.75 -> df = 1.5 each.
    expect(ysgTeam.StunUptime).toBe(0.5);
    expect(ysgTeam.DamageCrowdingFactor).toBeCloseTo(0.75, 6);
    expect(ysgTeam.StunDamageMultiplierOutsideWindow(0.3)).toBeCloseTo(
      1 * 1.5 * 0.3 + 0.05 * 1.5 * 0.3,
      6
    );
    expect(ysgTeam.StunDamageMultiplier(0.3)).toBeCloseTo(0.05 * 3 * 0.3, 6);

    // Lumiflux (Remielle) counts as its own attribute in PerAttributeAnomalyBuffUptime
    const remielle = buildCharRuntimeParams(cloneChar('remielle'), 0);
    const phoenix = buildCharRuntimeParams(cloneChar('phoenix'), 1);
    const velina = buildCharRuntimeParams(cloneChar('velina'), 2);
    const tripleAnomTeam = createTeam([remielle, phoenix, velina]);
    expect(tripleAnomTeam.LumifluxAnomalyBuildup).toBeGreaterThan(0);
    expect(tripleAnomTeam.FireAnomalyBuildup).toBeGreaterThan(0);
    expect(tripleAnomTeam.WindAnomalyBuildup).toBeGreaterThan(0);
    expect(tripleAnomTeam.PerAttributeAnomalyBuffUptime(10)).toBeCloseTo(
      Math.min(1, (tripleAnomTeam.LumifluxAnomalyBuildup * 10) / 60) +
        Math.min(1, (tripleAnomTeam.FireAnomalyBuildup * 10) / 60) +
        Math.min(1, (tripleAnomTeam.WindAnomalyBuildup * 10) / 60),
      6
    );
  });

  it('counts Sunbringer genesisFlare as Fire and applies Armorer 3x Laceration / 1.5x Sharp multipliers', () => {
    const sunbringer = buildCharRuntimeParams(cloneChar('sunbringer'), 0);
    expect(sunbringer.fireAnomalyBuildup).toBe(sunbringer.anomalyBuildup);
    expect(sunbringer.lacerationDamageBonusBenefit).toBeCloseTo(
      sunbringer.damageBonusBenefit * 3,
      6
    );
    expect(sunbringer.sharpDamageBonusBenefit).toBeCloseTo(
      sunbringer.damageBonusBenefit * 1.5,
      6
    );
  });

  it('applies PolarDisorder tag bonus cleanly', () => {
    const yanagi = buildCharRuntimeParams(cloneChar('yanagi'), 0); // PolarDisorder, Electric 2.5
    const alice = buildCharRuntimeParams(cloneChar('alice'), 1); // PolarDisorder, Physical 2.5
    const caesar = buildCharRuntimeParams(cloneChar('caesar'), 2); // Physical 1.0
    const team = createTeam([yanagi, alice, caesar]);
    // baseDisorderSum = 3.5 + 2.5 = 6.0 -> base DisorderFocus = 1.5, plus 2 * 0.25 PolarDisorder = 2.0
    expect(team.DisorderFocus).toBeCloseTo(2.0, 6);
  });

  it('handles Sunna proportional redistribution and Yuzuha 50% teammate attribute split including special anomaly subtypes', () => {
    // Sunna (Physical, Support, anomalyBuildup=1.5, damageFocus=2) paired with Miyabi (Ice/frost, Anomaly, df=2) & Yanagi (Electric, Anomaly, 2.5, df=2)
    const sunna = buildCharRuntimeParams(cloneChar('sunna'), 0);
    const miyabi = buildCharRuntimeParams(cloneChar('miyabi'), 1);
    const yanagi = buildCharRuntimeParams(cloneChar('yanagi'), 2);
    const sunnaTeam = createTeam([sunna, miyabi, yanagi]);

    // Sunna removed from Physical (was 1.5 buildup, 2 df, 1 NumPhysical)
    expect(sunnaTeam.NumPhysical).toBeCloseTo(0, 6);
    expect(sunnaTeam.PhysicalAnomalyBuildup).toBeCloseTo(0, 6);
    // Split 50/50 between Frost (Miyabi) and Electric (Yanagi)
    expect(sunnaTeam.NumIce).toBeCloseTo(1.5, 6);
    expect(sunnaTeam.NumElectric).toBeCloseTo(1.5, 6);
    expect(sunnaTeam.IceAnomalyBuildup).toBeCloseTo(0, 6);
    expect(sunnaTeam.FrostAnomalyBuildup).toBeCloseTo(2.75, 6);
    expect(sunnaTeam.ElectricAnomalyBuildup).toBeCloseTo(3.25, 6);

    // Yuzuha (Physical, Support, anomalyBuildup=1.5, df=0.5) paired with Miyabi (Ice/frost) & Yanagi (Electric)
    const yuzuha = buildCharRuntimeParams(cloneChar('yuzuha'), 0);
    const yuzuhaTeam = createTeam([yuzuha, miyabi, yanagi]);
    // Yuzuha removes own Physical (1.5) and adds 50% (0.75) to Frost and Electric!
    expect(yuzuhaTeam.NumPhysical).toBeCloseTo(0, 6);
    expect(yuzuhaTeam.NumIce).toBeCloseTo(1.5, 6);
    expect(yuzuhaTeam.NumElectric).toBeCloseTo(1.5, 6);
    expect(yuzuhaTeam.IceAnomalyBuildup).toBeCloseTo(0, 6);
    expect(yuzuhaTeam.FrostAnomalyBuildup).toBeCloseTo(2.75, 6);
    expect(yuzuhaTeam.ElectricAnomalyBuildup).toBeCloseTo(3.25, 6);
    expect(yuzuhaTeam.p1.frostAnomalyBuildup).toBeCloseTo(0.75, 6);
    expect(yuzuhaTeam.p1.iceAnomalyBuildup).toBeCloseTo(0, 6);

    // Yuzuha + Miyabi (frost) + Soukaku (standard Ice) splits 0.75 into Frost and 0.75 into Ice
    const soukaku = buildCharRuntimeParams(cloneChar('soukaku'), 2);
    const monoIceTeam = createTeam([yuzuha, miyabi, soukaku]);
    expect(monoIceTeam.NumIce).toBeCloseTo(3, 6);
    expect(monoIceTeam.FrostAnomalyBuildup).toBeCloseTo(2.75, 6);
    expect(monoIceTeam.IceAnomalyBuildup).toBeCloseTo(soukaku.anomalyBuildup + 0.75, 6);

    // Yuzuha + Ye Shunguang (honedEdge) + Yixuan (auricInk) routes into their respective subtype gauges
    const ysg = buildCharRuntimeParams(cloneChar('ye-shunguang'), 1);
    const yixuan = buildCharRuntimeParams(cloneChar('yixuan'), 2);
    const subtypeTeam = createTeam([yuzuha, ysg, yixuan]);
    expect(subtypeTeam.PhysicalAnomalyBuildup).toBeCloseTo(0, 6);
    expect(subtypeTeam.HonedEdgeAnomalyBuildup).toBeCloseTo(ysg.anomalyBuildup + 0.75, 6);
    expect(subtypeTeam.EtherAnomalyBuildup).toBeCloseTo(0, 6);
    expect(subtypeTeam.AuricInkAnomalyBuildup).toBeCloseTo(yixuan.anomalyBuildup + 0.75, 6);

    // Sunbringer genesisFlare intentionally shares FireAnomalyBuildup
    const sunbringer = buildCharRuntimeParams(cloneChar('sunbringer'), 1);
    const sunbringerTeam = createTeam([yuzuha, sunbringer, yanagi]);
    expect(sunbringerTeam.FireAnomalyBuildup).toBeCloseTo(
      sunbringer.anomalyBuildup + 0.75,
      6
    );

    // Combined Sunna + Yuzuha + Miyabi routes both dynamic supports cleanly into Frost
    const dualSupportTeam = createTeam([sunna, yuzuha, miyabi]);
    expect(dualSupportTeam.NumPhysical).toBeCloseTo(0, 6);
    expect(dualSupportTeam.NumIce).toBeCloseTo(3, 6);
    expect(dualSupportTeam.IceAnomalyBuildup).toBeCloseTo(0, 6);
    expect(dualSupportTeam.FrostAnomalyBuildup).toBeCloseTo(
      miyabi.anomalyBuildup + sunna.anomalyBuildup + yuzuha.anomalyBuildup,
      6
    );
  });

  it('applies DamageCrowdingFactor when rawOnFieldDamage > 3 without scaling off-field carries', () => {
    const miyabi = buildCharRuntimeParams(cloneChar('miyabi'), 0); // fieldTime 2, df 2
    const ellen = buildCharRuntimeParams(cloneChar('ellen'), 1); // fieldTime 2, df 2
    const astra = buildCharRuntimeParams(cloneChar('astra-yao'), 2); // fieldTime -0.5, df 0

    const team = createTeam([miyabi, ellen, astra]);
    expect(team.DamageCrowdingFactor).toBeCloseTo(3 / 4, 6);
    expect(team.OnFieldDamage).toBeCloseTo(3, 6);
    expect(team.TotalDamageFocus).toBeCloseTo(3, 6);
    expect(team.p1.damageFocus).toBeCloseTo(1.5, 6);
    expect(team.p2.damageFocus).toBeCloseTo(1.5, 6);
    // Original charParams must stay untouched
    expect(miyabi.damageFocus).toBeCloseTo(2, 6);
  });

  it('computes 6-sum scoring accurately (0.01 roundToCent across Sums 1-6, Sum 5 uses TotalDamageFocus not AnomalyBuildup, all combinations indexed without > 3 floor)', () => {
    // Verify Sum 5 explicitly uses TotalDamageFocus, NOT AnomalyBuildup:
    // Character with anomalyBuildup=2.5 but damageFocus=0 -> damageFocusPenalty must be 0 - 2 = -2!
    const zeroDmgHighAnomaly = buildCharRuntimeParams(
      cloneChar('nicole', {
        id: 'high-anom-zero-dmg',
        name: 'HighAnomZeroDmg',
        anomalyBuildup: 2.5,
        fieldTime: 1,
        baseStrength: 2,
        synergyBonus: [{ type: 'flat', value: 0.136 }],
        teamSynergy: [{ type: 'flat', value: 0.244 }],
      }),
      0
    );
    const stunA = buildCharRuntimeParams(
      cloneChar('anby', { baseStrength: 1, fieldTime: 1, synergyBonus: [], teamSynergy: [] }),
      1
    );
    const stunB = buildCharRuntimeParams(
      cloneChar('lycaon', { baseStrength: 1, fieldTime: 0.5, synergyBonus: [], teamSynergy: [] }),
      2
    );

    const breakdown = computeTeamScoreBreakdown(
      [zeroDmgHighAnomaly, stunA, stunB],
      [{ type: 'flat', value: 0.134 }] // roundToCent(0.134) = 0.13
    );
    expect(breakdown.totalDamageFocus).toBe(0);
    expect(breakdown.damageFocusPenalty).toBe(-2); // NOT 0!
    expect(breakdown.totalFieldTime).toBe(2.5);
    // fieldTime = 2.5 -> 3 - 2.5*1.25 = -0.125 -> roundToCent(-0.125) = -0.12
    expect(breakdown.fieldTimePenalty).toBe(-0.12);
    expect(breakdown.sum5Penalties).toBe(-2.12);
    expect(breakdown.sum2Synergy).toBe(0.14); // Anby activates Nicole's Cunning Hares additionalAbility -> roundToCent(0.136) = 0.14
    expect(breakdown.sum3bTeamSynergy).toBe(0.24);
    expect(breakdown.sum4UniversalBuff).toBe(0.13);
    expect(breakdown.totalStrength).toBe(roundToCent(4 + 0.14 + 0.24 + 0.13 - 2.12));
    // roundToQuarter remains exported for external compatibility
    expect(roundToQuarter(0.13)).toBe(0.25);

    // Zero fieldTime gives -1 fieldTimePenalty
    expect(computeSum5Penalties(2, 0).fieldTimePenalty).toBe(-1);

    // No arbitrary > 3 floor: teams with totalStrength <= 3 (and even negative) are still indexed!
    const weakA = cloneChar('ben', {
      id: 'weak-a',
      name: 'WeakA',
      baseStrength: 2,
      fieldTime: 0,
      synergyBonus: [],
      teamSynergy: [],
    });
    const weakB = cloneChar('ben', {
      id: 'weak-b',
      name: 'WeakB',
      baseStrength: 1,
      fieldTime: 0,
      synergyBonus: [],
      teamSynergy: [],
    });
    const weakC = cloneChar('ben', {
      id: 'weak-c',
      name: 'WeakC',
      baseStrength: 3,
      fieldTime: 0,
      synergyBonus: [],
      teamSynergy: [],
    });
    // sum1 = 6, sum5 = -2 (df=0) + -1 (ft=0) = -3 -> totalStrength = 3.00 (still indexed!)
    const engine = createOptimizerEngine();
    const stats = engine.init([weakA, weakB, weakC], ['weak-a', 'weak-b', 'weak-c']);
    expect(stats.totalCombinations).toBe(1);
    expect(stats.validTeamsCount).toBe(1);
    expect(engine.getTeamBreakdown(0)?.totalStrength).toBe(3);

    // Query with custom minStrength 0 or negative finds the <= 3 team; minStrength 3.01 excludes it
    expect(
      engine.queryTeams({
        onlyIncludeBuilt: false,
        onlyIncludeReleased: false,
        minStrength: 0,
        offset: 0,
        limit: 10,
      }).totalMatchingTeams
    ).toBe(1);
    expect(
      engine.queryTeams({
        onlyIncludeBuilt: false,
        onlyIncludeReleased: false,
        minStrength: 3.01,
        offset: 0,
        limit: 10,
      }).totalMatchingTeams
    ).toBe(0);

    // Even negative-scoring team (baseStrength sum 1 + sum5 -3 = -2) stays indexed
    const negStats = engine.updateCharacter({ ...weakC, baseStrength: 0 });
    expect(negStats.validTeamsCount).toBe(1);
    expect(engine.getTeamBreakdown(0)?.totalStrength).toBe(0);
    const reallyNegStats = engine.updateCharacter({ ...weakA, baseStrength: 0 });
    expect(reallyNegStats.validTeamsCount).toBe(1);
    expect(engine.getTeamBreakdown(0)?.totalStrength).toBe(-2);
    expect(
      engine.queryTeams({
        onlyIncludeBuilt: false,
        onlyIncludeReleased: false,
        minStrength: -5,
        offset: 0,
        limit: 10,
      }).totalMatchingTeams
    ).toBe(1);
  });

  it('recomputes incrementally across C(N-1, 2) teams on UPDATE_CHARACTER matching full init', () => {
    const subset = [
      'miyabi',
      'yanagi',
      'astra-yao',
      'yuzuha',
      'caesar',
      'burnice',
      'nicole',
      'hugo',
      'lighter',
      'lycaon',
    ].map((id) => cloneChar(id));

    const incEngine = createOptimizerEngine();
    incEngine.init(subset, subset.map((c) => c.id));
    const editedHugo = cloneChar('hugo', { baseStrength: 5.5 });
    incEngine.updateCharacter(editedHugo);

    const fullEngine = createOptimizerEngine();
    fullEngine.init(
      subset.map((c) => (c.id === 'hugo' ? editedHugo : c)),
      subset.map((c) => c.id)
    );

    const incRes = incEngine.queryTeams({
      onlyIncludeBuilt: false,
      onlyIncludeReleased: false,
      offset: 0,
      limit: 50,
    });
    const fullRes = fullEngine.queryTeams({
      onlyIncludeBuilt: false,
      onlyIncludeReleased: false,
      offset: 0,
      limit: 50,
    });

    expect(incRes.totalMatchingTeams).toBe(fullRes.totalMatchingTeams);
    expect(incRes.teams).toEqual(fullRes.teams);
  });

  it('applies Miyabi -0.75 * VortexFocus penalty without affecting Disorder or Mono-Ice teams', () => {
    const remielleVortex = [
      buildCharRuntimeParams(cloneChar('miyabi'), 0),
      buildCharRuntimeParams(cloneChar('remielle'), 1),
      buildCharRuntimeParams(cloneChar('velina'), 2),
    ] as const;
    const vortexTeam = createTeam(remielleVortex);
    expect(vortexTeam.VortexFocus).toBeCloseTo(1, 6);
    expect(vortexTeam.DisorderFocus).toBeCloseTo(0, 6);
    const vortexBreakdown = computeTeamScoreBreakdown(remielleVortex, []);
    expect(vortexBreakdown.sum3bRawByAgent[0]).toBeCloseTo(-0.75, 6);

    const monoIce = [
      buildCharRuntimeParams(cloneChar('miyabi'), 0),
      buildCharRuntimeParams(cloneChar('lycaon'), 1),
      buildCharRuntimeParams(cloneChar('soukaku'), 2),
    ] as const;
    const monoIceTeam = createTeam(monoIce);
    expect(monoIceTeam.VortexFocus).toBeCloseTo(0, 6);
    expect(monoIceTeam.DisorderFocus).toBeCloseTo(1, 6);
    const monoIceBreakdown = computeTeamScoreBreakdown(monoIce, []);
    expect(monoIceBreakdown.sum3bRawByAgent[0]).toBeCloseTo(1, 6);

    const disorder = [
      buildCharRuntimeParams(cloneChar('miyabi'), 0),
      buildCharRuntimeParams(cloneChar('vivian'), 1),
      buildCharRuntimeParams(cloneChar('yuzuha'), 2),
    ] as const;
    const disorderTeam = createTeam(disorder);
    expect(disorderTeam.VortexFocus).toBeCloseTo(0, 6);
    expect(disorderTeam.DisorderFocus).toBeCloseTo(1.5, 6);
    const disorderBreakdown = computeTeamScoreBreakdown(disorder, []);
    expect(disorderBreakdown.sum3bRawByAgent[0]).toBeCloseTo(1.5, 6);
  });
});
