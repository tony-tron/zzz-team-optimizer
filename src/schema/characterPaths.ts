import {
  ACTION_DAMAGE_TYPES,
  AGENT_RANKS,
  ANOMALY_SUBTYPES,
  ASSIST_TYPES,
  ATTRIBUTES,
  DYNAMIC_ATTRIBUTE_MODES,
  SPECIALTIES,
  type AdditionalAbility,
  type AdditionalAbilityCondition,
  type AdditionalAbilityField,
  type AgentNumericField,
  type AgentPredicate,
  type Character,
  type CharacterBenefits,
  type CharacterFocus,
  type CharacterTraits,
  type DamageBreakdown,
  type EffectBlock,
  type EffectFilter,
  type EffectScope,
  type EffectTrigger,
  type ExtraSynergyRule,
  type InvestmentModifiers,
  type InvestmentTierModifier,
  type StatEffectKey,
} from '@/types';

const UNSAFE_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

export const DAMAGE_BREAKDOWN_KEYS: readonly (keyof DamageBreakdown)[] = [
  'basicAttack',
  'dashAttack',
  'dodgeCounter',
  'assistFollowup',
  'specialAttack',
  'exSpecialAttack',
  'chainAttack',
  'ultimate',
  'anomalyDamage',
  'otherDamage',
] as const;

export const CHARACTER_FOCUS_KEYS: readonly (keyof CharacterFocus)[] = [
  'shield',
  'healing',
  'quickAssist',
  'chain',
  'chainEnablement',
  'aftershock',
  'exSpecial',
  'ultimate',
  'ultimateEnablement',
  'critRate',
  'etherVeil',
  'abloom',
  'teamSheerForce',
  'gashBuildup',
] as const;

export const CHARACTER_BENEFITS_REQUIRED_KEYS: readonly Exclude<
  keyof CharacterBenefits,
  'damageBonus'
>[] = [
  'hp',
  'atk',
  'def',
  'resShred',
  'defShred',
  'impact',
  'critRate',
  'critDamage',
  'energyRegen',
  'sharpnessRegen',
] as const;

export const CHARACTER_BENEFITS_KEYS: readonly (keyof CharacterBenefits)[] = [
  ...CHARACTER_BENEFITS_REQUIRED_KEYS,
  'damageBonus',
] as const;

export const CHARACTER_TRAITS_KEYS: readonly (keyof CharacterTraits)[] = [
  'anomalySubtype',
  'dynamicAttributeMode',
  'forceLeadSlot',
  'ignoreStunWindowForMultiplier',
] as const;

export const AGENT_NUMERIC_FIELDS: ReadonlySet<AgentNumericField> = new Set<AgentNumericField>([
  'fieldTime',
  'stunBuildup',
  'stunExtension',
  'anomalyBuildup',
  'focus.shield',
  'focus.healing',
  'focus.quickAssist',
  'focus.chain',
  'focus.chainEnablement',
  'focus.aftershock',
  'focus.exSpecial',
  'focus.ultimate',
  'focus.ultimateEnablement',
  'focus.critRate',
  'focus.etherVeil',
  'focus.abloom',
  'focus.teamSheerForce',
  'focus.gashBuildup',
  'benefits.hp',
  'benefits.atk',
  'benefits.def',
  'benefits.resShred',
  'benefits.defShred',
  'benefits.impact',
  'benefits.critRate',
  'benefits.critDamage',
  'benefits.energyRegen',
  'benefits.sharpnessRegen',
]);

export const ADDITIONAL_ABILITY_FIELDS: ReadonlySet<AdditionalAbilityField> =
  new Set<AdditionalAbilityField>(['attribute', 'specialty', 'faction', 'assistType']);

const EFFECT_SCOPES: ReadonlySet<EffectScope> = new Set<EffectScope>([
  'team',
  'perMatchingAgent',
  'bestMatchingAgent',
  'fieldTimeDistributed',
  'self',
]);

const STAT_EFFECT_KEYS: ReadonlySet<StatEffectKey> = new Set<StatEffectKey>([
  'dmgBonusPct',
  'atkPct',
  'flatAtk',
  'hpPct',
  'defPct',
  'critRatePct',
  'critDmgPct',
  'defShredPct',
  'resShredPct',
  'sheerDmgPct',
  'anomalyDmgPct',
  'anomalyProficiency',
  'anomalyBuildupPct',
  'abloomDmgPct',
  'stunDmgMultPct',
  'stunRecoveryReductionPct',
  'stunBuildupPct',
  'flatDazePct',
  'decibels',
  'energyRegen',
  'lacerationDmgPct',
  'sharpDmgPct',
  'flatScore',
]);

const UPTIME_SOURCES = new Set([
  'anomaly',
  'perAttributeAnomaly',
  'disorder',
  'exSpecial',
  'ultimate',
  'stun',
  'chain',
  'abloom',
  'contamination',
]);

const SQUAD_THRESHOLD_METRICS = new Set([
  'defensiveAssist',
  'evasiveAssist',
  'numSupport',
  'numStun',
  'numAttack',
  'numAnomaly',
  'numDefense',
  'numRupture',
  'numArmorer',
  'numPhysical',
  'numFire',
  'numIce',
  'numElectric',
  'numEther',
  'numWind',
  'numLumiflux',
  'etherVeil',
  'hasAftershock',
  'hasAttributeAnomaly',
]);

const ATTRIBUTE_SET: ReadonlySet<string> = new Set(ATTRIBUTES);
const SPECIALTY_SET: ReadonlySet<string> = new Set(SPECIALTIES);
const ASSIST_TYPE_SET: ReadonlySet<string> = new Set(ASSIST_TYPES);
const AGENT_RANK_SET: ReadonlySet<string> = new Set(AGENT_RANKS);
const ANOMALY_SUBTYPE_SET: ReadonlySet<string> = new Set(ANOMALY_SUBTYPES);
const DYNAMIC_ATTRIBUTE_MODE_SET: ReadonlySet<string> = new Set(DYNAMIC_ATTRIBUTE_MODES);
const ACTION_DAMAGE_TYPE_SET: ReadonlySet<string> = new Set(ACTION_DAMAGE_TYPES);

const OPTIONAL_CHARACTER_PATHS: ReadonlySet<string> = new Set([
  'onBanner',
  'bannerEndDate',
  'extraSynergy',
  'traits',
  'traits.anomalySubtype',
  'traits.dynamicAttributeMode',
  'traits.forceLeadSlot',
  'traits.ignoreStunWindowForMultiplier',
  'benefits.damageBonus',
  'investmentModifiers',
  'investmentModifiers.sigWEngineName',
  'investmentModifiers.baselineInvestment',
  'investmentModifiers.isFreeInvestment',
  'investmentModifiers.sigWEngine',
  'investmentModifiers.wEnginePhases',
  'investmentModifiers.wEnginePhases.1',
  'investmentModifiers.wEnginePhases.2',
  'investmentModifiers.wEnginePhases.3',
  'investmentModifiers.wEnginePhases.4',
  'investmentModifiers.wEnginePhases.5',
  'investmentModifiers.mindscapes',
  'investmentModifiers.mindscapes.1',
  'investmentModifiers.mindscapes.2',
  'investmentModifiers.mindscapes.3',
  'investmentModifiers.mindscapes.4',
  'investmentModifiers.mindscapes.5',
  'investmentModifiers.mindscapes.6',
  'investmentModifiers.potentials',
  'investmentModifiers.potentials.1',
  'investmentModifiers.potentials.2',
  'investmentModifiers.potentials.3',
  'investmentModifiers.potentials.4',
  'investmentModifiers.potentials.5',
  'investmentModifiers.potentials.6',
]);

export const VALID_CHARACTER_FIELD_PATHS: ReadonlySet<string> = new Set([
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
  'additionalAbility',
  'extraSynergy',
  'traits',
  'traits.anomalySubtype',
  'traits.dynamicAttributeMode',
  'traits.forceLeadSlot',
  'traits.ignoreStunWindowForMultiplier',
  'baseStrength',
  'tags',
  'synergyBonus',
  'teamSynergy',
  'fieldTime',
  'stunBuildup',
  'stunExtension',
  'anomalyBuildup',
  'damageBreakdown',
  ...DAMAGE_BREAKDOWN_KEYS.map((k) => `damageBreakdown.${k}`),
  'focus',
  ...CHARACTER_FOCUS_KEYS.map((k) => `focus.${k}`),
  'benefits',
  ...CHARACTER_BENEFITS_KEYS.map((k) => `benefits.${k}`),
  'investmentModifiers',
  'investmentModifiers.sigWEngineName',
  'investmentModifiers.baselineInvestment',
  'investmentModifiers.isFreeInvestment',
  'investmentModifiers.sigWEngine',
  'investmentModifiers.wEnginePhases',
  'investmentModifiers.wEnginePhases.1',
  'investmentModifiers.wEnginePhases.2',
  'investmentModifiers.wEnginePhases.3',
  'investmentModifiers.wEnginePhases.4',
  'investmentModifiers.wEnginePhases.5',
  'investmentModifiers.mindscapes',
  'investmentModifiers.mindscapes.1',
  'investmentModifiers.mindscapes.2',
  'investmentModifiers.mindscapes.3',
  'investmentModifiers.mindscapes.4',
  'investmentModifiers.mindscapes.5',
  'investmentModifiers.mindscapes.6',
  'investmentModifiers.potentials',
  'investmentModifiers.potentials.1',
  'investmentModifiers.potentials.2',
  'investmentModifiers.potentials.3',
  'investmentModifiers.potentials.4',
  'investmentModifiers.potentials.5',
  'investmentModifiers.potentials.6',
]);

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isQuarterIncrement(value: number): boolean {
  const scaled = value * 4;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

export function parseSafeDotPath(fieldPath: string): string[] | null {
  if (typeof fieldPath !== 'string' || fieldPath.length === 0) {
    return null;
  }
  const segments = fieldPath.split('.');
  for (const segment of segments) {
    if (segment.length === 0 || UNSAFE_SEGMENTS.has(segment)) {
      return null;
    }
  }
  return segments;
}

export function isValidCharacterFieldPath(fieldPath: string): boolean {
  if (!parseSafeDotPath(fieldPath)) return false;
  return VALID_CHARACTER_FIELD_PATHS.has(fieldPath);
}

export function isOptionalCharacterFieldPath(fieldPath: string): boolean {
  return OPTIONAL_CHARACTER_PATHS.has(fieldPath);
}

export function cloneValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (UNSAFE_SEGMENTS.has(k)) continue;
    if (v !== undefined) {
      out[k] = cloneValue(v);
    }
  }
  return out as T;
}

export function deepEqualValues(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqualValues(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;
    const keysA = Object.keys(objA).filter((k) => objA[k] !== undefined);
    const keysB = Object.keys(objB).filter((k) => objB[k] !== undefined);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!Object.hasOwn(objB, key)) return false;
      if (!deepEqualValues(objA[key], objB[key])) return false;
    }
    return true;
  }
  return false;
}

export function areCharacterFieldValuesEqual(
  a: unknown,
  b: unknown,
  fieldPath?: string
): boolean {
  if (fieldPath && isOptionalCharacterFieldPath(fieldPath)) {
    const normA = a === undefined ? null : a;
    const normB = b === undefined ? null : b;
    if (normA === null && normB === null) return true;
  }
  return deepEqualValues(a, b);
}

export function validateEffectFilter(filter: unknown, pathLabel: string): string[] {
  const errors: string[] = [];
  if (!isPlainObject(filter)) {
    errors.push(`${pathLabel}: filter must be an object.`);
    return errors;
  }
  const f = filter as Partial<EffectFilter>;
  if (f.specialties !== undefined) {
    if (!Array.isArray(f.specialties) || !f.specialties.every((s) => SPECIALTY_SET.has(String(s)))) {
      errors.push(`${pathLabel}.filter.specialties contains an invalid specialty.`);
    }
  }
  if (f.attributes !== undefined) {
    if (!Array.isArray(f.attributes) || !f.attributes.every((a) => ATTRIBUTE_SET.has(String(a)))) {
      errors.push(`${pathLabel}.filter.attributes contains an invalid attribute.`);
    }
  }
  if (f.actions !== undefined) {
    if (!Array.isArray(f.actions) || !f.actions.every((a) => ACTION_DAMAGE_TYPE_SET.has(String(a)))) {
      errors.push(`${pathLabel}.filter.actions contains an invalid action type.`);
    }
  }
  if (f.tags !== undefined) {
    if (!Array.isArray(f.tags) || !f.tags.every((t) => typeof t === 'string')) {
      errors.push(`${pathLabel}.filter.tags must be an array of strings.`);
    }
  }
  if (f.assistTypes !== undefined) {
    if (!Array.isArray(f.assistTypes) || !f.assistTypes.every((t) => ASSIST_TYPE_SET.has(String(t)))) {
      errors.push(`${pathLabel}.filter.assistTypes contains an invalid assist type.`);
    }
  }
  if (f.characterNames !== undefined) {
    if (
      !Array.isArray(f.characterNames) ||
      !f.characterNames.every((n) => typeof n === 'string' && n.trim().length > 0)
    ) {
      errors.push(`${pathLabel}.filter.characterNames must be an array of non-empty strings.`);
    }
  }
  return errors;
}

export function validateEffectTrigger(trigger: unknown, pathLabel: string): string[] {
  const errors: string[] = [];
  if (!isPlainObject(trigger) || typeof trigger.kind !== 'string') {
    errors.push(`${pathLabel}: trigger must be an object with a valid kind.`);
    return errors;
  }
  const t = trigger as Partial<EffectTrigger>;
  switch (t.kind) {
    case 'always':
      break;
    case 'uptime':
      if (!UPTIME_SOURCES.has(String(t.source))) {
        errors.push(`${pathLabel}.trigger.source "${String(t.source)}" is invalid.`);
      }
      if (!isFiniteNumber(t.durationSec) || t.durationSec < 0) {
        errors.push(`${pathLabel}.trigger.durationSec must be a non-negative finite number.`);
      }
      if (t.stacks !== undefined && (!isFiniteNumber(t.stacks) || t.stacks < 0)) {
        errors.push(`${pathLabel}.trigger.stacks must be a non-negative finite number.`);
      }
      if (t.perAgent !== undefined && typeof t.perAgent !== 'boolean') {
        errors.push(`${pathLabel}.trigger.perAgent must be a boolean.`);
      }
      if (t.perAgent === true) {
        const perAgentSources = new Set(['exSpecial', 'ultimate']);
        if (!perAgentSources.has(String(t.source))) {
          errors.push(
            `${pathLabel}.trigger.perAgent is only supported for "exSpecial" and "ultimate" uptime sources.`
          );
        }
        if (Array.isArray(t.additionalSources)) {
          for (const extra of t.additionalSources) {
            if (!perAgentSources.has(String(extra?.source))) {
              errors.push(
                `${pathLabel}.trigger.additionalSources with perAgent=true only supports "exSpecial" and "ultimate".`
              );
            }
          }
        }
      }
      break;
    case 'stunWindow':
      if (t.outsideWindow !== undefined && typeof t.outsideWindow !== 'boolean') {
        errors.push(`${pathLabel}.trigger.outsideWindow must be a boolean.`);
      }
      if (
        t.includeRecoveryReductionBonus !== undefined &&
        typeof t.includeRecoveryReductionBonus !== 'boolean'
      ) {
        errors.push(`${pathLabel}.trigger.includeRecoveryReductionBonus must be a boolean.`);
      }
      if (
        t.windowDurationSec !== undefined &&
        (!isFiniteNumber(t.windowDurationSec) ||
          t.windowDurationSec <= 0 ||
          t.windowDurationSec > 60)
      ) {
        errors.push(`${pathLabel}.trigger.windowDurationSec must be a finite number in (0, 60].`);
      }
      break;
    case 'squadThreshold':
      if (!SQUAD_THRESHOLD_METRICS.has(String(t.metric))) {
        errors.push(`${pathLabel}.trigger.metric "${String(t.metric)}" is invalid.`);
      }
      if (!['>=', '==', '>'].includes(String(t.op))) {
        errors.push(`${pathLabel}.trigger.op "${String(t.op)}" is invalid.`);
      }
      if (!isFiniteNumber(t.value)) {
        errors.push(`${pathLabel}.trigger.value must be a finite number.`);
      }
      break;
    case 'squadCountTable':
      if (!SPECIALTY_SET.has(String(t.specialty))) {
        errors.push(`${pathLabel}.trigger.specialty "${String(t.specialty)}" is invalid.`);
      }
      if (!Array.isArray(t.values) || t.values.length !== 4 || !t.values.every(isFiniteNumber)) {
        errors.push(`${pathLabel}.trigger.values must be a 4-tuple of finite numbers.`);
      }
      break;
    case 'squadTag':
      if (typeof t.tag !== 'string' || t.tag.trim().length === 0) {
        errors.push(`${pathLabel}.trigger.tag must be a non-empty string.`);
      }
      break;
    default:
      errors.push(`${pathLabel}.trigger.kind "${String((trigger as { kind: unknown }).kind)}" is unknown.`);
  }
  return errors;
}

export function validateEffectBlock(block: unknown, pathLabel: string): string[] {
  const errors: string[] = [];
  if (!isPlainObject(block) || typeof block.type !== 'string') {
    errors.push(`${pathLabel} must be an EffectBlock object with a valid type.`);
    return errors;
  }
  if (block.id !== undefined && typeof block.id !== 'string') {
    errors.push(`${pathLabel}.id must be a string.`);
  }
  if (block.label !== undefined && typeof block.label !== 'string') {
    errors.push(`${pathLabel}.label must be a string.`);
  }
  if (block.enabled !== undefined && typeof block.enabled !== 'boolean') {
    errors.push(`${pathLabel}.enabled must be a boolean.`);
  }

  switch (block.type) {
    case 'flat':
      if (!isFiniteNumber(block.value)) {
        errors.push(`${pathLabel}.value must be a finite number.`);
      }
      break;
    case 'elementMod': {
      if (!Array.isArray(block.weak) || !block.weak.every((a) => ATTRIBUTE_SET.has(String(a)))) {
        errors.push(`${pathLabel}.weak must be an array of valid Attributes.`);
      }
      if (
        !Array.isArray(block.resistant) ||
        !block.resistant.every((a) => ATTRIBUTE_SET.has(String(a)))
      ) {
        errors.push(`${pathLabel}.resistant must be an array of valid Attributes.`);
      }
      if (
        block.resistantDmgPct !== undefined &&
        block.resistantDmgPct !== 20 &&
        block.resistantDmgPct !== 40
      ) {
        errors.push(`${pathLabel}.resistantDmgPct must be 20 or 40.`);
      }
      if (Array.isArray(block.weak) && Array.isArray(block.resistant)) {
        const weakSet = new Set(block.weak);
        for (const attr of block.resistant) {
          if (weakSet.has(attr)) {
            errors.push(`${pathLabel}: attribute "${String(attr)}" cannot be both weak and resistant.`);
          }
        }
      }
      break;
    }
    case 'statEffect':
      if (!EFFECT_SCOPES.has(block.scope as EffectScope)) {
        errors.push(`${pathLabel}.scope "${String(block.scope)}" is invalid.`);
      }
      if (!STAT_EFFECT_KEYS.has(block.stat as StatEffectKey)) {
        errors.push(`${pathLabel}.stat "${String(block.stat)}" is invalid.`);
      }
      if (!isFiniteNumber(block.amount)) {
        errors.push(`${pathLabel}.amount must be a finite number.`);
      }
      if (block.filter !== undefined) {
        errors.push(...validateEffectFilter(block.filter, pathLabel));
      }
      if (block.trigger !== undefined) {
        errors.push(...validateEffectTrigger(block.trigger, pathLabel));
      }
      if (block.additionalBonuses !== undefined) {
        if (!Array.isArray(block.additionalBonuses)) {
          errors.push(`${pathLabel}.additionalBonuses must be an array.`);
        } else {
          block.additionalBonuses.forEach((bonus, bonusIdx) => {
            const bLabel = `${pathLabel}.additionalBonuses[${bonusIdx}]`;
            if (!isPlainObject(bonus)) {
              errors.push(`${bLabel} must be an object.`);
              return;
            }
            if (!STAT_EFFECT_KEYS.has(bonus.stat as StatEffectKey)) {
              errors.push(`${bLabel}.stat "${String(bonus.stat)}" is invalid.`);
            }
            if (!isFiniteNumber(bonus.amount)) {
              errors.push(`${bLabel}.amount must be a finite number.`);
            }
            if (
              bonus.scope !== undefined &&
              !EFFECT_SCOPES.has(bonus.scope as EffectScope)
            ) {
              errors.push(`${bLabel}.scope "${String(bonus.scope)}" is invalid.`);
            }
            if (bonus.filter !== undefined) {
              errors.push(...validateEffectFilter(bonus.filter, bLabel));
            }
          });
        }
      }
      break;
    case 'formula':
      if (typeof block.expression !== 'string' || block.expression.trim().length === 0) {
        errors.push(`${pathLabel}.expression must be a non-empty formula string.`);
      } else {
        if (block.expression.includes('=>')) {
          errors.push(`${pathLabel}.expression must not contain legacy arrow functions ("=>").`);
        }
        if (/\b(Buff|Nerf)\(/.test(block.expression)) {
          errors.push(`${pathLabel}.expression must not contain legacy Buff()/Nerf() calls.`);
        }
        if (/\bMath\./.test(block.expression)) {
          errors.push(`${pathLabel}.expression must use normalized Max/Min/Sqrt instead of Math.*.`);
        }
      }
      break;
    default:
      errors.push(`${pathLabel}.type "${String(block.type)}" is invalid.`);
  }
  return errors;
}

export function validateEffectBlockArray(blocks: unknown, pathLabel: string): string[] {
  if (!Array.isArray(blocks)) {
    return [`${pathLabel} must be an array of EffectBlock.`];
  }
  const errors: string[] = [];
  blocks.forEach((block, index) => {
    errors.push(...validateEffectBlock(block, `${pathLabel}[${index}]`));
  });
  return errors;
}

export function validateAgentPredicate(predicate: unknown, pathLabel: string): string[] {
  if (!isPlainObject(predicate) || typeof predicate.kind !== 'string') {
    return [`${pathLabel} must be a valid AgentPredicate object.`];
  }
  const p = predicate as Partial<AgentPredicate>;
  switch (p.kind) {
    case 'fieldEquals':
      if (!ADDITIONAL_ABILITY_FIELDS.has(p.field as AdditionalAbilityField)) {
        return [`${pathLabel}.field "${String(p.field)}" is invalid.`];
      }
      if (typeof p.value !== 'string' || p.value.length === 0) {
        return [`${pathLabel}.value must be a non-empty string.`];
      }
      return [];
    case 'hasTag':
      if (typeof p.tag !== 'string' || p.tag.length === 0) {
        return [`${pathLabel}.tag must be a non-empty string.`];
      }
      return [];
    case 'numericCompare':
      if (!AGENT_NUMERIC_FIELDS.has(p.field as AgentNumericField)) {
        return [`${pathLabel}.field "${String(p.field)}" is invalid.`];
      }
      if (!['>', '>=', '<', '<=', '==', '!='].includes(String(p.op))) {
        return [`${pathLabel}.op "${String(p.op)}" is invalid.`];
      }
      if (!isFiniteNumber(p.value)) {
        return [`${pathLabel}.value must be a finite number.`];
      }
      return [];
    case 'and':
    case 'or': {
      if (!Array.isArray(p.predicates) || p.predicates.length === 0) {
        return [`${pathLabel}.predicates must be a non-empty array.`];
      }
      const errors: string[] = [];
      p.predicates.forEach((sub, idx) => {
        errors.push(...validateAgentPredicate(sub, `${pathLabel}.predicates[${idx}]`));
      });
      return errors;
    }
    case 'not':
      return validateAgentPredicate(p.predicate, `${pathLabel}.predicate`);
    default:
      return [`${pathLabel}.kind "${String((predicate as { kind: unknown }).kind)}" is invalid.`];
  }
}

export function validateAdditionalAbility(value: unknown, pathLabel = 'additionalAbility'): string[] {
  if (!isPlainObject(value) || !Array.isArray(value.any) || value.any.length === 0) {
    return [`${pathLabel}.any must be a non-empty array.`];
  }
  const errors: string[] = [];
  (value as unknown as AdditionalAbility).any.forEach(
    (cond: AdditionalAbilityCondition, index: number) => {
    if (!isPlainObject(cond)) {
      errors.push(`${pathLabel}.any[${index}] must be an object.`);
      return;
    }
    if (!ADDITIONAL_ABILITY_FIELDS.has(cond.field)) {
      errors.push(`${pathLabel}.any[${index}].field "${String(cond.field)}" is invalid.`);
    }
    if (typeof cond.value !== 'string' || cond.value.trim().length === 0) {
      errors.push(`${pathLabel}.any[${index}].value must be a non-empty string.`);
    }
  });
  return errors;
}

export function validateExtraSynergy(value: unknown, pathLabel = 'extraSynergy'): string[] {
  if (value === undefined) return [];
  if (!isPlainObject(value)) {
    return [`${pathLabel} must be an object when defined.`];
  }
  const rule = value as Partial<ExtraSynergyRule>;
  const errors = validateAgentPredicate(rule.condition, `${pathLabel}.condition`);
  if (
    !Array.isArray(rule.bonuses) ||
    rule.bonuses.length !== 2 ||
    !rule.bonuses.every(isFiniteNumber)
  ) {
    errors.push(`${pathLabel}.bonuses must be a 2-tuple of finite numbers.`);
  }
  return errors;
}

export function validateCharacterTraits(value: unknown, pathLabel = 'traits'): string[] {
  if (value === undefined) return [];
  if (!isPlainObject(value)) {
    return [`${pathLabel} must be an object when defined.`];
  }
  const errors: string[] = [];
  const t = value as Partial<CharacterTraits>;
  if (t.anomalySubtype !== undefined && !ANOMALY_SUBTYPE_SET.has(String(t.anomalySubtype))) {
    errors.push(`${pathLabel}.anomalySubtype "${String(t.anomalySubtype)}" is invalid.`);
  }
  if (
    t.dynamicAttributeMode !== undefined &&
    !DYNAMIC_ATTRIBUTE_MODE_SET.has(String(t.dynamicAttributeMode))
  ) {
    errors.push(`${pathLabel}.dynamicAttributeMode "${String(t.dynamicAttributeMode)}" is invalid.`);
  }
  if (t.forceLeadSlot !== undefined && typeof t.forceLeadSlot !== 'boolean') {
    errors.push(`${pathLabel}.forceLeadSlot must be a boolean.`);
  }
  if (
    t.ignoreStunWindowForMultiplier !== undefined &&
    typeof t.ignoreStunWindowForMultiplier !== 'boolean'
  ) {
    errors.push(`${pathLabel}.ignoreStunWindowForMultiplier must be a boolean.`);
  }
  return errors;
}

export function validateInvestmentTierEntry(
  value: unknown,
  pathLabel: string
): string[] {
  if (Array.isArray(value)) {
    return validateEffectBlockArray(value, pathLabel);
  }
  if (!isPlainObject(value)) {
    return [`${pathLabel} must be an EffectBlock[] array or InvestmentTierModifier object.`];
  }
  const errors: string[] = [];
  const mod = value as Partial<InvestmentTierModifier>;
  if (mod.summary !== undefined && typeof mod.summary !== 'string') {
    errors.push(`${pathLabel}.summary must be a string.`);
  }
  if (mod.baseStrengthDelta !== undefined && !isFiniteNumber(mod.baseStrengthDelta)) {
    errors.push(`${pathLabel}.baseStrengthDelta must be a finite number.`);
  }
  if (
    mod.tagsToAdd !== undefined &&
    (!Array.isArray(mod.tagsToAdd) || !mod.tagsToAdd.every((t) => typeof t === 'string'))
  ) {
    errors.push(`${pathLabel}.tagsToAdd must be an array of strings.`);
  }
  if (mod.effects !== undefined) {
    errors.push(...validateEffectBlockArray(mod.effects, `${pathLabel}.effects`));
  }
  if (
    mod.buildEase !== undefined &&
    mod.buildEase !== 'high' &&
    mod.buildEase !== 'moderate'
  ) {
    errors.push(`${pathLabel}.buildEase must be "high" or "moderate".`);
  }
  if (mod.buildEaseNote !== undefined && typeof mod.buildEaseNote !== 'string') {
    errors.push(`${pathLabel}.buildEaseNote must be a string.`);
  }
  return errors;
}

function validateBaselineInvestment(
  value: unknown,
  pathLabel: string
): string[] {
  if (!isPlainObject(value)) {
    return [`${pathLabel} must be an object.`];
  }
  const errors: string[] = [];
  if (value.mindscape !== undefined) {
    const m = value.mindscape;
    if (typeof m !== 'number' || !Number.isInteger(m) || m < 0 || m > 6) {
      errors.push(`${pathLabel}.mindscape must be an integer 0..6.`);
    }
  }
  if (value.wEnginePhase !== undefined) {
    const w = value.wEnginePhase;
    if (typeof w !== 'number' || !Number.isInteger(w) || w < 0 || w > 5) {
      errors.push(`${pathLabel}.wEnginePhase must be an integer 0..5.`);
    }
  }
  if (
    value.hasSigWEngine !== undefined &&
    typeof value.hasSigWEngine !== 'boolean'
  ) {
    errors.push(`${pathLabel}.hasSigWEngine must be a boolean.`);
  }
  if (value.potential !== undefined) {
    const p = value.potential;
    if (typeof p !== 'number' || !Number.isInteger(p) || p < 0 || p > 6) {
      errors.push(`${pathLabel}.potential must be an integer 0..6.`);
    }
  }
  return errors;
}

export function validateInvestmentModifiers(
  value: unknown,
  pathLabel = 'investmentModifiers'
): string[] {
  if (value === undefined) return [];
  if (!isPlainObject(value)) {
    return [`${pathLabel} must be an object when defined.`];
  }
  const errors: string[] = [];
  const mods = value as Partial<InvestmentModifiers>;
  if (mods.sigWEngineName !== undefined && typeof mods.sigWEngineName !== 'string') {
    errors.push(`${pathLabel}.sigWEngineName must be a string.`);
  }
  if (mods.baselineInvestment !== undefined) {
    errors.push(
      ...validateBaselineInvestment(
        mods.baselineInvestment,
        `${pathLabel}.baselineInvestment`
      )
    );
  }
  if (
    mods.isFreeInvestment !== undefined &&
    typeof mods.isFreeInvestment !== 'boolean'
  ) {
    errors.push(`${pathLabel}.isFreeInvestment must be a boolean.`);
  }
  if (mods.sigWEngine !== undefined) {
    errors.push(...validateInvestmentTierEntry(mods.sigWEngine, `${pathLabel}.sigWEngine`));
  }
  if (mods.wEnginePhases !== undefined) {
    if (!isPlainObject(mods.wEnginePhases)) {
      errors.push(`${pathLabel}.wEnginePhases must be an object.`);
    } else {
      for (const [phase, entry] of Object.entries(mods.wEnginePhases)) {
        const num = Number(phase);
        if (!Number.isInteger(num) || num < 1 || num > 5) {
          errors.push(`${pathLabel}.wEnginePhases["${phase}"] key must be an integer 1..5.`);
        }
        if (entry !== undefined) {
          errors.push(
            ...validateInvestmentTierEntry(entry, `${pathLabel}.wEnginePhases.${phase}`)
          );
        }
      }
    }
  }
  if (mods.mindscapes !== undefined) {
    if (!isPlainObject(mods.mindscapes)) {
      errors.push(`${pathLabel}.mindscapes must be an object.`);
    } else {
      for (const [level, entry] of Object.entries(mods.mindscapes)) {
        const num = Number(level);
        if (!Number.isInteger(num) || num < 1 || num > 6) {
          errors.push(`${pathLabel}.mindscapes["${level}"] key must be an integer 1..6.`);
        }
        if (entry !== undefined) {
          errors.push(...validateInvestmentTierEntry(entry, `${pathLabel}.mindscapes.${level}`));
        }
      }
    }
  }
  if (mods.potentials !== undefined) {
    if (!isPlainObject(mods.potentials)) {
      errors.push(`${pathLabel}.potentials must be an object.`);
    } else {
      for (const [level, entry] of Object.entries(mods.potentials)) {
        const num = Number(level);
        if (!Number.isInteger(num) || num < 1 || num > 6) {
          errors.push(`${pathLabel}.potentials["${level}"] key must be an integer 1..6.`);
        }
        if (entry !== undefined) {
          errors.push(...validateInvestmentTierEntry(entry, `${pathLabel}.potentials.${level}`));
        }
      }
    }
  }
  return errors;
}

/**
 * Validates that a candidate user override value matches the structural/type
 * expectations for a Character dot-path (without enforcing maintainer-only
 * balance conventions like 0.25 increments).
 */
export function validateCharacterOverrideValue(fieldPath: string, value: unknown): string[] {
  if (!isValidCharacterFieldPath(fieldPath)) {
    return [`Unknown or unsupported Character field path "${fieldPath}".`];
  }

  switch (fieldPath) {
    case 'name':
      return typeof value === 'string' && value.trim().length > 0
        ? []
        : ['name must be a non-empty string.'];
    case 'released':
    case 'onBanner':
    case 'traits.forceLeadSlot':
    case 'traits.ignoreStunWindowForMultiplier':
      if (fieldPath !== 'released' && (value === undefined || value === null)) return [];
      return typeof value === 'boolean' ? [] : [`${fieldPath} must be a boolean.`];
    case 'bannerEndDate':
      if (value === undefined || value === null) return [];
      return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? []
        : ['bannerEndDate must be a YYYY-MM-DD string.'];
    case 'rank':
      return AGENT_RANK_SET.has(String(value)) ? [] : [`Invalid rank "${String(value)}".`];
    case 'specialty':
      return SPECIALTY_SET.has(String(value)) ? [] : [`Invalid specialty "${String(value)}".`];
    case 'attribute':
      return ATTRIBUTE_SET.has(String(value)) ? [] : [`Invalid attribute "${String(value)}".`];
    case 'assistType':
      return ASSIST_TYPE_SET.has(String(value)) ? [] : [`Invalid assistType "${String(value)}".`];
    case 'coreStat':
    case 'attackType':
    case 'faction':
      return typeof value === 'string' ? [] : [`${fieldPath} must be a string.`];
    case 'additionalAbility':
      return validateAdditionalAbility(value);
    case 'extraSynergy':
      return value === null ? [] : validateExtraSynergy(value);
    case 'traits':
      return value === null ? [] : validateCharacterTraits(value);
    case 'traits.anomalySubtype':
      if (value === undefined || value === null) return [];
      return ANOMALY_SUBTYPE_SET.has(String(value))
        ? []
        : [`Invalid traits.anomalySubtype "${String(value)}".`];
    case 'traits.dynamicAttributeMode':
      if (value === undefined || value === null) return [];
      return DYNAMIC_ATTRIBUTE_MODE_SET.has(String(value))
        ? []
        : [`Invalid traits.dynamicAttributeMode "${String(value)}".`];
    case 'baseStrength':
    case 'fieldTime':
    case 'stunBuildup':
    case 'stunExtension':
    case 'anomalyBuildup':
      return isFiniteNumber(value) ? [] : [`${fieldPath} must be a finite number.`];
    case 'tags':
      return Array.isArray(value) && value.every((t) => typeof t === 'string')
        ? []
        : ['tags must be an array of strings.'];
    case 'synergyBonus':
    case 'teamSynergy':
      return validateEffectBlockArray(value, fieldPath);
    case 'benefits.damageBonus':
      if (value === undefined || value === null) return [];
      return isFiniteNumber(value) ? [] : ['benefits.damageBonus must be a finite number.'];
    case 'damageBreakdown': {
      if (!isPlainObject(value)) return ['damageBreakdown must be an object.'];
      const errors: string[] = [];
      for (const key of DAMAGE_BREAKDOWN_KEYS) {
        const num = value[key];
        if (!isFiniteNumber(num) || num < 0) {
          errors.push(`damageBreakdown.${key} must be a non-negative finite number.`);
        }
      }
      return errors;
    }
    case 'focus': {
      if (!isPlainObject(value)) return ['focus must be an object.'];
      const errors: string[] = [];
      for (const key of CHARACTER_FOCUS_KEYS) {
        if (!isFiniteNumber(value[key])) {
          errors.push(`focus.${key} must be a finite number.`);
        }
      }
      return errors;
    }
    case 'benefits': {
      if (!isPlainObject(value)) return ['benefits must be an object.'];
      const errors: string[] = [];
      for (const key of CHARACTER_BENEFITS_REQUIRED_KEYS) {
        if (!isFiniteNumber(value[key])) {
          errors.push(`benefits.${key} must be a finite number.`);
        }
      }
      if (value.damageBonus !== undefined && !isFiniteNumber(value.damageBonus)) {
        errors.push('benefits.damageBonus must be a finite number when defined.');
      }
      return errors;
    }
    case 'investmentModifiers':
      return value === null ? [] : validateInvestmentModifiers(value);
    case 'investmentModifiers.sigWEngineName':
      if (value === undefined || value === null) return [];
      return typeof value === 'string'
        ? []
        : ['investmentModifiers.sigWEngineName must be a string.'];
    case 'investmentModifiers.baselineInvestment':
      return value === undefined || value === null
        ? []
        : validateBaselineInvestment(value, fieldPath);
    case 'investmentModifiers.isFreeInvestment':
      if (value === undefined || value === null) return [];
      return typeof value === 'boolean'
        ? []
        : ['investmentModifiers.isFreeInvestment must be a boolean.'];
    case 'investmentModifiers.sigWEngine':
      return value === undefined || value === null
        ? []
        : validateInvestmentTierEntry(value, fieldPath);
    case 'investmentModifiers.wEnginePhases':
      return value === undefined || value === null
        ? []
        : validateInvestmentModifiers({ wEnginePhases: value });
    case 'investmentModifiers.mindscapes':
      return value === undefined || value === null
        ? []
        : validateInvestmentModifiers({ mindscapes: value });
    case 'investmentModifiers.potentials':
      return value === undefined || value === null
        ? []
        : validateInvestmentModifiers({ potentials: value });
    default:
      break;
  }

  if (fieldPath.startsWith('damageBreakdown.')) {
    return isFiniteNumber(value) && value >= 0
      ? []
      : [`${fieldPath} must be a non-negative finite number.`];
  }
  if (fieldPath.startsWith('focus.') || fieldPath.startsWith('benefits.')) {
    return isFiniteNumber(value) ? [] : [`${fieldPath} must be a finite number.`];
  }
  if (
    fieldPath.startsWith('investmentModifiers.wEnginePhases.') ||
    fieldPath.startsWith('investmentModifiers.mindscapes.') ||
    fieldPath.startsWith('investmentModifiers.potentials.')
  ) {
    return value === undefined || value === null
      ? []
      : validateInvestmentTierEntry(value, fieldPath);
  }

  return [`Unhandled Character field path "${fieldPath}".`];
}

/**
 * Validates that a candidate value matches the strict canonical Character schema
 * for a given dot-path (used by maintainer schema validation).
 */
export function validateCharacterFieldValue(fieldPath: string, value: unknown): string[] {
  const baseErrors = validateCharacterOverrideValue(fieldPath, value);
  if (baseErrors.length > 0) {
    return baseErrors;
  }

  if (fieldPath === 'name' && typeof value === 'string' && value.endsWith('(TBD)')) {
    return ['name must not end with "(TBD)".'];
  }
  if (fieldPath === 'baseStrength' && typeof value === 'number' && !isQuarterIncrement(value)) {
    return ['baseStrength must be in 0.25 increments.'];
  }
  if (fieldPath === 'fieldTime' && typeof value === 'number' && value > 2.0) {
    return ['fieldTime must be <= 2.0.'];
  }

  return [];
}

export function formatCharacterKeyOrder(character: Character): Character {
  const ordered: Record<string, unknown> = {};
  const keyOrder: readonly (keyof Character)[] = [
    'id',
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
    'additionalAbility',
    'extraSynergy',
    'traits',
    'baseStrength',
    'tags',
    'synergyBonus',
    'teamSynergy',
    'fieldTime',
    'stunBuildup',
    'stunExtension',
    'anomalyBuildup',
    'damageBreakdown',
    'focus',
    'benefits',
    'investmentModifiers',
  ];

  for (const key of keyOrder) {
    const val = character[key];
    if (val !== undefined) {
      ordered[key] = cloneValue(val);
    }
  }
  return ordered as unknown as Character;
}

export function validateEffectBlockTypesOnly(blocks: EffectBlock[]): boolean {
  return validateEffectBlockArray(blocks, 'effects').length === 0;
}
