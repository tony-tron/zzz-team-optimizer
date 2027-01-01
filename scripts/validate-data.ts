import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  compileEffectBlocks,
  previewEffectBlock,
} from '../src/engine/effectCompiler';
import { lintFormula } from '../src/engine/expression';
import {
  ANOMALY_SUBTYPE_ASSET_PATHS,
  ATTRIBUTE_ASSET_PATHS,
  SPECIALTY_ASSET_PATHS,
} from '../src/icons/assetPaths';
import {
  validateCharacterSchema,
  validateEffectBlockArray,
} from '../src/schema';
import {
  ATTRIBUTES,
  type ChangelogCategory,
  type ChangelogCatalog,
  type Character,
  type EffectBlock,
  type EndgameMode,
  type InvestmentTierModifier,
  type LimitedEventsCatalog,
  type RotationsCatalog,
  type SampleBuffCategory,
  type SampleBuffsCatalog,
} from '../src/types';

export interface DataValidationReport {
  ok: boolean;
  checkedCharacters: number;
  checkedRotations: number;
  checkedEvents: number;
  checkedSampleBuffs: number;
  checkedChangelogEntries: number;
  checkedAssets: number;
  errors: string[];
  warnings: string[];
}

const VALID_ATTRIBUTES = new Set<string>(ATTRIBUTES);
const VALID_ENDGAME_MODES = new Set<EndgameMode>([
  'shiyu-frontier-4',
  'shiyu-frontier-5',
  'deadly-assault',
  'threshold-simulation',
  'annihilation-simulacrum',
  'event',
  'custom',
]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_SAMPLE_BUFF_CATEGORIES = new Set<SampleBuffCategory>([
  'stageBuff',
  'bossMechanic',
]);
const VALID_CHANGELOG_CATEGORIES = new Set<ChangelogCategory>([
  'characters',
  'balance',
  'engine',
  'rotations',
  'ui',
]);
const REQUIRED_PWA_PUBLIC_ASSETS = [
  'favicon.svg',
  'apple-touch-icon.png',
  'pwa-192x192.png',
  'pwa-512x512.png',
  'pwa-maskable-512x512.png',
] as const;

function readJsonFile<T>(filePath: string, errors: string[]): T | null {
  if (!fs.existsSync(filePath)) {
    errors.push(`Missing required data file: ${filePath}`);
    return null;
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch (err) {
    errors.push(
      `Invalid JSON in ${filePath}: ${err instanceof Error ? err.message : String(err)}`
    );
    return null;
  }
}

const FATAL_WARNING_CODES = new Set<string>([
  'PRECEDENCE_ADD_COMPARISON',
  'PRECEDENCE_ADD_TERNARY',
]);

function validateEffectListStrict(
  blocks: unknown,
  label: string,
  errors: string[],
  warnings: string[],
  selfCharacterName?: string
): void {
  for (const structuralError of validateEffectBlockArray(blocks, label)) {
    errors.push(structuralError);
  }
  if (!Array.isArray(blocks)) return;

  blocks.forEach((rawBlock, idx) => {
    const block = rawBlock as EffectBlock;
    const itemLabel = `${label}[${idx}]`;

    if (block && block.type === 'formula') {
      const diagnostics = lintFormula(block.expression, 'team');
      for (const diag of diagnostics) {
        if (diag.severity === 'error' || FATAL_WARNING_CODES.has(diag.code)) {
          errors.push(
            `${itemLabel} (${diag.code} ${diag.severity}): ${diag.message}`
          );
        } else if (diag.severity === 'warning') {
          warnings.push(`${itemLabel} (${diag.code}): ${diag.message}`);
        }
      }
      return;
    }

    try {
      const preview = previewEffectBlock(block, { selfCharacterName });
      for (const diag of preview.diagnostics) {
        if (diag.severity === 'error' || FATAL_WARNING_CODES.has(diag.code)) {
          errors.push(
            `${itemLabel} compiled formula (${diag.code} ${diag.severity}): ${diag.message}`
          );
        } else if (diag.severity === 'warning') {
          warnings.push(
            `${itemLabel} compiled formula (${diag.code}): ${diag.message}`
          );
        }
      }
      compileEffectBlocks([block], { selfCharacterName });
    } catch (err) {
      errors.push(
        `${itemLabel} failed to compile: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  });
}

function extractInvestmentBlocks(
  entry: InvestmentTierModifier | EffectBlock[] | undefined
): EffectBlock[] | null {
  if (entry === undefined) return null;
  if (Array.isArray(entry)) return entry;
  if (entry && typeof entry === 'object' && Array.isArray(entry.effects)) {
    return entry.effects;
  }
  return null;
}

export function validateRepositoryData(
  rootDir = process.cwd()
): DataValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const dataDir = path.join(rootDir, 'data');
  const publicDir = path.join(rootDir, 'public');

  // 1. Validate data/characters.json
  const charactersRaw = readJsonFile<unknown>(
    path.join(dataDir, 'characters.json'),
    errors
  );
  const characterIds = new Set<string>();
  let checkedCharacters = 0;

  if (charactersRaw !== null) {
    if (!Array.isArray(charactersRaw) || charactersRaw.length === 0) {
      errors.push('data/characters.json must be a non-empty array of agents.');
    } else {
      for (let i = 0; i < charactersRaw.length; i++) {
        const char = charactersRaw[i] as Character;
        checkedCharacters++;
        const charLabel =
          char && typeof char.id === 'string' && char.id.trim().length > 0
            ? char.id
            : `characters[${i}]`;

        if (char && typeof char.id === 'string') {
          if (characterIds.has(char.id)) {
            errors.push(`Duplicate character id in data/characters.json: "${char.id}".`);
          }
          characterIds.add(char.id);
        }

        const schemaErrors = validateCharacterSchema(char);
        for (const err of schemaErrors) {
          errors.push(`characters.json[${charLabel}]: ${err}`);
        }

        if (char && typeof char.name === 'string') {
          validateEffectListStrict(
            char.synergyBonus,
            `characters.json[${charLabel}].synergyBonus`,
            errors,
            warnings,
            char.name
          );
          validateEffectListStrict(
            char.teamSynergy,
            `characters.json[${charLabel}].teamSynergy`,
            errors,
            warnings,
            char.name
          );

          if (char.investmentModifiers) {
            const sigBlocks = extractInvestmentBlocks(
              char.investmentModifiers.sigWEngine
            );
            if (sigBlocks) {
              validateEffectListStrict(
                sigBlocks,
                `characters.json[${charLabel}].investmentModifiers.sigWEngine`,
                errors,
                warnings,
                char.name
              );
            }
            if (char.investmentModifiers.wEnginePhases) {
              for (const [tierKey, tierVal] of Object.entries(
                char.investmentModifiers.wEnginePhases
              )) {
                const tierBlocks = extractInvestmentBlocks(
                  tierVal as InvestmentTierModifier | EffectBlock[] | undefined
                );
                if (tierBlocks) {
                  validateEffectListStrict(
                    tierBlocks,
                    `characters.json[${charLabel}].investmentModifiers.wEnginePhases.${tierKey}`,
                    errors,
                    warnings,
                    char.name
                  );
                }
              }
            }
            if (char.investmentModifiers.mindscapes) {
              for (const [tierKey, tierVal] of Object.entries(
                char.investmentModifiers.mindscapes
              )) {
                const tierBlocks = extractInvestmentBlocks(
                  tierVal as InvestmentTierModifier | EffectBlock[] | undefined
                );
                if (tierBlocks) {
                  validateEffectListStrict(
                    tierBlocks,
                    `characters.json[${charLabel}].investmentModifiers.mindscapes.${tierKey}`,
                    errors,
                    warnings,
                    char.name
                  );
                }
              }
            }
            if (char.investmentModifiers.potentials) {
              for (const [tierKey, tierVal] of Object.entries(
                char.investmentModifiers.potentials
              )) {
                const tierBlocks = extractInvestmentBlocks(
                  tierVal as InvestmentTierModifier | EffectBlock[] | undefined
                );
                if (tierBlocks) {
                  validateEffectListStrict(
                    tierBlocks,
                    `characters.json[${charLabel}].investmentModifiers.potentials.${tierKey}`,
                    errors,
                    warnings,
                    char.name
                  );
                }
              }
            }
          }
        }
      }
    }
  }

  // 2. Validate data/rotations.json
  const rotationsRaw = readJsonFile<RotationsCatalog>(
    path.join(dataDir, 'rotations.json'),
    errors
  );
  let checkedRotations = 0;

  if (rotationsRaw !== null) {
    if (rotationsRaw.schemaVersion !== 1) {
      errors.push('data/rotations.json schemaVersion must equal 1.');
    }
    if (typeof rotationsRaw.updatedAt !== 'string' || !rotationsRaw.updatedAt.trim()) {
      errors.push('data/rotations.json updatedAt must be a non-empty string.');
    }
    if (!Array.isArray(rotationsRaw.rotations) || rotationsRaw.rotations.length === 0) {
      errors.push('data/rotations.json rotations must be a non-empty array.');
    } else {
      const presetIds = new Set<string>();
      for (const preset of rotationsRaw.rotations) {
        checkedRotations++;
        const presetLabel = preset?.id || `rotations[${checkedRotations - 1}]`;
        if (!preset?.id || typeof preset.id !== 'string') {
          errors.push(`rotations.json[${presetLabel}]: id must be a non-empty string.`);
        } else if (presetIds.has(preset.id)) {
          errors.push(`rotations.json: duplicate preset id "${preset.id}".`);
        } else {
          presetIds.add(preset.id);
        }

        if (!VALID_ENDGAME_MODES.has(preset.mode)) {
          errors.push(
            `rotations.json[${presetLabel}]: invalid mode "${String(preset.mode)}".`
          );
        }
        if (typeof preset.name !== 'string' || !preset.name.trim()) {
          errors.push(`rotations.json[${presetLabel}]: name must be non-empty.`);
        }
        if (
          typeof preset.teamCount !== 'number' ||
          !Number.isInteger(preset.teamCount) ||
          preset.teamCount < 1 ||
          preset.teamCount > 5
        ) {
          errors.push(
            `rotations.json[${presetLabel}]: teamCount must be an integer between 1 and 5.`
          );
        }

        if (!Array.isArray(preset.slots) || preset.slots.length !== preset.teamCount) {
          errors.push(
            `rotations.json[${presetLabel}]: slots.length (${preset.slots?.length ?? 0}) must match teamCount (${preset.teamCount}).`
          );
        } else {
          const slotIds = new Set<string>();
          for (const slot of preset.slots) {
            if (!slot?.id || typeof slot.id !== 'string') {
              errors.push(`rotations.json[${presetLabel}]: slot.id must be non-empty.`);
            } else if (slotIds.has(slot.id)) {
              errors.push(
                `rotations.json[${presetLabel}]: duplicate slot.id "${slot.id}".`
              );
            } else {
              slotIds.add(slot.id);
            }
            if (typeof slot.name !== 'string' || !slot.name.trim()) {
              errors.push(
                `rotations.json[${presetLabel}].slots[${slot?.id}]: name must be non-empty.`
              );
            }
            const weakSet = new Set<string>();
            for (const attr of slot.weak ?? []) {
              if (!VALID_ATTRIBUTES.has(attr)) {
                errors.push(
                  `rotations.json[${presetLabel}].slots[${slot.id}].weak invalid Attribute "${String(attr)}".`
                );
              }
              weakSet.add(attr);
            }
            for (const attr of slot.resistant ?? []) {
              if (!VALID_ATTRIBUTES.has(attr)) {
                errors.push(
                  `rotations.json[${presetLabel}].slots[${slot.id}].resistant invalid Attribute "${String(attr)}".`
                );
              }
              if (weakSet.has(attr)) {
                errors.push(
                  `rotations.json[${presetLabel}].slots[${slot.id}]: attribute "${attr}" cannot be both weak and resistant.`
                );
              }
            }
            if (
              slot.resistantDmgPct !== undefined &&
              slot.resistantDmgPct !== 20 &&
              slot.resistantDmgPct !== 40
            ) {
              errors.push(
                `rotations.json[${presetLabel}].slots[${slot.id}].resistantDmgPct must be 20 or 40.`
              );
            }
            if (
              slot.stunDurationSec !== undefined &&
              (typeof slot.stunDurationSec !== 'number' ||
                !Number.isFinite(slot.stunDurationSec) ||
                slot.stunDurationSec <= 0 ||
                slot.stunDurationSec > 60)
            ) {
              errors.push(
                `rotations.json[${presetLabel}].slots[${slot.id}].stunDurationSec must be in (0, 60].`
              );
            }
            if (
              slot.stunDmgMultPct !== undefined &&
              (typeof slot.stunDmgMultPct !== 'number' ||
                !Number.isFinite(slot.stunDmgMultPct) ||
                slot.stunDmgMultPct < 100 ||
                slot.stunDmgMultPct > 500)
            ) {
              errors.push(
                `rotations.json[${presetLabel}].slots[${slot.id}].stunDmgMultPct must be in [100, 500].`
              );
            }
            if (
              slot.dazeBarPct !== undefined &&
              (typeof slot.dazeBarPct !== 'number' ||
                !Number.isFinite(slot.dazeBarPct) ||
                slot.dazeBarPct < 25 ||
                slot.dazeBarPct > 300)
            ) {
              errors.push(
                `rotations.json[${presetLabel}].slots[${slot.id}].dazeBarPct must be in [25, 300].`
              );
            }
            validateEffectListStrict(
              slot.effects,
              `rotations.json[${presetLabel}].slots[${slot.id}].effects`,
              errors,
              warnings
            );
          }
        }

        if (preset.buffOptions !== undefined) {
          if (!Array.isArray(preset.buffOptions)) {
            errors.push(`rotations.json[${presetLabel}].buffOptions must be an array.`);
          } else {
            for (const opt of preset.buffOptions) {
              if (!opt?.id || typeof opt.id !== 'string') {
                errors.push(
                  `rotations.json[${presetLabel}].buffOptions: id must be a non-empty string.`
                );
              }
              if (!opt?.name || typeof opt.name !== 'string') {
                errors.push(
                  `rotations.json[${presetLabel}].buffOptions[${opt?.id}]: name must be non-empty.`
                );
              }
              validateEffectListStrict(
                opt.effects,
                `rotations.json[${presetLabel}].buffOptions[${opt?.id ?? '?'}].effects`,
                errors,
                warnings
              );
            }
          }
        }

        if (preset.allowedCharacterIds !== undefined) {
          if (!Array.isArray(preset.allowedCharacterIds)) {
            errors.push(
              `rotations.json[${presetLabel}].allowedCharacterIds must be an array.`
            );
          } else {
            for (const cid of preset.allowedCharacterIds) {
              if (!characterIds.has(cid)) {
                errors.push(
                  `rotations.json[${presetLabel}].allowedCharacterIds references unknown character "${String(cid)}".`
                );
              }
            }
          }
        }

        if (
          preset.trialInvestmentMode !== undefined &&
          preset.trialInvestmentMode !== 'm0w1'
        ) {
          errors.push(
            `rotations.json[${presetLabel}].trialInvestmentMode must be "m0w1".`
          );
        }

        if (preset.trialAgentBuffs !== undefined) {
          if (!Array.isArray(preset.trialAgentBuffs)) {
            errors.push(
              `rotations.json[${presetLabel}].trialAgentBuffs must be an array.`
            );
          } else {
            for (const entry of preset.trialAgentBuffs) {
              if (!entry?.characterId || !characterIds.has(entry.characterId)) {
                errors.push(
                  `rotations.json[${presetLabel}].trialAgentBuffs references unknown character "${String(entry?.characterId)}".`
                );
              }
              validateEffectListStrict(
                entry?.effects,
                `rotations.json[${presetLabel}].trialAgentBuffs[${entry?.characterId ?? '?'}].effects`,
                errors,
                warnings
              );
            }
          }
        }
      }
    }
  }

  // 3. Validate data/sampleBuffs.json
  const sampleBuffsRaw = readJsonFile<SampleBuffsCatalog>(
    path.join(dataDir, 'sampleBuffs.json'),
    errors
  );
  let checkedSampleBuffs = 0;

  if (sampleBuffsRaw !== null) {
    if (sampleBuffsRaw.schemaVersion !== 1) {
      errors.push('data/sampleBuffs.json schemaVersion must equal 1.');
    }
    if (typeof sampleBuffsRaw.updatedAt !== 'string' || !sampleBuffsRaw.updatedAt.trim()) {
      errors.push('data/sampleBuffs.json updatedAt must be a non-empty string.');
    }
    if (!Array.isArray(sampleBuffsRaw.buffs) || sampleBuffsRaw.buffs.length === 0) {
      errors.push('data/sampleBuffs.json buffs must be a non-empty array.');
    } else {
      const buffIds = new Set<string>();
      for (const buff of sampleBuffsRaw.buffs) {
        checkedSampleBuffs++;
        const buffLabel = buff?.id || `buffs[${checkedSampleBuffs - 1}]`;
        if (!buff?.id || typeof buff.id !== 'string') {
          errors.push(`sampleBuffs.json[${buffLabel}]: id must be non-empty.`);
        } else if (buffIds.has(buff.id)) {
          errors.push(`sampleBuffs.json: duplicate buff id "${buff.id}".`);
        } else {
          buffIds.add(buff.id);
        }
        if (typeof buff.name !== 'string' || !buff.name.trim()) {
          errors.push(`sampleBuffs.json[${buffLabel}]: name must be non-empty.`);
        }
        if (!VALID_SAMPLE_BUFF_CATEGORIES.has(buff.category)) {
          errors.push(
            `sampleBuffs.json[${buffLabel}]: invalid category "${String(buff.category)}".`
          );
        }
        if (
          buff.resistantDmgPct !== undefined &&
          buff.resistantDmgPct !== 20 &&
          buff.resistantDmgPct !== 40
        ) {
          errors.push(
            `sampleBuffs.json[${buffLabel}].resistantDmgPct must be 20 or 40.`
          );
        }
        if (
          buff.stunDurationSec !== undefined &&
          (typeof buff.stunDurationSec !== 'number' ||
            !Number.isFinite(buff.stunDurationSec) ||
            buff.stunDurationSec <= 0 ||
            buff.stunDurationSec > 60)
        ) {
          errors.push(
            `sampleBuffs.json[${buffLabel}].stunDurationSec must be in (0, 60].`
          );
        }
        if (
          buff.stunDmgMultPct !== undefined &&
          (typeof buff.stunDmgMultPct !== 'number' ||
            !Number.isFinite(buff.stunDmgMultPct) ||
            buff.stunDmgMultPct < 100 ||
            buff.stunDmgMultPct > 500)
        ) {
          errors.push(
            `sampleBuffs.json[${buffLabel}].stunDmgMultPct must be in [100, 500].`
          );
        }
        if (
          buff.dazeBarPct !== undefined &&
          (typeof buff.dazeBarPct !== 'number' ||
            !Number.isFinite(buff.dazeBarPct) ||
            buff.dazeBarPct < 25 ||
            buff.dazeBarPct > 300)
        ) {
          errors.push(
            `sampleBuffs.json[${buffLabel}].dazeBarPct must be in [25, 300].`
          );
        }
        if (
          buff.upstreamEnemyId !== undefined &&
          (typeof buff.upstreamEnemyId !== 'string' ||
            !buff.upstreamEnemyId.trim())
        ) {
          errors.push(
            `sampleBuffs.json[${buffLabel}].upstreamEnemyId must be a non-empty string.`
          );
        }
        if (
          buff.upstreamDescIndex !== undefined &&
          (typeof buff.upstreamDescIndex !== 'number' ||
            !Number.isInteger(buff.upstreamDescIndex) ||
            buff.upstreamDescIndex < 0)
        ) {
          errors.push(
            `sampleBuffs.json[${buffLabel}].upstreamDescIndex must be a non-negative integer.`
          );
        }
        validateEffectListStrict(
          buff.effects,
          `sampleBuffs.json[${buffLabel}].effects`,
          errors,
          warnings
        );
      }
    }
  }

  // 4. Validate data/changelog.json
  const changelogRaw = readJsonFile<ChangelogCatalog>(
    path.join(dataDir, 'changelog.json'),
    errors
  );
  let checkedChangelogEntries = 0;

  if (changelogRaw !== null) {
    if (changelogRaw.schemaVersion !== 1) {
      errors.push('data/changelog.json schemaVersion must equal 1.');
    }
    if (
      typeof changelogRaw.latestVersion !== 'string' ||
      !changelogRaw.latestVersion.trim()
    ) {
      errors.push('data/changelog.json latestVersion must be a non-empty string.');
    }
    if (!Array.isArray(changelogRaw.entries) || changelogRaw.entries.length === 0) {
      errors.push('data/changelog.json entries must be a non-empty array.');
    } else {
      if (changelogRaw.entries[0]?.version !== changelogRaw.latestVersion) {
        errors.push(
          `data/changelog.json latestVersion ("${changelogRaw.latestVersion}") must match entries[0].version ("${changelogRaw.entries[0]?.version ?? ''}").`
        );
      }
      const versions = new Set<string>();
      for (const entry of changelogRaw.entries) {
        checkedChangelogEntries++;
        const entryLabel = entry?.version || `entries[${checkedChangelogEntries - 1}]`;
        if (!entry?.version || typeof entry.version !== 'string') {
          errors.push(`changelog.json[${entryLabel}]: version must be non-empty.`);
        } else if (versions.has(entry.version)) {
          errors.push(`changelog.json: duplicate version "${entry.version}".`);
        } else {
          versions.add(entry.version);
        }
        if (typeof entry.summary !== 'string' || !entry.summary.trim()) {
          errors.push(`changelog.json[${entryLabel}]: summary must be non-empty.`);
        }
        if (!Array.isArray(entry.categories) || entry.categories.length === 0) {
          errors.push(
            `changelog.json[${entryLabel}]: categories must be a non-empty array.`
          );
        } else {
          for (const cat of entry.categories) {
            if (!VALID_CHANGELOG_CATEGORIES.has(cat)) {
              errors.push(
                `changelog.json[${entryLabel}]: invalid category "${String(cat)}".`
              );
            }
          }
        }
        if (entry.affectedCharacterIds !== undefined) {
          if (!Array.isArray(entry.affectedCharacterIds)) {
            errors.push(
              `changelog.json[${entryLabel}]: affectedCharacterIds must be an array.`
            );
          } else {
            for (const cid of entry.affectedCharacterIds) {
              if (!characterIds.has(cid)) {
                errors.push(
                  `changelog.json[${entryLabel}]: affectedCharacterIds references unknown character "${String(cid)}".`
                );
              }
            }
          }
        }
      }
    }
  }

  // 4b. Validate data/events.json (optional if absent in fixture roots, validated whenever present)
  let checkedEvents = 0;
  const eventsPath = path.join(dataDir, 'events.json');
  if (fs.existsSync(eventsPath)) {
    const eventsRaw = readJsonFile<LimitedEventsCatalog>(eventsPath, errors);
    if (eventsRaw !== null) {
      if (eventsRaw.schemaVersion !== 1) {
        errors.push('data/events.json schemaVersion must equal 1.');
      }
      if (typeof eventsRaw.updatedAt !== 'string' || !eventsRaw.updatedAt.trim()) {
        errors.push('data/events.json updatedAt must be a non-empty string.');
      }
      if (!Array.isArray(eventsRaw.events)) {
        errors.push('data/events.json events must be an array.');
      } else {
        const slugs = new Set<string>();
        const eventIds = new Set<string>();
        for (const ev of eventsRaw.events) {
          checkedEvents++;
          const evLabel = ev?.id || `events[${checkedEvents - 1}]`;
          if (!ev?.id || typeof ev.id !== 'string') {
            errors.push(`events.json[${evLabel}]: id must be non-empty.`);
          } else if (eventIds.has(ev.id)) {
            errors.push(`events.json: duplicate event id "${ev.id}".`);
          } else {
            eventIds.add(ev.id);
          }
          if (!ev?.slug || typeof ev.slug !== 'string' || !/^[a-z0-9-]+$/.test(ev.slug)) {
            errors.push(`events.json[${evLabel}]: slug must be non-empty kebab-case.`);
          } else if (slugs.has(ev.slug)) {
            errors.push(`events.json: duplicate slug "${ev.slug}".`);
          } else {
            slugs.add(ev.slug);
          }
          if (typeof ev.name !== 'string' || !ev.name.trim()) {
            errors.push(`events.json[${evLabel}]: name must be non-empty.`);
          }
          if (typeof ev.startDate !== 'string' || !ISO_DATE_RE.test(ev.startDate)) {
            errors.push(`events.json[${evLabel}]: startDate must be YYYY-MM-DD.`);
          }
          if (typeof ev.endDate !== 'string' || !ISO_DATE_RE.test(ev.endDate)) {
            errors.push(`events.json[${evLabel}]: endDate must be YYYY-MM-DD.`);
          }
          if (
            typeof ev.startDate === 'string' &&
            typeof ev.endDate === 'string' &&
            ISO_DATE_RE.test(ev.startDate) &&
            ISO_DATE_RE.test(ev.endDate) &&
            ev.startDate > ev.endDate
          ) {
            errors.push(`events.json[${evLabel}]: startDate must be <= endDate.`);
          }
          if (!Array.isArray(ev.stages) || ev.stages.length === 0) {
            errors.push(`events.json[${evLabel}]: stages must be a non-empty array.`);
          } else {
            const stageIds = new Set<string>();
            for (const st of ev.stages) {
              const stLabel = `${evLabel}.${st?.id ?? '?'}`;
              if (!st?.id || typeof st.id !== 'string') {
                errors.push(`events.json[${stLabel}]: stage id must be non-empty.`);
              } else if (stageIds.has(st.id)) {
                errors.push(`events.json[${evLabel}]: duplicate stage id "${st.id}".`);
              } else {
                stageIds.add(st.id);
              }
              if (st.mode !== 'event') {
                errors.push(`events.json[${stLabel}]: stage mode must be "event".`);
              }
              if (!Array.isArray(st.slots) || st.slots.length !== st.teamCount) {
                errors.push(
                  `events.json[${stLabel}]: slots.length (${st.slots?.length ?? 0}) must match teamCount (${st.teamCount}).`
                );
              } else {
                for (const slot of st.slots) {
                  validateEffectListStrict(
                    slot.effects,
                    `events.json[${stLabel}].slots[${slot.id}].effects`,
                    errors,
                    warnings
                  );
                }
              }
            }
          }
        }
      }
    }
  }

  // 5. Validate PWA manifest icons & official Attribute / Specialty / Subtype assets
  let checkedAssets = 0;
  const assetPathsToVerify: readonly string[] = [
    ...REQUIRED_PWA_PUBLIC_ASSETS,
    ...Object.values(ATTRIBUTE_ASSET_PATHS),
    ...Object.values(SPECIALTY_ASSET_PATHS),
    ...Object.values(ANOMALY_SUBTYPE_ASSET_PATHS),
  ];

  for (const relOrWebPath of assetPathsToVerify) {
    checkedAssets++;
    const relPath = relOrWebPath.replace(/^\/+/, '');
    const fullPath = path.join(publicDir, relPath);
    if (!fs.existsSync(fullPath)) {
      errors.push(`Missing required public asset: public/${relPath}`);
      continue;
    }
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size <= 0) {
      errors.push(`Public asset is empty or not a regular file: public/${relPath}`);
    }
  }

  return {
    ok: errors.length === 0,
    checkedCharacters,
    checkedRotations,
    checkedEvents,
    checkedSampleBuffs,
    checkedChangelogEntries,
    checkedAssets,
    errors,
    warnings,
  };
}

function runCli(): void {
  const args = process.argv.slice(2);
  let rootDir = process.cwd();
  const rootIdx = args.indexOf('--root');
  if (rootIdx !== -1 && args[rootIdx + 1]) {
    rootDir = path.resolve(args[rootIdx + 1]!);
  }

  const report = validateRepositoryData(rootDir);
  console.log(
    `[validate:data] Checked ${report.checkedCharacters} characters, ${report.checkedRotations} rotations, ${report.checkedEvents} events, ${report.checkedSampleBuffs} sample buffs, ${report.checkedChangelogEntries} changelog entries, ${report.checkedAssets} assets.`
  );
  if (report.warnings.length > 0) {
    console.warn(`[validate:data] Warnings (${report.warnings.length}):`);
    for (const warning of report.warnings) {
      console.warn(`  - ${warning}`);
    }
  }
  if (!report.ok) {
    console.error(`[validate:data] FAILED with ${report.errors.length} error(s):`);
    for (const err of report.errors) {
      console.error(`  - ${err}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log('[validate:data] All canonical data, formulas, and assets passed validation.');
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  runCli();
}
