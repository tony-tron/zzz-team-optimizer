import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { formatCharacterKeyOrder } from '../src/schema';
import {
  ATTRIBUTES,
  SPECIALTIES,
  type AnomalySubtype,
  type Attribute,
  type ChangelogCatalog,
  type ChangelogEntry,
  type Character,
  type InvestmentModifiers,
  type InvestmentTierModifier,
  type PotentialTierKey,
  type Specialty,
} from '../src/types';

const ENKA_AVATARS_URL =
  'https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/zzz/avatars.json';
const ENKA_LOCS_URL =
  'https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/zzz/locs.json';
const ENKA_WEAPONS_URL =
  'https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/zzz/weapons.json';
const FANDOM_PLAYABLE_AGENTS_URL =
  'https://zenless-zone-zero.fandom.com/api.php?action=query&list=categorymembers&cmtitle=Category:Playable_Agents&cmnamespace=0&cmlimit=500&format=json';
const FANDOM_POTENTIAL_SKILLS_URL =
  'https://zenless-zone-zero.fandom.com/api.php?action=parse&page=Potential_Vision/Skills&prop=links&format=json';
const FANDOM_EXCLUSIVE_CHANNEL_URL =
  'https://zenless-zone-zero.fandom.com/api.php?action=parse&page=Exclusive_Channel&prop=text&format=json';
const FANDOM_RESCREENING_URL =
  'https://zenless-zone-zero.fandom.com/api.php?action=parse&page=Exclusive_Rescreening&prop=text&format=json';

function buildFandomWikitextUrl(pageTitle: string): string {
  return `https://zenless-zone-zero.fandom.com/api.php?action=parse&page=${encodeURIComponent(pageTitle)}&prop=wikitext&format=json`;
}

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
  sigWEngineName?: string;
  released?: boolean;
  anomalySubtype?: AnomalySubtype;
  hasAwakenedPotential?: boolean;
  awakenedPotentialName?: string;
}

export interface UpstreamPotentialRecord {
  id?: string;
  name: string;
  potentialName?: string;
  patch?: string;
}

export interface UpstreamAgentSources {
  agents: UpstreamAgentRecord[];
  releasedAgents: Array<{ id?: string; name: string }>;
}

export interface ScaffoldPotentialsResult {
  updatedPotentialCharacterIds: string[];
  updatedPotentialCharacters: Character[];
  updatedCharacters: Character[];
}

export interface PromoteReleasedResult {
  promotedCharacterIds: string[];
  promotedCharacters: Character[];
  updatedCharacters: Character[];
}

export interface UpstreamBannerAgentRecord {
  id?: string;
  name: string;
  bannerEndDate?: string;
  endDate?: string;
}

export interface SyncBannerResult {
  changed: boolean;
  addedBannerCharacterIds: string[];
  removedBannerCharacterIds: string[];
  updatedBannerEndDateCharacterIds: string[];
  updatedCharacters: Character[];
}

export interface ScaffoldAgentsResult {
  addedCharacters: Character[];
  promotedCharacterIds: string[];
  addedBannerCharacterIds: string[];
  removedBannerCharacterIds: string[];
  updatedBannerEndDateCharacterIds: string[];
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
  jane: 'jane-doe',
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
  const normalized = raw.trim().toLowerCase();
  switch (normalized) {
    case 'elec':
    case 'electric':
      return 'Electric';
    case 'physics':
    case 'physical':
    case 'zhenzhenassault':
      return 'Physical';
    case 'fire':
    case 'genesisflare':
      return 'Fire';
    case 'ice':
    case 'firefrost':
      return 'Ice';
    case 'ether':
    case 'auricether':
      return 'Ether';
    case 'wind':
      return 'Wind';
    case 'lumen':
    case 'lumiflux':
      return 'Lumiflux';
    default: {
      const match = ATTRIBUTES.find(
        (attr) => attr.toLowerCase() === normalized
      );
      return match ?? 'Physical';
    }
  }
}

function extractEnkaAnomalySubtype(
  elementTypes: readonly string[]
): AnomalySubtype | undefined {
  for (const elem of elementTypes) {
    switch (elem.trim().toLowerCase()) {
      case 'firefrost':
        return 'frost';
      case 'auricether':
        return 'auricInk';
      case 'zhenzhenassault':
        return 'honedEdge';
      case 'genesisflare':
        return 'genesisFlare';
      default:
        break;
    }
  }
  return undefined;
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
    ...(record.anomalySubtype
      ? { traits: { anomalySubtype: record.anomalySubtype } }
      : {}),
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
      sigWEngineName:
        record.sigWEngineName?.trim() || 'TODO Signature W-Engine',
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

export function promoteReleasedAgents(
  existingCharacters: readonly Character[],
  releasedAgents: readonly { id?: string; name: string }[]
): PromoteReleasedResult {
  const updatedCharacters = existingCharacters.map((c) => formatCharacterKeyOrder(c));
  const indexById = new Map<string, number>();
  updatedCharacters.forEach((char, idx) => indexById.set(char.id, idx));

  const processedIds = new Set<string>();
  const promotedCharacterIds: string[] = [];
  const promotedCharacters: Character[] = [];

  for (const record of releasedAgents) {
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

    if (matched.released !== false) continue;

    const updatedChar = formatCharacterKeyOrder({
      ...matched,
      released: true,
    });
    const targetIndex = indexById.get(matched.id);
    if (targetIndex !== undefined) {
      updatedCharacters[targetIndex] = updatedChar;
      promotedCharacterIds.push(updatedChar.id);
      promotedCharacters.push(updatedChar);
    }
  }

  return {
    promotedCharacterIds,
    promotedCharacters,
    updatedCharacters,
  };
}

const BANNER_ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function normalizeBannerEndDate(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return BANNER_ISO_DATE_RE.test(trimmed) ? trimmed : undefined;
}

export function syncBannerAgents(
  existingCharacters: readonly Character[],
  bannerAgents: readonly UpstreamBannerAgentRecord[]
): SyncBannerResult {
  if (!Array.isArray(bannerAgents) || bannerAgents.length === 0) {
    return {
      changed: false,
      addedBannerCharacterIds: [],
      removedBannerCharacterIds: [],
      updatedBannerEndDateCharacterIds: [],
      updatedCharacters: [...existingCharacters],
    };
  }

  const activeBannerEndDates = new Map<string, string | undefined>();
  for (const record of bannerAgents) {
    if (!record || typeof record.name !== 'string') continue;
    const cleanName = record.name.trim();
    if (!cleanName || /\(TBD\)$/i.test(cleanName)) continue;

    const matched = matchExistingCharacter(
      { id: record.id, name: cleanName },
      existingCharacters
    );
    if (!matched || matched.rank !== 'S') continue;

    const incomingEndDate =
      normalizeBannerEndDate(record.bannerEndDate) ??
      normalizeBannerEndDate(record.endDate);
    if (!activeBannerEndDates.has(matched.id)) {
      activeBannerEndDates.set(matched.id, incomingEndDate);
    } else if (incomingEndDate) {
      const prevEndDate = activeBannerEndDates.get(matched.id);
      if (!prevEndDate || incomingEndDate > prevEndDate) {
        activeBannerEndDates.set(matched.id, incomingEndDate);
      }
    }
  }

  // Fail-safe: never clear existing onBanner flags if none of the upstream entries matched.
  if (activeBannerEndDates.size === 0) {
    return {
      changed: false,
      addedBannerCharacterIds: [],
      removedBannerCharacterIds: [],
      updatedBannerEndDateCharacterIds: [],
      updatedCharacters: [...existingCharacters],
    };
  }

  const addedBannerCharacterIds: string[] = [];
  const removedBannerCharacterIds: string[] = [];
  const updatedBannerEndDateCharacterIds: string[] = [];
  const updatedCharacters: Character[] = existingCharacters.map((char) => {
    if (activeBannerEndDates.has(char.id)) {
      const nextEndDate = activeBannerEndDates.get(char.id);
      const { bannerEndDate: prevEndDate, ...rest } = char;
      const normalizedPrevEndDate = prevEndDate ?? undefined;
      if (char.onBanner !== true) {
        addedBannerCharacterIds.push(char.id);
      } else if (normalizedPrevEndDate !== nextEndDate) {
        updatedBannerEndDateCharacterIds.push(char.id);
      }
      return formatCharacterKeyOrder({
        ...rest,
        onBanner: true,
        ...(nextEndDate ? { bannerEndDate: nextEndDate } : {}),
      } as Character);
    }

    if (char.onBanner !== undefined || char.bannerEndDate !== undefined) {
      if (char.onBanner === true) {
        removedBannerCharacterIds.push(char.id);
      }
      const {
        onBanner: _omittedOnBanner,
        bannerEndDate: _omittedBannerEndDate,
        ...rest
      } = char;
      return formatCharacterKeyOrder(rest as Character);
    }

    return formatCharacterKeyOrder(char);
  });

  const changed =
    addedBannerCharacterIds.length > 0 ||
    removedBannerCharacterIds.length > 0 ||
    updatedBannerEndDateCharacterIds.length > 0;

  return {
    changed,
    addedBannerCharacterIds,
    removedBannerCharacterIds,
    updatedBannerEndDateCharacterIds,
    updatedCharacters: changed ? updatedCharacters : [...existingCharacters],
  };
}

export function scaffoldMissingAgents(
  existingCharacters: readonly Character[],
  upstreamAgents: readonly UpstreamAgentRecord[],
  options: {
    date?: string;
    nextVersion?: string;
    upstreamPotentials?: readonly UpstreamPotentialRecord[];
    releasedAgents?: readonly { id?: string; name: string }[];
    bannerAgents?: readonly UpstreamBannerAgentRecord[];
  } = {}
): ScaffoldAgentsResult {
  const today = options.date ?? new Date().toISOString().slice(0, 10);
  const nextVersion = options.nextVersion ?? '4.2.1';

  const combinedReleasedAgents: Array<{ id?: string; name: string }> = [
    ...(options.releasedAgents ?? []),
    ...upstreamAgents
      .filter(
        (record) =>
          record &&
          typeof record.name === 'string' &&
          record.released === true
      )
      .map((record) => ({ id: record.id, name: record.name })),
  ];

  // Promote only already-tracked unreleased characters; never promote freshly scaffolded stubs in the same run.
  const promotionResult = promoteReleasedAgents(
    existingCharacters,
    combinedReleasedAgents
  );
  const promotedExistingCharacters = promotionResult.updatedCharacters;

  const usedIds = new Set(promotedExistingCharacters.map((c) => c.id));
  const existingNames = new Set(
    promotedExistingCharacters.map((c) => normalizeNameKey(c.name))
  );
  const workingRoster = [...promotedExistingCharacters];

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
    [...promotedExistingCharacters, ...addedCharacters],
    combinedPotentials
  );
  const bannerResult = syncBannerAgents(
    potentialResult.updatedCharacters,
    options.bannerAgents ?? []
  );

  const finalUpdatedCharacters = bannerResult.updatedCharacters;
  const updatedById = new Map(
    finalUpdatedCharacters.map((c) => [c.id, c])
  );
  const finalAddedCharacters = addedCharacters.map(
    (c) => updatedById.get(c.id) ?? c
  );
  const finalPromotedCharacters = promotionResult.promotedCharacters.map(
    (c) => updatedById.get(c.id) ?? c
  );
  const finalPotentialCharacters = potentialResult.updatedPotentialCharacters.map(
    (c) => updatedById.get(c.id) ?? c
  );

  if (
    finalAddedCharacters.length === 0 &&
    promotionResult.promotedCharacterIds.length === 0 &&
    potentialResult.updatedPotentialCharacterIds.length === 0 &&
    !bannerResult.changed
  ) {
    return {
      addedCharacters: [],
      promotedCharacterIds: [],
      addedBannerCharacterIds: [],
      removedBannerCharacterIds: [],
      updatedBannerEndDateCharacterIds: [],
      updatedPotentialCharacterIds: [],
      updatedCharacters: [...existingCharacters],
      changelogEntry: null,
      prBody: `## Automated New Agent & Awakened Potential Check (${today})\n\nNo missing agents, banner changes, or Awakened Potentials detected.`,
    };
  }

  const potentialRecordMetaByCharId = new Map<string, UpstreamPotentialRecord>();
  for (const rec of combinedPotentials) {
    if (!rec || typeof rec.name !== 'string') continue;
    const matched = matchExistingCharacter(rec, finalPotentialCharacters);
    if (matched && !potentialRecordMetaByCharId.has(matched.id)) {
      potentialRecordMetaByCharId.set(matched.id, rec);
    }
  }

  const addedIds = finalAddedCharacters.map((c) => c.id);
  const addedNames = finalAddedCharacters.map((c) => c.name);
  const promotedIds = promotionResult.promotedCharacterIds;
  const promotedNames = finalPromotedCharacters.map((c) => c.name);
  const addedBannerIds = bannerResult.addedBannerCharacterIds;
  const removedBannerIds = bannerResult.removedBannerCharacterIds;
  const updatedBannerEndDateIds = bannerResult.updatedBannerEndDateCharacterIds;
  const addedBannerCharacters = addedBannerIds
    .map((id) => updatedById.get(id))
    .filter((c): c is Character => Boolean(c));
  const removedBannerCharacters = removedBannerIds
    .map((id) => updatedById.get(id))
    .filter((c): c is Character => Boolean(c));
  const updatedBannerEndDateCharacters = updatedBannerEndDateIds
    .map((id) => updatedById.get(id))
    .filter((c): c is Character => Boolean(c));
  const potentialIds = potentialResult.updatedPotentialCharacterIds;
  const potentialNames = finalPotentialCharacters.map((c) => c.name);

  const summaryParts: string[] = [];
  if (finalAddedCharacters.length > 0) {
    summaryParts.push(`Draft stub(s) for newly detected agent(s): ${addedNames.join(', ')}`);
  }
  if (finalPromotedCharacters.length > 0) {
    summaryParts.push(
      `Promoted newly released agent(s) to released: ${promotedNames.join(', ')}`
    );
  }
  if (bannerResult.changed) {
    const activeBannerNames = finalUpdatedCharacters
      .filter((c) => c.rank === 'S' && c.onBanner === true)
      .map((c) => c.name);
    summaryParts.push(
      `Synced active S-Rank UP banners (${activeBannerNames.join(', ') || 'updated'})`
    );
  }
  if (potentialIds.length > 0) {
    summaryParts.push(
      `Awakened Potential (P1–P6) placeholder(s) for: ${potentialNames.join(', ')}`
    );
  }

  const affectedCharacterIds = Array.from(
    new Set([
      ...addedIds,
      ...promotedIds,
      ...addedBannerIds,
      ...removedBannerIds,
      ...updatedBannerEndDateIds,
      ...potentialIds,
    ])
  );
  const details = [
    ...finalAddedCharacters.map(
      (c) =>
        `Scaffolded unreleased ${c.rank}-Rank ${c.attribute} ${c.specialty} stub for ${c.name} (${c.id}).`
    ),
    ...finalPromotedCharacters.map(
      (c) =>
        `Promoted ${c.name} (${c.id}) from unreleased (released: false) to released (released: true).`
    ),
    ...addedBannerCharacters.map((c) => {
      const endSuffix = c.bannerEndDate ? ` (ends ${c.bannerEndDate})` : '';
      return `Marked ${c.name} (${c.id}) as onBanner: true${endSuffix} (active UP banner).`;
    }),
    ...updatedBannerEndDateCharacters.map((c) =>
      c.bannerEndDate
        ? `Updated bannerEndDate for ${c.name} (${c.id}) to ${c.bannerEndDate}.`
        : `Cleared bannerEndDate for ${c.name} (${c.id}).`
    ),
    ...removedBannerCharacters.map(
      (c) => `Cleared onBanner flag from ${c.name} (${c.id}) (banner ended).`
    ),
    ...finalPotentialCharacters.map(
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
      const sigName = c.investmentModifiers?.sigWEngineName;
      const sigSuffix =
        sigName && sigName !== 'TODO Signature W-Engine'
          ? ` · Sig W-Engine: ${sigName}`
          : '';
      prSections.push(
        `- **${c.name}** (\`${c.id}\`) — ${c.rank}-Rank · ${c.attribute} · ${c.specialty} (${c.faction})${sigSuffix}`
      );
    }
    prSections.push('');
  }

  if (finalPromotedCharacters.length > 0) {
    prSections.push('### Promoted to Released (`released: true`)');
    for (const c of finalPromotedCharacters) {
      const todoWarn =
        c.coreStat === 'TODO'
          ? ' — needs kit calibration (`coreStat: "TODO"`)'
          : '';
      prSections.push(
        `- **${c.name}** (\`${c.id}\`) — ${c.rank}-Rank · ${c.attribute} · ${c.specialty}${todoWarn}`
      );
    }
    prSections.push('');
  }

  if (bannerResult.changed) {
    prSections.push('### Active S-Rank UP Banners Updated (`onBanner: true`)');
    for (const c of addedBannerCharacters) {
      const sigName = c.investmentModifiers?.sigWEngineName;
      const sigSuffix =
        sigName && sigName !== 'TODO Signature W-Engine'
          ? ` · Sig W-Engine: ${sigName}`
          : '';
      const endSuffix = c.bannerEndDate ? ` (ends ${c.bannerEndDate})` : '';
      prSections.push(
        `- **${c.name}** (\`${c.id}\`) — Added \`onBanner: true\`${endSuffix}${sigSuffix}`
      );
    }
    for (const c of updatedBannerEndDateCharacters) {
      prSections.push(
        c.bannerEndDate
          ? `- **${c.name}** (\`${c.id}\`) — Updated \`bannerEndDate\` to \`${c.bannerEndDate}\``
          : `- **${c.name}** (\`${c.id}\`) — Cleared \`bannerEndDate\``
      );
    }
    for (const c of removedBannerCharacters) {
      prSections.push(
        `- **${c.name}** (\`${c.id}\`) — Cleared \`onBanner\` (banner ended)`
      );
    }
    prSections.push('');
  }

  if (finalPotentialCharacters.length > 0) {
    prSections.push('### Newly Detected Awakened Potentials (`P1–P6` Placeholders)');
    for (const c of finalPotentialCharacters) {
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
  if (finalPromotedCharacters.some((c) => c.coreStat === 'TODO')) {
    prSections.push(
      '- [ ] **Finish kit calibration for newly promoted agent(s)** still marked `coreStat: "TODO"` before merging into the live released roster.'
    );
  }
  if (finalPromotedCharacters.length > 0) {
    prSections.push(
      '- [ ] Verify newly promoted agent(s) are live in-game and confirm kit stats/weights reflect final release numbers.'
    );
  }
  if (addedBannerCharacters.length > 0) {
    prSections.push(
      '- [ ] **Review newly featured UP / rerun S-Rank agent(s) & Signature W-Engines** for kit/meta calibration accuracy before merging.'
    );
  }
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
  if (finalPotentialCharacters.length > 0) {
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
    promotedCharacterIds: promotedIds,
    addedBannerCharacterIds: addedBannerIds,
    removedBannerCharacterIds: removedBannerIds,
    updatedBannerEndDateCharacterIds: updatedBannerEndDateIds,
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

const BASE_ENKA_ELEMENTS = new Set([
  'elec',
  'physics',
  'fire',
  'ice',
  'ether',
  'wind',
  'lumen',
]);

export function parseEnkaAvatars(
  avatarsPayload: unknown,
  locsPayload: unknown,
  weaponsPayload?: unknown
): UpstreamAgentRecord[] {
  if (
    !avatarsPayload ||
    typeof avatarsPayload !== 'object' ||
    Array.isArray(avatarsPayload)
  ) {
    return [];
  }

  const enLocsRaw =
    locsPayload && typeof locsPayload === 'object'
      ? (locsPayload as { en?: unknown }).en
      : undefined;
  const enLocs =
    enLocsRaw && typeof enLocsRaw === 'object' && !Array.isArray(enLocsRaw)
      ? (enLocsRaw as Record<string, unknown>)
      : {};
  const weaponsMap =
    weaponsPayload &&
    typeof weaponsPayload === 'object' &&
    !Array.isArray(weaponsPayload)
      ? (weaponsPayload as Record<string, unknown>)
      : undefined;

  const sortedEntries = Object.entries(
    avatarsPayload as Record<string, unknown>
  ).sort(([keyA], [keyB]) => {
    const numA = Number(keyA);
    const numB = Number(keyB);
    if (Number.isFinite(numA) && Number.isFinite(numB)) {
      return numA - numB;
    }
    return keyA.localeCompare(keyB);
  });

  const records: UpstreamAgentRecord[] = [];
  for (const [, rawEntry] of sortedEntries) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const entry = rawEntry as Record<string, unknown>;
    const rawNameKey = typeof entry.Name === 'string' ? entry.Name : '';
    const localized =
      rawNameKey && typeof enLocs[rawNameKey] === 'string'
        ? (enLocs[rawNameKey] as string)
        : rawNameKey;
    const name = localized.trim();

    if (
      !name ||
      /^Avatar_/i.test(name) ||
      name.toLowerCase().includes('placeholder') ||
      /\(TBD\)$/i.test(name)
    ) {
      continue;
    }

    const rank =
      entry.Rarity === 4 || entry.Rarity === 'S'
        ? 'S'
        : entry.Rarity === 3 || entry.Rarity === 'A'
          ? 'A'
          : undefined;

    const elementTypes = Array.isArray(entry.ElementTypes)
      ? entry.ElementTypes.filter((e): e is string => typeof e === 'string')
      : [];
    const primaryElement =
      elementTypes.find((e) =>
        BASE_ENKA_ELEMENTS.has(e.trim().toLowerCase())
      ) ?? elementTypes[0];
    const anomalySubtype = extractEnkaAnomalySubtype(elementTypes);

    const specialty =
      typeof entry.ProfessionType === 'string'
        ? entry.ProfessionType
        : undefined;

    let sigWEngineName: string | undefined;
    if (entry.WeaponId != null && weaponsMap) {
      const weaponRaw = weaponsMap[String(entry.WeaponId)];
      if (weaponRaw && typeof weaponRaw === 'object') {
        const itemNameKey = (weaponRaw as { ItemName?: unknown }).ItemName;
        if (typeof itemNameKey === 'string') {
          const localizedWeapon = enLocs[itemNameKey];
          if (
            typeof localizedWeapon === 'string' &&
            localizedWeapon.trim().length > 0 &&
            !/^Item_/i.test(localizedWeapon.trim())
          ) {
            sigWEngineName = localizedWeapon.trim();
          }
        }
      }
    }

    records.push({
      name,
      rank,
      attribute: primaryElement,
      specialty,
      ...(sigWEngineName ? { sigWEngineName } : {}),
      ...(anomalySubtype ? { anomalySubtype } : {}),
    });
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
      sigWEngineName:
        typeof entry.sigWEngineName === 'string'
          ? entry.sigWEngineName
          : undefined,
      released:
        typeof entry.released === 'boolean' ? entry.released : undefined,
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

function canonicalAgentDedupKey(name: string): string {
  const key = normalizeNameKey(name);
  return AGENT_NAME_ALIASES[key] ?? toKebabCase(name);
}

function mergeAgentRecords(
  enkaRecords: readonly UpstreamAgentRecord[],
  fandomRecords: readonly UpstreamAgentRecord[]
): UpstreamAgentRecord[] {
  const merged: UpstreamAgentRecord[] = [...enkaRecords];
  const seen = new Set<string>(
    enkaRecords.map((r) => canonicalAgentDedupKey(r.name))
  );
  for (const wikiRecord of fandomRecords) {
    const dedupKey = canonicalAgentDedupKey(wikiRecord.name);
    if (!dedupKey || seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    merged.push(wikiRecord);
  }
  return merged;
}

async function fetchJsonOptional(
  url: string,
  headers: Record<string, string> = { Accept: 'application/json' }
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  try {
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}` };
    }
    return { ok: true, data: (await response.json()) as unknown };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function fetchUpstreamAgentSources(): Promise<UpstreamAgentSources | null> {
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
      if (parsed) {
        const extraReleased =
          payload &&
          typeof payload === 'object' &&
          !Array.isArray(payload) &&
          Array.isArray((payload as { releasedAgents?: unknown }).releasedAgents)
            ? ((payload as { releasedAgents: Array<{ id?: string; name: string }> })
                .releasedAgents)
            : [];
        return {
          agents: parsed,
          releasedAgents: [
            ...extraReleased,
            ...parsed
              .filter((r) => r.released === true)
              .map((r) => ({ id: r.id, name: r.name })),
          ],
        };
      }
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

  const [avatarsRes, locsRes, weaponsRes, fandomRes] = await Promise.all([
    fetchJsonOptional(ENKA_AVATARS_URL),
    fetchJsonOptional(ENKA_LOCS_URL),
    fetchJsonOptional(ENKA_WEAPONS_URL),
    fetchJsonOptional(FANDOM_PLAYABLE_AGENTS_URL, {
      Accept: 'application/json',
      'User-Agent': 'zzz-team-optimizer-bot/1.0',
    }),
  ]);

  let enkaRecords: UpstreamAgentRecord[] = [];
  if (avatarsRes.ok && locsRes.ok) {
    enkaRecords = parseEnkaAvatars(
      avatarsRes.data,
      locsRes.data,
      weaponsRes.ok ? weaponsRes.data : undefined
    );
    if (enkaRecords.length === 0) {
      console.log(
        '[check-new-agents] EnkaNetwork returned empty avatars payload; falling back to ZZZ Fandom Wiki API.'
      );
    }
  } else {
    const errReason = !avatarsRes.ok
      ? avatarsRes.error
      : !locsRes.ok
        ? locsRes.error
        : 'unknown';
    console.log(
      `[check-new-agents] EnkaNetwork unreachable (${errReason}); falling back to ZZZ Fandom Wiki API.`
    );
  }

  let fandomRecords: UpstreamAgentRecord[] = [];
  if (fandomRes.ok) {
    fandomRecords = parseFandomPlayableAgents(fandomRes.data);
  } else {
    console.log(
      `[check-new-agents] ZZZ Fandom Wiki playable agents unavailable (${fandomRes.error}).`
    );
  }

  if (enkaRecords.length === 0 && fandomRecords.length === 0) {
    console.log(
      '[check-new-agents] Both EnkaNetwork and ZZZ Fandom Wiki playable agents APIs failed or returned empty; exiting gracefully.'
    );
    return null;
  }

  return {
    agents: mergeAgentRecords(enkaRecords, fandomRecords),
    releasedAgents: fandomRecords.map((r) => ({ name: r.name })),
  };
}

export async function fetchUpstreamAgentRecords(): Promise<UpstreamAgentRecord[] | null> {
  const sources = await fetchUpstreamAgentSources();
  return sources ? sources.agents : null;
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

export function parseFandomCurrentBannerPages(htmlPayload: unknown): string[] {
  let html = '';
  if (typeof htmlPayload === 'string') {
    html = htmlPayload;
  } else if (htmlPayload && typeof htmlPayload === 'object') {
    const obj = htmlPayload as {
      html?: unknown;
      parse?: { text?: unknown };
    };
    if (typeof obj.parse?.text === 'string') {
      html = obj.parse.text;
    } else if (
      obj.parse?.text &&
      typeof obj.parse.text === 'object' &&
      typeof (obj.parse.text as Record<string, unknown>)['*'] === 'string'
    ) {
      html = (obj.parse.text as Record<string, string>)['*']!;
    } else if (typeof obj.html === 'string') {
      html = obj.html;
    }
  }

  if (!html) {
    return [];
  }

  const currentMatch = /Current Event Run/i.exec(html);
  if (!currentMatch) {
    return [];
  }

  const afterCurrent = html.slice(currentMatch.index + currentMatch[0].length);
  const boundaryOffsets = [
    afterCurrent.search(/Upcoming Event Run/i),
    afterCurrent.search(/Previous Event Run/i),
    afterCurrent.search(/<h2\b/i),
  ].filter((offset) => offset >= 0);

  const sectionHtml =
    boundaryOffsets.length > 0
      ? afterCurrent.slice(0, Math.min(...boundaryOffsets))
      : afterCurrent;

  const pages: string[] = [];
  const seen = new Set<string>();
  const linkPattern = /Main article:\s*<a[^>]*href=["']\/wiki\/([^"'#?]+)["']/gi;

  for (const match of sectionHtml.matchAll(linkPattern)) {
    const rawSlug = match[1]?.trim();
    if (!rawSlug) {
      continue;
    }
    let decoded = rawSlug;
    try {
      decoded = decodeURIComponent(rawSlug);
    } catch {
      decoded = rawSlug;
    }
    const cleanTitle = decoded.trim();
    if (cleanTitle && !seen.has(cleanTitle)) {
      seen.add(cleanTitle);
      pages.push(cleanTitle);
    }
  }

  return pages;
}

function extractFandomWikitext(wikitextPayload: unknown): string {
  let wikitext = '';
  if (typeof wikitextPayload === 'string') {
    wikitext = wikitextPayload;
  } else if (wikitextPayload && typeof wikitextPayload === 'object') {
    const obj = wikitextPayload as {
      wikitext?: unknown;
      parse?: { wikitext?: unknown };
      query?: { pages?: unknown };
    };
    if (typeof obj.parse?.wikitext === 'string') {
      wikitext = obj.parse.wikitext;
    } else if (
      obj.parse?.wikitext &&
      typeof obj.parse.wikitext === 'object' &&
      typeof (obj.parse.wikitext as Record<string, unknown>)['*'] === 'string'
    ) {
      wikitext = (obj.parse.wikitext as Record<string, string>)['*']!;
    } else if (typeof obj.wikitext === 'string') {
      wikitext = obj.wikitext;
    } else if (obj.query?.pages) {
      const pageList = Array.isArray(obj.query.pages)
        ? obj.query.pages
        : Object.values(obj.query.pages as Record<string, unknown>);
      const firstPage = pageList[0] as
        | {
            revisions?: Array<{
              '*'?: string;
              content?: string;
              slots?: { main?: { content?: string; '*'?: string } };
            }>;
          }
        | undefined;
      const rev = firstPage?.revisions?.[0];
      wikitext =
        rev?.slots?.main?.content ??
        rev?.slots?.main?.['*'] ??
        rev?.content ??
        rev?.['*'] ??
        '';
    }
  }
  return wikitext;
}

function stripFandomMarkup(wikitext: string): string {
  return wikitext
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^/]*\/>/gi, '');
}

export function parseFandomBannerEndDate(wikitextPayload: unknown): string | undefined {
  const wikitext = extractFandomWikitext(wikitextPayload);
  if (!wikitext) {
    return undefined;
  }

  const stripped = stripFandomMarkup(wikitext);
  const timeEndMatch = /\|\s*time_end\s*=\s*(\d{4}-\d{2}-\d{2})/i.exec(stripped);
  if (timeEndMatch?.[1]) {
    return timeEndMatch[1];
  }

  const durationMatch = /[–-]\s*(\d{4})\/(\d{2})\/(\d{2})/.exec(stripped);
  if (durationMatch?.[1] && durationMatch[2] && durationMatch[3]) {
    return `${durationMatch[1]}-${durationMatch[2]}-${durationMatch[3]}`;
  }

  return undefined;
}

export function parseFandomBannerFeaturedSRanks(wikitextPayload: unknown): string[] {
  const wikitext = extractFandomWikitext(wikitextPayload);
  if (!wikitext) {
    return [];
  }

  const stripped = stripFandomMarkup(wikitext);

  const names: string[] = [];
  const seen = new Set<string>();
  const sRankPattern = /\|\s*agent_S_F\s*=\s*((?:(?:\[\[[^\]]*\]\])|[^\n|\r])*)/gi;

  for (const match of stripped.matchAll(sRankPattern)) {
    const rawValue = match[1]?.trim();
    if (!rawValue) {
      continue;
    }
    for (const part of rawValue.split(/[;,]/)) {
      const cleaned = part
        .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1')
        .replace(/^'+|'+$/g, '')
        .trim();
      if (
        !cleaned ||
        /^(?:none|n\/a|tbd|unknown|-+)$/i.test(cleaned) ||
        cleaned.startsWith('{') ||
        cleaned.startsWith('}')
      ) {
        continue;
      }
      const key = normalizeNameKey(cleaned);
      if (key && !seen.has(key)) {
        seen.add(key);
        names.push(cleaned);
      }
    }
  }

  return names;
}

export async function fetchUpstreamBannerAgents(): Promise<
  UpstreamBannerAgentRecord[]
> {
  const customFeedUrl = process.env.ZZZ_BANNER_FEED_URL?.trim();
  const headers = {
    Accept: 'application/json',
    'User-Agent': 'zzz-team-optimizer-bot/1.0',
  };

  if (customFeedUrl) {
    const res = await fetchJsonOptional(customFeedUrl, headers);
    if (!res.ok) {
      console.log(
        `[check-new-agents] Custom banner feed unavailable (${res.error}); skipping banner sync cleanly.`
      );
      return [];
    }

    const payload = res.data;
    const rawEntries = Array.isArray(payload)
      ? payload
      : payload &&
          typeof payload === 'object' &&
          Array.isArray((payload as { bannerAgents?: unknown }).bannerAgents)
        ? (payload as { bannerAgents: unknown[] }).bannerAgents
        : payload &&
            typeof payload === 'object' &&
            Array.isArray((payload as { agents?: unknown }).agents)
          ? (payload as { agents: unknown[] }).agents
          : null;

    if (!rawEntries) {
      console.log(
        '[check-new-agents] Unrecognized ZZZ_BANNER_FEED_URL payload structure; skipping banner sync cleanly.'
      );
      return [];
    }

    const parsed: UpstreamBannerAgentRecord[] = [];
    for (const entry of rawEntries) {
      if (typeof entry === 'string' && entry.trim()) {
        parsed.push({ name: entry.trim() });
      } else if (entry && typeof entry === 'object') {
        const obj = entry as {
          id?: unknown;
          name?: unknown;
          bannerEndDate?: unknown;
          endDate?: unknown;
        };
        const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : undefined;
        const name =
          typeof obj.name === 'string' && obj.name.trim()
            ? obj.name.trim()
            : id ?? '';
        const bannerEndDate =
          normalizeBannerEndDate(obj.bannerEndDate) ??
          normalizeBannerEndDate(obj.endDate);
        if (name) {
          parsed.push({
            ...(id ? { id } : {}),
            name,
            ...(bannerEndDate ? { bannerEndDate } : {}),
          });
        }
      }
    }
    return parsed;
  }

  const [exclusiveRes, rescreeningRes] = await Promise.all([
    fetchJsonOptional(FANDOM_EXCLUSIVE_CHANNEL_URL, headers),
    fetchJsonOptional(FANDOM_RESCREENING_URL, headers),
  ]);

  if (!exclusiveRes.ok && !rescreeningRes.ok) {
    console.log(
      `[check-new-agents] ZZZ Fandom Wiki banner pages unavailable (Exclusive: ${exclusiveRes.error}; Rescreening: ${rescreeningRes.error}); skipping banner sync cleanly.`
    );
    return [];
  }

  const pageTitles: string[] = [];
  const seenPages = new Set<string>();
  for (const res of [exclusiveRes, rescreeningRes]) {
    if (!res.ok) {
      continue;
    }
    for (const title of parseFandomCurrentBannerPages(res.data)) {
      if (!seenPages.has(title)) {
        seenPages.add(title);
        pageTitles.push(title);
      }
    }
  }

  if (pageTitles.length === 0) {
    console.log(
      '[check-new-agents] No active banner pages parsed from ZZZ Fandom Wiki; skipping banner sync cleanly.'
    );
    return [];
  }

  const bannerResults = await Promise.all(
    pageTitles.map((title) => fetchJsonOptional(buildFandomWikitextUrl(title), headers))
  );

  const agentsByKey = new Map<string, UpstreamBannerAgentRecord>();
  for (const res of bannerResults) {
    if (!res.ok) {
      continue;
    }
    const bannerEndDate = parseFandomBannerEndDate(res.data);
    for (const name of parseFandomBannerFeaturedSRanks(res.data)) {
      const key = normalizeNameKey(name);
      if (!key) {
        continue;
      }
      const existing = agentsByKey.get(key);
      if (!existing) {
        agentsByKey.set(key, {
          name,
          ...(bannerEndDate ? { bannerEndDate } : {}),
        });
      } else if (
        bannerEndDate &&
        (!existing.bannerEndDate || bannerEndDate > existing.bannerEndDate)
      ) {
        agentsByKey.set(key, {
          ...existing,
          bannerEndDate,
        });
      }
    }
  }

  return Array.from(agentsByKey.values());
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
  let releasedAgents: Array<{ id?: string; name: string }> = [];
  let bannerAgents: UpstreamBannerAgentRecord[] = [];

  if (fixturePath) {
    const rawFixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as unknown;
    if (Array.isArray(rawFixture)) {
      upstreamAgents = rawFixture as UpstreamAgentRecord[];
    } else if (rawFixture && typeof rawFixture === 'object') {
      const obj = rawFixture as {
        agents?: UpstreamAgentRecord[];
        potentials?: UpstreamPotentialRecord[];
        releasedAgents?: Array<{ id?: string; name: string }>;
        bannerAgents?: UpstreamBannerAgentRecord[];
      };
      upstreamAgents = Array.isArray(obj.agents) ? obj.agents : [];
      upstreamPotentials = Array.isArray(obj.potentials) ? obj.potentials : [];
      releasedAgents = Array.isArray(obj.releasedAgents)
        ? obj.releasedAgents
        : [];
      bannerAgents = Array.isArray(obj.bannerAgents) ? obj.bannerAgents : [];
    }
  } else {
    const [fetchedSources, fetchedPotentials, fetchedBanners] = await Promise.all([
      fetchUpstreamAgentSources(),
      fetchUpstreamPotentialRecords(),
      fetchUpstreamBannerAgents(),
    ]);
    upstreamAgents = fetchedSources?.agents ?? [];
    releasedAgents = fetchedSources?.releasedAgents ?? [];
    upstreamPotentials = fetchedPotentials;
    bannerAgents = fetchedBanners;
  }

  if (
    upstreamAgents.length === 0 &&
    upstreamPotentials.length === 0 &&
    releasedAgents.length === 0 &&
    bannerAgents.length === 0
  ) {
    console.log(
      '[check-new-agents] No upstream agent, Awakened Potential, or banner records available.'
    );
    return;
  }

  const nextVersion = suggestNextPatchVersion(currentChangelog.latestVersion);
  const result = scaffoldMissingAgents(existingCharacters, upstreamAgents, {
    nextVersion,
    upstreamPotentials,
    releasedAgents,
    bannerAgents,
  });

  if (
    result.addedCharacters.length === 0 &&
    result.promotedCharacterIds.length === 0 &&
    result.updatedPotentialCharacterIds.length === 0 &&
    result.addedBannerCharacterIds.length === 0 &&
    result.removedBannerCharacterIds.length === 0 &&
    result.updatedBannerEndDateCharacterIds.length === 0
  ) {
    console.log(
      '[check-new-agents] All upstream agents, Awakened Potentials, and active S-Rank banners are already tracked in data/characters.json.'
    );
    return;
  }

  if (result.addedCharacters.length > 0) {
    console.log(
      `[check-new-agents] Scaffolded ${result.addedCharacters.length} new agent stub(s): ${result.addedCharacters.map((c) => c.id).join(', ')}`
    );
  }
  if (result.promotedCharacterIds.length > 0) {
    console.log(
      `[check-new-agents] Promoted ${result.promotedCharacterIds.length} agent(s) to released: ${result.promotedCharacterIds.join(', ')}`
    );
  }
  if (result.addedBannerCharacterIds.length > 0) {
    console.log(
      `[check-new-agents] Added onBanner: true to ${result.addedBannerCharacterIds.join(', ')}`
    );
  }
  if (result.updatedBannerEndDateCharacterIds.length > 0) {
    console.log(
      `[check-new-agents] Updated bannerEndDate on ${result.updatedBannerEndDateCharacterIds.join(', ')}`
    );
  }
  if (result.removedBannerCharacterIds.length > 0) {
    console.log(
      `[check-new-agents] Cleared onBanner from ${result.removedBannerCharacterIds.join(', ')}`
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
