import {
  ACTION_DAMAGE_TYPES,
  ATTRIBUTES,
  SPECIALTIES,
  type ActionDamageType,
  type Attribute,
  type CompiledEffectPreview,
  type EffectBlock,
  type EffectFilter,
  type EffectScope,
  type EffectTrigger,
  type ElementModEffectBlock,
  type FlatEffectBlock,
  type FormulaEffectBlock,
  type FormulaScope,
  type LintDiagnostic,
  type OverrideConflict,
  type ResistantDmgPct,
  type SampleBuffCategory,
  type SampleBuffPreset,
  type Specialty,
  type SquadThresholdMetric,
  type StatEffectBlock,
  type StatEffectKey,
  type UptimeSource,
} from '@/types';
import { computeBossStunProfileDeltas } from '@/engine/calibration';
import { lintFormulaFallback } from './formulaHelpers';

export interface StatEffectMeta {
  key: StatEffectKey;
  label: string;
  shortLabel: string;
  unit: '%' | 'pts';
  defaultAmount: number;
  step: number;
}

export const STAT_EFFECT_META: Record<StatEffectKey, StatEffectMeta> = {
  dmgBonusPct: {
    key: 'dmgBonusPct',
    label: 'DMG Bonus %',
    shortLabel: 'DMG%',
    unit: '%',
    defaultAmount: 25,
    step: 5,
  },
  atkPct: {
    key: 'atkPct',
    label: 'ATK %',
    shortLabel: 'ATK%',
    unit: '%',
    defaultAmount: 20,
    step: 5,
  },
  flatAtk: {
    key: 'flatAtk',
    label: 'Flat ATK',
    shortLabel: 'ATK',
    unit: 'pts',
    defaultAmount: 500,
    step: 50,
  },
  hpPct: {
    key: 'hpPct',
    label: 'Max HP %',
    shortLabel: 'HP%',
    unit: '%',
    defaultAmount: 25,
    step: 5,
  },
  defPct: {
    key: 'defPct',
    label: 'DEF %',
    shortLabel: 'DEF%',
    unit: '%',
    defaultAmount: 20,
    step: 5,
  },
  critRatePct: {
    key: 'critRatePct',
    label: 'CRIT Rate %',
    shortLabel: 'CR%',
    unit: '%',
    defaultAmount: 15,
    step: 5,
  },
  critDmgPct: {
    key: 'critDmgPct',
    label: 'CRIT DMG %',
    shortLabel: 'CDMG%',
    unit: '%',
    defaultAmount: 30,
    step: 5,
  },
  defShredPct: {
    key: 'defShredPct',
    label: 'Ignore / Shred DEF %',
    shortLabel: 'DEF Shred',
    unit: '%',
    defaultAmount: 15,
    step: 5,
  },
  resShredPct: {
    key: 'resShredPct',
    label: 'Ignore / Shred RES %',
    shortLabel: 'RES Shred',
    unit: '%',
    defaultAmount: 20,
    step: 5,
  },
  sheerDmgPct: {
    key: 'sheerDmgPct',
    label: 'Sheer DMG %',
    shortLabel: 'Sheer%',
    unit: '%',
    defaultAmount: 20,
    step: 5,
  },
  anomalyDmgPct: {
    key: 'anomalyDmgPct',
    label: 'Anomaly DMG %',
    shortLabel: 'Anom DMG%',
    unit: '%',
    defaultAmount: 25,
    step: 5,
  },
  anomalyProficiency: {
    key: 'anomalyProficiency',
    label: 'Anomaly Proficiency',
    shortLabel: 'AP',
    unit: 'pts',
    defaultAmount: 30,
    step: 10,
  },
  anomalyBuildupPct: {
    key: 'anomalyBuildupPct',
    label: 'Anomaly Buildup %',
    shortLabel: 'Buildup%',
    unit: '%',
    defaultAmount: 20,
    step: 5,
  },
  abloomDmgPct: {
    key: 'abloomDmgPct',
    label: 'Abloom DMG %',
    shortLabel: 'Abloom%',
    unit: '%',
    defaultAmount: 10,
    step: 5,
  },
  stunDmgMultPct: {
    key: 'stunDmgMultPct',
    label: 'Stun DMG Multiplier %',
    shortLabel: 'Stun Mult%',
    unit: '%',
    defaultAmount: 30,
    step: 5,
  },
  stunRecoveryReductionPct: {
    key: 'stunRecoveryReductionPct',
    label: 'Stun Recovery Reduction %',
    shortLabel: 'Stun Rec-',
    unit: '%',
    defaultAmount: 10,
    step: 5,
  },
  stunBuildupPct: {
    key: 'stunBuildupPct',
    label: 'Daze / Stun Buildup %',
    shortLabel: 'Daze%',
    unit: '%',
    defaultAmount: 20,
    step: 5,
  },
  flatDazePct: {
    key: 'flatDazePct',
    label: 'Instant / Boss Daze %',
    shortLabel: 'Boss Daze%',
    unit: '%',
    defaultAmount: 15,
    step: 5,
  },
  decibels: {
    key: 'decibels',
    label: 'Decibels',
    shortLabel: 'Decibels',
    unit: 'pts',
    defaultAmount: 300,
    step: 50,
  },
  energyRegen: {
    key: 'energyRegen',
    label: 'Energy Regen',
    shortLabel: 'ER',
    unit: 'pts',
    defaultAmount: 0.4,
    step: 0.1,
  },
  lacerationDmgPct: {
    key: 'lacerationDmgPct',
    label: 'Laceration DMG %',
    shortLabel: 'Laceration%',
    unit: '%',
    defaultAmount: 25,
    step: 5,
  },
  sharpDmgPct: {
    key: 'sharpDmgPct',
    label: 'Sharp DMG %',
    shortLabel: 'Sharp%',
    unit: '%',
    defaultAmount: 20,
    step: 5,
  },
  flatScore: {
    key: 'flatScore',
    label: 'Flat Score Bonus',
    shortLabel: 'Score',
    unit: 'pts',
    defaultAmount: 0.5,
    step: 0.1,
  },
};

export const STAT_EFFECT_KEYS: readonly StatEffectKey[] = Object.keys(
  STAT_EFFECT_META
) as StatEffectKey[];

export const EFFECT_SCOPE_META: Record<
  EffectScope,
  { label: string; description: string }
> = {
  team: {
    label: 'Team-wide',
    description: 'Applies across the full 3-agent squad.',
  },
  perMatchingAgent: {
    label: 'Per Matching Agent',
    description: 'Applies to every agent matching the attribute/specialty/action filters.',
  },
  bestMatchingAgent: {
    label: 'Best Matching Agent',
    description: 'Takes the single highest-scoring matching agent.',
  },
  fieldTimeDistributed: {
    label: 'Field-Time Distributed',
    description:
      'Sums matching agents and divides by Max(2, matching on-field time) / 2 so competing on-fielders share the buff without penalizing off-fielders.',
  },
  self: {
    label: 'Self Only',
    description: 'Applies only to the source agent.',
  },
};

export const UPTIME_SOURCE_META: Record<UptimeSource, string> = {
  anomaly: 'Attribute Anomaly',
  perAttributeAnomaly: 'Per-Attribute Anomaly',
  disorder: 'Disorder',
  exSpecial: 'EX Special Attack',
  ultimate: 'Ultimate',
  stun: 'Enemy Stunned',
  chain: 'Chain Attack',
  abloom: 'Abloom',
  contamination: 'Contamination',
};

export const SQUAD_THRESHOLD_METRIC_META: Record<SquadThresholdMetric, string> = {
  defensiveAssist: 'Defensive Assist Count',
  evasiveAssist: 'Evasive Assist Count',
  numSupport: 'Support Agents',
  numStun: 'Stun Agents',
  numAttack: 'Attack Agents',
  numAnomaly: 'Anomaly Agents',
  numDefense: 'Defense Agents',
  numRupture: 'Rupture Agents',
  numArmorer: 'Armorer Agents',
  numPhysical: 'Physical Agents',
  numFire: 'Fire Agents',
  numIce: 'Ice Agents',
  numElectric: 'Electric Agents',
  numEther: 'Ether Agents',
  numWind: 'Wind Agents',
  numLumiflux: 'Lumiflux Agents',
  etherVeil: 'Has Ether Veil',
  hasAftershock: 'Has Aftershock',
  hasAttributeAnomaly: 'Has Attribute Anomaly',
};

export const ACTION_DAMAGE_LABELS: Record<ActionDamageType, string> = {
  basicAttack: 'Basic Attack',
  dashAttack: 'Dash Attack',
  dodgeCounter: 'Dodge Counter',
  assistFollowup: 'Assist Follow-up',
  specialAttack: 'Special Attack',
  exSpecialAttack: 'EX Special',
  chainAttack: 'Chain Attack',
  ultimate: 'Ultimate',
  anomalyDamage: 'Anomaly DMG',
  otherDamage: 'Other DMG',
};

let generatedIdCounter = 0;

export function createEffectBlockId(prefix = 'effect'): string {
  generatedIdCounter += 1;
  return `${prefix}-${generatedIdCounter}`;
}

export function createDefaultFlatBlock(
  overrides: Partial<FlatEffectBlock> = {}
): FlatEffectBlock {
  return {
    type: 'flat',
    id: overrides.id ?? createEffectBlockId('flat'),
    label: overrides.label,
    enabled: overrides.enabled ?? true,
    value: overrides.value ?? 0.5,
  };
}

export function createDefaultElementModBlock(
  overrides: Partial<ElementModEffectBlock> = {}
): ElementModEffectBlock {
  const sanitized = sanitizeElementModifiers(
    overrides.weak ?? [],
    overrides.resistant ?? []
  );
  const resistantDmgPct: ResistantDmgPct | undefined =
    sanitized.resistant.length > 0 && overrides.resistantDmgPct === 40
      ? 40
      : sanitized.resistant.length > 0 && overrides.resistantDmgPct === 20
        ? 20
        : undefined;
  return {
    type: 'elementMod',
    id: overrides.id ?? createEffectBlockId('element'),
    label: overrides.label,
    enabled: overrides.enabled ?? true,
    weak: sanitized.weak,
    resistant: sanitized.resistant,
    ...(resistantDmgPct !== undefined ? { resistantDmgPct } : {}),
  };
}

export function createDefaultTrigger(kind: EffectTrigger['kind']): EffectTrigger {
  switch (kind) {
    case 'always':
      return { kind: 'always' };
    case 'uptime':
      return { kind: 'uptime', source: 'exSpecial', durationSec: 15 };
    case 'stunWindow':
      return { kind: 'stunWindow', outsideWindow: false };
    case 'squadThreshold':
      return {
        kind: 'squadThreshold',
        metric: 'defensiveAssist',
        op: '>=',
        value: 2,
      };
    case 'squadCountTable':
      return {
        kind: 'squadCountTable',
        specialty: 'Anomaly',
        values: [0, 0, 0.5, 1],
      };
    case 'squadTag':
      return {
        kind: 'squadTag',
        tag: 'CounterAssist',
      };
  }
}

export function cloneEffectFilter(
  filter?: EffectFilter
): EffectFilter | undefined {
  if (!filter) return undefined;
  return {
    ...(filter.specialties ? { specialties: [...filter.specialties] } : {}),
    ...(filter.attributes ? { attributes: [...filter.attributes] } : {}),
    ...(filter.actions ? { actions: [...filter.actions] } : {}),
    ...(filter.tags ? { tags: [...filter.tags] } : {}),
    ...(filter.assistTypes ? { assistTypes: [...filter.assistTypes] } : {}),
    ...(filter.characterNames ? { characterNames: [...filter.characterNames] } : {}),
  };
}

export function createDefaultStatEffectBlock(
  overrides: Partial<StatEffectBlock> = {}
): StatEffectBlock {
  const stat: StatEffectKey = overrides.stat ?? 'dmgBonusPct';
  const meta = STAT_EFFECT_META[stat];
  return {
    type: 'statEffect',
    id: overrides.id ?? createEffectBlockId('stat'),
    label: overrides.label,
    enabled: overrides.enabled ?? true,
    scope: overrides.scope ?? 'team',
    filter: cloneEffectFilter(overrides.filter),
    trigger: overrides.trigger ?? { kind: 'always' },
    stat,
    amount: overrides.amount ?? meta.defaultAmount,
    ...(overrides.additionalBonuses && overrides.additionalBonuses.length > 0
      ? {
          additionalBonuses: overrides.additionalBonuses.map((b) => ({
            ...b,
            ...(b.filter !== undefined ? { filter: cloneEffectFilter(b.filter) } : {}),
          })),
        }
      : {}),
  };
}

export function createDefaultFormulaBlock(
  overrides: Partial<FormulaEffectBlock> = {}
): FormulaEffectBlock {
  return {
    type: 'formula',
    id: overrides.id ?? createEffectBlockId('formula'),
    label: overrides.label,
    enabled: overrides.enabled ?? true,
    expression: overrides.expression ?? 'DamageBonusBenefit * 0.25',
  };
}

export function createEffectBlockByType(type: EffectBlock['type']): EffectBlock {
  switch (type) {
    case 'flat':
      return createDefaultFlatBlock();
    case 'elementMod':
      return createDefaultElementModBlock();
    case 'statEffect':
      return createDefaultStatEffectBlock();
    case 'formula':
      return createDefaultFormulaBlock();
  }
}

export function convertEffectBlock(
  block: EffectBlock,
  targetType: EffectBlock['type']
): EffectBlock {
  if (block.type === targetType) return block;

  const baseMeta = {
    id: block.id,
    label: block.label,
    enabled: block.enabled,
  };

  if (targetType === 'formula') {
    if (block.type === 'flat') {
      return createDefaultFormulaBlock({
        ...baseMeta,
        expression: String(block.value),
      });
    }
    if (block.type === 'statEffect') {
      const compiled = buildCompiledEffectPreviewFallback(block);
      return createDefaultFormulaBlock({
        ...baseMeta,
        expression: compiled.compiledFormula,
      });
    }
    return createDefaultFormulaBlock(baseMeta);
  }

  if (targetType === 'flat') {
    if (block.type === 'statEffect' && block.stat === 'flatScore') {
      return createDefaultFlatBlock({ ...baseMeta, value: block.amount });
    }
    return createDefaultFlatBlock(baseMeta);
  }

  if (targetType === 'elementMod') {
    return createDefaultElementModBlock(baseMeta);
  }

  return createDefaultStatEffectBlock(baseMeta);
}

export function reorderEffectBlocks(
  blocks: readonly EffectBlock[],
  fromIndex: number,
  toIndex: number
): EffectBlock[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= blocks.length ||
    toIndex >= blocks.length ||
    fromIndex === toIndex
  ) {
    return [...blocks];
  }
  const next = [...blocks];
  const [moved] = next.splice(fromIndex, 1);
  if (moved) {
    next.splice(toIndex, 0, moved);
  }
  return next;
}

export function cloneEffectBlocksWithIds(
  blocks: readonly EffectBlock[],
  prefix = 'preset'
): EffectBlock[] {
  return blocks.map((block) => {
    const id = createEffectBlockId(prefix);
    if (block.type === 'elementMod') {
      const sanitized = sanitizeElementModifiers(block.weak, block.resistant);
      return {
        ...block,
        id,
        weak: sanitized.weak,
        resistant: sanitized.resistant,
      };
    }
    if (block.type === 'statEffect') {
      return {
        ...block,
        id,
        filter: cloneEffectFilter(block.filter),
        trigger: block.trigger
          ? block.trigger.kind === 'uptime' && block.trigger.additionalSources
            ? {
                ...block.trigger,
                additionalSources: block.trigger.additionalSources.map((s) => ({
                  ...s,
                })),
              }
            : { ...block.trigger }
          : undefined,
        ...(block.additionalBonuses
          ? {
              additionalBonuses: block.additionalBonuses.map((b) => ({
                ...b,
                ...(b.filter !== undefined
                  ? { filter: cloneEffectFilter(b.filter) }
                  : {}),
              })),
            }
          : {}),
      };
    }
    return { ...block, id };
  });
}

// --- ElementWeaknessBar Mutual-Exclusion Logic ---

export function sanitizeElementModifiers(
  weak: readonly Attribute[],
  resistant: readonly Attribute[]
): { weak: Attribute[]; resistant: Attribute[] } {
  const weakSet = new Set<Attribute>();
  const resistantSet = new Set<Attribute>();

  for (const attr of weak) {
    if ((ATTRIBUTES as readonly string[]).includes(attr)) {
      weakSet.add(attr);
    }
  }
  for (const attr of resistant) {
    if ((ATTRIBUTES as readonly string[]).includes(attr) && !weakSet.has(attr)) {
      resistantSet.add(attr);
    }
  }

  return {
    weak: ATTRIBUTES.filter((a) => weakSet.has(a)),
    resistant: ATTRIBUTES.filter((a) => resistantSet.has(a)),
  };
}

export function toggleWeakAttribute(
  weak: readonly Attribute[],
  resistant: readonly Attribute[],
  attribute: Attribute
): { weak: Attribute[]; resistant: Attribute[] } {
  const clean = sanitizeElementModifiers(weak, resistant);
  const isAlreadyWeak = clean.weak.includes(attribute);

  const nextWeak = isAlreadyWeak
    ? clean.weak.filter((a) => a !== attribute)
    : [...clean.weak, attribute];
  const nextResistant = clean.resistant.filter((a) => a !== attribute);

  return sanitizeElementModifiers(nextWeak, nextResistant);
}

export function toggleResistantAttribute(
  weak: readonly Attribute[],
  resistant: readonly Attribute[],
  attribute: Attribute
): { weak: Attribute[]; resistant: Attribute[] } {
  const clean = sanitizeElementModifiers(weak, resistant);
  const isAlreadyResistant = clean.resistant.includes(attribute);

  const nextResistant = isAlreadyResistant
    ? clean.resistant.filter((a) => a !== attribute)
    : [...clean.resistant, attribute];
  const nextWeak = clean.weak.filter((a) => a !== attribute);

  return sanitizeElementModifiers(nextWeak, nextResistant);
}

export function cycleAttributeModifier(
  weak: readonly Attribute[],
  resistant: readonly Attribute[],
  attribute: Attribute
): { weak: Attribute[]; resistant: Attribute[] } {
  const clean = sanitizeElementModifiers(weak, resistant);
  if (clean.weak.includes(attribute)) {
    return toggleResistantAttribute(clean.weak, clean.resistant, attribute);
  }
  if (clean.resistant.includes(attribute)) {
    return sanitizeElementModifiers(
      clean.weak,
      clean.resistant.filter((a) => a !== attribute)
    );
  }
  return toggleWeakAttribute(clean.weak, clean.resistant, attribute);
}

// --- StatEffect & EffectBlock Summary + Compiled Preview Fallback ---

function roundReadable(num: number): number {
  return Math.round(num * 10000) / 10000;
}

function statToTeamExpression(stat: StatEffectKey, amount: number): string {
  switch (stat) {
    case 'dmgBonusPct':
      return `DamageBonusBenefit * ${roundReadable(amount / 100)}`;
    case 'atkPct':
      return `AttackBenefit * ${roundReadable(amount / 40)}`;
    case 'flatAtk':
      return `AttackBenefit * ${roundReadable(amount / 1000)}`;
    case 'hpPct':
      return `HPBenefit * ${roundReadable(amount / 50)}`;
    case 'defPct':
      return `DefenseBenefit * ${roundReadable(amount / 40)}`;
    case 'critRatePct':
      return `CritRateBenefit * ${roundReadable(amount / 100)}`;
    case 'critDmgPct':
      return `CritDamageBenefit * ${roundReadable(amount / 100)}`;
    case 'defShredPct':
      return `DefenseShredBenefit * ${roundReadable(amount / 100)}`;
    case 'resShredPct':
      return `ResistanceShredBenefit * ${roundReadable(amount / 100)}`;
    case 'sheerDmgPct':
      return `SheerDamage * ${roundReadable(amount / 100)}`;
    case 'anomalyDmgPct':
      return `TotalAnomalyDamage * ${roundReadable(amount / 100)}`;
    case 'anomalyProficiency':
      return `TotalAnomalyDamage * (${roundReadable(amount)} / 300)`;
    case 'anomalyBuildupPct':
      return `TotalAnomalyBuildup * ${roundReadable(amount / 100)}`;
    case 'abloomDmgPct':
      return `AbloomDamage * ${roundReadable(amount / 100)}`;
    case 'stunDmgMultPct':
      return `StunDamageMultiplier(${roundReadable(amount / 100)})`;
    case 'stunRecoveryReductionPct':
      return `StunUptime * ${roundReadable(amount / 100)}`;
    case 'stunBuildupPct':
      return `StunBuildup * ${roundReadable(amount / 100)}`;
    case 'flatDazePct':
      return `(1 + StunExtension * 0.5) * (TotalDamageFocus + LacerationDamageBonusBenefit) * ${roundReadable(amount / 1000)}`;
    case 'decibels':
      return `UltimateFocus * ${roundReadable(amount / 3000)}`;
    case 'energyRegen':
      return `EnergyRegenBenefit * ${roundReadable(amount)}`;
    case 'lacerationDmgPct':
      return `LacerationDamageBonusBenefit * ${roundReadable(amount / 100)}`;
    case 'sharpDmgPct':
      return `SharpDamageBonusBenefit * ${roundReadable(amount / 100)}`;
    case 'flatScore':
      return `${roundReadable(amount)}`;
  }
}

function statToPerCharExpression(stat: StatEffectKey, amount: number): string {
  switch (stat) {
    case 'dmgBonusPct':
      return `damageBonusBenefit * ${roundReadable(amount / 100)}`;
    case 'atkPct':
      return `atkBenefit * ${roundReadable(amount / 40)}`;
    case 'flatAtk':
      return `atkBenefit * ${roundReadable(amount / 1000)}`;
    case 'hpPct':
      return `hpBenefit * ${roundReadable(amount / 50)}`;
    case 'defPct':
      return `defBenefit * ${roundReadable(amount / 40)}`;
    case 'critRatePct':
      return `critRateBenefit * ${roundReadable(amount / 100)}`;
    case 'critDmgPct':
      return `critDamageBenefit * ${roundReadable(amount / 100)}`;
    case 'defShredPct':
      return `defShredBenefit * ${roundReadable(amount / 100)}`;
    case 'resShredPct':
      return `resShredBenefit * ${roundReadable(amount / 100)}`;
    case 'sheerDmgPct':
      return `sheerDamage * ${roundReadable(amount / 100)}`;
    case 'anomalyDmgPct':
      return `anomalyDamage * ${roundReadable(amount / 100)}`;
    case 'anomalyProficiency':
      return `anomalyDamage * (${roundReadable(amount)} / 300)`;
    case 'anomalyBuildupPct':
      return `anomalyBuildup * ${roundReadable(amount / 100)}`;
    case 'abloomDmgPct':
      return `abloomDamage * ${roundReadable(amount / 100)}`;
    case 'stunDmgMultPct':
      return `damageFocus * ${roundReadable(amount / 100)}`;
    case 'stunRecoveryReductionPct':
      return `stunBuildup * ${roundReadable(amount / 100)}`;
    case 'stunBuildupPct':
      return `stunBuildup * ${roundReadable(amount / 100)}`;
    case 'flatDazePct':
      return `(damageFocus + lacerationDamageBonusBenefit) * ${roundReadable(amount / 1000)}`;
    case 'decibels':
      return `ultimateFocus * ${roundReadable(amount / 3000)}`;
    case 'energyRegen':
      return `energyRegenBenefit * ${roundReadable(amount)}`;
    case 'lacerationDmgPct':
      return `lacerationDamageBonusBenefit * ${roundReadable(amount / 100)}`;
    case 'sharpDmgPct':
      return `sharpDamageBonusBenefit * ${roundReadable(amount / 100)}`;
    case 'flatScore':
      return `${roundReadable(amount)}`;
  }
}

function buildFilterConditionParts(filter?: EffectFilter): string[] {
  if (!filter) return [];
  const parts: string[] = [];

  if (filter.attributes && filter.attributes.length > 0) {
    const terms = filter.attributes.map((a) => a.toLowerCase());
    parts.push(terms.length === 1 ? terms[0]! : `(${terms.join(' + ')})`);
  }
  if (filter.specialties && filter.specialties.length > 0) {
    const terms = filter.specialties.map((s) => s.toLowerCase());
    parts.push(terms.length === 1 ? terms[0]! : `(${terms.join(' + ')})`);
  }
  if (filter.actions && filter.actions.length > 0) {
    parts.push(
      filter.actions.length === 1
        ? filter.actions[0]!
        : `(${filter.actions.join(' + ')})`
    );
  }
  if (filter.tags && filter.tags.length > 0) {
    const terms = filter.tags.map((t) => `tags.includes("${t}")`);
    parts.push(terms.length === 1 ? terms[0]! : `(${terms.join(' || ')})`);
  }
  if (filter.assistTypes && filter.assistTypes.length > 0) {
    const terms = filter.assistTypes.map((a) =>
      a === 'Defensive' ? 'defensiveAssist' : 'evasiveAssist'
    );
    parts.push(terms.length === 1 ? terms[0]! : `(${terms.join(' || ')})`);
  }
  if (filter.characterNames && filter.characterNames.length > 0) {
    const terms = filter.characterNames.map((n) => `name == ${JSON.stringify(n)}`);
    parts.push(terms.length === 1 ? `(${terms[0]!})` : `(${terms.join(' || ')})`);
  }

  return parts;
}

function formatPerAgentUptimeFactor(
  trigger: EffectTrigger | undefined
): string | null {
  if (!trigger || trigger.kind !== 'uptime' || !trigger.perAgent) return null;
  const perCharMap: Partial<Record<UptimeSource, string>> = {
    exSpecial: 'exSpecialBuffUptime',
    ultimate: 'ultimateBuffUptime',
  };
  const baseFn = perCharMap[trigger.source];
  if (!baseFn) return null;
  if (
    trigger.additionalSources &&
    trigger.additionalSources.some((extra) => !perCharMap[extra.source])
  ) {
    return null;
  }
  const base = `${baseFn}(${trigger.durationSec})`;
  const combined =
    trigger.additionalSources && trigger.additionalSources.length > 0
      ? `Min(1, ${[
          base,
          ...trigger.additionalSources.map(
            (extra) => `${perCharMap[extra.source]!}(${extra.durationSec})`
          ),
        ].join(' + ')})`
      : base;
  return trigger.stacks && trigger.stacks > 1
    ? `(${combined} * ${trigger.stacks})`
    : combined;
}

function formatTriggerFactor(
  trigger: EffectTrigger | undefined,
  stat: StatEffectKey,
  amount: number
): string | null {
  if (!trigger || trigger.kind === 'always') return null;

  if (trigger.kind === 'uptime') {
    if (formatPerAgentUptimeFactor(trigger)) return null;
    const fnMap: Record<UptimeSource, string> = {
      anomaly: 'AnomalyBuffUptime',
      perAttributeAnomaly: 'PerAttributeAnomalyBuffUptime',
      disorder: 'DisorderBuffUptime',
      exSpecial: 'EXSpecialBuffUptime',
      ultimate: 'UltimateBuffUptime',
      stun: 'StunBuffUptime',
      chain: 'ChainBuffUptime',
      abloom: 'AbloomBuffUptime',
      contamination: 'ContaminationBuffUptime',
    };
    const base = `${fnMap[trigger.source]}(${trigger.durationSec})`;
    const combined =
      trigger.additionalSources && trigger.additionalSources.length > 0
        ? `Min(1, ${[
            base,
            ...trigger.additionalSources.map(
              (extra) => `${fnMap[extra.source]}(${extra.durationSec})`
            ),
          ].join(' + ')})`
        : base;
    return trigger.stacks && trigger.stacks > 1
      ? `${combined} * ${trigger.stacks}`
      : combined;
  }

  if (trigger.kind === 'stunWindow') {
    const winDur =
      !trigger.outsideWindow &&
      typeof trigger.windowDurationSec === 'number' &&
      Number.isFinite(trigger.windowDurationSec) &&
      trigger.windowDurationSec > 0
        ? trigger.windowDurationSec
        : 12;
    if (stat === 'stunDmgMultPct') {
      const mult =
        trigger.includeRecoveryReductionBonus && !trigger.outsideWindow
          ? 1.1
          : 1;
      const bonus = roundReadable((amount / 100) * mult);
      if (winDur !== 12 && !trigger.outsideWindow) {
        const { buildupDelta, extDelta } = computeBossStunProfileDeltas(
          winDur,
          150 + bonus * 100
        );
        const b = roundReadable(buildupDelta);
        const e = roundReadable(extDelta);
        const terms: string[] = [];
        if (b !== 0) terms.push(`StunBuildup * ${b < 0 ? `(${b})` : b}`);
        if (e !== 0) terms.push(`StunExtension * ${e < 0 ? `(${e})` : e}`);
        if (terms.length === 0) return '0';
        const expr = terms.length === 2 ? `(${terms.join(' + ')})` : terms[0]!;
        return `${expr} * 0.1 * (TotalDamageFocus + LacerationDamageBonusBenefit)`;
      }
      return trigger.outsideWindow
        ? `StunDamageMultiplierOutsideWindow(${bonus})`
        : `StunDamageMultiplier(${bonus})`;
    }
    const recStr = trigger.includeRecoveryReductionBonus ? '0.11' : '0.1';
    if (winDur !== 12 && !trigger.outsideWindow) {
      return `(StunBuildup * ${roundReadable(winDur / 12)} + StunExtension) * ${recStr}`;
    }
    return `StunUptime * ${recStr}`;
  }

  if (trigger.kind === 'squadThreshold') {
    const metricMap: Record<SquadThresholdMetric, string> = {
      defensiveAssist: 'NumDefensiveAssist',
      evasiveAssist: 'NumEvasiveAssist',
      numSupport: 'NumSupport',
      numStun: 'NumStun',
      numAttack: 'NumAttack',
      numAnomaly: 'NumAnomaly',
      numDefense: 'NumDefense',
      numRupture: 'NumRupture',
      numArmorer: 'NumArmorer',
      numPhysical: 'NumPhysical',
      numFire: 'NumFire',
      numIce: 'NumIce',
      numElectric: 'NumElectric',
      numEther: 'NumEther',
      numWind: 'NumWind',
      numLumiflux: 'NumLumiflux',
      etherVeil: 'EtherVeilFocus',
      hasAftershock: 'HasAftershock',
      hasAttributeAnomaly: 'HasAttributeAnomaly',
    };
    return `(${metricMap[trigger.metric]} ${trigger.op} ${trigger.value})`;
  }

  if (trigger.kind === 'squadCountTable') {
    const specNumMap: Record<Specialty, string> = {
      Support: 'NumSupport',
      Stun: 'NumStun',
      Attack: 'NumAttack',
      Anomaly: 'NumAnomaly',
      Defense: 'NumDefense',
      Rupture: 'NumRupture',
      Armorer: 'NumArmorer',
    };
    return `[${trigger.values.join(', ')}][${specNumMap[trigger.specialty]}]`;
  }

  if (trigger.kind === 'squadTag') {
    return `Tags.includes(${JSON.stringify(trigger.tag)})`;
  }

  return null;
}

export function formatBriefFilterLabel(filter?: EffectFilter): string {
  if (!filter) return 'Unfiltered';
  const parts: string[] = [];
  if (filter.attributes?.length) parts.push(filter.attributes.join('/'));
  if (filter.specialties?.length) parts.push(filter.specialties.join('/'));
  if (filter.actions?.length) {
    parts.push(
      filter.actions.map((a) => ACTION_DAMAGE_LABELS[a] ?? a).join('/')
    );
  }
  if (filter.assistTypes?.length) parts.push(filter.assistTypes.join('/'));
  if (filter.tags?.length) parts.push(filter.tags.join('/'));
  if (filter.characterNames?.length) parts.push(filter.characterNames.join('/'));
  return parts.length > 0 ? parts.join(', ') : 'Unfiltered';
}

export function formatStatEffectSummary(block: StatEffectBlock): string {
  const formatOne = (
    stat: StatEffectKey,
    amount: number,
    scopeOverride?: EffectScope,
    filterOverride?: EffectFilter
  ): string => {
    const meta = STAT_EFFECT_META[stat];
    const sign = amount >= 0 ? '+' : '';
    const unit = meta.unit === '%' ? '%' : '';
    const base = `${meta.shortLabel} ${sign}${amount}${unit}`;
    const scopeSuffix =
      scopeOverride && scopeOverride !== block.scope
        ? ` [${EFFECT_SCOPE_META[scopeOverride].label}]`
        : '';
    const filterSuffix =
      filterOverride !== undefined
        ? ` (${formatBriefFilterLabel(filterOverride)})`
        : '';
    return `${base}${scopeSuffix}${filterSuffix}`;
  };

  const bonusList = [
    formatOne(block.stat, block.amount),
    ...(block.additionalBonuses ?? []).map((b) =>
      formatOne(b.stat, b.amount, b.scope, b.filter)
    ),
  ].join(' + ');

  const parts: string[] = [bonusList];
  if (block.scope !== 'team') {
    parts.push(EFFECT_SCOPE_META[block.scope].label);
  }
  if (block.trigger && block.trigger.kind !== 'always') {
    if (block.trigger.kind === 'uptime') {
      const sources = [
        `${UPTIME_SOURCE_META[block.trigger.source]} (${block.trigger.durationSec}s)`,
        ...(block.trigger.additionalSources ?? []).map(
          (extra) =>
            `${UPTIME_SOURCE_META[extra.source]} (${extra.durationSec}s)`
        ),
      ].join(' + ');
      const stacksSuffix =
        block.trigger.stacks && block.trigger.stacks > 1
          ? ` ×${block.trigger.stacks}`
          : '';
      const perAgentSuffix = block.trigger.perAgent ? ' · Per-Agent' : '';
      parts.push(`${sources}${stacksSuffix}${perAgentSuffix}`);
    } else if (block.trigger.kind === 'stunWindow') {
      const winDur =
        !block.trigger.outsideWindow &&
        typeof block.trigger.windowDurationSec === 'number' &&
        Number.isFinite(block.trigger.windowDurationSec) &&
        block.trigger.windowDurationSec > 0
          ? block.trigger.windowDurationSec
          : 12;
      const durLabel =
        winDur !== 12
          ? `In Stun Window (${roundReadable(winDur)}s)`
          : 'In Stun Window';
      parts.push(block.trigger.outsideWindow ? 'Outside Stun' : durLabel);
    } else if (block.trigger.kind === 'squadThreshold') {
      parts.push(
        `${SQUAD_THRESHOLD_METRIC_META[block.trigger.metric]} ${block.trigger.op} ${block.trigger.value}`
      );
    } else if (block.trigger.kind === 'squadCountTable') {
      parts.push(`${block.trigger.specialty} Count Table`);
    } else if (block.trigger.kind === 'squadTag') {
      parts.push(`Squad Tag: ${block.trigger.tag}`);
    }
  }
  return parts.join(' · ');
}

export function formatBossCombatProfileSubtext(profile: {
  resistant?: readonly Attribute[];
  resistantDmgPct?: ResistantDmgPct;
  stunDurationSec?: number;
  stunDmgMultPct?: number;
  dazeBarPct?: number;
  includeDefaults?: boolean;
}): string {
  const includeDefaults = profile.includeDefaults ?? false;
  const hasResistant =
    profile.resistant !== undefined
      ? profile.resistant.length > 0
      : profile.resistantDmgPct === 20 || profile.resistantDmgPct === 40;
  const resPct: ResistantDmgPct | undefined = hasResistant
    ? profile.resistantDmgPct === 40
      ? 40
      : 20
    : undefined;
  const dur =
    typeof profile.stunDurationSec === 'number' &&
    Number.isFinite(profile.stunDurationSec)
      ? roundReadable(profile.stunDurationSec)
      : 12;
  const mult =
    typeof profile.stunDmgMultPct === 'number' &&
    Number.isFinite(profile.stunDmgMultPct)
      ? roundReadable(profile.stunDmgMultPct)
      : 150;
  const daze =
    typeof profile.dazeBarPct === 'number' &&
    Number.isFinite(profile.dazeBarPct) &&
    profile.dazeBarPct > 0
      ? roundReadable(profile.dazeBarPct)
      : 100;

  if (includeDefaults) {
    const parts: string[] = [];
    if (resPct !== undefined) {
      parts.push(resPct === 40 ? '40% DMG RES (20% Daze/Anom)' : '20% RES');
    }
    parts.push(`${dur}s Stun · ${mult}% Mult`);
    if (daze !== 100) {
      parts.push(`${daze}% Daze`);
    }
    return parts.join(' · ');
  }

  const parts: string[] = [];
  if (resPct === 40) {
    parts.push('40% DMG RES');
  }
  if (dur !== 12) {
    parts.push(`${dur}s Stun`);
  }
  if (mult !== 150) {
    parts.push(`${mult}% Stun`);
  }
  if (daze !== 100) {
    parts.push(`${daze}% Daze`);
  }
  return parts.join(' · ');
}

export function formatEffectBlockSummary(block: EffectBlock): string {
  if (block.label && block.label.trim().length > 0) {
    return block.label;
  }
  switch (block.type) {
    case 'flat':
      return `Flat Score ${block.value >= 0 ? '+' : ''}${block.value}`;
    case 'elementMod': {
      const w = block.weak.length > 0 ? `Weak: ${block.weak.join(', ')}` : 'Weak: —';
      const rPrefix =
        block.resistantDmgPct === 40 ? 'Resist (40% DMG)' : 'Resist';
      const r =
        block.resistant.length > 0
          ? `${rPrefix}: ${block.resistant.join(', ')}`
          : 'Resist: —';
      return `${w} · ${r}`;
    }
    case 'statEffect':
      return formatStatEffectSummary(block);
    case 'formula':
      return block.expression.trim() || 'Empty Formula';
  }
}

function buildSingleCompiledStatFormula(block: StatEffectBlock): string {
  const filterParts = buildFilterConditionParts(block.filter);
  const perAgentUptimeFactor = formatPerAgentUptimeFactor(block.trigger);
  const needsPerChar =
    block.scope === 'perMatchingAgent' ||
    block.scope === 'bestMatchingAgent' ||
    block.scope === 'fieldTimeDistributed' ||
    block.scope === 'self' ||
    filterParts.length > 0 ||
    Boolean(perAgentUptimeFactor);

  const stunTrigger =
    block.trigger?.kind === 'stunWindow' ? block.trigger : null;
  const outsideStunWindow = Boolean(stunTrigger?.outsideWindow);
  const winDur =
    stunTrigger &&
    !outsideStunWindow &&
    typeof stunTrigger.windowDurationSec === 'number' &&
    Number.isFinite(stunTrigger.windowDurationSec) &&
    stunTrigger.windowDurationSec > 0
      ? stunTrigger.windowDurationSec
      : 12;
  const hasCustomDuration = Boolean(stunTrigger) && winDur !== 12 && !outsideStunWindow;

  if (stunTrigger && block.stat === 'stunDmgMultPct' && !needsPerChar) {
    return formatTriggerFactor(stunTrigger, block.stat, block.amount) ?? '0';
  }

  if (block.stat === 'flatDazePct') {
    const triggerFactor = formatTriggerFactor(
      block.trigger,
      block.stat,
      block.amount
    );
    if (!needsPerChar) {
      const baseExpr = statToTeamExpression('flatDazePct', block.amount);
      return triggerFactor ? `${triggerFactor} * (${baseExpr})` : baseExpr;
    }
    const actionExpr =
      block.filter?.actions && block.filter.actions.length > 0
        ? block.filter.actions.join(' + ')
        : 'damageFocus + lacerationDamageBonusBenefit';
    const nonActionFilterParts = buildFilterConditionParts({
      ...block.filter,
      actions: undefined,
    });
    const innerParts = [
      ...nonActionFilterParts,
      ...(perAgentUptimeFactor ? [perAgentUptimeFactor] : []),
      `(${actionExpr})`,
      String(roundReadable(block.amount / 1000)),
    ];
    const aggFn = block.scope === 'bestMatchingAgent' ? 'MaxChar' : 'PerChar';
    let scopedExpr = `${aggFn}('${innerParts.join(' * ')}')`;
    if (block.scope === 'fieldTimeDistributed') {
      const ftParts = [
        ...nonActionFilterParts,
        `((${actionExpr}) > 0)`,
        'Max(0, fieldTime)',
      ];
      const ftRatio = `Max(2, PerChar('${ftParts.join(' * ')}')) / 2`;
      scopedExpr = `${scopedExpr} / Max(1, (${ftRatio}) * DamageCrowdingFactor)`;
    }
    const withWindow = `(1 + StunExtension * 0.5) * ${scopedExpr}`;
    return triggerFactor ? `${triggerFactor} * (${withWindow})` : withWindow;
  }

  const isZeroBossWindow =
    Boolean(stunTrigger) &&
    block.stat === 'stunDmgMultPct' &&
    hasCustomDuration &&
    block.amount === 0;
  const coreExpr = needsPerChar
    ? statToPerCharExpression(block.stat, isZeroBossWindow ? 100 : block.amount)
    : statToTeamExpression(block.stat, block.amount);

  const prefixParts = [
    ...filterParts,
    ...(perAgentUptimeFactor ? [perAgentUptimeFactor] : []),
  ];
  const perCharBody =
    prefixParts.length > 0 ? `${prefixParts.join(' * ')} * (${coreExpr})` : coreExpr;

  let scopedExpr = perCharBody;
  if (needsPerChar) {
    const aggFn = block.scope === 'bestMatchingAgent' ? 'MaxChar' : 'PerChar';
    scopedExpr = `${aggFn}('${perCharBody}')`;
    if (block.scope === 'fieldTimeDistributed') {
      const ftParts = [...filterParts, `((${coreExpr}) > 0)`, 'Max(0, fieldTime)'];
      const ftRatio = `Max(2, PerChar('${ftParts.join(' * ')}')) / 2`;
      const nonCrowded =
        block.stat === 'anomalyBuildupPct' ||
        block.stat === 'stunRecoveryReductionPct' ||
        block.stat === 'stunBuildupPct' ||
        block.stat === 'decibels' ||
        block.stat === 'energyRegen' ||
        block.stat === 'flatScore';
      scopedExpr = nonCrowded
        ? `${scopedExpr} / (${ftRatio})`
        : `${scopedExpr} / Max(1, (${ftRatio}) * DamageCrowdingFactor)`;
    }
  }

  let triggerFactor: string | null;
  if (stunTrigger && block.stat === 'stunDmgMultPct') {
    const recStr = stunTrigger.includeRecoveryReductionBonus ? '0.11' : '0.1';
    triggerFactor = outsideStunWindow
      ? null
      : isZeroBossWindow
        ? `StunBuildup * ${roundReadable((winDur / 12 - 1) * 0.5)} * ${recStr}`
        : hasCustomDuration
          ? `(StunBuildup * ${roundReadable(winDur / 12)} + StunExtension) * ${recStr}`
          : `StunUptime * ${recStr}`;
  } else {
    triggerFactor = formatTriggerFactor(block.trigger, block.stat, block.amount);
  }
  return triggerFactor ? `${triggerFactor} * (${scopedExpr})` : scopedExpr;
}

export function buildCompiledEffectPreviewFallback(
  block: EffectBlock,
  scope: FormulaScope = 'team',
  onLintFormula?: (expression: string, scope: FormulaScope) => LintDiagnostic[]
): CompiledEffectPreview {
  if (block.enabled === false) {
    return {
      compiledFormula: '0',
      summary: block.label ? `[Disabled] ${block.label}` : 'Disabled effect',
      diagnostics: [],
    };
  }

  if (block.type === 'flat') {
    return {
      compiledFormula: String(block.value),
      summary: `Flat strength delta (${block.value >= 0 ? '+' : ''}${block.value})`,
      diagnostics: [],
    };
  }

  if (block.type === 'elementMod') {
    const clean = sanitizeElementModifiers(block.weak, block.resistant);
    const resPct: ResistantDmgPct = block.resistantDmgPct === 40 ? 40 : 20;
    const exprParts: string[] = [];
    if (clean.weak.length > 0) {
      exprParts.push(`Buff('${clean.weak.map((a) => a.toLowerCase()).join(', ')}')`);
    }
    if (clean.resistant.length > 0) {
      const resStr = clean.resistant.map((a) => a.toLowerCase()).join(', ');
      exprParts.push(
        resPct !== 20 ? `Nerf('${resStr}', ${resPct})` : `Nerf('${resStr}')`
      );
    }
    const resLabel =
      resPct === 40
        ? 'Resistant (-40% DMG, -20% Daze/Anom)'
        : 'Resistant (-20% DMG)';
    return {
      compiledFormula: exprParts.length > 0 ? exprParts.join(' + ') : '0',
      summary: `Weak (+20% DMG): ${clean.weak.length ? clean.weak.join(', ') : 'None'} | ${resLabel}: ${clean.resistant.length ? clean.resistant.join(', ') : 'None'}`,
      diagnostics: [],
    };
  }

  if (block.type === 'formula') {
    const expr = block.expression.trim();
    const diagnostics = onLintFormula
      ? onLintFormula(block.expression, scope)
      : lintFormulaFallback(block.expression, scope);
    return {
      compiledFormula: expr || '0',
      summary: expr ? 'Custom formula expression' : 'Empty formula (evaluates to 0)',
      diagnostics,
    };
  }

  // StatEffectBlock compilation preview (primary + optional additionalBonuses)
  const baseBlock: StatEffectBlock = { ...block, additionalBonuses: undefined };
  const parts = [
    buildSingleCompiledStatFormula(baseBlock),
    ...(block.additionalBonuses ?? []).map((bonus) =>
      buildSingleCompiledStatFormula({
        ...baseBlock,
        stat: bonus.stat,
        amount: bonus.amount,
        scope: bonus.scope ?? block.scope,
        filter: bonus.filter !== undefined ? bonus.filter : block.filter,
      })
    ),
  ].filter((expr) => expr !== '0');

  return {
    compiledFormula: parts.length > 0 ? parts.join(' + ') : '0',
    summary: formatStatEffectSummary(block),
    diagnostics: [],
  };
}

// --- SampleBuffPicker Filtering & Boss Grouping Helpers ---

export type SampleBuffFilterCategory = 'all' | SampleBuffCategory;

export interface BossBuffGroupEntry {
  bossGroup: string | null;
  title: string;
  presets: SampleBuffPreset[];
  hasElementMod: boolean;
  hasMechanics: boolean;
  hasResistant?: boolean;
  resistantDmgPct?: ResistantDmgPct;
  stunDurationSec?: number;
  stunDmgMultPct?: number;
  dazeBarPct?: number;
}

export function filterSampleBuffs(
  buffs: readonly SampleBuffPreset[],
  options: { category?: SampleBuffFilterCategory; search?: string } = {}
): SampleBuffPreset[] {
  const { category = 'all', search = '' } = options;
  const query = search.trim().toLowerCase();

  return buffs.filter((buff) => {
    if (category !== 'all' && buff.category !== category) {
      return false;
    }
    if (!query) return true;

    if (buff.name.toLowerCase().includes(query)) return true;
    if (buff.id.toLowerCase().includes(query)) return true;
    if (buff.subtitle && buff.subtitle.toLowerCase().includes(query)) return true;
    if (buff.bossGroup && buff.bossGroup.toLowerCase().includes(query)) return true;

    for (const effect of buff.effects) {
      if (effect.label && effect.label.toLowerCase().includes(query)) return true;
      if (effect.type === 'formula' && effect.expression.toLowerCase().includes(query)) {
        return true;
      }
      if (effect.type === 'elementMod') {
        if (effect.weak.some((w) => w.toLowerCase().includes(query))) return true;
        if (effect.resistant.some((r) => r.toLowerCase().includes(query))) return true;
      }
    }
    return false;
  });
}

function extractPresetsCombatProfile(presets: readonly SampleBuffPreset[]): {
  weak: Attribute[];
  resistant: Attribute[];
  resistantDmgPct?: ResistantDmgPct;
  stunDurationSec?: number;
  stunDmgMultPct?: number;
  dazeBarPct?: number;
  sawElementMod: boolean;
  nonElementEffects: EffectBlock[];
} {
  const collectedWeak: Attribute[] = [];
  const collectedResistant: Attribute[] = [];
  const nonElementEffects: EffectBlock[] = [];
  let sawElementMod = false;
  let resPct: ResistantDmgPct | undefined;
  let stunDur: number | undefined;
  let stunMult: number | undefined;
  let dazePct: number | undefined;

  for (const preset of presets) {
    if (
      resPct === undefined &&
      (preset.resistantDmgPct === 20 || preset.resistantDmgPct === 40)
    ) {
      resPct = preset.resistantDmgPct;
    }
    if (
      stunDur === undefined &&
      typeof preset.stunDurationSec === 'number' &&
      Number.isFinite(preset.stunDurationSec)
    ) {
      stunDur = preset.stunDurationSec;
    }
    if (
      stunMult === undefined &&
      typeof preset.stunDmgMultPct === 'number' &&
      Number.isFinite(preset.stunDmgMultPct)
    ) {
      stunMult = preset.stunDmgMultPct;
    }
    if (
      dazePct === undefined &&
      typeof preset.dazeBarPct === 'number' &&
      Number.isFinite(preset.dazeBarPct)
    ) {
      dazePct = preset.dazeBarPct;
    }

    for (const eff of preset.effects) {
      const labeled = {
        ...eff,
        label:
          eff.label ??
          `${preset.name}${preset.subtitle ? ` — ${preset.subtitle}` : ''}`,
      };
      if (labeled.type === 'elementMod') {
        sawElementMod = true;
        for (const w of labeled.weak) {
          if (!collectedWeak.includes(w)) collectedWeak.push(w);
        }
        for (const r of labeled.resistant) {
          if (!collectedResistant.includes(r)) collectedResistant.push(r);
        }
        if (labeled.resistantDmgPct === 40) {
          resPct = 40;
        } else if (labeled.resistantDmgPct === 20 && resPct === undefined) {
          resPct = 20;
        }
      } else {
        nonElementEffects.push(labeled);
      }
    }
  }

  const sanitized = sanitizeElementModifiers(collectedWeak, collectedResistant);
  return {
    weak: sanitized.weak,
    resistant: sanitized.resistant,
    ...(sanitized.resistant.length > 0 && resPct !== undefined
      ? { resistantDmgPct: resPct }
      : {}),
    ...(stunDur !== undefined ? { stunDurationSec: stunDur } : {}),
    ...(stunMult !== undefined ? { stunDmgMultPct: stunMult } : {}),
    ...(dazePct !== undefined ? { dazeBarPct: dazePct } : {}),
    sawElementMod,
    nonElementEffects,
  };
}

export function groupSampleBuffsByBoss(
  buffs: readonly SampleBuffPreset[]
): BossBuffGroupEntry[] {
  const groupMap = new Map<string, SampleBuffPreset[]>();
  const ungrouped: SampleBuffPreset[] = [];

  for (const buff of buffs) {
    if (buff.bossGroup) {
      const existing = groupMap.get(buff.bossGroup);
      if (existing) {
        existing.push(buff);
      } else {
        groupMap.set(buff.bossGroup, [buff]);
      }
    } else {
      ungrouped.push(buff);
    }
  }

  const groups: BossBuffGroupEntry[] = [];
  for (const [bossGroup, presets] of groupMap.entries()) {
    const hasElementMod = presets.some((p) =>
      p.effects.some((e) => e.type === 'elementMod')
    );
    const hasMechanics = presets.some((p) =>
      p.effects.some((e) => e.type !== 'elementMod')
    );
    const profile = extractPresetsCombatProfile(presets);
    groups.push({
      bossGroup,
      title: presets[0]?.name ?? bossGroup,
      presets,
      hasElementMod,
      hasMechanics,
      hasResistant: profile.resistant.length > 0,
      ...(profile.resistantDmgPct !== undefined
        ? { resistantDmgPct: profile.resistantDmgPct }
        : {}),
      ...(profile.stunDurationSec !== undefined
        ? { stunDurationSec: profile.stunDurationSec }
        : {}),
      ...(profile.stunDmgMultPct !== undefined
        ? { stunDmgMultPct: profile.stunDmgMultPct }
        : {}),
      ...(profile.dazeBarPct !== undefined
        ? { dazeBarPct: profile.dazeBarPct }
        : {}),
    });
  }

  if (ungrouped.length > 0) {
    for (const preset of ungrouped) {
      const profile = extractPresetsCombatProfile([preset]);
      groups.push({
        bossGroup: null,
        title: preset.name,
        presets: [preset],
        hasElementMod: preset.effects.some((e) => e.type === 'elementMod'),
        hasMechanics: preset.effects.some((e) => e.type !== 'elementMod'),
        hasResistant: profile.resistant.length > 0,
        ...(profile.resistantDmgPct !== undefined
          ? { resistantDmgPct: profile.resistantDmgPct }
          : {}),
        ...(profile.stunDurationSec !== undefined
          ? { stunDurationSec: profile.stunDurationSec }
          : {}),
        ...(profile.stunDmgMultPct !== undefined
          ? { stunDmgMultPct: profile.stunDmgMultPct }
          : {}),
        ...(profile.dazeBarPct !== undefined
          ? { dazeBarPct: profile.dazeBarPct }
          : {}),
      });
    }
  }

  return groups;
}

export function buildFullBossEffectsPayload(
  allBuffs: readonly SampleBuffPreset[],
  bossGroup: string
): {
  bossGroup: string;
  name: string;
  presets: SampleBuffPreset[];
  effects: EffectBlock[];
  weak: Attribute[];
  resistant: Attribute[];
  resistantDmgPct?: ResistantDmgPct;
  stunDurationSec?: number;
  stunDmgMultPct?: number;
  dazeBarPct?: number;
} {
  const presets = allBuffs.filter((b) => b.bossGroup === bossGroup);
  const profile = extractPresetsCombatProfile(presets);

  const mergedEffects: EffectBlock[] = [];
  if (profile.sawElementMod) {
    mergedEffects.push(
      createDefaultElementModBlock({
        label: `${presets[0]?.name ?? bossGroup} — Element Modifiers`,
        weak: profile.weak,
        resistant: profile.resistant,
        resistantDmgPct: profile.resistantDmgPct,
      })
    );
  }
  mergedEffects.push(
    ...cloneEffectBlocksWithIds(profile.nonElementEffects, bossGroup)
  );

  return {
    bossGroup,
    name: presets[0]?.name ?? bossGroup,
    presets,
    effects: mergedEffects,
    weak: profile.weak,
    resistant: profile.resistant,
    ...(profile.resistantDmgPct !== undefined
      ? { resistantDmgPct: profile.resistantDmgPct }
      : {}),
    ...(profile.stunDurationSec !== undefined
      ? { stunDurationSec: profile.stunDurationSec }
      : {}),
    ...(profile.stunDmgMultPct !== undefined
      ? { stunDmgMultPct: profile.stunDmgMultPct }
      : {}),
    ...(profile.dazeBarPct !== undefined
      ? { dazeBarPct: profile.dazeBarPct }
      : {}),
  };
}

// --- ConflictDiffCard Token & Block Diffing Helpers ---

export interface DiffSegment {
  kind: 'equal' | 'added' | 'removed';
  text: string;
}

function tokenizeForDiff(text: string): string[] {
  const tokens: string[] = [];
  const regex = /(\s+|[A-Za-z0-9_.]+|>=|<=|==|!=|&&|\|\||[^\sA-Za-z0-9_.])/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    tokens.push(match[0]);
  }
  return tokens;
}

export function computeInlineTokenDiff(
  prevText: string,
  nextText: string
): DiffSegment[] {
  if (prevText === nextText) {
    return prevText ? [{ kind: 'equal', text: prevText }] : [];
  }

  const a = tokenizeForDiff(prevText);
  const b = tokenizeForDiff(nextText);
  const m = a.length;
  const n = b.length;

  // Guard huge strings from quadratic table
  if (m * n > 20000) {
    const out: DiffSegment[] = [];
    if (prevText) out.push({ kind: 'removed', text: prevText });
    if (nextText) out.push({ kind: 'added', text: nextText });
    return out;
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i]![j] = 1 + dp[i + 1]![j + 1]!;
      } else {
        dp[i]![j] = Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
      }
    }
  }

  const raw: DiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      raw.push({ kind: 'equal', text: a[i]! });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      raw.push({ kind: 'removed', text: a[i]! });
      i++;
    } else {
      raw.push({ kind: 'added', text: b[j]! });
      j++;
    }
  }
  while (i < m) {
    raw.push({ kind: 'removed', text: a[i++]! });
  }
  while (j < n) {
    raw.push({ kind: 'added', text: b[j++]! });
  }

  // Merge adjacent segments of the same kind
  const merged: DiffSegment[] = [];
  for (const seg of raw) {
    const last = merged[merged.length - 1];
    if (last && last.kind === seg.kind) {
      last.text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

export function isNumericConflict(
  conflict: OverrideConflict
): conflict is OverrideConflict<number> {
  return (
    typeof conflict.baseAtEdit === 'number' &&
    typeof conflict.currentCanonicalBase === 'number' &&
    typeof conflict.userValue === 'number'
  );
}

export function isEffectBlockArray(value: unknown): value is EffectBlock[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        'type' in item &&
        (item.type === 'flat' ||
          item.type === 'elementMod' ||
          item.type === 'statEffect' ||
          item.type === 'formula')
    )
  );
}

export function formatConflictValue(value: unknown): string {
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : String(roundReadable(value));
  }
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (value === null || value === undefined) return '—';
  if (isEffectBlockArray(value)) {
    return value.map((b) => formatEffectBlockSummary(b)).join(' | ');
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export interface EffectBlockDiffItem {
  index: number;
  status: 'unchanged' | 'modified' | 'added' | 'removed';
  prevBlock?: EffectBlock;
  nextBlock?: EffectBlock;
  tokenDiff?: DiffSegment[];
}

function blockComparableString(block: EffectBlock): string {
  switch (block.type) {
    case 'flat':
      return `flat:${block.value}`;
    case 'elementMod':
      return `elementMod:weak=[${block.weak.join(',')}]:res=[${block.resistant.join(',')}]:resPct=${block.resistant.length > 0 ? (block.resistantDmgPct ?? 20) : 0}`;
    case 'statEffect':
      return formatStatEffectSummary(block);
    case 'formula':
      return block.expression;
  }
}

export function computeEffectBlockDiff(
  prevBlocks: readonly EffectBlock[],
  nextBlocks: readonly EffectBlock[]
): EffectBlockDiffItem[] {
  const maxLen = Math.max(prevBlocks.length, nextBlocks.length);
  const items: EffectBlockDiffItem[] = [];

  for (let i = 0; i < maxLen; i++) {
    const prevBlock = prevBlocks[i];
    const nextBlock = nextBlocks[i];
    if (prevBlock && !nextBlock) {
      items.push({
        index: i,
        status: 'removed',
        prevBlock,
      });
    } else if (!prevBlock && nextBlock) {
      items.push({
        index: i,
        status: 'added',
        nextBlock,
      });
    } else if (prevBlock && nextBlock) {
      const prevStr = blockComparableString(prevBlock);
      const nextStr = blockComparableString(nextBlock);
      if (prevBlock.type === nextBlock.type && prevStr === nextStr) {
        items.push({
          index: i,
          status: 'unchanged',
          prevBlock,
          nextBlock,
        });
      } else {
        items.push({
          index: i,
          status: 'modified',
          prevBlock,
          nextBlock,
          tokenDiff: computeInlineTokenDiff(prevStr, nextStr),
        });
      }
    }
  }

  return items;
}

export function getSelectableFilterOptions() {
  return {
    attributes: ATTRIBUTES,
    specialties: SPECIALTIES,
    actions: ACTION_DAMAGE_TYPES,
  };
}
