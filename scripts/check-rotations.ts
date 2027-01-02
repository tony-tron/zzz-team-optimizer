import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ATTRIBUTES,
  type Attribute,
  type ChangelogCatalog,
  type ChangelogEntry,
  type Character,
  type EffectBlock,
  type EndgameMode,
  type EndgamePreset,
  type EndgameStageSlot,
  type LimitedEventsCatalog,
  type RotationsCatalog,
  type SampleBuffPreset,
  type SampleBuffsCatalog,
  type SelectableBuffOption,
  type TrialAgentBuffEntry,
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

export interface UpstreamRotationSlotInput {
  name: string;
  bossName?: string;
  weak?: string[];
  resistant?: string[];
  resistantDmgPct?: 20 | 40;
  stunDurationSec?: number;
  stunDmgMultPct?: number;
  dazeBarPct?: number;
  upstreamEnemyId?: string;
  upstreamDescIndex?: number;
  bossMechanicDescription?: string;
  bossPerfDescription?: string;
  buffNames?: string[];
  buffDescriptions?: Record<string, string>;
}

export interface UpstreamRotationInput {
  id?: string;
  mode: EndgameMode;
  subMode?: string;
  name?: string;
  version?: string;
  startDate?: string;
  endDate?: string;
  slots: UpstreamRotationSlotInput[];
  buffOptions?: Array<{ name: string; description?: string }>;
}

export interface UpstreamRotationFeed {
  version?: string;
  updatedAt?: string;
  rotations: UpstreamRotationInput[];
}

export interface ReconcileRotationResult {
  changed: boolean;
  updatedCatalog: RotationsCatalog;
  changelogEntry: ChangelogEntry | null;
  unrecognizedBuffs: string[];
  summaryLines: string[];
  prBody: string;
}

export interface BuhflipPhaseEntry {
  versionName?: string;
  versionTime?: string;
  versionBuffMain?: number;
  versionBuffIDs?: string[];
  versionEnemies?: unknown;
}

export interface SelectedBuhflipPhase {
  key: string;
  entry: BuhflipPhaseEntry;
  startDate: string | null;
  endDate: string | null;
}

const VALID_ATTR_SET = new Set<string>(ATTRIBUTES);

const BUHFLIP_BASE_URL =
  'https://raw.githubusercontent.com/spiritfxxxx/buhflipexplode/main';
const BUHFLIP_SD_URL = `${BUHFLIP_BASE_URL}/zzz/sd/sd-versions.json`;
const BUHFLIP_DA_URL = `${BUHFLIP_BASE_URL}/zzz/da/da-versions.json`;
const BUHFLIP_TS_URL = `${BUHFLIP_BASE_URL}/zzz/ts/ts-versions.json`;
const BUHFLIP_AS_URL = `${BUHFLIP_BASE_URL}/zzz/as/as-versions.json`;
const BUHFLIP_BUFFS_URL = `${BUHFLIP_BASE_URL}/assets/zzz/buffs.json`;
const BUHFLIP_ENEMIES_URL = `${BUHFLIP_BASE_URL}/assets/zzz/enemies.json`;
const ZZZ_WIKI_API_URL = 'https://zenless-zone-zero.fandom.com/api.php';

const BUHFLIP_ELEMENTS: readonly Attribute[] = [
  'Ice',
  'Fire',
  'Electric',
  'Ether',
  'Physical',
  'Wind',
];

const BOSS_NAME_ALIASES: Record<string, string> = {
  knotofrebirth: 'newbornchain',
  newbornchainnamelesskelim: 'newbornchain',
};

const CANONICAL_BOSS_DISPLAY_NAMES: Record<string, string> = {
  knotofrebirth: 'Newborn Chain - Nameless Kelim',
  newbornchain: 'Newborn Chain - Nameless Kelim',
};

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function canonicalBossKey(value: string): string {
  const key = normalizeKey(value);
  return BOSS_NAME_ALIASES[key] ?? key;
}

function normalizeBossDisplayName(rawName: string): string {
  const key = normalizeKey(rawName);
  return CANONICAL_BOSS_DISPLAY_NAMES[key] ?? rawName;
}

function parseIsoDateUtc(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return dt;
}

function formatIsoDateUtc(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

function addDaysIso(iso: string, days: number): string {
  const dt = parseIsoDateUtc(iso);
  if (!dt) return iso;
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatIsoDateUtc(dt);
}

function nextOrSameFridayIso(iso: string): string {
  const dt = parseIsoDateUtc(iso);
  if (!dt) return iso;
  const day = dt.getUTCDay();
  const delta = (5 - day + 7) % 7;
  if (delta === 0) return iso;
  dt.setUTCDate(dt.getUTCDate() + delta);
  return formatIsoDateUtc(dt);
}

function parseVersionTimeRange(
  versionTime: string | undefined
): { startDate: string; endDate: string } | null {
  if (typeof versionTime !== 'string') return null;
  const match =
    /^\s*(\d{2})\/(\d{2})\/(\d{4})\s*-\s*(\d{2})\/(\d{2})\/(\d{4})\s*$/.exec(
      versionTime
    );
  if (!match) return null;
  const startDate = `${match[3]}-${match[2]}-${match[1]}`;
  const endDate = `${match[6]}-${match[5]}-${match[4]}`;
  if (!parseIsoDateUtc(startDate) || !parseIsoDateUtc(endDate)) return null;
  return { startDate, endDate };
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<\/li>\s*<li>/gi, ' • ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function selectActiveBuhflipPhase(
  versionsMap: Record<string, BuhflipPhaseEntry>,
  referenceDateIso: string
): SelectedBuhflipPhase | null {
  const entries = Object.entries(versionsMap);
  if (entries.length === 0) return null;

  let lastEndDate: string | null = null;
  const resolved: SelectedBuhflipPhase[] = [];

  for (const [key, entry] of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const explicit = parseVersionTimeRange(entry.versionTime);
    let startDate: string | null = null;
    let endDate: string | null = null;

    if (explicit) {
      startDate = explicit.startDate;
      endDate = explicit.endDate;
      lastEndDate = endDate;
    } else if (lastEndDate) {
      startDate = lastEndDate;
      const anchorFriday = nextOrSameFridayIso(startDate);
      endDate = addDaysIso(anchorFriday, 14);
      lastEndDate = endDate;
    }

    resolved.push({ key, entry, startDate, endDate });
  }

  if (resolved.length === 0) return null;

  const active = resolved.find(
    (item) =>
      item.startDate !== null &&
      item.endDate !== null &&
      item.startDate <= referenceDateIso &&
      referenceDateIso < item.endDate
  );
  if (active) return active;

  const firstDated = resolved.find((item) => item.startDate !== null);
  if (firstDated && firstDated.startDate && referenceDateIso < firstDated.startDate) {
    return firstDated;
  }

  return resolved[resolved.length - 1]!;
}

function extractWeakResistantFromMults(mults: unknown): {
  weak: Attribute[];
  resistant: Attribute[];
  resistantDmgPct?: 20 | 40;
} {
  if (!Array.isArray(mults)) return { weak: [], resistant: [] };
  const weak: Attribute[] = [];
  const resistant: Attribute[] = [];
  let maxResistVal = 0;
  for (let i = 0; i < BUHFLIP_ELEMENTS.length && i < mults.length; i++) {
    const val = Number(mults[i]);
    const attr = BUHFLIP_ELEMENTS[i]!;
    if (!Number.isFinite(val)) continue;
    if (val < 1) {
      weak.push(attr);
    } else if (val > 1) {
      resistant.push(attr);
      if (val > maxResistVal) {
        maxResistVal = val;
      }
    }
  }
  const resistantDmgPct: (20 | 40) | undefined =
    resistant.length > 0 ? (maxResistVal >= 1.35 ? 40 : 20) : undefined;
  return {
    weak,
    resistant,
    ...(resistantDmgPct !== undefined ? { resistantDmgPct } : {}),
  };
}

const BASE_BOSS_DAZE = 7500;

export function computeRelativeDazeBarPct(
  baseDazeRaw: unknown,
  dazeMultRaw?: unknown
): number | undefined {
  const baseDaze = Number(baseDazeRaw);
  if (!Number.isFinite(baseDaze) || baseDaze <= 0) return undefined;
  const multNum = Number(dazeMultRaw);
  const mult = Number.isFinite(multNum) && multNum > 0 ? multNum / 100 : 1;
  const rawPct = ((baseDaze * mult) / BASE_BOSS_DAZE) * 100;
  return Math.min(300, Math.max(25, Math.round(rawPct / 5) * 5));
}

function parsePositiveNumber(raw: unknown): number | undefined {
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

function extractBuhflipBossDesc(
  buffId: string,
  index: number,
  buffsMap: Record<string, unknown>
): string | undefined {
  const raw = buffsMap[buffId];
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const item = raw[index] ?? raw[0];
  if (typeof item !== 'string' || !item.trim()) return undefined;
  const text = stripHtmlToText(item);
  return text || undefined;
}

function extractBuhflipBuffInfo(
  buffId: string,
  buffsMap: Record<string, unknown>
): { name: string; description?: string } | null {
  const raw = buffsMap[buffId];
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const name = typeof raw[0] === 'string' ? raw[0].trim() : '';
  if (!name) return null;
  const last = raw[raw.length - 1];
  const description =
    typeof last === 'string' && raw.length >= 2
      ? stripHtmlToText(last)
      : undefined;
  return {
    name,
    ...(description ? { description } : {}),
  };
}

interface PrimarySideBossInfo {
  id: string;
  name: string;
  typeIdx: number;
  customDazeMult?: number;
}

function pickPrimarySideBoss(
  side: {
    waves?: Array<{
      enemies?: Array<{
        id?: string | number;
        type?: number;
        customDazeMult?: unknown;
      }>;
    }>;
  },
  enemiesMap: Record<string, unknown>
): PrimarySideBossInfo | null {
  const waves = Array.isArray(side?.waves) ? side.waves : [];
  let best: PrimarySideBossInfo | null = null;
  let bestHp = -1;

  for (const wave of waves) {
    const enemies = Array.isArray(wave?.enemies) ? wave.enemies : [];
    for (const enemyRef of enemies) {
      if (!enemyRef || enemyRef.id === undefined || enemyRef.id === null) continue;
      const enemyId = String(enemyRef.id);
      const enemyInfo = enemiesMap[enemyId] as
        | { name?: unknown; baseHP?: unknown }
        | undefined;
      const enemyName =
        typeof enemyInfo?.name === 'string' && enemyInfo.name.trim()
          ? enemyInfo.name.trim()
          : enemyId;
      const baseHpList = Array.isArray(enemyInfo?.baseHP)
        ? enemyInfo.baseHP
        : [];
      const typeIdx =
        typeof enemyRef.type === 'number' && enemyRef.type >= 0
          ? enemyRef.type
          : 0;
      const rawHp = Number(baseHpList[typeIdx] ?? baseHpList[0] ?? 0);
      const hp = Number.isFinite(rawHp) ? rawHp : 0;

      if (hp >= bestHp) {
        bestHp = hp;
        best = {
          id: enemyId,
          name: enemyName,
          typeIdx,
          customDazeMult: parsePositiveNumber(enemyRef.customDazeMult),
        };
      }
    }
  }

  return best;
}

export function buildBuhflipRotationFeed(input: {
  sdPayload: unknown;
  daPayload: unknown;
  buffsPayload: unknown;
  enemiesPayload: unknown;
  referenceDate?: string;
}): UpstreamRotationFeed | null {
  const referenceDate =
    input.referenceDate ?? new Date().toISOString().slice(0, 10);
  const buffsMap =
    input.buffsPayload &&
    typeof input.buffsPayload === 'object' &&
    !Array.isArray(input.buffsPayload)
      ? (input.buffsPayload as Record<string, unknown>)
      : {};
  const enemiesMap =
    input.enemiesPayload &&
    typeof input.enemiesPayload === 'object' &&
    !Array.isArray(input.enemiesPayload)
      ? (input.enemiesPayload as Record<string, unknown>)
      : {};

  const rotations: UpstreamRotationInput[] = [];
  let sdPhaseKey: string | undefined;
  let daPhaseKey: string | undefined;

  if (Array.isArray(input.sdPayload) && input.sdPayload.length > 0) {
    const groups = input.sdPayload as Array<{
      name?: unknown;
      versions?: Record<string, BuhflipPhaseEntry>;
    }>;
    const criticalGroup =
      groups.find(
        (g) => typeof g?.name === 'string' && g.name.trim() === 'Critical Node'
      ) ?? groups[groups.length - 1];

    if (criticalGroup?.versions && typeof criticalGroup.versions === 'object') {
      const selectedSd = selectActiveBuhflipPhase(
        criticalGroup.versions,
        referenceDate
      );
      if (selectedSd) {
        sdPhaseKey = selectedSd.key;
        const versionDazeMultRaw = (
          selectedSd.entry as BuhflipPhaseEntry & { versionDazeMult?: unknown }
        ).versionDazeMult;
        const buffIds = Array.isArray(selectedSd.entry.versionBuffIDs)
          ? selectedSd.entry.versionBuffIDs.map((id) => String(id))
          : [];
        const mainIdx = Math.max(
          0,
          (typeof selectedSd.entry.versionBuffMain === 'number'
            ? selectedSd.entry.versionBuffMain
            : 1) - 1
        );
        const nodesRaw = (
          selectedSd.entry.versionEnemies as {
            nodes?: Array<{
              sides?: Array<{
                sideElementMult?: unknown;
                waves?: Array<{
                  enemies?: Array<{
                    id?: string | number;
                    type?: number;
                    customDazeMult?: unknown;
                  }>;
                }>;
              }>;
            }>;
          } | undefined
        )?.nodes;

        const buildShiyuNode = (
          nodeIndex: number,
          mode: 'shiyu-frontier-4' | 'shiyu-frontier-5',
          presetName: string,
          perSideBuff: boolean
        ): UpstreamRotationInput | null => {
          const node = Array.isArray(nodesRaw) ? nodesRaw[nodeIndex] : undefined;
          const sides = Array.isArray(node?.sides) ? node.sides : [];
          if (sides.length === 0) return null;

          const slots: UpstreamRotationSlotInput[] = sides.map((side, idx) => {
            const primaryBoss = pickPrimarySideBoss(side, enemiesMap);
            const rawBossName = primaryBoss?.name ?? `Side ${idx + 1}`;
            const bossName = normalizeBossDisplayName(rawBossName);
            const enemyInfo = primaryBoss
              ? (enemiesMap[primaryBoss.id] as
                  | {
                      baseDaze?: unknown;
                      stunTime?: unknown;
                      stunMult?: unknown;
                    }
                  | undefined)
              : undefined;
            const baseDazeList = Array.isArray(enemyInfo?.baseDaze)
              ? enemyInfo.baseDaze
              : [];
            const rawBaseDaze = primaryBoss
              ? (baseDazeList[primaryBoss.typeIdx] ?? baseDazeList[0])
              : undefined;
            const sideVersionDazeMult = Array.isArray(versionDazeMultRaw)
              ? versionDazeMultRaw[idx]
              : versionDazeMultRaw;
            const dazeBarPct = computeRelativeDazeBarPct(
              rawBaseDaze,
              primaryBoss?.customDazeMult ?? sideVersionDazeMult
            );
            const stunDurationSec = parsePositiveNumber(enemyInfo?.stunTime);
            const stunDmgMultPct = parsePositiveNumber(enemyInfo?.stunMult);
            const { weak, resistant, resistantDmgPct } =
              extractWeakResistantFromMults(side.sideElementMult);
            const buffId = perSideBuff
              ? (buffIds[idx] ?? buffIds[mainIdx])
              : (buffIds[mainIdx] ?? buffIds[0]);
            const buffInfo = buffId
              ? extractBuhflipBuffInfo(buffId, buffsMap)
              : null;

            return {
              name: bossName,
              bossName,
              weak,
              resistant,
              ...(resistantDmgPct !== undefined ? { resistantDmgPct } : {}),
              ...(stunDurationSec !== undefined ? { stunDurationSec } : {}),
              ...(stunDmgMultPct !== undefined ? { stunDmgMultPct } : {}),
              ...(dazeBarPct !== undefined ? { dazeBarPct } : {}),
              ...(primaryBoss ? { upstreamEnemyId: primaryBoss.id } : {}),
              buffNames: buffInfo ? [buffInfo.name] : [],
              ...(buffInfo?.description
                ? { buffDescriptions: { [buffInfo.name]: buffInfo.description } }
                : {}),
            };
          });

          return {
            mode,
            name: presetName,
            version: selectedSd.key,
            ...(selectedSd.startDate ? { startDate: selectedSd.startDate } : {}),
            ...(selectedSd.endDate ? { endDate: selectedSd.endDate } : {}),
            slots,
          };
        };

        const f4 = buildShiyuNode(
          3,
          'shiyu-frontier-4',
          'Shiyu Defense — Frontier 4',
          false
        );
        if (f4) rotations.push(f4);

        const f5 = buildShiyuNode(
          4,
          'shiyu-frontier-5',
          'Shiyu Defense — Frontier 5',
          true
        );
        if (f5) rotations.push(f5);
      }
    }
  }

  if (
    input.daPayload &&
    typeof input.daPayload === 'object' &&
    !Array.isArray(input.daPayload)
  ) {
    const selectedDa = selectActiveBuhflipPhase(
      input.daPayload as Record<string, BuhflipPhaseEntry>,
      referenceDate
    );
    if (selectedDa) {
      daPhaseKey = selectedDa.key;
      const versionDazeMultRaw = (
        selectedDa.entry as BuhflipPhaseEntry & { versionDazeMult?: unknown }
      ).versionDazeMult;
      const rawEnemies = Array.isArray(selectedDa.entry.versionEnemies)
        ? (selectedDa.entry.versionEnemies as Array<{
            id?: string | number;
            type?: number;
            desc?: unknown;
            perf?: unknown;
            customElementMult?: unknown;
            customDazeMult?: unknown;
            stunTime?: unknown;
            stunMult?: unknown;
          }>)
        : [];
      const mapDaEnemyToSlot = (
        enemyRef: (typeof rawEnemies)[number],
        idx: number
      ): UpstreamRotationSlotInput => {
        const enemyId =
          enemyRef?.id !== undefined && enemyRef?.id !== null
            ? String(enemyRef.id)
            : '';
        const enemyInfo = enemyId
          ? (enemiesMap[enemyId] as
              | {
                  name?: unknown;
                  elementMult?: unknown;
                  baseDaze?: unknown;
                  stunTime?: unknown;
                  stunMult?: unknown;
                }
              | undefined)
          : undefined;
        const rawBossName =
          typeof enemyInfo?.name === 'string' && enemyInfo.name.trim()
            ? enemyInfo.name.trim()
            : enemyId || `Boss ${idx + 1}`;
        const bossName = normalizeBossDisplayName(rawBossName);
        const { weak, resistant, resistantDmgPct } =
          extractWeakResistantFromMults(
            enemyRef?.customElementMult ?? enemyInfo?.elementMult
          );
        const baseDazeList = Array.isArray(enemyInfo?.baseDaze)
          ? enemyInfo.baseDaze
          : [];
        const typeIdx =
          typeof enemyRef?.type === 'number' && enemyRef.type >= 0
            ? enemyRef.type
            : 0;
        const slotVersionDazeMult = Array.isArray(versionDazeMultRaw)
          ? versionDazeMultRaw[idx]
          : versionDazeMultRaw;
        const dazeBarPct = computeRelativeDazeBarPct(
          baseDazeList[typeIdx] ?? baseDazeList[0],
          parsePositiveNumber(enemyRef?.customDazeMult) ?? slotVersionDazeMult
        );
        const stunDurationSec = parsePositiveNumber(
          enemyRef?.stunTime ?? enemyInfo?.stunTime
        );
        const stunDmgMultPct = parsePositiveNumber(
          enemyRef?.stunMult ?? enemyInfo?.stunMult
        );
        const upstreamDescIndex =
          typeof enemyRef?.desc === 'number' &&
          Number.isInteger(enemyRef.desc) &&
          enemyRef.desc >= 0
            ? enemyRef.desc
            : undefined;
        const perfIndex =
          typeof enemyRef?.perf === 'number' &&
          Number.isInteger(enemyRef.perf) &&
          enemyRef.perf >= 0
            ? enemyRef.perf
            : 0;
        const bossMechanicDescription = enemyId
          ? extractBuhflipBossDesc(
              `${enemyId}dad`,
              upstreamDescIndex ?? 0,
              buffsMap
            )
          : undefined;
        const bossPerfDescription = enemyId
          ? extractBuhflipBossDesc(`${enemyId}dap`, perfIndex, buffsMap)
          : undefined;

        return {
          name: bossName,
          bossName,
          weak,
          resistant,
          ...(resistantDmgPct !== undefined ? { resistantDmgPct } : {}),
          ...(stunDurationSec !== undefined ? { stunDurationSec } : {}),
          ...(stunDmgMultPct !== undefined ? { stunDmgMultPct } : {}),
          ...(dazeBarPct !== undefined ? { dazeBarPct } : {}),
          ...(enemyId ? { upstreamEnemyId: enemyId } : {}),
          ...(upstreamDescIndex !== undefined ? { upstreamDescIndex } : {}),
          ...(bossMechanicDescription ? { bossMechanicDescription } : {}),
          ...(bossPerfDescription ? { bossPerfDescription } : {}),
          buffNames: [],
        };
      };

      const buffIds = Array.isArray(selectedDa.entry.versionBuffIDs)
        ? selectedDa.entry.versionBuffIDs.map((id) => String(id))
        : [];
      const buffOptions = buffIds
        .map((id) => extractBuhflipBuffInfo(id, buffsMap))
        .filter((b): b is { name: string; description?: string } => b !== null);

      // Trial Mode consists of the first 3 bosses; the 4th entry (when present) is Adversity Mode.
      const trialEnemies = rawEnemies.slice(0, 3);
      if (trialEnemies.length > 0) {
        const slots = trialEnemies.map((enemyRef, idx) =>
          mapDaEnemyToSlot(enemyRef, idx)
        );
        rotations.push({
          id: 'deadly-assault-current',
          mode: 'deadly-assault',
          subMode: 'trial',
          name: 'Deadly Assault',
          version: selectedDa.key,
          ...(selectedDa.startDate ? { startDate: selectedDa.startDate } : {}),
          ...(selectedDa.endDate ? { endDate: selectedDa.endDate } : {}),
          slots,
          ...(buffOptions.length > 0 ? { buffOptions } : {}),
        });
      }

      if (rawEnemies.length >= 4 && rawEnemies[3]) {
        rotations.push({
          id: 'deadly-assault-adversity',
          mode: 'deadly-assault',
          subMode: 'adversity',
          name: 'Deadly Assault — Adversity',
          version: selectedDa.key,
          ...(selectedDa.startDate ? { startDate: selectedDa.startDate } : {}),
          ...(selectedDa.endDate ? { endDate: selectedDa.endDate } : {}),
          slots: [mapDaEnemyToSlot(rawEnemies[3], 3)],
          ...(buffOptions.length > 0 ? { buffOptions } : {}),
        });
      }
    }
  }

  if (rotations.length === 0) return null;

  return {
    version: sdPhaseKey ?? daPhaseKey,
    updatedAt: referenceDate,
    rotations,
  };
}

function normalizeAttributes(raw: string[] | undefined): Attribute[] {
  if (!Array.isArray(raw)) return [];
  const out: Attribute[] = [];
  for (const entry of raw) {
    const match = ATTRIBUTES.find(
      (attr) => attr.toLowerCase() === String(entry).trim().toLowerCase()
    );
    if (match && !out.includes(match) && VALID_ATTR_SET.has(match)) {
      out.push(match);
    }
  }
  return out;
}

function cloneEffectBlocks(blocks: readonly EffectBlock[]): EffectBlock[] {
  return JSON.parse(JSON.stringify(blocks)) as EffectBlock[];
}

function matchesBuffCandidate(
  buff: SampleBuffPreset,
  needle: string,
  useBossAliases: boolean
): boolean {
  const keyFn = useBossAliases ? canonicalBossKey : normalizeKey;
  return (
    keyFn(buff.id) === needle ||
    keyFn(buff.name) === needle ||
    (Boolean(buff.bossGroup) && keyFn(buff.bossGroup!) === needle)
  );
}

interface BossMatchContext {
  upstreamEnemyId?: string;
  upstreamDescIndex?: number;
  weak?: readonly Attribute[];
  resistant?: readonly Attribute[];
}

function sameAttributeSet(
  a: readonly Attribute[],
  b: readonly Attribute[]
): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((attr, idx) => attr === sortedB[idx]);
}

function pairedElementMatchesContext(
  candidate: SampleBuffPreset,
  sampleBuffs: readonly SampleBuffPreset[],
  ctx: BossMatchContext
): boolean | null {
  if (!ctx.weak && !ctx.resistant) return null;
  const targetWeak = ctx.weak ?? [];
  const targetRes = ctx.resistant ?? [];
  const elemPresets = sampleBuffs.filter(
    (b) =>
      b.category === 'bossMechanic' &&
      (b.id.endsWith('-elements') ||
        (Boolean(b.bossGroup) &&
          b.bossGroup === candidate.bossGroup &&
          b.effects.some((e) => e.type === 'elementMod')))
  );
  const exactSuffix = candidate.id.replace(/-mechanics(-?\d*)$/, '-elements$1');
  const paired =
    elemPresets.find((b) => b.id === exactSuffix) ??
    elemPresets.find(
      (b) =>
        b.bossGroup === candidate.bossGroup &&
        (!candidate.upstreamEnemyId || b.upstreamEnemyId === candidate.upstreamEnemyId) &&
        b.effects.some((e) => e.type === 'elementMod')
    );
  if (!paired) return null;
  const elemBlock = paired.effects.find((e) => e.type === 'elementMod');
  if (!elemBlock || elemBlock.type !== 'elementMod') return null;
  return (
    sameAttributeSet(elemBlock.weak, targetWeak) &&
    sameAttributeSet(elemBlock.resistant, targetRes)
  );
}

function pickPreferredCandidateByDesc(
  candidates: readonly SampleBuffPreset[],
  upstreamDescIndex: number | undefined
): SampleBuffPreset | null {
  if (candidates.length === 0) return null;
  if (upstreamDescIndex !== undefined) {
    const exact = candidates.find((b) => b.upstreamDescIndex === upstreamDescIndex);
    if (exact) return exact;
    if (candidates.every((b) => b.upstreamDescIndex !== undefined)) {
      return null;
    }
    return candidates.find((b) => b.upstreamDescIndex === undefined) ?? null;
  }
  return (
    candidates.find((b) => b.upstreamDescIndex === 0) ??
    candidates.find((b) => b.upstreamDescIndex === undefined) ??
    candidates[0] ??
    null
  );
}

function findMatchingSampleBuff(
  rawName: string,
  sampleBuffs: readonly SampleBuffPreset[],
  categoryPreference?: 'stageBuff' | 'bossMechanic',
  ctx?: BossMatchContext
): SampleBuffPreset | null {
  const useBossAliases = categoryPreference === 'bossMechanic';
  const needle = useBossAliases ? canonicalBossKey(rawName) : normalizeKey(rawName);
  if (!needle) return null;

  if (categoryPreference === 'bossMechanic') {
    const mechanicCandidates = sampleBuffs.filter(
      (buff) =>
        buff.category === 'bossMechanic' &&
        !buff.id.includes('-elements') &&
        buff.effects.some((e) => e.type !== 'elementMod') &&
        matchesBuffCandidate(buff, needle, true)
    );

    if (ctx?.upstreamEnemyId) {
      const byEnemy = mechanicCandidates.filter(
        (buff) => buff.upstreamEnemyId === ctx.upstreamEnemyId
      );
      if (byEnemy.length > 0) {
        return pickPreferredCandidateByDesc(byEnemy, ctx.upstreamDescIndex);
      }
    }

    if (mechanicCandidates.length > 0) {
      const elemMatched =
        ctx && (ctx.weak || ctx.resistant)
          ? mechanicCandidates.filter(
              (buff) => pairedElementMatchesContext(buff, sampleBuffs, ctx) === true
            )
          : [];
      const pool = elemMatched.length > 0 ? elemMatched : mechanicCandidates;
      return pickPreferredCandidateByDesc(pool, ctx?.upstreamDescIndex);
    }

    const anyBossMatch = sampleBuffs.find(
      (buff) =>
        buff.category === 'bossMechanic' &&
        matchesBuffCandidate(buff, needle, true)
    );
    return anyBossMatch ?? null;
  }

  if (categoryPreference === 'stageBuff') {
    const stageByIdOrName = sampleBuffs.find(
      (buff) =>
        buff.category === 'stageBuff' &&
        (normalizeKey(buff.id) === needle || normalizeKey(buff.name) === needle)
    );
    if (stageByIdOrName) return stageByIdOrName;
  }

  for (const buff of sampleBuffs) {
    if (normalizeKey(buff.id) === needle || normalizeKey(buff.name) === needle) {
      return buff;
    }
  }
  for (const buff of sampleBuffs) {
    if (buff.bossGroup && normalizeKey(buff.bossGroup) === needle) {
      return buff;
    }
  }
  return null;
}

interface BossCombatProfile {
  resistantDmgPct?: 20 | 40;
  stunDurationSec?: number;
  stunDmgMultPct?: number;
  dazeBarPct?: number;
}

function findBossCombatProfile(
  rawName: string,
  sampleBuffs: readonly SampleBuffPreset[],
  ctx?: BossMatchContext
): BossCombatProfile {
  const needle = canonicalBossKey(rawName);
  if (!needle) return {};

  const allCandidates = sampleBuffs.filter(
    (buff) =>
      buff.category === 'bossMechanic' &&
      matchesBuffCandidate(buff, needle, true)
  );
  const byEnemy = ctx?.upstreamEnemyId
    ? allCandidates.filter((b) => b.upstreamEnemyId === ctx.upstreamEnemyId)
    : [];
  const candidates = byEnemy.length > 0 ? byEnemy : allCandidates;

  const profile: BossCombatProfile = {};
  for (const buff of candidates) {
    if (profile.resistantDmgPct === undefined) {
      if (buff.resistantDmgPct === 20 || buff.resistantDmgPct === 40) {
        profile.resistantDmgPct = buff.resistantDmgPct;
      } else {
        const elemBlock = buff.effects.find((e) => e.type === 'elementMod');
        if (
          elemBlock &&
          elemBlock.type === 'elementMod' &&
          (elemBlock.resistantDmgPct === 20 || elemBlock.resistantDmgPct === 40)
        ) {
          profile.resistantDmgPct = elemBlock.resistantDmgPct;
        }
      }
    }
    if (
      profile.stunDurationSec === undefined &&
      typeof buff.stunDurationSec === 'number' &&
      Number.isFinite(buff.stunDurationSec)
    ) {
      profile.stunDurationSec = buff.stunDurationSec;
    }
    if (
      profile.stunDmgMultPct === undefined &&
      typeof buff.stunDmgMultPct === 'number' &&
      Number.isFinite(buff.stunDmgMultPct)
    ) {
      profile.stunDmgMultPct = buff.stunDmgMultPct;
    }
    if (
      profile.dazeBarPct === undefined &&
      typeof buff.dazeBarPct === 'number' &&
      Number.isFinite(buff.dazeBarPct)
    ) {
      profile.dazeBarPct = buff.dazeBarPct;
    }
  }
  return profile;
}

function makeUnrecognizedBuffTodo(buffName: string, idSuffix: string): EffectBlock {
  return {
    type: 'flat',
    id: `todo-${normalizeKey(buffName) || 'buff'}-${idSuffix}`,
    label: `TODO Unrecognized Buff (${buffName}) — review and replace with calibrated Tier 1 EffectBlocks`,
    value: 0,
  };
}

function normalizeRotationSubMode(mode: EndgameMode, subMode?: string): string {
  if (mode === 'deadly-assault') return subMode ?? 'trial';
  return subMode ?? '';
}

function presetSignature(preset: EndgamePreset): string {
  return JSON.stringify({
    mode: preset.mode,
    subMode: normalizeRotationSubMode(preset.mode, preset.subMode),
    teamCount: preset.teamCount,
    slots: preset.slots.map((s) => ({
      name: s.name,
      bossName: s.bossName ?? '',
      weak: [...s.weak].sort(),
      resistant: [...s.resistant].sort(),
      resistantDmgPct: s.resistant.length > 0 ? (s.resistantDmgPct ?? 20) : null,
      stunDurationSec: s.stunDurationSec ?? 12,
      stunDmgMultPct: s.stunDmgMultPct ?? 150,
      dazeBarPct: s.dazeBarPct ?? 100,
      effectLabels: s.effects.map((e) => e.label ?? e.id ?? e.type),
    })),
    buffOptions: (preset.buffOptions ?? []).map((b) => b.name).sort(),
  });
}

function isAlreadySyncedSeason(
  existing: EndgamePreset,
  incoming: UpstreamRotationInput
): boolean {
  if (!incoming.startDate) return false;
  if (existing.slots.length !== incoming.slots.length) return false;

  for (let i = 0; i < incoming.slots.length; i++) {
    const existingBoss = canonicalBossKey(
      existing.slots[i]!.bossName ?? existing.slots[i]!.name
    );
    const incomingBoss = canonicalBossKey(
      incoming.slots[i]!.bossName ?? incoming.slots[i]!.name
    );
    if (!existingBoss || !incomingBoss || existingBoss !== incomingBoss) {
      return false;
    }
  }

  if (!existing.updatedAt) return false;
  const graceCutoff = addDaysIso(incoming.startDate, -2);
  return existing.updatedAt >= graceCutoff;
}

export function reconcileUpstreamRotations(
  currentCatalog: RotationsCatalog,
  sampleBuffsCatalog: SampleBuffsCatalog,
  upstreamFeed: UpstreamRotationFeed,
  options: { date?: string; nextVersion?: string } = {}
): ReconcileRotationResult {
  const today = options.date ?? new Date().toISOString().slice(0, 10);
  const nextVersion =
    options.nextVersion ??
    suggestNextPatchVersion(upstreamFeed.version ?? '4.1.0');
  const nextRotations = currentCatalog.rotations.map((r) => ({ ...r }));
  const unrecognizedBuffs: string[] = [];
  const seenUnrecognizedBuffOpts = new Set<string>();
  const summaryLines: string[] = [];
  let changed = false;

  for (const incoming of upstreamFeed.rotations) {
    if (!incoming || !Array.isArray(incoming.slots) || incoming.slots.length === 0) {
      continue;
    }

    const incomingSub = normalizeRotationSubMode(incoming.mode, incoming.subMode);
    const existingIdx = nextRotations.findIndex(
      (r) =>
        (incoming.id && r.id === incoming.id) ||
        (r.active &&
          r.mode === incoming.mode &&
          normalizeRotationSubMode(r.mode, r.subMode) === incomingSub)
    );

    const existing = existingIdx >= 0 ? nextRotations[existingIdx]! : null;
    if (existing && isAlreadySyncedSeason(existing, incoming)) {
      continue;
    }

    const mappedSlots: EndgameStageSlot[] = incoming.slots.map((slot, idx) => {
      const normalizedSlotName = normalizeBossDisplayName(slot.name);
      const normalizedBossName = slot.bossName
        ? normalizeBossDisplayName(slot.bossName)
        : undefined;
      const weak = normalizeAttributes(slot.weak);
      const resistant = normalizeAttributes(slot.resistant).filter(
        (attr) => !weak.includes(attr)
      );
      const matchCtx: BossMatchContext = {
        upstreamEnemyId: slot.upstreamEnemyId,
        upstreamDescIndex: slot.upstreamDescIndex,
        weak,
        resistant,
      };

      const effects: EffectBlock[] = [];

      for (const buffName of slot.buffNames ?? []) {
        const matched = findMatchingSampleBuff(
          buffName,
          sampleBuffsCatalog.buffs,
          'stageBuff'
        );
        if (matched) {
          effects.push(...cloneEffectBlocks(matched.effects));
        } else {
          const desc = slot.buffDescriptions?.[buffName];
          unrecognizedBuffs.push(
            `${incoming.mode} / ${normalizedSlotName}: ${buffName}${desc ? ` — ${desc}` : ''}`
          );
          effects.push(makeUnrecognizedBuffTodo(buffName, `s${idx + 1}`));
        }
      }

      if (incoming.mode === 'deadly-assault' && normalizedBossName) {
        const matchedBoss = findMatchingSampleBuff(
          normalizedBossName,
          sampleBuffsCatalog.buffs,
          'bossMechanic',
          matchCtx
        );
        if (matchedBoss) {
          const nonElementBlocks = matchedBoss.effects.filter(
            (e) => e.type !== 'elementMod'
          );
          effects.push(...cloneEffectBlocks(nonElementBlocks));
        } else {
          const metaParts: string[] = [];
          if (slot.upstreamEnemyId) {
            metaParts.push(`id=${slot.upstreamEnemyId}`);
          }
          if (slot.upstreamDescIndex !== undefined) {
            metaParts.push(`desc=${slot.upstreamDescIndex}`);
          }
          const detailParts: string[] = [];
          if (slot.bossMechanicDescription) {
            detailParts.push(`Mechanic: ${slot.bossMechanicDescription}`);
          }
          if (slot.bossPerfDescription) {
            detailParts.push(`Performance: ${slot.bossPerfDescription}`);
          }
          unrecognizedBuffs.push(
            `${incoming.mode} / ${normalizedSlotName}: ${normalizedBossName}${metaParts.length > 0 ? ` (${metaParts.join(', ')})` : ''}${detailParts.length > 0 ? ` — ${detailParts.join(' | ')}` : ''}`
          );
          effects.push(makeUnrecognizedBuffTodo(normalizedBossName, `s${idx + 1}`));
        }
      }

      const bossLookupName = normalizedBossName ?? normalizedSlotName;
      const catalogProfile = bossLookupName
        ? findBossCombatProfile(bossLookupName, sampleBuffsCatalog.buffs, matchCtx)
        : {};
      const resolvedResistantDmgPct =
        resistant.length > 0
          ? (slot.resistantDmgPct ?? catalogProfile.resistantDmgPct)
          : undefined;
      const resolvedStunDurationSec =
        slot.stunDurationSec ?? catalogProfile.stunDurationSec;
      const resolvedStunDmgMultPct =
        slot.stunDmgMultPct ?? catalogProfile.stunDmgMultPct;
      const rawResolvedDazeBarPct =
        slot.dazeBarPct ?? catalogProfile.dazeBarPct;
      const resolvedDazeBarPct =
        rawResolvedDazeBarPct !== undefined && rawResolvedDazeBarPct !== 100
          ? rawResolvedDazeBarPct
          : undefined;

      return {
        id: existing?.slots[idx]?.id ?? `slot-${idx + 1}`,
        name: normalizedSlotName,
        ...(normalizedBossName ? { bossName: normalizedBossName } : {}),
        weak,
        resistant,
        ...(resolvedResistantDmgPct !== undefined
          ? { resistantDmgPct: resolvedResistantDmgPct }
          : {}),
        ...(resolvedStunDurationSec !== undefined
          ? { stunDurationSec: resolvedStunDurationSec }
          : {}),
        ...(resolvedStunDmgMultPct !== undefined
          ? { stunDmgMultPct: resolvedStunDmgMultPct }
          : {}),
        ...(resolvedDazeBarPct !== undefined
          ? { dazeBarPct: resolvedDazeBarPct }
          : {}),
        effects,
      };
    });

    const mappedBuffOptions: SelectableBuffOption[] | undefined =
      incoming.buffOptions && incoming.buffOptions.length > 0
        ? incoming.buffOptions.map((opt, idx) => {
            const matched = findMatchingSampleBuff(
              opt.name,
              sampleBuffsCatalog.buffs,
              'stageBuff'
            );
            if (!matched) {
              const dedupeKey = `${incoming.mode}:${normalizeKey(opt.name)}`;
              if (!seenUnrecognizedBuffOpts.has(dedupeKey)) {
                seenUnrecognizedBuffOpts.add(dedupeKey);
                unrecognizedBuffs.push(
                  `${incoming.mode} selectable buff: ${opt.name}${opt.description ? ` — ${opt.description}` : ''}`
                );
              }
            }
            return {
              id: `buff-${normalizeKey(opt.name) || idx + 1}`,
              name: opt.name,
              ...(opt.description ? { description: opt.description } : {}),
              effects: matched
                ? cloneEffectBlocks(matched.effects)
                : [makeUnrecognizedBuffTodo(opt.name, `opt-${idx + 1}`)],
            };
          })
        : existing?.buffOptions;

    const resolvedSubMode = incoming.subMode ?? existing?.subMode;
    const candidatePreset: EndgamePreset = {
      id: existing?.id ?? incoming.id ?? `${incoming.mode}-${today}`,
      mode: incoming.mode,
      ...(resolvedSubMode !== undefined ? { subMode: resolvedSubMode } : {}),
      name:
        incoming.name ??
        existing?.name ??
        `Endgame Preset (${incoming.mode})`,
      version:
        incoming.version ??
        upstreamFeed.version ??
        existing?.version ??
        nextVersion,
      updatedAt: today,
      active: true,
      teamCount: mappedSlots.length as 1 | 2 | 3 | 4 | 5,
      slots: mappedSlots,
      ...(mappedBuffOptions ? { buffOptions: mappedBuffOptions } : {}),
      ...(existing?.allowDuplicateBuffOptions !== undefined
        ? { allowDuplicateBuffOptions: existing.allowDuplicateBuffOptions }
        : incoming.mode === 'deadly-assault'
          ? { allowDuplicateBuffOptions: true }
          : {}),
    };

    if (!existing || presetSignature(existing) !== presetSignature(candidatePreset)) {
      changed = true;
      summaryLines.push(
        `Updated **${candidatePreset.name}** (${candidatePreset.slots.map((s) => s.name).join(' / ')})`
      );
      if (existingIdx >= 0) {
        nextRotations[existingIdx] = candidatePreset;
      } else if (
        candidatePreset.mode === 'deadly-assault' &&
        candidatePreset.subMode === 'adversity'
      ) {
        const trialIdx = nextRotations.findIndex(
          (r) =>
            r.mode === 'deadly-assault' &&
            normalizeRotationSubMode(r.mode, r.subMode) === 'trial'
        );
        if (trialIdx >= 0) {
          nextRotations.splice(trialIdx + 1, 0, candidatePreset);
        } else {
          nextRotations.push(candidatePreset);
        }
      } else {
        nextRotations.unshift(candidatePreset);
      }
    }
  }

  const updatedCatalog: RotationsCatalog = changed
    ? {
        schemaVersion: 1,
        updatedAt: today,
        rotations: nextRotations,
      }
    : currentCatalog;

  const changelogEntry: ChangelogEntry | null = changed
    ? {
        version: nextVersion,
        date: today,
        categories: ['rotations'],
        summary: `Updated endgame rotation presets (${summaryLines.length} preset${summaryLines.length === 1 ? '' : 's'}).`,
        details: summaryLines.map((line) => line.replace(/\*\*/g, '')),
      }
    : null;

  const todoSection =
    unrecognizedBuffs.length > 0
      ? [
          '',
          '### TODO: Unrecognized Upstream Buffs / Boss Mechanics',
          'These buffs did not match an entry in `data/sampleBuffs.json` and were scaffolded with a `0`-weight placeholder:',
          ...unrecognizedBuffs.map((item) => `- [ ] ${item}`),
        ].join('\n')
      : '\nAll detected stage buffs mapped cleanly against `data/sampleBuffs.json`.';

  const prBody = [
    `## Automated Endgame Rotation Sync (${today})`,
    '',
    '### Detected Rotation Changes',
    ...(summaryLines.length > 0
      ? summaryLines.map((line) => `- ${line}`)
      : ['- No rotation changes detected.']),
    todoSection,
    '',
    '### Review Checklist',
    '- [ ] Verify boss Attribute weaknesses & resistances match in-game.',
    '- [ ] Confirm all `TODO` placeholder buffs are authored using Tier 1 `EffectBlock`s calibrated per `.agents/skills/zzz-web-optimizer/SKILL.md`.',
    '- [ ] Update default `useState<EndgameMode>(...)` in `src/features/endgame/EndgameView.tsx` if the most recently updated Endgame mode changed.',
    '- [ ] Confirm `npm run validate:data && npm run test:run` pass before marking PR ready for review.',
  ].join('\n');

  return {
    changed,
    updatedCatalog,
    changelogEntry,
    unrecognizedBuffs,
    summaryLines,
    prBody,
  };
}

async function fetchJsonWithTimeout(
  url: string
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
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

export async function fetchUpstreamRotationFeed(
  referenceDateIso = new Date().toISOString().slice(0, 10)
): Promise<UpstreamRotationFeed | null> {
  const customFeedUrl = process.env.ZZZ_ROTATION_FEED_URL?.trim();
  if (customFeedUrl) {
    try {
      const response = await fetch(customFeedUrl, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        console.log(
          `[check-rotations] Custom ZZZ_ROTATION_FEED_URL returned HTTP ${response.status}; exiting gracefully without changes.`
        );
        return null;
      }
      const payload = (await response.json()) as unknown;
      if (
        payload &&
        typeof payload === 'object' &&
        Array.isArray((payload as UpstreamRotationFeed).rotations)
      ) {
        return payload as UpstreamRotationFeed;
      }
      console.log(
        '[check-rotations] Custom ZZZ_ROTATION_FEED_URL response shape did not match normalized schedule schema; exiting gracefully.'
      );
      return null;
    } catch (err) {
      console.log(
        `[check-rotations] Could not reach custom ZZZ_ROTATION_FEED_URL (${err instanceof Error ? err.message : String(err)}); exiting gracefully.`
      );
      return null;
    }
  }

  const [sdRes, daRes, buffsRes, enemiesRes] = await Promise.all([
    fetchJsonWithTimeout(BUHFLIP_SD_URL),
    fetchJsonWithTimeout(BUHFLIP_DA_URL),
    fetchJsonWithTimeout(BUHFLIP_BUFFS_URL),
    fetchJsonWithTimeout(BUHFLIP_ENEMIES_URL),
  ]);

  if (!buffsRes.ok || !enemiesRes.ok || (!sdRes.ok && !daRes.ok)) {
    const errors = [
      !sdRes.ok ? `sd=${sdRes.error}` : null,
      !daRes.ok ? `da=${daRes.error}` : null,
      !buffsRes.ok ? `buffs=${buffsRes.error}` : null,
      !enemiesRes.ok ? `enemies=${enemiesRes.error}` : null,
    ]
      .filter(Boolean)
      .join(', ');
    console.log(
      `[check-rotations] Could not reach upstream rotation source (${errors}); exiting gracefully.`
    );
    return null;
  }

  const feed = buildBuhflipRotationFeed({
    sdPayload: sdRes.ok ? sdRes.data : null,
    daPayload: daRes.ok ? daRes.data : null,
    buffsPayload: buffsRes.data,
    enemiesPayload: enemiesRes.data,
    referenceDate: referenceDateIso,
  });

  if (!feed) {
    console.log(
      '[check-rotations] Upstream rotation payload contained no active rotations; exiting gracefully.'
    );
    return null;
  }

  return feed;
}

// --- Threshold Simulation, Annihilation Simulacrum & Limited Event Helpers ---

export interface TsAsParseResult {
  presets: EndgamePreset[];
  unrecognizedBuffs: string[];
}

export function parseBuhflipThresholdSimulation(
  tsRaw: unknown,
  buffsMap: Record<string, unknown>,
  enemiesMap: Record<string, unknown>,
  sampleBuffs: readonly SampleBuffPreset[],
  referenceDateIso: string
): TsAsParseResult {
  if (!Array.isArray(tsRaw)) return { presets: [], unrecognizedBuffs: [] };
  const presets: EndgamePreset[] = [];
  const unrecognizedBuffs: string[] = [];

  const configs: Array<{
    idx: number;
    subMode: 'easy' | 'hard';
    defaultSubtitle: string;
  }> = [
    { idx: 0, subMode: 'easy', defaultSubtitle: 'Easy Mode' },
    { idx: 1, subMode: 'hard', defaultSubtitle: 'Hard Mode' },
  ];

  for (const cfg of configs) {
    const modeEntry = tsRaw[cfg.idx] as {
      versions?: Record<string, BuhflipPhaseEntry & {
        versionDazeMultBoss?: unknown;
        versionDazeMultEnemy?: unknown;
        versionBuffIDs?: unknown;
      }>;
    } | undefined;
    if (!modeEntry?.versions || typeof modeEntry.versions !== 'object') continue;

    const selected = selectActiveBuhflipPhase(modeEntry.versions, referenceDateIso);
    if (!selected) continue;
    const ver = selected.entry as BuhflipPhaseEntry & {
      versionDazeMultBoss?: unknown;
      versionDazeMultEnemy?: unknown;
      versionBuffIDs?: unknown;
    };
    const subtitle =
      typeof ver.versionName === 'string' && ver.versionName.trim()
        ? ver.versionName.trim()
        : cfg.defaultSubtitle;
    const nodes = (
      ver.versionEnemies as {
        nodes?: Array<{
          sides?: Array<{
            sideElementMult?: unknown;
            waves?: Array<{
              enemies?: Array<{
                id?: string | number;
                type?: number;
                desc?: number;
                customDazeMult?: unknown;
              }>;
            }>;
          } | null>;
        }>;
      } | undefined
    )?.nodes;
    if (!Array.isArray(nodes)) continue;

    const versionBuffIDs = Array.isArray(ver.versionBuffIDs)
      ? (ver.versionBuffIDs as unknown[])
      : [];

    nodes.forEach((node, ni) => {
      const activeSides = (node.sides ?? []).filter(
        (s): s is NonNullable<typeof s> => Boolean(s)
      );
      if (activeSides.length === 0 || activeSides.length > 5) return;

      const slots: EndgameStageSlot[] = activeSides.map((side, si) => {
        const lastWave = side.waves?.[side.waves.length - 1];
        const enemies = lastWave?.enemies ?? [];
        const primary = enemies[enemies.length - 1];
        const primaryId = primary?.id !== undefined ? String(primary.id) : '';
        const primaryInfo = primaryId
          ? (enemiesMap[primaryId] as {
              name?: string;
              baseDaze?: unknown;
              stunTime?: unknown;
              stunMult?: unknown;
            } | undefined)
          : undefined;
        const bossName =
          enemies.length > 1
            ? enemies
                .map((e) => {
                  const eId = e.id !== undefined ? String(e.id) : '';
                  return (
                    (enemiesMap[eId] as { name?: string } | undefined)?.name || eId
                  );
                })
                .join(' & ')
            : primaryInfo?.name || primaryId || `Side ${si + 1}`;

        const { weak, resistant, resistantDmgPct } =
          extractWeakResistantFromMults(side.sideElementMult);
        const baseDazeArr = Array.isArray(primaryInfo?.baseDaze)
          ? primaryInfo.baseDaze
          : [];
        const typeIdx = typeof primary?.type === 'number' ? primary.type : 0;
        const dazeMult =
          primary?.customDazeMult ??
          (typeIdx === 0 ? ver.versionDazeMultBoss : ver.versionDazeMultEnemy);
        const dazeBarPct = computeRelativeDazeBarPct(
          baseDazeArr[typeIdx] ?? baseDazeArr[0],
          dazeMult
        );
        const stunDurationSec = parsePositiveNumber(primaryInfo?.stunTime);
        const stunDmgMultPct = parsePositiveNumber(primaryInfo?.stunMult);
        const matchedMech =
          primary && enemies.length === 1
            ? findMatchingSampleBuff(bossName, sampleBuffs, 'bossMechanic', {
                upstreamEnemyId: primaryId || undefined,
                upstreamDescIndex:
                  typeof primary.desc === 'number' ? primary.desc : undefined,
                weak,
                resistant,
              })
            : null;
        const effects: EffectBlock[] = matchedMech
          ? matchedMech.effects
              .filter((e) => e.type !== 'elementMod')
              .map((e, ei) => ({
                ...e,
                id: e.id ?? `${matchedMech.id}-${ei}`,
                label: e.label ?? matchedMech.name,
              }))
          : [];

        return {
          id: `slot-${si + 1}`,
          name: bossName,
          bossName,
          weak,
          resistant,
          ...(resistantDmgPct !== undefined ? { resistantDmgPct } : {}),
          ...(stunDurationSec !== undefined ? { stunDurationSec } : {}),
          ...(stunDmgMultPct !== undefined ? { stunDmgMultPct } : {}),
          ...(dazeBarPct !== undefined ? { dazeBarPct } : {}),
          effects,
        };
      });

      const nodeBuffIds = Array.isArray(versionBuffIDs[ni])
        ? (versionBuffIDs[ni] as unknown[]).map((id) => String(id))
        : [];
      const buffOptions: SelectableBuffOption[] = nodeBuffIds.map((bid) => {
        const rawArr = buffsMap[bid];
        const rawName =
          Array.isArray(rawArr) && typeof rawArr[0] === 'string'
            ? rawArr[0]
            : bid;
        const matched = findMatchingSampleBuff(rawName, sampleBuffs, 'stageBuff');
        if (!matched) {
          unrecognizedBuffs.push(`TS ${subtitle} Node ${ni + 1}: ${rawName}`);
          return {
            id: normalizeKey(rawName) || bid,
            name: rawName,
            effects: [makeUnrecognizedBuffTodo(rawName, `${cfg.subMode}-${ni}-${bid}`)],
          };
        }
        return {
          id: matched.id,
          name: matched.name,
          effects: matched.effects.map((e, ei) => ({
            ...e,
            id: e.id ?? `${matched.id}-${ei}`,
            label: e.label ?? matched.name,
          })),
        };
      });

      const nodeLabel =
        cfg.subMode === 'hard' && nodes.length === 4 && ni === 2
          ? `Node 3 (Ending A) · ${activeSides.length} Teams`
          : cfg.subMode === 'hard' && nodes.length === 4 && ni === 3
            ? `Node 4 (Ending B) · ${activeSides.length} Teams`
            : `Node ${ni + 1} · ${activeSides.length} Teams`;

      presets.push({
        id: `ts-${cfg.subMode}-node-${ni + 1}`,
        mode: 'threshold-simulation',
        subMode: cfg.subMode,
        nodeIndex: ni + 1,
        nodeLabel,
        name: `Threshold Simulation · ${subtitle} · Node ${ni + 1}`,
        subtitle,
        version: selected.key,
        updatedAt: referenceDateIso,
        ...(selected.startDate ? { startDate: selected.startDate } : {}),
        active: true,
        teamCount: activeSides.length as 1 | 2 | 3 | 4 | 5,
        slots,
        buffOptions,
        allowDuplicateBuffOptions: true,
      });
    });
  }

  return { presets, unrecognizedBuffs };
}

export function parseBuhflipAnnihilationSimulacrum(
  asRaw: unknown,
  buffsMap: Record<string, unknown>,
  enemiesMap: Record<string, unknown>,
  sampleBuffs: readonly SampleBuffPreset[],
  characters: readonly Character[],
  existingRotations: readonly EndgamePreset[],
  referenceDateIso: string
): TsAsParseResult {
  if (!asRaw || typeof asRaw !== 'object' || Array.isArray(asRaw)) {
    return { presets: [], unrecognizedBuffs: [] };
  }
  const versions = asRaw as Record<
    string,
    BuhflipPhaseEntry & {
      versionAgentIDs?: string[];
      versionDazeMult?: number[];
    }
  >;
  const selected = selectActiveBuhflipPhase(versions, referenceDateIso);
  if (!selected) return { presets: [], unrecognizedBuffs: [] };
  const ver = selected.entry as BuhflipPhaseEntry & {
    versionAgentIDs?: string[];
    versionDazeMult?: number[];
  };

  const unrecognizedBuffs: string[] = [];
  const charByNorm = new Map<string, Character>();
  for (const c of characters) {
    charByNorm.set(normalizeKey(c.id), c);
    charByNorm.set(normalizeKey(c.name), c);
  }

  const existingExtreme = existingRotations.find((r) => r.id === 'as-extreme');
  const existingTrialByChar = new Map<string, TrialAgentBuffEntry>(
    (existingExtreme?.trialAgentBuffs ?? []).map((tb) => [tb.characterId, tb])
  );

  const allowedCharacterIds: string[] = [];
  const trialAgentBuffs: TrialAgentBuffEntry[] = [];
  for (const aid of ver.versionAgentIDs ?? []) {
    const rawInfo = buffsMap[aid];
    if (!Array.isArray(rawInfo)) continue;
    const displayName = typeof rawInfo[0] === 'string' ? rawInfo[0] : aid;
    const slug = typeof rawInfo[1] === 'string' ? rawInfo[1] : '';
    const buffHtml = typeof rawInfo[2] === 'string' ? rawInfo[2] : null;
    const matchedChar =
      charByNorm.get(normalizeKey(slug)) ??
      charByNorm.get(normalizeKey(displayName));
    if (!matchedChar) {
      unrecognizedBuffs.push(`AS ${selected.key} trial agent: ${displayName} (${slug})`);
      continue;
    }
    allowedCharacterIds.push(matchedChar.id);
    if (buffHtml) {
      const cleanDesc = stripHtmlToText(buffHtml);
      const prev = existingTrialByChar.get(matchedChar.id);
      if (prev && normalizeKey(prev.description) === normalizeKey(cleanDesc)) {
        trialAgentBuffs.push(prev);
      } else {
        unrecognizedBuffs.push(
          `AS ${selected.key} trial buff (${matchedChar.name}): ${cleanDesc}`
        );
        trialAgentBuffs.push({
          characterId: matchedChar.id,
          characterName: matchedChar.name,
          description: cleanDesc,
          effects: [
            makeUnrecognizedBuffTodo(
              `${matchedChar.name} Trial Buff`,
              `as-${matchedChar.id}`
            ),
          ],
        });
      }
    }
  }

  const rawEnemies = Array.isArray(ver.versionEnemies)
    ? (ver.versionEnemies as Array<{
        id?: string | number;
        type?: number;
        desc?: number;
      }>)
    : [];
  const buildSlots = (includeTrialBuffs: boolean): EndgameStageSlot[] =>
    rawEnemies.map((enemyRef, idx) => {
      const enemyId = enemyRef?.id !== undefined ? String(enemyRef.id) : '';
      const enemyInfo = enemyId
        ? (enemiesMap[enemyId] as {
            name?: string;
            elementMult?: unknown;
            baseDaze?: unknown;
            stunTime?: unknown;
            stunMult?: unknown;
          } | undefined)
        : undefined;
      const bossName = enemyInfo?.name || enemyId || `Boss ${idx + 1}`;
      const { weak, resistant, resistantDmgPct } = extractWeakResistantFromMults(
        enemyInfo?.elementMult
      );
      const matchedMech = findMatchingSampleBuff(
        bossName,
        sampleBuffs,
        'bossMechanic',
        {
          upstreamEnemyId: enemyId || undefined,
          upstreamDescIndex: typeof enemyRef?.desc === 'number' ? enemyRef.desc : 0,
          weak,
          resistant,
        }
      );
      if (!matchedMech) {
        unrecognizedBuffs.push(`AS ${selected.key} boss mechanic: ${bossName} (${enemyId})`);
      }
      const profile = findBossCombatProfile(bossName, sampleBuffs, {
        upstreamEnemyId: enemyId || undefined,
        weak,
        resistant,
      });
      const baseDazeArr = Array.isArray(enemyInfo?.baseDaze)
        ? enemyInfo.baseDaze
        : [];
      const dazeBarPct =
        computeRelativeDazeBarPct(baseDazeArr[0], ver.versionDazeMult?.[idx]) ??
        profile.dazeBarPct;
      const baseEffects: EffectBlock[] = matchedMech
        ? matchedMech.effects
            .filter((e) => e.type !== 'elementMod')
            .map((e) => ({ ...e }))
        : [];
      const trialEffects: EffectBlock[] = includeTrialBuffs
        ? trialAgentBuffs.flatMap((tb) =>
            tb.effects.map((e) => ({
              ...e,
              id: `${e.id ?? tb.characterId}-s${idx + 1}`,
            }))
          )
        : [];
      return {
        id: `slot-${idx + 1}`,
        name: bossName,
        bossName,
        weak,
        resistant,
        ...(resistantDmgPct !== undefined ? { resistantDmgPct } : {}),
        stunDurationSec:
          parsePositiveNumber(enemyInfo?.stunTime) ?? profile.stunDurationSec ?? 12,
        stunDmgMultPct:
          parsePositiveNumber(enemyInfo?.stunMult) ?? profile.stunDmgMultPct ?? 150,
        ...(dazeBarPct !== undefined ? { dazeBarPct } : {}),
        effects: [...baseEffects, ...trialEffects],
      };
    });

  const presets: EndgamePreset[] = [];
  if (rawEnemies.length > 0 && rawEnemies.length <= 5) {
    const teamCount = rawEnemies.length as 1 | 2 | 3 | 4 | 5;
    presets.push({
      id: 'as-standard',
      mode: 'annihilation-simulacrum',
      subMode: 'standard',
      name: 'Annihilation Simulacrum · Standard',
      subtitle: ver.versionName ?? `AS ${selected.key}`,
      version: selected.key,
      updatedAt: referenceDateIso,
      ...(selected.startDate ? { startDate: selected.startDate } : {}),
      active: true,
      teamCount,
      allowAgentReuseAcrossSlots: true,
      trialInvestmentMode: 'm0w1',
      slots: buildSlots(false),
    });
    presets.push({
      id: 'as-extreme',
      mode: 'annihilation-simulacrum',
      subMode: 'extreme',
      name: 'Annihilation Simulacrum · Extreme',
      subtitle: `${ver.versionName ?? `AS ${selected.key}`} · ${allowedCharacterIds.length} Trial Pool`,
      version: selected.key,
      updatedAt: referenceDateIso,
      ...(selected.startDate ? { startDate: selected.startDate } : {}),
      active: true,
      teamCount,
      allowAgentReuseAcrossSlots: true,
      trialInvestmentMode: 'm0w1',
      allowedCharacterIds,
      trialAgentBuffs,
      slots: buildSlots(true),
    });
  }

  return { presets, unrecognizedBuffs };
}

export interface PruneEventsResult {
  catalog: LimitedEventsCatalog;
  prunedEvents: Array<{ id: string; name: string; endDate: string }>;
  changed: boolean;
}

export function pruneExpiredLimitedEvents(
  catalog: LimitedEventsCatalog,
  todayIso: string
): PruneEventsResult {
  const kept = [];
  const prunedEvents: Array<{ id: string; name: string; endDate: string }> = [];
  for (const ev of catalog.events) {
    if (parseIsoDateUtc(ev.endDate) && addDaysIso(ev.endDate, 1) < todayIso) {
      prunedEvents.push({ id: ev.id, name: ev.name, endDate: ev.endDate });
    } else {
      kept.push(ev);
    }
  }
  const changed = prunedEvents.length > 0;
  return {
    catalog: changed
      ? {
          schemaVersion: 1,
          updatedAt: todayIso,
          events: kept,
        }
      : catalog,
    prunedEvents,
    changed,
  };
}

export interface DetectedWikiCombatEvent {
  title: string;
  url: string;
  startDate?: string;
  endDate?: string;
  type?: string;
}

export async function discoverOngoingWikiCombatEvents(
  existingCatalog: LimitedEventsCatalog
): Promise<DetectedWikiCombatEvent[]> {
  try {
    const existingKeys = new Set(
      existingCatalog.events.flatMap((e) => [
        normalizeKey(e.name),
        normalizeKey(e.slug),
        normalizeKey(e.id),
      ])
    );
    const listUrl = `${ZZZ_WIKI_API_URL}?action=query&list=categorymembers&cmtitle=Category:Ongoing_Events&cmlimit=30&format=json`;
    const listRes = await fetchJsonWithTimeout(listUrl);
    if (!listRes.ok) return [];
    const members =
      ((listRes.data as { query?: { categorymembers?: Array<{ title?: string }> } })
        ?.query?.categorymembers ?? []);
    const candidateTitles = members
      .map((m) => m.title?.trim())
      .filter((t): t is string => Boolean(t) && !existingKeys.has(normalizeKey(t!)));
    if (candidateTitles.length === 0) return [];

    const titlesParam = encodeURIComponent(candidateTitles.slice(0, 15).join('|'));
    const revUrl = `${ZZZ_WIKI_API_URL}?action=query&titles=${titlesParam}&prop=revisions&rvprop=content&format=json`;
    const revRes = await fetchJsonWithTimeout(revUrl);
    if (!revRes.ok) return [];
    const pages =
      ((revRes.data as {
        query?: {
          pages?: Record<
            string,
            { title?: string; revisions?: Array<{ '*'?: string }> }
          >;
        };
      })?.query?.pages ?? {});

    const detected: DetectedWikiCombatEvent[] = [];
    for (const page of Object.values(pages)) {
      const title = page.title?.trim();
      const content = page.revisions?.[0]?.['*'] ?? '';
      if (!title || !content) continue;
      const typeMatch = content.match(/\|\s*type\s*=\s*([^\n|]+)/i);
      const typeStr = typeMatch?.[1]?.trim() ?? '';
      const isCombat =
        /combat/i.test(typeStr) ||
        /\bCombat\s+(?:Commission|Event|Challenge)\b/i.test(content);
      if (!isCombat) continue;
      const startMatch = content.match(/\|\s*time_start\s*=\s*(\d{4}-\d{2}-\d{2})/i);
      const endMatch = content.match(/\|\s*time_end\s*=\s*(\d{4}-\d{2}-\d{2})/i);
      detected.push({
        title,
        url: `https://zenless-zone-zero.fandom.com/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
        ...(startMatch?.[1] ? { startDate: startMatch[1] } : {}),
        ...(endMatch?.[1] ? { endDate: endMatch[1] } : {}),
        ...(typeStr ? { type: typeStr } : {}),
      });
    }
    return detected;
  } catch {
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
  const dateIdx = args.indexOf('--date');
  const rawDateArg =
    dateIdx !== -1 && args[dateIdx + 1] ? args[dateIdx + 1]!.trim() : null;
  if (rawDateArg && !parseIsoDateUtc(rawDateArg)) {
    throw new Error(
      `Invalid --date "${rawDateArg}". Expected YYYY-MM-DD.`
    );
  }
  const referenceDate = rawDateArg ?? new Date().toISOString().slice(0, 10);

  const rotationsPath = path.join(rootDir, 'data', 'rotations.json');
  const sampleBuffsPath = path.join(rootDir, 'data', 'sampleBuffs.json');
  const changelogPath = path.join(rootDir, 'data', 'changelog.json');
  const eventsPath = path.join(rootDir, 'data', 'events.json');
  const charsPath = path.join(rootDir, 'data', 'characters.json');

  const currentCatalog = JSON.parse(
    fs.readFileSync(rotationsPath, 'utf8')
  ) as RotationsCatalog;
  const sampleBuffsCatalog = JSON.parse(
    fs.readFileSync(sampleBuffsPath, 'utf8')
  ) as SampleBuffsCatalog;
  const currentChangelog = JSON.parse(
    fs.readFileSync(changelogPath, 'utf8')
  ) as ChangelogCatalog;
  const currentEvents: LimitedEventsCatalog = fs.existsSync(eventsPath)
    ? (JSON.parse(fs.readFileSync(eventsPath, 'utf8')) as LimitedEventsCatalog)
    : { schemaVersion: 1, updatedAt: referenceDate, events: [] };
  const characters: Character[] = fs.existsSync(charsPath)
    ? (JSON.parse(fs.readFileSync(charsPath, 'utf8')) as Character[])
    : [];

  // Prune expired limited-time events
  const pruneResult = pruneExpiredLimitedEvents(currentEvents, referenceDate);
  let eventsChanged = pruneResult.changed;
  let extraReportSections: string[] = [];
  if (pruneResult.prunedEvents.length > 0) {
    extraReportSections.push(
      [
        '### Pruned Expired Limited-Time Events',
        ...pruneResult.prunedEvents.map(
          (ev) => `- Removed **${ev.name}** (ended ${ev.endDate})`
        ),
      ].join('\n')
    );
  }

  let upstreamFeed: UpstreamRotationFeed | null = null;
  let tsAsPresets: EndgamePreset[] = [];
  let tsAsUnrecognized: string[] = [];
  if (fixturePath) {
    upstreamFeed = JSON.parse(
      fs.readFileSync(fixturePath, 'utf8')
    ) as UpstreamRotationFeed;
  } else {
    upstreamFeed = await fetchUpstreamRotationFeed(referenceDate);
    // Also fetch TS, AS, and Wiki ongoing combat events when running live
    const [tsRes, asRes, buffsRes, enemiesRes, detectedEvents] = await Promise.all([
      fetchJsonWithTimeout(BUHFLIP_TS_URL),
      fetchJsonWithTimeout(BUHFLIP_AS_URL),
      fetchJsonWithTimeout(BUHFLIP_BUFFS_URL),
      fetchJsonWithTimeout(BUHFLIP_ENEMIES_URL),
      discoverOngoingWikiCombatEvents(pruneResult.catalog),
    ]);
    if (buffsRes.ok && enemiesRes.ok) {
      const buffsMap = buffsRes.data as Record<string, unknown>;
      const enemiesMap = enemiesRes.data as Record<string, unknown>;
      if (tsRes.ok) {
        const tsParsed = parseBuhflipThresholdSimulation(
          tsRes.data,
          buffsMap,
          enemiesMap,
          sampleBuffsCatalog.buffs,
          referenceDate
        );
        tsAsPresets.push(...tsParsed.presets);
        tsAsUnrecognized.push(...tsParsed.unrecognizedBuffs);
      }
      if (asRes.ok) {
        const asParsed = parseBuhflipAnnihilationSimulacrum(
          asRes.data,
          buffsMap,
          enemiesMap,
          sampleBuffsCatalog.buffs,
          characters,
          currentCatalog.rotations,
          referenceDate
        );
        tsAsPresets.push(...asParsed.presets);
        tsAsUnrecognized.push(...asParsed.unrecognizedBuffs);
      }
    }
    if (detectedEvents.length > 0) {
      extraReportSections.push(
        [
          '### Detected Ongoing Combat Events (Wiki)',
          ...detectedEvents.map(
            (ev) =>
              `- **${ev.title}** (${ev.type ?? 'Event'}${ev.startDate ? `, ${ev.startDate}` : ''}${ev.endDate ? ` – ${ev.endDate}` : ''}) — ${ev.url}`
          ),
        ].join('\n')
      );
    }
  }

  const nextVersion = suggestNextPatchVersion(currentChangelog.latestVersion);
  let nextRotationsCatalog = currentCatalog;
  let changed = false;
  let prBody = '';
  let changelogEntry: ChangelogEntry | null = null;
  let summaryLines: string[] = [];
  let unrecognizedCount = 0;

  if (upstreamFeed) {
    const result = reconcileUpstreamRotations(
      currentCatalog,
      sampleBuffsCatalog,
      upstreamFeed,
      { date: referenceDate, nextVersion }
    );
    nextRotationsCatalog = result.updatedCatalog;
    changed = result.changed;
    prBody = result.prBody;
    changelogEntry = result.changelogEntry;
    summaryLines = [...result.summaryLines];
    unrecognizedCount = result.unrecognizedBuffs.length;
  }

  if (tsAsPresets.length > 0) {
    const nextList = nextRotationsCatalog.rotations.slice();
    let tsAsChanged = false;
    for (const incomingPreset of tsAsPresets) {
      const idx = nextList.findIndex((r) => r.id === incomingPreset.id);
      const existing = idx >= 0 ? nextList[idx] : undefined;
      if (
        !existing ||
        presetSignature(existing) !== presetSignature(incomingPreset) ||
        JSON.stringify(existing.allowedCharacterIds ?? []) !==
          JSON.stringify(incomingPreset.allowedCharacterIds ?? [])
      ) {
        tsAsChanged = true;
        summaryLines.push(
          `Updated **${incomingPreset.name}** (${incomingPreset.slots.map((s) => s.name).join(' / ')})`
        );
        if (idx >= 0) nextList[idx] = incomingPreset;
        else nextList.push(incomingPreset);
      }
    }
    if (tsAsChanged) {
      changed = true;
      nextRotationsCatalog = {
        schemaVersion: 1,
        updatedAt: referenceDate,
        rotations: nextList,
      };
    }
    unrecognizedCount += tsAsUnrecognized.length;
    if (tsAsUnrecognized.length > 0) {
      extraReportSections.push(
        [
          '### Unrecognized TS/AS Buffs or Trial Agents',
          ...tsAsUnrecognized.map((item) => `- [ ] ${item}`),
        ].join('\n')
      );
    }
  }

  if (!changed && !eventsChanged && extraReportSections.length === 0) {
    console.log('[check-rotations] Canonical rotations and events are already up to date.');
    return;
  }

  if (prBodyOut) {
    const finalBody = [
      prBody || `## Automated Endgame & Event Sync (${referenceDate})`,
      ...extraReportSections,
    ]
      .filter(Boolean)
      .join('\n\n');
    fs.mkdirSync(path.dirname(prBodyOut), { recursive: true });
    fs.writeFileSync(prBodyOut, finalBody, 'utf8');
  }

  console.log(
    `[check-rotations] Detected ${summaryLines.length} rotation update(s), ${pruneResult.prunedEvents.length} pruned event(s) (unrecognized buffs: ${unrecognizedCount}).`
  );

  if (dryRun) {
    console.log('[check-rotations] --dry-run enabled; skipping disk writes.');
    return;
  }

  if (changed) {
    fs.writeFileSync(
      rotationsPath,
      `${JSON.stringify(nextRotationsCatalog, null, 2)}\n`,
      'utf8'
    );
    if (changelogEntry) {
      const nextChangelog: ChangelogCatalog = {
        schemaVersion: 1,
        latestVersion: changelogEntry.version,
        entries: [changelogEntry, ...currentChangelog.entries],
      };
      fs.writeFileSync(
        changelogPath,
        `${JSON.stringify(nextChangelog, null, 2)}\n`,
        'utf8'
      );
    }
  }
  if (eventsChanged) {
    fs.writeFileSync(
      eventsPath,
      `${JSON.stringify(pruneResult.catalog, null, 2)}\n`,
      'utf8'
    );
  }
  console.log('[check-rotations] Sync complete.');
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  void runCli();
}
