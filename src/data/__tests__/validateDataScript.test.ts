import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CANONICAL_CHARACTERS,
  CANONICAL_EVENTS,
  CANONICAL_ROTATIONS,
  CANONICAL_SAMPLE_BUFFS,
} from '@/data';
import { validateCharacterSchema } from '@/schema';
import {
  matchExistingCharacter,
  parseEnkaAvatars,
  parseFandomBannerEndDate,
  parseFandomBannerFeaturedSRanks,
  parseFandomCurrentBannerPages,
  parseFandomPlayableAgents,
  parseFandomPotentialLinks,
  promoteReleasedAgents,
  scaffoldMissingAgents,
  scaffoldMissingPotentials,
  syncBannerAgents,
} from '../../../scripts/check-new-agents';
import {
  buildBuhflipRotationFeed,
  computeRelativeDazeBarPct,
  parseBuhflipAnnihilationSimulacrum,
  parseBuhflipThresholdSimulation,
  pruneExpiredLimitedEvents,
  reconcileUpstreamRotations,
  selectActiveBuhflipPhase,
} from '../../../scripts/check-rotations';
import { generateSeoBuildArtifacts } from '../../../scripts/seo-build';
import { validateRepositoryData } from '../../../scripts/validate-data';

const tempDirs: string[] = [];

function createTempRepoCopy(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zzz-validate-data-'));
  tempDirs.push(dir);
  fs.cpSync(path.resolve(process.cwd(), 'data'), path.join(dir, 'data'), {
    recursive: true,
  });
  fs.cpSync(path.resolve(process.cwd(), 'public'), path.join(dir, 'public'), {
    recursive: true,
  });
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('validateRepositoryData & automation workflow scripts', () => {
  it('validates all canonical repository data, formulas, and public icons cleanly', () => {
    const report = validateRepositoryData(process.cwd());
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.checkedCharacters).toBe(CANONICAL_CHARACTERS.length);
    expect(report.checkedRotations).toBe(CANONICAL_ROTATIONS.rotations.length);
    expect(report.checkedSampleBuffs).toBe(CANONICAL_SAMPLE_BUFFS.buffs.length);
    expect(report.checkedAssets).toBeGreaterThanOrEqual(23);
  });

  it('flags invalid character rank, formula precedence warnings, broken changelog IDs, and missing assets', () => {
    const tmp = createTempRepoCopy();

    // 1. Corrupt a character's rank
    const charsPath = path.join(tmp, 'data', 'characters.json');
    const chars = JSON.parse(fs.readFileSync(charsPath, 'utf8')) as Array<
      Record<string, unknown>
    >;
    chars[0] = { ...chars[0], rank: 'SSR' };
    fs.writeFileSync(charsPath, JSON.stringify(chars, null, 2));

    const badRankReport = validateRepositoryData(tmp);
    expect(badRankReport.ok).toBe(false);
    expect(badRankReport.errors.some((e) => e.includes('rank'))).toBe(true);

    // Restore valid character, inject precedence warning in sampleBuffs
    chars[0] = CANONICAL_CHARACTERS[0] as unknown as Record<string, unknown>;
    fs.writeFileSync(charsPath, JSON.stringify(chars, null, 2));

    const buffsPath = path.join(tmp, 'data', 'sampleBuffs.json');
    const buffsDoc = JSON.parse(fs.readFileSync(buffsPath, 'utf8')) as {
      schemaVersion: number;
      updatedAt: string;
      buffs: Array<Record<string, unknown>>;
    };
    buffsDoc.buffs.push({
      id: 'bad-precedence-test',
      name: 'Bad Precedence Test',
      category: 'stageBuff',
      effects: [
        {
          type: 'formula',
          expression: 'NumFire + NumIce >= 2 * 1.0',
        },
      ],
    });
    fs.writeFileSync(buffsPath, JSON.stringify(buffsDoc, null, 2));

    const badFormulaReport = validateRepositoryData(tmp);
    expect(badFormulaReport.ok).toBe(false);
    expect(
      badFormulaReport.errors.some((e) => e.includes('bad-precedence-test'))
    ).toBe(true);

    // Fix buffs, break changelog affectedCharacterIds & delete an attribute icon
    fs.writeFileSync(
      buffsPath,
      JSON.stringify(CANONICAL_SAMPLE_BUFFS, null, 2)
    );
    const changelogPath = path.join(tmp, 'data', 'changelog.json');
    const changelogDoc = JSON.parse(fs.readFileSync(changelogPath, 'utf8')) as {
      schemaVersion: number;
      latestVersion: string;
      entries: Array<Record<string, unknown>>;
    };
    changelogDoc.entries[0] = {
      ...changelogDoc.entries[0],
      affectedCharacterIds: ['nonexistent-agent-id'],
    };
    fs.writeFileSync(changelogPath, JSON.stringify(changelogDoc, null, 2));
    fs.rmSync(path.join(tmp, 'public', 'icons', 'attributes', 'wind.png'));

    const brokenChangelogAndAsset = validateRepositoryData(tmp);
    expect(brokenChangelogAndAsset.ok).toBe(false);
    expect(
      brokenChangelogAndAsset.errors.some((e) =>
        e.includes('nonexistent-agent-id')
      )
    ).toBe(true);
    expect(
      brokenChangelogAndAsset.errors.some((e) => e.includes('wind.png'))
    ).toBe(true);
  });

  it('reconciles upstream rotations, matches known sampleBuffs, and scaffolds TODO placeholders for unknown buffs', () => {
    const sampleKnownBuffName = CANONICAL_SAMPLE_BUFFS.buffs[0]!.name;
    const res = reconcileUpstreamRotations(
      CANONICAL_ROTATIONS,
      CANONICAL_SAMPLE_BUFFS,
      {
        version: '4.1.1',
        rotations: [
          {
            mode: 'shiyu-frontier-5',
            name: 'Shiyu Defense — Frontier 5 (Test Sync)',
            slots: [
              {
                name: 'Node 1 — New Boss',
                weak: ['Ice', 'Fire'],
                resistant: ['Physical'],
                buffNames: [sampleKnownBuffName],
              },
              {
                name: 'Node 2 — Anomaly Boss',
                weak: ['Wind'],
                resistant: ['Electric'],
                buffNames: ['Solar Eclipse Resonance'],
              },
            ],
          },
        ],
      },
      { date: '2026-12-10', nextVersion: '4.1.1' }
    );

    expect(res.changed).toBe(true);
    expect(res.unrecognizedBuffs).toHaveLength(1);
    expect(res.unrecognizedBuffs[0]).toContain('Solar Eclipse Resonance');
    expect(res.changelogEntry?.categories).toEqual(['rotations']);
    expect(res.prBody).toContain('TODO: Unrecognized Upstream Buffs');
    expect(res.prBody).toContain('Solar Eclipse Resonance');
  });

  it('scaffolds schema-valid unreleased Character stubs with starter investmentModifiers and skips existing/TBD ones', () => {
    const res = scaffoldMissingAgents(
      CANONICAL_CHARACTERS,
      [
        { name: 'Miyabi', rank: 'S', attribute: 'Ice', specialty: 'Anomaly' },
        { name: 'Hoshimi Miyabi', rank: 'S', attribute: 'Ice', specialty: 'Anomaly' },
        { name: 'Agent (TBD)', rank: 'S' },
        {
          id: 'lightbearer-aria',
          name: 'Lightbearer Aria',
          rank: 'S',
          attribute: 'Lumiflux',
          specialty: 'Armorer',
          faction: 'New Eridu Defense Force',
          assistType: 'Evasive',
        },
      ],
      { date: '2026-12-10', nextVersion: '4.2.1' }
    );

    expect(res.addedCharacters).toHaveLength(1);
    expect(res.updatedPotentialCharacterIds).toEqual([]);
    const stub = res.addedCharacters[0]!;
    expect(stub.id).toBe('lightbearer-aria');
    expect(stub.released).toBe(false);
    expect(stub.rank).toBe('S');
    expect(stub.attribute).toBe('Lumiflux');
    expect(stub.specialty).toBe('Armorer');
    expect(stub.assistType).toBe('Evasive');
    expect(stub.investmentModifiers?.sigWEngineName).toBe('TODO Signature W-Engine');
    expect(validateCharacterSchema(stub)).toEqual([]);
    expect(res.prBody).toContain('.agents/skills/zzz-web-optimizer/SKILL.md');
    expect(res.changelogEntry?.affectedCharacterIds).toEqual([
      'lightbearer-aria',
    ]);
  });

  it('detects new Awakened Potential via alias matching, scaffolds schema-valid P1-P6 placeholders, and passes validateRepositoryData', () => {
    const res = scaffoldMissingAgents(CANONICAL_CHARACTERS, [], {
      date: '2026-12-10',
      nextVersion: '4.2.10',
      upstreamPotentials: [
        { name: 'Zhu Yuan' },
        { name: 'Tsukishiro Yanagi', patch: '3.5', potentialName: 'Thunderous Edge' },
        { name: 'Ellen Joe' },
      ],
    });

    expect(res.addedCharacters).toEqual([]);
    expect(res.updatedPotentialCharacterIds).toEqual(['zhu-yuan', 'yanagi']);

    const zhuYuan = res.updatedCharacters.find((c) => c.id === 'zhu-yuan')!;
    const yanagi = res.updatedCharacters.find((c) => c.id === 'yanagi')!;
    expect(zhuYuan.investmentModifiers?.sigWEngineName).toBeTruthy();
    expect(zhuYuan.investmentModifiers?.mindscapes).toBeDefined();
    expect(Object.keys(zhuYuan.investmentModifiers?.potentials ?? {})).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
    ]);
    expect(Object.keys(yanagi.investmentModifiers?.potentials ?? {})).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
    ]);
    expect(validateCharacterSchema(zhuYuan)).toEqual([]);
    expect(validateCharacterSchema(yanagi)).toEqual([]);
    expect(res.prBody).toContain('Newly Detected Awakened Potentials');
    expect(res.prBody).toContain('Zhu Yuan');
    expect(res.prBody).toContain('Yanagi');
    expect(res.prBody).toContain('Thunderous Edge');
    expect(res.changelogEntry?.affectedCharacterIds).toEqual(['zhu-yuan', 'yanagi']);

    // Verify scaffolded data passes strict repo-wide validateRepositoryData CLI rules
    const tmp = createTempRepoCopy();
    fs.writeFileSync(
      path.join(tmp, 'data', 'characters.json'),
      `${JSON.stringify(res.updatedCharacters, null, 2)}\n`
    );
    const changelogPath = path.join(tmp, 'data', 'changelog.json');
    const prevChangelog = JSON.parse(fs.readFileSync(changelogPath, 'utf8')) as {
      schemaVersion: number;
      latestVersion: string;
      entries: Array<Record<string, unknown>>;
    };
    fs.writeFileSync(
      changelogPath,
      `${JSON.stringify(
        {
          schemaVersion: 1,
          latestVersion: res.changelogEntry!.version,
          entries: [res.changelogEntry!, ...prevChangelog.entries],
        },
        null,
        2
      )}\n`
    );
    const report = validateRepositoryData(tmp);
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it('parses ZZZ Fandom MediaWiki agent & Potential Vision payloads with exact idempotency and variant disambiguation', () => {
    const potentialPayload = {
      parse: {
        links: [
          { ns: 0, '*': 'Ellen Joe' },
          { ns: 6, '*': 'File:Bangboo Butler Icon.png' },
          { ns: 6, '*': 'File:Agent Ellen Joe Icon.png' },
          { ns: 6, '*': 'File:Agent Soldier 0 - Anby Icon.png' },
          { ns: 6, '*': 'File:Agent Burnice White Icon.png' },
          { ns: 6, '*': 'File:Agent Grace Howard Icon.png' },
          { ns: 6, '*': 'File:Agent Soldier 11 Icon.png' },
          { ns: 6, '*': 'File:Agent Asaba Harumasa Icon.png' },
          { ns: 6, '*': 'File:Agent Von Lycaon Icon.png' },
          { ns: 6, '*': 'File:Agent Alexandrina Sebastiane Icon.png' },
          { ns: 6, '*': 'File:Agent Jane Doe Icon.png' },
          { ns: 6, '*': 'File:Agent Nekomiya Mana Icon.png' },
          { ns: 6, '*': 'File:Agent Koleda Belobog Icon.png' },
          { ns: 6, '*': 'File:Agent Ju Fufu Icon.png' },
          { ns: 6, '*': 'File:Agent Vivian Banshee Icon.png' },
        ],
      },
    };

    const parsedPotentials = parseFandomPotentialLinks(potentialPayload);
    expect(parsedPotentials).toHaveLength(13);
    const potentialRes = scaffoldMissingPotentials(
      CANONICAL_CHARACTERS,
      parsedPotentials
    );
    expect(potentialRes.updatedPotentialCharacterIds).toEqual([]);

    const agentsPayload = {
      query: {
        categorymembers: [
          { ns: 0, title: 'Alexandrina Sebastiane' },
          { ns: 0, title: 'Nekomiya Mana' },
          { ns: 0, title: 'Luciana de Montefio' },
          { ns: 0, title: 'Orphie Magnusson & Magus' },
          { ns: 0, title: 'Anby Demara' },
          { ns: 0, title: 'Soldier 0 - Anby' },
          { ns: 0, title: 'Billy Kid' },
          { ns: 0, title: 'Starlight - Billy Kid' },
          { ns: 14, title: 'Category:Protagonist Agents' },
        ],
      },
    };

    const parsedAgents = parseFandomPlayableAgents(agentsPayload);
    expect(parsedAgents).toHaveLength(8);
    expect(matchExistingCharacter({ name: 'Anby Demara' }, CANONICAL_CHARACTERS)?.id).toBe('anby');
    expect(matchExistingCharacter({ name: 'Soldier 0 - Anby' }, CANONICAL_CHARACTERS)?.id).toBe('soldier-0-anby');
    expect(matchExistingCharacter({ name: 'Billy Kid' }, CANONICAL_CHARACTERS)?.id).toBe('billy');
    expect(matchExistingCharacter({ name: 'Starlight - Billy Kid' }, CANONICAL_CHARACTERS)?.id).toBe('starlight-billy');
    expect(matchExistingCharacter({ name: 'Alexandrina Sebastiane' }, CANONICAL_CHARACTERS)?.id).toBe('rina');
    expect(matchExistingCharacter({ name: 'Orphie Magnusson & Magus' }, CANONICAL_CHARACTERS)?.id).toBe('orphie-and-magus');

    const agentRes = scaffoldMissingAgents(CANONICAL_CHARACTERS, parsedAgents, {
      upstreamPotentials: parsedPotentials,
    });
    expect(agentRes.addedCharacters).toEqual([]);
    expect(agentRes.promotedCharacterIds).toEqual([]);
    expect(agentRes.updatedPotentialCharacterIds).toEqual([]);
    expect(agentRes.changelogEntry).toBeNull();
  });

  it('parses EnkaNetwork avatars with Jane alias dedup, weapon names, and FireFrost anomalySubtype', () => {
    const enkaAvatars = {
      '1261': {
        Name: 'Avatar_Jane',
        Rarity: 4,
        ProfessionType: 'Anomaly',
        ElementTypes: ['Physics'],
        WeaponId: 14126,
      },
      '1581': {
        Name: 'Avatar_Remielle',
        Rarity: 4,
        ProfessionType: 'Support',
        ElementTypes: ['Lumen'],
      },
      '1651': {
        Name: 'Avatar_Female_Size03_TestAraneae',
        Rarity: 4,
        ProfessionType: 'Anomaly',
        ElementTypes: ['Elec'],
        WeaponId: 14165,
      },
      '1701': {
        Name: 'Avatar_FrostTest',
        Rarity: 4,
        ProfessionType: 'Attack',
        ElementTypes: ['FireFrost', 'Ice'],
        WeaponId: 14170,
      },
      '1999': {
        Name: 'Avatar_UnresolvedKey',
        Rarity: 4,
        ProfessionType: 'Attack',
        ElementTypes: ['Fire'],
      },
    };
    const enkaLocs = {
      en: {
        Avatar_Jane: 'Jane',
        Avatar_Remielle: 'Remielle',
        Avatar_Female_Size03_TestAraneae: 'Test Araneae',
        Avatar_FrostTest: 'Frost Tester',
        Item_14126: 'Sharpened Stinger',
        Item_14165: 'Requiem Araneae',
        Item_14170: 'Glacial Edge',
      },
    };
    const enkaWeapons = {
      '14126': { ItemName: 'Item_14126' },
      '14165': { ItemName: 'Item_14165' },
      '14170': { ItemName: 'Item_14170' },
    };

    const parsed = parseEnkaAvatars(enkaAvatars, enkaLocs, enkaWeapons);
    expect(parsed.map((r) => r.name)).toEqual([
      'Jane',
      'Remielle',
      'Test Araneae',
      'Frost Tester',
    ]);
    expect(parsed[0]).toMatchObject({
      name: 'Jane',
      rank: 'S',
      attribute: 'Physics',
      specialty: 'Anomaly',
      sigWEngineName: 'Sharpened Stinger',
    });
    expect(parsed[3]).toMatchObject({
      name: 'Frost Tester',
      attribute: 'Ice',
      anomalySubtype: 'frost',
      sigWEngineName: 'Glacial Edge',
    });

    // Jane matches jane-doe and Remielle already exists; only Test Araneae & Frost Tester are added
    const res = scaffoldMissingAgents(CANONICAL_CHARACTERS, parsed, {
      date: '2026-12-09',
      nextVersion: '4.2.10',
    });
    expect(res.addedCharacters.map((c) => c.id)).toEqual([
      'test-araneae',
      'frost-tester',
    ]);
    const testAraneae = res.addedCharacters[0]!;
    expect(testAraneae.released).toBe(false);
    expect(testAraneae.rank).toBe('S');
    expect(testAraneae.attribute).toBe('Electric');
    expect(testAraneae.specialty).toBe('Anomaly');
    expect(testAraneae.investmentModifiers?.sigWEngineName).toBe('Requiem Araneae');
    expect(validateCharacterSchema(testAraneae)).toEqual([]);

    const frostTester = res.addedCharacters[1]!;
    expect(frostTester.attribute).toBe('Ice');
    expect(frostTester.traits).toEqual({ anomalySubtype: 'frost' });
    expect(validateCharacterSchema(frostTester)).toEqual([]);
  });

  it('promotes existing unreleased agents to released: true one-way without promoting fresh stubs in the same run', () => {
    const initialWithStub = scaffoldMissingAgents(
      CANONICAL_CHARACTERS,
      [
        {
          name: 'Test Araneae',
          rank: 'S',
          attribute: 'Elec',
          specialty: 'Anomaly',
          sigWEngineName: 'Requiem Araneae',
        },
      ],
      {
        date: '2026-12-09',
        nextVersion: '4.2.10',
        // Freshly scaffolded stub must remain released: false in the same run
        releasedAgents: [{ name: 'Test Araneae' }],
      }
    );
    expect(initialWithStub.addedCharacters.map((c) => c.id)).toEqual(['test-araneae']);
    expect(initialWithStub.promotedCharacterIds).toEqual([]);
    expect(
      initialWithStub.updatedCharacters.find((c) => c.id === 'test-araneae')?.released
    ).toBe(false);

    // On a later run when Test Araneae is already in characters.json with released: false,
    // Fandom Playable_Agents promotes her to released: true (and never demotes others).
    const promotedRes = scaffoldMissingAgents(
      initialWithStub.updatedCharacters,
      [
        { name: 'Test Araneae', rank: 'S', attribute: 'Elec', specialty: 'Anomaly' },
      ],
      {
        date: '2026-12-16',
        nextVersion: '4.2.10',
        releasedAgents: [{ name: 'Test Araneae' }, { name: 'Ellen Joe' }],
      }
    );
    expect(promotedRes.addedCharacters).toEqual([]);
    expect(promotedRes.promotedCharacterIds).toEqual(['test-araneae']);
    expect(
      promotedRes.updatedCharacters.find((c) => c.id === 'test-araneae')?.released
    ).toBe(true);
    expect(
      promotedRes.updatedCharacters.find((c) => c.id === 'ellen')?.released
    ).toBe(true);
    expect(promotedRes.changelogEntry?.affectedCharacterIds).toEqual(['test-araneae']);
    expect(promotedRes.prBody).toContain('Promoted to Released');
    expect(promotedRes.prBody).toContain('coreStat: "TODO"');

    // Re-running once released: true is idempotent and does not demote when omitted from releasedAgents
    const idempotentRes = promoteReleasedAgents(
      promotedRes.updatedCharacters,
      []
    );
    expect(idempotentRes.promotedCharacterIds).toEqual([]);
    expect(
      idempotentRes.updatedCharacters.find((c) => c.id === 'test-araneae')?.released
    ).toBe(true);
  });

  it('selects active buhflipexplode Shiyu & Deadly Assault phases across explicit and inferred Friday-aligned dates', () => {
    const sdVersions = {
      '3.3.3': {
        versionName: '3.3 Phase 3',
        versionTime: '27/11/2026 - 11/12/2026',
        versionBuffMain: 1,
        versionBuffIDs: ['62000091', '62000092', '62000093'],
        versionEnemies: {
          nodes: [
            { sides: [] },
            { sides: [] },
            { sides: [] },
            {
              sides: [
                {
                  sideElementMult: [0.8, 0.8, 1.2, 1, 1, 1],
                  waves: [{ enemies: [{ id: '33500', type: 0 }] }],
                },
                {
                  sideElementMult: [0.8, 1, 1, 1.2, 1.2, 0.8],
                  waves: [
                    { enemies: [{ id: '100', type: 0 }] },
                    { enemies: [{ id: '33501', type: 0 }] },
                  ],
                },
              ],
            },
            {
              sides: [
                {
                  sideElementMult: [1, 1, 0.8, 1, 1.2, 0.8],
                  waves: [{ enemies: [{ id: '33502', type: 0 }] }],
                },
                {
                  sideElementMult: [1, 0.8, 0.8, 1.2, 1.2, 1],
                  waves: [{ enemies: [{ id: '33503', type: 0 }] }],
                },
                {
                  sideElementMult: [1.2, 1, 1.2, 0.8, 1, 0.8],
                  waves: [{ enemies: [{ id: '33504', type: 0 }] }],
                },
              ],
            },
          ],
        },
      },
      '3.4.1': {
        versionName: '3.4 Phase 1',
        versionTime: 'xx/xx/20xx - xx/xx/20xx',
        versionBuffMain: 1,
        versionBuffIDs: ['62000094', '62000095', '62000096'],
        versionEnemies: {
          nodes: [
            { sides: [] },
            { sides: [] },
            { sides: [] },
            {
              sides: [
                {
                  sideElementMult: [0.8, 0.8, 1.2, 1, 1, 1],
                  waves: [{ enemies: [{ id: '33500', type: 0 }] }],
                },
                {
                  sideElementMult: [1.2, 1, 0.8, 1, 1, 1],
                  waves: [
                    { enemies: [{ id: '100', type: 0 }] },
                    { enemies: [{ id: '33505', type: 0 }] },
                  ],
                },
              ],
            },
            {
              sides: [
                {
                  sideElementMult: [1.2, 0.8, 0.8, 1, 1, 1],
                  waves: [{ enemies: [{ id: '33506', type: 0 }] }],
                },
                {
                  sideElementMult: [1.2, 0.8, 1.2, 0.8, 1, 1],
                  waves: [{ enemies: [{ id: '33507', type: 0 }] }],
                },
                {
                  sideElementMult: [0.8, 1, 1, 1.2, 1.2, 0.8],
                  waves: [{ enemies: [{ id: '33501', type: 0 }] }],
                },
              ],
            },
          ],
        },
      },
    };

    const daVersions = {
      '3.3.3': {
        versionName: '3.3 Phase 3',
        versionTime: '20/11/2026 - 01/12/2026',
        versionBuffIDs: ['69000085', '69000086', '69000087'],
        versionEnemies: [],
      },
      '3.4.1': {
        versionName: '3.4 Phase 1',
        versionTime: 'xx/xx/20xx - xx/xx/20xx',
        versionBuffIDs: ['69000088', '69000089', '69000090'],
        versionEnemies: [
          { id: '34300', customElementMult: [1.4, 0.8, 1, 1, 1, 1] },
          { id: '28300' },
          { id: '33300' },
          { id: '34400' }, // Adversity Mode 4th boss (excluded from 3-team Trial feed)
        ],
      },
      '3.4.2': {
        versionName: '3.4 Phase 2',
        versionTime: 'xx/xx/20xx - xx/xx/20xx',
        versionBuffIDs: ['69000091', '69000092', '69000093'],
        versionEnemies: [
          { id: '34300', customElementMult: [1.4, 0.8, 1, 1, 1, 1] },
          { id: '29300' },
          { id: '27300' },
          { id: '34400' },
        ],
      },
    };

    const buffsPayload = {
      '62000091': ['Rending Gale', '<li>Attack Wind DMG +30%.</li>'],
      '62000092': ['Thunderfire Starburn', '<li>Armorer DEF +15%.</li>'],
      '62000093': ['Spirit Realm Wallbreaker', '<li>AP +30.</li>'],
      '62000094': [
        'Molten Edge: Armor Inferno',
        '<li>DEF +15%, Sharp DMG +20%.</li><li>Ignore 20% Fire RES.</li>',
      ],
      '62000095': ['Burning Embers Chain', '<li>Fire Anomaly +10%.</li>'],
      '62000096': ['Gale Wind Formation Breaker', '<li>Wind DMG +30%.</li>'],
      '69000088': ['Temper', '006', '<li>Armorer DEF +15%.</li>'],
      '69000089': ['Encircle', '003', '<li>Anomaly ATK +15%.</li>'],
      '69000090': ['Blazing Oblivion', '003', '<li>Fire DMG +20%.</li>'],
      '69000091': ['ATK Bian Stone', '006', '<li>Sharp DMG +25%.</li>'],
      '69000092': ['Ruinfall', '003', '<li>Rupture Sheer DMG +15%.</li>'],
      '69000093': ['Counter Surge', '003', '<li>Counter DMG +30%.</li>'],
    };

    const enemiesPayload = {
      '100': { name: 'Minor Guardboo', baseHP: [2000] },
      '33500': { name: 'Haytor', baseHP: [30200] },
      '33501': { name: 'Airspace Sentinel', baseHP: [42528] },
      '33502': { name: 'Conqueror', baseHP: [32717] },
      '33503': { name: 'Miasmic - Terror Raptor', baseHP: [25914] },
      '33504': { name: 'Miasmic - Thracian', baseHP: [29194] },
      '33505': { name: 'Lumberjack', baseHP: [20134] },
      '33506': { name: 'Metamorphosed: Tepes', baseHP: [29786] },
      '33507': { name: 'Miasma Ravager: Avarus', baseHP: [29959] },
      '34300': { name: 'Knot of Rebirth', elementMult: [1.4, 0.8, 1, 1, 1, 1] },
      '28300': {
        name: 'Phaethon of the Scorched Horizon',
        elementMult: [0.8, 1, 1, 1, 1.4, 0.8],
      },
      '33300': {
        name: 'Etheric Other: Truvia',
        elementMult: [1.4, 0.8, 1, 1, 1, 1],
      },
      '34400': { name: 'Integrated: Kusarikku', elementMult: [1, 0.8, 1, 1, 1, 1] },
      '29300': {
        name: 'Ye Shiyuan the Thrall',
        elementMult: [0.8, 1, 1.4, 1, 0.8, 0.8],
      },
      '27300': { name: 'Girtablullu', elementMult: [1, 1, 1, 1, 1, 0.8] },
    };

    expect(selectActiveBuhflipPhase(sdVersions, '2026-12-08')?.key).toBe('3.3.3');
    expect(selectActiveBuhflipPhase(sdVersions, '2026-12-11')?.key).toBe('3.4.1');
    expect(selectActiveBuhflipPhase(daVersions, '2026-12-08')?.key).toBe('3.4.1');
    expect(selectActiveBuhflipPhase(daVersions, '2026-12-11')?.key).toBe('3.4.1');
    expect(selectActiveBuhflipPhase(daVersions, '2026-12-18')?.key).toBe('3.4.2');

    // Simulate pre-3.4.1 baseline (2026-12-08) when Shiyu was on 3.3.3 and 3.4.1 buffs were not yet in sampleBuffs
    const pre341BuffIds = new Set([
      'molten-edge-armor-inferno',
      'burning-embers-chain',
      'gale-wind-formation-breaker',
    ]);
    const pre341SampleBuffs = {
      ...CANONICAL_SAMPLE_BUFFS,
      buffs: CANONICAL_SAMPLE_BUFFS.buffs.filter((b) => !pre341BuffIds.has(b.id)),
    };
    const feedDec8 = buildBuhflipRotationFeed({
      sdPayload: [{ name: 'Critical Node', versions: sdVersions }],
      daPayload: daVersions,
      buffsPayload,
      enemiesPayload,
      referenceDate: '2026-12-08',
    })!;
    expect(feedDec8.rotations.find((r) => r.mode === 'deadly-assault' && r.subMode === 'trial')?.slots).toHaveLength(3);
    expect(feedDec8.rotations.find((r) => r.mode === 'deadly-assault' && r.subMode === 'adversity')?.slots).toHaveLength(1);
    expect(feedDec8.rotations.find((r) => r.mode === 'deadly-assault' && r.subMode === 'adversity')?.slots[0]?.name).toBe('Integrated: Kusarikku');
    const seedDa = {
      id: 'deadly-assault-current',
      mode: 'deadly-assault' as const,
      subMode: 'trial',
      name: 'Deadly Assault',
      version: '3.4.1',
      updatedAt: '2026-12-05',
      active: true,
      teamCount: 3 as const,
      slots: [
        { id: 'slot-1', name: 'Newborn Chain - ???', bossName: 'Newborn Chain - ???', weak: ['Fire' as const], resistant: ['Ice' as const], effects: [] },
        { id: 'slot-2', name: 'Phaethon of the Scorched Horizon', bossName: 'Phaethon of the Scorched Horizon', weak: ['Ice' as const, 'Wind' as const], resistant: ['Physical' as const], effects: [] },
        { id: 'slot-3', name: 'Etheric Other - Truvia', bossName: 'Etheric Other - Truvia', weak: ['Fire' as const], resistant: ['Ice' as const], effects: [] },
      ],
    };
    const seedDaAdv = {
      id: 'deadly-assault-adversity',
      mode: 'deadly-assault' as const,
      subMode: 'adversity',
      name: 'Deadly Assault — Adversity',
      version: '3.4.1',
      updatedAt: '2026-12-05',
      active: true,
      teamCount: 1 as const,
      slots: [
        { id: 'slot-1', name: 'Integrated: Kusarikku', bossName: 'Integrated: Kusarikku', weak: ['Fire' as const], resistant: [], effects: [] },
      ],
    };
    const pre341Rotations = {
      ...CANONICAL_ROTATIONS,
      updatedAt: '2026-12-05',
      rotations: [
        {
          id: 'shiyu-f4-current',
          mode: 'shiyu-frontier-4' as const,
          name: 'Shiyu Defense — Frontier 4',
          version: '3.2.11',
          updatedAt: '2026-12-05',
          active: true,
          teamCount: 2 as const,
          slots: [
            { id: 'slot-1', name: 'Haytor', bossName: 'Haytor', weak: ['Ice' as const, 'Fire' as const], resistant: ['Electric' as const], effects: [] },
            { id: 'slot-2', name: 'Airspace Sentinel', bossName: 'Airspace Sentinel', weak: ['Ice' as const, 'Wind' as const], resistant: ['Ether' as const], effects: [] },
          ],
        },
        {
          id: 'shiyu-f5-current',
          mode: 'shiyu-frontier-5' as const,
          name: 'Shiyu Defense — Frontier 5',
          version: '3.2.11',
          updatedAt: '2026-12-05',
          active: true,
          teamCount: 3 as const,
          slots: [
            { id: 'slot-1', name: 'Conqueror', bossName: 'Conqueror', weak: ['Electric' as const, 'Wind' as const], resistant: ['Physical' as const], effects: [] },
            { id: 'slot-2', name: 'Miasmic - Terror Raptor', bossName: 'Miasmic - Terror Raptor', weak: ['Fire' as const, 'Electric' as const], resistant: ['Ether' as const], effects: [] },
            { id: 'slot-3', name: 'Miasmic - Thracian', bossName: 'Miasmic - Thracian', weak: ['Ether' as const, 'Wind' as const], resistant: ['Electric' as const], effects: [] },
          ],
        },
        seedDa,
        seedDaAdv,
      ],
    };
    const resDec8 = reconcileUpstreamRotations(
      pre341Rotations,
      pre341SampleBuffs,
      feedDec8,
      { date: '2026-12-08', nextVersion: '4.2.3' }
    );
    expect(resDec8.changed).toBe(false);

    // On 2026-12-11 (Friday), Shiyu Defense shifts from 3.3.3 to 3.4.1 while Deadly Assault stays untouched
    const feedDec11 = buildBuhflipRotationFeed({
      sdPayload: [{ name: 'Critical Node', versions: sdVersions }],
      daPayload: daVersions,
      buffsPayload,
      enemiesPayload,
      referenceDate: '2026-12-11',
    })!;
    const resDec11 = reconcileUpstreamRotations(
      pre341Rotations,
      pre341SampleBuffs,
      feedDec11,
      { date: '2026-12-11', nextVersion: '4.2.10' }
    );
    expect(resDec11.changed).toBe(true);
    expect(resDec11.summaryLines).toHaveLength(2);
    expect(
      resDec11.updatedCatalog.rotations.find((r) => r.mode === 'shiyu-frontier-4')?.slots.map((s) => s.name)
    ).toEqual(['Haytor', 'Lumberjack']);
    expect(
      resDec11.updatedCatalog.rotations.find((r) => r.mode === 'shiyu-frontier-5')?.slots.map((s) => s.name)
    ).toEqual(['Metamorphosed: Tepes', 'Miasma Ravager: Avarus', 'Airspace Sentinel']);
    expect(
      resDec11.updatedCatalog.rotations.find((r) => r.mode === 'deadly-assault' && r.subMode === 'trial')?.updatedAt
    ).toBe('2026-12-05');
    expect(resDec11.prBody).toContain('DEF +15%, Sharp DMG +20%. • Ignore 20% Fire RES.');

    // Re-running on 2026-12-11 once synced to 3.4.1 is idempotent (0 changes)
    const resDec11Canonical = reconcileUpstreamRotations(
      resDec11.updatedCatalog,
      CANONICAL_SAMPLE_BUFFS,
      feedDec11,
      { date: '2026-12-11', nextVersion: '4.2.10' }
    );
    expect(resDec11Canonical.changed).toBe(false);

    // Validate updated Shiyu rotation + changelog pass strict repository checks
    const tmp = createTempRepoCopy();
    fs.writeFileSync(
      path.join(tmp, 'data', 'rotations.json'),
      `${JSON.stringify(resDec11.updatedCatalog, null, 2)}\n`
    );
    const prevChangelog = JSON.parse(
      fs.readFileSync(path.join(tmp, 'data', 'changelog.json'), 'utf8')
    ) as { schemaVersion: number; latestVersion: string; entries: Array<Record<string, unknown>> };
    fs.writeFileSync(
      path.join(tmp, 'data', 'changelog.json'),
      `${JSON.stringify(
        {
          schemaVersion: 1,
          latestVersion: resDec11.changelogEntry!.version,
          entries: [resDec11.changelogEntry!, ...prevChangelog.entries],
        },
        null,
        2
      )}\n`
    );
    expect(validateRepositoryData(tmp).errors).toEqual([]);

    // On 2026-12-18, Deadly Assault transitions from 3.4.1 to 3.4.2 and resolves boss aliases to -mechanics (never -elements)
    const feedDec18 = buildBuhflipRotationFeed({
      sdPayload: [{ name: 'Critical Node', versions: sdVersions }],
      daPayload: daVersions,
      buffsPayload,
      enemiesPayload,
      referenceDate: '2026-12-18',
    })!;
    const resDec18 = reconcileUpstreamRotations(
      pre341Rotations,
      CANONICAL_SAMPLE_BUFFS,
      feedDec18,
      { date: '2026-12-18', nextVersion: '4.2.10' }
    );
    expect(resDec18.changed).toBe(true);
    const daDec18 = resDec18.updatedCatalog.rotations.find(
      (r) => r.mode === 'deadly-assault' && r.subMode === 'trial'
    )!;
    const daAdvDec18 = resDec18.updatedCatalog.rotations.find(
      (r) => r.mode === 'deadly-assault' && r.subMode === 'adversity'
    )!;
    expect(daDec18.slots.map((s) => s.name)).toEqual([
      'Newborn Chain - Nameless Kelim',
      'Ye Shiyuan the Thrall',
      'Girtablullu',
    ]);
    expect(daAdvDec18.slots.map((s) => s.name)).toEqual(['Integrated: Kusarikku']);
    expect(daDec18.slots[0]!.resistantDmgPct).toBe(40);
    expect(daDec18.slots[0]!.stunDurationSec).toBe(12);
    expect(daDec18.slots[0]!.stunDmgMultPct).toBe(125);
    expect(daDec18.slots[1]!.resistantDmgPct).toBe(40);
    expect(daDec18.slots[1]!.stunDurationSec).toBe(12);
    expect(daDec18.slots[1]!.stunDmgMultPct).toBe(200);
    expect(daDec18.slots[2]!.resistantDmgPct).toBeUndefined();
    expect(daDec18.slots[2]!.stunDurationSec).toBe(12);
    expect(daDec18.slots[2]!.stunDmgMultPct).toBe(150);
    // Knot of Rebirth normalized to Newborn Chain - Nameless Kelim and matched newborn-chain-mechanics (not newborn-chain-elements or TODO)
    expect(daDec18.slots[0]!.effects.some((e) => e.type === 'statEffect')).toBe(true);
    expect(daDec18.slots.every((s) => s.effects.every((e) => e.type !== 'elementMod'))).toBe(true);
    expect(resDec18.unrecognizedBuffs.some((u) => /Knot of Rebirth|Newborn Chain/i.test(u))).toBe(false);

    // Canonical rotations have since advanced to the 2026-12-25 Shiyu cycle, so replaying the
    // older 2026-12-18 feed against canonical data must be detected as a change (no silent no-op)
    const resDec18Canonical = reconcileUpstreamRotations(
      CANONICAL_ROTATIONS,
      CANONICAL_SAMPLE_BUFFS,
      feedDec18,
      { date: '2026-12-18', nextVersion: '4.3.6' }
    );
    expect(resDec18Canonical.changed).toBe(true);

    // Verify Adversity boss 33400 (Integrated: Stagnant Aberrant) resolves cleanly with zero TODOs
    const feed33400 = buildBuhflipRotationFeed({
      sdPayload: [],
      daPayload: {
        '3.4.3': {
          versionName: '3.4 Phase 3',
          versionTime: '01/01/2027 - 15/01/2027',
          versionDazeMult: [100, 100, 100, 100],
          versionBuffIDs: ['69000094', '69000095', '69000096'],
          versionEnemies: [
            { id: '34300', desc: 0 },
            { id: '29300', desc: 0 },
            { id: '27300', desc: 0 },
            {
              id: '33400',
              desc: 0,
              customElementMult: [1, 0.8, 0.8, 1, 1, 1],
            },
          ],
        },
      },
      buffsPayload: {
        '69000094': ['Peak', '006', '<li>Peak</li>'],
        '69000095': ['Ionization', '003', '<li>Ionization</li>'],
        '69000096': ['Flame Bloom', '003', '<li>Flame Bloom</li>'],
      },
      enemiesPayload: {
        ...enemiesPayload,
        '33400': {
          name: 'Integrated: Stagnant Aberrant',
          elementMult: [1, 1, 1, 1, 1, 1],
          baseDaze: [9905],
          stunTime: 12,
          stunMult: 125,
        },
      },
      referenceDate: '2027-01-05',
    })!;
    const res33400 = reconcileUpstreamRotations(
      { schemaVersion: 1, updatedAt: '2026-12-01', rotations: [] },
      CANONICAL_SAMPLE_BUFFS,
      feed33400,
      { date: '2027-01-05', nextVersion: '4.4.4' }
    );
    const adv33400 = res33400.updatedCatalog.rotations.find(
      (r) => r.mode === 'deadly-assault' && r.subMode === 'adversity'
    )!;
    expect(res33400.updatedCatalog.rotations.map((r) => r.id)).toEqual([
      'deadly-assault-current',
      'deadly-assault-adversity',
    ]);
    expect(adv33400.slots[0]?.weak).toEqual(['Fire', 'Electric']);
    expect(adv33400.slots[0]?.dazeBarPct).toBe(130);
    expect(adv33400.slots[0]?.stunDmgMultPct).toBe(125);
    expect(adv33400.allowDuplicateBuffOptions).toBe(true);
    expect(
      adv33400.slots[0]?.effects.every((e) => e.type === 'statEffect')
    ).toBe(true);
    expect(
      res33400.unrecognizedBuffs.some((u) => /Stagnant Aberrant/i.test(u))
    ).toBe(false);
  });

  it('computes relative dazeBarPct, disambiguates upstream enemy/desc variants, and emits TODO for unseen desc indices', () => {
    expect(computeRelativeDazeBarPct(8088)).toBe(110);
    expect(computeRelativeDazeBarPct(8952)).toBe(120);
    expect(computeRelativeDazeBarPct(6097)).toBe(80);
    expect(computeRelativeDazeBarPct(7483)).toBe(100);

    const buildFeed = (thrallDesc: number, girtId: '30300' | '31300') =>
      buildBuhflipRotationFeed({
        sdPayload: [],
        daPayload: {
          '3.4.2': {
            versionName: '3.4 Phase 2',
            versionTime: '18/12/2026 - 01/01/2027',
            versionDazeMult: [100, 100, 100],
            versionEnemies: [
              { id: '34300', desc: 0, perf: 0 },
              { id: '24300', desc: thrallDesc, perf: 0 },
              { id: girtId, desc: 0, perf: 0 },
            ],
          },
        },
        buffsPayload: {
          '24300dad': [
            '<li>Desc 0 Stun DMG Mult</li>',
            '<li>Desc 1 DEF Shred</li>',
            '<li>Desc 2 Brand New Mechanic</li>',
          ],
          '24300dap': ['<li>Perf 0 Points Rule</li>'],
        },
        enemiesPayload: {
          '34300': {
            name: 'Knot of Rebirth',
            elementMult: [1.4, 0.8, 1, 1, 1, 1],
            baseDaze: [8088],
            stunTime: 12,
            stunMult: 125,
          },
          '24300': {
            name: 'Ye Shiyuan the Thrall',
            elementMult: [0.8, 1, 1.4, 1, 0.8, 0.8],
            baseDaze: [7483],
            stunTime: 12,
            stunMult: 200,
          },
          '30300': {
            name: 'Girtablullu',
            elementMult: [1, 1, 1, 1, 1, 0.8],
            baseDaze: [8952],
            stunTime: 12,
            stunMult: 150,
          },
          '31300': {
            name: 'Girtablullu: Stagnant Aberrant',
            elementMult: [1, 1, 1, 1, 1, 1],
            baseDaze: [9905],
            stunTime: 12,
            stunMult: 125,
          },
        },
        referenceDate: '2026-12-20',
      })!;

    const baseEmptyCatalog = {
      schemaVersion: 1 as const,
      updatedAt: '2026-12-01',
      rotations: [],
    };

    // desc: 1 selects ye-shiyuan-the-thrall-mechanics-2 (DEF Shred +24%), and 30300 selects Wind-weak 120% Girtablullu
    const resVariant1 = reconcileUpstreamRotations(
      baseEmptyCatalog,
      CANONICAL_SAMPLE_BUFFS,
      buildFeed(1, '30300'),
      { date: '2026-12-20', nextVersion: '4.3.5' }
    );
    const da1 = resVariant1.updatedCatalog.rotations[0]!;
    expect(da1.slots[0]!.dazeBarPct).toBe(110);
    expect(da1.slots[1]!.dazeBarPct).toBeUndefined();
    expect(
      da1.slots[1]!.effects.some(
        (e) => e.type === 'statEffect' && e.stat === 'defShredPct' && e.amount === 24
      )
    ).toBe(true);
    expect(da1.slots[2]!.weak).toEqual(['Wind']);
    expect(da1.slots[2]!.dazeBarPct).toBe(120);
    expect(da1.slots[2]!.stunDmgMultPct).toBe(150);

    // 31300 selects Stagnant Aberrant (neutral, 130% Daze, 125% Mult)
    const resAberrant = reconcileUpstreamRotations(
      baseEmptyCatalog,
      CANONICAL_SAMPLE_BUFFS,
      buildFeed(0, '31300'),
      { date: '2026-12-20', nextVersion: '4.3.5' }
    );
    const daAb = resAberrant.updatedCatalog.rotations[0]!;
    expect(
      daAb.slots[1]!.effects.some(
        (e) => e.type === 'statEffect' && e.stat === 'defShredPct'
      )
    ).toBe(false);
    expect(daAb.slots[2]!.weak).toEqual([]);
    expect(daAb.slots[2]!.dazeBarPct).toBe(130);
    expect(daAb.slots[2]!.stunDmgMultPct).toBe(125);

    // Unseen desc: 2 emits TODO with full Mechanic + Performance text in PR body
    const resUnseen = reconcileUpstreamRotations(
      baseEmptyCatalog,
      CANONICAL_SAMPLE_BUFFS,
      buildFeed(2, '30300'),
      { date: '2026-12-20', nextVersion: '4.3.5' }
    );
    expect(
      resUnseen.unrecognizedBuffs.some(
        (u) =>
          u.includes('id=24300') &&
          u.includes('desc=2') &&
          u.includes('Desc 2 Brand New Mechanic') &&
          u.includes('Perf 0 Points Rule')
      )
    ).toBe(true);
  });
});

describe('Active S-Rank UP Banner Syncing', () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('extracts only Current Event Run banner pages from Fandom Wiki HTML and ignores empty sections', () => {
    const channelHtmlPayload = {
      parse: {
        text: {
          '*': `
            <h2><span class="mw-headline" id="Current_Event_Run">Current Event Run</span></h2>
            <div role="note" class="hatnote">Main article: <a href="/wiki/Burning_Night_Into_Day/2026-12-02" title="Burning Night Into Day">Burning Night Into Day</a></div>
            <div role="note" class="hatnote">Main article: <a href="/wiki/Final_Act%27s_Nocturne/2027-01-01" title="Final Act&#39;s Nocturne">Final Act's Nocturne</a></div>
            <h2><span class="mw-headline" id="Upcoming_Event_Run">Upcoming Event Run</span></h2>
            <div role="note" class="hatnote">Main article: <a href="/wiki/Sworn_to_Noble_Courage/2027-01-01">Sworn to Noble Courage</a></div>
            <h2><span class="mw-headline" id="Previous_Event_Run">Previous Event Run</span></h2>
            <div role="note" class="hatnote">Main article: <a href="/wiki/Older_Banner/2026-10-01">Older Banner</a></div>
          `,
        },
      },
    };

    expect(parseFandomCurrentBannerPages(channelHtmlPayload)).toEqual([
      'Burning_Night_Into_Day/2026-12-02',
      "Final_Act's_Nocturne/2027-01-01",
    ]);

    const rescreeningEmptyPayload = {
      parse: {
        text: {
          '*': '<h2><span id="Previous_Event_Run">Previous Event Run</span></h2>',
        },
      },
    };
    expect(parseFandomCurrentBannerPages(rescreeningEmptyPayload)).toEqual([]);
  });

  it('parses featured S-Rank agents from Signal Search Pool wikitext and ignores A-Ranks and placeholders', () => {
    const parseWikitextPayload = {
      parse: {
        wikitext: {
          '*': [
            '{{Signal Search Pool',
            '|agent_S_F    = Sunbringer<!-- featured -->',
            '|agent_A_F    = Luciana de Montefio;Ben Bigger',
            '|wengine_S_F  = Sig W-Engine',
            '}}',
          ].join('\n'),
        },
      },
    };
    expect(parseFandomBannerFeaturedSRanks(parseWikitextPayload)).toEqual([
      'Sunbringer',
    ]);

    const queryWikitextPayload = {
      query: {
        pages: {
          '1234': {
            revisions: [
              {
                slots: {
                  main: {
                    content: [
                      '{{Signal Search Pool',
                      '|agent_S_F = [[Hoshimi Miyabi|Hoshimi Miyabi]]; TBD; None',
                      '|agent_A_F = Anby Demara;Billy Kid',
                      '}}',
                    ].join('\n'),
                  },
                },
              },
            ],
          },
        },
      },
    };
    expect(parseFandomBannerFeaturedSRanks(queryWikitextPayload)).toEqual([
      'Hoshimi Miyabi',
    ]);

    const kafkaWikitextPayload = {
      parse: {
        wikitext: {
          '*': [
            '{{Signal Search Infobox',
            "|name     = Final Act's Nocturne 2027-01-01",
            '|time_end = 2027-01-21 14:59:59',
            '}}',
          ].join('\n'),
        },
      },
    };
    const aliceWikitextPayload = {
      parse: {
        wikitext: {
          '*': [
            '{{Signal Search Infobox',
            '|name     = Sworn to Noble Courage 2027-01-01',
            '|time_end = 2027-01-12 14:59:59',
            '}}',
          ].join('\n'),
        },
      },
    };
    expect(parseFandomBannerEndDate(kafkaWikitextPayload)).toBe('2027-01-21');
    expect(parseFandomBannerEndDate(aliceWikitextPayload)).toBe('2027-01-12');
    expect(
      parseFandomBannerEndDate('* 2027/01/01 12:00 (server time) – 2027/01/21 14:59 (server time)')
    ).toBe('2027-01-21');
    expect(parseFandomBannerEndDate('no date here')).toBeUndefined();
  });

  it('syncs onBanner only on matched S-Rank agents, clears ended banners, fails safe on empty feeds, and passes validateRepositoryData', () => {
    const emptySafe = syncBannerAgents(CANONICAL_CHARACTERS, []);
    expect(emptySafe.changed).toBe(false);
    expect(emptySafe.addedBannerCharacterIds).toEqual([]);
    expect(emptySafe.removedBannerCharacterIds).toEqual([]);
    expect(emptySafe.updatedBannerEndDateCharacterIds).toEqual([]);

    const aRankOnlySafe = syncBannerAgents(CANONICAL_CHARACTERS, [
      { name: 'Anby Demara' },
      { name: 'Unknown Banner Agent XYZ' },
    ]);
    expect(aRankOnlySafe.changed).toBe(false);
    expect(
      aRankOnlySafe.updatedCharacters.filter((c) => c.onBanner === true).map((c) => c.id)
    ).toEqual(['alice', 'sunbringer', 'robin', 'kafka']);

    const rotated = scaffoldMissingAgents(CANONICAL_CHARACTERS, [], {
      date: '2026-12-16',
      nextVersion: '4.2.10',
      bannerAgents: [
        { name: 'Sunbringer', bannerEndDate: '2027-01-28' },
        { name: 'Hoshimi Miyabi', bannerEndDate: '2027-02-10' },
        { name: 'Anby Demara', bannerEndDate: '2027-02-10' },
      ],
    });

    expect(rotated.addedBannerCharacterIds).toEqual(['miyabi']);
    expect(rotated.updatedBannerEndDateCharacterIds).toEqual(['sunbringer']);
    expect(rotated.removedBannerCharacterIds).toEqual(['alice', 'robin', 'kafka']);

    const byId = new Map(rotated.updatedCharacters.map((c) => [c.id, c]));
    expect(byId.get('sunbringer')?.onBanner).toBe(true);
    expect(byId.get('sunbringer')?.bannerEndDate).toBe('2027-01-28');
    expect(byId.get('miyabi')?.onBanner).toBe(true);
    expect(byId.get('miyabi')?.bannerEndDate).toBe('2027-02-10');
    expect(byId.get('alice')?.onBanner).toBeUndefined();
    expect(byId.get('alice')?.bannerEndDate).toBeUndefined();
    expect(byId.get('robin')?.onBanner).toBeUndefined();
    expect(byId.get('robin')?.bannerEndDate).toBeUndefined();
    expect(byId.get('kafka')?.onBanner).toBeUndefined();
    expect(byId.get('kafka')?.bannerEndDate).toBeUndefined();
    expect(byId.get('anby')?.onBanner).toBeUndefined();
    expect(rotated.prBody).toContain('Active S-Rank UP Banners Updated (`onBanner: true`)');
    expect(rotated.prBody).toContain('ends 2027-02-10');
    expect(rotated.prBody).toContain('Updated `bannerEndDate` to `2027-01-28`');
    expect(rotated.prBody).toContain(
      'Review newly featured UP / rerun S-Rank agent(s) & Signature W-Engines'
    );

    const tmp = createTempRepoCopy();
    const prevChangelog = JSON.parse(
      fs.readFileSync(path.join(tmp, 'data', 'changelog.json'), 'utf8')
    ) as { entries: unknown[] };
    fs.writeFileSync(
      path.join(tmp, 'data', 'characters.json'),
      `${JSON.stringify(rotated.updatedCharacters, null, 2)}\n`
    );
    fs.writeFileSync(
      path.join(tmp, 'data', 'changelog.json'),
      `${JSON.stringify(
        {
          schemaVersion: 1,
          latestVersion: rotated.changelogEntry!.version,
          entries: [rotated.changelogEntry!, ...prevChangelog.entries],
        },
        null,
        2
      )}\n`
    );
    expect(validateRepositoryData(tmp).errors).toEqual([]);
  });

  it('parses Threshold Simulation and Annihilation Simulacrum upstream feeds', () => {
    const buffsMap: Record<string, unknown> = {
      b1: ['Sample Buff One', 'sample-buff', '<p>Deal more DMG</p>'],
      a1: ['Banyue', 'banyue', '<p>Trial buff text</p>'],
    };
    const enemiesMap: Record<string, unknown> = {
      e1: {
        name: 'Test Boss',
        elementMult: [0.8, 1.0, 1.2, 1.0, 1.0, 1.0],
        baseDaze: [100],
        stunTime: 12,
        stunMult: 150,
      },
    };
    const tsRaw = [
      {
        versions: {
          '0.0.0': {
            versionName: 'Easy Test',
            versionTime: '2026-12-01',
            versionBuffIDs: ['b1'],
            versionEnemies: {
              nodes: [
                {
                  sides: [
                    {
                      sideElementMult: [0.8, 1, 1.2, 1, 1, 1],
                      waves: [{ enemies: [{ id: 'e1', type: 0, desc: 0 }] }],
                    },
                  ],
                },
              ],
            },
          },
        },
      },
      {
        versions: {
          '2.6.1': {
            versionName: 'Hard Test',
            versionTime: '2026-12-01',
            versionBuffIDs: ['b1'],
            versionEnemies: {
              nodes: [
                {
                  sides: [
                    {
                      sideElementMult: [1, 0.8, 1, 1, 1, 1],
                      waves: [{ enemies: [{ id: 'e1', type: 0, desc: 0 }] }],
                    },
                  ],
                },
              ],
            },
          },
        },
      },
    ];
    const tsParsed = parseBuhflipThresholdSimulation(
      tsRaw,
      buffsMap,
      enemiesMap,
      CANONICAL_SAMPLE_BUFFS.buffs,
      '2026-12-31'
    );
    expect(tsParsed.presets.map((p) => p.id)).toEqual([
      'ts-easy-node-1',
      'ts-hard-node-1',
    ]);
    expect(tsParsed.presets[0]!.slots[0]!.weak).toEqual(['Ice']);
    expect(tsParsed.presets[0]!.slots[0]!.resistant).toEqual(['Electric']);

    const asRaw = {
      '3.3.1': {
        versionName: 'AS Test',
        versionTime: '2026-12-01',
        versionAgentIDs: ['a1'],
        versionDazeMult: [100],
        versionEnemies: [{ id: 'e1', type: 0, desc: 0 }],
      },
    };
    const asParsed = parseBuhflipAnnihilationSimulacrum(
      asRaw,
      buffsMap,
      enemiesMap,
      CANONICAL_SAMPLE_BUFFS.buffs,
      CANONICAL_CHARACTERS,
      CANONICAL_ROTATIONS.rotations,
      '2026-12-31'
    );
    expect(asParsed.presets.map((p) => p.id)).toEqual([
      'as-standard',
      'as-extreme',
    ]);
    expect(asParsed.presets[1]!.allowedCharacterIds).toEqual(['banyue']);
    expect(asParsed.presets[1]!.allowAgentReuseAcrossSlots).toBe(true);
    expect(asParsed.presets[1]!.trialInvestmentMode).toBe('m0w1');
  });

  it('prunes expired limited events while keeping active events', () => {
    const stillActive = pruneExpiredLimitedEvents(CANONICAL_EVENTS, '2026-12-31');
    expect(stillActive.changed).toBe(false);
    expect(stillActive.prunedEvents).toEqual([]);
    expect(stillActive.catalog.events).toHaveLength(1);

    const expired = pruneExpiredLimitedEvents(CANONICAL_EVENTS, '2027-01-15');
    expect(expired.changed).toBe(true);
    expect(expired.prunedEvents).toHaveLength(1);
    expect(expired.prunedEvents[0]!.id).toBe(CANONICAL_EVENTS.events[0]!.id);
    expect(expired.catalog.events).toEqual([]);
  });

  it('generates strict-CSP SEO HTML pages and date-filtered sitemap.xml', () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zzz-seo-dist-'));
    tempDirs.push(distDir);
    fs.copyFileSync(
      path.resolve(process.cwd(), 'index.html'),
      path.join(distDir, 'index.html')
    );

    const activeRes = generateSeoBuildArtifacts(
      distDir,
      path.resolve(process.cwd(), 'data'),
      '2026-12-31'
    );
    expect(activeRes.routesWritten).toEqual(
      expect.arrayContaining([
        'stages/shiyu-defense/index.html',
        'stages/deadly-assault/index.html',
        'stages/threshold-simulation/index.html',
        'stages/annihilation-simulacrum/index.html',
        'stages/event/opening-act-enter-the-knight/index.html',
      ])
    );

    const daSeoHtml = fs.readFileSync(
      path.join(distDir, 'stages/deadly-assault/index.html'),
      'utf8'
    );
    expect(daSeoHtml).toContain('Trial');
    expect(daSeoHtml).toContain('Adversity');
    expect(daSeoHtml).toContain('Integrated: Stagnant Aberrant');

    const seenTitles = new Set<string>();
    const checkedFiles = [
      'stages/shiyu-defense/index.html',
      'stages/deadly-assault/index.html',
      'stages/threshold-simulation/index.html',
      'stages/annihilation-simulacrum/index.html',
      'stages/event/opening-act-enter-the-knight/index.html',
    ];
    for (const rel of checkedFiles) {
      const html = fs.readFileSync(path.join(distDir, rel), 'utf8');
      const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
      expect(titleMatch?.[1], rel).toBeTruthy();
      expect(seenTitles.has(titleMatch![1]!), rel).toBe(false);
      seenTitles.add(titleMatch![1]!);
      expect(html, rel).toMatch(/<meta name="description" content="[^"]+"/i);
      expect(html, rel).toMatch(/<link rel="canonical" href="https:\/\/zzz-team-optimizer\.web\.app\/[^"]*"/i);
      expect(html, rel).toContain('<script type="application/ld+json">');
      // Enforce zero inline executable <script> tags (strict CSP)
      const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)];
      for (const m of scripts) {
        const attrs = m[1] ?? '';
        const hasSrc = /\bsrc\s*=/i.test(attrs);
        const isJsonLd = /\btype\s*=\s*["']application\/ld\+json["']/i.test(attrs);
        expect(hasSrc || isJsonLd, `${rel}: disallowed inline script <script${attrs}>`).toBe(true);
      }
    }

    const activeSitemap = fs.readFileSync(path.join(distDir, 'sitemap.xml'), 'utf8');
    expect(activeSitemap).toContain('/stages/event/opening-act-enter-the-knight');

    // Re-generate after event end date: sitemap must omit expired event URL
    const expiredDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zzz-seo-expired-'));
    tempDirs.push(expiredDistDir);
    fs.copyFileSync(
      path.resolve(process.cwd(), 'index.html'),
      path.join(expiredDistDir, 'index.html')
    );
    const expiredRes = generateSeoBuildArtifacts(
      expiredDistDir,
      path.resolve(process.cwd(), 'data'),
      '2027-02-01'
    );
    expect(expiredRes.routesWritten).not.toContain(
      'stages/event/opening-act-enter-the-knight/index.html'
    );
    const expiredSitemap = fs.readFileSync(
      path.join(expiredDistDir, 'sitemap.xml'),
      'utf8'
    );
    expect(expiredSitemap).not.toContain('/stages/event/opening-act-enter-the-knight');
  });
});

