import { describe, expect, it } from 'vitest';
import { CANONICAL_CHARACTERS, DEFAULT_TIER_LIST_PARAMS } from '@/data';
import {
  computeTierList,
  createOptimizerEngine,
  evaluateSandboxTeam,
  formatInvestmentSummaryLabel,
  previewInvestmentSoloImpact,
  resolveActiveInvestmentModifiers,
  roundToCent,
  runAbBalanceDiff,
} from '@/engine';
import type {
  AgentInvestment,
  Character,
  EffectBlock,
  MindscapeLevel,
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

  it('evaluates A-rank M6 W0 as exact 0 baseline, monotonically penalizes M0..M5, guards tagsToAdd on missing tiers, and adds W1 positively', () => {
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

    // Baseline engine with NO investmentModifiers on Nicole (proves M6 W0 produces zero inflation)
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

    // 1. Default A-rank M6 W0 with full mindscapes[1..6] produces exact sumInvestment === 0 & exact baseline strength
    const defaultM6 = engine.getTeamBreakdown(0)!;
    expect(defaultM6.sumInvestment).toBe(0);
    expect(defaultM6.sumInvestmentByAgent).toEqual([0, 0, 0]);
    expect(defaultM6.totalStrength).toBe(refBreakdown.totalStrength);
    const nicoleSlot = defaultM6.characterIds.indexOf('nicole');
    expect(nicoleSlot).toBeGreaterThanOrEqual(0);
    expect(defaultM6.investmentDetailsByAgent?.[nicoleSlot]).toMatchObject({
      characterId: 'nicole',
      rank: 'A',
      baselineMindscape: 6,
      mindscape: 6,
      hasSigWEngine: false,
      isModified: false,
      summaryLabel: 'M6 Baseline',
      totalDelta: 0,
      entries: [],
    });

    // Explicit M6 W0 matches default M6 W0
    engine.setInvestments({ nicole: { mindscape: 6, hasSigWEngine: false } }, true);
    const explicitM6 = engine.getTeamBreakdown(0)!;
    expect(explicitM6.sumInvestment).toBe(0);
    expect(explicitM6.totalStrength).toBe(refBreakdown.totalStrength);

    // 2. Monotonic increase from M0 -> M1 -> M2 -> M3 -> M4 -> M5 -> M6 = 0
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
      engine.setInvestments({ nicole: { mindscape: m, hasSigWEngine: false } }, true);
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

    // 3. Verify M0 W0 equals exact -(M1..M6) using breakdown entries
    engine.setInvestments({ nicole: { mindscape: 0, hasSigWEngine: false } }, true);
    const m0Breakdown = engine.getTeamBreakdown(0)!;
    const m0NicoleDetail = m0Breakdown.investmentDetailsByAgent![nicoleSlot]!;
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
    expect(m0Breakdown.sumInvestment).toBeCloseTo(sumOfSixEntries, 1);

    // Guard check on resolveActiveInvestmentModifiers directly
    const resolvedM0 = resolveActiveInvestmentModifiers(
      customNicole,
      { mindscape: 0, hasSigWEngine: false },
      true
    );
    expect(resolvedM0.tagsToAdd).toEqual([]);
    expect(resolvedM0.effects).toEqual([]);
    expect(resolvedM0.missingEffects.length).toBeGreaterThan(0);
    expect(resolvedM0.baseStrengthDelta).toBeCloseTo(-(0.1 + 0.08 + 0.1), 5);
    expect(
      resolvedM0.activeEntries.every(
        (e) => e.sign === -1 && e.mode === 'missing-penalty'
      )
    ).toBe(true);

    // 4. Verify M6 W1 adds sigWEngine positively & injects VaultAmpTag
    engine.setInvestments({ nicole: { mindscape: 6, hasSigWEngine: true } }, true);
    const m6W1Breakdown = engine.getTeamBreakdown(0)!;
    const sigOnlyDelta = m6W1Breakdown.sumInvestment;
    expect(sigOnlyDelta).toBeGreaterThan(0);
    expect(m6W1Breakdown.sum3bTeamSynergy).toBeCloseTo(
      refBreakdown.sum3bTeamSynergy + 1.5,
      5
    );
    expect(m6W1Breakdown.investmentDetailsByAgent![nicoleSlot]!).toMatchObject({
      summaryLabel: 'W1',
      totalDelta: sigOnlyDelta,
    });
    expect(m6W1Breakdown.investmentDetailsByAgent![nicoleSlot]!.entries).toHaveLength(1);
    expect(m6W1Breakdown.investmentDetailsByAgent![nicoleSlot]!.entries[0]).toMatchObject({
      key: 'sigWEngine',
      sign: 1,
      mode: 'bonus',
    });

    // 5. Verify M4 W0 subtracts M5 + M6, and M4 W1 subtracts (M5 + M6) and adds sigWEngine
    engine.setInvestments({ nicole: { mindscape: 4, hasSigWEngine: false } }, true);
    const m4W0Breakdown = engine.getTeamBreakdown(0)!;
    const m4Penalty = m4W0Breakdown.sumInvestment;
    expect(m4Penalty).toBeLessThan(0);
    expect(m4W0Breakdown.investmentDetailsByAgent![nicoleSlot]!.summaryLabel).toBe(
      'Missing M5–M6'
    );
    expect(
      m4W0Breakdown.investmentDetailsByAgent![nicoleSlot]!.entries.map((e) => e.key)
    ).toEqual([5, 6]);

    engine.setInvestments({ nicole: { mindscape: 4, hasSigWEngine: true } }, true);
    const m4W1Breakdown = engine.getTeamBreakdown(0)!;
    expect(m4W1Breakdown.sumInvestment).toBeCloseTo(
      roundToCent(sigOnlyDelta + m4Penalty),
      2
    );
    expect(m4W1Breakdown.sum3bTeamSynergy).toBeCloseTo(
      refBreakdown.sum3bTeamSynergy + 1.5,
      5
    );
    const m4W1Detail = m4W1Breakdown.investmentDetailsByAgent![nicoleSlot]!;
    expect(m4W1Detail.summaryLabel).toBe('Missing M5–M6 + W1');
    expect(m4W1Detail.entries.map((e) => ({ key: e.key, sign: e.sign, mode: e.mode }))).toEqual([
      { key: 5, sign: -1, mode: 'missing-penalty' },
      { key: 6, sign: -1, mode: 'missing-penalty' },
      { key: 'sigWEngine', sign: 1, mode: 'bonus' },
    ]);

    // Solo preview helper reports exact negative base/flat/self deltas & team-scaled flags
    const resolvedM4W0 = resolveActiveInvestmentModifiers(
      customNicole,
      { mindscape: 4, hasSigWEngine: false },
      true
    );
    const soloM4W0 = previewInvestmentSoloImpact(customNicole, resolvedM4W0);
    expect(soloM4W0.soloDelta).toBe(-0.1);
    expect(soloM4W0.deltaByEntryKey[5]).toBe(-0.1);
    expect(soloM4W0.hasTeamScaledEffects).toBe(true);
    expect(soloM4W0.teamScaledEntryKeys).toContain(6);

    // 6. applyInvestments = false restores exact M6 W0 baseline even with M0 W1 saved
    engine.setInvestments({ nicole: { mindscape: 0, hasSigWEngine: true } }, false);
    const globalBaseline = engine.getTeamBreakdown(0)!;
    expect(globalBaseline.sumInvestment).toBe(0);
    expect(globalBaseline.totalStrength).toBe(refBreakdown.totalStrength);
  });

  it('formats investment summary labels cleanly across S-rank and A-rank levels', () => {
    expect(formatInvestmentSummaryLabel('S', { mindscape: 0, hasSigWEngine: false })).toBe('M0 Baseline');
    expect(formatInvestmentSummaryLabel('S', { mindscape: 1, hasSigWEngine: false })).toBe('M1');
    expect(formatInvestmentSummaryLabel('S', { mindscape: 2, hasSigWEngine: false })).toBe('M1–M2');
    expect(formatInvestmentSummaryLabel('S', { mindscape: 0, hasSigWEngine: true })).toBe('W1');
    expect(formatInvestmentSummaryLabel('S', { mindscape: 2, hasSigWEngine: true })).toBe('M1–M2 + W1');

    expect(formatInvestmentSummaryLabel('A', { mindscape: 6, hasSigWEngine: false })).toBe('M6 Baseline');
    expect(formatInvestmentSummaryLabel('A', { mindscape: 5, hasSigWEngine: false })).toBe('Missing M6');
    expect(formatInvestmentSummaryLabel('A', { mindscape: 4, hasSigWEngine: false })).toBe('Missing M5–M6');
    expect(formatInvestmentSummaryLabel('A', { mindscape: 0, hasSigWEngine: false })).toBe('Missing M1–M6');
    expect(formatInvestmentSummaryLabel('A', { mindscape: 6, hasSigWEngine: true })).toBe('W1');
    expect(formatInvestmentSummaryLabel('A', { mindscape: 4, hasSigWEngine: true })).toBe('Missing M5–M6 + W1');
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
});
