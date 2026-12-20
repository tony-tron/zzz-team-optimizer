import type { FormulaScope } from '@/types';
import type { AstNode } from './ast';
import { parseFormula } from './parser';

export interface PerCharRuntimeContext {
  readonly _cid: number;
  readonly _cloned?: boolean;
  readonly name: string;
  readonly specialty: string;
  readonly support: number;
  readonly stun: number;
  readonly attack: number;
  readonly anomaly: number;
  readonly defense: number;
  readonly rupture: number;
  readonly armorer: number;

  readonly attribute: string;
  readonly physical: number;
  readonly ether: number;
  readonly fire: number;
  readonly ice: number;
  readonly electric: number;
  readonly wind: number;
  readonly lumiflux: number;

  readonly defensiveAssist: number;
  readonly evasiveAssist: number;
  readonly tags: string;

  readonly fieldTime: number;
  readonly stunBuildup: number;
  readonly stunExtension: number;

  readonly anomalyBuildup: number;
  readonly physicalAnomalyBuildup: number;
  readonly honedEdgeAnomalyBuildup: number;
  readonly etherAnomalyBuildup: number;
  readonly auricInkAnomalyBuildup: number;
  readonly fireAnomalyBuildup: number;
  readonly iceAnomalyBuildup: number;
  readonly frostAnomalyBuildup: number;
  readonly electricAnomalyBuildup: number;
  readonly windAnomalyBuildup: number;
  readonly lumifluxAnomalyBuildup: number;

  readonly damageFocus: number;
  readonly offFieldDamage: number;
  readonly onFieldDamage: number;
  readonly physicalDamage: number;
  readonly etherDamage: number;
  readonly fireDamage: number;
  readonly iceDamage: number;
  readonly electricDamage: number;
  readonly windDamage: number;
  readonly lumifluxDamage: number;
  readonly sheerDamage: number;
  readonly basicAttack: number;
  readonly dashAttack: number;
  readonly dodgeCounter: number;
  readonly assistFollowup: number;
  readonly specialAttack: number;
  readonly exSpecialAttack: number;
  readonly chainAttack: number;
  readonly ultimate: number;

  readonly anomalyDamage: number;
  readonly physicalAnomalyDamage: number;
  readonly etherAnomalyDamage: number;
  readonly fireAnomalyDamage: number;
  readonly iceAnomalyDamage: number;
  readonly electricAnomalyDamage: number;
  readonly windAnomalyDamage: number;
  readonly lumifluxAnomalyDamage: number;

  readonly shieldFocus: number;
  readonly healingFocus: number;
  readonly quickAssistFocus: number;
  readonly chainFocus: number;
  readonly chainEnablement: number;
  readonly aftershockFocus: number;
  readonly aftershockDamage: number;
  readonly exSpecialFocus: number;
  readonly energyRegenBenefit: number;
  readonly sharpnessRegenBenefit: number;
  readonly ultimateFocus: number;
  readonly ultimateEnablement: number;

  readonly hpBenefit: number;
  readonly atkBenefit: number;
  readonly defBenefit: number;
  readonly resShredBenefit: number;
  readonly defShredBenefit: number;
  readonly damageBonusBenefit: number;
  readonly lacerationDamageBonusBenefit: number;
  readonly sharpDamageBonusBenefit: number;
  readonly impactBenefit: number;
  readonly critRateBenefit: number;
  readonly critDamageBenefit: number;
  readonly critRateFocus: number;
  readonly etherVeilFocus: number;
  readonly abloomFocus: number;
  readonly abloomDamage: number;
  readonly teamSheerForce: number;
  readonly gashBuildup: number;

  exSpecialBuffUptime(uptimeSeconds: number): number;
  ultimateBuffUptime(uptimeSeconds: number): number;
}

export interface TeamRuntimeContext {
  readonly NumSupport: number;
  readonly NumStun: number;
  readonly NumAttack: number;
  readonly NumAnomaly: number;
  readonly NumDefense: number;
  readonly NumRupture: number;
  readonly NumArmorer: number;

  readonly NumPhysical: number;
  readonly NumEther: number;
  readonly NumFire: number;
  readonly NumIce: number;
  readonly NumElectric: number;
  readonly NumWind: number;
  readonly NumLumiflux: number;

  readonly NumDefensiveAssist: number;
  readonly NumEvasiveAssist: number;
  readonly Tags: string;
  readonly FieldTime: number;
  readonly StunBuildup: number;
  readonly StunExtension: number;
  readonly StunUptime: number;
  readonly DamageCrowdingFactor: number;

  readonly TotalAnomalyBuildup: number;
  readonly PhysicalAnomalyBuildup: number;
  readonly HonedEdgeAnomalyBuildup: number;
  readonly EtherAnomalyBuildup: number;
  readonly AuricInkAnomalyBuildup: number;
  readonly FireAnomalyBuildup: number;
  readonly IceAnomalyBuildup: number;
  readonly FrostAnomalyBuildup: number;
  readonly ElectricAnomalyBuildup: number;
  readonly WindAnomalyBuildup: number;
  readonly LumifluxAnomalyBuildup: number;

  readonly OffFieldDamage: number;
  readonly OnFieldDamage: number;
  readonly TotalDamageFocus: number;
  readonly PhysicalDamage: number;
  readonly EtherDamage: number;
  readonly FireDamage: number;
  readonly IceDamage: number;
  readonly ElectricDamage: number;
  readonly WindDamage: number;
  readonly LumifluxDamage: number;
  readonly SheerDamage: number;
  readonly BasicAttackDamage: number;
  readonly DashAttackDamage: number;
  readonly DodgeCounterDamage: number;
  readonly AssistFollowupDamage: number;
  readonly SpecialAttackDamage: number;
  readonly EXSpecialAttackDamage: number;
  readonly ChainDamage: number;
  readonly UltimateDamage: number;

  readonly TotalAnomalyDamage: number;
  readonly PhysicalAnomalyDamage: number;
  readonly EtherAnomalyDamage: number;
  readonly FireAnomalyDamage: number;
  readonly IceAnomalyDamage: number;
  readonly ElectricAnomalyDamage: number;
  readonly WindAnomalyDamage: number;
  readonly LumifluxAnomalyDamage: number;
  readonly TotalAnomaly: number;
  readonly HasAttributeAnomaly: boolean;
  readonly VortexFocus: number;
  readonly DisorderFocus: number;

  readonly PhysicalContamination: number;
  readonly EtherContamination: number;
  readonly FireContamination: number;
  readonly IceContamination: number;
  readonly ElectricContamination: number;
  readonly LumifluxContamination: number;
  readonly ContaminationDamageBonus: number;
  readonly ContaminationAnomalyBuildup: number;

  readonly ShieldFocus: number;
  readonly HealingFocus: number;
  readonly QuickAssistFocus: number;
  readonly ForwardAssistFocus: number;
  readonly BackwardAssistFocus: number;
  readonly ChainFocus: number;
  readonly ChainEnablement: number;
  readonly AftershockFocus: number;
  readonly EXSpecialFocus: number;
  readonly EnergyRegenBenefit: number;
  readonly SharpnessRegenBenefit: number;
  readonly HasAftershock: boolean;
  readonly AftershockDamage: number;
  readonly AbloomFocus: number;
  readonly AbloomDamage: number;
  readonly TeamSheerForce: number;
  readonly UltimateFocus: number;
  readonly UltimateEnablement: number;

  readonly HPBenefit: number;
  readonly AttackBenefit: number;
  readonly DefenseBenefit: number;
  readonly ResistanceShredBenefit: number;
  readonly DefenseShredBenefit: number;
  readonly DamageBonusBenefit: number;
  readonly LacerationDamageBonusBenefit: number;
  readonly SharpDamageBonusBenefit: number;
  readonly ImpactBenefit: number;
  readonly CritRateBenefit: number;
  readonly CritDamageBenefit: number;
  readonly CritRateFocus: number;
  readonly EtherVeilFocus: number;
  readonly GashBuildup: number;

  AnomalyBuffUptime(uptimeSeconds: number): number;
  PerAttributeAnomalyBuffUptime(uptimeSeconds: number): number;
  DisorderBuffUptime(uptimeSeconds: number): number;
  EXSpecialBuffUptime(uptimeSeconds: number): number;
  UltimateBuffUptime(uptimeSeconds: number): number;
  StunBuffUptime(uptimeSeconds: number): number;
  ChainBuffUptime(uptimeSeconds: number): number;
  StunDamageMultiplier(multiplier: number): number;
  StunDamageMultiplierOutsideWindow(multiplier: number): number;
  AbloomBuffUptime(uptimeSeconds: number): number;
  ContaminationBuffUptime(uptimeSeconds: number): number;
  PerChar(calcExpression: string): number;
  MaxChar(calcExpression: string): number;
  Buff(attributes: string): number;
  Nerf(attributes: string, resistantDmgPct?: number): number;
  evalPerCharCompiled?(
    expr: string,
    fn: CompiledFormula<PerCharRuntimeContext>
  ): number;
  evalMaxCharCompiled?(
    expr: string,
    fn: CompiledFormula<PerCharRuntimeContext>
  ): number;
  evalBuffMask?(attrMask: number): number;
  evalNerfMask?(attrMask: number, resistantDmgPct?: number): number;
  evalBossStunProfile?(
    stunDurationSec: number,
    stunDmgMultPct: number,
    dazeBarPct?: number
  ): number;
  readonly stunWindowFactor?: number;
}

export type EvalContext = TeamRuntimeContext | PerCharRuntimeContext;
type NodeEvaluator<C extends EvalContext> = (ctx: C) => unknown;
export type CompiledFormula<C extends EvalContext = TeamRuntimeContext> = (
  ctx: C
) => number;

export function attributeStringToBit(attrLower: string): number {
  switch (attrLower) {
    case 'physical':
      return 1;
    case 'ether':
      return 2;
    case 'fire':
      return 4;
    case 'ice':
      return 8;
    case 'electric':
      return 16;
    case 'wind':
      return 32;
    case 'lumiflux':
      return 64;
    default:
      return 0;
  }
}

export function attributeListToBitmask(attributes: string): number {
  const lower = String(attributes).toLowerCase();
  let mask = 0;
  if (lower.includes('physical')) mask |= 1;
  if (lower.includes('ether')) mask |= 2;
  if (lower.includes('fire')) mask |= 4;
  if (lower.includes('ice')) mask |= 8;
  if (lower.includes('electric')) mask |= 16;
  if (lower.includes('wind')) mask |= 32;
  if (lower.includes('lumiflux')) mask |= 64;
  return mask;
}

export function toJsNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value === null || value === undefined) return 0;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return 0;
    return Number(trimmed);
  }
  return Number(value);
}

function compileMathCall<C extends EvalContext>(
  name: string,
  argFns: NodeEvaluator<C>[]
): NodeEvaluator<C> | null {
  switch (name) {
    case 'Max':
    case 'Math.max':
      return (ctx) => {
        if (argFns.length === 0) return 0;
        let maxVal = -Infinity;
        for (let i = 0; i < argFns.length; i++) {
          const v = toJsNumber(argFns[i]!(ctx));
          if (Number.isNaN(v)) return 0;
          if (v > maxVal) maxVal = v;
        }
        return Number.isFinite(maxVal) ? maxVal : 0;
      };
    case 'Min':
    case 'Math.min':
      return (ctx) => {
        if (argFns.length === 0) return 0;
        let minVal = Infinity;
        for (let i = 0; i < argFns.length; i++) {
          const v = toJsNumber(argFns[i]!(ctx));
          if (Number.isNaN(v)) return 0;
          if (v < minVal) minVal = v;
        }
        return Number.isFinite(minVal) ? minVal : 0;
      };
    case 'Sqrt':
    case 'Math.sqrt':
      return (ctx) => {
        if (argFns.length === 0) return 0;
        const v = toJsNumber(argFns[0]!(ctx));
        if (!Number.isFinite(v) || v <= 0) return 0;
        return Math.sqrt(v);
      };
    case 'Abs':
    case 'Math.abs':
      return (ctx) => {
        if (argFns.length === 0) return 0;
        const v = toJsNumber(argFns[0]!(ctx));
        return Number.isFinite(v) ? Math.abs(v) : 0;
      };
    case 'Round':
    case 'Math.round':
      return (ctx) => {
        if (argFns.length === 0) return 0;
        const v = toJsNumber(argFns[0]!(ctx));
        return Number.isFinite(v) ? Math.round(v) : 0;
      };
    default:
      return null;
  }
}

function compileNode<C extends EvalContext>(node: AstNode): NodeEvaluator<C> {
  switch (node.kind) {
    case 'NumberLiteral': {
      const v = node.value;
      return () => v;
    }
    case 'StringLiteral': {
      const v = node.value;
      return () => v;
    }
    case 'BooleanLiteral': {
      const v = node.value;
      return () => v;
    }
    case 'Identifier': {
      const key = node.name;
      return (ctx) => (ctx as unknown as Record<string, unknown>)[key];
    }
    case 'ArrayLiteral': {
      const elemFns = node.elements.map((el) => compileNode<C>(el));
      return (ctx) => {
        const out = new Array(elemFns.length);
        for (let i = 0; i < elemFns.length; i++) {
          out[i] = elemFns[i]!(ctx);
        }
        return out;
      };
    }
    case 'UnaryExpr': {
      const argFn = compileNode<C>(node.argument);
      switch (node.operator) {
        case '-':
          return (ctx) => {
            const v = -toJsNumber(argFn(ctx));
            return Number.isFinite(v) ? (v === 0 ? 0 : v) : 0;
          };
        case '+':
          return (ctx) => {
            const v = toJsNumber(argFn(ctx));
            return Number.isFinite(v) ? v : 0;
          };
        case '!':
          return (ctx) => !argFn(ctx);
      }
    }
    case 'BinaryExpr': {
      const leftFn = compileNode<C>(node.left);
      const rightFn = compileNode<C>(node.right);
      switch (node.operator) {
        case '+':
          return (ctx) => {
            const l = leftFn(ctx);
            const r = rightFn(ctx);
            if (typeof l === 'string' || typeof r === 'string') {
              return String(l ?? '') + String(r ?? '');
            }
            const res = toJsNumber(l) + toJsNumber(r);
            return Number.isFinite(res) ? res : 0;
          };
        case '-':
          return (ctx) => {
            const res = toJsNumber(leftFn(ctx)) - toJsNumber(rightFn(ctx));
            return Number.isFinite(res) ? res : 0;
          };
        case '*':
          return (ctx) => {
            const res = toJsNumber(leftFn(ctx)) * toJsNumber(rightFn(ctx));
            return Number.isFinite(res) ? res : 0;
          };
        case '/':
          return (ctx) => {
            const denom = toJsNumber(rightFn(ctx));
            if (denom === 0 || !Number.isFinite(denom)) return 0;
            const res = toJsNumber(leftFn(ctx)) / denom;
            return Number.isFinite(res) ? res : 0;
          };
        case '%':
          return (ctx) => {
            const denom = toJsNumber(rightFn(ctx));
            if (denom === 0 || !Number.isFinite(denom)) return 0;
            const res = toJsNumber(leftFn(ctx)) % denom;
            return Number.isFinite(res) ? res : 0;
          };
        case '<':
          return (ctx) => {
            const l = leftFn(ctx);
            const r = rightFn(ctx);
            if (typeof l === 'string' && typeof r === 'string') return l < r;
            return toJsNumber(l) < toJsNumber(r);
          };
        case '<=':
          return (ctx) => {
            const l = leftFn(ctx);
            const r = rightFn(ctx);
            if (typeof l === 'string' && typeof r === 'string') return l <= r;
            return toJsNumber(l) <= toJsNumber(r);
          };
        case '>':
          return (ctx) => {
            const l = leftFn(ctx);
            const r = rightFn(ctx);
            if (typeof l === 'string' && typeof r === 'string') return l > r;
            return toJsNumber(l) > toJsNumber(r);
          };
        case '>=':
          return (ctx) => {
            const l = leftFn(ctx);
            const r = rightFn(ctx);
            if (typeof l === 'string' && typeof r === 'string') return l >= r;
            return toJsNumber(l) >= toJsNumber(r);
          };
        case '==':
          // eslint-disable-next-line eqeqeq
          return (ctx) => leftFn(ctx) == rightFn(ctx);
        case '!=':
          // eslint-disable-next-line eqeqeq
          return (ctx) => leftFn(ctx) != rightFn(ctx);
        case '===':
          return (ctx) => leftFn(ctx) === rightFn(ctx);
        case '!==':
          return (ctx) => leftFn(ctx) !== rightFn(ctx);
        case '&&':
          return (ctx) => {
            const l = leftFn(ctx);
            return l ? rightFn(ctx) : l;
          };
        case '||':
          return (ctx) => {
            const l = leftFn(ctx);
            return l ? l : rightFn(ctx);
          };
      }
    }
    case 'ConditionalExpr': {
      const testFn = compileNode<C>(node.test);
      const consFn = compileNode<C>(node.consequent);
      const altFn = compileNode<C>(node.alternate);
      return (ctx) => (testFn(ctx) ? consFn(ctx) : altFn(ctx));
    }
    case 'MemberExpr': {
      const objFn = compileNode<C>(node.object);
      const prop = node.property;
      return (ctx) => {
        const obj = objFn(ctx);
        if (obj == null) return undefined;
        return (obj as Record<string, unknown>)[prop];
      };
    }
    case 'IndexExpr': {
      const objFn = compileNode<C>(node.object);
      const idxFn = compileNode<C>(node.index);
      return (ctx) => {
        const obj = objFn(ctx);
        const idx = idxFn(ctx);
        if (Array.isArray(obj)) {
          const n = toJsNumber(idx);
          if (!Number.isInteger(n) || n < 0 || n >= obj.length) return undefined;
          return obj[n];
        }
        if (obj != null && typeof obj === 'object') {
          return (obj as Record<string, unknown>)[String(idx)];
        }
        return undefined;
      };
    }
    case 'CallExpr': {
      const argFns = node.args.map((a) => compileNode<C>(a));

      if (node.callee.kind === 'Identifier') {
        const fnName = node.callee.name;
        const mathFn = compileMathCall<C>(fnName, argFns);
        if (mathFn) return mathFn;

        if (node.args.length === 1) {
          const arg0 = node.args[0]!;
          if (arg0.kind === 'StringLiteral') {
            const lit = arg0.value;
            if (fnName === 'PerChar') {
              if (!lit) return () => 0;
              let compiledPerChar: CompiledFormula<PerCharRuntimeContext> | null =
                null;
              return (ctx) => {
                const team = ctx as unknown as TeamRuntimeContext;
                if (typeof team.evalPerCharCompiled === 'function') {
                  if (!compiledPerChar) {
                    compiledPerChar = compileFormula(lit, 'perChar');
                  }
                  return team.evalPerCharCompiled(lit, compiledPerChar);
                }
                return typeof team.PerChar === 'function'
                  ? team.PerChar(lit)
                  : 0;
              };
            }
            if (fnName === 'MaxChar') {
              if (!lit) return () => 0;
              let compiledPerChar: CompiledFormula<PerCharRuntimeContext> | null =
                null;
              return (ctx) => {
                const team = ctx as unknown as TeamRuntimeContext;
                if (typeof team.evalMaxCharCompiled === 'function') {
                  if (!compiledPerChar) {
                    compiledPerChar = compileFormula(lit, 'perChar');
                  }
                  return team.evalMaxCharCompiled(lit, compiledPerChar);
                }
                return typeof team.MaxChar === 'function'
                  ? team.MaxChar(lit)
                  : 0;
              };
            }
            if (fnName === 'Buff') {
              if (!lit) return () => 0;
              const mask = attributeListToBitmask(lit);
              return (ctx) => {
                const team = ctx as unknown as TeamRuntimeContext;
                if (typeof team.evalBuffMask === 'function') {
                  return team.evalBuffMask(mask);
                }
                return typeof team.Buff === 'function' ? team.Buff(lit) : 0;
              };
            }
            if (fnName === 'Nerf') {
              if (!lit) return () => 0;
              const mask = attributeListToBitmask(lit);
              return (ctx) => {
                const team = ctx as unknown as TeamRuntimeContext;
                if (typeof team.evalNerfMask === 'function') {
                  return team.evalNerfMask(mask);
                }
                return typeof team.Nerf === 'function' ? team.Nerf(lit) : 0;
              };
            }
          }
          const arg0Fn = argFns[0]!;
          return (ctx) => {
            const fn = (ctx as unknown as Record<string, unknown>)[fnName];
            if (typeof fn !== 'function') return 0;
            return (fn as (a: unknown) => unknown).call(ctx, arg0Fn(ctx));
          };
        }

        if (
          fnName === 'Nerf' &&
          node.args.length === 2 &&
          node.args[0]!.kind === 'StringLiteral'
        ) {
          const lit = node.args[0]!.value;
          if (!lit) return () => 0;
          const mask = attributeListToBitmask(lit);
          const pctFn = argFns[1]!;
          return (ctx) => {
            const team = ctx as unknown as TeamRuntimeContext;
            const pct = toJsNumber(pctFn(ctx));
            if (typeof team.evalNerfMask === 'function') {
              return team.evalNerfMask(mask, pct);
            }
            return typeof team.Nerf === 'function' ? team.Nerf(lit, pct) : 0;
          };
        }

        return (ctx) => {
          const fn = (ctx as unknown as Record<string, unknown>)[fnName];
          if (typeof fn !== 'function') return 0;
          const args = new Array(argFns.length);
          for (let i = 0; i < argFns.length; i++) {
            args[i] = argFns[i]!(ctx);
          }
          return (fn as (...a: unknown[]) => unknown).apply(ctx, args);
        };
      }

      if (node.callee.kind === 'MemberExpr') {
        if (
          node.callee.object.kind === 'Identifier' &&
          node.callee.object.name === 'Math'
        ) {
          const mathFn = compileMathCall<C>(
            `Math.${node.callee.property}`,
            argFns
          );
          if (mathFn) return mathFn;
        }

        const objFn = compileNode<C>(node.callee.object);
        const prop = node.callee.property;

        if (prop === 'includes') {
          if (
            node.args.length === 1 &&
            node.args[0]!.kind === 'StringLiteral'
          ) {
            const needleStr = node.args[0]!.value;
            return (ctx) => {
              const target = objFn(ctx);
              if (typeof target === 'string') {
                return target.includes(needleStr);
              }
              if (Array.isArray(target)) {
                return target.includes(needleStr);
              }
              return false;
            };
          }
          return (ctx) => {
            const target = objFn(ctx);
            const needle = argFns.length > 0 ? argFns[0]!(ctx) : undefined;
            if (typeof target === 'string') {
              return target.includes(String(needle ?? ''));
            }
            if (Array.isArray(target)) {
              return target.includes(needle);
            }
            return false;
          };
        }

        return () => 0;
      }

      return () => 0;
    }
  }
}

const compiledTeamCache = new Map<string, CompiledFormula<TeamRuntimeContext>>();
const compiledPerCharCache = new Map<
  string,
  CompiledFormula<PerCharRuntimeContext>
>();

export function compileFormula<S extends FormulaScope>(
  expression: string,
  scope: S
): S extends 'perChar'
  ? CompiledFormula<PerCharRuntimeContext>
  : CompiledFormula<TeamRuntimeContext> {
  const trimmed = String(expression ?? '').trim();
  if (!trimmed || trimmed === '0') {
    const zero = (() => 0) as unknown as S extends 'perChar'
      ? CompiledFormula<PerCharRuntimeContext>
      : CompiledFormula<TeamRuntimeContext>;
    return zero;
  }

  if (scope === 'perChar') {
    const cached = compiledPerCharCache.get(trimmed);
    if (cached) {
      return cached as S extends 'perChar'
        ? CompiledFormula<PerCharRuntimeContext>
        : CompiledFormula<TeamRuntimeContext>;
    }
    try {
      const ast = parseFormula(trimmed);
      const evalFn = compileNode<PerCharRuntimeContext>(ast);
      const wrapped: CompiledFormula<PerCharRuntimeContext> = (ctx) => {
        const res = toJsNumber(evalFn(ctx));
        return Number.isFinite(res) ? res : 0;
      };
      if (compiledPerCharCache.size > 4096) compiledPerCharCache.clear();
      compiledPerCharCache.set(trimmed, wrapped);
      return wrapped as S extends 'perChar'
        ? CompiledFormula<PerCharRuntimeContext>
        : CompiledFormula<TeamRuntimeContext>;
    } catch {
      const zero = (() => 0) as CompiledFormula<PerCharRuntimeContext>;
      return zero as S extends 'perChar'
        ? CompiledFormula<PerCharRuntimeContext>
        : CompiledFormula<TeamRuntimeContext>;
    }
  }

  const cached = compiledTeamCache.get(trimmed);
  if (cached) {
    return cached as S extends 'perChar'
      ? CompiledFormula<PerCharRuntimeContext>
      : CompiledFormula<TeamRuntimeContext>;
  }
  try {
    const ast = parseFormula(trimmed);
    const evalFn = compileNode<TeamRuntimeContext>(ast);
    const wrapped: CompiledFormula<TeamRuntimeContext> = (ctx) => {
      const res = toJsNumber(evalFn(ctx));
      return Number.isFinite(res) ? res : 0;
    };
    if (compiledTeamCache.size > 4096) compiledTeamCache.clear();
    compiledTeamCache.set(trimmed, wrapped);
    return wrapped as S extends 'perChar'
      ? CompiledFormula<PerCharRuntimeContext>
      : CompiledFormula<TeamRuntimeContext>;
  } catch {
    const zero = (() => 0) as CompiledFormula<TeamRuntimeContext>;
    return zero as S extends 'perChar'
      ? CompiledFormula<PerCharRuntimeContext>
      : CompiledFormula<TeamRuntimeContext>;
  }
}

export function evaluateFormula(
  expression: string,
  context: TeamRuntimeContext
): number;
export function evaluateFormula(
  expression: string,
  context: PerCharRuntimeContext,
  scope: 'perChar'
): number;
export function evaluateFormula(
  expression: string,
  context: TeamRuntimeContext | PerCharRuntimeContext,
  scope: FormulaScope = 'team'
): number {
  if (scope === 'perChar') {
    return compileFormula(expression, 'perChar')(
      context as PerCharRuntimeContext
    );
  }
  return compileFormula(expression, 'team')(context as TeamRuntimeContext);
}
