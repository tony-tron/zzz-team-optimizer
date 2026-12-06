import { describe, expect, it } from 'vitest';
import { CANONICAL_CHARACTERS } from '@/data';
import {
  clearBit,
  cloneMask,
  computeTierList,
  computeWhoToBuild,
  createMask,
  createOptimizerEngine,
  hasBit,
  intersects,
  isSubset,
  orInto,
  popCount,
  setBit,
  solveDistinctTeams,
  wordsForCount,
} from '@/engine';
import type { Character } from '@/types';

describe('Multi-Word Uint32Array Bitset Utilities', () => {
  it('supports arbitrary roster sizes across 32-bit word boundaries (0, 31, 32, 63, 64, 129+)', () => {
    expect(wordsForCount(0)).toBe(1);
    expect(wordsForCount(32)).toBe(1);
    expect(wordsForCount(33)).toBe(2);
    expect(wordsForCount(64)).toBe(2);
    expect(wordsForCount(65)).toBe(3);
    expect(wordsForCount(130)).toBe(5);

    const words = wordsForCount(130);
    const a = createMask(words);
    const b = createMask(words);

    setBit(a, 0);
    setBit(a, 31);
    setBit(a, 32);
    setBit(a, 63);
    setBit(a, 64);
    setBit(a, 129);

    expect(hasBit(a, 0)).toBe(true);
    expect(hasBit(a, 31)).toBe(true);
    expect(hasBit(a, 32)).toBe(true);
    expect(hasBit(a, 63)).toBe(true);
    expect(hasBit(a, 64)).toBe(true);
    expect(hasBit(a, 129)).toBe(true);
    expect(hasBit(a, 128)).toBe(false);
    expect(popCount(a)).toBe(6);

    setBit(b, 129);
    expect(intersects(a, b)).toBe(true);
    expect(isSubset(b, a)).toBe(true);
    expect(isSubset(a, b)).toBe(false);

    clearBit(b, 129);
    expect(intersects(a, b)).toBe(false);

    const c = cloneMask(a);
    setBit(b, 100);
    orInto(c, b);
    expect(hasBit(c, 100)).toBe(true);
    expect(hasBit(c, 129)).toBe(true);
    expect(hasBit(a, 100)).toBe(false);
  });
});

describe('130-Agent Multi-Word Bitset Stress Test', () => {
  function build130Roster(): Character[] {
    const roster: Character[] = [];
    for (let i = 0; i < 130; i++) {
      const template = CANONICAL_CHARACTERS[i % CANONICAL_CHARACTERS.length]!;
      roster.push({
        ...template,
        id: `agent-${i}`,
        name: `Agent ${i}`,
        baseStrength: i >= 120 ? 5.0 : template.baseStrength,
      });
    }
    return roster;
  }

  it('initializes C(130,3)=357,760 teams, filters across word 4 (idx 129), computes TierList, WhoToBuild, and DistinctTeams', () => {
    const roster = build130Roster();
    const engine = createOptimizerEngine();

    // Mark built agents spanning every 32-bit word including idx 129 (word 4)
    const builtIds = [
      'agent-0',
      'agent-31',
      'agent-32',
      'agent-63',
      'agent-64',
      'agent-95',
      'agent-96',
      'agent-125',
      'agent-126',
      'agent-127',
      'agent-128',
      'agent-129',
    ];

    const stats = engine.init(roster, builtIds);
    expect(stats.totalCharacters).toBe(130);
    expect(stats.totalCombinations).toBe(357_760);
    expect(stats.validTeamsCount).toBeGreaterThan(300_000);

    // Filter requiring built-only + include agent-129 (in 5th Uint32 word!)
    const queryRes = engine.queryTeams({
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
      includeCharacterIds: ['agent-129'],
      offset: 0,
      limit: 20,
    });
    expect(queryRes.totalMatchingTeams).toBe(55); // C(11, 2) = 55 teams with agent-129 and 2 other built chars
    for (const t of queryRes.teams) {
      expect(t.characterIds).toContain('agent-129');
      for (const cid of t.characterIds) {
        expect(builtIds).toContain(cid);
      }
    }

    // Solve k=3 distinct teams across built roster spanning word 4
    const distinctRes = solveDistinctTeams(engine, {
      slots: [
        { id: 's1', name: 'Slot 1', weak: ['Ice'], resistant: [], effects: [] },
        { id: 's2', name: 'Slot 2', weak: ['Fire'], resistant: [], effects: [] },
        { id: 's3', name: 'Slot 3', weak: ['Electric'], resistant: [], effects: [] },
      ],
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
      maxOptions: 5,
    });
    expect(distinctRes.combinations.length).toBeGreaterThan(0);
    const chosenIds = distinctRes.combinations[0]!.assignments.flatMap(
      (a) => a.characterIds
    );
    expect(new Set(chosenIds).size).toBe(9);

    // Tier List & Who To Build with candidate index 120 (word 3)
    const tierRes = computeTierList(engine, {
      metaStrengthThreshold: 12,
      tierScoreStrongerWeight: 0.9,
      topXPercentStrongestTeam: 0.005,
      onlyIncludeBuilt: true,
      onlyIncludeReleased: false,
      breakpoints: [
        { minScore: 0.9, tier: 'Tier 0' },
        { minScore: 0, tier: 'Tier 4' },
      ],
    });
    expect(tierRes.entries.length).toBe(12);

    const wtbRes = computeWhoToBuild(
      engine,
      {
        metaStrengthThreshold: 12,
        tierScoreStrongerWeight: 0.9,
        topXPercentStrongestTeam: 0.005,
        onlyIncludeBuilt: true,
        onlyIncludeReleased: false,
        breakpoints: [
          { minScore: 0.9, tier: 'Tier 0' },
          { minScore: 0, tier: 'Tier 4' },
        ],
      },
      ['agent-120', 'agent-121'],
      ['agent-120', 'agent-121']
    );
    expect(wtbRes.recommendations).toHaveLength(2);
    expect(wtbRes.whatIfSimulation?.recommendations).toHaveLength(2);
  });
});
