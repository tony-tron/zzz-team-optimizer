import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ATTRIBUTES,
  type Attribute,
  type ChangelogCatalog,
  type ChangelogEntry,
  type EffectBlock,
  type EndgameMode,
  type EndgamePreset,
  type EndgameStageSlot,
  type RotationsCatalog,
  type SampleBuffPreset,
  type SampleBuffsCatalog,
  type SelectableBuffOption,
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
const BUHFLIP_BUFFS_URL = `${BUHFLIP_BASE_URL}/assets/zzz/buffs.json`;
const BUHFLIP_ENEMIES_URL = `${BUHFLIP_BASE_URL}/assets/zzz/enemies.json`;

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
      // Trial Mode always consists of the first 3 bosses; the 4th entry (when present) is Adversity Mode.
      const trialEnemies = rawEnemies.slice(0, 3);
      if (trialEnemies.length > 0) {
        const slots: UpstreamRotationSlotInput[] = trialEnemies.map(
          (enemyRef, idx) => {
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
          }
        );

        const buffIds = Array.isArray(selectedDa.entry.versionBuffIDs)
          ? selectedDa.entry.versionBuffIDs.map((id) => String(id))
          : [];
        const buffOptions = buffIds
          .map((id) => extractBuhflipBuffInfo(id, buffsMap))
          .filter((b): b is { name: string; description?: string } => b !== null);

        rotations.push({
          mode: 'deadly-assault',
          name: 'Deadly Assault',
          version: selectedDa.key,
          ...(selectedDa.startDate ? { startDate: selectedDa.startDate } : {}),
          ...(selectedDa.endDate ? { endDate: selectedDa.endDate } : {}),
          slots,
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

function presetSignature(preset: EndgamePreset): string {
  return JSON.stringify({
    mode: preset.mode,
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
  const summaryLines: string[] = [];
  let changed = false;

  for (const incoming of upstreamFeed.rotations) {
    if (!incoming || !Array.isArray(incoming.slots) || incoming.slots.length === 0) {
      continue;
    }

    const existingIdx = nextRotations.findIndex(
      (r) =>
        (incoming.id && r.id === incoming.id) ||
        (r.active && r.mode === incoming.mode)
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
              unrecognizedBuffs.push(
                `${incoming.mode} selectable buff: ${opt.name}${opt.description ? ` — ${opt.description}` : ''}`
              );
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

    const candidatePreset: EndgamePreset = {
      id: existing?.id ?? incoming.id ?? `${incoming.mode}-${today}`,
      mode: incoming.mode,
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
        : {}),
    };

    if (!existing || presetSignature(existing) !== presetSignature(candidatePreset)) {
      changed = true;
      summaryLines.push(
        `Updated **${candidatePreset.name}** (${candidatePreset.slots.map((s) => s.name).join(' / ')})`
      );
      if (existingIdx >= 0) {
        nextRotations[existingIdx] = candidatePreset;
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

  const currentCatalog = JSON.parse(
    fs.readFileSync(rotationsPath, 'utf8')
  ) as RotationsCatalog;
  const sampleBuffsCatalog = JSON.parse(
    fs.readFileSync(sampleBuffsPath, 'utf8')
  ) as SampleBuffsCatalog;
  const currentChangelog = JSON.parse(
    fs.readFileSync(changelogPath, 'utf8')
  ) as ChangelogCatalog;

  let upstreamFeed: UpstreamRotationFeed | null = null;
  if (fixturePath) {
    upstreamFeed = JSON.parse(
      fs.readFileSync(fixturePath, 'utf8')
    ) as UpstreamRotationFeed;
  } else {
    upstreamFeed = await fetchUpstreamRotationFeed(referenceDate);
  }

  if (!upstreamFeed) {
    console.log('[check-rotations] No upstream schedule update applied.');
    return;
  }

  const nextVersion = suggestNextPatchVersion(currentChangelog.latestVersion);
  const result = reconcileUpstreamRotations(
    currentCatalog,
    sampleBuffsCatalog,
    upstreamFeed,
    { date: referenceDate, nextVersion }
  );

  if (!result.changed) {
    console.log('[check-rotations] Canonical rotations are already up to date.');
    return;
  }

  console.log(
    `[check-rotations] Detected ${result.summaryLines.length} rotation update(s) (unrecognized buffs: ${result.unrecognizedBuffs.length}).`
  );

  if (prBodyOut) {
    fs.mkdirSync(path.dirname(prBodyOut), { recursive: true });
    fs.writeFileSync(prBodyOut, result.prBody, 'utf8');
  }

  if (dryRun) {
    console.log('[check-rotations] --dry-run enabled; skipping disk writes.');
    return;
  }

  fs.writeFileSync(
    rotationsPath,
    `${JSON.stringify(result.updatedCatalog, null, 2)}\n`,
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
  console.log('[check-rotations] Updated data/rotations.json and data/changelog.json.');
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  void runCli();
}
