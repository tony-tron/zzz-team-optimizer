import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { formatCharacterKeyOrder } from '../src/schema';
import {
  ATTRIBUTES,
  SPECIALTIES,
  type Attribute,
  type ChangelogCatalog,
  type ChangelogEntry,
  type Character,
  type Specialty,
} from '../src/types';

function suggestNextPatchVersion(version: string): string {
  const parts = version
    .trim()
    .split('.')
    .map((p) => Number.parseInt(p, 10));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
    return `${parts[0]}.${parts[1]}.${parts[2]! + 1}`;
  }
  return `${version.trim() || '4.1'}.1`;
}

export interface UpstreamAgentRecord {
  id?: string;
  name: string;
  rank?: string;
  attribute?: string;
  specialty?: string;
  faction?: string;
  assistType?: string;
}

export interface ScaffoldAgentsResult {
  addedCharacters: Character[];
  updatedCharacters: Character[];
  changelogEntry: ChangelogEntry | null;
  prBody: string;
}

function toKebabCase(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeNameKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function mapAttribute(raw?: string): Attribute {
  if (!raw) return 'Physical';
  const match = ATTRIBUTES.find(
    (attr) => attr.toLowerCase() === raw.trim().toLowerCase()
  );
  return match ?? 'Physical';
}

function mapSpecialty(raw?: string): Specialty {
  if (!raw) return 'Attack';
  const match = SPECIALTIES.find(
    (spec) => spec.toLowerCase() === raw.trim().toLowerCase()
  );
  return match ?? 'Attack';
}

function createAgentStub(record: UpstreamAgentRecord, usedIds: Set<string>): Character {
  let baseId = toKebabCase(record.id ?? record.name) || 'new-agent';
  if (usedIds.has(baseId)) {
    let suffix = 2;
    while (usedIds.has(`${baseId}-${suffix}`)) suffix++;
    baseId = `${baseId}-${suffix}`;
  }
  usedIds.add(baseId);

  const rank = record.rank?.trim().toUpperCase() === 'A' ? 'A' : 'S';
  const attribute = mapAttribute(record.attribute);
  const specialty = mapSpecialty(record.specialty);
  const assistType =
    record.assistType?.trim().toLowerCase() === 'evasive'
      ? 'Evasive'
      : 'Defensive';

  const stub: Character = {
    id: baseId,
    name: record.name.trim(),
    released: false,
    rank,
    specialty,
    attribute,
    coreStat: 'TODO',
    attackType: 'Slash',
    faction: record.faction?.trim() || 'TODO Faction',
    assistType,
    additionalAbility: {
      any: [
        { field: 'attribute', value: attribute },
        { field: 'specialty', value: specialty },
      ],
    },
    baseStrength: 3,
    tags: [],
    synergyBonus: [],
    teamSynergy: [],
    fieldTime: 1,
    stunBuildup: 0,
    stunExtension: 0,
    anomalyBuildup: 0,
    damageBreakdown: {
      basicAttack: 1,
      dashAttack: 0,
      dodgeCounter: 0,
      assistFollowup: 0,
      specialAttack: 0,
      exSpecialAttack: 0,
      chainAttack: 0,
      ultimate: 0,
      anomalyDamage: 0,
      otherDamage: 0,
    },
    focus: {
      shield: 0,
      healing: 0,
      quickAssist: 0,
      chain: 0,
      chainEnablement: 0,
      aftershock: 0,
      exSpecial: 0,
      ultimate: 0,
      ultimateEnablement: 0,
      critRate: 0,
      etherVeil: 0,
      abloom: 0,
      teamSheerForce: 0,
      gashBuildup: 0,
    },
    benefits: {
      hp: 0,
      atk: 0,
      def: 0,
      resShred: 0,
      defShred: 0,
      impact: 0,
      critRate: 0,
      critDamage: 0,
      energyRegen: 0,
      sharpnessRegen: 0,
      damageBonus: 0,
    },
  };

  return formatCharacterKeyOrder(stub);
}

export function scaffoldMissingAgents(
  existingCharacters: readonly Character[],
  upstreamAgents: readonly UpstreamAgentRecord[],
  options: { date?: string; nextVersion?: string } = {}
): ScaffoldAgentsResult {
  const today = options.date ?? new Date().toISOString().slice(0, 10);
  const nextVersion = options.nextVersion ?? '4.1.1';
  const usedIds = new Set(existingCharacters.map((c) => c.id));
  const existingNames = new Set(existingCharacters.map((c) => normalizeNameKey(c.name)));

  const addedCharacters: Character[] = [];
  for (const record of upstreamAgents) {
    if (!record || typeof record.name !== 'string') continue;
    const cleanName = record.name.trim();
    if (!cleanName || /\(TBD\)$/i.test(cleanName)) continue;

    const candidateId = toKebabCase(record.id ?? cleanName);
    const candidateNameKey = normalizeNameKey(cleanName);
    if (usedIds.has(candidateId) || existingNames.has(candidateNameKey)) {
      continue;
    }

    const stub = createAgentStub(record, usedIds);
    existingNames.add(candidateNameKey);
    addedCharacters.push(stub);
  }

  if (addedCharacters.length === 0) {
    return {
      addedCharacters: [],
      updatedCharacters: [...existingCharacters],
      changelogEntry: null,
      prBody: `## Automated New Agent Check (${today})\n\nNo missing agents detected.`,
    };
  }

  const updatedCharacters = [...existingCharacters, ...addedCharacters];
  const addedIds = addedCharacters.map((c) => c.id);
  const addedNames = addedCharacters.map((c) => c.name);

  const changelogEntry: ChangelogEntry = {
    version: nextVersion,
    date: today,
    categories: ['characters'],
    summary: `Draft stub(s) for newly detected agent(s): ${addedNames.join(', ')}.`,
    details: addedCharacters.map(
      (c) => `Scaffolded unreleased ${c.rank}-Rank ${c.attribute} ${c.specialty} stub for ${c.name} (${c.id}).`
    ),
    affectedCharacterIds: addedIds,
  };

  const prBody = [
    `## Automated New/Upcoming Agent Draft (${today})`,
    '',
    '### Newly Scaffolded Agents (`released: false`)',
    ...addedCharacters.map(
      (c) =>
        `- **${c.name}** (\`${c.id}\`) — ${c.rank}-Rank · ${c.attribute} · ${c.specialty} (${c.faction})`
    ),
    '',
    '### Maintainer Review Checklist (follow `.agents/skills/zzz-web-optimizer/SKILL.md`)',
    '- [ ] Replace `TODO` fields: `coreStat`, `attackType`, `faction`, `additionalAbility`, `extraSynergy`, and `tags`.',
    '- [ ] Calibrate subjective combat weights (`baseStrength` in `0.25` steps, `fieldTime <= 2.0`, `stunBuildup`, `stunExtension`, `anomalyBuildup`, `damageBreakdown`, `focus`, `benefits`).',
    '- [ ] Author team buffs using **Tier 1 Structured `EffectBlock`s** (`statEffect`, `elementMod`, `flat`) with literal in-game numbers rather than pre-multiplied decimals.',
    '- [ ] Populate Mindscape (`M1–M6`) & Signature W-Engine (`investmentModifiers`) if leaked/official kit numbers are finalized.',
    '- [ ] Confirm `npm run validate:data && npm run test:run` pass before merging.',
  ].join('\n');

  return {
    addedCharacters,
    updatedCharacters,
    changelogEntry,
    prBody,
  };
}

async function fetchUpstreamAgentRecords(): Promise<UpstreamAgentRecord[] | null> {
  const feedUrl =
    process.env.ZZZ_AGENT_FEED_URL?.trim() ||
    'https://api.hakush.in/zzz/data/character.json';

  try {
    const response = await fetch(feedUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.log(
        `[check-new-agents] Upstream endpoint returned HTTP ${response.status}; exiting gracefully.`
      );
      return null;
    }

    const payload = (await response.json()) as unknown;
    if (Array.isArray(payload)) {
      return payload as UpstreamAgentRecord[];
    }

    if (payload && typeof payload === 'object') {
      const records: UpstreamAgentRecord[] = [];
      for (const value of Object.values(payload as Record<string, unknown>)) {
        if (!value || typeof value !== 'object') continue;
        const entry = value as Record<string, unknown>;
        const name =
          typeof entry.EN === 'string'
            ? entry.EN
            : typeof entry.name === 'string'
              ? entry.name
              : typeof entry.code === 'string'
                ? entry.code
                : '';
        if (!name || name.toLowerCase().includes('placeholder')) continue;
        records.push({
          id: typeof entry.id === 'string' ? entry.id : undefined,
          name,
          rank:
            entry.rank === 4 || entry.rarity === 'S'
              ? 'S'
              : entry.rank === 3 || entry.rarity === 'A'
                ? 'A'
                : typeof entry.rank === 'string'
                  ? entry.rank
                  : undefined,
          attribute:
            typeof entry.element === 'string'
              ? entry.element
              : typeof entry.attribute === 'string'
                ? entry.attribute
                : undefined,
          specialty:
            typeof entry.type === 'string'
              ? entry.type
              : typeof entry.specialty === 'string'
                ? entry.specialty
                : undefined,
          faction: typeof entry.camp === 'string' ? entry.camp : undefined,
        });
      }
      return records;
    }

    console.log(
      '[check-new-agents] Unrecognized upstream payload structure; exiting gracefully.'
    );
    return null;
  } catch (err) {
    console.log(
      `[check-new-agents] Could not fetch upstream agent index (${err instanceof Error ? err.message : String(err)}); exiting gracefully.`
    );
    return null;
  }
}

async function runCli(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const rootIdx = args.indexOf('--root');
  const rootDir =
    rootIdx !== -1 && args[rootIdx + 1]
      ? path.resolve(args[rootIdx + 1]!)
      : process.cwd();
  const fixtureIdx = args.indexOf('--fixture');
  const fixturePath =
    fixtureIdx !== -1 && args[fixtureIdx + 1]
      ? path.resolve(args[fixtureIdx + 1]!)
      : null;
  const prBodyIdx = args.indexOf('--pr-body-out');
  const prBodyOut =
    prBodyIdx !== -1 && args[prBodyIdx + 1]
      ? path.resolve(args[prBodyIdx + 1]!)
      : null;

  const charactersPath = path.join(rootDir, 'data', 'characters.json');
  const changelogPath = path.join(rootDir, 'data', 'changelog.json');

  const existingCharacters = JSON.parse(
    fs.readFileSync(charactersPath, 'utf8')
  ) as Character[];
  const currentChangelog = JSON.parse(
    fs.readFileSync(changelogPath, 'utf8')
  ) as ChangelogCatalog;

  let upstreamRecords: UpstreamAgentRecord[] | null = null;
  if (fixturePath) {
    const rawFixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as unknown;
    upstreamRecords = Array.isArray(rawFixture)
      ? (rawFixture as UpstreamAgentRecord[])
      : ((rawFixture as { agents?: UpstreamAgentRecord[] }).agents ?? []);
  } else {
    upstreamRecords = await fetchUpstreamAgentRecords();
  }

  if (!upstreamRecords || upstreamRecords.length === 0) {
    console.log('[check-new-agents] No upstream agent updates applied.');
    return;
  }

  const nextVersion = suggestNextPatchVersion(currentChangelog.latestVersion);
  const result = scaffoldMissingAgents(existingCharacters, upstreamRecords, {
    nextVersion,
  });

  if (result.addedCharacters.length === 0) {
    console.log('[check-new-agents] All upstream agents are already tracked in data/characters.json.');
    return;
  }

  console.log(
    `[check-new-agents] Scaffolded ${result.addedCharacters.length} new agent stub(s): ${result.addedCharacters.map((c) => c.id).join(', ')}`
  );

  if (prBodyOut) {
    fs.mkdirSync(path.dirname(prBodyOut), { recursive: true });
    fs.writeFileSync(prBodyOut, result.prBody, 'utf8');
  }

  if (dryRun) {
    console.log('[check-new-agents] --dry-run enabled; skipping disk writes.');
    return;
  }

  fs.writeFileSync(
    charactersPath,
    `${JSON.stringify(result.updatedCharacters, null, 2)}\n`,
    'utf8'
  );
  if (result.changelogEntry) {
    const nextChangelog: ChangelogCatalog = {
      schemaVersion: 1,
      latestVersion: result.changelogEntry.version,
      entries: [result.changelogEntry, ...currentChangelog.entries],
    };
    fs.writeFileSync(
      changelogPath,
      `${JSON.stringify(nextChangelog, null, 2)}\n`,
      'utf8'
    );
  }
  console.log('[check-new-agents] Updated data/characters.json and data/changelog.json.');
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  void runCli();
}
