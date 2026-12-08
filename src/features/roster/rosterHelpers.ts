import { CANONICAL_CHARACTERS } from '@/data';
import {
  defaultInvestmentForCharacter,
  evalAgentPredicate,
  resolveWEnginePhase,
} from '@/engine';
import {
  type AdditionalAbilityCondition,
  type AgentNumericField,
  type AgentPredicate,
  type Attribute,
  type Character,
  type CharacterBenefits,
  type CharacterFocus,
  type CharacterTierEntry,
  type CharacterTraits,
  type DamageBreakdown,
  type OverrideConflict,
  type RosterSortKey,
  type Specialty,
} from '@/types';

export type { RosterSortKey };

const CANONICAL_RELEASE_ORDER_BY_ID: ReadonlyMap<string, number> = new Map(
  CANONICAL_CHARACTERS.map((char, index) => [char.id, index])
);

export type RosterStatusFilter =
  | 'all'
  | 'built'
  | 'unbuilt'
  | 'customized'
  | 'conflicts'
  | 'unreleased';

export interface RosterFilterCriteria {
  searchQuery: string;
  attributes: readonly Attribute[];
  specialties: readonly Specialty[];
  status: RosterStatusFilter;
  sortBy?: RosterSortKey;
  sortDirection?: 'asc' | 'desc';
}

export interface FilterRosterOptions {
  characters: readonly Character[];
  criteria: RosterFilterCriteria;
  builtIdSet: ReadonlySet<string>;
  customizedFieldsByChar: Readonly<Record<string, readonly string[]>>;
  conflictsByChar: Readonly<Record<string, readonly OverrideConflict[]>>;
}

export interface RosterSummaryCounts {
  totalCount: number;
  builtCount: number;
  unbuiltCount: number;
  customizedCount: number;
  conflictCharacterCount: number;
  totalConflictCount: number;
  unreleasedCount: number;
}

export interface RosterStatusOption {
  value: RosterStatusFilter;
  label: string;
}

export const ROSTER_STATUS_OPTIONS: readonly RosterStatusOption[] = [
  { value: 'all', label: 'All' },
  { value: 'built', label: 'Built' },
  { value: 'unbuilt', label: 'Unbuilt' },
  { value: 'customized', label: 'Customized' },
  { value: 'conflicts', label: 'Conflicts' },
  { value: 'unreleased', label: 'Unreleased' },
] as const;

export const ROSTER_SORT_OPTIONS: readonly { value: RosterSortKey; label: string }[] = [
  { value: 'releaseDate', label: 'Release Date' },
  { value: 'tier', label: 'Tier Score' },
  { value: 'name', label: 'Name' },
] as const;

export interface DamageBreakdownFieldMeta {
  key: keyof DamageBreakdown;
  fieldPath: `damageBreakdown.${keyof DamageBreakdown}`;
  label: string;
}

export const DAMAGE_BREAKDOWN_FIELDS: readonly DamageBreakdownFieldMeta[] = [
  { key: 'basicAttack', fieldPath: 'damageBreakdown.basicAttack', label: 'Basic Attack' },
  { key: 'dashAttack', fieldPath: 'damageBreakdown.dashAttack', label: 'Dash Attack' },
  { key: 'dodgeCounter', fieldPath: 'damageBreakdown.dodgeCounter', label: 'Dodge Counter' },
  { key: 'assistFollowup', fieldPath: 'damageBreakdown.assistFollowup', label: 'Assist Follow-up' },
  { key: 'specialAttack', fieldPath: 'damageBreakdown.specialAttack', label: 'Special Attack' },
  { key: 'exSpecialAttack', fieldPath: 'damageBreakdown.exSpecialAttack', label: 'EX Special Attack' },
  { key: 'chainAttack', fieldPath: 'damageBreakdown.chainAttack', label: 'Chain Attack' },
  { key: 'ultimate', fieldPath: 'damageBreakdown.ultimate', label: 'Ultimate' },
  { key: 'anomalyDamage', fieldPath: 'damageBreakdown.anomalyDamage', label: 'Anomaly Damage' },
  { key: 'otherDamage', fieldPath: 'damageBreakdown.otherDamage', label: 'Other Damage' },
] as const;

export interface CharacterFocusFieldMeta {
  key: keyof CharacterFocus;
  fieldPath: `focus.${keyof CharacterFocus}`;
  label: string;
}

export const CHARACTER_FOCUS_FIELDS: readonly CharacterFocusFieldMeta[] = [
  { key: 'shield', fieldPath: 'focus.shield', label: 'Shield' },
  { key: 'healing', fieldPath: 'focus.healing', label: 'Healing' },
  { key: 'quickAssist', fieldPath: 'focus.quickAssist', label: 'Quick Assist' },
  { key: 'chain', fieldPath: 'focus.chain', label: 'Chain' },
  { key: 'chainEnablement', fieldPath: 'focus.chainEnablement', label: 'Chain Enablement' },
  { key: 'aftershock', fieldPath: 'focus.aftershock', label: 'Aftershock' },
  { key: 'exSpecial', fieldPath: 'focus.exSpecial', label: 'EX Special' },
  { key: 'ultimate', fieldPath: 'focus.ultimate', label: 'Ultimate' },
  { key: 'ultimateEnablement', fieldPath: 'focus.ultimateEnablement', label: 'Ultimate Enablement' },
  { key: 'critRate', fieldPath: 'focus.critRate', label: 'CRIT Rate' },
  { key: 'etherVeil', fieldPath: 'focus.etherVeil', label: 'Ether Veil' },
  { key: 'abloom', fieldPath: 'focus.abloom', label: 'Abloom' },
  { key: 'teamSheerForce', fieldPath: 'focus.teamSheerForce', label: 'Team Sheer Force' },
  { key: 'gashBuildup', fieldPath: 'focus.gashBuildup', label: 'Gash Buildup' },
] as const;

export interface CharacterBenefitsFieldMeta {
  key: keyof CharacterBenefits;
  fieldPath: `benefits.${keyof CharacterBenefits}`;
  label: string;
  optional?: boolean;
}

export const CHARACTER_BENEFITS_FIELDS: readonly CharacterBenefitsFieldMeta[] = [
  { key: 'hp', fieldPath: 'benefits.hp', label: 'HP' },
  { key: 'atk', fieldPath: 'benefits.atk', label: 'ATK' },
  { key: 'def', fieldPath: 'benefits.def', label: 'DEF' },
  { key: 'resShred', fieldPath: 'benefits.resShred', label: 'RES Shred' },
  { key: 'defShred', fieldPath: 'benefits.defShred', label: 'DEF Shred' },
  { key: 'damageBonus', fieldPath: 'benefits.damageBonus', label: 'Damage Bonus', optional: true },
  { key: 'impact', fieldPath: 'benefits.impact', label: 'Impact' },
  { key: 'critRate', fieldPath: 'benefits.critRate', label: 'CRIT Rate' },
  { key: 'critDamage', fieldPath: 'benefits.critDamage', label: 'CRIT DMG' },
  { key: 'energyRegen', fieldPath: 'benefits.energyRegen', label: 'Energy Regen' },
  { key: 'sharpnessRegen', fieldPath: 'benefits.sharpnessRegen', label: 'Sharpness Regen' },
] as const;

export interface TraitBadgeMeta {
  key: string;
  label: string;
  detail?: string;
  variant: 'info' | 'accent' | 'warning' | 'secondary';
}

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

/**
 * Snaps a finite numeric value to the nearest 0.25 increment.
 */
export function snapToQuarterStep(value: number, fallback = 0): number {
  if (!Number.isFinite(value)) return fallback;
  return normalizeZero(Math.round(value * 4) / 4);
}

/**
 * Steps a numeric value by `deltaSteps * 0.25` and snaps to 0.25 increments,
 * with optional inclusive [min, max] clamping.
 */
export function stepQuarterValue(
  current: number,
  deltaSteps: number,
  options?: { min?: number; max?: number }
): number {
  const base = Number.isFinite(current) ? current : 0;
  let next = snapToQuarterStep(base + deltaSteps * 0.25);
  if (options?.min !== undefined && next < options.min) {
    next = options.min;
  }
  if (options?.max !== undefined && next > options.max) {
    next = options.max;
  }
  return normalizeZero(next);
}

/**
 * Clamps `fieldTime` to [min, max] (default 0..2.0) and snaps to 0.25 step increments.
 */
export function clampFieldTime(
  value: number,
  options?: { min?: number; max?: number; snapToQuarter?: boolean }
): number {
  const min = options?.min ?? 0;
  const max = options?.max ?? 2.0;
  const snap = options?.snapToQuarter ?? true;
  if (!Number.isFinite(value)) return normalizeZero(Math.max(min, 0));

  let clamped = Math.min(max, Math.max(min, value));
  if (snap) {
    clamped = snapToQuarterStep(clamped);
    clamped = Math.min(max, Math.max(min, clamped));
  }
  return normalizeZero(clamped);
}

/**
 * Clamps non-negative action damage breakdown inputs cleanly.
 */
export function clampNonNegativeNumber(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return normalizeZero(Math.round(value * 10000) / 10000);
}

/**
 * Rounds arbitrary float inputs to 4 decimal places while preserving sign.
 */
export function roundStatInput(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return normalizeZero(Math.round(value * 10000) / 10000);
}

/**
 * Case-insensitive search matching agent name, faction, or tags.
 */
export function matchesRosterSearch(character: Character, query: string): boolean {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return true;

  if (character.name.toLowerCase().includes(trimmed)) return true;
  if (character.faction.toLowerCase().includes(trimmed)) return true;
  if (character.tags.some((tag) => tag.toLowerCase().includes(trimmed))) return true;

  return false;
}

/**
 * Filters roster characters by search query, attributes, specialties, and status.
 */
export function filterRosterCharacters({
  characters,
  criteria,
  builtIdSet,
  customizedFieldsByChar,
  conflictsByChar,
}: FilterRosterOptions): Character[] {
  const attributeSet =
    criteria.attributes.length > 0 ? new Set<Attribute>(criteria.attributes) : null;
  const specialtySet =
    criteria.specialties.length > 0 ? new Set<Specialty>(criteria.specialties) : null;

  return characters.filter((char) => {
    if (!matchesRosterSearch(char, criteria.searchQuery)) {
      return false;
    }
    if (attributeSet && !attributeSet.has(char.attribute)) {
      return false;
    }
    if (specialtySet && !specialtySet.has(char.specialty)) {
      return false;
    }

    switch (criteria.status) {
      case 'built':
        return builtIdSet.has(char.id);
      case 'unbuilt':
        return !builtIdSet.has(char.id);
      case 'customized':
        return (customizedFieldsByChar[char.id]?.length ?? 0) > 0;
      case 'conflicts':
        return (conflictsByChar[char.id]?.length ?? 0) > 0;
      case 'unreleased':
        return !char.released;
      case 'all':
      default:
        return true;
    }
  });
}

/**
 * Sorts filtered roster characters by release date (canonical order), tier score, or name.
 */
export function sortRosterCharacters(
  characters: readonly Character[],
  sortBy: RosterSortKey = 'releaseDate',
  tierByCharacterId?: ReadonlyMap<string, CharacterTierEntry>,
  sortDirection?: 'asc' | 'desc',
  releaseOrderById: ReadonlyMap<string, number> = CANONICAL_RELEASE_ORDER_BY_ID
): Character[] {
  const defaultDir = sortBy === 'name' ? 'asc' : 'desc';
  const dir = sortDirection ?? defaultDir;
  const mul = dir === 'asc' ? 1 : -1;

  const fallbackIndex = new Map<string, number>(
    characters.map((char, idx) => [char.id, idx])
  );

  return [...characters].sort((a, b) => {
    let cmp = 0;

    switch (sortBy) {
      case 'releaseDate': {
        const idxA = releaseOrderById.get(a.id) ?? fallbackIndex.get(a.id) ?? 0;
        const idxB = releaseOrderById.get(b.id) ?? fallbackIndex.get(b.id) ?? 0;
        cmp = idxA - idxB;
        break;
      }
      case 'tier': {
        const tierA = tierByCharacterId?.get(a.id);
        const tierB = tierByCharacterId?.get(b.id);
        const scoreA = tierA ? tierA.tierScore : -1;
        const scoreB = tierB ? tierB.tierScore : -1;
        cmp = scoreA - scoreB;
        if (cmp === 0) {
          const maxA = tierA ? tierA.maxTeamStrength : a.baseStrength;
          const maxB = tierB ? tierB.maxTeamStrength : b.baseStrength;
          cmp = maxA - maxB;
        }
        break;
      }
      case 'name': {
        cmp = a.name.localeCompare(b.name);
        break;
      }
    }

    if (cmp !== 0) {
      return cmp * mul;
    }

    const baseDiff = b.baseStrength - a.baseStrength;
    if (baseDiff !== 0) return baseDiff;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Computes roster-wide built, customized, conflict, and unreleased summary counts.
 */
export function computeRosterSummaryCounts(
  characters: readonly Character[],
  builtIdSet: ReadonlySet<string>,
  customizedFieldsByChar: Readonly<Record<string, readonly string[]>>,
  conflictsByChar: Readonly<Record<string, readonly OverrideConflict[]>>
): RosterSummaryCounts {
  let builtCount = 0;
  let customizedCount = 0;
  let conflictCharacterCount = 0;
  let totalConflictCount = 0;
  let unreleasedCount = 0;

  for (const char of characters) {
    if (builtIdSet.has(char.id)) builtCount += 1;
    if ((customizedFieldsByChar[char.id]?.length ?? 0) > 0) customizedCount += 1;
    const conflicts = conflictsByChar[char.id];
    if (conflicts && conflicts.length > 0) {
      conflictCharacterCount += 1;
      totalConflictCount += conflicts.length;
    }
    if (!char.released) unreleasedCount += 1;
  }

  return {
    totalCount: characters.length,
    builtCount,
    unbuiltCount: characters.length - builtCount,
    customizedCount,
    conflictCharacterCount,
    totalConflictCount,
    unreleasedCount,
  };
}

/**
 * Maps optional CharacterTraits flags into human-readable Street-Tech badge descriptors.
 */
export function getCharacterTraitBadges(traits?: CharacterTraits): TraitBadgeMeta[] {
  if (!traits) return [];
  const badges: TraitBadgeMeta[] = [];

  if (traits.anomalySubtype === 'frost') {
    badges.push({ key: 'frost', label: 'Frost', detail: 'Independent Frost gauge', variant: 'info' });
  } else if (traits.anomalySubtype === 'honedEdge') {
    badges.push({ key: 'honedEdge', label: 'Honed Edge', detail: 'Independent Honed Edge gauge', variant: 'info' });
  } else if (traits.anomalySubtype === 'auricInk') {
    badges.push({ key: 'auricInk', label: 'Auric Ink', detail: 'Independent Auric Ink gauge', variant: 'secondary' });
  } else if (traits.anomalySubtype === 'genesisFlare') {
    badges.push({ key: 'genesisFlare', label: 'Genesis Flare', detail: 'Genesis Flare Fire sub-anomaly', variant: 'secondary' });
  }

  if (traits.dynamicAttributeMode) {
    badges.push({
      key: `dynamic-${traits.dynamicAttributeMode}`,
      label: 'Dynamic Attribute',
      detail: traits.dynamicAttributeMode === 'sunna' ? 'Sunna' : 'Yuzuha',
      variant: 'accent',
    });
  }

  if (traits.forceLeadSlot) {
    badges.push({
      key: 'forceLeadSlot',
      label: 'Lead Slot',
      detail: 'Forces squad Slot 1 lead position',
      variant: 'warning',
    });
  }

  if (traits.ignoreStunWindowForMultiplier) {
    badges.push({
      key: 'ignoreStunWindowForMultiplier',
      label: 'Stun Window Bypass',
      detail: 'Receives StunDMG outside stun window',
      variant: 'accent',
    });
  }

  return badges;
}

const ABILITY_FIELD_LABELS: Readonly<Record<AdditionalAbilityCondition['field'], string>> = {
  attribute: 'Attribute',
  specialty: 'Specialty',
  faction: 'Faction',
  assistType: 'Assist',
};

export function formatAdditionalAbilityCondition(cond: AdditionalAbilityCondition): string {
  return `${ABILITY_FIELD_LABELS[cond.field]}: ${cond.value}`;
}

/**
 * Returns all roster characters (excluding `character` itself) that satisfy at least
 * one condition in `character.additionalAbility.any`.
 */
export function getAdditionalAbilityMatchingCharacters(
  character: Character,
  allCharacters: Iterable<Character>
): Character[] {
  const conditions = character.additionalAbility.any;
  if (conditions.length === 0) return [];
  const matches: Character[] = [];
  for (const candidate of allCharacters) {
    if (candidate.id === character.id) continue;
    if (conditions.some((cond) => candidate[cond.field] === cond.value)) {
      matches.push(candidate);
    }
  }
  return matches;
}

/**
 * Returns all roster characters (excluding `character` itself) that satisfy
 * `character.extraSynergy.condition`, if defined.
 */
export function getExtraSynergyMatchingCharacters(
  character: Character,
  allCharacters: Iterable<Character>
): Character[] {
  const rule = character.extraSynergy;
  if (!rule) return [];
  const matches: Character[] = [];
  for (const candidate of allCharacters) {
    if (candidate.id === character.id) continue;
    if (evalAgentPredicate(rule.condition, candidate)) {
      matches.push(candidate);
    }
  }
  return matches;
}

const AGENT_NUMERIC_FIELD_LABELS: Readonly<Partial<Record<AgentNumericField, string>>> = {
  fieldTime: 'Field Time',
  stunBuildup: 'Stun Buildup',
  stunExtension: 'Stun Extension',
  anomalyBuildup: 'Anomaly Buildup',
  'focus.aftershock': 'Aftershock Focus',
  'focus.shield': 'Shield Focus',
  'focus.healing': 'Healing Focus',
  'focus.quickAssist': 'Quick Assist Focus',
  'focus.chain': 'Chain Focus',
  'focus.chainEnablement': 'Chain Enablement',
  'focus.exSpecial': 'EX Special Focus',
  'focus.ultimate': 'Ultimate Focus',
  'focus.ultimateEnablement': 'Ultimate Enablement',
  'focus.critRate': 'CRIT Rate Focus',
  'focus.etherVeil': 'Ether Veil Focus',
  'focus.abloom': 'Abloom Focus',
  'focus.teamSheerForce': 'Team Sheer Force',
  'focus.gashBuildup': 'Gash Buildup',
  'benefits.energyRegen': 'Energy Regen Benefit',
  'benefits.sharpnessRegen': 'Sharpness Regen Benefit',
};

/**
 * Formats a declarative AgentPredicate into a clean human-readable rule string.
 */
export function formatAgentPredicate(predicate: AgentPredicate): string {
  switch (predicate.kind) {
    case 'fieldEquals':
      return `${ABILITY_FIELD_LABELS[predicate.field]} = ${predicate.value}`;
    case 'hasTag':
      return `Tag "${predicate.tag}"`;
    case 'numericCompare': {
      const label = AGENT_NUMERIC_FIELD_LABELS[predicate.field] ?? predicate.field;
      return `${label} ${predicate.op} ${predicate.value}`;
    }
    case 'and':
      return predicate.predicates
        .map((sub) =>
          sub.kind === 'or' ? `(${formatAgentPredicate(sub)})` : formatAgentPredicate(sub)
        )
        .join(' AND ');
    case 'or':
      return predicate.predicates
        .map((sub) =>
          sub.kind === 'and' ? `(${formatAgentPredicate(sub)})` : formatAgentPredicate(sub)
        )
        .join(' OR ');
    case 'not':
      return `NOT (${formatAgentPredicate(predicate.predicate)})`;
  }
}

export function formatScoreValue(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '0';
  const normalized = normalizeZero(value);
  return normalized.toFixed(decimals);
}

export function isFieldCustomized(
  customizedFields: readonly string[],
  fieldPath: string
): boolean {
  return customizedFields.includes(fieldPath);
}

export function hasGroupCustomization(
  customizedFields: readonly string[],
  groupPrefix: 'damageBreakdown' | 'focus' | 'benefits'
): boolean {
  return customizedFields.some(
    (path) => path === groupPrefix || path.startsWith(`${groupPrefix}.`)
  );
}

export function filterTagSuggestions(
  knownTags: readonly string[],
  existingTags: readonly string[],
  query: string
): string[] {
  const existingSet = new Set(existingTags.map((t) => t.toLowerCase()));
  const q = query.trim().toLowerCase();

  return knownTags.filter((tag) => {
    if (existingSet.has(tag.toLowerCase())) return false;
    if (!q) return true;
    return tag.toLowerCase().includes(q);
  });
}

/**
 * Formats a compact investment pill label when an agent differs from their character/rank baseline:
 * - S-Rank (M0 W0 baseline): returns `M1`..`M6`, `M0W1`..`M0W5`, or `M1W1`..`M6W5`; `null` at M0 W0.
 * - A-Rank & Free S-Rank (M6 W5 baseline, e.g. Nicole, Pyrois): returns `M5W5`, `M6W0`..`M6W4`, `M0W0`, etc.; `null` at M6 W5.
 * - Awakened Potential (free P6 baseline): appends `P0`..`P5` (or returns `P0`..`P5` alone) when `< P6`; `null` at exact baseline (e.g. M0W0P6 -> `null`).
 */
export function formatAgentInvestmentBadge(
  character: Pick<Character, 'rank' | 'investmentModifiers'>,
  investment?: {
    mindscape?: number;
    wEnginePhase?: number;
    hasSigWEngine?: boolean;
    potential?: number;
  }
): string | null {
  if (!investment) return null;
  const baseline = defaultInvestmentForCharacter(character);
  const rawMindscape = investment.mindscape ?? baseline.mindscape;
  const mindscape = Number.isFinite(rawMindscape)
    ? Math.max(0, Math.min(6, Math.round(rawMindscape)))
    : baseline.mindscape;
  const rawWPhase =
    typeof investment.wEnginePhase === 'number' &&
    Number.isFinite(investment.wEnginePhase)
      ? Math.max(0, Math.min(5, Math.round(investment.wEnginePhase)))
      : undefined;
  const wEnginePhase = resolveWEnginePhase(
    {
      ...(rawWPhase !== undefined
        ? { wEnginePhase: rawWPhase as 0 | 1 | 2 | 3 | 4 | 5 }
        : {}),
      ...(typeof investment.hasSigWEngine === 'boolean'
        ? { hasSigWEngine: investment.hasSigWEngine }
        : {}),
    },
    baseline.wEnginePhase
  );
  const hasPot = baseline.potential !== undefined;
  const rawPotential = investment.potential ?? baseline.potential;
  const potential =
    hasPot && typeof rawPotential === 'number' && Number.isFinite(rawPotential)
      ? Math.max(0, Math.min(6, Math.round(rawPotential)))
      : baseline.potential;

  const mindscapeDiffers = mindscape !== baseline.mindscape;
  const wDiffers = wEnginePhase !== baseline.wEnginePhase;
  const potDiffers = hasPot && potential !== baseline.potential;

  if (!mindscapeDiffers && !wDiffers && !potDiffers) {
    return null;
  }

  const potSuffix = potDiffers && potential !== undefined ? `P${potential}` : '';
  if (!mindscapeDiffers && !wDiffers) {
    return potSuffix || null;
  }
  if (wEnginePhase > 0 || baseline.wEnginePhase > 0) {
    return `M${mindscape}W${wEnginePhase}${potSuffix}`;
  }
  return `M${mindscape}${potSuffix}`;
}

/**
 * Formats a compact canonical baseline tag (e.g. `M2` for Standard S-Ranks,
 * `M6W5` for A-Ranks and Free S-Ranks) or `null` when baseline is M0W0.
 */
export function formatBaselineInvestmentTag(
  character: Pick<Character, 'rank' | 'investmentModifiers'>
): string | null {
  const baseline = defaultInvestmentForCharacter(character);
  if (baseline.mindscape === 0 && baseline.wEnginePhase === 0) {
    return null;
  }
  if (baseline.wEnginePhase > 0) {
    return `M${baseline.mindscape}W${baseline.wEnginePhase}`;
  }
  return `M${baseline.mindscape}`;
}

/**
 * Formats a signed investment strength delta with explicit sign (`+0.50`, `-0.50`, or `0.00`).
 */
export function formatSignedInvestmentDelta(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return (0).toFixed(decimals);
  const factor = 10 ** decimals;
  const rounded = normalizeZero(Math.round(value * factor) / factor);
  if (rounded > 0) return `+${rounded.toFixed(decimals)}`;
  return rounded.toFixed(decimals);
}
