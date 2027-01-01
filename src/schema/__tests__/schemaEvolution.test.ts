import { describe, expect, it } from 'vitest';
import {
  CANONICAL_CHARACTERS,
  CHARACTERS_BY_ID,
  DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
} from '@/data';
import {
  CHARACTER_FIELD_RENAME_MAP,
  CURRENT_USER_SCHEMA_VERSION,
  cloneValue,
  diffCanonicalCharacters,
  formatChangelogSnippet,
  migrateUserProfile,
  validateCharacterSchema,
} from '@/schema';
import type { Character } from '@/types';

describe('Schema Evolution & Forward-Migration Pipeline', () => {
  it('migrates legacy v0 profiles, renames fields via CHARACTER_FIELD_RENAME_MAP, and upgrades string formulas', () => {
    const legacyV0 = {
      // missing schemaVersion -> v0
      theme: 'auto',
      builtIds: ['nicole', 'nicole', '', 42, 'miyabi'],
      characterOverrides: {
        nicole: {
          'benefits.dmgBonus': {
            value: 1.5,
            baseAtEdit: null,
            editedAt: '2026-10-01T12:00:00.000Z',
          },
          'damageBreakdown.exSpecial': {
            value: 0.75,
            baseAtEdit: 0,
            editedAt: '2026-10-01T12:00:00.000Z',
          },
          synergyFormula: {
            value: 'EtherDamage * 0.5',
            baseAtEdit: 'EtherDamage * 0.25',
            editedAt: '2026-10-01T12:00:00.000Z',
          },
        },
      },
    };

    const { profile, warnings } = migrateUserProfile(legacyV0, {
      now: '2026-12-05T00:00:00.000Z',
    });

    expect(profile.schemaVersion).toBe(CURRENT_USER_SCHEMA_VERSION);
    expect(profile.theme).toBe('system');
    expect(profile.builtIds).toEqual(['nicole', 'miyabi']);

    const nicoleOverrides = profile.overrides.characters.nicole;
    expect(nicoleOverrides).toBeDefined();
    expect(nicoleOverrides?.['benefits.damageBonus']?.value).toBe(1.5);
    expect(nicoleOverrides?.['damageBreakdown.exSpecialAttack']?.value).toBe(0.75);
    expect(nicoleOverrides?.synergyBonus?.value).toEqual([
      { type: 'formula', expression: 'EtherDamage * 0.5' },
    ]);
    expect(nicoleOverrides?.synergyBonus?.baseAtEdit).toEqual([
      { type: 'formula', expression: 'EtherDamage * 0.25' },
    ]);

    expect(warnings.some((w) => w.includes('legacy v0'))).toBe(true);
    expect(warnings.some((w) => w.includes('benefits.dmgBonus'))).toBe(true);
    expect(warnings.some((w) => w.includes('auto'))).toBe(true);
  });

  it('supports custom future CHARACTER_FIELD_RENAME_MAP migrations and resolves collisions by latest editedAt', () => {
    const raw = {
      schemaVersion: 1,
      theme: 'dark',
      builtIds: ['anby'],
      overrides: {
        characters: {
          anby: {
            'focus.oldUltMetric': {
              value: 1.5,
              baseAtEdit: 1.0,
              editedAt: '2026-12-02T00:00:00.000Z',
            },
            'focus.ultimate': {
              value: 1.25,
              baseAtEdit: 1.0,
              editedAt: '2026-12-01T00:00:00.000Z',
            },
          },
        },
      },
    };

    const { profile, warnings } = migrateUserProfile(raw, {
      renameMap: {
        ...CHARACTER_FIELD_RENAME_MAP,
        'focus.oldUltMetric': 'focus.ultimate',
      },
    });

    expect(profile.overrides.characters.anby?.['focus.ultimate']?.value).toBe(1.5);
    expect(profile.overrides.characters.anby?.['focus.oldUltMetric']).toBeUndefined();
    expect(warnings.some((w) => w.includes('focus.oldUltMetric'))).toBe(true);
  });

  it('strictly strips invalid override paths, prototype keys, and malformed values while returning safe fallback defaults for corrupted payloads', () => {
    const corruptedScalar = migrateUserProfile('not-an-object', {
      now: '2026-12-05T00:00:00.000Z',
    });
    expect(corruptedScalar.profile).toEqual({
      schemaVersion: 1,
      theme: 'dark',
      builtIds: [],
      overrides: { characters: {} },
      updatedAt: '2026-12-05T00:00:00.000Z',
    });
    expect(corruptedScalar.warnings.length).toBeGreaterThan(0);

    const malicious = {
      schemaVersion: 99,
      theme: 'neon-invalid',
      builtIds: 'corrupted',
      overrides: {
        characters: {
          nicole: {
            'nonexistent.path': { value: 1, baseAtEdit: 0, editedAt: '2026-12-01T00:00:00.000Z' },
            '__proto__.polluted': { value: 1, baseAtEdit: 0, editedAt: '2026-12-01T00:00:00.000Z' },
            baseStrength: {
              value: 'not-a-number',
              baseAtEdit: 2.5,
              editedAt: '2026-12-01T00:00:00.000Z',
            },
            fieldTime: {
              value: 1.25,
              baseAtEdit: 0,
              editedAt: '2026-12-01T00:00:00.000Z',
            },
          },
        },
      },
      customEndgamePresets: [
        {
          id: 'bad-preset',
          mode: 'unknown-mode',
        },
      ],
    };

    const sanitized = migrateUserProfile(malicious);
    expect(sanitized.profile.schemaVersion).toBe(1);
    expect(sanitized.profile.theme).toBe('dark');
    expect(sanitized.profile.builtIds).toEqual([]);
    expect(sanitized.profile.overrides.characters.nicole).toEqual({
      fieldTime: {
        value: 1.25,
        baseAtEdit: 0,
        editedAt: '2026-12-01T00:00:00.000Z',
      },
    });
    expect(sanitized.profile.customEndgamePresets).toBeUndefined();
    expect(sanitized.warnings.some((w) => w.includes('schemaVersion 99'))).toBe(true);
    expect(sanitized.warnings.some((w) => w.includes('nonexistent.path'))).toBe(true);
    expect(sanitized.warnings.some((w) => w.includes('baseStrength'))).toBe(true);

    const legacyTierParamsProfile = migrateUserProfile({
      schemaVersion: 1,
      theme: 'dark',
      builtIds: [],
      overrides: {
        characters: {},
        tierListParams: {
          value: {
            metaStrengthThreshold: 12,
            tierScoreStrongerWeight: 0.9,
            topXPercentStrongestTeam: 0.005,
            onlyIncludeBuilt: true,
            onlyIncludeReleased: false,
            breakpoints: [{ minScore: 0.9, tier: 'Tier 0' }],
          },
          baseAtEdit: {
            metaStrengthThreshold: 12,
            tierScoreStrongerWeight: 0.9,
            topXPercentStrongestTeam: 0.005,
            onlyIncludeBuilt: false,
            onlyIncludeReleased: false,
            breakpoints: [{ minScore: 0.9, tier: 'Tier 0' }],
          },
          editedAt: '2026-12-01T00:00:00.000Z',
        },
      },
    });
    expect(legacyTierParamsProfile.profile.overrides.tierListParams?.value.metaThresholdMode).toBe(
      'auto'
    );
    expect(legacyTierParamsProfile.profile.overrides.tierListParams?.value.metaAutoTopPercent).toBe(
      0.01
    );
    expect(legacyTierParamsProfile.profile.overrides.tierListParams?.value.topTeamMode).toBe(
      'rank'
    );
    expect(legacyTierParamsProfile.profile.overrides.tierListParams?.value.topTeamRank).toBe(3);
    expect(legacyTierParamsProfile.profile.overrides.tierListParams?.value.topTeamAggregation).toBe(
      'mean'
    );
    expect(legacyTierParamsProfile.profile.overrides.tierListParams?.value.metaFlexibilityCurve).toBe(
      'sqrt'
    );
    expect(
      legacyTierParamsProfile.profile.overrides.tierListParams?.value.wheelchairPenaltyWeight
    ).toBe(0.25);
    expect(
      legacyTierParamsProfile.profile.overrides.tierListParams?.value.wheelchairPenaltyTolerance
    ).toBe(0.5);

    const validBenchProfile = migrateUserProfile({
      schemaVersion: 1,
      theme: 'dark',
      builtIds: [],
      overrides: {
        characters: {},
        accountBenchmark: {
          value: {
            resistancesPerSlot: 3,
            benchmarkSpan: 8.5,
            overkillSlope: 0.35,
            pillars: cloneValue(DEFAULT_ACCOUNT_BENCHMARK_CONFIG.pillars),
            traits: [
              {
                id: 'evasive-assist-shift',
                label: 'Evasive Assist Check (Theorycraft)',
                enabled: true,
                everyNSlots: 3,
                effects: [],
              },
            ],
          },
          baseAtEdit: cloneValue(DEFAULT_ACCOUNT_BENCHMARK_CONFIG),
          editedAt: '2026-12-16T00:00:00.000Z',
        },
      },
    });
    expect(
      validBenchProfile.profile.overrides.accountBenchmark?.value
        .resistancesPerSlot
    ).toBe(3);
    expect(
      validBenchProfile.profile.overrides.accountBenchmark?.value.benchmarkSpan
    ).toBe(8.5);
    expect(
      validBenchProfile.profile.overrides.accountBenchmark?.value.pillars.length
    ).toBeGreaterThanOrEqual(4);
    expect(
      validBenchProfile.profile.overrides.accountBenchmark?.value.traits?.[0]
        ?.enabled
    ).toBe(true);
    // Legacy benchmark omitting resistantDmgPct normalizes to 40
    expect(
      validBenchProfile.profile.overrides.accountBenchmark?.value.resistantDmgPct
    ).toBe(40);
    expect(
      validBenchProfile.profile.overrides.accountBenchmark?.baseAtEdit.resistantDmgPct
    ).toBe(40);

    const invalidResBenchProfile = migrateUserProfile({
      schemaVersion: 1,
      theme: 'dark',
      builtIds: [],
      overrides: {
        characters: {},
        accountBenchmark: {
          value: {
            resistancesPerSlot: 2,
            resistantDmgPct: 30,
            benchmarkSpan: 8.5,
            overkillSlope: 0.35,
            pillars: cloneValue(DEFAULT_ACCOUNT_BENCHMARK_CONFIG.pillars),
          },
          baseAtEdit: {},
          editedAt: '2026-12-16T00:00:00.000Z',
        },
      },
    });
    expect(invalidResBenchProfile.profile.overrides.accountBenchmark).toBeUndefined();
    expect(
      invalidResBenchProfile.warnings.some((w) => w.includes('accountBenchmark'))
    ).toBe(true);

    const customPresetProfile = migrateUserProfile({
      schemaVersion: 1,
      theme: 'dark',
      builtIds: [],
      overrides: { characters: {} },
      customEndgamePresets: [
        {
          id: 'custom-boss-profile-check',
          mode: 'custom',
          name: 'Custom Boss Check',
          active: false,
          teamCount: 2,
          slots: [
            {
              id: 'slot-1',
              name: 'Notorious Boss',
              weak: ['Fire'],
              resistant: ['Ice'],
              resistantDmgPct: 40,
              stunDurationSec: 7,
              stunDmgMultPct: 200,
              effects: [],
            },
            {
              id: 'slot-2',
              name: 'Invalid Profile Fields',
              weak: ['Electric'],
              resistant: ['Physical'],
              resistantDmgPct: 35,
              stunDurationSec: -5,
              stunDmgMultPct: 999,
              effects: [],
            },
          ],
        },
      ],
    });
    const migratedCustom = customPresetProfile.profile.customEndgamePresets?.[0];
    expect(migratedCustom?.slots[0]?.resistantDmgPct).toBe(40);
    expect(migratedCustom?.slots[0]?.stunDurationSec).toBe(7);
    expect(migratedCustom?.slots[0]?.stunDmgMultPct).toBe(200);
    expect(migratedCustom?.slots[1]?.resistantDmgPct).toBeUndefined();
    expect(migratedCustom?.slots[1]?.stunDurationSec).toBeUndefined();
    expect(migratedCustom?.slots[1]?.stunDmgMultPct).toBeUndefined();

    const invalidBenchProfile = migrateUserProfile({
      schemaVersion: 1,
      theme: 'dark',
      builtIds: [],
      overrides: {
        characters: {},
        accountBenchmark: {
          value: {
            resistancesPerSlot: 9,
            benchmarkSpan: 8.5,
            overkillSlope: 0.35,
            pillars: [],
          },
          baseAtEdit: {},
          editedAt: '2026-12-16T00:00:00.000Z',
        },
      },
    });
    expect(invalidBenchProfile.profile.overrides.accountBenchmark).toBeUndefined();
    expect(invalidBenchProfile.warnings.length).toBeGreaterThan(0);
  });
});

describe('Maintainer Canonical Update Helpers', () => {
  it('validates all 64 canonical characters with zero schema errors and catches balance/enum violations', () => {
    for (const char of CANONICAL_CHARACTERS) {
      expect(validateCharacterSchema(char), `${char.id} failed validation`).toEqual([]);
    }

    const broken: Character = {
      ...cloneValue(CHARACTERS_BY_ID.get('nicole')!),
      id: 'Invalid_ID',
      name: 'New Agent (TBD)',
      baseStrength: 2.1,
      fieldTime: 2.5,
      attribute: 'Plasma' as Character['attribute'],
      synergyBonus: [
        { type: 'formula', expression: 'Buff("Ether") => 1' },
        { type: 'elementMod', weak: ['Fire'], resistant: ['Fire'] },
      ],
    };

    const errors = validateCharacterSchema(broken);
    expect(errors.some((e) => e.includes('kebab-case'))).toBe(true);
    expect(errors.some((e) => e.includes('(TBD)'))).toBe(true);
    expect(errors.some((e) => e.includes('0.25 increments'))).toBe(true);
    expect(errors.some((e) => e.includes('<= 2.0'))).toBe(true);
    expect(errors.some((e) => e.includes('Attribute'))).toBe(true);
    expect(errors.some((e) => e.includes('arrow functions'))).toBe(true);
    expect(errors.some((e) => e.includes('both weak and resistant'))).toBe(true);
  });

  it('diffs canonical Character[] snapshots into changelog-ready summaries & affectedCharacterIds', () => {
    const prev = cloneValue(CANONICAL_CHARACTERS.slice(0, 3));
    const next = cloneValue(prev);

    // Modify Nicole's baseStrength and synergyBonus formula
    next[0]!.baseStrength = 2.75;
    next[0]!.synergyBonus = [
      { type: 'formula', expression: 'EtherDamage / Max(1.5, PerChar("fieldTime*ether"))' },
    ];

    // Add a new character
    const addedChar: Character = {
      ...cloneValue(CHARACTERS_BY_ID.get('miyabi')!),
      id: 'test-agent',
      name: 'Test Agent',
    };
    next.push(addedChar);

    // Remove Billy (index 2)
    next.splice(2, 1);

    const diff = diffCanonicalCharacters(prev, next);
    expect(diff.modifiedCharacterIds).toEqual(['nicole']);
    expect(diff.addedCharacterIds).toEqual(['test-agent']);
    expect(diff.removedCharacterIds).toEqual(['billy']);
    expect(diff.affectedCharacterIds).toEqual(['test-agent', 'nicole', 'billy']);
    expect(diff.changelogTemplate.categories).toEqual(['characters', 'balance']);
    expect(diff.changelogTemplate.affectedCharacterIds).toEqual([
      'test-agent',
      'nicole',
      'billy',
    ]);

    const nicoleDiff = diff.changesByCharacter.find((c) => c.characterId === 'nicole');
    expect(nicoleDiff?.fieldChanges.map((f) => f.fieldPath)).toEqual([
      'baseStrength',
      'synergyBonus',
    ]);

    const snippet = formatChangelogSnippet(diff, '3.2.12', '2026-12-06');
    expect(snippet.version).toBe('3.2.12');
    expect(snippet.date).toBe('2026-12-06');
    expect(snippet.affectedCharacterIds).toEqual(['test-agent', 'nicole', 'billy']);
  });

  it('preserves UserProfile backward compatibility and sanitizes investments & applyInvestments cleanly', () => {
    // 1. Legacy profile without investments / applyInvestments migrates cleanly with defaults
    const prePhase2 = {
      schemaVersion: 1,
      theme: 'dark',
      builtIds: ['miyabi', 'nicole'],
      overrides: { characters: {} },
    };
    const { profile: migratedLegacy, warnings: legacyWarnings } =
      migrateUserProfile(prePhase2);
    expect(migratedLegacy.builtIds).toEqual(['miyabi', 'nicole']);
    expect(migratedLegacy.investments).toBeUndefined();
    expect(legacyWarnings).toEqual([]);

    // 2. Profile with valid + malformed investment entries preserves valid entries & drops invalid fields
    const withInvestments = {
      schemaVersion: 1,
      theme: 'light',
      builtIds: ['miyabi', 'nicole', 'pyrois', 'ellen'],
      applyInvestments: false,
      investments: {
        miyabi: { mindscape: 2, hasSigWEngine: true },
        nicole: { mindscape: 99, hasSigWEngine: true, potential: 7 }, // out-of-range mindscape & potential ignored; sig preserved
        billy: { mindscape: 0 }, // A-rank M0 explicitly preserved
        pyrois: { hasSigWEngine: false }, // M6W1 baseline missing W1 explicitly preserved
        ellen: { potential: 0 }, // Awakened Potential P0 explicitly preserved
        lycaon: { mindscape: 1, potential: 4 },
        grace: { potential: -1 }, // invalid negative potential dropped
        koleda: { potential: 2.5 }, // non-integer potential dropped
      },
      overrides: { characters: {} },
    };

    const { profile: migratedInv, warnings: invWarnings } =
      migrateUserProfile(withInvestments);
    expect(migratedInv.applyInvestments).toBe(false);
    expect(migratedInv.investments?.miyabi).toEqual({
      mindscape: 2,
      hasSigWEngine: true,
    });
    expect(migratedInv.investments?.nicole).toEqual({ hasSigWEngine: true });
    expect(migratedInv.investments?.billy).toEqual({ mindscape: 0 });
    expect(migratedInv.investments?.pyrois).toEqual({ hasSigWEngine: false });
    expect(migratedInv.investments?.ellen).toEqual({ potential: 0 });
    expect(migratedInv.investments?.lycaon).toEqual({
      mindscape: 1,
      potential: 4,
    });
    expect(migratedInv.investments?.grace).toBeUndefined();
    expect(migratedInv.investments?.koleda).toBeUndefined();
    expect(invWarnings.some((w) => w.includes('potential "7"'))).toBe(true);
    expect(invWarnings.some((w) => w.includes('potential "-1"'))).toBe(true);
    expect(invWarnings.some((w) => w.includes('potential "2.5"'))).toBe(true);
  });

  it('validates investmentModifiers.potentials (1..6) paths and rejects malformed potential tier keys', () => {
    const ellen = CANONICAL_CHARACTERS.find((c) => c.id === 'ellen')!;
    const validChar: Character = {
      ...ellen,
      investmentModifiers: {
        ...ellen.investmentModifiers,
        potentials: {
          1: {
            summary: 'P1 Awakened Skill',
            baseStrengthDelta: 0.4,
            effects: [
              {
                type: 'statEffect',
                scope: 'self',
                stat: 'critDmgPct',
                amount: 24,
              },
            ],
          },
          6: {
            summary: 'P6 Final Awakening',
            baseStrengthDelta: 0.1,
          },
        },
      },
    };
    expect(validateCharacterSchema(validChar)).toEqual([]);

    const invalidKeyChar = {
      ...ellen,
      investmentModifiers: {
        ...ellen.investmentModifiers,
        potentials: {
          0: { summary: 'Invalid P0 key', baseStrengthDelta: 0.1 },
          7: { summary: 'Invalid P7 key', baseStrengthDelta: 0.1 },
        },
      },
    } as unknown as Character;
    const errs = validateCharacterSchema(invalidKeyChar);
    expect(errs.some((e) => e.includes('potentials["0"]'))).toBe(true);
    expect(errs.some((e) => e.includes('potentials["7"]'))).toBe(true);
  });

  it('validates sigWEngine.buildEase and buildEaseNote fields cleanly', () => {
    const ellen = CANONICAL_CHARACTERS.find((c) => c.id === 'ellen')!;
    const validHigh: Character = {
      ...ellen,
      investmentModifiers: {
        ...ellen.investmentModifiers,
        sigWEngine: {
          summary: 'High ease test',
          buildEase: 'high',
          buildEaseNote: 'Frees Disc 4',
        },
      },
    };
    const validModerate: Character = {
      ...ellen,
      investmentModifiers: {
        ...ellen.investmentModifiers,
        sigWEngine: {
          summary: 'Moderate ease test',
          buildEase: 'moderate',
          buildEaseNote: 'Eases substats',
        },
      },
    };
    expect(validateCharacterSchema(validHigh)).toEqual([]);
    expect(validateCharacterSchema(validModerate)).toEqual([]);

    const invalidChar = {
      ...ellen,
      investmentModifiers: {
        ...ellen.investmentModifiers,
        sigWEngine: {
          summary: 'Invalid ease test',
          buildEase: 'extreme',
          buildEaseNote: 123,
        },
      },
    } as unknown as Character;
    const errs = validateCharacterSchema(invalidChar);
    expect(
      errs.some((e) => e.includes('sigWEngine.buildEase must be "high" or "moderate"'))
    ).toBe(true);
    expect(errs.some((e) => e.includes('sigWEngine.buildEaseNote must be a string'))).toBe(
      true
    );
  });

  it('validates bannerEndDate format and requires onBanner: true', () => {
    const alice = CHARACTERS_BY_ID.get('alice')!;
    const validChar: Character = {
      ...alice,
      onBanner: true,
      bannerEndDate: '2027-01-12',
    };
    expect(validateCharacterSchema(validChar)).toEqual([]);

    const malformedDate: Character = {
      ...alice,
      onBanner: true,
      bannerEndDate: '2027/01/12',
    };
    expect(
      validateCharacterSchema(malformedDate).some((e) =>
        e.includes('bannerEndDate must be a YYYY-MM-DD string')
      )
    ).toBe(true);

    const { onBanner: _omitted, ...withoutBanner } = alice;
    const orphanEndDate: Character = {
      ...withoutBanner,
      onBanner: false,
      bannerEndDate: '2027-01-12',
    };
    expect(
      validateCharacterSchema(orphanEndDate).some((e) =>
        e.includes('bannerEndDate may only be set when onBanner is true')
      )
    ).toBe(true);
  });
});
