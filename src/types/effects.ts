import type {
  ActionDamageType,
  AssistType,
  Attribute,
  Specialty,
} from './enums';

export type EffectScope =
  | 'team'
  | 'perMatchingAgent'
  | 'bestMatchingAgent'
  | 'fieldTimeDistributed'
  | 'self';

export interface EffectFilter {
  specialties?: Specialty[];
  attributes?: Attribute[];
  actions?: ActionDamageType[];
  tags?: string[];
  assistTypes?: AssistType[];
  characterNames?: string[];
}

export type UptimeSource =
  | 'anomaly'
  | 'perAttributeAnomaly'
  | 'disorder'
  | 'exSpecial'
  | 'ultimate'
  | 'stun'
  | 'chain'
  | 'abloom'
  | 'contamination';

export type SquadThresholdMetric =
  | 'defensiveAssist'
  | 'evasiveAssist'
  | 'numSupport'
  | 'numStun'
  | 'numAttack'
  | 'numAnomaly'
  | 'numDefense'
  | 'numRupture'
  | 'numArmorer'
  | 'numPhysical'
  | 'numFire'
  | 'numIce'
  | 'numElectric'
  | 'numEther'
  | 'numWind'
  | 'numLumiflux'
  | 'etherVeil'
  | 'hasAftershock'
  | 'hasAttributeAnomaly';

export type ResistantDmgPct = 20 | 40;

export type EffectTrigger =
  | { kind: 'always' }
  | {
      kind: 'uptime';
      source: UptimeSource;
      durationSec: number;
      stacks?: number;
      perAgent?: boolean;
      additionalSources?: Array<{
        source: UptimeSource;
        durationSec: number;
      }>;
    }
  | {
      kind: 'stunWindow';
      outsideWindow?: boolean;
      includeRecoveryReductionBonus?: boolean;
      windowDurationSec?: number;
    }
  | {
      kind: 'squadThreshold';
      metric: SquadThresholdMetric;
      op: '>=' | '==' | '>';
      value: number;
    }
  | {
      kind: 'squadCountTable';
      specialty: Specialty;
      values: [number, number, number, number];
    }
  | {
      kind: 'squadTag';
      tag: string;
    };

export type StatEffectKey =
  | 'dmgBonusPct'
  | 'atkPct'
  | 'flatAtk'
  | 'hpPct'
  | 'defPct'
  | 'critRatePct'
  | 'critDmgPct'
  | 'defShredPct'
  | 'resShredPct'
  | 'sheerDmgPct'
  | 'anomalyDmgPct'
  | 'anomalyProficiency'
  | 'anomalyBuildupPct'
  | 'abloomDmgPct'
  | 'stunDmgMultPct'
  | 'stunRecoveryReductionPct'
  | 'stunBuildupPct'
  | 'flatDazePct'
  | 'decibels'
  | 'energyRegen'
  | 'lacerationDmgPct'
  | 'sharpDmgPct'
  | 'flatScore';

export interface StatEffectBonusEntry {
  stat: StatEffectKey;
  amount: number;
  scope?: EffectScope;
  filter?: EffectFilter;
}

export interface FlatEffectBlock {
  type: 'flat';
  id?: string;
  label?: string;
  enabled?: boolean;
  value: number;
}

export interface ElementModEffectBlock {
  type: 'elementMod';
  id?: string;
  label?: string;
  enabled?: boolean;
  weak: Attribute[];
  resistant: Attribute[];
  resistantDmgPct?: ResistantDmgPct;
}

export interface StatEffectBlock {
  type: 'statEffect';
  id?: string;
  label?: string;
  enabled?: boolean;
  scope: EffectScope;
  filter?: EffectFilter;
  trigger?: EffectTrigger;
  stat: StatEffectKey;
  amount: number;
  additionalBonuses?: StatEffectBonusEntry[];
}

export interface FormulaEffectBlock {
  type: 'formula';
  id?: string;
  label?: string;
  enabled?: boolean;
  expression: string;
}

export type EffectBlock =
  | FlatEffectBlock
  | ElementModEffectBlock
  | StatEffectBlock
  | FormulaEffectBlock;

export type FormulaScope = 'team' | 'perChar';

export type LintSeverity = 'error' | 'warning' | 'info';

export type LintRuleCode =
  | 'SYNTAX_ERROR'
  | 'UNKNOWN_IDENTIFIER'
  | 'UNKNOWN_FUNCTION'
  | 'WRONG_SCOPE_IDENTIFIER'
  | 'PRECEDENCE_ADD_COMPARISON'
  | 'PRECEDENCE_ADD_TERNARY'
  | 'POTENTIAL_DIV_BY_ZERO'
  | 'REDUNDANT_ARRAY_FALLBACK';

export interface LintDiagnostic {
  severity: LintSeverity;
  code: LintRuleCode;
  message: string;
  start: number;
  end: number;
  suggestion?: string;
}

export interface CompiledEffectPreview {
  compiledFormula: string;
  summary: string;
  diagnostics: LintDiagnostic[];
}

export interface FormulaSymbolDoc {
  name: string;
  scope: FormulaScope | 'both';
  kind: 'variable' | 'function';
  signature?: string;
  description: string;
  example?: string;
}

export type CalibrationOverrides = Partial<Record<StatEffectKey, number>>;

export type EngineConstantKey =
  | 'lacerationMultiplier'
  | 'sharpMultiplier'
  | 'damageCrowdingThreshold'
  | 'stunWindowFactor'
  | 'elementalModWeight'
  | 'fieldTimePenaltyIntercept'
  | 'fieldTimePenaltySlope'
  | 'damageFocusPenaltyFloor';

export type EngineOverrides = Partial<Record<EngineConstantKey, number>>;
