import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CANONICAL_CHARACTERS,
  CANONICAL_ROTATIONS,
  CANONICAL_SAMPLE_BUFFS,
} from '@/data';
import { validateCharacterSchema } from '@/schema';
import {
  matchExistingCharacter,
  parseFandomPlayableAgents,
  parseFandomPotentialLinks,
  scaffoldMissingAgents,
  scaffoldMissingPotentials,
} from '../../../scripts/check-new-agents';
import { reconcileUpstreamRotations } from '../../../scripts/check-rotations';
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
      nextVersion: '4.2.3',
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
    expect(agentRes.updatedPotentialCharacterIds).toEqual([]);
    expect(agentRes.changelogEntry).toBeNull();
  });
});
