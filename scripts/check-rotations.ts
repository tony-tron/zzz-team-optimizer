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
  buffNames?: string[];
}

export interface UpstreamRotationInput {
  id?: string;
  mode: EndgameMode;
  name?: string;
  version?: string;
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

const VALID_ATTR_SET = new Set<string>(ATTRIBUTES);

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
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

function findMatchingSampleBuff(
  rawName: string,
  sampleBuffs: readonly SampleBuffPreset[]
): SampleBuffPreset | null {
  const needle = normalizeKey(rawName);
  if (!needle) return null;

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
      effectLabels: s.effects.map((e) => e.label ?? e.id ?? e.type),
    })),
    buffOptions: (preset.buffOptions ?? []).map((b) => b.name).sort(),
  });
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
    const mappedSlots: EndgameStageSlot[] = incoming.slots.map((slot, idx) => {
      const weak = normalizeAttributes(slot.weak);
      const resistant = normalizeAttributes(slot.resistant).filter(
        (attr) => !weak.includes(attr)
      );

      const effects: EffectBlock[] = [];
      const buffCandidates = [
        ...(slot.buffNames ?? []),
        ...(slot.bossName ? [slot.bossName] : []),
      ];

      for (const buffName of buffCandidates) {
        const matched = findMatchingSampleBuff(buffName, sampleBuffsCatalog.buffs);
        if (matched) {
          effects.push(...cloneEffectBlocks(matched.effects));
        } else {
          unrecognizedBuffs.push(`${incoming.mode} / ${slot.name}: ${buffName}`);
          effects.push(makeUnrecognizedBuffTodo(buffName, `s${idx + 1}`));
        }
      }

      return {
        id: existing?.slots[idx]?.id ?? `slot-${idx + 1}`,
        name: slot.name,
        ...(slot.bossName ? { bossName: slot.bossName } : {}),
        weak,
        resistant,
        effects,
      };
    });

    const mappedBuffOptions: SelectableBuffOption[] | undefined =
      incoming.buffOptions && incoming.buffOptions.length > 0
        ? incoming.buffOptions.map((opt, idx) => {
            const matched = findMatchingSampleBuff(opt.name, sampleBuffsCatalog.buffs);
            if (!matched) {
              unrecognizedBuffs.push(`${incoming.mode} selectable buff: ${opt.name}`);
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
      version: upstreamFeed.version ?? existing?.version ?? nextVersion,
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

async function fetchUpstreamRotationFeed(): Promise<UpstreamRotationFeed | null> {
  const feedUrl =
    process.env.ZZZ_ROTATION_FEED_URL?.trim() ||
    'https://api.hakush.in/zzz/data/shiyu.json';

  try {
    const response = await fetch(feedUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.log(
        `[check-rotations] Upstream endpoint returned HTTP ${response.status}; exiting gracefully without changes.`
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
      '[check-rotations] Upstream response shape did not match normalized schedule schema; exiting gracefully.'
    );
    return null;
  } catch (err) {
    console.log(
      `[check-rotations] Could not reach upstream rotation source (${err instanceof Error ? err.message : String(err)}); exiting gracefully.`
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
    upstreamFeed = await fetchUpstreamRotationFeed();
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
    { nextVersion }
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
