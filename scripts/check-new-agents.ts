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
  type InvestmentModifiers,
  type InvestmentTierModifier,
  type PotentialTierKey,
  type Specialty,
} from '../src/types';

const FANDOM_PLAYABLE_AGENTS_URL =
  'https://zenless-zone-zero.fandom.com/api.php?action=query&list=categorymembers&cmtitle=Category:Playable_Agents&cmnamespace=0&cmlimit=500&format=json';
const FANDOM_POTENTIAL_SKILLS_URL =
  'https://zenless-zone-zero.fandom.com/api.php?action=parse&page=Potential_Vision/Skills&prop=links&format=json';
const HAKUSHIN_CHARACTERS_URL = 'https://api.hakush.in/zzz/data/character.json';

function suggestNextPatchVersion(version: string): string {
  const parts = version
    .trim()
    .split('.')
    .map((p) => Number.parseInt(p, 10));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
    return `${parts[0]}.${parts[1]}.${parts[2]! + 1}`;
  }
  return `${version.trim() || '4.2'}.1`;
}

export interface UpstreamAgentRecord {
  id?: string;
  name: string;
  rank?: string;
  attribute?: string;
  specialty?: string;
  faction?: string;
  assistType?: string;
  hasAwakenedPotential?: boolean;
  awakenedPotentialName?: string;
}

export interface UpstreamPotentialRecord {
  id?: string;
  name: string;
  potentialName?: string;
  patch?: string;
}

export interface ScaffoldPotentialsResult {
  updatedPotentialCharacterIds: string[];
  updatedPotentialCharacters: Character[];
  updatedCharacters: Character[];
}

export interface ScaffoldAgentsResult {
  addedCharacters: Character[];
  updatedPotentialCharacterIds: string[];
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

function tokenizeName(value: string): string[] {
  return value
    .trim()
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

const AGENT_NAME_ALIASES: Record<string, string> = {
  alexandrinasebastiane: 'rina',
  alicethymefield: 'alice',
  anbydemara: 'anby',
  antonivanov: 'anton',
  asabaharumasa: 'harumasa',
  benbigger: 'ben',
  billykid: 'billy',
  burnicewhite: 'burnice',
  caesarking: 'caesar',
  claretflint: 'claret',
  corinwickes: 'corin',
  ellenjoe: 'ellen',
  evelynchevalier: 'evelyn',
  gracehoward: 'grace',
  hoshimimiyabi: 'miyabi',
  hugovlad: 'hugo',
  koledabelobog: 'koleda',
  komanomanato: 'manato',
  luciaelowen: 'lucia',
  lucianademontefio: 'lucy',
  nangongyu: 'nangong',
  nekomiyamana: 'nekomata',
  nicoledemara: 'nicole',
  normahollowell: 'norma',
  orphiemagnussonmagus: 'orphie-and-magus',
  orphieandmagus: 'orphie-and-magus',
  phoenixreffaella: 'phoenix',
  piperwheel: 'piper',
  pulchrafellini: 'pulchra',
  remielledan: 'remielle',
  roxyifritapryce: 'roxy',
  sethlowell: 'seth',
  severianlowell: 'severian',
  sigriddelazur: 'sigrid',
  soldier0anby: 'soldier-0-anby',
  starlightbillykid: 'starlight-billy',
  starlightknightbilly: 'starlight-billy',
  tsukishiroyanagi: 'yanagi',
  ukinamiyuzuha: 'yuzuha',
  velinaairgid: 'velina',
  vivianbanshee: 'vivian',
  vonlycaon: 'lycaon',
  yidharimurphy: 'yidhari',
};

const VARIANT_GUARD_TOKENS = ['soldier', 'starlight'] as const;

export function matchExistingCharacter(
  record: { id?: string; name: string },
  existingCharacters: readonly Character[]
): Character | null {
  if (typeof record.id === 'string' && record.id.trim().length > 0) {
    const rawId = record.id.trim();
    const kebabId = toKebabCase(rawId);
    const byId = existingCharacters.find(
      (char) => char.id === rawId || char.id === kebabId
    );
    if (byId) return byId;
  }

  const nameKey = normalizeNameKey(record.name ?? '');
  if (!nameKey) return null;

  const byExactNameOrId = existingCharacters.find(
    (char) =>
      normalizeNameKey(char.name) === nameKey ||
      normalizeNameKey(char.id) === nameKey
  );
  if (byExactNameOrId) return byExactNameOrId;

  const aliasTargetId = AGENT_NAME_ALIASES[nameKey];
  if (aliasTargetId) {
    const byAlias = existingCharacters.find((char) => char.id === aliasTargetId);
    if (byAlias) return byAlias;
  }

  const recordTokens = tokenizeName(record.name ?? '');
  if (recordTokens.length === 0) return null;
  const recordTokenSet = new Set(recordTokens);

  let bestScore = 0;
  let bestMatches: Character[] = [];

  for (const char of existingCharacters) {
    const charTokens = tokenizeName(char.name);
    if (charTokens.length < 2) continue;

    const charTokenSet = new Set(charTokens);
    let variantMismatch = false;
    for (const guardToken of VARIANT_GUARD_TOKENS) {
      if (recordTokenSet.has(guardToken) && !charTokenSet.has(guardToken)) {
        variantMismatch = true;
        break;
      }
    }
    if (variantMismatch) continue;

    if (!charTokens.every((token) => recordTokenSet.has(token))) {
      continue;
    }

    const score = charTokens.length;
    if (score > bestScore) {
      bestScore = score;
      bestMatches = [char];
    } else if (score === bestScore) {
      bestMatches.push(char);
    }
  }

  return bestMatches.length === 1 ? bestMatches[0]! : null;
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

function hasCompletePotentials(character: Character): boolean {
  const potentials = character.investmentModifiers?.potentials;
  if (!potentials) return false;
  for (let tier = 1 as PotentialTierKey; tier <= 6; tier = (tier + 1) as PotentialTierKey) {
    if (potentials[tier] === undefined) {
      return false;
    }
  }
  return true;
}

function createPotentialPlaceholders(): Partial<
  Record<PotentialTierKey, InvestmentTierModifier>
> {
  const out: Partial<Record<PotentialTierKey, InvestmentTierModifier>> = {};
  for (let tier = 1 as PotentialTierKey; tier <= 6; tier = (tier + 1) as PotentialTierKey) {
    out[tier] = {
      summary: `TODO: Fill in P${tier} Awakened Potential effect (P6 = 0.00 canonical baseline; author positive Tier 1 effects with zero tagsToAdd)`,
      effects: [
        {
          type: 'flat',
          value: 0,
          label: `TODO P${tier} Awakened Potential placeholder`,
        },
      ],
    };
  }
  return out;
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
    investmentModifiers: {
      sigWEngineName: 'TODO Signature W-Engine',
      sigWEngine: {
        summary:
          'TODO: Fill in Signature W-Engine effect vs Standard S-Rank/A-Rank W0 baseline',
        effects: [],
      },
    },
  };

  return formatCharacterKeyOrder(stub);
}

export function scaffoldMissingPotentials(
  existingCharacters: readonly Character[],
  upstreamPotentials: readonly UpstreamPotentialRecord[]
): ScaffoldPotentialsResult {
  const updatedCharacters = existingCharacters.map((c) => formatCharacterKeyOrder(c));
  const indexById = new Map<string, number>();
  updatedCharacters.forEach((char, idx) => indexById.set(char.id, idx));

  const processedIds = new Set<string>();
  const updatedPotentialCharacterIds: string[] = [];
  const updatedPotentialCharacters: Character[] = [];

  for (const record of upstreamPotentials) {
    if (!record || typeof record.name !== 'string') continue;
    const cleanName = record.name.trim();
    if (!cleanName || /\(TBD\)$/i.test(cleanName)) continue;

    const matched = matchExistingCharacter(
      { id: record.id, name: cleanName },
      updatedCharacters
    );
    if (!matched) continue;
    if (processedIds.has(matched.id)) continue;
    processedIds.add(matched.id);

    if (hasCompletePotentials(matched)) continue;

    const prevModifiers: InvestmentModifiers = matched.investmentModifiers ?? {};
    const nextModifiers: InvestmentModifiers = {
      ...prevModifiers,
      potentials: createPotentialPlaceholders(),
    };
    const updatedChar = formatCharacterKeyOrder({
      ...matched,
      investmentModifiers: nextModifiers,
    });

    const targetIndex = indexById.get(matched.id);
    if (targetIndex !== undefined) {
      updatedCharacters[targetIndex] = updatedChar;
      updatedPotentialCharacterIds.push(updatedChar.id);
      updatedPotentialCharacters.push(updatedChar);
    }
  }

  return {
    updatedPotentialCharacterIds,
    updatedPotentialCharacters,
    updatedCharacters,
  };
}

export function scaffoldMissingAgents(
  existingCharacters: readonly Character[],
  upstreamAgents: readonly UpstreamAgentRecord[],
  options: {
    date?: string;
    nextVersion?: string;
    upstreamPotentials?: readonly UpstreamPotentialRecord[];
  } = {}
): ScaffoldAgentsResult {
  const today = options.date ?? new Date().toISOString().slice(0, 10);
  const nextVersion = options.nextVersion ?? '4.2.1';
  const usedIds = new Set(existingCharacters.map((c) => c.id));
  const existingNames = new Set(existingCharacters.map((c) => normalizeNameKey(c.name)));
  const workingRoster = [...existingCharacters];

  const addedCharacters: Character[] = [];
  for (const record of upstreamAgents) {
    if (!record || typeof record.name !== 'string') continue;
    const cleanName = record.name.trim();
    if (!cleanName || /\(TBD\)$/i.test(cleanName)) continue;

    const candidateId = toKebabCase(record.id ?? cleanName);
    const candidateNameKey = normalizeNameKey(cleanName);
    if (
      usedIds.has(candidateId) ||
      existingNames.has(candidateNameKey) ||
      matchExistingCharacter(record, workingRoster) !== null
    ) {
      continue;
    }

    const stub = createAgentStub(record, usedIds);
    existingNames.add(candidateNameKey);
    addedCharacters.push(stub);
    workingRoster.push(stub);
  }

  const combinedPotentials: UpstreamPotentialRecord[] = [
    ...(options.upstreamPotentials ?? []),
    ...upstreamAgents
      .filter(
        (record) =>
          record &&
          typeof record.name === 'string' &&
          record.hasAwakenedPotential === true
      )
      .map((record) => ({
        id: record.id,
        name: record.name,
        potentialName: record.awakenedPotentialName,
      })),
  ];

  const potentialResult = scaffoldMissingPotentials(
    [...existingCharacters, ...addedCharacters],
    combinedPotentials
  );
  const updatedById = new Map(
    potentialResult.updatedCharacters.map((c) => [c.id, c])
  );
  const finalAddedCharacters = addedCharacters.map(
    (c) => updatedById.get(c.id) ?? c
  );
  const finalUpdatedCharacters = potentialResult.updatedCharacters;

  if (
    finalAddedCharacters.length === 0 &&
    potentialResult.updatedPotentialCharacterIds.length === 0
  ) {
    return {
      addedCharacters: [],
      updatedPotentialCharacterIds: [],
      updatedCharacters: [...existingCharacters],
      changelogEntry: null,
      prBody: `## Automated New Agent & Awakened Potential Check (${today})\n\nNo missing agents or Awakened Potentials detected.`,
    };
  }

  const potentialRecordMetaByCharId = new Map<string, UpstreamPotentialRecord>();
  for (const rec of combinedPotentials) {
    if (!rec || typeof rec.name !== 'string') continue;
    const matched = matchExistingCharacter(
      rec,
      potentialResult.updatedPotentialCharacters
    );
    if (matched && !potentialRecordMetaByCharId.has(matched.id)) {
      potentialRecordMetaByCharId.set(matched.id, rec);
    }
  }

  const addedIds = finalAddedCharacters.map((c) => c.id);
  const addedNames = finalAddedCharacters.map((c) => c.name);
  const potentialIds = potentialResult.updatedPotentialCharacterIds;
  const potentialNames = potentialResult.updatedPotentialCharacters.map((c) => c.name);

  const summaryParts: string[] = [];
  if (finalAddedCharacters.length > 0) {
    summaryParts.push(`Draft stub(s) for newly detected agent(s): ${addedNames.join(', ')}`);
  }
  if (potentialIds.length > 0) {
    summaryParts.push(
      `Awakened Potential (P1–P6) placeholder(s) for: ${potentialNames.join(', ')}`
    );
  }

  const affectedCharacterIds = Array.from(new Set([...addedIds, ...potentialIds]));
  const details = [
    ...finalAddedCharacters.map(
      (c) =>
        `Scaffolded unreleased ${c.rank}-Rank ${c.attribute} ${c.specialty} stub for ${c.name} (${c.id}).`
    ),
    ...potentialResult.updatedPotentialCharacters.map(
      (c) =>
        `Scaffolded neutral P1–P6 Awakened Potential TODO placeholders for ${c.name} (${c.id}).`
    ),
  ];

  const changelogEntry: ChangelogEntry = {
    version: nextVersion,
    date: today,
    categories: ['characters'],
    summary: `${summaryParts.join('; ')}.`,
    details,
    affectedCharacterIds,
  };

  const prSections: string[] = [
    `## Automated New Agent & Awakened Potential Draft (${today})`,
    '',
  ];

  if (finalAddedCharacters.length > 0) {
    prSections.push('### Newly Scaffolded Agents (`released: false`)');
    for (const c of finalAddedCharacters) {
      prSections.push(
        `- **${c.name}** (\`${c.id}\`) — ${c.rank}-Rank · ${c.attribute} · ${c.specialty} (${c.faction})`
      );
    }
    prSections.push('');
  }

  if (potentialResult.updatedPotentialCharacters.length > 0) {
    prSections.push('### Newly Detected Awakened Potentials (`P1–P6` Placeholders)');
    for (const c of potentialResult.updatedPotentialCharacters) {
      const meta = potentialRecordMetaByCharId.get(c.id);
      const metaSuffix = [
        meta?.potentialName ? meta.potentialName : null,
        meta?.patch ? `v${meta.patch.replace(/^v/i, '')}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      prSections.push(
        `- **${c.name}** (\`${c.id}\`)${metaSuffix ? ` — ${metaSuffix}` : ''}`
      );
    }
    prSections.push('');
  }

  prSections.push('### Maintainer Review Checklist (follow `.agents/skills/zzz-web-optimizer/SKILL.md`)');
  if (finalAddedCharacters.length > 0) {
    prSections.push(
      '- [ ] Replace `TODO` fields on new agent stub(s): `coreStat`, `attackType`, `faction`, `additionalAbility`, `extraSynergy`, and `tags`.'
    );
    prSections.push(
      '- [ ] Calibrate subjective combat weights (`baseStrength` in `0.25` steps, `fieldTime <= 2.0`, `stunBuildup`, `stunExtension`, `anomalyBuildup`, `damageBreakdown`, `focus`, `benefits`).'
    );
    prSections.push(
      '- [ ] Author team buffs using **Tier 1 Structured `EffectBlock`s** (`statEffect`, `elementMod`, `flat`) with literal in-game numbers rather than pre-multiplied decimals.'
    );
    prSections.push(
      '- [ ] Populate Mindscape (`M1–M6`) & Signature W-Engine (`investmentModifiers`, calibrating `W1` against Standard S-Rank/A-Rank `W0` baselines).'
    );
  }
  if (potentialResult.updatedPotentialCharacters.length > 0) {
    prSections.push(
      '- [ ] Update canonical kit stats/weights on Awakened Potential agent(s) to reflect the post-Potential (`P6 = 0.00` baseline) state.'
    );
    prSections.push(
      '- [ ] Replace `TODO` `P1–P6` placeholders with positive monotonic Tier 1 `EffectBlock`s (`zero tagsToAdd`), keeping `P0 < P1 < ... < P6`.'
    );
    prSections.push(
      '- [ ] Update canonical snapshot assertions in `src/data/__tests__/canonicalData.test.ts` (character/Potential agent counts & `LATEST_DATA_VERSION`).'
    );
  } else {
    prSections.push(
      '- [ ] Update canonical snapshot assertions in `src/data/__tests__/canonicalData.test.ts` if character count or `LATEST_DATA_VERSION` changed.'
    );
  }
  prSections.push(
    '- [ ] Confirm `npm run validate:data && npm run typecheck && npm run test:run && npm run build` pass before marking PR ready for review.'
  );

  return {
    addedCharacters: finalAddedCharacters,
    updatedPotentialCharacterIds: potentialIds,
    updatedCharacters: finalUpdatedCharacters,
    changelogEntry,
    prBody: prSections.join('\n'),
  };
}

export function parseFandomPlayableAgents(payload: unknown): UpstreamAgentRecord[] {
  if (!payload || typeof payload !== 'object') return [];
  const query = (payload as { query?: unknown }).query;
  if (!query || typeof query !== 'object') return [];
  const members = (query as { categorymembers?: unknown }).categorymembers;
  if (!Array.isArray(members)) return [];

  const records: UpstreamAgentRecord[] = [];
  const seen = new Set<string>();

  for (const item of members) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as { ns?: unknown; title?: unknown };
    if (entry.ns !== 0 || typeof entry.title !== 'string') continue;
    const cleanTitle = entry.title.trim();
    if (!cleanTitle || /^List of /i.test(cleanTitle) || /\(TBD\)$/i.test(cleanTitle)) {
      continue;
    }
    const key = normalizeNameKey(cleanTitle);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    records.push({ name: cleanTitle });
  }

  return records;
}

export function parseFandomPotentialLinks(payload: unknown): UpstreamPotentialRecord[] {
  if (!payload || typeof payload !== 'object') return [];
  const parseObj = (payload as { parse?: unknown }).parse;
  if (!parseObj || typeof parseObj !== 'object') return [];
  const links = (parseObj as { links?: unknown }).links;
  if (!Array.isArray(links)) return [];

  const records: UpstreamPotentialRecord[] = [];
  const seen = new Set<string>();

  for (const link of links) {
    if (!link || typeof link !== 'object') continue;
    const entry = link as { ns?: unknown; '*'?: unknown; title?: unknown };
    if (entry.ns !== 6) continue;
    const rawTarget =
      typeof entry['*'] === 'string'
        ? entry['*']
        : typeof entry.title === 'string'
          ? entry.title
          : '';
    const match = /^File:Agent (.+) Icon\.png$/i.exec(rawTarget.trim());
    if (!match?.[1]) continue;
    const cleanName = match[1].trim();
    const key = normalizeNameKey(cleanName);
    if (!cleanName || !key || seen.has(key)) continue;
    seen.add(key);
    records.push({ name: cleanName });
  }

  return records;
}

function parseHakushInCharacterMap(
  payload: Record<string, unknown>
): UpstreamAgentRecord[] {
  const records: UpstreamAgentRecord[] = [];
  for (const value of Object.values(payload)) {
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
      hasAwakenedPotential:
        typeof entry.hasAwakenedPotential === 'boolean'
          ? entry.hasAwakenedPotential
          : undefined,
      awakenedPotentialName:
        typeof entry.awakenedPotentialName === 'string'
          ? entry.awakenedPotentialName
          : undefined,
    });
  }
  return records;
}

function parseConfiguredAgentPayload(payload: unknown): UpstreamAgentRecord[] | null {
  if (Array.isArray(payload)) {
    return payload as UpstreamAgentRecord[];
  }
  if (payload && typeof payload === 'object') {
    const wrapped = (payload as { agents?: unknown }).agents;
    if (Array.isArray(wrapped)) {
      return wrapped as UpstreamAgentRecord[];
    }
    return parseHakushInCharacterMap(payload as Record<string, unknown>);
  }
  return null;
}

export async function fetchUpstreamAgentRecords(): Promise<UpstreamAgentRecord[] | null> {
  const customFeedUrl = process.env.ZZZ_AGENT_FEED_URL?.trim();
  if (customFeedUrl) {
    try {
      const response = await fetch(customFeedUrl, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        console.log(
          `[check-new-agents] Custom ZZZ_AGENT_FEED_URL returned HTTP ${response.status}; exiting gracefully.`
        );
        return null;
      }
      const payload = (await response.json()) as unknown;
      const parsed = parseConfiguredAgentPayload(payload);
      if (parsed) return parsed;
      console.log(
        '[check-new-agents] Unrecognized ZZZ_AGENT_FEED_URL payload structure; exiting gracefully.'
      );
      return null;
    } catch (err) {
      console.log(
        `[check-new-agents] Could not fetch ZZZ_AGENT_FEED_URL (${err instanceof Error ? err.message : String(err)}); exiting gracefully.`
      );
      return null;
    }
  }

  try {
    const response = await fetch(HAKUSHIN_CHARACTERS_URL, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) {
      const payload = (await response.json()) as unknown;
      const parsed = parseConfiguredAgentPayload(payload);
      if (parsed && parsed.length > 0) {
        return parsed;
      }
    } else {
      console.log(
        `[check-new-agents] Hakush.in endpoint returned HTTP ${response.status}; falling back to ZZZ Fandom Wiki API.`
      );
    }
  } catch (err) {
    console.log(
      `[check-new-agents] Hakush.in unreachable (${err instanceof Error ? err.message : String(err)}); falling back to ZZZ Fandom Wiki API.`
    );
  }

  try {
    const response = await fetch(FANDOM_PLAYABLE_AGENTS_URL, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'zzz-team-optimizer-bot/1.0',
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.log(
        `[check-new-agents] ZZZ Fandom Wiki playable agents API returned HTTP ${response.status}; exiting gracefully.`
      );
      return null;
    }
    const payload = (await response.json()) as unknown;
    const wikiRecords = parseFandomPlayableAgents(payload);
    if (wikiRecords.length === 0) {
      console.log(
        '[check-new-agents] Unrecognized or empty ZZZ Fandom Wiki playable agents payload; exiting gracefully.'
      );
      return null;
    }
    return wikiRecords;
  } catch (err) {
    console.log(
      `[check-new-agents] Could not fetch ZZZ Fandom Wiki playable agents (${err instanceof Error ? err.message : String(err)}); exiting gracefully.`
    );
    return null;
  }
}

export async function fetchUpstreamPotentialRecords(): Promise<
  UpstreamPotentialRecord[]
> {
  const customFeedUrl = process.env.ZZZ_POTENTIAL_FEED_URL?.trim();
  const targetUrl = customFeedUrl || FANDOM_POTENTIAL_SKILLS_URL;

  try {
    const response = await fetch(targetUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'zzz-team-optimizer-bot/1.0',
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.log(
        `[check-new-agents] Potential feed returned HTTP ${response.status}; skipping Awakened Potential check cleanly.`
      );
      return [];
    }
    const payload = (await response.json()) as unknown;

    if (customFeedUrl) {
      if (Array.isArray(payload)) {
        return payload as UpstreamPotentialRecord[];
      }
      if (
        payload &&
        typeof payload === 'object' &&
        Array.isArray((payload as { potentials?: unknown }).potentials)
      ) {
        return (payload as { potentials: UpstreamPotentialRecord[] }).potentials;
      }
      console.log(
        '[check-new-agents] Unrecognized ZZZ_POTENTIAL_FEED_URL payload structure; skipping Awakened Potential check cleanly.'
      );
      return [];
    }

    const parsed = parseFandomPotentialLinks(payload);
    if (parsed.length === 0) {
      console.log(
        '[check-new-agents] No Awakened Potential icon links parsed from ZZZ Fandom Wiki.'
      );
    }
    return parsed;
  } catch (err) {
    console.log(
      `[check-new-agents] Could not fetch Awakened Potential feed (${err instanceof Error ? err.message : String(err)}); skipping gracefully.`
    );
    return [];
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

  let upstreamAgents: UpstreamAgentRecord[] = [];
  let upstreamPotentials: UpstreamPotentialRecord[] = [];

  if (fixturePath) {
    const rawFixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as unknown;
    if (Array.isArray(rawFixture)) {
      upstreamAgents = rawFixture as UpstreamAgentRecord[];
    } else if (rawFixture && typeof rawFixture === 'object') {
      const obj = rawFixture as {
        agents?: UpstreamAgentRecord[];
        potentials?: UpstreamPotentialRecord[];
      };
      upstreamAgents = Array.isArray(obj.agents) ? obj.agents : [];
      upstreamPotentials = Array.isArray(obj.potentials) ? obj.potentials : [];
    }
  } else {
    const [fetchedAgents, fetchedPotentials] = await Promise.all([
      fetchUpstreamAgentRecords(),
      fetchUpstreamPotentialRecords(),
    ]);
    upstreamAgents = fetchedAgents ?? [];
    upstreamPotentials = fetchedPotentials;
  }

  if (upstreamAgents.length === 0 && upstreamPotentials.length === 0) {
    console.log(
      '[check-new-agents] No upstream agent or Awakened Potential records available.'
    );
    return;
  }

  const nextVersion = suggestNextPatchVersion(currentChangelog.latestVersion);
  const result = scaffoldMissingAgents(existingCharacters, upstreamAgents, {
    nextVersion,
    upstreamPotentials,
  });

  if (
    result.addedCharacters.length === 0 &&
    result.updatedPotentialCharacterIds.length === 0
  ) {
    console.log(
      '[check-new-agents] All upstream agents and Awakened Potentials are already tracked in data/characters.json.'
    );
    return;
  }

  if (result.addedCharacters.length > 0) {
    console.log(
      `[check-new-agents] Scaffolded ${result.addedCharacters.length} new agent stub(s): ${result.addedCharacters.map((c) => c.id).join(', ')}`
    );
  }
  if (result.updatedPotentialCharacterIds.length > 0) {
    console.log(
      `[check-new-agents] Scaffolded P1-P6 Awakened Potential placeholders for ${result.updatedPotentialCharacterIds.length} agent(s): ${result.updatedPotentialCharacterIds.join(', ')}`
    );
  }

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
