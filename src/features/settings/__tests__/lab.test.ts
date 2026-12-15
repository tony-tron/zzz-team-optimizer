import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OptimizerProvider } from '@/context';
import { CANONICAL_CHARACTERS, DEFAULT_TIER_LIST_PARAMS } from '@/data';
import {
  STAT_CALIBRATIONS,
  createOptimizerEngine,
  evaluateSandboxTeam,
  runAbBalanceDiff,
} from '@/engine';
import { UserProfileProvider } from '@/state';
import {
  getDerivedDamageFocus,
  type Character,
  type EffectBlock,
  type StatEffectKey,
} from '@/types';
import {
  AB_DIFF_SCENARIOS,
  CALIBRATION_DISPLAY_SPECS,
  LAB_SESSION_STORAGE_KEY,
  LabPanel,
  SANDBOX_QUICK_PRESETS,
  applyLabDraftPatches,
  applyLabDraftTierListOverrides,
  applySingleCharacterDraftPatch,
  buildAbDiffScenarioInvestments,
  countDraftFieldsByTab,
  createDefaultLabSessionState,
  formatCalibrationPercentDelta,
  getLabSessionState,
  getReferenceStrengthValue,
  parseLabDraftImportJson,
  rehydrateLabSessionFromStorage,
  resetAllAbDiffDrafts,
  resetAllLabTierListOverrides,
  resetLabDraftCharacter,
  resetLabDraftCharacterField,
  resetLabSession,
  resetLabTierListOverride,
  resetSandboxSession,
  serializeLabDraftJson,
  setLabCalibrationOverride,
  setLabDraftCharacterField,
  setLabEngineOverride,
  setLabMode,
  setLabTierListOverride,
  unitMultiplierFromReferenceStrength,
  updateAbDiffSession,
  updateSandboxSession,
} from '../index';

const CHARACTERS_BY_ID = new Map(CANONICAL_CHARACTERS.map((c) => [c.id, c]));

describe('Theorycrafting Lab: Default Sandbox Parity & Empty Effects', () => {
  beforeEach(() => {
    resetLabSession();
  });

  it('defaults sandbox effects to an empty array so squads match Teams Explorer exact scores out of the box', () => {
    const defaults = createDefaultLabSessionState();
    expect(defaults.sandbox.effects).toEqual([]);
    expect(defaults.sandbox.slotInvestments).toEqual({});
    expect(defaults.sandbox.preserveSlotOrder).toBe(false);

    const engine = createOptimizerEngine();
    engine.init(
      CANONICAL_CHARACTERS,
      CANONICAL_CHARACTERS.map((c) => c.id),
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      { investments: {}, applyInvestments: false }
    );

    const triosToCheck: Array<[string, string, string]> = [
      ['ju-fufu', 'lucia', 'yixuan'],
      ['miyabi', 'astra-yao', 'nicole'],
    ];

    for (const trio of triosToCheck) {
      const explorerQuery = engine.queryTeams({
        onlyIncludeBuilt: false,
        onlyIncludeReleased: false,
        includeCharacterIds: trio,
        offset: 0,
        limit: 5,
      });
      expect(explorerQuery.teams).toHaveLength(1);
      const explorerTeam = explorerQuery.teams[0]!;

      const sandboxRes = evaluateSandboxTeam(engine, {
        characterIds: trio,
        effects: defaults.sandbox.effects,
      });

      expect(sandboxRes.sandboxEffectsScore).toBe(0);
      expect(sandboxRes.breakdown.sum4UniversalBuff).toBe(0);
      expect(sandboxRes.breakdown.totalStrength).toBeCloseTo(
        explorerTeam.totalStrength,
        6
      );
    }
  });

  it('supports on-demand quick-add buff presets without polluting the default empty state', () => {
    expect(SANDBOX_QUICK_PRESETS.length).toBeGreaterThanOrEqual(3);
    const engine = createOptimizerEngine();
    const subset = CANONICAL_CHARACTERS.filter((c) =>
      ['ju-fufu', 'lucia', 'yixuan'].includes(c.id)
    );
    engine.init(subset, subset.map((c) => c.id));

    const baseRes = evaluateSandboxTeam(engine, {
      characterIds: ['ju-fufu', 'lucia', 'yixuan'],
      effects: [],
    });
    const quickBlock = SANDBOX_QUICK_PRESETS[0]!.createBlock();
    const buffedRes = evaluateSandboxTeam(engine, {
      characterIds: ['ju-fufu', 'lucia', 'yixuan'],
      effects: [quickBlock],
    });

    expect(baseRes.sandboxEffectsScore).toBe(0);
    expect(buffedRes.sandboxEffectsScore).toBeGreaterThan(0);
    expect(buffedRes.breakdown.totalStrength).toBeGreaterThan(
      baseRes.breakdown.totalStrength
    );
  });
});

describe('Theorycrafting Lab: Full-Field Character Draft Editing & Calibration UX', () => {
  beforeEach(() => {
    resetLabSession();
  });

  it('draft-edits core stats, tags, damageBreakdown, focus, benefits, teamSynergy formulas, and investmentModifiers in isolation', () => {
    const miyabi = CHARACTERS_BY_ID.get('miyabi')!;
    const originalBaseStrength = miyabi.baseStrength;
    const originalTeamSynergyLen = miyabi.teamSynergy.length;
    const originalDamageFocus = getDerivedDamageFocus(miyabi.damageBreakdown);

    const extraFormula: EffectBlock = {
      type: 'formula',
      id: 'draft-lab-formula-1',
      label: 'Lab Custom Synergy Test',
      expression: 'NumIce >= 1 ? 1.25 : 0',
    };

    setLabDraftCharacterField('miyabi', 'baseStrength', miyabi.baseStrength + 0.5, miyabi);
    setLabDraftCharacterField('miyabi', 'fieldTime', 1.25, miyabi);
    setLabDraftCharacterField('miyabi', 'stunExtension', 0.25, miyabi);
    setLabDraftCharacterField('miyabi', 'tags', [...miyabi.tags, 'LabDraftTag'], miyabi);
    setLabDraftCharacterField(
      'miyabi',
      'damageBreakdown.basicAttack',
      miyabi.damageBreakdown.basicAttack + 0.5,
      miyabi
    );
    setLabDraftCharacterField('miyabi', 'focus.aftershock', 0.75, miyabi);
    setLabDraftCharacterField('miyabi', 'benefits.atk', miyabi.benefits.atk + 0.5, miyabi);
    setLabDraftCharacterField('miyabi', 'benefits.damageBonus', 2.5, miyabi);
    setLabDraftCharacterField(
      'miyabi',
      'teamSynergy',
      [...miyabi.teamSynergy, extraFormula],
      miyabi
    );
    setLabDraftCharacterField('miyabi', 'investmentModifiers.sigWEngineName', 'Draft Shrine', miyabi);
    setLabDraftCharacterField(
      'miyabi',
      'investmentModifiers.mindscapes.2',
      {
        summary: 'Draft M2 Buff',
        effects: [
          {
            type: 'statEffect',
            scope: 'self',
            stat: 'critRatePct',
            amount: 15,
          },
        ],
      },
      miyabi
    );

    const patch = getLabSessionState().abDiff.draftPatches.miyabi!;
    const tabCounts = countDraftFieldsByTab(patch);
    expect(tabCounts.core).toBe(4);
    expect(tabCounts['damage-focus']).toBe(2);
    expect(tabCounts.benefits).toBe(2);
    expect(tabCounts.synergy).toBe(1);
    expect(tabCounts.investments).toBe(2);

    const draftMiyabi = applySingleCharacterDraftPatch(miyabi, patch);
    expect(draftMiyabi.baseStrength).toBe(originalBaseStrength + 0.5);
    expect(draftMiyabi.fieldTime).toBe(1.25);
    expect(draftMiyabi.stunExtension).toBe(0.25);
    expect(draftMiyabi.tags).toContain('LabDraftTag');
    expect(getDerivedDamageFocus(draftMiyabi.damageBreakdown)).toBeCloseTo(
      originalDamageFocus + 0.5,
      6
    );
    expect(draftMiyabi.focus.aftershock).toBe(0.75);
    expect(draftMiyabi.benefits.atk).toBeCloseTo(miyabi.benefits.atk + 0.5, 6);
    expect(draftMiyabi.benefits.damageBonus).toBe(2.5);
    expect(draftMiyabi.teamSynergy).toHaveLength(originalTeamSynergyLen + 1);
    expect(draftMiyabi.investmentModifiers?.sigWEngineName).toBe('Draft Shrine');

    // Canonical character was strictly NOT mutated
    expect(miyabi.baseStrength).toBe(originalBaseStrength);
    expect(miyabi.teamSynergy).toHaveLength(originalTeamSynergyLen);
    expect(miyabi.tags).not.toContain('LabDraftTag');

    // Verify A/B diff reflects the full-field teamSynergy & benefits edits
    const subset = CANONICAL_CHARACTERS.slice(0, 10).concat(
      CANONICAL_CHARACTERS.slice(0, 10).some((c) => c.id === 'miyabi')
        ? []
        : [miyabi]
    );
    const baselineEngine = createOptimizerEngine();
    baselineEngine.init(subset, subset.map((c) => c.id));

    const draftRoster = applyLabDraftPatches(
      subset,
      getLabSessionState().abDiff.draftPatches
    );
    const diff = runAbBalanceDiff(baselineEngine, {
      draftCharacters: draftRoster,
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
    });
    const miyabiTeam = diff.topTeamShakeups.find((t) =>
      t.characterIds.includes('miyabi')
    );
    expect(miyabiTeam).toBeDefined();
    expect(miyabiTeam!.deltaStrength).toBeGreaterThan(1.0);
    expect(diff.tierMovers.length).toBeGreaterThan(0);

    // Also verify a non-#1 agent buffed solely via teamSynergy formula rises in Tier Score
    const anby = subset.find((c) => c.id === 'anby')!;
    const anbyBuffed = applyLabDraftPatches(subset, {
      anby: {
        teamSynergy: [
          ...anby.teamSynergy,
          {
            type: 'formula',
            label: 'Draft Team Synergy Surge',
            expression: 'NumElectric >= 1 ? 3.5 : 0',
          },
        ],
      },
    });
    const anbyDiff = runAbBalanceDiff(baselineEngine, {
      draftCharacters: anbyBuffed,
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
    });
    const anbyMover = anbyDiff.tierMovers.find((m) => m.characterId === 'anby');
    expect(anbyMover).toBeDefined();
    expect(anbyMover!.deltaTierScore).toBeGreaterThan(0);

    // Reverting a single field back to baseline auto-prunes it from draftPatches
    setLabDraftCharacterField('miyabi', 'baseStrength', originalBaseStrength, miyabi);
    expect(getLabSessionState().abDiff.draftPatches.miyabi?.baseStrength).toBeUndefined();

    // Per-field reset and per-agent reset work cleanly
    resetLabDraftCharacterField('miyabi', 'teamSynergy');
    expect(getLabSessionState().abDiff.draftPatches.miyabi?.teamSynergy).toBeUndefined();
    resetLabDraftCharacter('miyabi');
    expect(getLabSessionState().abDiff.draftPatches.miyabi).toBeUndefined();
  });

  it('provides human-friendly reference calibration labels and exact multiplier conversions for every StatEffectKey', () => {
    const statKeys = Object.keys(STAT_CALIBRATIONS) as StatEffectKey[];
    for (const key of statKeys) {
      const meta = CALIBRATION_DISPLAY_SPECS[key];
      expect(meta).toBeDefined();
      expect(meta.referenceAmount).toBeGreaterThan(0);
      expect(meta.referenceUnitText.length).toBeGreaterThan(0);

      const defaultRef = getReferenceStrengthValue(key, STAT_CALIBRATIONS[key].multiplier);
      const roundTripMult = unitMultiplierFromReferenceStrength(key, defaultRef);
      expect(roundTripMult).toBeCloseTo(STAT_CALIBRATIONS[key].multiplier, 8);
      expect(formatCalibrationPercentDelta(key, undefined)).toEqual({
        label: 'Default',
        deltaPct: 0,
        isChanged: false,
      });
    }

    expect(getReferenceStrengthValue('dmgBonusPct', 0.01)).toBe(1);
    expect(getReferenceStrengthValue('atkPct', 0.025)).toBe(0.25);
    expect(getReferenceStrengthValue('anomalyProficiency', 1 / 300)).toBe(1);

    const boostedDmgMult = unitMultiplierFromReferenceStrength('dmgBonusPct', 1.2);
    expect(boostedDmgMult).toBeCloseTo(0.012, 8);
    expect(formatCalibrationPercentDelta('dmgBonusPct', boostedDmgMult)).toEqual({
      label: '+20%',
      deltaPct: 20,
      isChanged: true,
    });
  });
});

describe('Theorycrafting Lab: Investment Comparison Scenarios in A/B Balance Diff', () => {
  it('builds investment maps for all 8 scenarios (including Awakened Potential P0 vs P6) and executes isolated investment A/B diffs without mutating baselineEngine', () => {
    expect(AB_DIFF_SCENARIOS).toHaveLength(8);

    const baseSlice = CANONICAL_CHARACTERS.filter((c) =>
      ['miyabi', 'astra-yao', 'nicole', 'anby', 'billy', 'ellen'].includes(c.id)
    ).map((c): Character => {
      if (c.id === 'miyabi') {
        return {
          ...c,
          investmentModifiers: {
            sigWEngineName: 'Hailstorm Shrine',
            sigWEngine: {
              effects: [
                {
                  type: 'statEffect',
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
                    scope: 'self',
                    stat: 'defShredPct',
                    amount: 15,
                  },
                ],
              },
              2: {
                effects: [
                  {
                    type: 'statEffect',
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
                    scope: 'self',
                    stat: 'flatScore',
                    amount: 1.5,
                  },
                ],
              },
            },
          },
        };
      }
      if (c.id === 'ellen') {
        return {
          ...c,
          investmentModifiers: {
            ...c.investmentModifiers,
            potentials: {
              1: { summary: 'P1 Permafrost Zone', baseStrengthDelta: 0.6 },
              2: { summary: 'P2 Ice RES Shred', baseStrengthDelta: 0.2 },
              6: { summary: 'P6 Awakening Lv.6', baseStrengthDelta: 0.2 },
            },
          },
        };
      }
      return c;
    });

    const savedInv = {
      miyabi: { mindscape: 1 as const, hasSigWEngine: false },
    };

    const customCfg = buildAbDiffScenarioInvestments('custom', baseSlice, savedInv);
    expect(customCfg).toEqual({});

    const savedCfg = buildAbDiffScenarioInvestments(
      'saved-investments',
      baseSlice,
      savedInv
    );
    expect(savedCfg.baselineApplyInvestments).toBe(false);
    expect(savedCfg.draftApplyInvestments).toBe(true);
    expect(savedCfg.draftInvestments).toEqual(savedInv);

    const sM0W1Cfg = buildAbDiffScenarioInvestments('s-rank-m0w1', baseSlice);
    expect(sM0W1Cfg.draftInvestments?.miyabi).toEqual({
      mindscape: 0,
      wEnginePhase: 1,
      hasSigWEngine: true,
    });
    expect(sM0W1Cfg.draftInvestments?.nicole).toBeUndefined();

    const sM2W1Cfg = buildAbDiffScenarioInvestments('s-rank-m2w1', baseSlice);
    expect(sM2W1Cfg.draftInvestments?.miyabi).toEqual({
      mindscape: 2,
      wEnginePhase: 1,
      hasSigWEngine: true,
    });

    const sM6W1Cfg = buildAbDiffScenarioInvestments('s-rank-m6w1', baseSlice);
    expect(sM6W1Cfg.draftInvestments?.miyabi).toEqual({
      mindscape: 6,
      wEnginePhase: 1,
      hasSigWEngine: true,
    });

    const aM0Cfg = buildAbDiffScenarioInvestments('a-rank-m0', baseSlice);
    expect(aM0Cfg.draftInvestments?.nicole).toEqual({
      mindscape: 0,
      wEnginePhase: 0,
      hasSigWEngine: false,
    });
    expect(aM0Cfg.draftInvestments?.miyabi).toBeUndefined();

    const potP0Cfg = buildAbDiffScenarioInvestments(
      'awakened-potential-p0',
      baseSlice
    );
    expect(potP0Cfg.baselineApplyInvestments).toBe(false);
    expect(potP0Cfg.draftApplyInvestments).toBe(true);
    expect(potP0Cfg.draftInvestments?.ellen).toEqual({
      mindscape: 0,
      wEnginePhase: 0,
      hasSigWEngine: false,
      potential: 0,
    });
    expect(potP0Cfg.draftInvestments?.miyabi).toBeUndefined();

    // Initialize baselineEngine WITH saved investments active to verify scenario diffs still cleanly isolate baselineApplyInvestments: false!
    const baselineEngine = createOptimizerEngine();
    baselineEngine.init(
      baseSlice,
      baseSlice.map((c) => c.id),
      [],
      DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold,
      { investments: savedInv, applyInvestments: true }
    );
    const preApply = baselineEngine.getApplyInvestments();

    const potDiff = runAbBalanceDiff(baselineEngine, {
      draftCharacters: baseSlice,
      ...potP0Cfg,
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
    });
    const ellenMover = potDiff.tierMovers.find((m) => m.characterId === 'ellen');
    expect(ellenMover).toBeDefined();
    expect(ellenMover!.deltaTierScore).toBeLessThan(0);
    const preInv = baselineEngine.getInvestments();

    const m0w1Diff = runAbBalanceDiff(baselineEngine, {
      draftCharacters: baseSlice,
      ...sM0W1Cfg,
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
    });
    const m6w1Diff = runAbBalanceDiff(baselineEngine, {
      draftCharacters: baseSlice,
      ...sM6W1Cfg,
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
    });

    const m0w1Top = m0w1Diff.topTeamShakeups.find((t) =>
      t.characterIds.includes('miyabi')
    );
    const m6w1Top = m6w1Diff.topTeamShakeups.find((t) =>
      t.characterIds.includes('miyabi')
    );
    expect(m0w1Top).toBeDefined();
    expect(m6w1Top).toBeDefined();
    expect(m0w1Top!.deltaStrength).toBeGreaterThan(0);
    expect(m6w1Top!.deltaStrength).toBeGreaterThan(m0w1Top!.deltaStrength);

    // Baseline engine remained strictly unmutated
    expect(baselineEngine.getApplyInvestments()).toBe(preApply);
    expect(baselineEngine.getInvestments()).toEqual(preInv);
  });
});

describe('Theorycrafting Lab: Draft JSON Import/Export Round-Trip & Validation', () => {
  it('round-trips full draft patches, calibration overrides, and scenarioId through serialize/parse', () => {
    const miyabi = CHARACTERS_BY_ID.get('miyabi')!;
    const exported = serializeLabDraftJson({
      scenarioId: 's-rank-m2w1',
      draftPatches: {
        miyabi: {
          baseStrength: miyabi.baseStrength + 0.5,
          'benefits.atk': miyabi.benefits.atk + 0.25,
          teamSynergy: [
            ...miyabi.teamSynergy,
            {
              type: 'statEffect',
              scope: 'team',
              stat: 'dmgBonusPct',
              amount: 20,
            },
          ],
          'investmentModifiers.mindscapes.2': {
            summary: 'Imported M2',
            baseStrengthDelta: 0.5,
          },
        },
      },
      calibrationOverrides: {
        dmgBonusPct: 0.012,
        atkPct: 0.03,
      },
      engineOverrides: {
        lacerationMultiplier: 2,
        damageCrowdingThreshold: 2.5,
      },
      tierListOverrides: {
        metaAutoTopPercent: 0.025,
        topTeamAggregation: 'weightedMean',
        metaFlexibilityCurve: 'linear',
        tierScoreStrongerWeight: 0.85,
        wheelchairPenaltyWeight: 0.35,
        wheelchairPenaltyTolerance: 0.25,
      },
    });

    const parsed = parseLabDraftImportJson(exported, CHARACTERS_BY_ID);
    expect(parsed.error).toBeUndefined();
    expect(parsed.warnings).toHaveLength(0);
    expect(parsed.scenarioId).toBe('s-rank-m2w1');
    expect(parsed.appliedPatchCount).toBe(4);
    expect(parsed.appliedCalibrationCount).toBe(2);
    expect(parsed.appliedEngineCount).toBe(2);
    expect(parsed.appliedTierListCount).toBe(6);
    expect(parsed.draftPatches.miyabi?.baseStrength).toBe(
      miyabi.baseStrength + 0.5
    );
    expect(parsed.draftPatches.miyabi?.['benefits.atk']).toBe(
      miyabi.benefits.atk + 0.25
    );
    expect(parsed.calibrationOverrides.dmgBonusPct).toBe(0.012);
    expect(parsed.calibrationOverrides.atkPct).toBe(0.03);
    expect(parsed.engineOverrides.lacerationMultiplier).toBe(2);
    expect(parsed.engineOverrides.damageCrowdingThreshold).toBe(2.5);
    expect(parsed.tierListOverrides).toEqual({
      metaAutoTopPercent: 0.025,
      topTeamAggregation: 'weightedMean',
      metaFlexibilityCurve: 'linear',
      tierScoreStrongerWeight: 0.85,
      wheelchairPenaltyWeight: 0.35,
      wheelchairPenaltyTolerance: 0.25,
    });
  });

  it('accepts nested partial objects and Maintainer Overrides Patch JSON while rejecting malformed inputs cleanly', () => {
    const miyabi = CHARACTERS_BY_ID.get('miyabi')!;
    const nestedJson = JSON.stringify({
      draftCharacterPatches: {
        miyabi: {
          baseStrength: miyabi.baseStrength + 0.25,
          benefits: { atk: miyabi.benefits.atk + 0.4 },
          focus: { aftershock: 0.5 },
        },
        'unknown-agent-xyz': { baseStrength: 5 },
      },
      draftCalibrationOverrides: {
        notAStat: 1,
        critDmgPct: 0.015,
      },
    });

    const nestedParsed = parseLabDraftImportJson(nestedJson, CHARACTERS_BY_ID);
    expect(nestedParsed.error).toBeUndefined();
    expect(nestedParsed.draftPatches.miyabi?.['benefits.atk']).toBe(
      miyabi.benefits.atk + 0.4
    );
    expect(nestedParsed.draftPatches.miyabi?.['focus.aftershock']).toBe(0.5);
    expect(nestedParsed.calibrationOverrides.critDmgPct).toBe(0.015);
    expect(nestedParsed.warnings.length).toBeGreaterThanOrEqual(2);

    const maintainerOverridesJson = JSON.stringify({
      overrides: {
        characters: {
          miyabi: {
            baseStrength: {
              value: miyabi.baseStrength + 0.75,
              baseAtEdit: miyabi.baseStrength,
              editedAt: '2026-12-06T00:00:00.000Z',
            },
          },
        },
      },
    });
    const maintainerParsed = parseLabDraftImportJson(
      maintainerOverridesJson,
      CHARACTERS_BY_ID
    );
    expect(maintainerParsed.error).toBeUndefined();
    expect(maintainerParsed.draftPatches.miyabi?.baseStrength).toBe(
      miyabi.baseStrength + 0.75
    );

    const badJson = parseLabDraftImportJson('{ not valid json', CHARACTERS_BY_ID);
    expect(badJson.error).toContain('Invalid JSON syntax');
  });
});

describe('Theorycrafting Lab: Session Persistence Across Tab & Section Switches', () => {
  let originalWindow: typeof globalThis.window | undefined;

  beforeEach(() => {
    originalWindow = globalThis.window;
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      get length() {
        return store.size;
      },
    };
    Object.defineProperty(globalThis, 'window', {
      value: { sessionStorage: mockStorage },
      configurable: true,
      writable: true,
    });
    resetLabSession();
  });

  afterEach(() => {
    resetLabSession();
    if (originalWindow === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  it('persists sandbox trio, effects, slotInvestments, A/B draft patches, calibration overrides, and active mode across rehydration', () => {
    const miyabi = CHARACTERS_BY_ID.get('miyabi')!;

    setLabMode('ab-diff');
    updateSandboxSession((prev) => ({
      ...prev,
      slotIds: ['ju-fufu', 'lucia', 'yixuan'],
      preserveSlotOrder: true,
      slotInvestments: { yixuan: { mindscape: 2, hasSigWEngine: true } },
      effects: [SANDBOX_QUICK_PRESETS[0]!.createBlock()],
    }));
    updateAbDiffSession((prev) => ({
      ...prev,
      selectedCharId: 'miyabi',
      activeEditorTab: 'synergy',
      scenarioId: 's-rank-m2w1',
      selectedPresetId: 'none',
    }));
    setLabDraftCharacterField('miyabi', 'baseStrength', miyabi.baseStrength + 0.5, miyabi);
    setLabCalibrationOverride('dmgBonusPct', 0.012);
    setLabEngineOverride('lacerationMultiplier', 2);

    expect(window.sessionStorage.getItem(LAB_SESSION_STORAGE_KEY)).not.toBeNull();

    // Simulate unmount / remount rehydration from sessionStorage
    const rehydrated = rehydrateLabSessionFromStorage();
    expect(rehydrated.mode).toBe('ab-diff');
    expect(rehydrated.sandbox.slotIds).toEqual(['ju-fufu', 'lucia', 'yixuan']);
    expect(rehydrated.sandbox.preserveSlotOrder).toBe(true);
    expect(rehydrated.sandbox.slotInvestments.yixuan).toEqual({
      mindscape: 2,
      hasSigWEngine: true,
    });
    expect(rehydrated.sandbox.effects).toHaveLength(1);
    expect(rehydrated.abDiff.selectedCharId).toBe('miyabi');
    expect(rehydrated.abDiff.activeEditorTab).toBe('synergy');
    expect(rehydrated.abDiff.scenarioId).toBe('s-rank-m2w1');
    expect(rehydrated.abDiff.selectedPresetId).toBe('none');
    expect(rehydrated.abDiff.draftPatches.miyabi?.baseStrength).toBe(
      miyabi.baseStrength + 0.5
    );
    expect(rehydrated.abDiff.calibrationOverrides.dmgBonusPct).toBe(0.012);
    expect(rehydrated.abDiff.engineOverrides.lacerationMultiplier).toBe(2);

    // Independent resets clear only their respective sections
    resetSandboxSession(null);
    expect(getLabSessionState().sandbox.effects).toEqual([]);
    expect(getLabSessionState().sandbox.slotIds).toBeNull();
    expect(getLabSessionState().abDiff.draftPatches.miyabi).toBeDefined();

    resetAllAbDiffDrafts();
    expect(getLabSessionState().abDiff.draftPatches).toEqual({});
    expect(getLabSessionState().abDiff.calibrationOverrides).toEqual({});
    expect(getLabSessionState().abDiff.engineOverrides).toEqual({});
    expect(getLabSessionState().abDiff.scenarioId).toBe('custom');
  });

  it('applies draftEngineOverrides (e.g. lacerationMultiplier) in isolated runAbBalanceDiff', () => {
    const baselineEngine = createOptimizerEngine();
    baselineEngine.init(CANONICAL_CHARACTERS, [], [], 12, {
      applyInvestments: false,
    });

    const diff = runAbBalanceDiff(baselineEngine, {
      draftCharacters: CANONICAL_CHARACTERS,
      draftEngineOverrides: { lacerationMultiplier: 1.5 },
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      onlyIncludeBuilt: false,
      onlyIncludeReleased: true,
    });

    const sunbringerMover = diff.tierMovers.find((m) => m.characterId === 'sunbringer');
    expect(sunbringerMover).toBeDefined();
    expect(sunbringerMover!.deltaTierScore).toBeLessThan(0);
  });
});

describe('Theorycrafting Lab: SSR Smoke Rendering', () => {
  beforeEach(() => {
    resetLabSession();
  });

  it('mounts both FormulaSandboxPanel and AbBalanceDiffPanel via CSS hidden with empty default buffs, full character editor tabs, human calibration labels, scenarios, and Import/Export JSON', () => {
    const html = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          forceInThread: true,
          children: createElement(LabPanel),
        }),
      })
    );

    expect(html).toContain('data-testid="lab-panel"');
    expect(html).toContain('data-testid="formula-sandbox-panel"');
    expect(html).toContain('data-testid="ab-balance-diff-panel"');
    expect(html).toContain('data-testid="lab-character-draft-editor"');
    expect(html).toContain('data-testid="ab-comparison-scenarios"');
    expect(html).toContain('data-testid="ab-calibration-weights"');
    expect(html).toContain('data-testid="ab-engine-constants"');
    expect(html).toContain('Armorer Laceration Multiplier');

    // Empty default sandbox effects (zero hardcoded Sample Squad DMG +25% active on load)
    expect(html).toContain('Clean baseline (0 active sandbox buffs)');
    expect(html).not.toContain('Sample Squad DMG +25%');

    // Comparison Scenarios
    expect(html).toContain('Custom Balance Draft');
    expect(html).toContain('Saved Investments vs Baseline');
    expect(html).toContain('All S-Rank M0W1 vs Baseline');
    expect(html).toContain('All S-Rank M1W1 vs Baseline');
    expect(html).toContain('All S-Rank M2W1 vs Baseline');
    expect(html).toContain('All S-Rank M6W1 vs Baseline');
    expect(html).toContain('All A-Rank M0 vs M6W5 Baseline');
    expect(html).toContain('All Awakened Potential P0 vs P6 Baseline');

    // Full character editor 5 tabs
    expect(html).toContain('Core &amp; Tags');
    expect(html).toContain('Damage &amp; Focus');
    expect(html).toContain('Benefits');
    expect(html).toContain('Synergy &amp; Formulas');
    expect(html).toContain('Investments');

    // Crystal-clear Calibration Weights UX
    expect(html).toContain('Global Stat Calibration Weights (Advanced)');
    expect(html).toContain('Draft Tier List Knobs (Advanced)');
    expect(html).toContain('Per +100% DMG Bonus');
    expect(html).toContain('Per +10% ATK');
    expect(html).toContain('Per +300 AP');

    // Import & Export Draft JSON controls
    expect(html).toContain('Export Draft JSON');
    expect(html).toContain('Import Draft JSON');

    // No raw markdown backticks in rendered UI text
    expect(html).not.toContain('`');
  });

  it('evaluates draftTierListParams on the Draft side of runAbBalanceDiff and manages tierListOverrides in labSessionStore', () => {
    resetLabSession();
    setLabTierListOverride(
      'metaFlexibilityCurve',
      'linear',
      DEFAULT_TIER_LIST_PARAMS.metaFlexibilityCurve
    );
    setLabTierListOverride(
      'topTeamAggregation',
      'nth',
      DEFAULT_TIER_LIST_PARAMS.topTeamAggregation
    );
    expect(getLabSessionState().abDiff.tierListOverrides).toEqual({
      metaFlexibilityCurve: 'linear',
      topTeamAggregation: 'nth',
    });

    // Resetting back to baseline value auto-clears the override key
    setLabTierListOverride(
      'topTeamAggregation',
      'mean',
      DEFAULT_TIER_LIST_PARAMS.topTeamAggregation
    );
    expect(getLabSessionState().abDiff.tierListOverrides).toEqual({
      metaFlexibilityCurve: 'linear',
    });

    resetLabTierListOverride('metaFlexibilityCurve');
    expect(getLabSessionState().abDiff.tierListOverrides).toEqual({});

    setLabTierListOverride(
      'wheelchairPenaltyWeight',
      0.4,
      DEFAULT_TIER_LIST_PARAMS.wheelchairPenaltyWeight
    );
    expect(getLabSessionState().abDiff.tierListOverrides).toEqual({
      wheelchairPenaltyWeight: 0.4,
    });
    setLabTierListOverride(
      'wheelchairPenaltyWeight',
      DEFAULT_TIER_LIST_PARAMS.wheelchairPenaltyWeight ?? 0.25,
      DEFAULT_TIER_LIST_PARAMS.wheelchairPenaltyWeight
    );
    expect(getLabSessionState().abDiff.tierListOverrides).toEqual({});

    setLabTierListOverride('metaAutoTopPercent', 0.05, 0.01);
    setLabTierListOverride('metaFlexibilityCurve', 'linear', 'sqrt');
    const draftTierParams = applyLabDraftTierListOverrides(
      DEFAULT_TIER_LIST_PARAMS,
      getLabSessionState().abDiff.tierListOverrides
    );

    const subset = CANONICAL_CHARACTERS.slice(0, 12);
    const engine = createOptimizerEngine();
    engine.init(
      subset,
      subset.map((c) => c.id)
    );

    const diff = runAbBalanceDiff(engine, {
      draftCharacters: subset,
      tierListParams: DEFAULT_TIER_LIST_PARAMS,
      draftTierListParams: draftTierParams,
    });
    expect(diff.tierMovers.length).toBeGreaterThan(0);

    resetAllLabTierListOverrides();
    expect(getLabSessionState().abDiff.tierListOverrides).toEqual({});
  });

  it('validates and flattens investmentModifiers.wEnginePhases draft patches', () => {
    const charsById = new Map(CANONICAL_CHARACTERS.map((c) => [c.id, c]));
    const { draftPatches, warnings, error } = parseLabDraftImportJson(
      JSON.stringify({
        draftCharacterPatches: {
          miyabi: {
            investmentModifiers: {
              wEnginePhases: {
                2: {
                  summary: 'Draft W2 Overclock',
                  effects: [
                    {
                      type: 'statEffect',
                      scope: 'self',
                      stat: 'critDmgPct',
                      amount: 10,
                    },
                  ],
                },
              },
            },
          },
        },
      }),
      charsById
    );
    expect(error).toBeUndefined();
    expect(warnings).toEqual([]);
    expect(draftPatches.miyabi?.['investmentModifiers.wEnginePhases.2']).toEqual({
      summary: 'Draft W2 Overclock',
      effects: [
        {
          type: 'statEffect',
          scope: 'self',
          stat: 'critDmgPct',
          amount: 10,
        },
      ],
    });
  });
});
