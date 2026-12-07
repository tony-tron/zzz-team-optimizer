import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OptimizerProvider } from '@/context';
import { CANONICAL_CHARACTERS, CHARACTERS_BY_ID } from '@/data';
import { previewEffectBlock } from '@/engine';
import { UserProfileProvider } from '@/state';
import {
  KNOWN_TAGS,
  type Character,
  type CharacterTierEntry,
  type OverrideConflict,
} from '@/types';
import {
  CharacterDetailPanel,
  CharacterInvestmentSection,
  RosterView,
  clampFieldTime,
  clampNonNegativeNumber,
  computeRosterSummaryCounts,
  filterRosterCharacters,
  filterTagSuggestions,
  formatAgentInvestmentBadge,
  formatAgentPredicate,
  formatSignedInvestmentDelta,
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

describe('Investment Badges & CharacterInvestmentSection Baseline UI', () => {
  it('formats investment badges cleanly for both S-rank (M0 baseline) and A-rank (M6 baseline)', () => {
    const sChar = { rank: 'S' as const };
    const aChar = { rank: 'A' as const };

    // S-rank: baseline is M0 W0 -> null; M>0 or W1 produces compact badge
    expect(formatAgentInvestmentBadge(sChar, undefined)).toBeNull();
    expect(formatAgentInvestmentBadge(sChar, {})).toBeNull();
    expect(formatAgentInvestmentBadge(sChar, { mindscape: 0, hasSigWEngine: false })).toBeNull();
    expect(formatAgentInvestmentBadge(sChar, { mindscape: 1, hasSigWEngine: false })).toBe('M1');
    expect(formatAgentInvestmentBadge(sChar, { mindscape: 2, hasSigWEngine: false })).toBe('M2');
    expect(formatAgentInvestmentBadge(sChar, { mindscape: 0, hasSigWEngine: true })).toBe('M0W1');
    expect(formatAgentInvestmentBadge(sChar, { mindscape: 2, hasSigWEngine: true })).toBe('M2W1');
    expect(formatAgentInvestmentBadge(sChar, { mindscape: 6, hasSigWEngine: true })).toBe('M6W1');

    // A-rank: baseline is M6 W0 -> null; M<6 or W1 produces compact badge
    expect(formatAgentInvestmentBadge(aChar, undefined)).toBeNull();
    expect(formatAgentInvestmentBadge(aChar, {})).toBeNull();
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 6, hasSigWEngine: false })).toBeNull();
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 5, hasSigWEngine: false })).toBe('M5');
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 2, hasSigWEngine: false })).toBe('M2');
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 0, hasSigWEngine: false })).toBe('M0');
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 6, hasSigWEngine: true })).toBe('M6W1');
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 4, hasSigWEngine: true })).toBe('M4W1');
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 0, hasSigWEngine: true })).toBe('M0W1');

    // Signed delta formatting normalizes -0 and tiny negative rounding
    expect(formatSignedInvestmentDelta(0)).toBe('0.00');
    expect(formatSignedInvestmentDelta(-0)).toBe('0.00');
    expect(formatSignedInvestmentDelta(-0.0001)).toBe('0.00');
    expect(formatSignedInvestmentDelta(0.5)).toBe('+0.50');
    expect(formatSignedInvestmentDelta(-0.5)).toBe('-0.50');
  });

  it('renders A-rank M6 baseline, missing M5-M6 penalty preview, M4W1 mixed state, and S-rank additive state cleanly', () => {
    const aRankChar = cloneChar('billy', {
      investmentModifiers: {
        sigWEngineName: 'Starlight Engine Replica',
        sigWEngine: {
          summary: '+0.35 W1 Sig bonus',
          baseStrengthDelta: 0.35,
        },
        mindscapes: {
          1: { summary: 'M1 Energy gain', baseStrengthDelta: 0.1 },
          2: { summary: 'M2 Dodge Counter', baseStrengthDelta: 0.1 },
          3: { summary: 'M3 Skill +2', baseStrengthDelta: 0.08 },
          4: { summary: 'M4 EX CRIT Rate', baseStrengthDelta: 0.12 },
          5: { summary: 'M5 Skill +2', baseStrengthDelta: 0.1 },
          6: {
            summary: 'M6 Self DMG +30%',
            baseStrengthDelta: 0.3,
          },
        },
      },
    });

    const baseProps = {
      character: aRankChar,
      canonicalCharacter: aRankChar,
      applyInvestments: true,
      customizedFields: [] as readonly string[],
      onSetInvestment: () => {},
      onResetInvestment: () => {},
      onSetOverride: () => {},
      onResetField: () => {},
      onPreviewBlock: previewEffectBlock,
    };

    // A-rank at M6 W0: baseline 0.00, no missing tiers
    const m6Html = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        investment: { mindscape: 6, hasSigWEngine: false },
      })
    );
    expect(m6Html).toContain('M6 Baseline');
    expect(m6Html).toContain('A-Rank baseline: M6 = 0.00');
    expect(m6Html).toContain('0.00');
    expect(m6Html).toContain('In M6 Baseline');
    expect(m6Html).not.toContain('Missing M5');
    expect(m6Html).not.toContain('Missing M6');

    // A-rank at M4 W0: clearly shows Missing M5-M6 and negative -0.40 delta preview
    const m4Html = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        investment: { mindscape: 4, hasSigWEngine: false },
      })
    );
    expect(m4Html).toContain('M4');
    expect(m4Html).toContain('Missing M5–M6');
    expect(m4Html).toContain('-0.40 est.');
    expect(m4Html).toContain('Missing M5');
    expect(m4Html).toContain('Missing M6');
    expect(m4Html).toContain('In M6 Baseline');

    // A-rank at M4 W1: shows M4W1 badge, Missing M5-M6 + W1, and net -0.05 est. (+0.35 - 0.40)
    const m4W1Html = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        investment: { mindscape: 4, hasSigWEngine: true },
      })
    );
    expect(m4W1Html).toContain('M4W1');
    expect(m4W1Html).toContain('Missing M5–M6 + W1');
    expect(m4W1Html).toContain('-0.05 est.');
    expect(m4W1Html).toContain('+0.35');

    // A-rank at M6 W1: shows M6W1 badge and positive +0.35 est. W1 bonus
    const m6W1Html = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        investment: { mindscape: 6, hasSigWEngine: true },
      })
    );
    expect(m6W1Html).toContain('M6W1');
    expect(m6W1Html).toContain('+0.35 est.');

    // S-rank at M2 W1: shows M2W1 badge, S-Rank baseline M0 = 0.00, and positive additive delta
    const sRankChar = cloneChar('miyabi', {
      investmentModifiers: {
        sigWEngineName: 'Hailstorm Shrine',
        sigWEngine: {
          summary: 'CDMG +50%',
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
          1: { summary: 'M1 DEF Shred', baseStrengthDelta: 0.25 },
          2: { summary: 'M2 CRIT Rate', baseStrengthDelta: 0.5 },
        },
      },
    });
    const sM2W1Html = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        character: sRankChar,
        canonicalCharacter: sRankChar,
        investment: { mindscape: 2, hasSigWEngine: true },
      })
    );
    expect(sM2W1Html).toContain('M2W1');
    expect(sM2W1Html).toContain('S-Rank baseline: M0 = 0.00');
    expect(sM2W1Html).toContain('M1–M2 + W1');
    expect(sM2W1Html).toContain('+1.25 est.');

    // Free M6W1 baseline character (e.g. Pyrois): M6W1 = 0.00 baseline, M6W0 / M2W0 show diff badges & negative deltas
    const freeBaselineChar = cloneChar('miyabi', {
      id: 'pyrois-sim',
      name: 'Pyrois Sim',
      rank: 'S',
      investmentModifiers: {
        sigWEngineName: 'Solaris Edge',
        baselineInvestment: { mindscape: 6, hasSigWEngine: true },
        isFreeInvestment: true,
        sigWEngine: {
          summary: 'Free W1 Sig',
          baseStrengthDelta: 0.5,
        },
        mindscapes: {
          1: { summary: 'M1', baseStrengthDelta: 0.2 },
          2: { summary: 'M2', baseStrengthDelta: 0.2 },
          3: { summary: 'M3', baseStrengthDelta: 0.1 },
          4: { summary: 'M4', baseStrengthDelta: 0.1 },
          5: { summary: 'M5', baseStrengthDelta: 0.1 },
          6: { summary: 'M6', baseStrengthDelta: 0.4 },
        },
      },
    });

    expect(formatAgentInvestmentBadge(freeBaselineChar, undefined)).toBeNull();
    expect(formatAgentInvestmentBadge(freeBaselineChar, {})).toBeNull();
    expect(
      formatAgentInvestmentBadge(freeBaselineChar, {
        mindscape: 6,
        hasSigWEngine: true,
      })
    ).toBeNull();
    expect(
      formatAgentInvestmentBadge(freeBaselineChar, {
        mindscape: 6,
        hasSigWEngine: false,
      })
    ).toBe('M6W0');
    expect(
      formatAgentInvestmentBadge(freeBaselineChar, {
        mindscape: 2,
        hasSigWEngine: false,
      })
    ).toBe('M2W0');
    expect(
      formatAgentInvestmentBadge(freeBaselineChar, {
        mindscape: 2,
        hasSigWEngine: true,
      })
    ).toBe('M2W1');

    const freeBaseHtml = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        character: freeBaselineChar,
        canonicalCharacter: freeBaselineChar,
        investment: { mindscape: 6, hasSigWEngine: true },
      })
    );
    expect(freeBaseHtml).toContain('M6W1 Baseline (Free)');
    expect(freeBaseHtml).toContain('In W1 Baseline');
    expect(freeBaseHtml).toContain('In M6 Baseline');
    expect(freeBaseHtml).toContain('0.00');

    const freeMissingW1Html = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        character: freeBaselineChar,
        canonicalCharacter: freeBaselineChar,
        investment: { mindscape: 6, hasSigWEngine: false },
      })
    );
    expect(freeMissingW1Html).toContain('M6W0');
    expect(freeMissingW1Html).toContain('Missing W1');
    expect(freeMissingW1Html).toContain('-0.50 est.');

    // Awakened Potential (P0-P6 · Free P6 = 0.00 baseline): hidden for non-potential agents, visible for potential agents
    expect(sM2W1Html).not.toContain('awakened-potential-selector');

    const potentialChar = cloneChar('ellen', {
      investmentModifiers: {
        sigWEngineName: 'Deep Sea Visitor',
        sigWEngine: { summary: '+0.40 W1 Sig', baseStrengthDelta: 0.4 },
        mindscapes: {
          1: { summary: 'M1 CRIT', baseStrengthDelta: 0.3 },
          2: { summary: 'M2 Sharknami', baseStrengthDelta: 0.4 },
        },
        potentials: {
          1: { summary: 'P1 Permafrost Zone', baseStrengthDelta: 0.5 },
          2: { summary: 'P2 Ice RES Shred', baseStrengthDelta: 0.2 },
          3: { summary: 'P3 Awakening Lv.3', baseStrengthDelta: 0.2 },
          4: { summary: 'P4 Awakening Lv.4', baseStrengthDelta: 0.2 },
          5: { summary: 'P5 Awakening Lv.5', baseStrengthDelta: 0.2 },
          6: { summary: 'P6 Awakening Lv.6', baseStrengthDelta: 0.2 },
        },
      },
    });

    // Compact badge formatting for Awakened Potential
    expect(formatAgentInvestmentBadge(potentialChar, undefined)).toBeNull();
    expect(formatAgentInvestmentBadge(potentialChar, {})).toBeNull();
    expect(
      formatAgentInvestmentBadge(potentialChar, {
        mindscape: 0,
        hasSigWEngine: false,
        potential: 6,
      })
    ).toBeNull();
    expect(
      formatAgentInvestmentBadge(potentialChar, { potential: 0 })
    ).toBe('P0');
    expect(
      formatAgentInvestmentBadge(potentialChar, { potential: 3 })
    ).toBe('P3');
    expect(
      formatAgentInvestmentBadge(potentialChar, { mindscape: 2, potential: 3 })
    ).toBe('M2P3');
    expect(
      formatAgentInvestmentBadge(potentialChar, {
        mindscape: 0,
        hasSigWEngine: true,
        potential: 4,
      })
    ).toBe('M0W1P4');
    expect(
      formatAgentInvestmentBadge(potentialChar, {
        mindscape: 2,
        hasSigWEngine: true,
        potential: 6,
      })
    ).toBe('M2W1');

    // SSR at P6 baseline (0.00)
    const potP6Html = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        character: potentialChar,
        canonicalCharacter: potentialChar,
        investment: { mindscape: 0, hasSigWEngine: false, potential: 6 },
      })
    );
    expect(potP6Html).toContain('awakened-potential-selector');
    expect(potP6Html).toContain('Awakened Potential (P0–P6 · Free)');
    expect(potP6Html).toContain('P6 Baseline (Free) = 0.00');
    expect(potP6Html).toContain('In P6 Baseline');
    expect(potP6Html).toContain('0.00');

    // SSR at P3 (< P6): shows Missing P4–P6 and negative delta (-0.60 est.)
    const potP3Html = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        character: potentialChar,
        canonicalCharacter: potentialChar,
        investment: { potential: 3 },
      })
    );
    expect(potP3Html).toContain('P3');
    expect(potP3Html).toContain('Missing P4–P6');
    expect(potP3Html).toContain('Missing P4');
    expect(potP3Html).toContain('Missing P6');
    expect(potP3Html).toContain('-0.60 est.');
  });
});
