import {
  ASSIST_TYPES,
  ATTRIBUTES,
  SPECIALTIES,
  type AccountBenchmarkConfig,
  type AccountBenchmarkPillar,
  type AccountBenchmarkPillarVariant,
  type AccountBenchmarkTrait,
  type AgentInvestment,
  type Attribute,
  type ChangelogCategory,
  type ChangelogEntry,
  type Character,
  type EffectBlock,
  type EndgameMode,
  type EndgamePreset,
  type EndgameStageSlot,
  type MindscapeLevel,
  type OverrideEntry,
  type PotentialLevel,
  type RosterSortKey,
  type RosterSortPreference,
  type SelectableBuffOption,
  type Specialty,
  type ThemePreference,
  type TierListBreakpoint,
  type TierListParams,
  type UserProfile,
  type WEnginePhase,
} from '@/types';
import {
  areCharacterFieldValuesEqual,
  CHARACTER_BENEFITS_REQUIRED_KEYS,
  CHARACTER_FOCUS_KEYS,
  CHARACTER_TRAITS_KEYS,
  cloneValue,
  DAMAGE_BREAKDOWN_KEYS,
  isFiniteNumber,
  isOptionalCharacterFieldPath,
  isPlainObject,
  isQuarterIncrement,
  isValidCharacterFieldPath,
  parseSafeDotPath,
  validateAdditionalAbility,
  validateCharacterOverrideValue,
  validateCharacterTraits,
  validateEffectBlockArray,
  validateExtraSynergy,
  validateInvestmentModifiers,
} from './characterPaths';

export const CURRENT_USER_SCHEMA_VERSION = 1 as const;

/**
 * Declarative dot-path rename map applied during `migrateUserProfile` so future
 * schema/formula renames automatically migrate user overrides in localStorage and
 * Firestore without data loss.
 */
export const CHARACTER_FIELD_RENAME_MAP: Readonly<Record<string, string>> = {
  'damageBreakdown.basic': 'damageBreakdown.basicAttack',
  'damageBreakdown.dash': 'damageBreakdown.dashAttack',
  'damageBreakdown.dodge': 'damageBreakdown.dodgeCounter',
  'damageBreakdown.assist': 'damageBreakdown.assistFollowup',
  'damageBreakdown.special': 'damageBreakdown.specialAttack',
  'damageBreakdown.exSpecial': 'damageBreakdown.exSpecialAttack',
  'damageBreakdown.chain': 'damageBreakdown.chainAttack',
  'damageBreakdown.anomaly': 'damageBreakdown.anomalyDamage',
  'damageBreakdown.other': 'damageBreakdown.otherDamage',
  'focus.sheerForce': 'focus.teamSheerForce',
  'benefits.dmgBonus': 'benefits.damageBonus',
  'benefits.energy': 'benefits.energyRegen',
  'benefits.sharpness': 'benefits.sharpnessRegen',
  'benefits.res': 'benefits.resShred',
  'benefits.defIgnore': 'benefits.defShred',
  synergyFormula: 'synergyBonus',
  teamSynergyFormula: 'teamSynergy',
};

export interface MigrateUserProfileOptions {
  renameMap?: Readonly<Record<string, string>>;
  now?: string;
}

export interface MigrateUserProfileResult {
  profile: UserProfile;
  warnings: string[];
}

export interface CharacterFieldChange {
  fieldPath: string;
  kind: 'added' | 'removed' | 'modified';
  prevValue: unknown;
  nextValue: unknown;
  summary: string;
}

export interface CharacterDiffSummary {
  characterId: string;
  characterName: string;
  changeType: 'added' | 'removed' | 'modified';
  fieldChanges: CharacterFieldChange[];
  summary: string;
}

export interface CanonicalCharactersDiffResult {
  addedCharacterIds: string[];
  removedCharacterIds: string[];
  modifiedCharacterIds: string[];
  affectedCharacterIds: string[];
  changesByCharacter: CharacterDiffSummary[];
  changelogTemplate: {
    categories: ChangelogCategory[];
    summary: string;
    details: string[];
    affectedCharacterIds: string[];
  };
}

const VALID_THEMES: ReadonlySet<ThemePreference> = new Set(['dark', 'light', 'system']);
const VALID_ENDGAME_MODES: ReadonlySet<EndgameMode> = new Set([
  'shiyu-frontier-4',
  'shiyu-frontier-5',
  'deadly-assault',
  'threshold-simulation',
  'annihilation-simulacrum',
  'event',
  'custom',
]);
const ATTRIBUTE_SET: ReadonlySet<string> = new Set(ATTRIBUTES);
const SPECIALTY_SET: ReadonlySet<string> = new Set(SPECIALTIES);
const ASSIST_TYPE_SET: ReadonlySet<string> = new Set(ASSIST_TYPES);
const KEBAB_CASE_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function createDefaultUserProfile(now: string = new Date().toISOString()): UserProfile {
  return {
    schemaVersion: CURRENT_USER_SCHEMA_VERSION,
    theme: 'dark',
    builtIds: [],
    overrides: {
      characters: {},
    },
    updatedAt: now,
  };
}

function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  return !Number.isNaN(Date.parse(value));
}

function upgradeLegacyFormulaValue(fieldPath: string, value: unknown): unknown {
  if (
    (fieldPath === 'synergyBonus' || fieldPath === 'teamSynergy') &&
    typeof value === 'string' &&
    value.trim().length > 0
  ) {
    const upgraded: EffectBlock[] = [{ type: 'formula', expression: value.trim() }];
    return upgraded;
  }
  return value;
}

function sanitizeTheme(rawTheme: unknown, warnings: string[]): ThemePreference {
  if (rawTheme === undefined) return 'dark';
  if (rawTheme === 'auto') {
    warnings.push('Migrated legacy theme "auto" to "system".');
    return 'system';
  }
  if (typeof rawTheme === 'string' && VALID_THEMES.has(rawTheme as ThemePreference)) {
    return rawTheme as ThemePreference;
  }
  warnings.push(`Invalid theme "${String(rawTheme)}"; reverted to "dark".`);
  return 'dark';
}

function sanitizeBuiltIds(rawBuiltIds: unknown, warnings: string[]): string[] {
  if (rawBuiltIds === undefined) return [];
  if (!Array.isArray(rawBuiltIds)) {
    warnings.push('Invalid builtIds field; reset to empty roster list.');
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  let dropped = 0;
  for (const item of rawBuiltIds) {
    if (typeof item === 'string' && item.trim().length > 0) {
      const normalized = item.trim();
      if (!seen.has(normalized)) {
        seen.add(normalized);
        result.push(normalized);
      }
    } else {
      dropped += 1;
    }
  }
  if (dropped > 0) {
    warnings.push(`Dropped ${dropped} invalid builtIds entries.`);
  }
  return result;
}

function sanitizeTierListParamsOverride(
  rawOverride: unknown,
  fallbackNow: string,
  warnings: string[]
): OverrideEntry<TierListParams> | undefined {
  if (rawOverride === undefined) return undefined;
  if (!isPlainObject(rawOverride)) {
    warnings.push('Dropped malformed overrides.tierListParams entry.');
    return undefined;
  }

  const validateParams = (candidate: unknown): candidate is TierListParams => {
    if (!isPlainObject(candidate)) return false;
    if (
      !isFiniteNumber(candidate.metaStrengthThreshold) ||
      !isFiniteNumber(candidate.tierScoreStrongerWeight) ||
      !isFiniteNumber(candidate.topXPercentStrongestTeam) ||
      typeof candidate.onlyIncludeBuilt !== 'boolean' ||
      typeof candidate.onlyIncludeReleased !== 'boolean' ||
      !Array.isArray(candidate.breakpoints)
    ) {
      return false;
    }
    if (
      candidate.metaThresholdMode !== undefined &&
      candidate.metaThresholdMode !== 'auto' &&
      candidate.metaThresholdMode !== 'custom'
    ) {
      return false;
    }
    if (
      candidate.metaAutoTopPercent !== undefined &&
      (!isFiniteNumber(candidate.metaAutoTopPercent) ||
        candidate.metaAutoTopPercent < 0 ||
        candidate.metaAutoTopPercent > 1)
    ) {
      return false;
    }
    if (
      candidate.topTeamMode !== undefined &&
      candidate.topTeamMode !== 'rank' &&
      candidate.topTeamMode !== 'percent'
    ) {
      return false;
    }
    if (
      candidate.topTeamRank !== undefined &&
      (!isFiniteNumber(candidate.topTeamRank) ||
        candidate.topTeamRank < 1 ||
        candidate.topTeamRank > 100)
    ) {
      return false;
    }
    if (
      candidate.topTeamAggregation !== undefined &&
      candidate.topTeamAggregation !== 'nth' &&
      candidate.topTeamAggregation !== 'mean' &&
      candidate.topTeamAggregation !== 'weightedMean'
    ) {
      return false;
    }
    if (
      candidate.metaFlexibilityCurve !== undefined &&
      candidate.metaFlexibilityCurve !== 'linear' &&
      candidate.metaFlexibilityCurve !== 'sqrt'
    ) {
      return false;
    }
    if (
      candidate.wheelchairPenaltyWeight !== undefined &&
      (!isFiniteNumber(candidate.wheelchairPenaltyWeight) ||
        candidate.wheelchairPenaltyWeight < 0 ||
        candidate.wheelchairPenaltyWeight > 1)
    ) {
      return false;
    }
    if (
      candidate.wheelchairPenaltyTolerance !== undefined &&
      (!isFiniteNumber(candidate.wheelchairPenaltyTolerance) ||
        candidate.wheelchairPenaltyTolerance < 0 ||
        candidate.wheelchairPenaltyTolerance > 10)
    ) {
      return false;
    }
    return candidate.breakpoints.every(
      (bp): bp is TierListBreakpoint =>
        isPlainObject(bp) &&
        isFiniteNumber(bp.minScore) &&
        typeof bp.tier === 'string' &&
        bp.tier.length > 0
    );
  };

  const normalizeTierParams = (raw: TierListParams): TierListParams => {
    const cloned = cloneValue(raw);
    if (cloned.metaThresholdMode === undefined) {
      if (cloned.metaStrengthThreshold === 12) {
        cloned.metaThresholdMode = 'auto';
        cloned.metaAutoTopPercent = cloned.metaAutoTopPercent ?? 0.01;
      } else {
        cloned.metaThresholdMode = 'custom';
      }
    }
    if (cloned.topTeamMode === undefined) {
      if (cloned.topXPercentStrongestTeam === 0.005) {
        cloned.topTeamMode = 'rank';
        cloned.topTeamRank = cloned.topTeamRank ?? 3;
      } else {
        cloned.topTeamMode = 'percent';
      }
    }
    if (cloned.topTeamAggregation === undefined) {
      cloned.topTeamAggregation = 'mean';
    }
    if (cloned.metaFlexibilityCurve === undefined) {
      cloned.metaFlexibilityCurve = 'sqrt';
    }
    if (cloned.wheelchairPenaltyWeight === undefined) {
      cloned.wheelchairPenaltyWeight = 0.25;
    }
    if (cloned.wheelchairPenaltyTolerance === undefined) {
      cloned.wheelchairPenaltyTolerance = 0.5;
    }
    return cloned;
  };

  const value = rawOverride.value;
  if (!validateParams(value)) {
    warnings.push('Dropped invalid overrides.tierListParams.value.');
    return undefined;
  }

  const normalizedValue = normalizeTierParams(value);
  const baseAtEdit = validateParams(rawOverride.baseAtEdit)
    ? normalizeTierParams(rawOverride.baseAtEdit)
    : cloneValue(normalizedValue);

  const editedAt = isValidIsoTimestamp(rawOverride.editedAt)
    ? rawOverride.editedAt
    : fallbackNow;

  if (!isValidIsoTimestamp(rawOverride.editedAt)) {
    warnings.push('Repaired missing/invalid editedAt on overrides.tierListParams.');
  }

  return {
    value: normalizedValue,
    baseAtEdit,
    editedAt,
  };
}

function sanitizeAccountBenchmarkOverride(
  rawOverride: unknown,
  fallbackNow: string,
  warnings: string[]
): OverrideEntry<AccountBenchmarkConfig> | undefined {
  if (rawOverride === undefined) return undefined;
  if (!isPlainObject(rawOverride)) {
    warnings.push('Dropped malformed overrides.accountBenchmark entry.');
    return undefined;
  }

  const validateVariant = (raw: unknown): raw is AccountBenchmarkPillarVariant => {
    if (!isPlainObject(raw)) return false;
    if (typeof raw.id !== 'string' || !raw.id.trim()) return false;
    if (typeof raw.label !== 'string' || !raw.label.trim()) return false;
    if (
      !isFiniteNumber(raw.weight) ||
      !Number.isInteger(raw.weight) ||
      raw.weight < 1 ||
      raw.weight > 20
    ) {
      return false;
    }
    return validateEffectBlockArray(raw.effects, `accountBenchmark.variants.${raw.id}`).length === 0;
  };

  const validatePillar = (raw: unknown): raw is AccountBenchmarkPillar => {
    if (!isPlainObject(raw)) return false;
    if (typeof raw.id !== 'string' || !raw.id.trim()) return false;
    if (typeof raw.label !== 'string' || !raw.label.trim()) return false;
    if (typeof raw.enabled !== 'boolean') return false;
    if (
      raw.requiresSpecialty !== undefined &&
      !SPECIALTY_SET.has(String(raw.requiresSpecialty))
    ) {
      return false;
    }
    if (!Array.isArray(raw.variants) || raw.variants.length === 0) return false;
    return raw.variants.every(validateVariant);
  };

  const validateTrait = (raw: unknown): raw is AccountBenchmarkTrait => {
    if (!isPlainObject(raw)) return false;
    if (typeof raw.id !== 'string' || !raw.id.trim()) return false;
    if (typeof raw.label !== 'string' || !raw.label.trim()) return false;
    if (typeof raw.enabled !== 'boolean') return false;
    if (
      !isFiniteNumber(raw.everyNSlots) ||
      !Number.isInteger(raw.everyNSlots) ||
      raw.everyNSlots < 1 ||
      raw.everyNSlots > 24
    ) {
      return false;
    }
    return validateEffectBlockArray(raw.effects, `accountBenchmark.traits.${raw.id}`).length === 0;
  };

  const validateConfig = (candidate: unknown): candidate is AccountBenchmarkConfig => {
    if (!isPlainObject(candidate)) return false;
    if (
      !isFiniteNumber(candidate.resistancesPerSlot) ||
      !Number.isInteger(candidate.resistancesPerSlot) ||
      candidate.resistancesPerSlot < 0 ||
      candidate.resistancesPerSlot > 3
    ) {
      return false;
    }
    if (
      candidate.resistantDmgPct !== undefined &&
      candidate.resistantDmgPct !== 20 &&
      candidate.resistantDmgPct !== 40
    ) {
      return false;
    }
    if (
      !isFiniteNumber(candidate.benchmarkSpan) ||
      candidate.benchmarkSpan < 2 ||
      candidate.benchmarkSpan > 15
    ) {
      return false;
    }
    if (
      !isFiniteNumber(candidate.overkillSlope) ||
      candidate.overkillSlope < 0.05 ||
      candidate.overkillSlope > 1.0
    ) {
      return false;
    }
    if (!Array.isArray(candidate.pillars) || candidate.pillars.length === 0) {
      return false;
    }
    if (!candidate.pillars.some((p) => isPlainObject(p) && p.enabled === true)) {
      return false;
    }
    if (!candidate.pillars.every(validatePillar)) {
      return false;
    }
    if (candidate.traits !== undefined) {
      if (!Array.isArray(candidate.traits) || !candidate.traits.every(validateTrait)) {
        return false;
      }
    }
    return true;
  };

  const normalizeConfig = (raw: AccountBenchmarkConfig): AccountBenchmarkConfig => ({
    resistancesPerSlot: Math.round(raw.resistancesPerSlot),
    resistantDmgPct: raw.resistantDmgPct === 20 ? 20 : 40,
    benchmarkSpan: raw.benchmarkSpan,
    overkillSlope: raw.overkillSlope,
    pillars: raw.pillars.map((p) => ({
      id: p.id.trim(),
      label: p.label.trim(),
      ...(p.requiresSpecialty ? { requiresSpecialty: p.requiresSpecialty as Specialty } : {}),
      enabled: p.enabled,
      variants: p.variants.map((v) => ({
        id: v.id.trim(),
        label: v.label.trim(),
        weight: Math.round(v.weight),
        effects: cloneValue(v.effects),
      })),
    })),
    ...(raw.traits
      ? {
          traits: raw.traits.map((t) => ({
            id: t.id.trim(),
            label: t.label.trim(),
            enabled: t.enabled,
            everyNSlots: Math.round(t.everyNSlots),
            effects: cloneValue(t.effects),
          })),
        }
      : {}),
  });

  const value = rawOverride.value;
  if (!validateConfig(value)) {
    warnings.push('Dropped invalid overrides.accountBenchmark.value.');
    return undefined;
  }

  const normalizedValue = normalizeConfig(value);
  const baseAtEdit = validateConfig(rawOverride.baseAtEdit)
    ? normalizeConfig(rawOverride.baseAtEdit)
    : cloneValue(normalizedValue);

  const editedAt = isValidIsoTimestamp(rawOverride.editedAt)
    ? rawOverride.editedAt
    : fallbackNow;

  if (!isValidIsoTimestamp(rawOverride.editedAt)) {
    warnings.push('Repaired missing/invalid editedAt on overrides.accountBenchmark.');
  }

  return {
    value: normalizedValue,
    baseAtEdit,
    editedAt,
  };
}

function sanitizeEndgameSlot(rawSlot: unknown): EndgameStageSlot | null {
  if (!isPlainObject(rawSlot)) return null;
  if (typeof rawSlot.id !== 'string' || rawSlot.id.trim().length === 0) return null;
  if (typeof rawSlot.name !== 'string' || rawSlot.name.trim().length === 0) return null;
  if (!Array.isArray(rawSlot.weak) || !rawSlot.weak.every((a) => ATTRIBUTE_SET.has(String(a)))) {
    return null;
  }
  if (
    !Array.isArray(rawSlot.resistant) ||
    !rawSlot.resistant.every((a) => ATTRIBUTE_SET.has(String(a)))
  ) {
    return null;
  }
  const weakSet = new Set(rawSlot.weak as Attribute[]);
  const resistant = (rawSlot.resistant as Attribute[]).filter((a) => !weakSet.has(a));

  if (validateEffectBlockArray(rawSlot.effects, 'slot.effects').length > 0) {
    return null;
  }

  const slot: EndgameStageSlot = {
    id: rawSlot.id,
    name: rawSlot.name,
    weak: [...(rawSlot.weak as Attribute[])],
    resistant,
    effects: cloneValue(rawSlot.effects as EffectBlock[]),
  };

  if (typeof rawSlot.bossName === 'string' && rawSlot.bossName.length > 0) {
    slot.bossName = rawSlot.bossName;
  }
  if (rawSlot.resistantDmgPct === 20 || rawSlot.resistantDmgPct === 40) {
    slot.resistantDmgPct = rawSlot.resistantDmgPct;
  }
  if (
    isFiniteNumber(rawSlot.stunDurationSec) &&
    rawSlot.stunDurationSec > 0 &&
    rawSlot.stunDurationSec <= 60
  ) {
    slot.stunDurationSec = rawSlot.stunDurationSec;
  }
  if (
    isFiniteNumber(rawSlot.stunDmgMultPct) &&
    rawSlot.stunDmgMultPct >= 100 &&
    rawSlot.stunDmgMultPct <= 500
  ) {
    slot.stunDmgMultPct = rawSlot.stunDmgMultPct;
  }
  if (
    Array.isArray(rawSlot.pinnedCharacterIds) &&
    rawSlot.pinnedCharacterIds.every((id) => typeof id === 'string')
  ) {
    slot.pinnedCharacterIds = [...rawSlot.pinnedCharacterIds];
  }
  if (
    Array.isArray(rawSlot.bannedCharacterIds) &&
    rawSlot.bannedCharacterIds.every((id) => typeof id === 'string')
  ) {
    slot.bannedCharacterIds = [...rawSlot.bannedCharacterIds];
  }

  return slot;
}

function sanitizeBuffOption(rawOpt: unknown): SelectableBuffOption | null {
  if (!isPlainObject(rawOpt)) return null;
  if (typeof rawOpt.id !== 'string' || rawOpt.id.trim().length === 0) return null;
  if (typeof rawOpt.name !== 'string' || rawOpt.name.trim().length === 0) return null;
  if (validateEffectBlockArray(rawOpt.effects, 'buffOption.effects').length > 0) {
    return null;
  }
  const opt: SelectableBuffOption = {
    id: rawOpt.id,
    name: rawOpt.name,
    effects: cloneValue(rawOpt.effects as EffectBlock[]),
  };
  if (typeof rawOpt.description === 'string') {
    opt.description = rawOpt.description;
  }
  return opt;
}

function sanitizeCustomEndgamePresets(
  rawPresets: unknown,
  warnings: string[]
): EndgamePreset[] | undefined {
  if (rawPresets === undefined) return undefined;
  if (!Array.isArray(rawPresets)) {
    warnings.push('Dropped malformed customEndgamePresets (expected an array).');
    return undefined;
  }

  const validPresets: EndgamePreset[] = [];
  for (let i = 0; i < rawPresets.length; i += 1) {
    const raw = rawPresets[i];
    if (!isPlainObject(raw)) {
      warnings.push(`Dropped invalid customEndgamePresets[${i}].`);
      continue;
    }
    if (
      typeof raw.id !== 'string' ||
      raw.id.trim().length === 0 ||
      typeof raw.name !== 'string' ||
      raw.name.trim().length === 0 ||
      !VALID_ENDGAME_MODES.has(raw.mode as EndgameMode) ||
      typeof raw.active !== 'boolean' ||
      !Number.isInteger(raw.teamCount) ||
      (raw.teamCount as number) < 1 ||
      (raw.teamCount as number) > 5 ||
      !Array.isArray(raw.slots)
    ) {
      warnings.push(`Dropped malformed customEndgamePreset "${String(raw.id ?? i)}".`);
      continue;
    }

    const slots: EndgameStageSlot[] = [];
    let invalidSlot = false;
    for (const s of raw.slots) {
      const sanitized = sanitizeEndgameSlot(s);
      if (!sanitized) {
        invalidSlot = true;
        break;
      }
      slots.push(sanitized);
    }
    if (invalidSlot) {
      warnings.push(`Dropped customEndgamePreset "${raw.id}" due to invalid slot data.`);
      continue;
    }

    const preset: EndgamePreset = {
      id: raw.id,
      mode: raw.mode as EndgameMode,
      name: raw.name,
      active: raw.active,
      teamCount: raw.teamCount as 1 | 2 | 3 | 4 | 5,
      slots,
    };

    if (typeof raw.version === 'string') preset.version = raw.version;
    if (typeof raw.updatedAt === 'string') preset.updatedAt = raw.updatedAt;
    if (typeof raw.allowDuplicateBuffOptions === 'boolean') {
      preset.allowDuplicateBuffOptions = raw.allowDuplicateBuffOptions;
    }
    if (Array.isArray(raw.buffOptions)) {
      const sanitizedOpts: SelectableBuffOption[] = [];
      for (const opt of raw.buffOptions) {
        const cleanOpt = sanitizeBuffOption(opt);
        if (cleanOpt) {
          sanitizedOpts.push(cleanOpt);
        } else {
          warnings.push(`Dropped invalid buffOption inside preset "${raw.id}".`);
        }
      }
      preset.buffOptions = sanitizedOpts;
    }

    validPresets.push(preset);
  }

  return validPresets.length > 0 ? validPresets : undefined;
}

function sanitizeCharacterOverrides(
  rawCharacters: unknown,
  renameMap: Readonly<Record<string, string>>,
  fallbackNow: string,
  warnings: string[]
): Record<string, Record<string, OverrideEntry>> {
  if (rawCharacters === undefined) return {};
  if (!isPlainObject(rawCharacters)) {
    warnings.push('Invalid overrides.characters map; reset to empty.');
    return {};
  }

  const result: Record<string, Record<string, OverrideEntry>> = {};

  for (const [charId, rawCharOverrides] of Object.entries(rawCharacters)) {
    if (!charId || charId.trim().length === 0 || !parseSafeDotPath(charId)) {
      warnings.push(`Dropped invalid character override key "${charId}".`);
      continue;
    }
    if (!isPlainObject(rawCharOverrides)) {
      warnings.push(`Dropped malformed override map for character "${charId}".`);
      continue;
    }

    const cleanCharOverrides: Record<string, OverrideEntry> = {};

    for (const [rawPath, rawEntry] of Object.entries(rawCharOverrides)) {
      if (!parseSafeDotPath(rawPath)) {
        warnings.push(`Dropped unsafe override path "${rawPath}" on character "${charId}".`);
        continue;
      }

      const mappedPath = Object.hasOwn(renameMap, rawPath) ? renameMap[rawPath]! : rawPath;
      if (mappedPath !== rawPath) {
        warnings.push(
          `Migrated override path "${rawPath}" -> "${mappedPath}" for character "${charId}".`
        );
      }

      if (!isValidCharacterFieldPath(mappedPath)) {
        warnings.push(
          `Dropped unknown Character override path "${mappedPath}" for character "${charId}".`
        );
        continue;
      }

      if (!isPlainObject(rawEntry)) {
        warnings.push(
          `Dropped malformed override entry at "${mappedPath}" for character "${charId}".`
        );
        continue;
      }

      const upgradedValue = upgradeLegacyFormulaValue(mappedPath, rawEntry.value);
      const valueErrors = validateCharacterOverrideValue(mappedPath, upgradedValue);
      if (valueErrors.length > 0) {
        warnings.push(
          `Dropped invalid override value at "${charId}.${mappedPath}": ${valueErrors[0]}`
        );
        continue;
      }

      let upgradedBase = upgradeLegacyFormulaValue(mappedPath, rawEntry.baseAtEdit);
      if (upgradedBase === undefined && !Object.hasOwn(rawEntry, 'baseAtEdit')) {
        // Legacy/partial entry missing baseAtEdit; keep undefined for optional paths
        if (!isOptionalCharacterFieldPath(mappedPath)) {
          upgradedBase = cloneValue(upgradedValue);
          warnings.push(
            `Repaired missing baseAtEdit on "${charId}.${mappedPath}" using current override value.`
          );
        }
      } else if (upgradedBase !== undefined && upgradedBase !== null) {
        const baseErrors = validateCharacterOverrideValue(mappedPath, upgradedBase);
        if (baseErrors.length > 0) {
          upgradedBase = cloneValue(upgradedValue);
          warnings.push(
            `Repaired invalid baseAtEdit on "${charId}.${mappedPath}": ${baseErrors[0]}`
          );
        }
      }

      const editedAt = isValidIsoTimestamp(rawEntry.editedAt)
        ? rawEntry.editedAt
        : fallbackNow;
      if (!isValidIsoTimestamp(rawEntry.editedAt)) {
        warnings.push(`Repaired missing/invalid editedAt on "${charId}.${mappedPath}".`);
      }

      const candidateEntry: OverrideEntry = {
        value: cloneValue(upgradedValue),
        baseAtEdit: cloneValue(upgradedBase),
        editedAt,
      };

      const existing = cleanCharOverrides[mappedPath];
      if (existing) {
        const existingMs = Date.parse(existing.editedAt);
        const nextMs = Date.parse(candidateEntry.editedAt);
        const isNextNewer =
          Number.isFinite(nextMs) &&
          (!Number.isFinite(existingMs) ||
            nextMs > existingMs ||
            (nextMs === existingMs && mappedPath === rawPath));
        if (isNextNewer) {
          cleanCharOverrides[mappedPath] = candidateEntry;
        }
        warnings.push(
          `Resolved duplicate override path "${mappedPath}" on character "${charId}" using latest edit.`
        );
      } else {
        cleanCharOverrides[mappedPath] = candidateEntry;
      }
    }

    if (Object.keys(cleanCharOverrides).length > 0) {
      result[charId] = cleanCharOverrides;
    }
  }

  return result;
}

function sanitizeInvestments(
  rawInvestments: unknown,
  warnings: string[]
): Record<string, AgentInvestment> | undefined {
  if (rawInvestments === undefined) return undefined;
  if (!isPlainObject(rawInvestments)) {
    warnings.push('Dropped malformed investments map (expected an object).');
    return undefined;
  }

  const result: Record<string, AgentInvestment> = {};
  for (const [charId, rawEntry] of Object.entries(rawInvestments)) {
    if (!charId || charId.trim().length === 0 || !parseSafeDotPath(charId)) {
      warnings.push(`Dropped invalid investment character key "${charId}".`);
      continue;
    }
    if (!isPlainObject(rawEntry)) {
      warnings.push(`Dropped malformed investment entry for "${charId}".`);
      continue;
    }
    const clean: AgentInvestment = {};
    if (rawEntry.mindscape !== undefined) {
      if (
        typeof rawEntry.mindscape === 'number' &&
        Number.isInteger(rawEntry.mindscape) &&
        rawEntry.mindscape >= 0 &&
        rawEntry.mindscape <= 6
      ) {
        clean.mindscape = rawEntry.mindscape as MindscapeLevel;
      } else {
        warnings.push(
          `Ignored invalid mindscape "${String(rawEntry.mindscape)}" for "${charId}".`
        );
      }
    }
    if (rawEntry.wEnginePhase !== undefined) {
      if (
        typeof rawEntry.wEnginePhase === 'number' &&
        Number.isInteger(rawEntry.wEnginePhase) &&
        rawEntry.wEnginePhase >= 0 &&
        rawEntry.wEnginePhase <= 5
      ) {
        clean.wEnginePhase = rawEntry.wEnginePhase as WEnginePhase;
        clean.hasSigWEngine = clean.wEnginePhase >= 1;
      } else {
        warnings.push(
          `Ignored invalid wEnginePhase "${String(rawEntry.wEnginePhase)}" for "${charId}".`
        );
      }
    }
    if (clean.wEnginePhase === undefined && rawEntry.hasSigWEngine !== undefined) {
      if (typeof rawEntry.hasSigWEngine === 'boolean') {
        clean.hasSigWEngine = rawEntry.hasSigWEngine;
      } else {
        warnings.push(
          `Ignored invalid hasSigWEngine "${String(rawEntry.hasSigWEngine)}" for "${charId}".`
        );
      }
    }
    if (rawEntry.potential !== undefined) {
      if (
        typeof rawEntry.potential === 'number' &&
        Number.isInteger(rawEntry.potential) &&
        rawEntry.potential >= 0 &&
        rawEntry.potential <= 6
      ) {
        clean.potential = rawEntry.potential as PotentialLevel;
      } else {
        warnings.push(
          `Ignored invalid potential "${String(rawEntry.potential)}" for "${charId}".`
        );
      }
    }
    if (
      clean.mindscape !== undefined ||
      clean.wEnginePhase !== undefined ||
      clean.hasSigWEngine !== undefined ||
      clean.potential !== undefined
    ) {
      result[charId] = clean;
    }
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

interface IntermediateProfileRecord extends Record<string, unknown> {
  schemaVersion: number;
}

type MigrationStep = (
  data: IntermediateProfileRecord,
  warnings: string[]
) => IntermediateProfileRecord;

const MIGRATION_STEPS: Readonly<Record<number, MigrationStep>> = {
  // v0 (unversioned / legacy localStorage) -> v1
  0: (data, warnings) => {
    const next: IntermediateProfileRecord = { ...data, schemaVersion: 1 };

    // Legacy shape support: if characterOverrides was stored at top-level
    if (!isPlainObject(next.overrides)) {
      const legacyCharacters = isPlainObject(next.characterOverrides)
        ? next.characterOverrides
        : isPlainObject(next.characters)
          ? next.characters
          : {};
      next.overrides = { characters: legacyCharacters };
      if (Object.keys(legacyCharacters).length > 0) {
        warnings.push('Migrated legacy top-level character overrides into overrides.characters.');
      }
    }

    warnings.push('Migrated user profile from legacy v0 format to schemaVersion 1.');
    return next;
  },
};

/**
 * Step-by-step forward migration and strict validation pipeline for UserProfile.
 * Guarantees a valid v1 `UserProfile` with descriptive warnings even on corrupted
 * or legacy payloads.
 */
export function migrateUserProfile(
  raw: unknown,
  options: MigrateUserProfileOptions = {}
): MigrateUserProfileResult {
  const now = options.now ?? new Date().toISOString();
  const renameMap = options.renameMap ?? CHARACTER_FIELD_RENAME_MAP;
  const warnings: string[] = [];

  if (!isPlainObject(raw)) {
    warnings.push('Corrupted or non-object user profile; initialized clean defaults.');
    return {
      profile: createDefaultUserProfile(now),
      warnings,
    };
  }

  let version = 0;
  if (typeof raw.schemaVersion === 'number' && Number.isInteger(raw.schemaVersion)) {
    version = raw.schemaVersion;
  } else if (raw.schemaVersion !== undefined) {
    warnings.push(
      `Invalid schemaVersion "${String(raw.schemaVersion)}"; treating as legacy v0.`
    );
  }

  let working: IntermediateProfileRecord = {
    ...cloneValue(raw),
    schemaVersion: version,
  };

  if (version < 0) {
    warnings.push(`Negative schemaVersion ${version}; resetting migration from v0.`);
    working.schemaVersion = 0;
  }

  while (working.schemaVersion < CURRENT_USER_SCHEMA_VERSION) {
    const step = MIGRATION_STEPS[working.schemaVersion];
    if (!step) {
      warnings.push(
        `Missing migration step for schemaVersion ${working.schemaVersion}; advancing to v${working.schemaVersion + 1}.`
      );
      working.schemaVersion += 1;
    } else {
      working = step(working, warnings);
    }
  }

  if (working.schemaVersion > CURRENT_USER_SCHEMA_VERSION) {
    warnings.push(
      `Profile schemaVersion ${working.schemaVersion} is newer than supported v${CURRENT_USER_SCHEMA_VERSION}; sanitizing best-effort.`
    );
  }

  const theme = sanitizeTheme(working.theme, warnings);
  const builtIds = sanitizeBuiltIds(working.builtIds, warnings);

  const rawOverrides = isPlainObject(working.overrides) ? working.overrides : {};
  if (working.overrides !== undefined && !isPlainObject(working.overrides)) {
    warnings.push('Malformed overrides object; reset overrides.');
  }

  const characters = sanitizeCharacterOverrides(
    rawOverrides.characters,
    renameMap,
    now,
    warnings
  );
  const tierListParams = sanitizeTierListParamsOverride(
    rawOverrides.tierListParams,
    now,
    warnings
  );
  const accountBenchmark = sanitizeAccountBenchmarkOverride(
    rawOverrides.accountBenchmark,
    now,
    warnings
  );
  const customEndgamePresets = sanitizeCustomEndgamePresets(
    working.customEndgamePresets,
    warnings
  );
  const investments = sanitizeInvestments(working.investments, warnings);

  let applyInvestments: boolean | undefined;
  if (working.applyInvestments !== undefined) {
    if (typeof working.applyInvestments === 'boolean') {
      applyInvestments = working.applyInvestments;
    } else {
      warnings.push('Invalid applyInvestments flag; reverted to default (true).');
    }
  }

  let rosterSort: RosterSortPreference | undefined;
  if (working.rosterSort !== undefined) {
    if (isPlainObject(working.rosterSort)) {
      const validSortKeys: ReadonlySet<RosterSortKey> = new Set([
        'releaseDate',
        'tier',
        'name',
      ]);
      const rawBy = working.rosterSort.by;
      const rawDir = working.rosterSort.direction;
      const by: RosterSortKey =
        typeof rawBy === 'string' && validSortKeys.has(rawBy as RosterSortKey)
          ? (rawBy as RosterSortKey)
          : 'releaseDate';
      const direction: 'asc' | 'desc' =
        rawDir === 'asc' || rawDir === 'desc'
          ? rawDir
          : by === 'name'
            ? 'asc'
            : 'desc';
      if (by !== rawBy) {
        warnings.push(`Unknown rosterSort.by "${String(rawBy)}"; defaulted to "releaseDate".`);
      }
      rosterSort = { by, direction };
    } else {
      warnings.push('Invalid rosterSort preference; ignored.');
    }
  }

  let updatedAt = now;
  if (isValidIsoTimestamp(working.updatedAt)) {
    updatedAt = working.updatedAt;
  } else if (working.updatedAt !== undefined) {
    warnings.push('Invalid updatedAt timestamp; replaced with current timestamp.');
  }

  const profile: UserProfile = {
    schemaVersion: CURRENT_USER_SCHEMA_VERSION,
    theme,
    ...(rosterSort ? { rosterSort } : {}),
    builtIds,
    overrides: {
      characters,
      ...(tierListParams ? { tierListParams } : {}),
      ...(accountBenchmark ? { accountBenchmark } : {}),
    },
    ...(investments ? { investments } : {}),
    ...(applyInvestments !== undefined ? { applyInvestments } : {}),
    ...(customEndgamePresets ? { customEndgamePresets } : {}),
    updatedAt,
  };

  if (
    typeof working.lastSeenChangelogVersion === 'string' &&
    working.lastSeenChangelogVersion.trim().length > 0
  ) {
    profile.lastSeenChangelogVersion = working.lastSeenChangelogVersion.trim();
  }

  return { profile, warnings };
}

function summarizeValueShort(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return String(value);
  }
  if (Array.isArray(value)) {
    if (value.every((item) => isPlainObject(item) && typeof item.type === 'string')) {
      return (value as EffectBlock[])
        .map((block) => {
          if (block.type === 'formula') return `formula(${block.expression})`;
          if (block.type === 'flat') return `flat(${block.value})`;
          if (block.type === 'statEffect') return `${block.stat}(${block.amount})`;
          return `elementMod(+${block.weak.length}/-${block.resistant.length})`;
        })
        .join(' + ');
    }
    return JSON.stringify(value);
  }
  if (
    isPlainObject(value) &&
    ('effects' in value || 'baseStrengthDelta' in value || 'summary' in value || 'tagsToAdd' in value)
  ) {
    const parts: string[] = [];
    if (typeof value.summary === 'string' && value.summary.trim().length > 0) {
      parts.push(value.summary.trim());
    }
    if (typeof value.baseStrengthDelta === 'number') {
      parts.push(`baseDelta(${value.baseStrengthDelta >= 0 ? '+' : ''}${value.baseStrengthDelta})`);
    }
    if (Array.isArray(value.tagsToAdd) && value.tagsToAdd.length > 0) {
      parts.push(`tags(+${value.tagsToAdd.join(',')})`);
    }
    if (Array.isArray(value.effects) && value.effects.length > 0) {
      parts.push(summarizeValueShort(value.effects));
    }
    return parts.join(' | ') || '{}';
  }
  return JSON.stringify(value);
}

const SCALAR_TOP_FIELDS: readonly (keyof Character)[] = [
  'name',
  'released',
  'onBanner',
  'bannerEndDate',
  'rank',
  'specialty',
  'attribute',
  'coreStat',
  'attackType',
  'faction',
  'assistType',
  'baseStrength',
  'fieldTime',
  'stunBuildup',
  'stunExtension',
  'anomalyBuildup',
] as const;

const OBJECT_LIST_FIELDS: readonly (keyof Character)[] = [
  'additionalAbility',
  'extraSynergy',
  'tags',
  'synergyBonus',
  'teamSynergy',
  'investmentModifiers',
] as const;

function collectCharacterFieldChanges(prev: Character, next: Character): CharacterFieldChange[] {
  const changes: CharacterFieldChange[] = [];

  const pushIfChanged = (fieldPath: string, prevVal: unknown, nextVal: unknown) => {
    if (areCharacterFieldValuesEqual(prevVal, nextVal, fieldPath)) return;
    const kind: CharacterFieldChange['kind'] =
      prevVal === undefined ? 'added' : nextVal === undefined ? 'removed' : 'modified';
    changes.push({
      fieldPath,
      kind,
      prevValue: cloneValue(prevVal),
      nextValue: cloneValue(nextVal),
      summary: `${fieldPath}: ${summarizeValueShort(prevVal)} -> ${summarizeValueShort(nextVal)}`,
    });
  };

  for (const key of SCALAR_TOP_FIELDS) {
    pushIfChanged(key, prev[key], next[key]);
  }

  for (const key of CHARACTER_TRAITS_KEYS) {
    pushIfChanged(`traits.${key}`, prev.traits?.[key], next.traits?.[key]);
  }

  for (const key of OBJECT_LIST_FIELDS) {
    pushIfChanged(key, prev[key], next[key]);
  }

  for (const key of DAMAGE_BREAKDOWN_KEYS) {
    pushIfChanged(
      `damageBreakdown.${key}`,
      prev.damageBreakdown[key],
      next.damageBreakdown[key]
    );
  }

  for (const key of CHARACTER_FOCUS_KEYS) {
    pushIfChanged(`focus.${key}`, prev.focus[key], next.focus[key]);
  }

  for (const key of CHARACTER_BENEFITS_REQUIRED_KEYS) {
    pushIfChanged(`benefits.${key}`, prev.benefits[key], next.benefits[key]);
  }
  pushIfChanged('benefits.damageBonus', prev.benefits.damageBonus, next.benefits.damageBonus);

  return changes;
}

/**
 * Maintainer helper comparing two snapshots of canonical Character[] arrays and producing
 * per-agent field/formula change summaries + `affectedCharacterIds` ready to paste into
 * `data/changelog.json`.
 */
export function diffCanonicalCharacters(
  prev: readonly Character[],
  next: readonly Character[]
): CanonicalCharactersDiffResult {
  const prevMap = new Map(prev.map((c) => [c.id, c]));
  const nextMap = new Map(next.map((c) => [c.id, c]));

  const addedCharacterIds: string[] = [];
  const removedCharacterIds: string[] = [];
  const modifiedCharacterIds: string[] = [];
  const changesByCharacter: CharacterDiffSummary[] = [];

  for (const nextChar of next) {
    const prevChar = prevMap.get(nextChar.id);
    if (!prevChar) {
      addedCharacterIds.push(nextChar.id);
      changesByCharacter.push({
        characterId: nextChar.id,
        characterName: nextChar.name,
        changeType: 'added',
        fieldChanges: [],
        summary: `Added ${nextChar.name} (${nextChar.attribute} ${nextChar.specialty}).`,
      });
      continue;
    }

    const fieldChanges = collectCharacterFieldChanges(prevChar, nextChar);
    if (fieldChanges.length > 0) {
      modifiedCharacterIds.push(nextChar.id);
      const changedPreview = fieldChanges.map((fc) => fc.summary).join('; ');
      changesByCharacter.push({
        characterId: nextChar.id,
        characterName: nextChar.name,
        changeType: 'modified',
        fieldChanges,
        summary: `Updated ${nextChar.name}: ${changedPreview}`,
      });
    }
  }

  for (const prevChar of prev) {
    if (!nextMap.has(prevChar.id)) {
      removedCharacterIds.push(prevChar.id);
      changesByCharacter.push({
        characterId: prevChar.id,
        characterName: prevChar.name,
        changeType: 'removed',
        fieldChanges: [],
        summary: `Removed ${prevChar.name} (${prevChar.id}).`,
      });
    }
  }

  const affectedCharacterIds = [
    ...addedCharacterIds,
    ...modifiedCharacterIds,
    ...removedCharacterIds,
  ];

  const categories: ChangelogCategory[] = ['characters'];
  if (modifiedCharacterIds.length > 0) {
    categories.push('balance');
  }

  const summaryParts: string[] = [];
  if (addedCharacterIds.length > 0) {
    const names = addedCharacterIds.map((id) => nextMap.get(id)?.name ?? id);
    summaryParts.push(`Added ${names.join(', ')}`);
  }
  if (modifiedCharacterIds.length > 0) {
    const names = modifiedCharacterIds.map((id) => nextMap.get(id)?.name ?? id);
    summaryParts.push(`Updated ${names.join(', ')}`);
  }
  if (removedCharacterIds.length > 0) {
    const names = removedCharacterIds.map((id) => prevMap.get(id)?.name ?? id);
    summaryParts.push(`Removed ${names.join(', ')}`);
  }

  return {
    addedCharacterIds,
    removedCharacterIds,
    modifiedCharacterIds,
    affectedCharacterIds,
    changesByCharacter,
    changelogTemplate: {
      categories,
      summary: summaryParts.length > 0 ? `${summaryParts.join('. ')}.` : 'No character changes.',
      details: changesByCharacter.map((c) => c.summary),
      affectedCharacterIds,
    },
  };
}

export function formatChangelogSnippet(
  diff: CanonicalCharactersDiffResult,
  version: string,
  date?: string
): ChangelogEntry {
  const entry: ChangelogEntry = {
    version,
    ...(date ? { date } : {}),
    categories: [...diff.changelogTemplate.categories],
    summary: diff.changelogTemplate.summary,
    ...(diff.changelogTemplate.details.length > 0
      ? { details: [...diff.changelogTemplate.details] }
      : {}),
    ...(diff.affectedCharacterIds.length > 0
      ? { affectedCharacterIds: [...diff.affectedCharacterIds] }
      : {}),
  };
  return entry;
}

/**
 * Maintainer validator checking every canonical Character invariant:
 * kebab-case ID, non-(TBD) name, valid enums, 0.25 baseStrength increments,
 * fieldTime <= 2.0, finite numeric subfields, valid predicates, and EffectBlock hygiene.
 */
export function validateCharacterSchema(char: Character): string[] {
  const errors: string[] = [];
  if (!isPlainObject(char)) {
    return ['Character entry must be a plain object.'];
  }

  if (typeof char.id !== 'string' || !KEBAB_CASE_ID_RE.test(char.id)) {
    errors.push(`id "${String(char.id)}" must be a non-empty kebab-case identifier.`);
  }
  if (typeof char.name !== 'string' || char.name.trim().length === 0) {
    errors.push('name must be a non-empty string.');
  } else if (/\(TBD\)$/.test(char.name)) {
    errors.push(`name "${char.name}" must not end with "(TBD)".`);
  }
  if (typeof char.released !== 'boolean') {
    errors.push('released must be a boolean.');
  }
  if (char.onBanner !== undefined && typeof char.onBanner !== 'boolean') {
    errors.push('onBanner must be a boolean when defined.');
  }
  if (char.bannerEndDate !== undefined) {
    if (
      typeof char.bannerEndDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(char.bannerEndDate)
    ) {
      errors.push('bannerEndDate must be a YYYY-MM-DD string when defined.');
    }
    if (char.onBanner !== true) {
      errors.push('bannerEndDate may only be set when onBanner is true.');
    }
  }
  if (char.rank !== 'S' && char.rank !== 'A') {
    errors.push(`rank "${String(char.rank)}" must be "S" or "A".`);
  }
  if (!SPECIALTY_SET.has(char.specialty)) {
    errors.push(`specialty "${String(char.specialty)}" is not a valid Specialty.`);
  }
  if (!ATTRIBUTE_SET.has(char.attribute)) {
    errors.push(`attribute "${String(char.attribute)}" is not a valid Attribute.`);
  }
  if (!ASSIST_TYPE_SET.has(char.assistType)) {
    errors.push(`assistType "${String(char.assistType)}" is not a valid AssistType.`);
  }
  if (typeof char.coreStat !== 'string') {
    errors.push('coreStat must be a string.');
  }
  if (typeof char.attackType !== 'string') {
    errors.push('attackType must be a string.');
  }
  if (typeof char.faction !== 'string') {
    errors.push('faction must be a string.');
  }

  errors.push(...validateAdditionalAbility(char.additionalAbility));
  errors.push(...validateExtraSynergy(char.extraSynergy));
  errors.push(...validateCharacterTraits(char.traits));
  errors.push(...validateInvestmentModifiers(char.investmentModifiers));

  if (!isFiniteNumber(char.baseStrength)) {
    errors.push('baseStrength must be a finite number.');
  } else if (!isQuarterIncrement(char.baseStrength)) {
    errors.push(`baseStrength (${char.baseStrength}) must be in 0.25 increments.`);
  }

  if (!isFiniteNumber(char.fieldTime)) {
    errors.push('fieldTime must be a finite number.');
  } else if (char.fieldTime > 2.0) {
    errors.push(`fieldTime (${char.fieldTime}) must be <= 2.0.`);
  }

  if (!isFiniteNumber(char.stunBuildup)) {
    errors.push('stunBuildup must be a finite number.');
  }
  if (!isFiniteNumber(char.stunExtension)) {
    errors.push('stunExtension must be a finite number.');
  }
  if (!isFiniteNumber(char.anomalyBuildup)) {
    errors.push('anomalyBuildup must be a finite number.');
  }

  if (!Array.isArray(char.tags) || !char.tags.every((t) => typeof t === 'string')) {
    errors.push('tags must be an array of strings.');
  }

  errors.push(...validateEffectBlockArray(char.synergyBonus, 'synergyBonus'));
  errors.push(...validateEffectBlockArray(char.teamSynergy, 'teamSynergy'));

  if (!isPlainObject(char.damageBreakdown)) {
    errors.push('damageBreakdown must be an object.');
  } else {
    for (const key of DAMAGE_BREAKDOWN_KEYS) {
      const value = char.damageBreakdown[key];
      if (!isFiniteNumber(value) || value < 0) {
        errors.push(`damageBreakdown.${key} must be a non-negative finite number.`);
      }
    }
  }

  if (!isPlainObject(char.focus)) {
    errors.push('focus must be an object.');
  } else {
    for (const key of CHARACTER_FOCUS_KEYS) {
      if (!isFiniteNumber(char.focus[key])) {
        errors.push(`focus.${key} must be a finite number.`);
      }
    }
  }

  if (!isPlainObject(char.benefits)) {
    errors.push('benefits must be an object.');
  } else {
    for (const key of CHARACTER_BENEFITS_REQUIRED_KEYS) {
      if (!isFiniteNumber(char.benefits[key])) {
        errors.push(`benefits.${key} must be a finite number.`);
      }
    }
    if (
      char.benefits.damageBonus !== undefined &&
      !isFiniteNumber(char.benefits.damageBonus)
    ) {
      errors.push('benefits.damageBonus must be a finite number when defined.');
    }
  }

  return errors;
}
