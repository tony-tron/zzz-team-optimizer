import type {
  ActionDamageType,
  AssistType,
  Attribute,
  CompiledEffectPreview,
  EffectBlock,
  EffectFilter,
  EffectTrigger,
  Specialty,
  SquadThresholdMetric,
  StatEffectBlock,
  StatEffectKey,
  UptimeSource,
} from '@/types';
import {
  STAT_CALIBRATIONS,
  calibrateStatAmount,
  formatCalibratedNumber,
  type CalibrationOverrides,
} from './calibration';
import { compileFormula, lintFormula } from './expression';
import {
  attributeListToBitmask,
  type TeamRuntimeContext,
} from './expression/evaluator';

export interface CompileEffectOptions {
  selfCharacterName?: string;
  calibrationOverrides?: CalibrationOverrides;
}

export interface CompiledEffect {
  readonly compiledFormula: string;
  evaluate(team: TeamRuntimeContext): number;
}

const UPTIME_FN_MAP: Readonly<Record<UptimeSource, string>> = {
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

const THRESHOLD_METRIC_MAP: Readonly<Record<SquadThresholdMetric, string>> = {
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

const ACTION_TEAM_VAR_MAP: Readonly<Record<ActionDamageType, string>> = {
  basicAttack: 'BasicAttackDamage',
  dashAttack: 'DashAttackDamage',
  dodgeCounter: 'DodgeCounterDamage',
  assistFollowup: 'AssistFollowupDamage',
  specialAttack: 'SpecialAttackDamage',
  exSpecialAttack: 'EXSpecialAttackDamage',
  chainAttack: 'ChainDamage',
  ultimate: 'UltimateDamage',
  anomalyDamage: 'TotalAnomalyDamage',
  otherDamage: 'TotalDamageFocus',
};

const ACTION_CHAR_VAR_MAP: Readonly<Record<ActionDamageType, string>> = {
  basicAttack: 'basicAttack',
  dashAttack: 'dashAttack',
  dodgeCounter: 'dodgeCounter',
  assistFollowup: 'assistFollowup',
  specialAttack: 'specialAttack',
  exSpecialAttack: 'exSpecialAttack',
  chainAttack: 'chainAttack',
  ultimate: 'ultimate',
  anomalyDamage: 'anomalyDamage',
  otherDamage: 'damageFocus',
};

const SPECIALTY_CHAR_FLAG: Readonly<Record<Specialty, string>> = {
  Support: 'support',
  Stun: 'stun',
  Attack: 'attack',
  Anomaly: 'anomaly',
  Defense: 'defense',
  Rupture: 'rupture',
  Armorer: 'armorer',
};

const ATTRIBUTE_CHAR_FLAG: Readonly<Record<Attribute, string>> = {
  Physical: 'physical',
  Fire: 'fire',
  Ice: 'ice',
  Electric: 'electric',
  Ether: 'ether',
  Wind: 'wind',
  Lumiflux: 'lumiflux',
};

const ASSIST_CHAR_FLAG: Readonly<Record<AssistType, string>> = {
  Defensive: 'defensiveAssist',
  Evasive: 'evasiveAssist',
};

function buildTriggerExpr(
  trigger: EffectTrigger | undefined,
  stat: StatEffectKey
): string | null {
  if (!trigger || trigger.kind === 'always') return null;

  switch (trigger.kind) {
    case 'uptime': {
      const fn = UPTIME_FN_MAP[trigger.source];
      const base = `${fn}(${formatCalibratedNumber(trigger.durationSec)})`;
      const combined =
        trigger.additionalSources && trigger.additionalSources.length > 0
          ? `Min(1, ${[
              base,
              ...trigger.additionalSources.map(
                (extra) =>
                  `${UPTIME_FN_MAP[extra.source]}(${formatCalibratedNumber(extra.durationSec)})`
              ),
            ].join(' + ')})`
          : base;
      if (trigger.stacks !== undefined && trigger.stacks !== 1) {
        return `${combined} * ${formatCalibratedNumber(trigger.stacks)}`;
      }
      return combined;
    }
    case 'stunWindow': {
      if (stat === 'stunDmgMultPct') return null; // Handled directly by StunDamageMultiplier*
      return trigger.includeRecoveryReductionBonus
        ? 'StunUptime * 0.11'
        : 'StunUptime * 0.1';
    }
    case 'squadThreshold': {
      const metricVar = THRESHOLD_METRIC_MAP[trigger.metric];
      return `(${metricVar} ${trigger.op} ${formatCalibratedNumber(trigger.value)})`;
    }
    case 'squadCountTable': {
      const arr = `[${trigger.values.map(formatCalibratedNumber).join(', ')}]`;
      return `${arr}[Num${trigger.specialty}]`;
    }
  }
}

function buildPerCharFilterParts(
  filter: EffectFilter | undefined,
  selfCharacterName?: string
): string[] {
  const parts: string[] = [];
  if (selfCharacterName) {
    parts.push(`(name == ${JSON.stringify(selfCharacterName)})`);
  }
  if (!filter) return parts;

  if (filter.specialties && filter.specialties.length > 0) {
    const flags = filter.specialties.map((s) => SPECIALTY_CHAR_FLAG[s]);
    parts.push(flags.length === 1 ? flags[0]! : `(${flags.join(' + ')})`);
  }
  if (filter.attributes && filter.attributes.length > 0) {
    const flags = filter.attributes.map((a) => ATTRIBUTE_CHAR_FLAG[a]);
    parts.push(flags.length === 1 ? flags[0]! : `(${flags.join(' + ')})`);
  }
  if (filter.assistTypes && filter.assistTypes.length > 0) {
    const flags = filter.assistTypes.map((a) => ASSIST_CHAR_FLAG[a]);
    parts.push(flags.length === 1 ? flags[0]! : `(${flags.join(' || ')})`);
  }
  if (filter.tags && filter.tags.length > 0) {
    const checks = filter.tags.map(
      (tag) => `tags.includes(${JSON.stringify(tag)})`
    );
    parts.push(checks.length === 1 ? checks[0]! : `(${checks.join(' || ')})`);
  }
  return parts;
}

function hasTeamLevelAttributeStat(
  stat: StatEffectKey,
  attributes: readonly Attribute[]
): string | null {
  if (attributes.length === 0) return null;
  if (stat === 'dmgBonusPct') {
    const terms = attributes.map((a) => `${a}Damage`);
    return terms.length === 1 ? terms[0]! : `(${terms.join(' + ')})`;
  }
  if (stat === 'anomalyDmgPct' || stat === 'anomalyProficiency') {
    const terms = attributes.map((a) => `${a}AnomalyDamage`);
    return terms.length === 1 ? terms[0]! : `(${terms.join(' + ')})`;
  }
  if (stat === 'anomalyBuildupPct') {
    const terms = attributes.map((a) => `${a}AnomalyBuildup`);
    return terms.length === 1 ? terms[0]! : `(${terms.join(' + ')})`;
  }
  return null;
}

function wrapWithTrigger(coreExpr: string, triggerExpr: string | null): string {
  if (!triggerExpr) return coreExpr;
  if (coreExpr === '0') return '0';
  return `${triggerExpr} * ${coreExpr}`;
}

function buildFieldTimeDivisor(
  ftParts: readonly string[],
  crowdedByDamage: boolean
): string {
  const ftRatio = `Max(2, PerChar('${ftParts.join(' * ')}')) / 2`;
  return crowdedByDamage
    ? `Max(1, (${ftRatio}) * DamageCrowdingFactor)`
    : `(${ftRatio})`;
}

export function buildStatEffectFormula(
  block: StatEffectBlock,
  options?: CompileEffectOptions
): string {
  if (block.enabled === false) return '0';
  const calibrated = calibrateStatAmount(
    block.stat,
    block.amount,
    options?.calibrationOverrides
  );
  const calibratedStr = formatCalibratedNumber(calibrated);
  const triggerExpr = buildTriggerExpr(block.trigger, block.stat);
  const filter = block.filter;
  const selfName =
    block.scope === 'self' ? options?.selfCharacterName : undefined;

  // Special Case 1: stunDmgMultPct
  if (block.stat === 'stunDmgMultPct') {
    const hasFilter =
      Boolean(filter?.specialties?.length) ||
      Boolean(filter?.attributes?.length) ||
      Boolean(filter?.actions?.length) ||
      Boolean(filter?.tags?.length) ||
      Boolean(filter?.assistTypes?.length);

    const trig = block.trigger;
    const isStunWin = trig?.kind === 'stunWindow';
    const outsideWindow = isStunWin && Boolean(trig.outsideWindow);
    const includeRecovery =
      isStunWin && Boolean(trig.includeRecoveryReductionBonus);

    if (block.scope === 'team' && !hasFilter) {
      const mult = includeRecovery && !outsideWindow ? calibrated * 1.1 : calibrated;
      const fnName = outsideWindow
        ? 'StunDamageMultiplierOutsideWindow'
        : 'StunDamageMultiplier';
      const core = `${fnName}(${formatCalibratedNumber(mult)})`;
      return wrapWithTrigger(core, triggerExpr);
    }

    const wrapper = block.scope === 'bestMatchingAgent' ? 'MaxChar' : 'PerChar';
    const filterParts = buildPerCharFilterParts(filter, selfName);
    const actionExpr =
      filter?.actions && filter.actions.length > 0
        ? filter.actions.map((a) => ACTION_CHAR_VAR_MAP[a]).join(' + ')
        : 'damageFocus + lacerationDamageBonusBenefit';
    const innerParts = [
      ...filterParts,
      `(${actionExpr})`,
      calibratedStr,
    ];
    const stunMultPrefix = outsideWindow
      ? null
      : `StunUptime * ${includeRecovery ? '0.11' : '0.1'}`;
    let combinedCore = `${wrapper}('${innerParts.join(' * ')}')`;
    if (block.scope === 'fieldTimeDistributed') {
      const ftParts = [...filterParts, `((${actionExpr}) > 0)`, 'Max(0, fieldTime)'];
      combinedCore = `${combinedCore} / ${buildFieldTimeDivisor(ftParts, true)}`;
    }
    const withStun = wrapWithTrigger(combinedCore, stunMultPrefix);
    return wrapWithTrigger(withStun, triggerExpr);
  }

  // Special Case 2: stunRecoveryReductionPct
  if (block.stat === 'stunRecoveryReductionPct') {
    const core = `StunUptime * ${calibratedStr}`;
    return wrapWithTrigger(core, triggerExpr);
  }

  // Special Case 3: flatScore
  if (block.stat === 'flatScore') {
    const filterParts = buildPerCharFilterParts(filter, selfName);
    if (
      block.scope === 'team' &&
      filterParts.length === 0 &&
      !(filter?.actions && filter.actions.length > 0)
    ) {
      return wrapWithTrigger(calibratedStr, triggerExpr);
    }
    const wrapper = block.scope === 'bestMatchingAgent' ? 'MaxChar' : 'PerChar';
    const innerParts = [...filterParts, calibratedStr];
    let core = `${wrapper}('${innerParts.join(' * ')}')`;
    if (block.scope === 'fieldTimeDistributed') {
      const ftParts = [...filterParts, 'Max(0, fieldTime)'];
      core = `${core} / ${buildFieldTimeDivisor(ftParts, false)}`;
    }
    return wrapWithTrigger(core, triggerExpr);
  }

  const spec = STAT_CALIBRATIONS[block.stat];
  const hasAgentOnlyFilter =
    Boolean(filter?.specialties?.length) ||
    Boolean(filter?.tags?.length) ||
    Boolean(filter?.assistTypes?.length);

  // Team Scope (no agent-level filtering)
  if (block.scope === 'team' && !hasAgentOnlyFilter) {
    const attrs = filter?.attributes ?? [];
    const actions = filter?.actions ?? [];

    if (attrs.length === 0 && actions.length === 0) {
      const core = `${spec.teamVar} * ${calibratedStr}`;
      return wrapWithTrigger(core, triggerExpr);
    }

    if (attrs.length > 0 && actions.length === 0) {
      const attrTeamTarget = hasTeamLevelAttributeStat(block.stat, attrs);
      if (attrTeamTarget) {
        const core = `${attrTeamTarget} * ${calibratedStr}`;
        return wrapWithTrigger(core, triggerExpr);
      }
      // Fallback to PerChar for attribute-filtered team buffs (e.g. Wind RES Shred)
    }

    if (actions.length > 0 && attrs.length === 0) {
      const actionTerms = actions.map((a) => ACTION_TEAM_VAR_MAP[a]);
      const actionExpr =
        actionTerms.length === 1 ? actionTerms[0]! : `(${actionTerms.join(' + ')})`;
      const core =
        block.stat === 'dmgBonusPct'
          ? `${actionExpr} * ${calibratedStr}`
          : `${spec.teamVar} * ${actionExpr} * ${calibratedStr}`;
      return wrapWithTrigger(core, triggerExpr);
    }
  }

  // PerChar / MaxChar / Field-Time Distributed / filtered scope
  const wrapper = block.scope === 'bestMatchingAgent' ? 'MaxChar' : 'PerChar';
  const filterParts = buildPerCharFilterParts(filter, selfName);
  const actions = filter?.actions ?? [];
  const innerParts: string[] = [...filterParts];
  const matchCheckParts: string[] = [...filterParts];

  if (actions.length > 0) {
    const actionTerms = actions.map((a) => ACTION_CHAR_VAR_MAP[a]);
    const actionExpr =
      actionTerms.length === 1 ? actionTerms[0]! : `(${actionTerms.join(' + ')})`;
    if (block.stat === 'dmgBonusPct') {
      innerParts.push(actionExpr);
      matchCheckParts.push(`(${actionExpr} > 0)`);
    } else {
      innerParts.push(actionExpr);
      if (spec.perCharVar) {
        innerParts.push(spec.perCharVar);
        matchCheckParts.push(`(${actionExpr} * ${spec.perCharVar} > 0)`);
      } else {
        matchCheckParts.push(`(${actionExpr} > 0)`);
      }
    }
  } else if (spec.perCharVar) {
    innerParts.push(spec.perCharVar);
    matchCheckParts.push(`(${spec.perCharVar} > 0)`);
  }

  innerParts.push(calibratedStr);
  let core = `${wrapper}('${innerParts.join(' * ')}')`;
  if (block.scope === 'fieldTimeDistributed') {
    matchCheckParts.push('Max(0, fieldTime)');
    core = `${core} / ${buildFieldTimeDivisor(matchCheckParts, spec.crowdedByDamage)}`;
  }
  return wrapWithTrigger(core, triggerExpr);
}

export function buildElementModFormula(
  weak: readonly Attribute[],
  resistant: readonly Attribute[]
): string {
  const parts: string[] = [];
  if (weak.length > 0) {
    parts.push(`Buff('${weak.map((a) => a.toLowerCase()).join(', ')}')`);
  }
  if (resistant.length > 0) {
    parts.push(`Nerf('${resistant.map((a) => a.toLowerCase()).join(', ')}')`);
  }
  return parts.length > 0 ? parts.join(' + ') : '0';
}

export function compileEffectBlock(
  block: EffectBlock,
  options?: CompileEffectOptions
): CompiledEffect {
  if (block.enabled === false) {
    return {
      compiledFormula: '0',
      evaluate: () => 0,
    };
  }

  switch (block.type) {
    case 'flat': {
      const value = Number.isFinite(block.value) ? block.value : 0;
      return {
        compiledFormula: formatCalibratedNumber(value),
        evaluate: () => value,
      };
    }
    case 'elementMod': {
      const compiledFormula = buildElementModFormula(
        block.weak,
        block.resistant
      );
      if (block.weak.length === 0 && block.resistant.length === 0) {
        return { compiledFormula: '0', evaluate: () => 0 };
      }
      const weakStr = block.weak.map((a) => a.toLowerCase()).join(', ');
      const resStr = block.resistant.map((a) => a.toLowerCase()).join(', ');
      const weakMask = weakStr ? attributeListToBitmask(weakStr) : 0;
      const resMask = resStr ? attributeListToBitmask(resStr) : 0;
      return {
        compiledFormula,
        evaluate: (team) =>
          (weakMask !== 0
            ? team.evalBuffMask
              ? team.evalBuffMask(weakMask)
              : team.Buff(weakStr)
            : 0) +
          (resMask !== 0
            ? team.evalNerfMask
              ? team.evalNerfMask(resMask)
              : team.Nerf(resStr)
            : 0),
      };
    }
    case 'statEffect': {
      const compiledFormula = buildStatEffectFormula(block, options);
      const compiledFn = compileFormula(compiledFormula, 'team');
      return {
        compiledFormula,
        evaluate: compiledFn,
      };
    }
    case 'formula': {
      const expr = block.expression || '0';
      const compiledFn = compileFormula(expr, 'team');
      return {
        compiledFormula: expr,
        evaluate: compiledFn,
      };
    }
  }
}

export function compileEffectBlocks(
  blocks: readonly EffectBlock[],
  options?: CompileEffectOptions
): (team: TeamRuntimeContext) => number {
  const compiled = blocks
    .filter((b) => b.enabled !== false)
    .map((b) => compileEffectBlock(b, options));

  if (compiled.length === 0) return () => 0;
  if (compiled.length === 1) {
    const single = compiled[0]!;
    return (team) => single.evaluate(team);
  }
  return (team) => {
    let sum = 0;
    for (let i = 0; i < compiled.length; i++) {
      sum += compiled[i]!.evaluate(team);
    }
    return sum;
  };
}

function summarizeTrigger(trigger?: EffectTrigger): string {
  if (!trigger || trigger.kind === 'always') return '';
  switch (trigger.kind) {
    case 'uptime': {
      const sources = [
        `${trigger.source} (${trigger.durationSec}s)`,
        ...(trigger.additionalSources ?? []).map(
          (extra) => `${extra.source} (${extra.durationSec}s)`
        ),
      ].join(' + ');
      const stacksSuffix =
        trigger.stacks && trigger.stacks !== 1 ? ` x${trigger.stacks}` : '';
      return `${sources}${stacksSuffix}: `;
    }
    case 'stunWindow':
      return trigger.outsideWindow ? 'Outside/Inside Stun: ' : 'Stun Window: ';
    case 'squadThreshold':
      return `If ${trigger.metric} ${trigger.op} ${trigger.value}: `;
    case 'squadCountTable':
      return `By ${trigger.specialty} count: `;
  }
}

function summarizeFilter(filter?: EffectFilter): string {
  if (!filter) return '';
  const parts: string[] = [];
  if (filter.attributes?.length) parts.push(filter.attributes.join('/'));
  if (filter.specialties?.length) parts.push(filter.specialties.join('/'));
  if (filter.actions?.length) parts.push(filter.actions.join('/'));
  if (filter.tags?.length) parts.push(filter.tags.join('/'));
  if (filter.assistTypes?.length) parts.push(filter.assistTypes.join('/'));
  return parts.length > 0 ? ` (${parts.join(' · ')})` : '';
}

export function previewEffectBlock(
  block: EffectBlock,
  options?: CompileEffectOptions
): CompiledEffectPreview {
  if (block.enabled === false) {
    return {
      compiledFormula: '0',
      summary: block.label ? `[Disabled] ${block.label}` : 'Disabled effect',
      diagnostics: [],
    };
  }

  switch (block.type) {
    case 'flat': {
      const valid = Number.isFinite(block.value);
      return {
        compiledFormula: valid ? formatCalibratedNumber(block.value) : '0',
        summary:
          block.label ||
          `Flat strength ${block.value >= 0 ? '+' : ''}${block.value}`,
        diagnostics: valid
          ? []
          : [
              {
                severity: 'error',
                code: 'SYNTAX_ERROR',
                message: 'Flat value must be a finite number',
                start: 0,
                end: 0,
              },
            ],
      };
    }
    case 'elementMod': {
      const compiledFormula = buildElementModFormula(
        block.weak,
        block.resistant
      );
      const parts: string[] = [];
      if (block.weak.length > 0) parts.push(`Weak: ${block.weak.join(', ')}`);
      if (block.resistant.length > 0) {
        parts.push(`Resistant: ${block.resistant.join(', ')}`);
      }
      return {
        compiledFormula,
        summary: block.label || parts.join(' · ') || 'No elemental modifiers',
        diagnostics: [],
      };
    }
    case 'statEffect': {
      const compiledFormula = buildStatEffectFormula(block, options);
      const spec = STAT_CALIBRATIONS[block.stat];
      const sign = block.amount >= 0 ? '+' : '';
      const summary =
        block.label ||
        `${summarizeTrigger(block.trigger)}${spec.label} ${sign}${block.amount}${spec.unit}${summarizeFilter(block.filter)}`;
      return {
        compiledFormula,
        summary,
        diagnostics:
          compiledFormula === '0' ? [] : lintFormula(compiledFormula, 'team'),
      };
    }
    case 'formula': {
      const expr = block.expression ?? '';
      return {
        compiledFormula: expr || '0',
        summary: block.label || expr || 'Custom formula',
        diagnostics: lintFormula(expr, 'team'),
      };
    }
  }
}
