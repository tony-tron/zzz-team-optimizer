import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OptimizerProvider } from '@/context';
import { CANONICAL_CHARACTERS, CHARACTERS_BY_ID } from '@/data';
import { UserProfileProvider } from '@/state';
import {
  KNOWN_TAGS,
  type Character,
  type CharacterTierEntry,
  type OverrideConflict,
} from '@/types';
import {
  CharacterDetailPanel,
  RosterView,
  clampFieldTime,
  clampNonNegativeNumber,
  computeRosterSummaryCounts,
  filterRosterCharacters,
  filterTagSuggestions,
  formatAgentPredicate,
  getCharacterTraitBadges,
  matchesRosterSearch,
  snapToQuarterStep,
  sortRosterCharacters,
  stepQuarterValue,
} from '../index';

function cloneChar(id: string, patch: Partial<Character> = {}): Character {
  const base = CHARACTERS_BY_ID.get(id);
  if (!base) {
    throw new Error(`Missing canonical character "${id}"`);
  }
  return { ...base, ...patch };
}

describe('Roster Filtering, Sorting & Summary Helpers', () => {
  it('matches search queries against name, faction, and tags case-insensitively', () => {
    const miyabi = cloneChar('miyabi');
    const vivian = cloneChar('vivian');
    const nicole = cloneChar('nicole');

    expect(matchesRosterSearch(miyabi, '')).toBe(true);
    expect(matchesRosterSearch(miyabi, '  miyabi ')).toBe(true);
    expect(matchesRosterSearch(miyabi, 'section 6')).toBe(true);
    expect(matchesRosterSearch(vivian, 'abloom')).toBe(true);
    expect(matchesRosterSearch(nicole, 'cunning hares')).toBe(true);
    expect(matchesRosterSearch(nicole, 'section 6')).toBe(false);
  });

  it('filters roster by attributes, specialties, and all status modes', () => {
    const unreleasedAgent = cloneChar('anby', {
      id: 'unreleased-test',
      name: 'Unreleased Agent',
      released: false,
    });
    const sampleRoster: Character[] = [
      cloneChar('miyabi'),
      cloneChar('nicole'),
      cloneChar('vivian'),
      cloneChar('lycaon'),
      unreleasedAgent,
    ];

    const builtIdSet = new Set(['miyabi', 'nicole']);
    const customizedFieldsByChar = { vivian: ['baseStrength'] };
    const conflictsByChar: Record<string, OverrideConflict[]> = {
      nicole: [
        {
          characterId: 'nicole',
          fieldPath: 'baseStrength',
          userValue: 3.0,
          baseAtEdit: 2.25,
          currentCanonicalBase: 2.5,
          editedAt: '2026-12-01T00:00:00.000Z',
          upstreamVersion: '2.4.0',
        },
      ],
    };

    // Attribute + Specialty combined
    const iceSupportOrStun = filterRosterCharacters({
      characters: sampleRoster,
      criteria: {
        searchQuery: '',
        attributes: ['Ice'],
        specialties: ['Stun', 'Anomaly'],
        status: 'all',
      },
      builtIdSet,
      customizedFieldsByChar,
      conflictsByChar,
    });
    expect(iceSupportOrStun.map((c) => c.id)).toEqual(['miyabi', 'lycaon']);

    // Built
    expect(
      filterRosterCharacters({
        characters: sampleRoster,
        criteria: {
          searchQuery: '',
          attributes: [],
          specialties: [],
          status: 'built',
        },
        builtIdSet,
        customizedFieldsByChar,
        conflictsByChar,
      }).map((c) => c.id)
    ).toEqual(['miyabi', 'nicole']);

    // Unbuilt
    expect(
      filterRosterCharacters({
        characters: sampleRoster,
        criteria: {
          searchQuery: '',
          attributes: [],
          specialties: [],
          status: 'unbuilt',
        },
        builtIdSet,
        customizedFieldsByChar,
        conflictsByChar,
      }).map((c) => c.id)
    ).toEqual(['vivian', 'lycaon', 'unreleased-test']);

    // Customized
    expect(
      filterRosterCharacters({
        characters: sampleRoster,
        criteria: {
          searchQuery: '',
          attributes: [],
          specialties: [],
          status: 'customized',
        },
        builtIdSet,
        customizedFieldsByChar,
        conflictsByChar,
      }).map((c) => c.id)
    ).toEqual(['vivian']);

    // Conflicts
    expect(
      filterRosterCharacters({
        characters: sampleRoster,
        criteria: {
          searchQuery: '',
          attributes: [],
          specialties: [],
          status: 'conflicts',
        },
        builtIdSet,
        customizedFieldsByChar,
        conflictsByChar,
      }).map((c) => c.id)
    ).toEqual(['nicole']);

    // Unreleased
    expect(
      filterRosterCharacters({
        characters: sampleRoster,
        criteria: {
          searchQuery: '',
          attributes: [],
          specialties: [],
          status: 'unreleased',
        },
        builtIdSet,
        customizedFieldsByChar,
        conflictsByChar,
      }).map((c) => c.id)
    ).toEqual(['unreleased-test']);
  });

  it('sorts roster by tier score, baseStrength, damageFocus, and name', () => {
    const miyabi = cloneChar('miyabi'); // baseStrength 3, df 2
    const pulchra = cloneChar('pulchra'); // baseStrength 2, df 0.5
    const nicole = cloneChar('nicole'); // baseStrength 2.5, df 0
    const billy = cloneChar('billy'); // baseStrength 0, df 2

    const tierById = new Map<string, CharacterTierEntry>([
      [
        'nicole',
        {
          characterId: 'nicole',
          numMetaTeams: 100,
          numMetaTeamsTierScore: 0.95,
          maxTeamStrength: 15,
          maxTeamStrengthTierScore: 0.95,
          tierScore: 0.95,
          tier: 'Tier 0',
          strongestTeams: [],
        },
      ],
      [
        'pulchra',
        {
          characterId: 'pulchra',
          numMetaTeams: 40,
          numMetaTeamsTierScore: 0.8,
          maxTeamStrength: 13,
          maxTeamStrengthTierScore: 0.8,
          tierScore: 0.8,
          tier: 'Tier 1',
          strongestTeams: [],
        },
      ],
      [
        'billy',
        {
          characterId: 'billy',
          numMetaTeams: 0,
          numMetaTeamsTierScore: 0,
          maxTeamStrength: 8,
          maxTeamStrengthTierScore: 0.4,
          tierScore: 0.36,
          tier: 'Tier 4',
          strongestTeams: [],
        },
      ],
    ]);

    expect(
      sortRosterCharacters([billy, pulchra, nicole], 'tier', tierById).map((c) => c.id)
    ).toEqual(['nicole', 'pulchra', 'billy']);

    // Default releaseDate descending (newest first: pulchra -> miyabi -> billy -> nicole)
    expect(
      sortRosterCharacters([nicole, billy, miyabi, pulchra]).map((c) => c.id)
    ).toEqual(['pulchra', 'miyabi', 'billy', 'nicole']);

    // releaseDate ascending (oldest / launch first)
    expect(
      sortRosterCharacters([pulchra, miyabi, billy, nicole], 'releaseDate', tierById, 'asc').map(
        (c) => c.id
      )
    ).toEqual(['nicole', 'billy', 'miyabi', 'pulchra']);

    expect(
      sortRosterCharacters([pulchra, nicole, billy], 'name', tierById).map((c) => c.id)
    ).toEqual(['billy', 'nicole', 'pulchra']);
  });

  it('computes accurate summary counts across canonical characters', () => {
    const builtSet = new Set(['miyabi', 'nicole', 'astra-yao']);
    const counts = computeRosterSummaryCounts(
      CANONICAL_CHARACTERS,
      builtSet,
      { miyabi: ['baseStrength', 'tags'] },
      {
        nicole: [
          {
            characterId: 'nicole',
            fieldPath: 'baseStrength',
            userValue: 3,
            baseAtEdit: 2.25,
            currentCanonicalBase: 2.5,
            editedAt: '2026-12-01T00:00:00.000Z',
          },
          {
            characterId: 'nicole',
            fieldPath: 'fieldTime',
            userValue: 0.25,
            baseAtEdit: 0,
            currentCanonicalBase: 0,
            editedAt: '2026-12-01T00:00:00.000Z',
          },
        ],
      }
    );

    expect(counts.totalCount).toBe(CANONICAL_CHARACTERS.length);
    expect(counts.builtCount).toBe(3);
    expect(counts.unbuiltCount).toBe(CANONICAL_CHARACTERS.length - 3);
    expect(counts.customizedCount).toBe(1);
    expect(counts.conflictCharacterCount).toBe(1);
    expect(counts.totalConflictCount).toBe(2);
  });

  it('formats all 7 special engine traits, predicates, and tag suggestions', () => {
    expect(getCharacterTraitBadges(cloneChar('miyabi').traits).map((b) => b.label)).toEqual([
      'Frost',
    ]);
    expect(getCharacterTraitBadges(cloneChar('yixuan').traits).map((b) => b.label)).toEqual([
      'Auric Ink',
    ]);
    expect(
      getCharacterTraitBadges(cloneChar('ye-shunguang').traits).map((b) => b.label)
    ).toEqual(['Honed Edge', 'Stun Window Bypass']);
    expect(
      getCharacterTraitBadges(cloneChar('sunbringer').traits).map((b) => b.label)
    ).toEqual(['Genesis Flare']);
    expect(getCharacterTraitBadges(cloneChar('sunna').traits).map((b) => b.label)).toEqual([
      'Dynamic Attribute',
    ]);
    expect(
      getCharacterTraitBadges(cloneChar('remielle').traits).map((b) => b.label)
    ).toEqual(['Lead Slot']);

    const seed = cloneChar('seed');
    expect(formatAgentPredicate(seed.extraSynergy!.condition)).toContain('Specialty = Attack');
    expect(formatAgentPredicate(seed.extraSynergy!.condition)).toContain(
      'Energy Regen Benefit >= 0.5'
    );

    const suggestions = filterTagSuggestions(KNOWN_TAGS, ['Abloom'], 'veil');
    expect(suggestions.every((s) => s.toLowerCase().includes('veil'))).toBe(true);
    expect(suggestions).not.toContain('Abloom');
  });
});

describe('0.25 Step & fieldTime <= 2.0 Input Clamping Helpers', () => {
  it('snaps and steps values in exact 0.25 increments', () => {
    expect(snapToQuarterStep(1.13)).toBe(1.25);
    expect(snapToQuarterStep(1.12)).toBe(1);
    expect(snapToQuarterStep(-0.62)).toBe(-0.5);
    expect(snapToQuarterStep(-0)).toBe(0);
    expect(snapToQuarterStep(Number.NaN, 2.5)).toBe(2.5);

    expect(stepQuarterValue(2.5, 1)).toBe(2.75);
    expect(stepQuarterValue(-0.75, -1)).toBe(-1);
    expect(stepQuarterValue(1.75, 2, { min: 0, max: 2.0 })).toBe(2.0);
    expect(stepQuarterValue(0, -1, { min: 0, max: 2.0 })).toBe(0);
  });

  it('clamps fieldTime to <= 2.0 and snaps to 0.25 steps', () => {
    expect(clampFieldTime(2.5)).toBe(2.0);
    expect(clampFieldTime(10)).toBe(2.0);
    expect(clampFieldTime(1.37)).toBe(1.25);
    expect(clampFieldTime(1.38)).toBe(1.5);
    expect(clampFieldTime(-0.5)).toBe(0);
    expect(clampFieldTime(-0.5, { min: -0.5, max: 2.0 })).toBe(-0.5);
    expect(clampFieldTime(Number.NaN)).toBe(0);
  });

  it('clamps non-negative damageBreakdown inputs', () => {
    expect(clampNonNegativeNumber(-1.5)).toBe(0);
    expect(clampNonNegativeNumber(-0)).toBe(0);
    expect(clampNonNegativeNumber(1.25)).toBe(1.25);
  });
});

describe('RosterView & CharacterDetailPanel SSR Smoke Render', () => {
  it('renders RosterView via SSR without portraits or runtime errors', () => {
    const html = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          forceInThread: true,
          children: createElement(RosterView),
        }),
      })
    );

    expect(html).toContain('Agent Roster');
    expect(html).toContain(`0 / ${CANONICAL_CHARACTERS.length} Built`);
    expect(html).toContain('Nicole');
    expect(html).toContain('Miyabi');
    expect(html).toContain('Ye Shunguang');
    expect(html).toContain('Yixuan');
    expect(html).toContain('/icons/attributes/');
    expect(html).not.toMatch(/<img[^>]+src="https?:/);
  });

  it('renders CharacterDetailPanel with Top 3 teams, conflict card, traits, and effect editors', () => {
    const yeShunguang = cloneChar('ye-shunguang');
    const tierEntry: CharacterTierEntry = {
      characterId: yeShunguang.id,
      numMetaTeams: 84,
      numMetaTeamsTierScore: 0.92,
      maxTeamStrength: 16.5,
      maxTeamStrengthTierScore: 0.98,
      tierScore: 0.974,
      tier: 'Tier 0',
      strongestTeams: [
        {
          teamId: 101,
          characterIds: ['ye-shunguang', 'astra-yao', 'nicole'],
          totalStrength: 16.5,
        },
      ],
    };
    const conflict: OverrideConflict = {
      characterId: yeShunguang.id,
      fieldPath: 'baseStrength',
      userValue: 4.5,
      baseAtEdit: 4.0,
      currentCanonicalBase: 4.25,
      editedAt: '2026-12-01T00:00:00.000Z',
      upstreamVersion: '2.6.0',
    };

    const html = renderToStaticMarkup(
      createElement(CharacterDetailPanel, {
        character: yeShunguang,
        canonicalCharacter: yeShunguang,
        tierEntry,
        customizedFields: ['baseStrength', 'synergyBonus'],
        conflicts: [conflict],
        isBuilt: true,
        onToggleBuilt: () => {},
        onSetOverride: () => {},
        onResetField: () => {},
        onResetCharacter: () => {},
        onKeepConflict: () => {},
        onAcceptConflict: () => {},
        onJumpToTeams: () => {},
        allCharactersById: CHARACTERS_BY_ID,
        engineReady: true,
        engineRevision: 1,
      })
    );

    expect(html).toContain('Ye Shunguang');
    expect(html).toContain('Honed Edge');
    expect(html).toContain('Stun Window Bypass');
    expect(html).toContain('Top 3 Strongest Teams');
    expect(html).toContain('Inspect in Teams');
    expect(html).toContain('Upstream Updated (v2.6.0)');
    expect(html).toContain('Reset Agent to Canonical');
    expect(html).toContain('Synergy Bonus (Additional Ability)');
    expect(html).toContain('Team Synergy (Core / Global)');
    expect(html).toContain('Compiled Math');
    expect(html).toContain('Damage Breakdown');
    expect(html).toContain('Focus Metrics (14)');
    expect(html).toContain('Stat Benefits (11)');
    expect(html).toContain('/icons/attributes/physical.png');
    expect(html).not.toMatch(/<img[^>]+src="https?:/);
  });
});
