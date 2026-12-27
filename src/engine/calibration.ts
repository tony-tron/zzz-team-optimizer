import type {
  EngineConstantKey,
  EngineOverrides,
  StatEffectKey,
} from '@/types';

export interface StatCalibrationSpec {
  readonly key: StatEffectKey;
  readonly label: string;
  readonly unit: '%' | '';
  readonly multiplier: number;
  readonly teamVar: string | null;
  readonly perCharVar: string | null;
  readonly crowdedByDamage: boolean;
}

export const STAT_CALIBRATIONS: Readonly<Record<StatEffectKey, StatCalibrationSpec>> = {
  atkPct: {
    key: 'atkPct',
    label: 'ATK %',
    unit: '%',
    multiplier: 0.0175,
    teamVar: 'AttackBenefit',
    perCharVar: 'atkBenefit',
    crowdedByDamage: true,
  },
  defPct: {
    key: 'defPct',
    label: 'DEF %',
    unit: '%',
    multiplier: 0.02,
    teamVar: 'DefenseBenefit',
    perCharVar: 'defBenefit',
    crowdedByDamage: true,
  },
  hpPct: {
    key: 'hpPct',
    label: 'HP %',
    unit: '%',
    multiplier: 0.02,
    teamVar: 'HPBenefit',
    perCharVar: 'hpBenefit',
    crowdedByDamage: true,
  },
  flatAtk: {
    key: 'flatAtk',
    label: 'Flat ATK',
    unit: '',
    multiplier: 1 / 1000,
    teamVar: 'AttackBenefit',
    perCharVar: 'atkBenefit',
    crowdedByDamage: true,
  },
  dmgBonusPct: {
    key: 'dmgBonusPct',
    label: 'DMG Bonus %',
    unit: '%',
    multiplier: 1 / 100,
    teamVar: 'DamageBonusBenefit',
    perCharVar: 'damageBonusBenefit',
    crowdedByDamage: true,
  },
  critRatePct: {
    key: 'critRatePct',
    label: 'CRIT Rate %',
    unit: '%',
    multiplier: 1 / 100,
    teamVar: 'CritRateBenefit',
    perCharVar: 'critRateBenefit',
    crowdedByDamage: true,
  },
  critDmgPct: {
    key: 'critDmgPct',
    label: 'CRIT DMG %',
    unit: '%',
    multiplier: 1 / 100,
    teamVar: 'CritDamageBenefit',
    perCharVar: 'critDamageBenefit',
    crowdedByDamage: true,
  },
  defShredPct: {
    key: 'defShredPct',
    label: 'DEF Shred %',
    unit: '%',
    multiplier: 1 / 100,
    teamVar: 'DefenseShredBenefit',
    perCharVar: 'defShredBenefit',
    crowdedByDamage: true,
  },
  resShredPct: {
    key: 'resShredPct',
    label: 'RES Shred %',
    unit: '%',
    multiplier: 1 / 100,
    teamVar: 'ResistanceShredBenefit',
    perCharVar: 'resShredBenefit',
    crowdedByDamage: true,
  },
  sheerDmgPct: {
    key: 'sheerDmgPct',
    label: 'Sheer DMG %',
    unit: '%',
    multiplier: 1 / 100,
    teamVar: 'SheerDamage',
    perCharVar: 'sheerDamage',
    crowdedByDamage: true,
  },
  anomalyDmgPct: {
    key: 'anomalyDmgPct',
    label: 'Anomaly DMG %',
    unit: '%',
    multiplier: 1 / 100,
    teamVar: 'TotalAnomalyDamage',
    perCharVar: 'anomalyDamage',
    crowdedByDamage: true,
  },
  anomalyProficiency: {
    key: 'anomalyProficiency',
    label: 'Anomaly Proficiency',
    unit: '',
    multiplier: 1 / 300,
    teamVar: 'TotalAnomalyDamage',
    perCharVar: 'anomalyDamage',
    crowdedByDamage: true,
  },
  anomalyBuildupPct: {
    key: 'anomalyBuildupPct',
    label: 'Anomaly Buildup %',
    unit: '%',
    multiplier: 1 / 100,
    teamVar: 'TotalAnomalyBuildup',
    perCharVar: 'anomalyBuildup',
    crowdedByDamage: false,
  },
  abloomDmgPct: {
    key: 'abloomDmgPct',
    label: 'Abloom DMG %',
    unit: '%',
    multiplier: 1 / 100,
    teamVar: 'AbloomDamage',
    perCharVar: 'abloomDamage',
    crowdedByDamage: true,
  },
  stunDmgMultPct: {
    key: 'stunDmgMultPct',
    label: 'Stun DMG Multiplier %',
    unit: '%',
    multiplier: 1 / 100,
    teamVar: 'StunDamageMultiplier',
    perCharVar: 'damageFocus',
    crowdedByDamage: true,
  },
  stunRecoveryReductionPct: {
    key: 'stunRecoveryReductionPct',
    label: 'Stun Recovery Reduction %',
    unit: '%',
    multiplier: 1 / 100,
    teamVar: 'StunUptime',
    perCharVar: 'stunBuildup',
    crowdedByDamage: false,
  },
  stunBuildupPct: {
    key: 'stunBuildupPct',
    label: 'Stun Buildup %',
    unit: '%',
    multiplier: 1 / 100,
    teamVar: 'StunBuildup',
    perCharVar: 'stunBuildup',
    crowdedByDamage: false,
  },
  flatDazePct: {
    key: 'flatDazePct',
    label: 'Instant / Boss Daze %',
    unit: '%',
    multiplier: 1 / 1000,
    teamVar: 'TotalDamageFocus',
    perCharVar: 'damageFocus',
    crowdedByDamage: true,
  },
  decibels: {
    key: 'decibels',
    label: 'Decibels',
    unit: '',
    multiplier: 1 / 3000,
    teamVar: 'UltimateFocus',
    perCharVar: 'ultimateFocus',
    crowdedByDamage: false,
  },
  energyRegen: {
    key: 'energyRegen',
    label: 'Energy Regen',
    unit: '',
    multiplier: 1,
    teamVar: 'EnergyRegenBenefit',
    perCharVar: 'energyRegenBenefit',
    crowdedByDamage: false,
  },
  lacerationDmgPct: {
    key: 'lacerationDmgPct',
    label: 'Laceration DMG %',
    unit: '%',
    multiplier: 1 / 100,
    teamVar: 'LacerationDamageBonusBenefit',
    perCharVar: 'lacerationDamageBonusBenefit',
    crowdedByDamage: true,
  },
  sharpDmgPct: {
    key: 'sharpDmgPct',
    label: 'Sharp DMG %',
    unit: '%',
    multiplier: 1 / 100,
    teamVar: 'SharpDamageBonusBenefit',
    perCharVar: 'sharpDamageBonusBenefit',
    crowdedByDamage: true,
  },
  flatScore: {
    key: 'flatScore',
    label: 'Flat Score',
    unit: '',
    multiplier: 1,
    teamVar: null,
    perCharVar: null,
    crowdedByDamage: false,
  },
};

export type CalibrationOverrides = Partial<Record<StatEffectKey, number>>;

export function calibrateStatAmount(
  stat: StatEffectKey,
  amount: number,
  overrides?: CalibrationOverrides
): number {
  const overrideMult = overrides?.[stat];
  if (overrideMult !== undefined && Number.isFinite(overrideMult)) {
    return amount * overrideMult;
  }
  const spec = STAT_CALIBRATIONS[stat];
  if (!spec) return 0;
  return amount * spec.multiplier;
}

export function formatCalibratedNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Number(value.toFixed(8));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export interface EngineConstantSpec {
  readonly key: EngineConstantKey;
  readonly label: string;
  readonly defaultValue: number;
  readonly step: number;
  readonly min: number;
  readonly max: number;
  readonly description: string;
}

export const ENGINE_CONSTANT_SPECS: Readonly<
  Record<EngineConstantKey, EngineConstantSpec>
> = {
  lacerationMultiplier: {
    key: 'lacerationMultiplier',
    label: 'Armorer Laceration Multiplier',
    defaultValue: 3,
    step: 0.25,
    min: 0,
    max: 10,
    description:
      'Multiplier on Armorer damageBonusBenefit for LacerationDamageBonusBenefit (also feeds StunDamageMultiplier).',
  },
  sharpMultiplier: {
    key: 'sharpMultiplier',
    label: 'Armorer Sharp Multiplier',
    defaultValue: 1.5,
    step: 0.25,
    min: 0,
    max: 10,
    description:
      'Multiplier on Armorer damageBonusBenefit for SharpDamageBonusBenefit.',
  },
  damageCrowdingThreshold: {
    key: 'damageCrowdingThreshold',
    label: 'Damage Crowding Threshold',
    defaultValue: 3,
    step: 0.25,
    min: 0.5,
    max: 10,
    description:
      'Max uncrowded on-field damage focus before DamageCrowdingFactor scales on-field stats.',
  },
  stunWindowFactor: {
    key: 'stunWindowFactor',
    label: 'Stun Window Multiplier Factor',
    defaultValue: 0.1,
    step: 0.01,
    min: 0,
    max: 1,
    description:
      'Base factor multiplying StunUptime inside StunDamageMultiplier and StunDamageMultiplierOutsideWindow.',
  },
  elementalModWeight: {
    key: 'elementalModWeight',
    label: 'Elemental Weak/Resist Weight',
    defaultValue: 0.2,
    step: 0.05,
    min: 0,
    max: 2,
    description:
      'Multiplier for Buff() and Nerf() elemental modifiers (damageFocus uses DamageCrowdingFactor; on-field stunBuildup and anomalyBuildup are field-time distributed).',
  },
  fieldTimePenaltyIntercept: {
    key: 'fieldTimePenaltyIntercept',
    label: 'Field-Time Penalty Intercept',
    defaultValue: 3,
    step: 0.25,
    min: 0,
    max: 10,
    description:
      'Intercept in Min(0, intercept - totalFieldTime * slope) for Sum 5 field-time crowding.',
  },
  fieldTimePenaltySlope: {
    key: 'fieldTimePenaltySlope',
    label: 'Field-Time Penalty Slope',
    defaultValue: 1.25,
    step: 0.05,
    min: 0,
    max: 5,
    description:
      'Slope in Min(0, intercept - totalFieldTime * slope) for Sum 5 field-time crowding.',
  },
  damageFocusPenaltyFloor: {
    key: 'damageFocusPenaltyFloor',
    label: 'Damage Focus Penalty Floor',
    defaultValue: 2,
    step: 0.25,
    min: 0,
    max: 10,
    description:
      'Minimum totalDamageFocus before Sum 5 applies Min(0, totalDamageFocus - floor).',
  },
};

export const ENGINE_CONSTANT_KEYS: readonly EngineConstantKey[] = Object.keys(
  ENGINE_CONSTANT_SPECS
) as EngineConstantKey[];

export function resolveEngineConstant(
  key: EngineConstantKey,
  overrides?: EngineOverrides
): number {
  const overrideVal = overrides?.[key];
  if (overrideVal !== undefined && Number.isFinite(overrideVal)) {
    return overrideVal;
  }
  return ENGINE_CONSTANT_SPECS[key].defaultValue;
}

export function computeBossStunProfileDeltas(
  stunDurationSec = 12,
  stunDmgMultPct = 150,
  dazeBarPct = 100
): { buildupDelta: number; extDelta: number } {
  const d =
    Number.isFinite(stunDurationSec) && stunDurationSec > 0
      ? stunDurationSec
      : 12;
  const m = Number.isFinite(stunDmgMultPct) ? stunDmgMultPct : 150;
  const daze =
    Number.isFinite(dazeBarPct) && dazeBarPct > 0 ? dazeBarPct : 100;
  const dazeRatio = 100 / daze;
  return {
    buildupDelta: dazeRatio * (d / 12) * (m / 100 - 1) - 0.5,
    extDelta: dazeRatio * (m / 100 - 1) - 0.5,
  };
}
