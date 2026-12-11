import type { StatEffectKey } from '@/types';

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
    multiplier: 0.025,
    teamVar: 'AttackBenefit',
    perCharVar: 'atkBenefit',
    crowdedByDamage: true,
  },
  defPct: {
    key: 'defPct',
    label: 'DEF %',
    unit: '%',
    multiplier: 0.025,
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
