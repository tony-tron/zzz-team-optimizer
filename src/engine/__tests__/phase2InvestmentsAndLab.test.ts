import { describe, expect, it } from 'vitest';
import {
  CANONICAL_CHARACTERS,
  CANONICAL_ROTATIONS,
  DEFAULT_TIER_LIST_PARAMS,
} from '@/data';
import {
  LIMITED_WENGINE_PULL_COST,
  computeCharacterInvestmentBreakdown,
  computeEndgameWhoToBuild,
  computeGeneralPullAdvisor,
  computeTierList,
  computeWhoToBuild,
  createOptimizerEngine,
  defaultInvestmentForCharacter,
  evaluateSandboxTeam,
  formatInvestmentSummaryLabel,
  hasAwakenedPotential,
  isFreeInvestmentCharacter,
  isStandardSRankBaseline,
  previewInvestmentSoloImpact,
  resolveActiveInvestmentModifiers,
  roundToCent,
  runAbBalanceDiff,
  solveDistinctTeams,
} from '@/engine';
import type {
  AgentInvestment,
  Character,
  EffectBlock,
  MindscapeLevel,
  PotentialLevel,
  WEnginePhase,
} from '@/types';

describe('Phase 2: Mindscapes, Signature W-Engines, Sandbox & A/B Diff', () => {
  it('applies S-rank M0-M6 cumulative Mindscapes + Sig W-Engine into sumInvestment and respects applyInvestments toggle', () => {
    const trioIds = ['miyabi', 'astra-yao', 'nicole'];
    const subset = CANONICAL_CHARACTERS.filter((c) => trioIds.includes(c.id)).map(
      (c): Character =>
        c.id === 'miyabi'
          ? {
              ...c,
              investmentModifiers: {
                sigWEngineName: 'Hailstorm Shrine (Synthetic)',
                sigWEngine: {
                  effects: [
                    {
                      type: 'statEffect',
                      label: 'Hailstorm Shrine CDMG',
                      scope: 'self',
                      stat: 'critDmgPct',
                      amount: 50,
                    },
                  ],
                },
                mindscapes: {
                  1: {
                    effects: [
                      {
                        type: 'statEffect',
                        label: 'M1 DEF Shred',
                        scope: 'self',
                        stat: 'defShredPct',
                        amount: 12,
                      },
                    ],
                  },
                  2: {
                    effects: [
                      {
                        type: 'statEffect',
                        label: 'M2 CRIT Rate',
                        scope: 'self',
                        stat: 'critRatePct',
                        amount: 15,
                      },
                    ],
                  },
                  6: {
                    effects: [
                      {
                        type: 'statEffect',
                        label: 'M6 Judgment Finisher',
                        scope: 'self',
                        stat: 'flatScore',
                        amount: 1.5,
                      },
                    ],
                  },
                },
              },
            }
          : c
    );

    const engine = createOptimizerEngine();
    engine.init(subset, trioIds, [], DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold, {
      investments: {},
      applyInvestments: true,
    });

    const teams = engine.queryTeams({
      onlyIncludeBuilt: false,
      onlyIncludeReleased: false,
      offset: 0,
      limit: 100,
    }).teams;
    expect(teams).toHaveLength(1);
    const teamId = teams[0]!.teamId;

    const baseBreakdown = engine.getTeamBreakdown(teamId)!;
    expect(baseBreakdown.sumInvestment).toBe(0);
    expect(baseBreakdown.sumInvestmentByAgent).toEqual([0, 0, 0]);
    const miyabiSlot = baseBreakdown.characterIds.indexOf('miyabi');
    expect(baseBreakdown.investmentDetailsByAgent?.[miyabiSlot]?.summaryLabel).toBe(
      'M0 Baseline'
    );
    expect(baseBreakdown.investmentDetailsByAgent?.[miyabiSlot]?.entries).toEqual([]);

    // M1 cumulative investment on S-rank Miyabi
    engine.setInvestments({ miyabi: { mindscape: 1, hasSigWEngine: false } }, true);
    const m1Breakdown = engine.getTeamBreakdown(teamId)!;
    expect(m1Breakdown.sumInvestment).toBeGreaterThan(0);
    expect(m1Breakdown.totalStrength).toBeGreaterThan(baseBreakdown.totalStrength);
    expect(m1Breakdown.investmentDetailsByAgent?.[miyabiSlot]?.summaryLabel).toBe('M1');
    expect(m1Breakdown.investmentDetailsByAgent?.[miyabiSlot]?.entries).toHaveLength(1);
    expect(m1Breakdown.investmentDetailsByAgent?.[miyabiSlot]?.entries[0]).toMatchObject({
      key: 1,
      sign: 1,
      mode: 'bonus',
    });

    // M2 accumulates M1 + M2
    engine.setInvestments({ miyabi: { mindscape: 2, hasSigWEngine: false } }, true);
    const m2Breakdown = engine.getTeamBreakdown(teamId)!;
    expect(m2Breakdown.sumInvestment).toBeGreaterThan(m1Breakdown.sumInvestment);
    expect(m2Breakdown.investmentDetailsByAgent?.[miyabiSlot]?.summaryLabel).toBe(
      'M1–M2'
    );

    // M6 + Signature W-Engine stacks cumulatively
    engine.setInvestments({ miyabi: { mindscape: 6, hasSigWEngine: true } }, true);
    const m6W1Breakdown = engine.getTeamBreakdown(teamId)!;
    expect(m6W1Breakdown.sumInvestment).toBeGreaterThan(m2Breakdown.sumInvestment);
    expect(m6W1Breakdown.investmentDetailsByAgent?.[miyabiSlot]?.summaryLabel).toBe(
      'M1–M6 + W1'
    );
    const slotSum =
      m6W1Breakdown.sumInvestmentByAgent[0] +
      m6W1Breakdown.sumInvestmentByAgent[1] +
      m6W1Breakdown.sumInvestmentByAgent[2];
    expect(Math.abs(slotSum - m6W1Breakdown.sumInvestment)).toBeLessThanOrEqual(0.02);

    // Global baseline toggle (applyInvestments = false) zeroes sumInvestment without erasing saved investments
    engine.setInvestments({ miyabi: { mindscape: 6, hasSigWEngine: true } }, false);
    const disabledBreakdown = engine.getTeamBreakdown(teamId)!;
    expect(disabledBreakdown.sumInvestment).toBe(0);
    expect(disabledBreakdown.sumInvestmentByAgent).toEqual([0, 0, 0]);
    expect(disabledBreakdown.totalStrength).toBeCloseTo(
      baseBreakdown.totalStrength,
      5
    );
  });

  it('evaluates A-rank M6 W5 as exact 0 baseline, monotonically penalizes M0..M5 & W0..W4, and guards tagsToAdd on missing tiers', () => {
    const miyabiBase = CANONICAL_CHARACTERS.find((c) => c.id === 'miyabi')!;
    const astraBase = CANONICAL_CHARACTERS.find((c) => c.id === 'astra-yao')!;
    const nicoleBase = CANONICAL_CHARACTERS.find((c) => c.id === 'nicole')!;

    const customNicole: Character = {
      ...nicoleBase,
      investmentModifiers: {
        sigWEngineName: 'The Vault (Custom)',
        sigWEngine: {
          summary: '+0.20 base & +24% Team DMG + VaultAmpTag',
          baseStrengthDelta: 0.2,
          tagsToAdd: ['VaultAmpTag'],
          effects: [
            {
              type: 'statEffect',
              label: 'Vault Team DMG Bonus',
              scope: 'team',
              stat: 'dmgBonusPct',
              amount: 24,
            },
          ],
        },
        wEnginePhases: {
          2: { summary: 'W2 Overclock', baseStrengthDelta: 0.03 },
          3: { summary: 'W3 Overclock', baseStrengthDelta: 0.03 },
          4: { summary: 'W4 Overclock', baseStrengthDelta: 0.03 },
          5: { summary: 'W5 Overclock', baseStrengthDelta: 0.03 },
        },
        mindscapes: {
          1: {
            summary: 'M1 DEF Shred + guarded tag',
            baseStrengthDelta: 0.1,
            tagsToAdd: ['MissingTierTagShouldNeverInject'],
            effects: [
              {
                type: 'statEffect',
                label: 'M1 Team DEF Shred',
                scope: 'team',
                stat: 'defShredPct',
                amount: 10,
              },
            ],
          },
          2: {
            summary: 'M2 Flat Energy/Tempo Value',
            effects: [{ type: 'flat', label: 'M2 Flat', value: 0.15 }],
          },
          3: {
            summary: 'M3 Skill Levels +2',
            baseStrengthDelta: 0.08,
          },
          4: {
            summary: 'M4 Formula Radius/Uptime',
            effects: [
              {
                type: 'formula',
                label: 'M4 Formula',
                expression: 'NumAnomaly >= 1 ? 0.12 : 0.05',
              },
            ],
          },
          5: {
            summary: 'M5 Skill Levels +2',
            baseStrengthDelta: 0.1,
          },
          6: {
            summary: 'M6 Team CRIT Rate +15%',
            effects: [
              {
                type: 'statEffect',
                label: 'M6 Team CRIT Rate',
                scope: 'team',
                stat: 'critRatePct',
                amount: 15,
              },
            ],
          },
        },
      },
    };

    const customAstra: Character = {
      ...astraBase,
      teamSynergy: [
        ...astraBase.teamSynergy,
        {
          type: 'formula',
          label: 'Reacts to VaultAmpTag',
          expression: "Tags.includes('VaultAmpTag') * 1.5",
        },
        {
          type: 'formula',
          label: 'Detects leaked missing-tier tag',
          expression: "Tags.includes('MissingTierTagShouldNeverInject') * 5",
        },
      ],
    };

    // Baseline engine with NO investmentModifiers on Nicole (proves M6 W5 produces zero inflation)
    const unmodTrio = [miyabiBase, customAstra, nicoleBase];
    const baselineRefEngine = createOptimizerEngine();
    baselineRefEngine.init(
      unmodTrio,
      unmodTrio.map((c) => c.id),
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold
    );
    const refBreakdown = baselineRefEngine.getTeamBreakdown(0)!;

    const trio = [miyabiBase, customAstra, customNicole];
    const engine = createOptimizerEngine();
    engine.init(
      trio,
      trio.map((c) => c.id),
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      {
        investments: {},
        applyInvestments: true,
      }
    );

    // 1. Default A-rank M6 W5 produces exact sumInvestment === 0 & exact baseline strength
    const defaultM6W5 = engine.getTeamBreakdown(0)!;
    expect(defaultM6W5.sumInvestment).toBe(0);
    expect(defaultM6W5.sumInvestmentByAgent).toEqual([0, 0, 0]);
    expect(defaultM6W5.totalStrength).toBe(refBreakdown.totalStrength);
    const nicoleSlot = defaultM6W5.characterIds.indexOf('nicole');
    expect(nicoleSlot).toBeGreaterThanOrEqual(0);
    expect(defaultM6W5.investmentDetailsByAgent?.[nicoleSlot]).toMatchObject({
      characterId: 'nicole',
      rank: 'A',
      baselineMindscape: 6,
      baselineWEnginePhase: 5,
      mindscape: 6,
      wEnginePhase: 5,
      hasSigWEngine: true,
      isModified: false,
      summaryLabel: 'M6W5 Baseline',
      totalDelta: 0,
      entries: [],
    });

    // Explicit M6 W5 matches default M6 W5
    engine.setInvestments(
      { nicole: { mindscape: 6, wEnginePhase: 5, hasSigWEngine: true } },
      true
    );
    const explicitM6W5 = engine.getTeamBreakdown(0)!;
    expect(explicitM6W5.sumInvestment).toBe(0);
    expect(explicitM6W5.totalStrength).toBe(refBreakdown.totalStrength);

    // 2. Monotonic increase from M0W5 -> M1W5 -> ... -> M6W5 = 0
    const byMindscape: Record<MindscapeLevel, number> = {
      0: 0,
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
      6: 0,
    };
    for (const m of [0, 1, 2, 3, 4, 5, 6] as MindscapeLevel[]) {
      engine.setInvestments(
        { nicole: { mindscape: m, wEnginePhase: 5, hasSigWEngine: true } },
        true
      );
      const bd = engine.getTeamBreakdown(0)!;
      byMindscape[m] = bd.sumInvestment;
      // Missing tiers must NEVER inject MissingTierTagShouldNeverInject into team.Tags
      expect(bd.sum3bTeamSynergy).toBeCloseTo(refBreakdown.sum3bTeamSynergy, 5);
    }

    expect(byMindscape[0]).toBeLessThan(byMindscape[1]);
    expect(byMindscape[1]).toBeLessThan(byMindscape[2]);
    expect(byMindscape[2]).toBeLessThan(byMindscape[3]);
    expect(byMindscape[3]).toBeLessThan(byMindscape[4]);
    expect(byMindscape[4]).toBeLessThan(byMindscape[5]);
    expect(byMindscape[5]).toBeLessThan(0);
    expect(byMindscape[6]).toBe(0);

    // Monotonic increase across A-rank W0 -> W1 -> W2 -> W3 -> W4 -> W5 = 0 at M6
    const byWPhase: number[] = [];
    for (const w of [0, 1, 2, 3, 4, 5] as WEnginePhase[]) {
      engine.setInvestments(
        { nicole: { mindscape: 6, wEnginePhase: w, hasSigWEngine: w >= 1 } },
        true
      );
      const bd = engine.getTeamBreakdown(0)!;
      byWPhase.push(bd.sumInvestment);
      // Missing W1 must never inject bonus tagsToAdd either
      expect(bd.sum3bTeamSynergy).toBeCloseTo(refBreakdown.sum3bTeamSynergy, 5);
    }
    for (let w = 1; w <= 5; w++) {
      expect(byWPhase[w - 1]!).toBeLessThan(byWPhase[w]!);
    }
    expect(byWPhase[5]).toBe(0);

    // 3. Verify M0 W5 equals exact -(M1..M6) using breakdown entries
    engine.setInvestments(
      { nicole: { mindscape: 0, wEnginePhase: 5, hasSigWEngine: true } },
      true
    );
    const m0W5Breakdown = engine.getTeamBreakdown(0)!;
    const m0NicoleDetail = m0W5Breakdown.investmentDetailsByAgent![nicoleSlot]!;
    expect(m0NicoleDetail.summaryLabel).toBe('Missing M1–M6');
    expect(m0NicoleDetail.entries).toHaveLength(6);
    expect(
      m0NicoleDetail.entries.every(
        (e) => e.sign === -1 && e.mode === 'missing-penalty' && e.delta < 0
      )
    ).toBe(true);
    const sumOfSixEntries = roundToCent(
      m0NicoleDetail.entries.reduce((acc, e) => acc + e.delta, 0)
    );
    expect(m0W5Breakdown.sumInvestment).toBeCloseTo(sumOfSixEntries, 1);

    // Guard check on resolveActiveInvestmentModifiers directly (W0 misses W1..W5 without tags)
    const resolvedM0W0 = resolveActiveInvestmentModifiers(
      customNicole,
      { mindscape: 0, wEnginePhase: 0, hasSigWEngine: false },
      true
    );
    expect(resolvedM0W0.tagsToAdd).toEqual([]);
    expect(resolvedM0W0.effects).toEqual([]);
    expect(resolvedM0W0.missingEffects.length).toBeGreaterThan(0);
    expect(resolvedM0W0.baseStrengthDelta).toBeCloseTo(
      -(0.1 + 0.08 + 0.1 + 0.2 + 0.03 * 4),
      5
    );
    expect(
      resolvedM0W0.activeEntries.every(
        (e) => e.sign === -1 && e.mode === 'missing-penalty'
      )
    ).toBe(true);

    // 4. Explicit custom W0 baseline verifies W1 bonus injects VaultAmpTag positively
    const customBaselineNicole: Character = {
      ...customNicole,
      investmentModifiers: {
        ...customNicole.investmentModifiers,
        baselineInvestment: {
          mindscape: 6,
          wEnginePhase: 0,
          hasSigWEngine: false,
        },
      },
    };
    const w0BaseEngine = createOptimizerEngine();
    w0BaseEngine.init(
      [miyabiBase, customAstra, customBaselineNicole],
      ['miyabi', 'astra-yao', 'nicole'],
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      {
        investments: {
          nicole: { mindscape: 6, wEnginePhase: 1, hasSigWEngine: true },
        },
        applyInvestments: true,
      }
    );
    const bonusSlot = w0BaseEngine
      .getTeamBreakdown(0)!
      .characterIds.indexOf('nicole');
    const w0BaseW1 = w0BaseEngine.getTeamBreakdown(0)!;
    expect(w0BaseW1.sum3bTeamSynergy).toBeCloseTo(
      refBreakdown.sum3bTeamSynergy + 1.5,
      5
    );
    expect(w0BaseW1.investmentDetailsByAgent![bonusSlot]!).toMatchObject({
      summaryLabel: 'W1',
    });

    // 5. Verify M4 W5 subtracts M5 + M6, and M4 W0 subtracts (M5 + M6 + W1..W5)
    engine.setInvestments(
      { nicole: { mindscape: 4, wEnginePhase: 5, hasSigWEngine: true } },
      true
    );
    const m4W5Breakdown = engine.getTeamBreakdown(0)!;
    const m4Penalty = m4W5Breakdown.sumInvestment;
    expect(m4Penalty).toBeLessThan(0);
    expect(m4W5Breakdown.investmentDetailsByAgent![nicoleSlot]!.summaryLabel).toBe(
      'Missing M5–M6'
    );
    expect(
      m4W5Breakdown.investmentDetailsByAgent![nicoleSlot]!.entries.map((e) => e.key)
    ).toEqual([5, 6]);

    engine.setInvestments(
      { nicole: { mindscape: 4, wEnginePhase: 0, hasSigWEngine: false } },
      true
    );
    const m4W0Breakdown = engine.getTeamBreakdown(0)!;
    expect(m4W0Breakdown.sumInvestment).toBeCloseTo(
      roundToCent(m4Penalty + byWPhase[0]!),
      1
    );
    const m4W0Detail = m4W0Breakdown.investmentDetailsByAgent![nicoleSlot]!;
    expect(m4W0Detail.summaryLabel).toBe('Missing M5–M6 + Missing W1–W5');
    expect(m4W0Detail.entries.every((e) => e.sign === -1 && e.mode === 'missing-penalty')).toBe(
      true
    );

    // Solo preview helper reports exact negative base/flat/self deltas & team-scaled flags
    const resolvedM4W5 = resolveActiveInvestmentModifiers(
      customNicole,
      { mindscape: 4, wEnginePhase: 5, hasSigWEngine: true },
      true
    );
    const soloM4W5 = previewInvestmentSoloImpact(customNicole, resolvedM4W5);
    expect(soloM4W5.soloDelta).toBe(-0.1);
    expect(soloM4W5.deltaByEntryKey[5]).toBe(-0.1);
    expect(soloM4W5.hasTeamScaledEffects).toBe(true);
    expect(soloM4W5.teamScaledEntryKeys).toContain(6);

    // 6. applyInvestments = false restores exact M6 W5 baseline even with M0 W0 saved
    engine.setInvestments(
      { nicole: { mindscape: 0, wEnginePhase: 0, hasSigWEngine: false } },
      false
    );
    const globalBaseline = engine.getTeamBreakdown(0)!;
    expect(globalBaseline.sumInvestment).toBe(0);
    expect(globalBaseline.totalStrength).toBe(refBreakdown.totalStrength);
  });

  it('formats investment summary labels cleanly across S-rank and A-rank levels including W0-W5', () => {
    expect(formatInvestmentSummaryLabel('S', { mindscape: 0, wEnginePhase: 0, hasSigWEngine: false })).toBe('M0 Baseline');
    expect(formatInvestmentSummaryLabel('S', { mindscape: 1, wEnginePhase: 0, hasSigWEngine: false })).toBe('M1');
    expect(formatInvestmentSummaryLabel('S', { mindscape: 2, wEnginePhase: 0, hasSigWEngine: false })).toBe('M1–M2');
    expect(formatInvestmentSummaryLabel('S', { mindscape: 0, wEnginePhase: 1, hasSigWEngine: true })).toBe('W1');
    expect(formatInvestmentSummaryLabel('S', { mindscape: 0, wEnginePhase: 5, hasSigWEngine: true })).toBe('W1–W5');
    expect(formatInvestmentSummaryLabel('S', { mindscape: 2, wEnginePhase: 3, hasSigWEngine: true })).toBe('M1–M2 + W1–W3');

    expect(formatInvestmentSummaryLabel('A', { mindscape: 6, wEnginePhase: 5, hasSigWEngine: true })).toBe('M6W5 Baseline');
    expect(formatInvestmentSummaryLabel('A', { mindscape: 5, wEnginePhase: 5, hasSigWEngine: true })).toBe('Missing M6');
    expect(formatInvestmentSummaryLabel('A', { mindscape: 4, wEnginePhase: 5, hasSigWEngine: true })).toBe('Missing M5–M6');
    expect(formatInvestmentSummaryLabel('A', { mindscape: 0, wEnginePhase: 5, hasSigWEngine: true })).toBe('Missing M1–M6');
    expect(formatInvestmentSummaryLabel('A', { mindscape: 6, wEnginePhase: 0, hasSigWEngine: false })).toBe('Missing W1–W5');
    expect(formatInvestmentSummaryLabel('A', { mindscape: 6, wEnginePhase: 2, hasSigWEngine: true })).toBe('Missing W3–W5');
    expect(formatInvestmentSummaryLabel('A', { mindscape: 4, wEnginePhase: 0, hasSigWEngine: false })).toBe('Missing M5–M6 + Missing W1–W5');
  });

  it('produces bit-for-bit identical strengths between incremental setInvestments and full cold OptimizerEngine init for both S-rank and A-rank', () => {
    const baseSubset = CANONICAL_CHARACTERS.slice(0, 14);
    const sTarget = baseSubset.find((c) => c.rank === 'S')!;
    const aTarget = baseSubset.find((c) => c.rank === 'A')!;
    const subset: Character[] = baseSubset.map((c) => {
      if (c.id === sTarget.id) {
        return {
          ...c,
          investmentModifiers: {
            sigWEngineName: 'Synthetic S Sig',
            sigWEngine: {
              baseStrengthDelta: 0.25,
              effects: [
                {
                  type: 'statEffect',
                  scope: 'self',
                  stat: 'critDmgPct',
                  amount: 35,
                },
              ],
            },
            mindscapes: {
              1: { baseStrengthDelta: 0.15 },
              2: {
                effects: [
                  {
                    type: 'statEffect',
                    scope: 'team',
                    stat: 'dmgBonusPct',
                    amount: 15,
                  },
                ],
              },
              6: { effects: [{ type: 'flat', value: 0.6 }] },
            },
          },
        };
      }
      if (c.id === aTarget.id) {
        return {
          ...c,
          investmentModifiers: {
            sigWEngineName: 'Synthetic A Sig',
            sigWEngine: {
              baseStrengthDelta: 0.2,
              tagsToAdd: ['SyntheticATag'],
              effects: [
                {
                  type: 'statEffect',
                  scope: 'team',
                  stat: 'atkPct',
                  amount: 12,
                },
              ],
            },
            mindscapes: {
              1: { baseStrengthDelta: 0.1 },
              2: { effects: [{ type: 'flat', value: 0.12 }] },
              3: { baseStrengthDelta: 0.08 },
              4: {
                effects: [
                  {
                    type: 'formula',
                    expression: 'TotalDamageFocus * 0.05',
                  },
                ],
              },
              5: { baseStrengthDelta: 0.08 },
              6: {
                effects: [
                  {
                    type: 'statEffect',
                    scope: 'team',
                    stat: 'critRatePct',
                    amount: 12,
                  },
                ],
              },
            },
          },
        };
      }
      return c;
    });

    const builtIds = subset.slice(0, 9).map((c) => c.id);
    const incrementalEngine = createOptimizerEngine();
    incrementalEngine.init(subset, builtIds);

    const scenarios: Array<{
      investments: Record<string, AgentInvestment>;
      applyInvestments: boolean;
    }> = [
      {
        investments: {
          [sTarget.id]: { mindscape: 2, hasSigWEngine: true },
          [aTarget.id]: { mindscape: 0, hasSigWEngine: false },
        },
        applyInvestments: true,
      },
      {
        investments: {
          [sTarget.id]: { mindscape: 6, hasSigWEngine: true },
          [aTarget.id]: { mindscape: 4, hasSigWEngine: true },
        },
        applyInvestments: true,
      },
      {
        investments: {
          [sTarget.id]: { mindscape: 0, hasSigWEngine: false },
          [aTarget.id]: { mindscape: 6, hasSigWEngine: true },
        },
        applyInvestments: true,
      },
      {
        investments: {
          [sTarget.id]: { mindscape: 6, hasSigWEngine: true },
          [aTarget.id]: { mindscape: 1, hasSigWEngine: true },
        },
        applyInvestments: false,
      },
      {
        investments: {
          [sTarget.id]: { mindscape: 1, hasSigWEngine: false },
          [aTarget.id]: { mindscape: 3, hasSigWEngine: false },
        },
        applyInvestments: true,
      },
    ];

    for (const scenario of scenarios) {
      incrementalEngine.setInvestments(
        scenario.investments,
        scenario.applyInvestments
      );

      const coldEngine = createOptimizerEngine();
      coldEngine.init(
        subset,
        builtIds,
        [],
        DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
        {
          investments: scenario.investments,
          applyInvestments: scenario.applyInvestments,
        }
      );

      const incTeams = incrementalEngine
        .queryTeams({
          onlyIncludeBuilt: false,
          onlyIncludeReleased: false,
          offset: 0,
          limit: 1000,
        })
        .teams.slice()
        .sort((a, b) => a.teamId - b.teamId);
      const coldTeams = coldEngine
        .queryTeams({
          onlyIncludeBuilt: false,
          onlyIncludeReleased: false,
          offset: 0,
          limit: 1000,
        })
        .teams.slice()
        .sort((a, b) => a.teamId - b.teamId);

      expect(incTeams.length).toBe(coldTeams.length);
      for (let i = 0; i < incTeams.length; i++) {
        expect(incTeams[i]!.teamId).toBe(coldTeams[i]!.teamId);
        expect(incTeams[i]!.characterIds).toEqual(coldTeams[i]!.characterIds);
        expect(incTeams[i]!.totalStrength).toBe(coldTeams[i]!.totalStrength);
      }

      const incTier = computeTierList(incrementalEngine, DEFAULT_TIER_LIST_PARAMS);
      const coldTier = computeTierList(coldEngine, DEFAULT_TIER_LIST_PARAMS);
      expect(incTier.entries.map((e) => e.tierScore)).toEqual(
        coldTier.entries.map((e) => e.tierScore)
      );
    }
  });

  it('evaluates live sandbox teams and runs A/B balance diffs without mutating the baseline engine', () => {
    const subset = CANONICAL_CHARACTERS.slice(0, 12);
    const baselineEngine = createOptimizerEngine();
    baselineEngine.init(subset, subset.map((c) => c.id));

    const preTier = computeTierList(baselineEngine, DEFAULT_TIER_LIST_PARAMS);

    const sandboxEffects: EffectBlock[] = [
      {
        type: 'statEffect',
        label: 'Sandbox DMG +30%',
        scope: 'team',
        stat: 'dmgBonusPct',
        amount: 30,
      },
      {
        type: 'formula',
        label: 'Sandbox Formula Bonus',
        expression: 'NumFire >= 0 ? 0.5 : 0',
      },
    ];

    const sandbox = evaluateSandboxTeam(baselineEngine, {
      characterIds: [subset[0]!.id, subset[1]!.id, subset[2]!.id],
      effects: sandboxEffects,
      slotInvestments: {
        [subset[0]!.id]: { mindscape: 1, hasSigWEngine: true },
      },
      applyInvestments: true,
    });

    expect(sandbox.orderedCharacterIds).toHaveLength(3);
    expect(sandbox.sandboxEffectsScore).toBeGreaterThan(0);
    expect(sandbox.effectEvaluations).toHaveLength(2);
    expect(sandbox.teamVariables.length).toBeGreaterThan(5);
    expect(sandbox.perCharVariables).toHaveLength(3);

    const buffedChars = subset.map((c, idx) =>
      idx === 0 ? { ...c, baseStrength: c.baseStrength + 1.5 } : c
    );
    const diff = runAbBalanceDiff(baselineEngine, {
      draftCharacters: buffedChars,
      draftCalibrationOverrides: { dmgBonusPct: 0.02 },
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
    });

    expect(diff.tierMovers.length).toBeGreaterThan(0);
    expect(diff.topTeamShakeups.length).toBeGreaterThan(0);

    // Baseline engine remained strictly untouched
    const postTier = computeTierList(baselineEngine, DEFAULT_TIER_LIST_PARAMS);
    expect(postTier.entries.map((e) => e.tierScore)).toEqual(
      preTier.entries.map((e) => e.tierScore)
    );
  });

  it('supports per-character M6W1 free baseline (Pyrois style: M6W1 = 0, M6W0 < 0, M0W0 < M6W0, zero tag leakage, cold/incremental parity)', () => {
    const miyabiBase = CANONICAL_CHARACTERS.find((c) => c.id === 'miyabi')!;
    const astraBase = CANONICAL_CHARACTERS.find((c) => c.id === 'astra-yao')!;
    const pyroisBase = CANONICAL_CHARACTERS.find((c) => c.id === 'pyrois')!;

    const pyroisM6W1: Character = {
      ...pyroisBase,
      investmentModifiers: {
        sigWEngineName: 'Solaris Edge (Synthetic)',
        baselineInvestment: { mindscape: 6, hasSigWEngine: true },
        isFreeInvestment: true,
        sigWEngine: {
          summary: 'Free W1 Sig',
          baseStrengthDelta: 0.3,
          tagsToAdd: ['FreeSigTagNeverLeak'],
          effects: [
            {
              type: 'statEffect',
              scope: 'self',
              stat: 'critDmgPct',
              amount: 30,
            },
          ],
        },
        mindscapes: {
          1: { baseStrengthDelta: 0.15, tagsToAdd: ['FreeM1TagNeverLeak'] },
          2: { baseStrengthDelta: 0.2 },
          3: { baseStrengthDelta: 0.08 },
          4: { baseStrengthDelta: 0.12 },
          5: { baseStrengthDelta: 0.08 },
          6: {
            baseStrengthDelta: 0.35,
            effects: [
              {
                type: 'statEffect',
                scope: 'team',
                stat: 'dmgBonusPct',
                amount: 15,
              },
            ],
          },
        },
      },
    };

    const tagDetectorAstra: Character = {
      ...astraBase,
      teamSynergy: [
        ...astraBase.teamSynergy,
        {
          type: 'formula',
          label: 'Detects leaked missing baseline tags',
          expression:
            "(Tags.includes('FreeSigTagNeverLeak') + Tags.includes('FreeM1TagNeverLeak')) * 10",
        },
      ],
    };

    expect(defaultInvestmentForCharacter(pyroisM6W1)).toEqual({
      mindscape: 6,
      wEnginePhase: 1,
      hasSigWEngine: true,
    });
    expect(isFreeInvestmentCharacter(pyroisM6W1)).toBe(true);
    expect(
      formatInvestmentSummaryLabel(
        'S',
        { mindscape: 6, hasSigWEngine: true },
        { mindscape: 6, hasSigWEngine: true }
      )
    ).toBe('M6W1 Baseline');
    expect(
      formatInvestmentSummaryLabel(
        'S',
        { mindscape: 6, hasSigWEngine: false },
        { mindscape: 6, hasSigWEngine: true }
      )
    ).toBe('Missing W1');
    expect(
      formatInvestmentSummaryLabel(
        'S',
        { mindscape: 0, hasSigWEngine: false },
        { mindscape: 6, hasSigWEngine: true }
      )
    ).toBe('Missing M1–M6 + Missing W1');

    // Reference engine without investmentModifiers on Pyrois
    const refEngine = createOptimizerEngine();
    refEngine.init([miyabiBase, tagDetectorAstra, { ...pyroisBase, investmentModifiers: undefined }], [
      'miyabi',
      'astra-yao',
      'pyrois',
    ]);
    const refBreakdown = refEngine.getTeamBreakdown(0)!;

    const engine = createOptimizerEngine();
    engine.init(
      [miyabiBase, tagDetectorAstra, pyroisM6W1],
      ['miyabi', 'astra-yao', 'pyrois'],
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      { investments: {}, applyInvestments: true }
    );

    // 1. Default M6W1 produces exact 0.00 delta & exact baseline strength
    const bdDefault = engine.getTeamBreakdown(0)!;
    const pSlot = bdDefault.characterIds.indexOf('pyrois');
    expect(bdDefault.sumInvestment).toBe(0);
    expect(bdDefault.totalStrength).toBe(refBreakdown.totalStrength);
    expect(bdDefault.investmentDetailsByAgent?.[pSlot]).toMatchObject({
      baselineMindscape: 6,
      baselineHasSigWEngine: true,
      mindscape: 6,
      hasSigWEngine: true,
      isModified: false,
      summaryLabel: 'M6W1 Baseline',
      totalDelta: 0,
      entries: [],
    });

    // 2. M6W0 subtracts W1 penalty cleanly without leaking tags
    engine.setInvestments({ pyrois: { mindscape: 6, hasSigWEngine: false } }, true);
    const bdM6W0 = engine.getTeamBreakdown(0)!;
    expect(bdM6W0.sumInvestment).toBeLessThan(0);
    expect(bdM6W0.sum3bTeamSynergy).toBe(refBreakdown.sum3bTeamSynergy);
    expect(bdM6W0.investmentDetailsByAgent?.[pSlot]?.summaryLabel).toBe('Missing W1');
    expect(bdM6W0.investmentDetailsByAgent?.[pSlot]?.entries).toHaveLength(1);
    expect(bdM6W0.investmentDetailsByAgent?.[pSlot]?.entries[0]).toMatchObject({
      key: 'sigWEngine',
      sign: -1,
      mode: 'missing-penalty',
    });

    // 3. M0W1 subtracts M1..M6 cleanly without leaking tags
    engine.setInvestments({ pyrois: { mindscape: 0, hasSigWEngine: true } }, true);
    const bdM0W1 = engine.getTeamBreakdown(0)!;
    expect(bdM0W1.sumInvestment).toBeLessThan(0);
    expect(bdM0W1.sum3bTeamSynergy).toBe(refBreakdown.sum3bTeamSynergy);
    expect(bdM0W1.investmentDetailsByAgent?.[pSlot]?.summaryLabel).toBe('Missing M1–M6');

    // 4. M0W0 < M6W0 and M0W0 < M0W1 (subtracts both M1..M6 and W1)
    engine.setInvestments({ pyrois: { mindscape: 0, hasSigWEngine: false } }, true);
    const bdM0W0 = engine.getTeamBreakdown(0)!;
    expect(bdM0W0.sumInvestment).toBeLessThan(bdM6W0.sumInvestment);
    expect(bdM0W0.sumInvestment).toBeLessThan(bdM0W1.sumInvestment);
    expect(bdM0W0.sum3bTeamSynergy).toBe(refBreakdown.sum3bTeamSynergy);
    expect(bdM0W0.investmentDetailsByAgent?.[pSlot]?.summaryLabel).toBe(
      'Missing M1–M6 + Missing W1'
    );

    // 5. Cold init matches incremental setInvestments bit-for-bit
    const coldEngine = createOptimizerEngine();
    coldEngine.init(
      [miyabiBase, tagDetectorAstra, pyroisM6W1],
      ['miyabi', 'astra-yao', 'pyrois'],
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      {
        investments: { pyrois: { mindscape: 0, hasSigWEngine: false } },
        applyInvestments: true,
      }
    );
    expect(coldEngine.getTeamBreakdown(0)!.totalStrength).toBe(bdM0W0.totalStrength);
    expect(coldEngine.getTeamBreakdown(0)!.sumInvestment).toBe(bdM0W0.sumInvestment);
  });

  it('computes holistic Horizontal + Vertical General Pull Advisor accurately, fast, and without mutating engine state', () => {
    // Use canonical 64 characters with 18 built agents (including a synthetic M6W1 free Pyrois)
    const roster: Character[] = CANONICAL_CHARACTERS.map((c) =>
      c.id === 'pyrois'
        ? {
            ...c,
            investmentModifiers: {
              ...c.investmentModifiers,
              baselineInvestment: { mindscape: 6, hasSigWEngine: true },
              isFreeInvestment: true,
            },
          }
        : c
    );
    const builtIds = [
      'miyabi',
      'yanagi',
      'astra-yao',
      'yuzuha',
      'nicole',
      'soukaku',
      'trigger',
      'evelyn',
      'lighter',
      'lycaon',
      'caesar',
      'burnice',
      'vivian',
      'yixuan',
      'lucy',
      'piper',
      'pyrois',
      'anby',
    ];
    const initialInvestments: Record<string, AgentInvestment> = {
      nicole: { mindscape: 4, hasSigWEngine: false },
      miyabi: { mindscape: 0, hasSigWEngine: false },
    };

    const engine = createOptimizerEngine();
    engine.init(
      roster,
      builtIds,
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      { investments: initialInvestments, applyInvestments: true }
    );

    // Snapshot engine state before advisor run
    const preStrengths = new Float64Array(engine.getTeamStrengths());
    const preInvestments = { ...engine.getInvestments() };
    const preApply = engine.getApplyInvestments();
    const preBuilt = engine.getBuiltIds();

    const advisor = computeGeneralPullAdvisor(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      includeHorizontal: true,
      includeVertical: true,
    });
    const singleAgentAdvisor = computeGeneralPullAdvisor(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      includeHorizontal: true,
      includeVertical: true,
      includeSynergyDuos: false,
    });

    expect(advisor.baselineSlotCount).toBe(3);
    expect(advisor.baselineTop3Strength).toBeGreaterThan(30);
    expect(advisor.baselinePeakStrength).toBeGreaterThan(10);
    expect(advisor.baselineTop3Lineup?.assignments).toHaveLength(3);
    expect(
      advisor.horizontalOptions.filter((o) => o.pullCost <= 1).length
    ).toBe(roster.length - builtIds.length);
    expect(
      advisor.horizontalOptions.some(
        (o) => o.pullCost > 1 && o.pullCost < 2 && o.costLabel === '~156 pulls'
      )
    ).toBe(true);
    expect(
      advisor.horizontalOptions.some(
        (o) => o.pullCost === 2 && o.costLabel === '~187 pulls'
      )
    ).toBe(true);
    expect(advisor.verticalOptions.length).toBeGreaterThan(0);
    expect(advisor.options.length).toBe(
      advisor.horizontalOptions.length + advisor.verticalOptions.length
    );
    expect(advisor.synergyDuos?.length).toBeGreaterThan(0);
    expect(singleAgentAdvisor.synergyDuos).toBeUndefined();
    expect(singleAgentAdvisor.options).toEqual(advisor.options);

    // Performance budgets scale cleanly with unbuilt roster size U and S-rank duo pairs C(U_S, 2)
    const builtSet = new Set(builtIds);
    const unbuiltCount = roster.length - builtIds.length;
    const unbuiltSRanks = roster.filter(
      (c) =>
        !builtSet.has(c.id) &&
        c.rank === 'S' &&
        !c.investmentModifiers?.isFreeInvestment
    ).length;
    const duoPairCount = (unbuiltSRanks * (unbuiltSRanks - 1)) / 2;
    const maxSingleAgentMs = 300 + unbuiltCount * 10;
    const maxWithDuosMs = maxSingleAgentMs + duoPairCount * 0.45;
    expect(singleAgentAdvisor.computeTimeMs).toBeLessThan(maxSingleAgentMs);
    expect(advisor.computeTimeMs).toBeLessThan(maxWithDuosMs);

    // Free M6W1 Pyrois must NOT have vertical upgrade options
    expect(
      advisor.verticalOptions.some((o) => o.characterId === 'pyrois')
    ).toBe(false);

    // Built S-rank Miyabi at M0W0 should have +W1 (~62 pulls), M0->M1 (~93 pulls), M0W0->M1W1 (~156 pulls), and M0->M2 (~187 pulls)
    const miyabiVert = advisor.verticalOptions.filter(
      (o) => o.characterId === 'miyabi'
    );
    expect(miyabiVert.map((o) => o.upgradeKind).sort()).toEqual([
      'comboUpgrade',
      'mindscape',
      'mindscapeJump',
      'sigWEngine',
    ]);
    const miyabiW1 = miyabiVert.find((o) => o.upgradeKind === 'sigWEngine')!;
    expect(miyabiW1.pullCost).toBe(LIMITED_WENGINE_PULL_COST);
    expect(miyabiW1.deltaTop3PerPull).toBe(
      roundToCent(miyabiW1.deltaTop3Strength / LIMITED_WENGINE_PULL_COST)
    );
    expect(miyabiW1.topImprovedTeams.length).toBeGreaterThan(0);

    // Built A-rank Nicole at M4W0 should have W0->W5 (5 A-Rank W-Engines) and M4->M6 (2 pulls)
    const nicoleVert = advisor.verticalOptions.filter(
      (o) => o.characterId === 'nicole'
    );
    const nicoleM6 = nicoleVert.find((o) => o.upgradeKind === 'mindscapeJump')!;
    expect(nicoleM6.pullCost).toBe(2);
    expect(nicoleM6.toInvestment).toEqual({
      mindscape: 6,
      wEnginePhase: 0,
      hasSigWEngine: false,
    });
    const nicoleW5 = nicoleVert.find((o) => o.upgradeKind === 'sigWEngine')!;
    expect(nicoleW5.label).toBe('W0→W5');
    expect(nicoleW5.pullCost).toBe(5);
    expect(nicoleW5.toInvestment).toEqual({
      mindscape: 4,
      wEnginePhase: 5,
      hasSigWEngine: true,
    });

    // Exact mathematical parity check against brute-force coldEngine for Miyabi +W1
    const coldEngine = createOptimizerEngine();
    coldEngine.init(
      roster,
      builtIds,
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      {
        investments: {
          ...initialInvestments,
          miyabi: { mindscape: 0, hasSigWEngine: true },
        },
        applyInvestments: true,
      }
    );
    const coldTop3 = solveDistinctTeams(coldEngine, {
      slots: [
        { id: 'n1', name: 'S1', weak: [], resistant: [], effects: [] },
        { id: 'n2', name: 'S2', weak: [], resistant: [], effects: [] },
        { id: 'n3', name: 'S3', weak: [], resistant: [], effects: [] },
      ],
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
      maxOptions: 1,
    }).combinations[0]!;
    expect(miyabiW1.newTop3Strength).toBe(roundToCent(coldTop3.totalStrength));

    // Verify sorting order on unified options (deltaAccountStrengthPerPull descending)
    for (let i = 1; i < advisor.options.length; i++) {
      expect(
        (advisor.options[i - 1]!.deltaAccountStrengthPerPull ?? 0) >=
          (advisor.options[i]!.deltaAccountStrengthPerPull ?? 0)
      ).toBe(true);
    }

    // Engine state MUST remain bit-for-bit unmutated!
    expect(engine.getInvestments()).toEqual(preInvestments);
    expect(engine.getApplyInvestments()).toBe(preApply);
    expect(engine.getBuiltIds()).toEqual(preBuilt);
    const postStrengths = engine.getTeamStrengths();
    for (let t = 0; t < preStrengths.length; t++) {
      expect(postStrengths[t]).toBe(preStrengths[t]);
    }

    // Small built roster (8 built agents -> 2 baseline squads; horizontal candidate unlocks 3rd squad!)
    const smallEngine = createOptimizerEngine();
    smallEngine.init(roster.slice(0, 14), roster.slice(0, 8).map((c) => c.id));
    const smallAdvisor = computeGeneralPullAdvisor(smallEngine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
    });
    expect(smallAdvisor.baselineSlotCount).toBe(2);
    expect(
      smallAdvisor.horizontalOptions.every(
        (o) => o.evaluatedSlotCount === 3 && o.unlockedNewSquadSlot
      )
    ).toBe(true);
    expect(
      smallAdvisor.verticalOptions.every(
        (o) => o.evaluatedSlotCount === 2 && !o.unlockedNewSquadSlot
      )
    ).toBe(true);
  });

  it('evaluates Endgame vertical upgrades (including tagsToAdd) and investment-aware What-If without mutating engine state', () => {
    const subset = CANONICAL_CHARACTERS.slice(0, 16).map((c) =>
      c.id === 'nicole'
        ? {
            ...c,
            investmentModifiers: {
              ...c.investmentModifiers,
              sigWEngineName: 'Vault Tag Test',
              sigWEngine: {
                summary: '+0.25 + VaultEndgameTag',
                baseStrengthDelta: 0.25,
                tagsToAdd: ['VaultEndgameTag'],
              },
            },
          }
        : c
    );
    const builtIds = subset.slice(0, 12).map((c) => c.id);
    const unbuiltId = subset.find((c) => c.rank === 'S' && !builtIds.includes(c.id))!.id;
    const builtTargetId = subset.find((c) => c.rank === 'S' && builtIds.includes(c.id))!.id;
    const nicoleIncluded = builtIds.includes('nicole');

    const initInv: Record<string, AgentInvestment> = {
      [builtTargetId]: { mindscape: 0, wEnginePhase: 0, hasSigWEngine: false },
      nicole: { mindscape: 6, wEnginePhase: 0, hasSigWEngine: false },
    };
    const engine = createOptimizerEngine();
    engine.init(
      subset,
      builtIds,
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      { investments: initInv, applyInvestments: true }
    );

    const preStrengths = new Float64Array(engine.getTeamStrengths());
    const preInv = { ...engine.getInvestments() };
    const preApply = engine.getApplyInvestments();

    const rotation = CANONICAL_ROTATIONS.rotations[0]!;
    const endgameReq = {
      slots: [
        {
          ...rotation.slots[0]!,
          effects: [
            ...rotation.slots[0]!.effects,
            {
              type: 'formula' as const,
              label: 'VaultEndgameTag check',
              expression: "Tags.includes('VaultEndgameTag') * 1.2",
            },
          ],
        },
        rotation.slots[1]!,
      ],
      buffOptions: rotation.buffOptions,
      allowDuplicateBuffOptions: rotation.allowDuplicateBuffOptions,
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
      maxOptions: 1,
    };

    const res = computeEndgameWhoToBuild(engine, {
      presetId: 'test-endgame-v42',
      presetName: 'Test Endgame v4.2',
      request: endgameReq,
      includeVerticalUpgrades: true,
      whatIfCandidateIds: [unbuiltId, builtTargetId],
      whatIfInvestments: {
        [unbuiltId]: { mindscape: 2, hasSigWEngine: true },
        [builtTargetId]: { mindscape: 2, hasSigWEngine: true },
      },
    });

    expect(res.verticalRecommendations).toBeDefined();
    expect(res.verticalRecommendations!.length).toBeGreaterThan(0);

    // Exact parity check on builtTargetId +W1 vs brute-force cold engine
    const targetW1 = res.verticalRecommendations!.find(
      (v) => v.characterId === builtTargetId && v.upgradeKind === 'sigWEngine'
    )!;
    expect(targetW1).toBeDefined();
    const coldTarget = createOptimizerEngine();
    coldTarget.init(
      subset,
      builtIds,
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      {
        investments: {
          ...initInv,
          [builtTargetId]: { mindscape: 0, hasSigWEngine: true },
        },
        applyInvestments: true,
      }
    );
    const coldTargetCombo = solveDistinctTeams(coldTarget, endgameReq).combinations[0]!;
    expect(targetW1.newTotalStrength).toBe(coldTargetCombo.totalStrength);
    expect(targetW1.newSortScore).toBeCloseTo(coldTargetCombo.sortScore, 6);

    // Exact parity check on tagsToAdd-mutating vertical upgrade (Nicole W0->W5)
    if (nicoleIncluded) {
      const nicoleW1 = res.verticalRecommendations!.find(
        (v) => v.characterId === 'nicole' && v.upgradeKind === 'sigWEngine'
      )!;
      expect(nicoleW1).toBeDefined();
      const coldNicole = createOptimizerEngine();
      coldNicole.init(
        subset,
        builtIds,
        [],
        DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
        {
          investments: {
            ...initInv,
            nicole: { mindscape: 6, wEnginePhase: 5, hasSigWEngine: true },
          },
          applyInvestments: true,
        }
      );
      const coldNicoleCombo = solveDistinctTeams(coldNicole, endgameReq).combinations[0]!;
      expect(nicoleW1.newTotalStrength).toBe(coldNicoleCombo.totalStrength);
      expect(nicoleW1.newSortScore).toBeCloseTo(coldNicoleCombo.sortScore, 6);
    }

    // What-If with custom investments (unbuilt + built) outperforms M0W0 What-If
    const m0WhatIf = computeEndgameWhoToBuild(engine, {
      presetId: 'test-endgame-v42',
      presetName: 'Test Endgame v4.2',
      request: endgameReq,
      whatIfCandidateIds: [unbuiltId],
    });
    expect(res.whatIfResult?.combination).not.toBeNull();
    expect(res.whatIfResult!.deltaTotalStrength).toBeGreaterThanOrEqual(
      m0WhatIf.whatIfResult!.deltaTotalStrength
    );

    // Engine state MUST be bit-for-bit identical after completion
    expect(engine.getInvestments()).toEqual(preInv);
    expect(engine.getApplyInvestments()).toBe(preApply);
    const postStrengths = engine.getTeamStrengths();
    for (let t = 0; t < preStrengths.length; t++) {
      expect(postStrengths[t]).toBe(preStrengths[t]);
    }
  });

  it('supports investment-aware computeWhoToBuild What-If simulator for unbuilt + built agents and restores engine state cleanly', () => {
    const subset = CANONICAL_CHARACTERS.slice(0, 14);
    const builtIds = subset.slice(0, 10).map((c) => c.id);
    const unbuiltS = subset.find((c) => c.rank === 'S' && !builtIds.includes(c.id))!;
    const builtS = subset.find((c) => c.rank === 'S' && builtIds.includes(c.id))!;

    const engine = createOptimizerEngine();
    engine.init(
      subset,
      builtIds,
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      { investments: {}, applyInvestments: false }
    );
    const preStrengths = new Float64Array(engine.getTeamStrengths());

    const m0Wtb = computeWhoToBuild(
      engine,
      DEFAULT_TIER_LIST_PARAMS,
      [unbuiltS.id],
      [unbuiltS.id, builtS.id]
    );
    const investedWtb = computeWhoToBuild(
      engine,
      DEFAULT_TIER_LIST_PARAMS,
      [unbuiltS.id],
      [unbuiltS.id, builtS.id],
      {
        [unbuiltS.id]: { mindscape: 6, wEnginePhase: 5, hasSigWEngine: true },
        [builtS.id]: { mindscape: 6, wEnginePhase: 5, hasSigWEngine: true },
      }
    );

    expect(investedWtb.whatIfSimulation).toBeDefined();
    expect(investedWtb.whatIfSimulation!.candidateIds).toEqual([
      unbuiltS.id,
      builtS.id,
    ]);
    expect(investedWtb.whatIfSimulation!.combinedBestTeams!.length).toBeGreaterThan(0);
    expect(investedWtb.whatIfSimulation!.pairedBestTeams!.length).toBeGreaterThan(0);
    // Every paired team contains BOTH simulated agents (unbuilt + built-upgraded)
    for (const team of investedWtb.whatIfSimulation!.pairedBestTeams!) {
      expect(team.characterIds).toContain(unbuiltS.id);
      expect(team.characterIds).toContain(builtS.id);
    }
    expect(
      investedWtb.whatIfSimulation!.combinedBestTeams![0]!.totalStrength
    ).toBeGreaterThan(
      m0Wtb.whatIfSimulation!.combinedBestTeams![0]!.totalStrength
    );

    // Engine state restored cleanly (including applyInvestments === false)
    expect(engine.getApplyInvestments()).toBe(false);
    expect(engine.getInvestments()).toEqual({});
    const postStrengths = engine.getTeamStrengths();
    for (let t = 0; t < preStrengths.length; t++) {
      expect(postStrengths[t]).toBe(preStrengths[t]);
    }
  });

  it('computes fixed-denominator deltaTierScorePct for Vertical upgrades (including Astra Yao M0->M1 outside Top-3 and #1 built agent W0->W1)', () => {
    const builtIds = [
      'sunbringer',
      'velina',
      'aria',
      'sunna',
      'yuzuha',
      'dialyn',
      'miyabi',
      'yanagi',
      'vivian',
      'lucia',
      'yixuan',
      'ye-shunguang',
      'zhao',
      'robin',
      'ju-fufu',
      'evelyn',
      'lighter',
      'astra-yao',
    ];
    const engine = createOptimizerEngine();
    engine.init(CANONICAL_CHARACTERS, builtIds);

    const preStrengths = new Float64Array(engine.getTeamStrengths());
    const builtTierList = computeTierList(engine, {
      ...DEFAULT_TIER_LIST_PARAMS,
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
    });
    const topBuiltEntry = builtTierList.entries[0]!;

    const advisor = computeGeneralPullAdvisor(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      includeHorizontal: true,
      includeVertical: true,
    });

    // Horizontal options preserve exact tier & tierScore and use the built-pool Auto threshold
    expect(advisor.resolvedMetaThreshold).toBe(builtTierList.resolvedMetaThreshold);
    for (const hOpt of advisor.horizontalOptions) {
      expect(hOpt.tier).toBeDefined();
      expect(typeof hOpt.tierScore).toBe('number');
      expect(Number.isFinite(hOpt.tierScore)).toBe(true);
    }

    // Exact 1:1 parity between Who To Build Horizontal cards and Roster / What-If Pull Simulator
    // (including top-tier stunners/supports that shift the Built+Candidate Auto threshold & pairBest)
    const unbuiltParityIds = ['kafka', 'nangong', 'norma', 'caesar'].filter(
      (id) => !builtIds.includes(id)
    );
    const wtbParity = computeWhoToBuild(
      engine,
      DEFAULT_TIER_LIST_PARAMS,
      unbuiltParityIds
    );
    for (const cid of unbuiltParityIds) {
      const hOpt = advisor.horizontalOptions.find((o) => o.id === `new:${cid}`)!;
      const wtbRec = wtbParity.recommendations.find((r) => r.characterId === cid)!;
      expect(hOpt).toBeDefined();
      expect(wtbRec).toBeDefined();
      expect(hOpt.tier).toBe(wtbRec.tier);
      expect(hOpt.tierScore).toBeCloseTo(wtbRec.tierScore, 10);
      expect(hOpt.characterMetaTeamsCount).toBe(wtbRec.numMetaTeams);
      expect(hOpt.characterMaxTeamStrength).toBe(
        roundToCent(wtbRec.maxTeamStrength)
      );
    }

    // Astra Yao M0->M1 sits outside Top-3 neutral squads (deltaTop3 === 0) yet shows strong positive fixed-denominator deltaTierScorePct
    const astraM1 = advisor.verticalOptions.find(
      (o) => o.characterId === 'astra-yao' && o.label === 'M0→M1'
    )!;
    expect(astraM1).toBeDefined();
    expect(astraM1.deltaTop3Strength).toBe(0);
    expect(astraM1.baselineTierScore).toBeGreaterThan(0.8);
    expect(astraM1.newTierScore).toBeGreaterThan(astraM1.baselineTierScore!);
    expect(astraM1.deltaTierScore).toBeGreaterThan(0);
    expect(astraM1.deltaTierScorePct).toBeGreaterThan(5);
    expect(astraM1.deltaTierScorePctPerPull).toBe(astraM1.deltaTierScorePct);
    expect(astraM1.baselineTier).toBeDefined();
    expect(astraM1.newTier).toBeDefined();
    expect(astraM1.charDeltaMaxTeamStrength).toBeGreaterThan(0);
    expect(astraM1.charMetaTeamsAfter!).toBeGreaterThanOrEqual(
      astraM1.charMetaTeamsBefore!
    );

    // #1 built agent W0->W1 is NOT clamped at 1.000 and shows honest positive % Tier Score growth
    const topW1 = advisor.verticalOptions.find(
      (o) =>
        o.characterId === topBuiltEntry.characterId &&
        o.upgradeKind === 'sigWEngine'
    )!;
    expect(topW1).toBeDefined();
    expect(topW1.baselineTierScore).toBeCloseTo(topBuiltEntry.tierScore, 6);
    expect(topW1.newTierScore!).toBeGreaterThan(topW1.baselineTierScore!);
    expect(topW1.newTierScore!).toBeGreaterThan(1.0);
    expect(topW1.deltaTierScore).toBeGreaterThan(0);
    expect(topW1.deltaTierScorePct).toBeGreaterThan(0);
    expect(topW1.pullCost).toBe(LIMITED_WENGINE_PULL_COST);
    expect(topW1.deltaTierScorePctPerPull).toBe(
      roundToCent(topW1.deltaTierScorePct! / LIMITED_WENGINE_PULL_COST)
    );

    // Engine state strictly unmutated
    const postStrengths = engine.getTeamStrengths();
    for (let t = 0; t < preStrengths.length; t++) {
      expect(postStrengths[t]).toBe(preStrengths[t]);
    }
  });

  it('computes 50/50 averaged Combined Multi-Preset Endgame Who-To-Build (SD5 + DA) for Horizontal, Vertical, and What-If without mutating engine state', () => {
    const builtIds = [
      'miyabi',
      'yanagi',
      'astra-yao',
      'yuzuha',
      'nicole',
      'soukaku',
      'trigger',
      'evelyn',
      'lighter',
      'lycaon',
      'caesar',
      'burnice',
      'vivian',
      'yixuan',
      'lucy',
      'piper',
      'pyrois',
      'anby',
    ];
    const initialInvestments: Record<string, AgentInvestment> = {
      miyabi: { mindscape: 0, hasSigWEngine: false },
    };
    const engine = createOptimizerEngine();
    engine.init(
      CANONICAL_CHARACTERS,
      builtIds,
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      { investments: initialInvestments, applyInvestments: true }
    );

    const sd5 = CANONICAL_ROTATIONS.rotations.find(
      (r) => r.mode === 'shiyu-frontier-5'
    )!;
    const da = CANONICAL_ROTATIONS.rotations.find(
      (r) => r.mode === 'deadly-assault'
    )!;
    const sd5Req = {
      slots: sd5.slots,
      buffOptions: sd5.buffOptions,
      allowDuplicateBuffOptions: sd5.allowDuplicateBuffOptions,
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
      maxOptions: 1,
    };
    const daReq = {
      slots: da.slots,
      buffOptions: da.buffOptions,
      allowDuplicateBuffOptions: da.allowDuplicateBuffOptions,
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
      maxOptions: 1,
    };
    const combinedPresets = [
      { presetId: sd5.id, presetName: sd5.name, request: sd5Req },
      { presetId: da.id, presetName: da.name, request: daReq },
    ];

    const sampleCandidates = ['sunbringer', 'ye-shunguang', 'sunna', 'norma'];
    const sampleVerticalChars = ['miyabi', 'astra-yao', 'evelyn'];
    const whatIfCandidateIds = ['sunbringer', 'astra-yao'];
    const whatIfInvestments: Record<string, AgentInvestment> = {
      sunbringer: { mindscape: 0, hasSigWEngine: true },
      'astra-yao': { mindscape: 1, hasSigWEngine: false },
    };

    const preStrengths = new Float64Array(engine.getTeamStrengths());
    const preInv = { ...engine.getInvestments() };
    const preApply = engine.getApplyInvestments();

    const sd5Only = computeEndgameWhoToBuild(engine, {
      presetId: sd5.id,
      presetName: sd5.name,
      request: sd5Req,
      candidateIds: sampleCandidates,
      includeVerticalUpgrades: true,
      verticalCharacterIds: sampleVerticalChars,
      whatIfCandidateIds,
      whatIfInvestments,
    });
    const daOnly = computeEndgameWhoToBuild(engine, {
      presetId: da.id,
      presetName: da.name,
      request: daReq,
      candidateIds: sampleCandidates,
      includeVerticalUpgrades: true,
      verticalCharacterIds: sampleVerticalChars,
      whatIfCandidateIds,
      whatIfInvestments,
    });
    const combined = computeEndgameWhoToBuild(engine, {
      presetId: 'combined-sd5-da',
      presetName: 'Current Endgame (SD5 + DA)',
      request: sd5Req,
      combinedPresets,
      candidateIds: sampleCandidates,
      includeVerticalUpgrades: true,
      verticalCharacterIds: sampleVerticalChars,
      whatIfCandidateIds,
      whatIfInvestments,
    });

    expect(combined.baselineCombinationsByPreset).toHaveLength(2);
    expect(combined.recommendations).toHaveLength(sampleCandidates.length);
    expect(combined.verticalRecommendations?.length).toBeGreaterThan(0);

    // Horizontal exact 50/50 averaging & perPresetBreakdown + SD5:/DA: prefixed slots
    const sd5RecById = new Map(sd5Only.recommendations.map((r) => [r.characterId, r]));
    const daRecById = new Map(daOnly.recommendations.map((r) => [r.characterId, r]));
    for (const rec of combined.recommendations) {
      const s1 = sd5RecById.get(rec.characterId)!;
      const s2 = daRecById.get(rec.characterId)!;
      expect(rec.deltaSortScore).toBe(
        roundToCent((s1.deltaSortScore + s2.deltaSortScore) / 2)
      );
      expect(rec.deltaTotalStrength).toBe(
        roundToCent((s1.deltaTotalStrength + s2.deltaTotalStrength) / 2)
      );
      expect(rec.deltaMinStrength).toBe(
        roundToCent((s1.deltaMinStrength + s2.deltaMinStrength) / 2)
      );
      expect(rec.unlockedFirstClear).toBe(
        s1.unlockedFirstClear || s2.unlockedFirstClear
      );
      expect(rec.perPresetBreakdown).toHaveLength(2);
      expect(rec.perPresetBreakdown![0]).toMatchObject({
        presetId: sd5.id,
        deltaSortScore: s1.deltaSortScore,
        deltaTotalStrength: s1.deltaTotalStrength,
      });
      expect(rec.perPresetBreakdown![1]).toMatchObject({
        presetId: da.id,
        deltaSortScore: s2.deltaSortScore,
        deltaTotalStrength: s2.deltaTotalStrength,
      });
      const expectedPrefixed = [
        ...s1.improvedSlotNames.map((n) => `SD5: ${n}`),
        ...s2.improvedSlotNames.map((n) => `DA: ${n}`),
      ];
      expect(rec.improvedSlotNames).toEqual(expectedPrefixed);
    }

    // Vertical exact 50/50 averaging & perPresetBreakdown
    const sd5VertById = new Map(
      sd5Only.verticalRecommendations!.map((v) => [v.id, v])
    );
    const daVertById = new Map(
      daOnly.verticalRecommendations!.map((v) => [v.id, v])
    );
    for (const vert of combined.verticalRecommendations!) {
      const v1 = sd5VertById.get(vert.id)!;
      const v2 = daVertById.get(vert.id)!;
      expect(vert.deltaSortScore).toBe(
        roundToCent((v1.deltaSortScore + v2.deltaSortScore) / 2)
      );
      expect(vert.deltaTotalStrength).toBe(
        roundToCent((v1.deltaTotalStrength + v2.deltaTotalStrength) / 2)
      );
      expect(vert.deltaSortScorePerPull).toBe(
        roundToCent(vert.deltaSortScore / (vert.pullCost > 0 ? vert.pullCost : 1))
      );
      expect(vert.perPresetBreakdown).toHaveLength(2);
      const expectedPrefixed = [
        ...v1.improvedSlotNames.map((n) => `SD5: ${n}`),
        ...v2.improvedSlotNames.map((n) => `DA: ${n}`),
      ];
      expect(vert.improvedSlotNames).toEqual(expectedPrefixed);
    }

    // What-If exact 50/50 averaging & perPresetBreakdown
    expect(combined.whatIfResult).toBeDefined();
    expect(combined.whatIfResult!.deltaSortScore).toBe(
      roundToCent(
        (sd5Only.whatIfResult!.deltaSortScore +
          daOnly.whatIfResult!.deltaSortScore) /
          2
      )
    );
    expect(combined.whatIfResult!.deltaTotalStrength).toBe(
      roundToCent(
        (sd5Only.whatIfResult!.deltaTotalStrength +
          daOnly.whatIfResult!.deltaTotalStrength) /
          2
      )
    );
    expect(combined.whatIfResult!.deltaMinStrength).toBe(
      roundToCent(
        (sd5Only.whatIfResult!.deltaMinStrength +
          daOnly.whatIfResult!.deltaMinStrength) /
          2
      )
    );
    expect(combined.whatIfResult!.perPresetBreakdown).toHaveLength(2);
    expect(combined.whatIfResult!.combination).not.toBeNull();

    // Engine state MUST remain bit-for-bit unmutated
    expect(engine.getInvestments()).toEqual(preInv);
    expect(engine.getApplyInvestments()).toBe(preApply);
    const postStrengths = engine.getTeamStrengths();
    for (let t = 0; t < preStrengths.length; t++) {
      expect(postStrengths[t]).toBe(preStrengths[t]);
    }
  });

  it('computes super-additive Combined SD5+DA Endgame Synergy Duos matching What-If deltaSortScore and honors includeSynergyDuos: false', () => {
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
      'jane-doe',
      'yanagi',
      'harumasa',
      'ellen',
    ];
    const engine = createOptimizerEngine();
    engine.init(CANONICAL_CHARACTERS, builtIds, []);

    const active3 = CANONICAL_ROTATIONS.rotations.filter(
      (r) => r.active && r.teamCount === 3
    );
    const combinedPresets = active3.map((preset) => ({
      presetId: preset.id,
      presetName: preset.name,
      request: {
        slots: preset.slots,
        buffOptions: preset.buffOptions,
        onlyIncludeBuilt: true,
        onlyIncludeReleased: false,
      },
    }));

    const res = computeEndgameWhoToBuild(engine, {
      presetId: '__combined__',
      presetName: 'Combined SD5+DA',
      request: combinedPresets[0]!.request,
      combinedPresets,
      includeUnreleased: false,
      includeVerticalUpgrades: false,
    });

    const duos = res.synergyDuos ?? [];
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
        expect(
          Number(duos[i - 1]!.unlockedFirstClear ?? false)
        ).toBeGreaterThanOrEqual(Number(d.unlockedFirstClear ?? false));
      }
    }

    const topDuo = duos[0]!;
    const wiRes = computeEndgameWhoToBuild(engine, {
      presetId: '__combined__',
      presetName: 'Combined SD5+DA',
      request: combinedPresets[0]!.request,
      combinedPresets,
      whatIfCandidateIds: [...topDuo.characterIds],
      whatIfInvestments: {
        [topDuo.characterIds[0]]: topDuo.investments[0],
        [topDuo.characterIds[1]]: topDuo.investments[1],
      },
      includeUnreleased: false,
      includeVerticalUpgrades: false,
      includeSynergyDuos: true,
    });
    expect(wiRes.whatIfResult?.deltaSortScore).toBe(topDuo.combinedDelta);
    // Even when whatIfCandidateIds contains the top duo concurrently, synergyDuos stays invariant
    expect(wiRes.synergyDuos?.find((d) => d.id === topDuo.id)?.combinedDelta).toBe(
      topDuo.combinedDelta
    );

    const noDuos = computeEndgameWhoToBuild(engine, {
      presetId: '__combined__',
      presetName: 'Combined SD5+DA',
      request: combinedPresets[0]!.request,
      combinedPresets,
      includeUnreleased: false,
      includeVerticalUpgrades: false,
      includeSynergyDuos: false,
    });
    expect(noDuos.synergyDuos).toBeUndefined();
  }, 15000);

  it('evaluates Awakened Potential (P0-P6, free P6=0.00 baseline) monotonically, guards tagsToAdd, maintains cold/incremental parity, and emits Free P->P6 vertical upgrades', () => {
    const ellenBase = CANONICAL_CHARACTERS.find((c) => c.id === 'ellen')!;
    const lycaonBase = CANONICAL_CHARACTERS.find((c) => c.id === 'lycaon')!;
    const soukakuBase = CANONICAL_CHARACTERS.find((c) => c.id === 'soukaku')!;
    const astraBase = CANONICAL_CHARACTERS.find((c) => c.id === 'astra-yao')!;
    const miyabiBase = CANONICAL_CHARACTERS.find((c) => c.id === 'miyabi')!;
    const nicoleBase = CANONICAL_CHARACTERS.find((c) => c.id === 'nicole')!;
    const caesarBase = CANONICAL_CHARACTERS.find((c) => c.id === 'caesar')!;
    const lighterBase = CANONICAL_CHARACTERS.find((c) => c.id === 'lighter')!;
    const lucyBase = CANONICAL_CHARACTERS.find((c) => c.id === 'lucy')!;

    // Synthetic Awakened Potential agent (Ellen) + tag-leak detector on Lycaon
    const potentialEllen: Character = {
      ...ellenBase,
      investmentModifiers: {
        sigWEngineName: 'Deep Sea Visitor',
        sigWEngine: {
          summary: '+0.40 W1 Sig',
          baseStrengthDelta: 0.4,
        },
        mindscapes: {
          1: { summary: 'M1 CRIT', baseStrengthDelta: 0.35 },
          2: { summary: 'M2 Sharknami', baseStrengthDelta: 0.5 },
        },
        potentials: {
          1: {
            summary: 'P1 Awakened Skill Base',
            baseStrengthDelta: 0.45,
            tagsToAdd: ['PotentialMissingTagMustNeverLeak'],
            effects: [
              {
                type: 'statEffect',
                scope: 'self',
                stat: 'critDmgPct',
                amount: 24,
              },
            ],
          },
          2: {
            summary: 'P2 Ice RES Ignore',
            baseStrengthDelta: 0.15,
            effects: [
              {
                type: 'statEffect',
                scope: 'self',
                stat: 'resShredPct',
                amount: 10,
              },
            ],
          },
          3: { summary: 'P3 Awakening Lv.3', baseStrengthDelta: 0.1 },
          4: { summary: 'P4 Awakening Lv.4', baseStrengthDelta: 0.1 },
          5: { summary: 'P5 Awakening Lv.5', baseStrengthDelta: 0.1 },
          6: { summary: 'P6 Awakening Lv.6', baseStrengthDelta: 0.1 },
        },
      },
    };

    const detectorLycaon: Character = {
      ...lycaonBase,
      teamSynergy: [
        ...lycaonBase.teamSynergy,
        {
          type: 'formula',
          label: 'Detects leaked missing potential tag',
          expression: "Tags.includes('PotentialMissingTagMustNeverLeak') * 5",
        },
      ],
    };

    // 1. hasAwakenedPotential & defaultInvestmentForCharacter checks
    expect(hasAwakenedPotential(potentialEllen)).toBe(true);
    expect(hasAwakenedPotential(lycaonBase)).toBe(true);
    expect(hasAwakenedPotential(miyabiBase)).toBe(false);
    expect(
      hasAwakenedPotential({
        investmentModifiers: { potentials: { 1: {} } },
      })
    ).toBe(false);

    expect(defaultInvestmentForCharacter(potentialEllen)).toEqual({
      mindscape: 0,
      wEnginePhase: 0,
      hasSigWEngine: false,
      potential: 6,
    });
    expect(defaultInvestmentForCharacter(lycaonBase)).toEqual({
      mindscape: 2,
      wEnginePhase: 1,
      hasSigWEngine: true,
      potential: 6,
    });
    expect(defaultInvestmentForCharacter(miyabiBase)).toEqual({
      mindscape: 0,
      wEnginePhase: 0,
      hasSigWEngine: false,
    });

    // 2. Monotonicity P0 < P1 < P2 < P3 < P4 < P5 < P6 == 0.00 & tag leak guard
    const trio = [potentialEllen, detectorLycaon, soukakuBase];
    const engine = createOptimizerEngine();
    engine.init(
      trio,
      trio.map((c) => c.id),
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      { investments: {}, applyInvestments: true }
    );
    const tid = engine.queryTeams({
      onlyIncludeBuilt: false,
      onlyIncludeReleased: false,
      offset: 0,
      limit: 10,
    }).teams[0]!.teamId;

    const p6Baseline = engine.getTeamBreakdown(tid)!;
    const ellenSlot = p6Baseline.characterIds.indexOf('ellen');
    expect(p6Baseline.sumInvestment).toBe(0);
    expect(p6Baseline.investmentDetailsByAgent?.[ellenSlot]).toMatchObject({
      mindscape: 0,
      hasSigWEngine: false,
      potential: 6,
      baselinePotential: 6,
      hasPotentials: true,
      isModified: false,
      summaryLabel: 'M0P6 Baseline',
      totalDelta: 0,
      entries: [],
    });

    const strengthsByPotential: number[] = [];
    for (const p of [0, 1, 2, 3, 4, 5, 6] as PotentialLevel[]) {
      engine.setInvestments({ ellen: { potential: p } }, true);
      const incBreakdown = engine.getTeamBreakdown(tid)!;

      // Exact cold init() vs incremental setInvestments() parity
      const coldEngine = createOptimizerEngine();
      coldEngine.init(
        trio,
        trio.map((c) => c.id),
        [],
        DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
        { investments: { ellen: { potential: p } }, applyInvestments: true }
      );
      const coldBreakdown = coldEngine.getTeamBreakdown(tid)!;
      expect(incBreakdown.totalStrength).toBe(coldBreakdown.totalStrength);
      expect(incBreakdown.sumInvestment).toBe(coldBreakdown.sumInvestment);
      expect(incBreakdown.sum3bTeamSynergy).toBe(p6Baseline.sum3bTeamSynergy); // zero tag leak!

      strengthsByPotential.push(incBreakdown.totalStrength);
      if (p < 6) {
        expect(incBreakdown.sumInvestment).toBeLessThan(0);
        const detail = incBreakdown.investmentDetailsByAgent![ellenSlot]!;
        expect(detail.potential).toBe(p);
        expect(detail.isModified).toBe(true);
        expect(detail.entries).toHaveLength(6 - p);
        expect(detail.entries[0]).toMatchObject({
          key: `P${p + 1}`,
          label: `P${p + 1}`,
          sign: -1,
          mode: 'missing-penalty',
        });
      } else {
        expect(incBreakdown.sumInvestment).toBe(0);
        expect(incBreakdown.totalStrength).toBe(p6Baseline.totalStrength);
      }
    }

    for (let p = 1; p <= 6; p++) {
      expect(strengthsByPotential[p]!).toBeGreaterThan(
        strengthsByPotential[p - 1]!
      );
    }

    // 3. Mixed M2 + W1 + P3 summary label, solo preview, and applyInvestments=false toggle
    const resolvedMixed = resolveActiveInvestmentModifiers(
      potentialEllen,
      { mindscape: 2, hasSigWEngine: true, potential: 3 },
      true
    );
    expect(resolvedMixed.tagsToAdd).toEqual([]);
    expect(
      formatInvestmentSummaryLabel(
        'S',
        resolvedMixed.effective,
        resolvedMixed.baseline
      )
    ).toBe('M1–M2 + W1 + Missing P4–P6');
    const soloPreview = previewInvestmentSoloImpact(potentialEllen, resolvedMixed);
    expect(soloPreview.deltaByEntryKey.P4).toBe(-0.1);
    expect(soloPreview.deltaByEntryKey.P5).toBe(-0.1);
    expect(soloPreview.deltaByEntryKey.P6).toBe(-0.1);
    expect(soloPreview.soloDelta).toBe(roundToCent(0.35 + 0.5 + 0.4 - 0.3));

    engine.setInvestments({ ellen: { potential: 0 } }, false);
    expect(engine.getTeamBreakdown(tid)!.totalStrength).toBe(
      p6Baseline.totalStrength
    );
    expect(engine.getTeamBreakdown(tid)!.sumInvestment).toBe(0);

    // 4. Free vertical upgrade spec P3 -> P6 in General Pull Advisor & Endgame Who To Build
    const roster = [
      potentialEllen,
      detectorLycaon,
      soukakuBase,
      astraBase,
      miyabiBase,
      nicoleBase,
      caesarBase,
      lighterBase,
      lucyBase,
    ];
    const advEngine = createOptimizerEngine();
    advEngine.init(
      roster,
      roster.map((c) => c.id),
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      { investments: { ellen: { potential: 3 } }, applyInvestments: true }
    );
    const preStrengthsSnapshot = Float64Array.from(advEngine.getTeamStrengths());

    const generalAdv = computeGeneralPullAdvisor(advEngine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      includeHorizontal: false,
      includeVertical: true,
    });
    const ellenPotOpt = generalAdv.verticalOptions.find(
      (o) => o.id === 'ver:ellen:P3->P6'
    );
    expect(ellenPotOpt).toBeDefined();
    expect(ellenPotOpt!.upgradeKind).toBe('potential');
    expect(ellenPotOpt!.label).toBe('P3→P6');
    expect(ellenPotOpt!.pullCost).toBe(0);
    expect(ellenPotOpt!.costLabel).toBe('Free (Potential)');
    expect(ellenPotOpt!.fromInvestment).toEqual({
      mindscape: 0,
      wEnginePhase: 0,
      hasSigWEngine: false,
      potential: 3,
    });
    expect(ellenPotOpt!.toInvestment).toEqual({
      mindscape: 0,
      wEnginePhase: 0,
      hasSigWEngine: false,
      potential: 6,
    });
    expect(Number.isFinite(ellenPotOpt!.deltaTop3PerPull)).toBe(true);
    expect(Number.isFinite(ellenPotOpt!.deltaTierScorePctPerPull!)).toBe(true);
    expect(ellenPotOpt!.deltaTierScorePctPerPull).toBe(
      ellenPotOpt!.deltaTierScorePct
    );
    expect(ellenPotOpt!.charDeltaMaxTeamStrength!).toBeGreaterThan(0);

    const sd5 = CANONICAL_ROTATIONS.rotations.find(
      (r) => r.active && r.mode === 'shiyu-frontier-5'
    )!;
    const endgameAdv = computeEndgameWhoToBuild(advEngine, {
      presetId: sd5.id,
      presetName: sd5.name,
      request: {
        slots: sd5.slots,
        buffOptions: sd5.buffOptions,
        allowDuplicateBuffOptions: sd5.allowDuplicateBuffOptions,
        onlyIncludeBuilt: true,
        onlyIncludeReleased: false,
        maxOptions: 1,
      },
      includeVerticalUpgrades: true,
    });
    const egEllenPot = endgameAdv.verticalRecommendations?.find(
      (v) => v.id === 'ver:ellen:P3->P6'
    );
    expect(egEllenPot).toBeDefined();
    expect(egEllenPot!.upgradeKind).toBe('potential');
    expect(egEllenPot!.pullCost).toBe(0);
    expect(egEllenPot!.costLabel).toBe('Free (Potential)');
    expect(Number.isFinite(egEllenPot!.deltaSortScorePerPull)).toBe(true);
    expect(egEllenPot!.deltaSortScorePerPull).toBe(egEllenPot!.deltaSortScore);

    // Engine state unmutated after advisor evaluations
    const postStrengthsSnapshot = advEngine.getTeamStrengths();
    for (let i = 0; i < preStrengthsSnapshot.length; i++) {
      expect(postStrengthsSnapshot[i]).toBe(preStrengthsSnapshot[i]);
    }
  });

  it('evaluates W0-W5 Overclock refinements monotonically across S-rank, A-rank (M6W5), and Pyrois (M6W5) with cold/incremental parity and vertical Pull Advisor steps', () => {
    const miyabi = CANONICAL_CHARACTERS.find((c) => c.id === 'miyabi')!;
    const nicole = CANONICAL_CHARACTERS.find((c) => c.id === 'nicole')!;
    const pyrois = CANONICAL_CHARACTERS.find((c) => c.id === 'pyrois')!;
    const subset = [miyabi, nicole, pyrois];
    const trioIds = subset.map((c) => c.id);

    const engine = createOptimizerEngine();
    engine.init(subset, trioIds, [], DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold, {
      investments: {},
      applyInvestments: true,
    });

    // 1. Canonical defaults: Nicole M6W5, Pyrois M6W5 => 0.00 sumInvestment
    expect(defaultInvestmentForCharacter(nicole)).toEqual({
      mindscape: 6,
      wEnginePhase: 5,
      hasSigWEngine: true,
    });
    expect(defaultInvestmentForCharacter(pyrois)).toEqual({
      mindscape: 6,
      wEnginePhase: 5,
      hasSigWEngine: true,
    });
    const baseBd = engine.getTeamBreakdown(0)!;
    expect(baseBd.sumInvestment).toBe(0);

    // 2. S-Rank (Miyabi) strict monotonicity W0 < W1 < W2 < W3 < W4 < W5 & incremental parity
    const miyabiStrengths: number[] = [];
    for (const w of [0, 1, 2, 3, 4, 5] as WEnginePhase[]) {
      engine.setInvestments(
        { miyabi: { mindscape: 0, wEnginePhase: w, hasSigWEngine: w >= 1 } },
        true
      );
      const inc = engine.getTeamBreakdown(0)!;
      const cold = createOptimizerEngine();
      cold.init(subset, trioIds, [], DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold, {
        investments: {
          miyabi: { mindscape: 0, wEnginePhase: w, hasSigWEngine: w >= 1 },
        },
        applyInvestments: true,
      });
      expect(inc.totalStrength).toBe(cold.getTeamBreakdown(0)!.totalStrength);
      expect(inc.sumInvestment).toBe(cold.getTeamBreakdown(0)!.sumInvestment);
      miyabiStrengths.push(inc.sumInvestment);
    }
    expect(miyabiStrengths[0]).toBe(0);
    for (let w = 1; w <= 5; w++) {
      expect(miyabiStrengths[w - 1]!).toBeLessThan(miyabiStrengths[w]!);
    }

    // 3. A-Rank (Nicole) W0..W4 missing penalties < 0 and W5 == 0.00
    const nicoleDeltas: number[] = [];
    for (const w of [0, 1, 2, 3, 4, 5] as WEnginePhase[]) {
      engine.setInvestments(
        { nicole: { mindscape: 6, wEnginePhase: w, hasSigWEngine: w >= 1 } },
        true
      );
      nicoleDeltas.push(engine.getTeamBreakdown(0)!.sumInvestment);
    }
    for (let w = 1; w <= 5; w++) {
      expect(nicoleDeltas[w - 1]!).toBeLessThan(nicoleDeltas[w]!);
    }
    expect(nicoleDeltas[4]!).toBeLessThan(0);
    expect(nicoleDeltas[5]).toBe(0);

    // 4. Free S-Rank (Pyrois) W0..W4 missing penalties < 0 and W5 == 0.00
    const pyroisDeltas: number[] = [];
    for (const w of [0, 1, 2, 3, 4, 5] as WEnginePhase[]) {
      engine.setInvestments(
        { pyrois: { mindscape: 6, wEnginePhase: w, hasSigWEngine: w >= 1 } },
        true
      );
      pyroisDeltas.push(engine.getTeamBreakdown(0)!.sumInvestment);
    }
    for (let w = 1; w <= 5; w++) {
      expect(pyroisDeltas[w - 1]!).toBeLessThan(pyroisDeltas[w]!);
    }
    expect(pyroisDeltas[4]!).toBeLessThan(0);
    expect(pyroisDeltas[5]).toBe(0);

    // 5. General Pull Advisor surfaces W1->W2 (S-rank), W2->W5 (A-rank), and free M4->M6 + W3->W5 (Pyrois)
    const ellen = CANONICAL_CHARACTERS.find((c) => c.id === 'ellen')!;
    const rosterWithTargets = [
      ellen,
      nicole,
      pyrois,
      ...CANONICAL_CHARACTERS.slice(0, 15).filter(
        (c) => c.id !== 'ellen' && c.id !== 'nicole' && c.id !== 'pyrois'
      ),
    ];
    const advBuiltIds = rosterWithTargets.slice(0, 12).map((c) => c.id);

    const advEngine = createOptimizerEngine();
    advEngine.init(
      rosterWithTargets,
      advBuiltIds,
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      {
        investments: {
          ellen: { mindscape: 0, wEnginePhase: 1, hasSigWEngine: true },
          nicole: { mindscape: 6, wEnginePhase: 2, hasSigWEngine: true },
          pyrois: { mindscape: 4, wEnginePhase: 3, hasSigWEngine: true },
        },
        applyInvestments: true,
      }
    );
    const adv = computeGeneralPullAdvisor(advEngine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      includeHorizontal: false,
      includeVertical: true,
    });
    const ellenW2 = adv.verticalOptions.find(
      (o) => o.characterId === 'ellen' && o.upgradeKind === 'sigWEngine'
    );
    expect(ellenW2?.label).toBe('W1→W2');
    expect(ellenW2?.pullCost).toBe(LIMITED_WENGINE_PULL_COST);
    expect(ellenW2?.toInvestment.wEnginePhase).toBe(2);

    const nicoleW5 = adv.verticalOptions.find(
      (o) => o.characterId === 'nicole' && o.upgradeKind === 'sigWEngine'
    );
    expect(nicoleW5?.label).toBe('W2→W5');
    expect(nicoleW5?.pullCost).toBe(3);

    const pyroisM = adv.verticalOptions.find(
      (o) => o.characterId === 'pyrois' && o.upgradeKind === 'mindscapeJump'
    );
    const pyroisW = adv.verticalOptions.find(
      (o) => o.characterId === 'pyrois' && o.upgradeKind === 'sigWEngine'
    );
    expect(pyroisM?.label).toBe('M4→M6');
    expect(pyroisM?.pullCost).toBe(0);
    expect(pyroisM?.costLabel).toBe('Free (Story)');
    expect(pyroisW?.label).toBe('W3→W5');
    expect(pyroisW?.pullCost).toBe(0);
    expect(pyroisW?.costLabel).toBe('Free (Story)');
  });

  it('computes fixed-denominator % Tier Score summary and marginal per-tier Roster breakdown without mutating engine state', () => {
    const pyrois = CANONICAL_CHARACTERS.find((c) => c.id === 'pyrois')!;
    const miyabi = CANONICAL_CHARACTERS.find((c) => c.id === 'miyabi')!;
    const nicole = CANONICAL_CHARACTERS.find((c) => c.id === 'nicole')!;
    const rosterWithPyrois = [
      miyabi,
      nicole,
      ...CANONICAL_CHARACTERS.slice(0, 18).filter(
        (c) => c.id !== 'miyabi' && c.id !== 'nicole' && c.id !== 'pyrois'
      ),
      pyrois,
    ];
    const builtIds = rosterWithPyrois.slice(0, 12).map((c) => c.id);

    const investments: Record<string, AgentInvestment> = {
      miyabi: { mindscape: 2, wEnginePhase: 2, hasSigWEngine: true },
      nicole: { mindscape: 6, wEnginePhase: 0, hasSigWEngine: false },
    };

    const engine = createOptimizerEngine();
    engine.init(
      rosterWithPyrois,
      builtIds,
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      { investments, applyInvestments: true }
    );
    const snapshotStrengths = Float64Array.from(engine.getTeamStrengths());
    const snapshotInvestments = { ...engine.getInvestments() };

    const builtParams = { ...DEFAULT_TIER_LIST_PARAMS, onlyIncludeBuilt: true };

    // 1. S-Rank Miyabi (M2W2): positive % Tier Score summary & marginal M1-M6 / W1-W5 rows
    const miyabiBd = computeCharacterInvestmentBreakdown(engine, {
      characterId: 'miyabi',
      builtCharacterIds: builtIds,
      tierListParams: builtParams,
      investments,
      applyInvestments: true,
    });
    expect(miyabiBd.baselineZero).toBe(false);
    expect(miyabiBd.summary.deltaTierScore).toBeGreaterThan(0);
    expect(miyabiBd.summary.deltaTierScorePct!).toBeGreaterThan(0);
    expect(miyabiBd.tiers.sigWEngine?.deltaTierScore).toBeGreaterThan(0);
    expect(miyabiBd.tiers.W2?.deltaTierScore).toBeGreaterThan(0);
    expect(miyabiBd.tiers[1]?.deltaTierScore).toBeGreaterThan(0);
    expect(miyabiBd.tiers[2]?.deltaTierScore).toBeGreaterThan(0);

    // 2. A-Rank Nicole (M6W0 < M6W5 baseline): negative % Tier Score summary & negative W1..W5 missing rows
    const nicoleBd = computeCharacterInvestmentBreakdown(engine, {
      characterId: 'nicole',
      builtCharacterIds: builtIds,
      tierListParams: builtParams,
      investments,
      applyInvestments: true,
    });
    expect(nicoleBd.summary.deltaTierScore).toBeLessThan(0);
    expect(nicoleBd.summary.deltaTierScorePct!).toBeLessThan(0);
    expect(nicoleBd.tiers.sigWEngine?.deltaTierScore).toBeLessThan(0);
    expect(nicoleBd.tiers.W2?.deltaTierScore).toBeLessThan(0);
    expect(nicoleBd.tiers.W5?.deltaTierScore).toBeLessThan(0);
    // Mindscapes remain at M6 baseline -> positive historical marginal contribution
    expect(nicoleBd.tiers[6]?.deltaTierScore).toBeGreaterThanOrEqual(0);

    // 3. Unbuilt agent (e.g. Pyrois) temporarily included for Roster inspection
    expect(builtIds).not.toContain('pyrois');
    const pyroisBd = computeCharacterInvestmentBreakdown(engine, {
      characterId: 'pyrois',
      builtCharacterIds: builtIds,
      tierListParams: builtParams,
      investments,
      applyInvestments: true,
    });
    expect(pyroisBd.baselineTierScore).toBeGreaterThan(0);
    expect(pyroisBd.summary.deltaTierScore).toBe(0);
    expect(pyroisBd.summary.deltaTierScorePct).toBe(0);

    // 4. Zero-baseline edge case sets baselineZero: true and deltaTierScorePct: null
    const zeroMetaEngine = createOptimizerEngine();
    zeroMetaEngine.init(
      rosterWithPyrois.slice(0, 6),
      rosterWithPyrois.slice(0, 6).map((c) => c.id)
    );
    const zeroBd = computeCharacterInvestmentBreakdown(zeroMetaEngine, {
      characterId: rosterWithPyrois[0]!.id,
      tierListParams: {
        ...DEFAULT_TIER_LIST_PARAMS,
        onlyIncludeBuilt: true,
        metaThresholdMode: 'custom',
        metaStrengthThreshold: 999,
        tierScoreStrongerWeight: 0,
      },
      investments: {},
      applyInvestments: true,
    });
    expect(zeroBd.baselineZero).toBe(true);
    expect(zeroBd.summary.deltaTierScorePct).toBeNull();

    // 5. Verify engine remains completely unmutated
    expect(engine.getInvestments()).toEqual(snapshotInvestments);
    const postStrengths = engine.getTeamStrengths();
    for (let i = 0; i < snapshotStrengths.length; i++) {
      expect(postStrengths[i]).toBe(snapshotStrengths[i]);
    }
  });

  it('maintains exact 1:1 deltaTierScorePct parity between WhoToBuild Vertical upgrades and Roster CharacterInvestmentBreakdown (including Roxy W1 metaScore overtake)', () => {
    const builtIds = [
      'miyabi',
      'yanagi',
      'astra-yao',
      'yuzuha',
      'evelyn',
      'lighter',
      'nicole',
      'lucy',
      'soukaku',
      'roxy',
      'trigger',
      'ye-shunguang',
    ];
    const engine = createOptimizerEngine();
    engine.init(CANONICAL_CHARACTERS, builtIds);

    // Even when global tierListParams has onlyIncludeBuilt: false, WhoToBuild Vertical and Roster Breakdown both evaluate relative to Built roster
    const advisor = computeGeneralPullAdvisor(engine, {
      tierListParams: { ...DEFAULT_TIER_LIST_PARAMS, onlyIncludeBuilt: false },
      includeHorizontal: false,
      includeVertical: true,
    });

    for (const cid of builtIds) {
      const bd = computeCharacterInvestmentBreakdown(engine, {
        characterId: cid,
        builtCharacterIds: builtIds,
        tierListParams: {
          ...DEFAULT_TIER_LIST_PARAMS,
          onlyIncludeBuilt: true,
          onlyIncludeReleased: false,
        },
        investments: {},
        applyInvestments: true,
      });

      const w1 = advisor.verticalOptions.find(
        (o) => o.characterId === cid && o.upgradeKind === 'sigWEngine'
      );
      if (w1) {
        expect(w1.deltaTierScorePct).toBe(bd.tiers.sigWEngine?.deltaTierScorePct);
        expect(w1.newTierScore).toBeCloseTo(bd.tiers.sigWEngine!.toTierScore, 8);
      }

      const m1 = advisor.verticalOptions.find(
        (o) => o.characterId === cid && o.upgradeKind === 'mindscape'
      );
      if (m1) {
        expect(m1.deltaTierScorePct).toBe(bd.tiers[1]?.deltaTierScorePct);
        expect(m1.newTierScore).toBeCloseTo(bd.tiers[1]!.toTierScore, 8);
      }
    }
  });

  it('calibrates Standard S-Ranks to M2W1 baseline (negative M0W0 penalty vs 0.00 M2W1), Rina M0W0 < M2W0 < M2W1 < M6W1, and rina +W1 Tier Score parity', () => {
    const standardIds = [
      'lycaon',
      'nekomata',
      'rina',
      'koleda',
      'grace',
      'soldier-11',
    ];
    const partners = CANONICAL_CHARACTERS.filter((c) =>
      ['astra-yao', 'nicole'].includes(c.id)
    );
    for (const stdId of standardIds) {
      const char = CANONICAL_CHARACTERS.find((c) => c.id === stdId)!;
      expect(isStandardSRankBaseline(char)).toBe(true);
      expect(defaultInvestmentForCharacter(char).mindscape).toBe(2);
      expect(defaultInvestmentForCharacter(char).wEnginePhase).toBe(1);

      const trio = [char, ...partners];
      const trioIds = trio.map((c) => c.id);
      const e0 = createOptimizerEngine();
      e0.init(trio, trioIds, [], DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold, {
        investments: { [stdId]: { mindscape: 0, hasSigWEngine: false } },
        applyInvestments: true,
      });
      const eBase = createOptimizerEngine();
      eBase.init(trio, trioIds, [], DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold, {
        investments: { [stdId]: { mindscape: 2, wEnginePhase: 1, hasSigWEngine: true } },
        applyInvestments: true,
      });
      expect(e0.getTeamBreakdown(0)!.sumInvestment).toBeLessThan(0);
      expect(eBase.getTeamBreakdown(0)!.sumInvestment).toBe(0);
    }

    for (const nonStdId of ['miyabi', 'nicole', 'pyrois']) {
      const char = CANONICAL_CHARACTERS.find((c) => c.id === nonStdId)!;
      expect(isStandardSRankBaseline(char)).toBe(false);
    }

    const rina = CANONICAL_CHARACTERS.find((c) => c.id === 'rina')!;
    const subset = CANONICAL_CHARACTERS.filter((c) =>
      ['rina', 'yanagi', 'trigger', 'astra-yao', 'nicole', 'miyabi'].includes(c.id)
    );
    const builtIds = subset.map((c) => c.id);
    const scoreRinaPeak = (inv: AgentInvestment): number => {
      const e = createOptimizerEngine();
      e.init(subset, builtIds, [], DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold, {
        investments: { rina: inv },
        applyInvestments: true,
      });
      return computeTierList(e, {
        ...DEFAULT_TIER_LIST_PARAMS,
        onlyIncludeBuilt: true,
        onlyIncludeReleased: false,
      }).entries.find((entry) => entry.characterId === 'rina')!.maxTeamStrength;
    };

    const sM0W0 = scoreRinaPeak({ mindscape: 0, hasSigWEngine: false });
    const sM2W0 = scoreRinaPeak({ mindscape: 2, hasSigWEngine: false });
    const sM2W1 = scoreRinaPeak({ mindscape: 2, hasSigWEngine: true });
    const sM6W1 = scoreRinaPeak({ mindscape: 6, hasSigWEngine: true });
    expect(sM0W0).toBeLessThan(sM2W0);
    expect(sM2W0).toBeLessThan(sM2W1);
    expect(sM2W1).toBeLessThan(sM6W1);

    const engine = createOptimizerEngine();
    engine.init(
      subset,
      builtIds,
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      {
        investments: { rina: { mindscape: 0, hasSigWEngine: false } },
        applyInvestments: true,
      }
    );
    const advisor = computeGeneralPullAdvisor(engine, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      includeHorizontal: false,
      includeVertical: true,
    });
    const rinaW1 = advisor.verticalOptions.find(
      (o) => o.characterId === rina.id && o.upgradeKind === 'sigWEngine'
    )!;
    expect(rinaW1.pullCost).toBe(LIMITED_WENGINE_PULL_COST);
    expect(rinaW1.costLabel).toBe('~62 pulls');
    expect(rinaW1.deltaTierScorePctPerPull).toBe(
      roundToCent(rinaW1.deltaTierScorePct! / LIMITED_WENGINE_PULL_COST)
    );

    const bd = computeCharacterInvestmentBreakdown(engine, {
      characterId: rina.id,
      builtCharacterIds: builtIds,
      tierListParams: {
        ...DEFAULT_TIER_LIST_PARAMS,
        onlyIncludeBuilt: true,
        onlyIncludeReleased: false,
      },
      investments: { rina: { mindscape: 0, hasSigWEngine: false } },
      applyInvestments: true,
    });
    expect(rinaW1.deltaTierScoreBaselinePct).toBe(
      -bd.tiers.sigWEngine!.deltaTierScorePct!
    );
    expect(rinaW1.baselineInvestmentLabel).toBe('M2W1');
    expect(rinaW1.deltaTierScorePct).toBeGreaterThan(0);
  });

  it('keeps Roster before/after % invariant and equal to Summary, while WhoToBuild exposes matching deltaTierScoreBaselinePct subtext', () => {
    const builtIds = [
      'sunbringer',
      'miyabi',
      'astra-yao',
      'yuzuha',
      'trigger',
      'yixuan',
      'sunna',
      'nicole',
      'lucy',
      'soukaku',
      'sigrid',
      'roxy',
    ];
    const params = {
      ...DEFAULT_TIER_LIST_PARAMS,
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
    };

    const eBase = createOptimizerEngine();
    eBase.init(CANONICAL_CHARACTERS, builtIds);
    const bdBeforeW1 = computeCharacterInvestmentBreakdown(eBase, {
      characterId: 'sunbringer',
      builtCharacterIds: builtIds,
      tierListParams: params,
      investments: {},
      applyInvestments: true,
    });

    const invW1: Record<string, AgentInvestment> = {
      sunbringer: { mindscape: 0, wEnginePhase: 1, hasSigWEngine: true },
    };
    const eW1 = createOptimizerEngine();
    eW1.init(
      CANONICAL_CHARACTERS,
      builtIds,
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      { investments: invW1, applyInvestments: true }
    );
    const bdAfterW1 = computeCharacterInvestmentBreakdown(eW1, {
      characterId: 'sunbringer',
      builtCharacterIds: builtIds,
      tierListParams: params,
      investments: invW1,
      applyInvestments: true,
    });

    // 1. Before/after W1 card % matches identically AND equals the top summary %
    expect(bdAfterW1.tiers.sigWEngine?.deltaTierScorePct).toBe(
      bdBeforeW1.tiers.sigWEngine?.deltaTierScorePct
    );
    expect(bdAfterW1.summary.deltaTierScorePct).toBe(
      bdAfterW1.tiers.sigWEngine?.deltaTierScorePct
    );

    // 2. Who To Build vertical upgrades on M0W1 Sunbringer keep current-anchored deltaTierScorePct
    //    AND expose deltaTierScoreBaselinePct matching Roster's M1 and W2 cards 1:1
    const advisor = computeGeneralPullAdvisor(eW1, {
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      includeHorizontal: false,
      includeVertical: true,
    });
    const sbM1 = advisor.verticalOptions.find(
      (o) =>
        o.characterId === 'sunbringer' &&
        o.upgradeKind === 'mindscape' &&
        o.toInvestment.mindscape === 1
    )!;
    const sbW2 = advisor.verticalOptions.find(
      (o) =>
        o.characterId === 'sunbringer' &&
        o.upgradeKind === 'sigWEngine' &&
        o.toInvestment.wEnginePhase === 2
    )!;
    expect(sbM1.baselineInvestmentLabel).toBe('M0W0');
    expect(sbM1.deltaTierScoreBaselinePct).toBe(
      bdAfterW1.tiers[1]?.deltaTierScorePct
    );
    expect(sbW2.baselineInvestmentLabel).toBe('M0W0');
    expect(sbW2.deltaTierScoreBaselinePct).toBe(
      bdAfterW1.tiers.W2?.deltaTierScorePct
    );
  });
});

