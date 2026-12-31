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
  formatBaselineInvestmentTag,
  formatSignedInvestmentDelta,
  getAdditionalAbilityMatchingCharacters,
  getCharacterTraitBadges,
  getExtraSynergyMatchingCharacters,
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
    expect(html).toContain('additional-ability-matches-toggle');
    expect(html).toContain('Matching Agents (');
    expect(html).toContain('/icons/attributes/physical.png');
    expect(html).not.toMatch(/<img[^>]+src="https?:/);

    const builtScopeHtml = renderToStaticMarkup(
      createElement(CharacterDetailPanel, {
        character: yeShunguang,
        canonicalCharacter: yeShunguang,
        tierEntry,
        customizedFields: [],
        conflicts: [],
        isBuilt: true,
        builtCharacterIds: ['ye-shunguang', 'miyabi', 'astra-yao'],
        onToggleBuilt: () => {},
        onSetOverride: () => {},
        onResetField: () => {},
        onResetCharacter: () => {},
        onKeepConflict: () => {},
        onAcceptConflict: () => {},
        onJumpToTeams: () => {},
        allCharactersById: CHARACTERS_BY_ID,
      })
    );
    expect(builtScopeHtml).toContain('Tier Score (Your Roster)');

    const whatIfScopeHtml = renderToStaticMarkup(
      createElement(CharacterDetailPanel, {
        character: yeShunguang,
        canonicalCharacter: yeShunguang,
        tierEntry,
        customizedFields: [],
        conflicts: [],
        isBuilt: false,
        builtCharacterIds: ['yanagi', 'miyabi', 'astra-yao'],
        onToggleBuilt: () => {},
        onSetOverride: () => {},
        onResetField: () => {},
        onResetCharacter: () => {},
        onKeepConflict: () => {},
        onAcceptConflict: () => {},
        onJumpToTeams: () => {},
        allCharactersById: CHARACTERS_BY_ID,
      })
    );
    expect(whatIfScopeHtml).toContain('Tier Score (What-If)');
  });
});

describe('Investment Badges & CharacterInvestmentSection Baseline UI', () => {
  it('formats investment badges cleanly for both S-rank (M0 baseline) and A-rank (M6 baseline)', () => {
    const sChar = { rank: 'S' as const };
    const aChar = { rank: 'A' as const };

    // S-rank: baseline is M0 W0 -> null; M>0 or W>0 produces compact badge
    expect(formatAgentInvestmentBadge(sChar, undefined)).toBeNull();
    expect(formatAgentInvestmentBadge(sChar, {})).toBeNull();
    expect(formatAgentInvestmentBadge(sChar, { mindscape: 0, hasSigWEngine: false })).toBeNull();
    expect(formatAgentInvestmentBadge(sChar, { mindscape: 1, hasSigWEngine: false })).toBe('M1');
    expect(formatAgentInvestmentBadge(sChar, { mindscape: 2, hasSigWEngine: false })).toBe('M2');
    expect(formatAgentInvestmentBadge(sChar, { mindscape: 0, hasSigWEngine: true })).toBe('M0W1');
    expect(formatAgentInvestmentBadge(sChar, { mindscape: 0, wEnginePhase: 3 })).toBe('M0W3');
    expect(formatAgentInvestmentBadge(sChar, { mindscape: 2, hasSigWEngine: true })).toBe('M2W1');
    expect(formatAgentInvestmentBadge(sChar, { mindscape: 6, wEnginePhase: 5 })).toBe('M6W5');

    // A-rank: baseline is M6 W5 -> null; M<6 or W<5 produces compact badge
    expect(formatAgentInvestmentBadge(aChar, undefined)).toBeNull();
    expect(formatAgentInvestmentBadge(aChar, {})).toBeNull();
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 6, wEnginePhase: 5, hasSigWEngine: true })).toBeNull();
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 6, hasSigWEngine: true })).toBeNull();
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 5, wEnginePhase: 5 })).toBe('M5W5');
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 5, hasSigWEngine: false })).toBe('M5W0');
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 2, hasSigWEngine: false })).toBe('M2W0');
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 0, hasSigWEngine: false })).toBe('M0W0');
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 4, wEnginePhase: 2 })).toBe('M4W2');
    expect(formatAgentInvestmentBadge(aChar, { mindscape: 0, wEnginePhase: 1 })).toBe('M0W1');

    // Signed delta formatting normalizes -0 and tiny negative rounding
    expect(formatSignedInvestmentDelta(0)).toBe('0.00');
    expect(formatSignedInvestmentDelta(-0)).toBe('0.00');
    expect(formatSignedInvestmentDelta(-0.0001)).toBe('0.00');
    expect(formatSignedInvestmentDelta(0.5)).toBe('+0.50');
    expect(formatSignedInvestmentDelta(-0.5)).toBe('-0.50');
  });

  it('renders A-rank M6W5 baseline, W0-W5 grid, missing penalties, and % Tier Score summary & per-tier chips', () => {
    const aRankChar = cloneChar('billy', {
      investmentModifiers: {
        sigWEngineName: 'Starlight Engine Replica',
        sigWEngine: {
          summary: '+0.35 W1 Sig bonus',
          baseStrengthDelta: 0.35,
        },
        wEnginePhases: {
          2: { summary: '+0.05 W2', baseStrengthDelta: 0.05 },
          3: { summary: '+0.05 W3', baseStrengthDelta: 0.05 },
          4: { summary: '+0.05 W4', baseStrengthDelta: 0.05 },
          5: { summary: '+0.05 W5', baseStrengthDelta: 0.05 },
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

    // A-rank at M6 W5: baseline 0.00, 6-button W0-W5 selector rendered, no missing tiers
    const m6W5Html = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        investment: { mindscape: 6, wEnginePhase: 5, hasSigWEngine: true },
      })
    );
    expect(m6W5Html).toContain('Signature W-Engine overclock phase');
    expect(m6W5Html).toContain('>W0<');
    expect(m6W5Html).toContain('>W5<');
    expect(m6W5Html).toContain('M6W5 Baseline');
    expect(m6W5Html).toContain('In W5 Baseline');
    expect(m6W5Html).toContain('In M6 Baseline');
    expect(m6W5Html).toContain('0.00');
    expect(m6W5Html).not.toContain('Missing M5');
    expect(m6W5Html).not.toContain('Missing W1');

    // A-rank at M4 W5: Missing M5-M6 only (-0.40 est.)
    const m4W5Html = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        investment: { mindscape: 4, wEnginePhase: 5, hasSigWEngine: true },
      })
    );
    expect(m4W5Html).toContain('M4W5');
    expect(m4W5Html).toContain('Missing M5–M6');
    expect(m4W5Html).toContain('-0.40 est.');
    expect(m4W5Html).toContain('Missing M5');
    expect(m4W5Html).toContain('Missing M6');

    // A-rank at M4 W0: Missing M5-M6 + Missing W1-W5
    const m4W0Html = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        investment: { mindscape: 4, wEnginePhase: 0, hasSigWEngine: false },
      })
    );
    expect(m4W0Html).toContain('M4W0');
    expect(m4W0Html).toContain('Missing M5–M6 + Missing W1–W5');
    expect(m4W0Html).toContain('-0.95 est.');

    // S-rank at M2 W3: shows M2W3 badge, S-Rank baseline M0 W0 = 0.00, and % Tier Score summary/row chips when investmentBreakdown is provided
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
        wEnginePhases: {
          2: { summary: 'W2 Overclock', baseStrengthDelta: 0.1 },
          3: { summary: 'W3 Overclock', baseStrengthDelta: 0.1 },
          4: { summary: 'W4 Overclock', baseStrengthDelta: 0.1 },
          5: { summary: 'W5 Overclock', baseStrengthDelta: 0.1 },
        },
        mindscapes: {
          1: { summary: 'M1 DEF Shred', baseStrengthDelta: 0.25 },
          2: { summary: 'M2 CRIT Rate', baseStrengthDelta: 0.5 },
        },
      },
    });
    const sM2W3Html = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        character: sRankChar,
        canonicalCharacter: sRankChar,
        investment: { mindscape: 2, wEnginePhase: 3, hasSigWEngine: true },
        investmentBreakdown: {
          characterId: sRankChar.id,
          baselineTierScore: 0.8,
          currentTierScore: 0.96,
          baselineZero: false,
          summary: {
            deltaTierScore: 0.16,
            deltaTierScorePct: 20,
            fromTierScore: 0.8,
            toTierScore: 0.96,
          },
          tiers: {
            sigWEngine: {
              key: 'sigWEngine',
              deltaTierScore: 0.04,
              deltaTierScorePct: 5,
              fromTierScore: 0.85,
              toTierScore: 0.89,
            },
            W2: {
              key: 'W2',
              deltaTierScore: 0.012,
              deltaTierScorePct: 1.5,
              fromTierScore: 0.89,
              toTierScore: 0.902,
            },
            1: {
              key: 1,
              deltaTierScore: 0.032,
              deltaTierScorePct: 4,
              fromTierScore: 0.9,
              toTierScore: 0.932,
            },
          },
          computeTimeMs: 1,
        },
      })
    );
    expect(sM2W3Html).toContain('M2W3');
    expect(sM2W3Html).toContain('M1–M2 + W1–W3');
    expect(sM2W3Html).toContain('+20.0% Tier Score');
    expect(sM2W3Html).toContain('+5.0%');
    expect(sM2W3Html).toContain('+1.5%');
    expect(sM2W3Html).toContain('+4.0%');

    // Zero-baseline TS fallback when baselineZero is true
    const zeroBaseHtml = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        character: sRankChar,
        canonicalCharacter: sRankChar,
        investment: { mindscape: 1, wEnginePhase: 1, hasSigWEngine: true },
        investmentBreakdown: {
          characterId: sRankChar.id,
          baselineTierScore: 0,
          currentTierScore: 0.125,
          baselineZero: true,
          summary: {
            deltaTierScore: 0.125,
            deltaTierScorePct: null,
            fromTierScore: 0,
            toTierScore: 0.125,
          },
          tiers: {
            sigWEngine: {
              key: 'sigWEngine',
              deltaTierScore: 0.075,
              deltaTierScorePct: null,
              fromTierScore: 0.05,
              toTierScore: 0.125,
            },
          },
          computeTimeMs: 1,
        },
      })
    );
    expect(zeroBaseHtml).toContain('+0.125 TS');
    expect(zeroBaseHtml).toContain('+0.075 TS');

    // Free M6W5 baseline character (e.g. Pyrois): M6W5 = 0.00 baseline, M6W0 / M2W0 show diff badges & negative deltas
    const freeBaselineChar = cloneChar('miyabi', {
      id: 'pyrois-sim',
      name: 'Pyrois Sim',
      rank: 'S',
      investmentModifiers: {
        sigWEngineName: 'Sol Exuvia',
        baselineInvestment: {
          mindscape: 6,
          wEnginePhase: 5,
          hasSigWEngine: true,
        },
        isFreeInvestment: true,
        sigWEngine: {
          summary: 'Free W1 Sig',
          baseStrengthDelta: 0.5,
        },
        wEnginePhases: {
          2: { summary: 'W2', baseStrengthDelta: 0.05 },
          3: { summary: 'W3', baseStrengthDelta: 0.05 },
          4: { summary: 'W4', baseStrengthDelta: 0.05 },
          5: { summary: 'W5', baseStrengthDelta: 0.05 },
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
        wEnginePhase: 5,
        hasSigWEngine: true,
      })
    ).toBeNull();
    expect(
      formatAgentInvestmentBadge(freeBaselineChar, {
        mindscape: 6,
        wEnginePhase: 0,
        hasSigWEngine: false,
      })
    ).toBe('M6W0');
    expect(
      formatAgentInvestmentBadge(freeBaselineChar, {
        mindscape: 2,
        wEnginePhase: 0,
        hasSigWEngine: false,
      })
    ).toBe('M2W0');
    expect(
      formatAgentInvestmentBadge(freeBaselineChar, {
        mindscape: 2,
        wEnginePhase: 5,
        hasSigWEngine: true,
      })
    ).toBe('M2W5');

    const freeBaseHtml = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        character: freeBaselineChar,
        canonicalCharacter: freeBaselineChar,
        investment: { mindscape: 6, wEnginePhase: 5, hasSigWEngine: true },
        investmentBreakdown: {
          characterId: freeBaselineChar.id,
          baselineTierScore: 0.7,
          currentTierScore: 0.7,
          baselineZero: false,
          summary: {
            deltaTierScore: 0,
            deltaTierScorePct: 0,
            fromTierScore: 0.7,
            toTierScore: 0.7,
          },
          tiers: {
            sigWEngine: {
              key: 'sigWEngine',
              deltaTierScore: 0.035,
              deltaTierScorePct: 5,
              fromTierScore: 0.665,
              toTierScore: 0.7,
            },
          },
          computeTimeMs: 1,
        },
      })
    );
    expect(freeBaseHtml).toContain('M6W5 Baseline (Free)');
    expect(freeBaseHtml).toContain('0.0% Tier Score');
    expect(freeBaseHtml).toContain('In Baseline · +5.0%');

    const freeMissingWHtml = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        ...baseProps,
        character: freeBaselineChar,
        canonicalCharacter: freeBaselineChar,
        investment: { mindscape: 6, wEnginePhase: 0, hasSigWEngine: false },
        investmentBreakdown: {
          characterId: freeBaselineChar.id,
          baselineTierScore: 0.7,
          currentTierScore: 0.63,
          baselineZero: false,
          summary: {
            deltaTierScore: -0.07,
            deltaTierScorePct: -10,
            fromTierScore: 0.7,
            toTierScore: 0.63,
          },
          tiers: {
            sigWEngine: {
              key: 'sigWEngine',
              deltaTierScore: -0.035,
              deltaTierScorePct: -5,
              fromTierScore: 0.665,
              toTierScore: 0.63,
            },
          },
          computeTimeMs: 1,
        },
      })
    );
    expect(freeMissingWHtml).toContain('M6W0');
    expect(freeMissingWHtml).toContain('Missing W1–W5');
    expect(freeMissingWHtml).toContain('−10.0% Tier Score');
    expect(freeMissingWHtml).toContain('−5.0%');

    // Awakened Potential (P0-P6 · Free P6 = 0.00 baseline): hidden for non-potential agents, visible for potential agents
    expect(sM2W3Html).not.toContain('awakened-potential-selector');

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

  it('computes matching characters for Additional Ability and Extra Synergy excluding the agent itself', () => {
    const anby = cloneChar('anby');
    const astraYao = cloneChar('astra-yao');

    const anbyMatches = getAdditionalAbilityMatchingCharacters(anby, CANONICAL_CHARACTERS);
    expect(anbyMatches.length).toBeGreaterThan(0);
    expect(anbyMatches.some((c) => c.id === anby.id)).toBe(false);
    expect(
      anbyMatches.every((c) =>
        anby.additionalAbility.any.some((cond) => c[cond.field] === cond.value)
      )
    ).toBe(true);

    const astraExtraMatches = getExtraSynergyMatchingCharacters(
      astraYao,
      CANONICAL_CHARACTERS
    );
    if (astraYao.extraSynergy) {
      expect(astraExtraMatches.some((c) => c.id === astraYao.id)).toBe(false);
      expect(astraExtraMatches.length).toBeGreaterThan(0);
    } else {
      expect(astraExtraMatches).toEqual([]);
    }
  });

  it('formats canonical baseline tags (M2W1, M6W5, null) and renders Unranked states cleanly when < 3 Built agents', () => {
    expect(formatBaselineInvestmentTag(cloneChar('lycaon'))).toBe('M2W1');
    expect(formatBaselineInvestmentTag(cloneChar('rina'))).toBe('M2W1');
    expect(formatBaselineInvestmentTag(cloneChar('nicole'))).toBe('M6W5');
    expect(formatBaselineInvestmentTag(cloneChar('pyrois'))).toBe('M6W5');
    expect(formatBaselineInvestmentTag(cloneChar('miyabi'))).toBeNull();

    const rosterZeroHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          forceInThread: true,
          children: createElement(RosterView),
        }),
      })
    );
    expect(rosterZeroHtml).toContain('roster-unranked-notice');
    expect(rosterZeroHtml).toContain('Unranked');
    expect(rosterZeroHtml).not.toContain('Tier 0');

    const miyabi = cloneChar('miyabi');
    const detailUnrankedHtml = renderToStaticMarkup(
      createElement(CharacterDetailPanel, {
        character: miyabi,
        canonicalCharacter: miyabi,
        tierEntry: undefined,
        isBuilt: true,
        builtCharacterIds: ['miyabi', 'yanagi'],
        customizedFields: [],
        conflicts: [],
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
    expect(detailUnrankedHtml).toContain('Unranked');
    expect(detailUnrankedHtml).toContain('Tier Score (Unranked)');
    expect(detailUnrankedHtml).toContain('character-unranked-helper');
    expect(detailUnrankedHtml).toContain('2/3 built');
  });

  it('renders tappable Build Ease badge without redundant inline text on W1 sigWEngine card', () => {
    const highEaseChar = cloneChar('norma');
    const highEaseHtml = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        character: highEaseChar,
        canonicalCharacter: highEaseChar,
        investment: { mindscape: 0, wEnginePhase: 1, hasSigWEngine: true },
        applyInvestments: true,
        customizedFields: [],
        onSetOverride: () => {},
        onResetField: () => {},
        onPreviewBlock: previewEffectBlock,
      })
    );
    expect(highEaseHtml).toContain('data-testid="build-ease-badge"');
    expect(highEaseHtml).toContain('data-build-ease="high"');
    expect(highEaseHtml).toContain('data-tooltip-trigger="true"');
    expect(highEaseHtml).toContain('High Build Ease');
    expect(highEaseHtml).not.toContain('Build ease:');

    const noEaseChar = cloneChar('soldier-11');
    const noEaseHtml = renderToStaticMarkup(
      createElement(CharacterInvestmentSection, {
        character: noEaseChar,
        canonicalCharacter: noEaseChar,
        investment: { mindscape: 0, wEnginePhase: 1, hasSigWEngine: true },
        applyInvestments: true,
        customizedFields: [],
        onSetOverride: () => {},
        onResetField: () => {},
        onPreviewBlock: previewEffectBlock,
      })
    );
    expect(noEaseHtml).not.toContain('data-testid="build-ease-badge"');
    expect(noEaseHtml).not.toContain('Build ease:');
  });
});
