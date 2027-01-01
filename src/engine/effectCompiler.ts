import type {
  ActionDamageType,
  AssistType,
  Attribute,
  CompiledEffectPreview,
  EffectBlock,
  EffectFilter,
  EffectTrigger,
  EndgameStageSlot,
  ResistantDmgPct,
  Specialty,
  SquadThresholdMetric,
  StatEffectBlock,
  StatEffectKey,
  UptimeSource,
} from '@/types';
import {
  STAT_CALIBRATIONS,
  calibrateStatAmount,
  computeBossStunProfileDeltas,
  formatCalibratedNumber,
  resolveEngineConstant,
  type CalibrationOverrides,
} from './calibration';
import { compileFormula, lintFormula } from './expression';
import {
  attributeListToBitmask,
  type PerCharRuntimeContext,
  type TeamRuntimeContext,
} from './expression/evaluator';

export interface BossStunProfileOptions {
  stunDurationSec?: number;
  stunDmgMultPct?: number;
}

export interface CompileEffectOptions {
  selfCharacterName?: string;
  calibrationOverrides?: CalibrationOverrides;
  bossStunProfile?: BossStunProfileOptions;
}

function resolveFlatDazeWindowParams(bossStunProfile?: BossStunProfileOptions): {
  durRatio: number;
  multRatio: number;
} {
  const rawDur = bossStunProfile?.stunDurationSec;
  const dur =
    typeof rawDur === 'number' && Number.isFinite(rawDur) && rawDur > 0
      ? rawDur
      : 12;
  const rawMult = bossStunProfile?.stunDmgMultPct;
  const mult =
    typeof rawMult === 'number' && Number.isFinite(rawMult) ? rawMult : 150;
  return {
    durRatio: dur / 12,
    multRatio: Math.max(0, (mult / 100 - 1) / 0.5),
  };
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

const PER_CHAR_UPTIME_FN_MAP: Readonly<Partial<Record<UptimeSource, string>>> = {
  exSpecial: 'exSpecialBuffUptime',
  ultimate: 'ultimateBuffUptime',
};

type UptimeTrigger = Extract<EffectTrigger, { kind: 'uptime' }>;

function isPerAgentUptimeTrigger(
  trigger: EffectTrigger | undefined
): trigger is UptimeTrigger & { perAgent: true } {
  if (!trigger || trigger.kind !== 'uptime' || !trigger.perAgent) return false;
  if (!PER_CHAR_UPTIME_FN_MAP[trigger.source]) return false;
  if (
    trigger.additionalSources &&
    trigger.additionalSources.some((extra) => !PER_CHAR_UPTIME_FN_MAP[extra.source])
  ) {
    return false;
  }
  return true;
}

function buildPerCharUptimeExpr(trigger: UptimeTrigger): string {
  const fn = PER_CHAR_UPTIME_FN_MAP[trigger.source]!;
  const base = `${fn}(${formatCalibratedNumber(trigger.durationSec)})`;
  const combined =
    trigger.additionalSources && trigger.additionalSources.length > 0
      ? `Min(1, ${[
          base,
          ...trigger.additionalSources.map(
            (extra) =>
              `${PER_CHAR_UPTIME_FN_MAP[extra.source]!}(${formatCalibratedNumber(extra.durationSec)})`
          ),
        ].join(' + ')})`
      : base;
  if (trigger.stacks !== undefined && trigger.stacks !== 1) {
    return `(${combined} * ${formatCalibratedNumber(trigger.stacks)})`;
  }
  return combined;
}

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

function formatSignedFactor(val: number): string {
  const s = formatCalibratedNumber(val);
  return val < 0 && !s.startsWith('(') ? `(${s})` : s;
}

function resolveStunWindowDuration(
  trigger: Extract<EffectTrigger, { kind: 'stunWindow' }>
): number {
  if (trigger.outsideWindow) return 12;
  const dur = trigger.windowDurationSec;
  return typeof dur === 'number' && Number.isFinite(dur) && dur > 0 ? dur : 12;
}

function buildTriggerExpr(
  trigger: EffectTrigger | undefined,
  stat: StatEffectKey
): string | null {
  if (!trigger || trigger.kind === 'always') return null;

  switch (trigger.kind) {
    case 'uptime': {
      if (isPerAgentUptimeTrigger(trigger)) return null; // Emitted inside PerChar/MaxChar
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
      const recStr = trigger.includeRecoveryReductionBonus ? '0.11' : '0.1';
      const winDur = resolveStunWindowDuration(trigger);
      if (winDur !== 12) {
        return `(StunBuildup * ${formatCalibratedNumber(winDur / 12)} + StunExtension) * ${recStr}`;
      }
      return `StunUptime * ${recStr}`;
    }
    case 'squadThreshold': {
      const metricVar = THRESHOLD_METRIC_MAP[trigger.metric];
      return `(${metricVar} ${trigger.op} ${formatCalibratedNumber(trigger.value)})`;
    }
    case 'squadCountTable': {
      const arr = `[${trigger.values.map(formatCalibratedNumber).join(', ')}]`;
      return `${arr}[Num${trigger.specialty}]`;
    }
    case 'squadTag': {
      return `Tags.includes(${JSON.stringify(trigger.tag)})`;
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
  if (filter.characterNames && filter.characterNames.length > 0) {
    const checks = filter.characterNames.map(
      (n) => `name == ${JSON.stringify(n)}`
    );
    parts.push(checks.length === 1 ? `(${checks[0]!})` : `(${checks.join(' || ')})`);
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

function buildSingleStatEffectFormula(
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
  const perAgentUptimeExpr = isPerAgentUptimeTrigger(block.trigger)
    ? buildPerCharUptimeExpr(block.trigger)
    : null;
  const triggerExpr = buildTriggerExpr(block.trigger, block.stat);
  const filter = block.filter;
  const selfName =
    block.scope === 'self' ? options?.selfCharacterName : undefined;

  // Special Case 1: stunDmgMultPct
  if (block.stat === 'stunDmgMultPct') {
    const hasFilter =
      Boolean(perAgentUptimeExpr) ||
      Boolean(filter?.specialties?.length) ||
      Boolean(filter?.attributes?.length) ||
      Boolean(filter?.actions?.length) ||
      Boolean(filter?.tags?.length) ||
      Boolean(filter?.assistTypes?.length) ||
      Boolean(filter?.characterNames?.length);

    const trig = block.trigger;
    const isStunWin = trig?.kind === 'stunWindow';
    const outsideWindow = isStunWin && Boolean(trig.outsideWindow);
    const includeRecovery =
      isStunWin && Boolean(trig.includeRecoveryReductionBonus);
    const winDur = isStunWin ? resolveStunWindowDuration(trig) : 12;
    const hasCustomDuration = winDur !== 12 && !outsideWindow;

    if (block.scope === 'team' && !hasFilter) {
      const mult = includeRecovery && !outsideWindow ? calibrated * 1.1 : calibrated;
      if (hasCustomDuration) {
        const { buildupDelta, extDelta } = computeBossStunProfileDeltas(
          winDur,
          150 + mult * 100
        );
        const buildupStr = formatCalibratedNumber(buildupDelta);
        const extStr = formatCalibratedNumber(extDelta);
        let core = '0';
        if (buildupStr !== '0' && extStr !== '0') {
          core = `(StunBuildup * ${formatSignedFactor(buildupDelta)} + StunExtension * ${formatSignedFactor(extDelta)}) * 0.1 * (TotalDamageFocus + LacerationDamageBonusBenefit)`;
        } else if (buildupStr !== '0') {
          core = `StunBuildup * ${formatSignedFactor(buildupDelta)} * 0.1 * (TotalDamageFocus + LacerationDamageBonusBenefit)`;
        } else if (extStr !== '0') {
          core = `StunExtension * ${formatSignedFactor(extDelta)} * 0.1 * (TotalDamageFocus + LacerationDamageBonusBenefit)`;
        }
        return wrapWithTrigger(core, triggerExpr);
      }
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
    const isZeroBossWindow = hasCustomDuration && calibrated === 0;
    const recStr = includeRecovery ? '0.11' : '0.1';
    const zeroWindowBuildupDelta = (winDur / 12 - 1) * 0.5;
    const innerParts = [
      ...filterParts,
      ...(perAgentUptimeExpr ? [perAgentUptimeExpr] : []),
      `(${actionExpr})`,
      isZeroBossWindow ? '1' : calibratedStr,
    ];
    const stunMultPrefix = outsideWindow
      ? null
      : isZeroBossWindow
        ? `StunBuildup * ${formatSignedFactor(zeroWindowBuildupDelta)} * ${recStr}`
        : hasCustomDuration
          ? `(StunBuildup * ${formatCalibratedNumber(winDur / 12)} + StunExtension) * ${recStr}`
          : `StunUptime * ${recStr}`;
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

  // Special Case 3: flatDazePct (instant %-of-Max-Daze boss mechanic, scaled by boss stun window/mult + StunExtension)
  if (block.stat === 'flatDazePct') {
    const { durRatio, multRatio } = resolveFlatDazeWindowParams(
      options?.bossStunProfile
    );
    const effCal = calibrated * multRatio;
    if (effCal === 0) return '0';
    const durRatioStr = formatCalibratedNumber(durRatio);
    const effCalStr = formatCalibratedNumber(effCal);
    const winScaleExpr = `(${durRatioStr} + StunExtension * 0.5)`;
    const hasFilter =
      Boolean(perAgentUptimeExpr) ||
      Boolean(filter?.specialties?.length) ||
      Boolean(filter?.attributes?.length) ||
      Boolean(filter?.actions?.length) ||
      Boolean(filter?.tags?.length) ||
      Boolean(filter?.assistTypes?.length) ||
      Boolean(filter?.characterNames?.length);
    if (block.scope === 'team' && !hasFilter) {
      const core = `${winScaleExpr} * (TotalDamageFocus + LacerationDamageBonusBenefit) * ${effCalStr}`;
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
      ...(perAgentUptimeExpr ? [perAgentUptimeExpr] : []),
      `(${actionExpr})`,
      effCalStr,
    ];
    let core = `${wrapper}('${innerParts.join(' * ')}')`;
    if (block.scope === 'fieldTimeDistributed') {
      const ftParts = [...filterParts, `((${actionExpr}) > 0)`, 'Max(0, fieldTime)'];
      core = `${core} / ${buildFieldTimeDivisor(ftParts, true)}`;
    }
    const withWindow = `${winScaleExpr} * ${core}`;
    return wrapWithTrigger(withWindow, triggerExpr);
  }

  // Special Case 4: flatScore
  if (block.stat === 'flatScore') {
    const filterParts = buildPerCharFilterParts(filter, selfName);
    if (
      block.scope === 'team' &&
      !perAgentUptimeExpr &&
      filterParts.length === 0 &&
      !(filter?.actions && filter.actions.length > 0)
    ) {
      return wrapWithTrigger(calibratedStr, triggerExpr);
    }
    const wrapper = block.scope === 'bestMatchingAgent' ? 'MaxChar' : 'PerChar';
    const innerParts = [
      ...filterParts,
      ...(perAgentUptimeExpr ? [perAgentUptimeExpr] : []),
      calibratedStr,
    ];
    let core = `${wrapper}('${innerParts.join(' * ')}')`;
    if (block.scope === 'fieldTimeDistributed') {
      const ftParts = [...filterParts, 'Max(0, fieldTime)'];
      core = `${core} / ${buildFieldTimeDivisor(ftParts, false)}`;
    }
    return wrapWithTrigger(core, triggerExpr);
  }

  const spec = STAT_CALIBRATIONS[block.stat];
  const hasAgentOnlyFilter =
    Boolean(perAgentUptimeExpr) ||
    Boolean(filter?.specialties?.length) ||
    Boolean(filter?.tags?.length) ||
    Boolean(filter?.assistTypes?.length) ||
    Boolean(filter?.characterNames?.length);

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
  const innerParts: string[] = [
    ...filterParts,
    ...(perAgentUptimeExpr ? [perAgentUptimeExpr] : []),
  ];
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

export function buildStatEffectFormula(
  block: StatEffectBlock,
  options?: CompileEffectOptions
): string {
  if (block.enabled === false) return '0';
  if (!block.additionalBonuses || block.additionalBonuses.length === 0) {
    return buildSingleStatEffectFormula(block, options);
  }
  const baseBlock: StatEffectBlock = { ...block, additionalBonuses: undefined };
  const parts = [
    buildSingleStatEffectFormula(baseBlock, options),
    ...block.additionalBonuses.map((bonus) =>
      buildSingleStatEffectFormula(
        {
          ...baseBlock,
          stat: bonus.stat,
          amount: bonus.amount,
          scope: bonus.scope ?? block.scope,
          filter: bonus.filter !== undefined ? bonus.filter : block.filter,
        },
        options
      )
    ),
  ].filter((expr) => expr !== '0');
  if (parts.length === 0) return '0';
  return parts.length === 1 ? parts[0]! : parts.join(' + ');
}

export function buildElementModFormula(
  weak: readonly Attribute[],
  resistant: readonly Attribute[],
  resistantDmgPct: ResistantDmgPct | number = 20
): string {
  const parts: string[] = [];
  if (weak.length > 0) {
    parts.push(`Buff('${weak.map((a) => a.toLowerCase()).join(', ')}')`);
  }
  if (resistant.length > 0) {
    const resList = resistant.map((a) => a.toLowerCase()).join(', ');
    parts.push(
      resistantDmgPct !== 20
        ? `Nerf('${resList}', ${formatCalibratedNumber(resistantDmgPct)})`
        : `Nerf('${resList}')`
    );
  }
  return parts.length > 0 ? parts.join(' + ') : '0';
}

function makePerCharFieldGetter(
  key: string
): (p: PerCharRuntimeContext) => number {
  switch (key) {
    case 'atkBenefit':
      return (p) => Number(p.atkBenefit) || 0;
    case 'defBenefit':
      return (p) => Number(p.defBenefit) || 0;
    case 'hpBenefit':
      return (p) => Number(p.hpBenefit) || 0;
    case 'damageBonusBenefit':
      return (p) => Number(p.damageBonusBenefit) || 0;
    case 'critRateBenefit':
      return (p) => Number(p.critRateBenefit) || 0;
    case 'critDamageBenefit':
      return (p) => Number(p.critDamageBenefit) || 0;
    case 'defShredBenefit':
      return (p) => Number(p.defShredBenefit) || 0;
    case 'resShredBenefit':
      return (p) => Number(p.resShredBenefit) || 0;
    case 'sheerDamage':
      return (p) => Number(p.sheerDamage) || 0;
    case 'anomalyDamage':
      return (p) => Number(p.anomalyDamage) || 0;
    case 'anomalyBuildup':
      return (p) => Number(p.anomalyBuildup) || 0;
    case 'abloomDamage':
      return (p) => Number(p.abloomDamage) || 0;
    case 'damageFocus':
      return (p) => Number(p.damageFocus) || 0;
    case 'stunBuildup':
      return (p) => Number(p.stunBuildup) || 0;
    case 'ultimateFocus':
      return (p) => Number(p.ultimateFocus) || 0;
    case 'energyRegenBenefit':
      return (p) => Number(p.energyRegenBenefit) || 0;
    case 'lacerationDamageBonusBenefit':
      return (p) => Number(p.lacerationDamageBonusBenefit) || 0;
    case 'sharpDamageBonusBenefit':
      return (p) => Number(p.sharpDamageBonusBenefit) || 0;
    case 'basicAttack':
      return (p) => Number(p.basicAttack) || 0;
    case 'dashAttack':
      return (p) => Number(p.dashAttack) || 0;
    case 'dodgeCounter':
      return (p) => Number(p.dodgeCounter) || 0;
    case 'assistFollowup':
      return (p) => Number(p.assistFollowup) || 0;
    case 'specialAttack':
      return (p) => Number(p.specialAttack) || 0;
    case 'exSpecialAttack':
      return (p) => Number(p.exSpecialAttack) || 0;
    case 'chainAttack':
      return (p) => Number(p.chainAttack) || 0;
    case 'ultimate':
      return (p) => Number(p.ultimate) || 0;
    case 'support':
      return (p) => Number(p.support) || 0;
    case 'stun':
      return (p) => Number(p.stun) || 0;
    case 'attack':
      return (p) => Number(p.attack) || 0;
    case 'anomaly':
      return (p) => Number(p.anomaly) || 0;
    case 'defense':
      return (p) => Number(p.defense) || 0;
    case 'rupture':
      return (p) => Number(p.rupture) || 0;
    case 'armorer':
      return (p) => Number(p.armorer) || 0;
    case 'physical':
      return (p) => Number(p.physical) || 0;
    case 'fire':
      return (p) => Number(p.fire) || 0;
    case 'ice':
      return (p) => Number(p.ice) || 0;
    case 'electric':
      return (p) => Number(p.electric) || 0;
    case 'ether':
      return (p) => Number(p.ether) || 0;
    case 'wind':
      return (p) => Number(p.wind) || 0;
    case 'lumiflux':
      return (p) => Number(p.lumiflux) || 0;
    case 'defensiveAssist':
      return (p) => Number(p.defensiveAssist) || 0;
    case 'evasiveAssist':
      return (p) => Number(p.evasiveAssist) || 0;
    default:
      return (p) => Number((p as unknown as Record<string, unknown>)[key]) || 0;
  }
}

function makeTeamFieldGetter(key: string): (t: TeamRuntimeContext) => number {
  switch (key) {
    case 'AttackBenefit':
      return (t) => Number(t.AttackBenefit) || 0;
    case 'DefenseBenefit':
      return (t) => Number(t.DefenseBenefit) || 0;
    case 'HPBenefit':
      return (t) => Number(t.HPBenefit) || 0;
    case 'DamageBonusBenefit':
      return (t) => Number(t.DamageBonusBenefit) || 0;
    case 'CritRateBenefit':
      return (t) => Number(t.CritRateBenefit) || 0;
    case 'CritDamageBenefit':
      return (t) => Number(t.CritDamageBenefit) || 0;
    case 'DefenseShredBenefit':
      return (t) => Number(t.DefenseShredBenefit) || 0;
    case 'ResistanceShredBenefit':
      return (t) => Number(t.ResistanceShredBenefit) || 0;
    case 'SheerDamage':
      return (t) => Number(t.SheerDamage) || 0;
    case 'TotalAnomalyDamage':
      return (t) => Number(t.TotalAnomalyDamage) || 0;
    case 'TotalAnomalyBuildup':
      return (t) => Number(t.TotalAnomalyBuildup) || 0;
    case 'AbloomDamage':
      return (t) => Number(t.AbloomDamage) || 0;
    case 'StunDamageMultiplier':
      return (t) => Number(t.StunDamageMultiplier) || 0;
    case 'StunUptime':
      return (t) => Number(t.StunUptime) || 0;
    case 'StunBuildup':
      return (t) => Number(t.StunBuildup) || 0;
    case 'UltimateFocus':
      return (t) => Number(t.UltimateFocus) || 0;
    case 'EnergyRegenBenefit':
      return (t) => Number(t.EnergyRegenBenefit) || 0;
    case 'LacerationDamageBonusBenefit':
      return (t) => Number(t.LacerationDamageBonusBenefit) || 0;
    case 'SharpDamageBonusBenefit':
      return (t) => Number(t.SharpDamageBonusBenefit) || 0;
    case 'NumDefensiveAssist':
      return (t) => Number(t.NumDefensiveAssist) || 0;
    case 'NumEvasiveAssist':
      return (t) => Number(t.NumEvasiveAssist) || 0;
    case 'NumSupport':
      return (t) => Number(t.NumSupport) || 0;
    case 'NumStun':
      return (t) => Number(t.NumStun) || 0;
    case 'NumAttack':
      return (t) => Number(t.NumAttack) || 0;
    case 'NumAnomaly':
      return (t) => Number(t.NumAnomaly) || 0;
    case 'NumDefense':
      return (t) => Number(t.NumDefense) || 0;
    case 'NumRupture':
      return (t) => Number(t.NumRupture) || 0;
    case 'NumArmorer':
      return (t) => Number(t.NumArmorer) || 0;
    case 'NumPhysical':
      return (t) => Number(t.NumPhysical) || 0;
    case 'NumFire':
      return (t) => Number(t.NumFire) || 0;
    case 'NumIce':
      return (t) => Number(t.NumIce) || 0;
    case 'NumElectric':
      return (t) => Number(t.NumElectric) || 0;
    case 'NumEther':
      return (t) => Number(t.NumEther) || 0;
    case 'NumWind':
      return (t) => Number(t.NumWind) || 0;
    case 'NumLumiflux':
      return (t) => Number(t.NumLumiflux) || 0;
    case 'EtherVeilFocus':
      return (t) => Number(t.EtherVeilFocus) || 0;
    case 'HasAftershock':
      return (t) => (t.HasAftershock ? 1 : 0);
    case 'HasAttributeAnomaly':
      return (t) => (t.HasAttributeAnomaly ? 1 : 0);
    default:
      return (t) => Number((t as unknown as Record<string, unknown>)[key]) || 0;
  }
}

function makeTeamUptimeGetter(
  source: UptimeSource,
  durationSec: number
): (t: TeamRuntimeContext) => number {
  const dur = Number(formatCalibratedNumber(durationSec));
  switch (source) {
    case 'anomaly':
      return (t) => t.AnomalyBuffUptime(dur);
    case 'perAttributeAnomaly':
      return (t) => t.PerAttributeAnomalyBuffUptime(dur);
    case 'disorder':
      return (t) => t.DisorderBuffUptime(dur);
    case 'exSpecial':
      return (t) => t.EXSpecialBuffUptime(dur);
    case 'ultimate':
      return (t) => t.UltimateBuffUptime(dur);
    case 'stun':
      return (t) => t.StunBuffUptime(dur);
    case 'chain':
      return (t) => t.ChainBuffUptime(dur);
    case 'abloom':
      return (t) => t.AbloomBuffUptime(dur);
    case 'contamination':
      return (t) => t.ContaminationBuffUptime(dur);
  }
}

function tryCompileFastStatEffect(
  block: StatEffectBlock,
  compiledFormula: string,
  options?: CompileEffectOptions
): ((team: TeamRuntimeContext) => number) | null {
  if (block.stat === 'stunDmgMultPct') {
    return null;
  }

  const calVal = Number(
    formatCalibratedNumber(
      calibrateStatAmount(
        block.stat,
        block.amount,
        options?.calibrationOverrides
      )
    )
  );
  if (!Number.isFinite(calVal) || calVal === 0) {
    return () => 0;
  }

  let trigFn: ((team: TeamRuntimeContext) => number) | null = null;
  let perCharTrigFn: ((p: PerCharRuntimeContext) => number) | null = null;
  const trig = block.trigger;
  if (trig && trig.kind !== 'always') {
    if (trig.kind === 'uptime') {
      if (isPerAgentUptimeTrigger(trig)) {
        const makePerCharGetter = (
          source: UptimeSource,
          durationSec: number
        ): ((p: PerCharRuntimeContext) => number) => {
          const dur = Number(formatCalibratedNumber(durationSec));
          return source === 'exSpecial'
            ? (p) => p.exSpecialBuffUptime(dur)
            : (p) => p.ultimateBuffUptime(dur);
        };
        const baseFn = makePerCharGetter(trig.source, trig.durationSec);
        const extraFns =
          trig.additionalSources && trig.additionalSources.length > 0
            ? trig.additionalSources.map((s) =>
                makePerCharGetter(s.source, s.durationSec)
              )
            : null;
        const hasStacks = trig.stacks !== undefined && trig.stacks !== 1;
        const stacks = hasStacks
          ? Number(formatCalibratedNumber(trig.stacks!))
          : 1;
        if (!extraFns) {
          perCharTrigFn = hasStacks
            ? (p) => baseFn(p) * stacks
            : (p) => baseFn(p);
        } else {
          perCharTrigFn = (p) => {
            let u = baseFn(p);
            for (let i = 0; i < extraFns.length; i++) {
              u += extraFns[i]!(p);
            }
            const clamped = u < 1 ? u : 1;
            return hasStacks ? clamped * stacks : clamped;
          };
        }
      } else {
        const baseFn = makeTeamUptimeGetter(trig.source, trig.durationSec);
        const extraFns =
          trig.additionalSources && trig.additionalSources.length > 0
            ? trig.additionalSources.map((s) =>
                makeTeamUptimeGetter(s.source, s.durationSec)
              )
            : null;
        const hasStacks = trig.stacks !== undefined && trig.stacks !== 1;
        const stacks = hasStacks
          ? Number(formatCalibratedNumber(trig.stacks!))
          : 1;
        if (!extraFns) {
          trigFn = hasStacks
            ? (team) => baseFn(team) * stacks
            : (team) => baseFn(team);
        } else {
          trigFn = (team) => {
            let u = baseFn(team);
            for (let i = 0; i < extraFns.length; i++) {
              u += extraFns[i]!(team);
            }
            const clamped = u < 1 ? u : 1;
            return hasStacks ? clamped * stacks : clamped;
          };
        }
      }
    } else if (trig.kind === 'stunWindow') {
      const recMult = trig.includeRecoveryReductionBonus ? 0.11 : 0.1;
      const winDur = resolveStunWindowDuration(trig);
      if (winDur !== 12) {
        const durRatio = Number(formatCalibratedNumber(winDur / 12));
        trigFn = (team) =>
          ((Number(team.StunBuildup) || 0) * durRatio +
            (Number(team.StunExtension) || 0)) *
          recMult;
      } else {
        trigFn = (team) => (Number(team.StunUptime) || 0) * recMult;
      }
    } else if (trig.kind === 'squadThreshold') {
      const metricVar = THRESHOLD_METRIC_MAP[trig.metric];
      if (!metricVar) return null;
      const getMetric = makeTeamFieldGetter(metricVar);
      const threshVal = Number(formatCalibratedNumber(trig.value));
      const op: string = trig.op;
      if (op === '>=') {
        trigFn = (team) => (getMetric(team) >= threshVal ? 1 : 0);
      } else if (op === '>') {
        trigFn = (team) => (getMetric(team) > threshVal ? 1 : 0);
      } else if (op === '<=') {
        trigFn = (team) => (getMetric(team) <= threshVal ? 1 : 0);
      } else if (op === '<') {
        trigFn = (team) => (getMetric(team) < threshVal ? 1 : 0);
      } else if (op === '==') {
        trigFn = (team) => (getMetric(team) === threshVal ? 1 : 0);
      } else {
        return null;
      }
    } else if (trig.kind === 'squadCountTable') {
      const getCount = makeTeamFieldGetter(`Num${trig.specialty}`);
      const table = trig.values.map((v) => Number(formatCalibratedNumber(v)));
      trigFn = (team) => {
        const idx = getCount(team);
        return idx >= 0 && idx < table.length ? (table[idx] ?? 0) : 0;
      };
    } else if (trig.kind === 'squadTag') {
      const needle = trig.tag;
      trigFn = (team) => (team.Tags.includes(needle) ? 1 : 0);
    } else {
      return null;
    }
  }

  if (block.stat === 'stunRecoveryReductionPct') {
    if (perCharTrigFn) return null;
    return (team) => {
      const t = trigFn ? trigFn(team) : 1;
      if (t === 0) return 0;
      const v = t * (Number(team.StunUptime) || 0) * calVal;
      return Number.isFinite(v) ? v : 0;
    };
  }

  const filter = block.filter;
  const hasActions = Boolean(filter?.actions?.length);
  const hasFilter =
    Boolean(perCharTrigFn) ||
    Boolean(filter?.specialties?.length) ||
    Boolean(filter?.attributes?.length) ||
    hasActions ||
    Boolean(filter?.tags?.length) ||
    Boolean(filter?.assistTypes?.length) ||
    Boolean(filter?.characterNames?.length);

  if (block.stat === 'flatScore') {
    if (block.scope === 'team' && !hasFilter) {
      return trigFn
        ? (team) => {
            const v = trigFn(team) * calVal;
            return Number.isFinite(v) ? v : 0;
          }
        : () => calVal;
    }
    if (
      !(
        block.scope === 'perMatchingAgent' ||
        block.scope === 'bestMatchingAgent' ||
        block.scope === 'fieldTimeDistributed' ||
        block.scope === 'self' ||
        Boolean(perCharTrigFn)
      ) ||
      hasActions
    ) {
      return null;
    }
  }

  let dazeDurRatioVal = 1;
  let dazeEffCalVal = calVal;
  if (block.stat === 'flatDazePct') {
    const { durRatio, multRatio } = resolveFlatDazeWindowParams(
      options?.bossStunProfile
    );
    dazeDurRatioVal = Number(formatCalibratedNumber(durRatio));
    dazeEffCalVal = Number(formatCalibratedNumber(calVal * multRatio));
    if (!Number.isFinite(dazeEffCalVal) || dazeEffCalVal === 0) {
      return () => 0;
    }
    if (block.scope === 'team' && !hasFilter) {
      return (team) => {
        const t = trigFn ? trigFn(team) : 1;
        if (t === 0) return 0;
        const winScale =
          dazeDurRatioVal + (Number(team.StunExtension) || 0) * 0.5;
        const v =
          t *
          winScale *
          ((Number(team.TotalDamageFocus) || 0) +
            (Number(team.LacerationDamageBonusBenefit) || 0)) *
          dazeEffCalVal;
        return Number.isFinite(v) ? v : 0;
      };
    }
    if (
      !(
        block.scope === 'perMatchingAgent' ||
        block.scope === 'bestMatchingAgent' ||
        block.scope === 'fieldTimeDistributed' ||
        block.scope === 'self' ||
        Boolean(perCharTrigFn)
      )
    ) {
      return null;
    }
  }

  const spec = STAT_CALIBRATIONS[block.stat];
  if (!spec) return null;

  if (block.scope === 'team' && !hasFilter && spec.teamVar) {
    const getTeamVal = makeTeamFieldGetter(spec.teamVar);
    return (team) => {
      const t = trigFn ? trigFn(team) : 1;
      if (t === 0) return 0;
      const v = t * getTeamVal(team) * calVal;
      return Number.isFinite(v) ? v : 0;
    };
  }

  if (
    (block.scope === 'perMatchingAgent' ||
      block.scope === 'bestMatchingAgent' ||
      block.scope === 'fieldTimeDistributed' ||
      block.scope === 'self' ||
      Boolean(perCharTrigFn)) &&
    (block.stat === 'flatScore' || spec.perCharVar)
  ) {
    const isFlatPerChar = block.stat === 'flatScore';
    const isFlatDazePerChar = block.stat === 'flatDazePct';
    const activeCalVal = isFlatDazePerChar ? dazeEffCalVal : calVal;
    const getPerChar = isFlatDazePerChar
      ? (p: PerCharRuntimeContext) =>
          (Number(p.damageFocus) || 0) +
          (Number(p.lacerationDamageBonusBenefit) || 0)
      : spec.perCharVar
        ? makePerCharFieldGetter(spec.perCharVar)
        : null;
    const actionGetters = hasActions
      ? filter!.actions!.map((a) =>
          makePerCharFieldGetter(ACTION_CHAR_VAR_MAP[a])
        )
      : null;
    const isActionDirectOnly =
      block.stat === 'dmgBonusPct' || isFlatDazePerChar;
    const readCoreVal = isFlatPerChar
      ? () => 1
      : actionGetters
        ? actionGetters.length === 1
          ? isActionDirectOnly
            ? (p: PerCharRuntimeContext) => actionGetters[0]!(p)
            : (p: PerCharRuntimeContext) => actionGetters[0]!(p) * getPerChar!(p)
          : isActionDirectOnly
            ? (p: PerCharRuntimeContext) => {
                let s = 0;
                for (let i = 0; i < actionGetters.length; i++) {
                  s += actionGetters[i]!(p);
                }
                return s;
              }
            : (p: PerCharRuntimeContext) => {
                let s = 0;
                for (let i = 0; i < actionGetters.length; i++) {
                  s += actionGetters[i]!(p);
                }
                return s * getPerChar!(p);
              }
        : getPerChar!;

    const selfName =
      block.scope === 'self' ? options?.selfCharacterName : undefined;
    const specGetters = filter?.specialties?.length
      ? filter.specialties.map((s) => makePerCharFieldGetter(SPECIALTY_CHAR_FLAG[s]))
      : null;
    const attrGetters = filter?.attributes?.length
      ? filter.attributes.map((a) => makePerCharFieldGetter(ATTRIBUTE_CHAR_FLAG[a]))
      : null;
    const assistGetters = filter?.assistTypes?.length
      ? filter.assistTypes.map((a) => makePerCharFieldGetter(ASSIST_CHAR_FLAG[a]))
      : null;
    const tagNeedles = filter?.tags?.length ? filter.tags.slice() : null;
    const nameSet = filter?.characterNames?.length
      ? new Set(filter.characterNames)
      : null;

    const matchChar = (p: PerCharRuntimeContext): number => {
      if (selfName && p.name !== selfName) return 0;
      if (nameSet && !nameSet.has(p.name)) return 0;
      let mult = 1;
      if (specGetters) {
        let sSum = 0;
        if (specGetters.length === 1) {
          sSum = specGetters[0]!(p);
        } else {
          for (let i = 0; i < specGetters.length; i++) {
            sSum += specGetters[i]!(p);
          }
        }
        if (sSum === 0) return 0;
        mult *= sSum;
      }
      if (attrGetters) {
        let aSum = 0;
        if (attrGetters.length === 1) {
          aSum = attrGetters[0]!(p);
        } else {
          for (let i = 0; i < attrGetters.length; i++) {
            aSum += attrGetters[i]!(p);
          }
        }
        if (aSum === 0) return 0;
        mult *= aSum;
      }
      if (assistGetters) {
        let ok = false;
        for (let i = 0; i < assistGetters.length; i++) {
          if (assistGetters[i]!(p) !== 0) {
            ok = true;
            break;
          }
        }
        if (!ok) return 0;
      }
      if (tagNeedles) {
        let ok = false;
        const pTags = p.tags;
        for (let i = 0; i < tagNeedles.length; i++) {
          if (pTags.includes(tagNeedles[i]!)) {
            ok = true;
            break;
          }
        }
        if (!ok) return 0;
      }
      return mult;
    };

    const isBest = block.scope === 'bestMatchingAgent';
    const isFtd = block.scope === 'fieldTimeDistributed';
    const crowdedByDamage = !isFlatPerChar && spec.crowdedByDamage;
    let fallback: ((t: TeamRuntimeContext) => number) | null = null;

    return (team) => {
      const ti = team as unknown as {
        p1?: PerCharRuntimeContext;
        p2?: PerCharRuntimeContext;
        p3?: PerCharRuntimeContext;
        DamageCrowdingFactor?: number;
        StunExtension?: number;
      };
      if (!ti.p1 || !ti.p2 || !ti.p3) {
        if (!fallback) fallback = compileFormula(compiledFormula, 'team');
        return fallback(team);
      }
      const t = trigFn ? trigFn(team) : 1;
      if (t === 0) return 0;
      const m1 = matchChar(ti.p1);
      const m2 = matchChar(ti.p2);
      const m3 = matchChar(ti.p3);
      const r1 = m1 === 0 ? 0 : readCoreVal(ti.p1);
      const r2 = m2 === 0 ? 0 : readCoreVal(ti.p2);
      const r3 = m3 === 0 ? 0 : readCoreVal(ti.p3);
      const u1 = perCharTrigFn && m1 !== 0 ? perCharTrigFn(ti.p1) : 1;
      const u2 = perCharTrigFn && m2 !== 0 ? perCharTrigFn(ti.p2) : 1;
      const u3 = perCharTrigFn && m3 !== 0 ? perCharTrigFn(ti.p3) : 1;
      const s1 = m1 * u1 * r1 * activeCalVal;
      const s2 = m2 * u2 * r2 * activeCalVal;
      const s3 = m3 * u3 * r3 * activeCalVal;

      let core: number;
      if (isBest) {
        core = Math.max(s1, s2, s3);
      } else {
        const sum = s1 + s2 + s3;
        if (isFtd) {
          if (sum === 0) return 0;
          const ftSum =
            (m1 !== 0 && (isFlatPerChar || r1 > 0)
              ? m1 * Math.max(0, ti.p1.fieldTime)
              : 0) +
            (m2 !== 0 && (isFlatPerChar || r2 > 0)
              ? m2 * Math.max(0, ti.p2.fieldTime)
              : 0) +
            (m3 !== 0 && (isFlatPerChar || r3 > 0)
              ? m3 * Math.max(0, ti.p3.fieldTime)
              : 0);
          const ftRatio = Math.max(2, ftSum) / 2;
          const div = crowdedByDamage
            ? Math.max(1, ftRatio * (ti.DamageCrowdingFactor ?? 1))
            : ftRatio;
          core = sum / div;
        } else {
          core = sum;
        }
      }
      const winScale = isFlatDazePerChar
        ? dazeDurRatioVal + (Number(ti.StunExtension) || 0) * 0.5
        : 1;
      const res = t * winScale * core;
      return Number.isFinite(res) ? res : 0;
    };
  }

  return null;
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
      const resDmgPct = block.resistantDmgPct ?? 20;
      const compiledFormula = buildElementModFormula(
        block.weak,
        block.resistant,
        resDmgPct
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
              ? team.evalNerfMask(resMask, resDmgPct)
              : team.Nerf(resStr, resDmgPct)
            : 0),
      };
    }
    case 'statEffect': {
      const compiledFormula = buildStatEffectFormula(block, options);
      if (!block.additionalBonuses || block.additionalBonuses.length === 0) {
        const compiledFn =
          tryCompileFastStatEffect(block, compiledFormula, options) ??
          compileFormula(compiledFormula, 'team');
        return {
          compiledFormula,
          evaluate: compiledFn,
        };
      }
      const baseBlock: StatEffectBlock = {
        ...block,
        additionalBonuses: undefined,
      };
      const subBlocks: StatEffectBlock[] = [
        baseBlock,
        ...block.additionalBonuses.map((bonus) => ({
          ...baseBlock,
          stat: bonus.stat,
          amount: bonus.amount,
          scope: bonus.scope ?? block.scope,
          filter: bonus.filter !== undefined ? bonus.filter : block.filter,
        })),
      ];
      const fns = subBlocks.map((sub) => {
        const subFormula = buildSingleStatEffectFormula(sub, options);
        return (
          tryCompileFastStatEffect(sub, subFormula, options) ??
          compileFormula(subFormula, 'team')
        );
      });
      return {
        compiledFormula,
        evaluate: (team) => {
          let sum = 0;
          for (let i = 0; i < fns.length; i++) {
            sum += fns[i]!(team);
          }
          return sum;
        },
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

export function buildBossStunProfileFormula(
  stunDurationSec = 12,
  stunDmgMultPct = 150,
  dazeBarPct = 100
): string {
  const dur =
    typeof stunDurationSec === 'number' &&
    Number.isFinite(stunDurationSec) &&
    stunDurationSec > 0
      ? stunDurationSec
      : 12;
  const mult =
    typeof stunDmgMultPct === 'number' && Number.isFinite(stunDmgMultPct)
      ? stunDmgMultPct
      : 150;
  const daze =
    typeof dazeBarPct === 'number' && Number.isFinite(dazeBarPct) && dazeBarPct > 0
      ? dazeBarPct
      : 100;
  if (dur === 12 && mult === 150 && daze === 100) return '0';
  if (dur === 12 && daze === 100) {
    return `StunDamageMultiplier(${formatCalibratedNumber((mult - 150) / 100)})`;
  }
  const { buildupDelta, extDelta } = computeBossStunProfileDeltas(
    dur,
    mult,
    daze
  );
  const buildupStr = formatCalibratedNumber(buildupDelta);
  const extStr = formatCalibratedNumber(extDelta);
  if (buildupStr === '0' && extStr === '0') return '0';
  if (extStr === '0') {
    return `StunBuildup * ${formatSignedFactor(buildupDelta)} * 0.1 * (TotalDamageFocus + LacerationDamageBonusBenefit)`;
  }
  if (buildupStr === '0') {
    return `StunExtension * ${formatSignedFactor(extDelta)} * 0.1 * (TotalDamageFocus + LacerationDamageBonusBenefit)`;
  }
  return `(StunBuildup * ${formatSignedFactor(buildupDelta)} + StunExtension * ${formatSignedFactor(extDelta)}) * 0.1 * (TotalDamageFocus + LacerationDamageBonusBenefit)`;
}

export function compileEndgameStageSlotEvaluator(
  slot: EndgameStageSlot,
  options?: CompileEffectOptions
): ((team: TeamRuntimeContext) => number) | null {
  const weakStr = slot.weak.map((a) => a.toLowerCase()).join(', ');
  const resStr = slot.resistant.map((a) => a.toLowerCase()).join(', ');
  const weakMask = weakStr ? attributeListToBitmask(weakStr) : 0;
  const resMask = resStr ? attributeListToBitmask(resStr) : 0;
  const resDmgPct = slot.resistantDmgPct === 40 ? 40 : 20;

  const stunDur =
    typeof slot.stunDurationSec === 'number' &&
    Number.isFinite(slot.stunDurationSec) &&
    slot.stunDurationSec > 0
      ? slot.stunDurationSec
      : 12;
  const stunMult =
    typeof slot.stunDmgMultPct === 'number' &&
    Number.isFinite(slot.stunDmgMultPct)
      ? slot.stunDmgMultPct
      : 150;
  const dazeBarPct =
    typeof slot.dazeBarPct === 'number' &&
    Number.isFinite(slot.dazeBarPct) &&
    slot.dazeBarPct > 0
      ? slot.dazeBarPct
      : 100;
  const { buildupDelta, extDelta } = computeBossStunProfileDeltas(
    stunDur,
    stunMult,
    dazeBarPct
  );
  const hasCustomStunProfile =
    Math.abs(buildupDelta) > 1e-12 || Math.abs(extDelta) > 1e-12;
  const defaultStunWinFactor = hasCustomStunProfile
    ? resolveEngineConstant('stunWindowFactor')
    : 0;

  const hasActiveEffects = slot.effects.some((e) => e.enabled !== false);
  const effectsFn = hasActiveEffects
    ? compileEffectBlocks(slot.effects, {
        ...options,
        bossStunProfile: { stunDurationSec: stunDur, stunDmgMultPct: stunMult },
      })
    : null;

  if (
    weakMask === 0 &&
    resMask === 0 &&
    !hasCustomStunProfile &&
    effectsFn === null
  ) {
    return null;
  }

  return (team) => {
    let sum = 0;
    if (weakMask !== 0) {
      sum += team.evalBuffMask
        ? team.evalBuffMask(weakMask)
        : team.Buff(weakStr);
    }
    if (resMask !== 0) {
      sum += team.evalNerfMask
        ? team.evalNerfMask(resMask, resDmgPct)
        : team.Nerf(resStr, resDmgPct);
    }
    if (hasCustomStunProfile) {
      const wf =
        typeof team.stunWindowFactor === 'number'
          ? team.stunWindowFactor
          : defaultStunWinFactor;
      sum +=
        ((Number(team.StunBuildup) || 0) * buildupDelta +
          (Number(team.StunExtension) || 0) * extDelta) *
        wf *
        ((Number(team.TotalDamageFocus) || 0) +
          (Number(team.LacerationDamageBonusBenefit) || 0));
    }
    if (effectsFn !== null) {
      sum += effectsFn(team);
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
      const perAgentSuffix = trigger.perAgent ? ' [per-agent]' : '';
      return `${sources}${stacksSuffix}${perAgentSuffix}: `;
    }
    case 'stunWindow': {
      if (trigger.outsideWindow) return 'Outside/Inside Stun: ';
      const winDur = resolveStunWindowDuration(trigger);
      return winDur !== 12 ? `Stun Window (${winDur}s): ` : 'Stun Window: ';
    }
    case 'squadThreshold':
      return `If ${trigger.metric} ${trigger.op} ${trigger.value}: `;
    case 'squadCountTable':
      return `By ${trigger.specialty} count: `;
    case 'squadTag':
      return `If Tags includes "${trigger.tag}": `;
  }
}

function summarizeFilter(filter?: EffectFilter): string {
  if (!filter) return '';
  const parts: string[] = [];
  if (filter.characterNames?.length) parts.push(filter.characterNames.join('/'));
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
      const resDmgPct = block.resistantDmgPct ?? 20;
      const compiledFormula = buildElementModFormula(
        block.weak,
        block.resistant,
        resDmgPct
      );
      const parts: string[] = [];
      if (block.weak.length > 0) parts.push(`Weak: ${block.weak.join(', ')}`);
      if (block.resistant.length > 0) {
        const resSuffix = resDmgPct === 40 ? ' (40% DMG)' : '';
        parts.push(`Resistant${resSuffix}: ${block.resistant.join(', ')}`);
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
      const extraSummaries = (block.additionalBonuses ?? []).map((b) => {
        const bSpec = STAT_CALIBRATIONS[b.stat];
        const bSign = b.amount >= 0 ? '+' : '';
        const bScope =
          b.scope && b.scope !== block.scope ? ` [${b.scope}]` : '';
        const bFilter =
          b.filter !== undefined ? summarizeFilter(b.filter) : '';
        return `${bSpec.label} ${bSign}${b.amount}${bSpec.unit}${bScope}${bFilter}`;
      });
      const statsText = [
        `${spec.label} ${sign}${block.amount}${spec.unit}`,
        ...extraSummaries,
      ].join(', ');
      const summary =
        block.label ||
        `${summarizeTrigger(block.trigger)}${statsText}${summarizeFilter(block.filter)}`;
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
