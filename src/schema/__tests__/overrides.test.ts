import { describe, expect, it } from 'vitest';
import {
  CANONICAL_CHANGELOG,
  CANONICAL_CHARACTERS,
  CHARACTERS_BY_ID,
  LATEST_DATA_VERSION,
} from '@/data';
import {
  acceptUpstreamBase,
  applyCharacterOverrides,
  createDefaultUserProfile,
  deleteCharacterFieldValue,
  exportMergedCanonicalCharactersJson,
  exportOverridesOnlyJson,
  exportUserProfileJson,
  getCharacterFieldValue,
  importUserProfileJson,
  keepUserOverride,
  resetAllCharacterOverrides,
  resetCharacterOverrides,
  resolveUpstreamChangelogVersion,
  setCharacterFieldOverride,
  setCharacterFieldValue,
} from '@/schema';
import type { Character, EffectBlock } from '@/types';

describe('Character Dot-Path Get / Set / Delete & Sparse Overrides', () => {
  it('reads and immutably writes nested dot-paths without mutating canonical characters', () => {
    const nicole = CHARACTERS_BY_ID.get('nicole')!;
    const originalBase = nicole.baseStrength;
    const originalEx = nicole.damageBreakdown.exSpecialAttack;

    expect(getCharacterFieldValue(nicole, 'baseStrength')).toBe(originalBase);
    expect(getCharacterFieldValue(nicole, 'damageBreakdown.exSpecialAttack')).toBe(originalEx);
    expect(getCharacterFieldValue(nicole, 'benefits.energyRegen')).toBe(0.5);
    expect(getCharacterFieldValue(nicole, 'benefits.damageBonus')).toBeUndefined();
    expect(getCharacterFieldValue(nicole, '__proto__.polluted')).toBeUndefined();

    const updated = setCharacterFieldValue(nicole, 'damageBreakdown.exSpecialAttack', 1.25);
    expect(updated.damageBreakdown.exSpecialAttack).toBe(1.25);
    expect(nicole.damageBreakdown.exSpecialAttack).toBe(originalEx);

    const withOptional = setCharacterFieldValue(updated, 'benefits.damageBonus', 1.75);
    expect(withOptional.benefits.damageBonus).toBe(1.75);

    const withoutOptional = deleteCharacterFieldValue(withOptional, 'benefits.damageBonus');
    expect(withoutOptional.benefits.damageBonus).toBeUndefined();
    expect('damageBonus' in withoutOptional.benefits).toBe(false);

    const withTrait = setCharacterFieldValue(nicole, 'traits.forceLeadSlot', true);
    expect(withTrait.traits?.forceLeadSlot).toBe(true);
    const cleanedTrait = deleteCharacterFieldValue(withTrait, 'traits.forceLeadSlot');
    expect(cleanedTrait.traits).toBeUndefined();

    expect(() => setCharacterFieldValue(nicole, 'constructor.prototype', {})).toThrow();
    expect(() => setCharacterFieldValue(nicole, 'benefits.nonExistent', 1)).toThrow();
  });

  it('auto-deletes overrides in setCharacterFieldOverride when set back equal to canonical base', () => {
    const nicole = CHARACTERS_BY_ID.get('nicole')!;
    let profile = createDefaultUserProfile('2026-12-01T00:00:00.000Z');

    profile = setCharacterFieldOverride(
      profile,
      'nicole',
      'baseStrength',
      3.5,
      nicole.baseStrength,
      '2026-12-02T00:00:00.000Z'
    );
    profile = setCharacterFieldOverride(
      profile,
      'nicole',
      'tags',
      ['EtherVeil'],
      nicole.tags,
      '2026-12-02T00:00:00.000Z'
    );

    expect(Object.keys(profile.overrides.characters.nicole ?? {})).toEqual([
      'baseStrength',
      'tags',
    ]);

    // Setting baseStrength back to canonical base removes only that override
    profile = setCharacterFieldOverride(
      profile,
      'nicole',
      'baseStrength',
      nicole.baseStrength,
      nicole.baseStrength,
      '2026-12-03T00:00:00.000Z'
    );
    expect(profile.overrides.characters.nicole?.baseStrength).toBeUndefined();
    expect(profile.overrides.characters.nicole?.tags?.value).toEqual(['EtherVeil']);

    // Setting tags back to canonical [] removes the nicole map completely (stays sparse)
    profile = setCharacterFieldOverride(
      profile,
      'nicole',
      'tags',
      [],
      nicole.tags,
      '2026-12-03T00:00:00.000Z'
    );
    expect(profile.overrides.characters.nicole).toBeUndefined();
    expect(Object.keys(profile.overrides.characters)).toHaveLength(0);
  });

  it('applies sparse overrides, detects upstream conflicts, and attributes changelog versions', () => {
    const vivian = CHARACTERS_BY_ID.get('vivian')!;
    const anby = CHARACTERS_BY_ID.get('anby')!;
    const miyabi = CHARACTERS_BY_ID.get('miyabi')!;

    // Latest changelog touching vivian is 4.2.9; anby is 3.1.1; miyabi is 4.3.4; unknown IDs -> LATEST_DATA_VERSION
    expect(resolveUpstreamChangelogVersion('vivian')).toBe('4.2.9');
    expect(resolveUpstreamChangelogVersion('anby')).toBe('3.1.1');
    expect(resolveUpstreamChangelogVersion('miyabi')).toBe('4.3.4');
    expect(resolveUpstreamChangelogVersion('unlisted-agent')).toBe(LATEST_DATA_VERSION);

    const overrides = {
      vivian: {
        baseStrength: {
          value: -2.0,
          baseAtEdit: -3, // differs from current canonical -3.25
          editedAt: '2026-11-01T00:00:00.000Z',
        },
      },
      anby: {
        fieldTime: {
          value: 1.5,
          baseAtEdit: anby.fieldTime, // matches current canonical 2.0 -> no conflict
          editedAt: '2026-11-01T00:00:00.000Z',
        },
        synergyBonus: {
          value: [{ type: 'flat', value: 1.25 }] satisfies EffectBlock[],
          baseAtEdit: [{ type: 'flat', value: 0.75 }] satisfies EffectBlock[], // conflict
          editedAt: '2026-11-01T00:00:00.000Z',
        },
      },
      miyabi: {
        'focus.critRate': {
          value: 1.0,
          baseAtEdit: 0.5, // conflict -> attributed to miyabi's latest changelog entry (4.3.4)
          editedAt: '2026-11-01T00:00:00.000Z',
        },
      },
    };

    const applied = applyCharacterOverrides([vivian, anby, miyabi], overrides, CANONICAL_CHANGELOG);
    expect(applied.characters[0]?.baseStrength).toBe(-2.0);
    expect(applied.characters[1]?.fieldTime).toBe(1.5);
    expect(applied.characters[1]?.synergyBonus).toEqual([{ type: 'flat', value: 1.25 }]);
    expect(applied.characters[2]?.focus.critRate).toBe(1.0);

    expect(applied.customizedFieldsByChar).toEqual({
      vivian: ['baseStrength'],
      anby: ['fieldTime', 'synergyBonus'],
      miyabi: ['focus.critRate'],
    });

    expect(applied.conflictsByChar.vivian).toHaveLength(1);
    expect(applied.conflictsByChar.vivian?.[0]).toMatchObject({
      characterId: 'vivian',
      fieldPath: 'baseStrength',
      userValue: -2.0,
      baseAtEdit: -3,
      currentCanonicalBase: vivian.baseStrength,
      upstreamVersion: '4.2.9',
    });

    expect(applied.conflictsByChar.anby).toHaveLength(1);
    expect(applied.conflictsByChar.anby?.[0]?.fieldPath).toBe('synergyBonus');
    expect(applied.conflictsByChar.anby?.[0]?.upstreamVersion).toBe('3.1.1');

    expect(applied.conflictsByChar.miyabi?.[0]?.upstreamVersion).toBe('4.3.4');
  });

  it('resolves conflicts cleanly with Keep Mine, Accept New Base, and Reset helpers', () => {
    const vivian = CHARACTERS_BY_ID.get('vivian')!;
    let profile = createDefaultUserProfile();

    profile = setCharacterFieldOverride(profile, 'vivian', 'baseStrength', -2.0, -3.5);
    profile = setCharacterFieldOverride(profile, 'vivian', 'fieldTime', 0.5, 0);

    // Keep Mine updates baseAtEdit to current canonical base (-3) and preserves user value (-2.0)
    profile = keepUserOverride(profile, 'vivian', 'baseStrength', vivian.baseStrength);
    expect(profile.overrides.characters.vivian?.baseStrength?.value).toBe(-2.0);
    expect(profile.overrides.characters.vivian?.baseStrength?.baseAtEdit).toBe(vivian.baseStrength);

    let applied = applyCharacterOverrides([vivian], profile.overrides.characters);
    expect(applied.conflictsByChar.vivian).toBeUndefined();
    expect(applied.characters[0]?.baseStrength).toBe(-2.0);

    // If Keep Mine is called when user's value already equals the new upstream base, override is auto-deleted
    profile = setCharacterFieldOverride(profile, 'vivian', 'baseStrength', -3.0, -3.5);
    profile = keepUserOverride(profile, 'vivian', 'baseStrength', -3.0);
    expect(profile.overrides.characters.vivian?.baseStrength).toBeUndefined();

    // Accept New Base removes the conflicting override
    profile = setCharacterFieldOverride(profile, 'vivian', 'baseStrength', -1.5, -3.5);
    profile = acceptUpstreamBase(profile, 'vivian', 'baseStrength');
    expect(profile.overrides.characters.vivian?.baseStrength).toBeUndefined();
    applied = applyCharacterOverrides([vivian], profile.overrides.characters);
    expect(applied.characters[0]?.baseStrength).toBe(vivian.baseStrength);

    // Reset character & reset all
    profile = setCharacterFieldOverride(profile, 'anby', 'fieldTime', 1.0, 2.0);
    profile = resetCharacterOverrides(profile, 'vivian');
    expect(profile.overrides.characters.vivian).toBeUndefined();
    expect(profile.overrides.characters.anby).toBeDefined();

    profile = resetAllCharacterOverrides(profile);
    expect(profile.overrides.characters).toEqual({});
  });
});

describe('JSON Export & Import Helpers', () => {
  it('exports & imports UserProfile JSON, overrides-only JSON, and 2-space canonical characters.json', () => {
    const nicole = CHARACTERS_BY_ID.get('nicole')!;
    let profile = createDefaultUserProfile('2026-12-05T00:00:00.000Z');
    profile = { ...profile, builtIds: ['nicole', 'miyabi'], theme: 'light' };
    profile = setCharacterFieldOverride(
      profile,
      'nicole',
      'baseStrength',
      3.25,
      nicole.baseStrength,
      '2026-12-05T00:00:00.000Z'
    );

    const exported = exportUserProfileJson(profile);
    const reimported = importUserProfileJson(exported);
    expect(reimported.error).toBeUndefined();
    expect(reimported.warnings).toEqual([]);
    expect(reimported.profile).toEqual(profile);

    const overridesOnly = exportOverridesOnlyJson(profile);
    const parsedOverridesOnly = JSON.parse(overridesOnly) as Record<string, unknown>;
    expect(parsedOverridesOnly).not.toHaveProperty('builtIds');
    expect(parsedOverridesOnly).not.toHaveProperty('theme');
    expect(parsedOverridesOnly).toHaveProperty('overrides.characters.nicole.baseStrength');

    // Merged canonical JSON matches 2-space indent & trailing newline and preserves canonical key order
    const canonicalSample: Character[] = [nicole];
    const mergedJson = exportMergedCanonicalCharactersJson(
      canonicalSample,
      profile.overrides.characters
    );
    expect(mergedJson.endsWith('\n')).toBe(true);
    const parsedMerged = JSON.parse(mergedJson) as Character[];
    expect(parsedMerged[0]?.baseStrength).toBe(3.25);
    expect(Object.keys(parsedMerged[0]!)[0]).toBe('id');

    // Full canonical export parses back cleanly
    const fullExport = exportMergedCanonicalCharactersJson(CANONICAL_CHARACTERS);
    expect(JSON.parse(fullExport)).toHaveLength(65);

    // Corrupted JSON falls back cleanly without throwing
    const corrupted = importUserProfileJson('{not valid json');
    expect(corrupted.error).toBeDefined();
    expect(corrupted.warnings.length).toBeGreaterThan(0);
    expect(corrupted.profile.schemaVersion).toBe(1);
    expect(corrupted.profile.builtIds).toEqual([]);
  });
});
