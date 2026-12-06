import { describe, expect, it } from 'vitest';
import { CANONICAL_CHARACTERS, DEFAULT_TIER_LIST_PARAMS } from '@/data';
import {
  computeTierList,
  createOptimizerEngine,
  evaluateSandboxTeam,
  runAbBalanceDiff,
} from '@/engine';
import type { Character, EffectBlock } from '@/types';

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

    // M1 cumulative investment on S-rank Miyabi
    engine.setInvestments({ miyabi: { mindscape: 1, hasSigWEngine: false } }, true);
    const m1Breakdown = engine.getTeamBreakdown(teamId)!;
    expect(m1Breakdown.sumInvestment).toBeGreaterThan(0);
    expect(m1Breakdown.totalStrength).toBeGreaterThan(baseBreakdown.totalStrength);

    // M2 accumulates M1 + M2
    engine.setInvestments({ miyabi: { mindscape: 2, hasSigWEngine: false } }, true);
    const m2Breakdown = engine.getTeamBreakdown(teamId)!;
    expect(m2Breakdown.sumInvestment).toBeGreaterThan(m1Breakdown.sumInvestment);

    // M6 + Signature W-Engine stacks cumulatively
    engine.setInvestments({ miyabi: { mindscape: 6, hasSigWEngine: true } }, true);
    const m6W1Breakdown = engine.getTeamBreakdown(teamId)!;
    expect(m6W1Breakdown.sumInvestment).toBeGreaterThan(m2Breakdown.sumInvestment);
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

  it('uses M6 baseline = 0 for A-rank agents and isolates scope:self and tagsToAdd before team formulas', () => {
    const miyabiBase = CANONICAL_CHARACTERS.find((c) => c.id === 'miyabi')!;
    const astraBase = CANONICAL_CHARACTERS.find((c) => c.id === 'astra-yao')!;
    const nicoleBase = CANONICAL_CHARACTERS.find((c) => c.id === 'nicole')!;

    const customNicole: Character = {
      ...nicoleBase,
      investmentModifiers: {
        sigWEngineName: 'The Vault (Custom)',
        sigWEngine: {
          tagsToAdd: ['VaultAmpTag'],
          effects: [
            {
              type: 'statEffect',
              label: 'Nicole Self Score Bonus',
              scope: 'self',
              stat: 'flatScore',
              amount: 0.45,
            },
          ],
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
      ],
    };

    const trio = [miyabiBase, customAstra, customNicole];
    const engine = createOptimizerEngine();
    engine.init(
      trio,
      trio.map((c) => c.id),
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      {
        investments: { nicole: { mindscape: 6, hasSigWEngine: false } },
        applyInvestments: true,
      }
    );

    // Nicole is A-rank at M6 without sig W-Engine -> baseline 0
    const m6Baseline = engine.getTeamBreakdown(0)!;
    expect(m6Baseline.sumInvestment).toBe(0);

    // Enable Sig W-Engine -> injects VaultAmpTag into Team.Tags (triggering Astra's formula) & adds Nicole's self buff only to Nicole's slot
    engine.setInvestments(
      { nicole: { mindscape: 6, hasSigWEngine: true } },
      true
    );
    const sigBreakdown = engine.getTeamBreakdown(0)!;
    expect(sigBreakdown.sumInvestment).toBeGreaterThan(0);
    expect(sigBreakdown.sum3bTeamSynergy).toBeCloseTo(
      m6Baseline.sum3bTeamSynergy + 1.5,
      5
    );

    const nicoleSlotIdx = sigBreakdown.characterIds.indexOf('nicole');
    expect(nicoleSlotIdx).toBeGreaterThanOrEqual(0);
    sigBreakdown.sumInvestmentByAgent.forEach((val, slotIdx) => {
      if (slotIdx === nicoleSlotIdx) {
        expect(val).toBeGreaterThan(0);
      } else {
        expect(val).toBe(0);
      }
    });
  });

  it('produces identical strengths between incremental setInvestments and full cold OptimizerEngine init', () => {
    const subset = CANONICAL_CHARACTERS.slice(0, 12);
    const builtIds = subset.slice(0, 8).map((c) => c.id);
    const targetId = subset[0]!.id;
    const targetInvestments = {
      [targetId]: { mindscape: 2 as const, hasSigWEngine: true },
    };

    const incrementalEngine = createOptimizerEngine();
    incrementalEngine.init(subset, builtIds);
    incrementalEngine.setInvestments(targetInvestments, true);

    const coldEngine = createOptimizerEngine();
    coldEngine.init(
      subset,
      builtIds,
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      {
        investments: targetInvestments,
        applyInvestments: true,
      }
    );

    const incTeams = incrementalEngine
      .queryTeams({
        onlyIncludeBuilt: false,
        onlyIncludeReleased: false,
        offset: 0,
        limit: 500,
      })
      .teams.slice()
      .sort((a, b) => a.teamId - b.teamId);
    const coldTeams = coldEngine
      .queryTeams({
        onlyIncludeBuilt: false,
        onlyIncludeReleased: false,
        offset: 0,
        limit: 500,
      })
      .teams.slice()
      .sort((a, b) => a.teamId - b.teamId);

    expect(incTeams.length).toBe(coldTeams.length);
    for (let i = 0; i < incTeams.length; i++) {
      expect(incTeams[i]!.teamId).toBe(coldTeams[i]!.teamId);
      expect(incTeams[i]!.totalStrength).toBeCloseTo(coldTeams[i]!.totalStrength, 6);
    }

    const incTier = computeTierList(incrementalEngine, DEFAULT_TIER_LIST_PARAMS);
    const coldTier = computeTierList(coldEngine, DEFAULT_TIER_LIST_PARAMS);
    expect(incTier.entries.map((e) => e.tierScore)).toEqual(
      coldTier.entries.map((e) => e.tierScore)
    );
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
