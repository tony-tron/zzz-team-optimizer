import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CANONICAL_CHARACTERS,
  CANONICAL_ROTATIONS,
  CANONICAL_SAMPLE_BUFFS,
} from '@/data';
import {
  FORMULA_SYMBOL_DOCS,
  buildCharRuntimeParams,
  compileFormula,
  createFormulaCacheContext,
  createTeam,
  evaluateFormula,
  lintFormula,
  parseFormula,
} from '@/engine';
import type { Character, EffectBlock } from '@/types';

function makeChar(overrides: Partial<Character> & { id: string; name: string }): Character {
  return {
    released: true,
    rank: 'S',
    specialty: 'Attack',
    attribute: 'Physical',
    coreStat: 'CRIT Rate',
    attackType: 'Slash',
    faction: 'Test',
    assistType: 'Defensive',
    additionalAbility: { any: [{ field: 'specialty', value: 'Support' }] },
    baseStrength: 3,
    tags: [],
    synergyBonus: [],
    teamSynergy: [],
    fieldTime: 1,
    stunBuildup: 0,
    stunExtension: 0,
    anomalyBuildup: 1,
    damageBreakdown: {
      basicAttack: 1,
      dashAttack: 0,
      dodgeCounter: 0,
      assistFollowup: 0,
      specialAttack: 0,
      exSpecialAttack: 0.5,
      chainAttack: 0,
      ultimate: 0.5,
      anomalyDamage: 0,
      otherDamage: 0,
    },
    focus: {
      shield: 0,
      healing: 0,
      quickAssist: 0,
      chain: 0,
      chainEnablement: 0,
      aftershock: 0,
      exSpecial: 0.5,
      ultimate: 1,
      ultimateEnablement: 0,
      critRate: 0.5,
      etherVeil: 0,
      abloom: 0,
      teamSheerForce: 0,
      gashBuildup: 0,
    },
    benefits: {
      hp: 0,
      atk: 1,
      def: 0,
      resShred: 0.5,
      defShred: 0.5,
      impact: 0,
      critRate: 0.5,
      critDamage: 0.5,
      energyRegen: 0.5,
      sharpnessRegen: 0,
    },
    ...overrides,
  };
}

describe('CSP-Safe Expression Parser & Evaluator', () => {
  it('contains zero eval or new Function anywhere in src/engine or src/worker', () => {
    const engineDir = path.resolve(__dirname, '..');
    const workerDir = path.resolve(__dirname, '../../worker');
    const checkDir = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '__tests__') continue;
          checkDir(full);
        } else if (entry.name.endsWith('.ts')) {
          const content = fs.readFileSync(full, 'utf8');
          expect(content, full).not.toMatch(/\beval\s*\(/);
          expect(content, full).not.toMatch(/\bnew\s+Function\b/);
        }
      }
    };
    checkDir(engineDir);
    checkDir(workerDir);
  });

  it('supports numbers, leading dots, strings, booleans, arrays, indexing, unary/binary ops, and ternaries', () => {
    const p1 = buildCharRuntimeParams(
      makeChar({
        id: 'a',
        name: 'Alpha',
        specialty: 'Anomaly',
        attribute: 'Ice',
        anomalyBuildup: 2,
        tags: ['CritAnomaly', 'EtherVeilWellspring'],
      }),
      0
    );
    const p2 = buildCharRuntimeParams(
      makeChar({
        id: 'b',
        name: 'Beta',
        specialty: 'Anomaly',
        attribute: 'Fire',
        anomalyBuildup: 2,
        tags: ['Abloom'],
      }),
      1
    );
    const p3 = buildCharRuntimeParams(
      makeChar({
        id: 'c',
        name: 'Gamma',
        specialty: 'Support',
        attribute: 'Ether',
        fieldTime: 0,
        damageBreakdown: {
          basicAttack: 0,
          dashAttack: 0,
          dodgeCounter: 0,
          assistFollowup: 0,
          specialAttack: 0,
          exSpecialAttack: 0,
          chainAttack: 0,
          ultimate: 0,
          anomalyDamage: 0,
          otherDamage: 0,
        },
      }),
      2
    );
    const team = createTeam([p1, p2, p3]);

    expect(evaluateFormula('.2 + 0.8', team)).toBeCloseTo(1, 6);
    expect(evaluateFormula('[0, 0, 0.05, 0.125][NumAnomaly]', team)).toBeCloseTo(0.05, 6);
    expect(evaluateFormula('NumAnomaly == 2 ? 1.5 : NumAnomaly == 3 ? 3 : 0', team)).toBeCloseTo(1.5, 6);
    expect(evaluateFormula('-(1 + 2) * 0.5 + !false * 2', team)).toBeCloseTo(0.5, 6);
    expect(evaluateFormula("Tags.includes('CritAnomaly') * 0.5 + Tags.includes('EtherVeil') * 0.25", team)).toBeCloseTo(0.75, 6);
    expect(evaluateFormula('Max(1, 2, 3) + Min(4, 2) + Sqrt(9) + Abs(-2) + Round(1.6)', team)).toBeCloseTo(12, 6);
    expect(evaluateFormula('Math.max(1, 5) + Math.min(3, 2) + Math.sqrt(16) + Math.abs(-1) + Math.round(2.4)', team)).toBeCloseTo(14, 6);
  });

  it('guards division by zero and non-finite outputs returning 0', () => {
    const p1 = buildCharRuntimeParams(makeChar({ id: 'a', name: 'A' }), 0);
    const p2 = buildCharRuntimeParams(makeChar({ id: 'b', name: 'B' }), 1);
    const p3 = buildCharRuntimeParams(makeChar({ id: 'c', name: 'C' }), 2);
    const team = createTeam([p1, p2, p3]);

    expect(evaluateFormula('10 / 0 + 2.5', team)).toBeCloseTo(2.5, 6);
    expect(evaluateFormula('10 % 0 + 1', team)).toBeCloseTo(1, 6);
    expect(evaluateFormula("HPBenefit * 0.2 / PerChar('tags.includes(\"EtherVeilWellspring\")') + 1.25", team)).toBeCloseTo(1.25, 6);
    expect(evaluateFormula('Sqrt(-4) + 3', team)).toBeCloseTo(3, 6);
  });

  it('uses Float64Array(numChars) cache for PerChar/MaxChar and bypasses cache for _cloned agents', () => {
    const c1 = buildCharRuntimeParams(makeChar({ id: 'a', name: 'A', fieldTime: 2 }), 0);
    const c2 = buildCharRuntimeParams(makeChar({ id: 'b', name: 'B', fieldTime: 2 }), 1);
    const c3 = buildCharRuntimeParams(makeChar({ id: 'c', name: 'C', fieldTime: 0 }), 2);
    const cacheCtx = createFormulaCacheContext();

    // Uncrowded solo carry team (rawOnFieldDamage = 2) -> uncloned
    const soloTeam = createTeam(
      [c1, buildCharRuntimeParams(makeChar({ id: 'x', name: 'X', fieldTime: 0 }), 3), c3],
      cacheCtx,
      130
    );
    expect(soloTeam.DamageCrowdingFactor).toBe(1);
    expect(soloTeam.p1._cloned).toBe(false);
    const uncrowdedSum = soloTeam.PerChar('damageFocus');
    expect(cacheCtx.perCharValCache.get('damageFocus')?.length).toBe(130);
    expect(cacheCtx.perCharValCache.get('damageFocus')?.[0]).toBeCloseTo(2, 6);

    // Crowded double carry team (rawOnFieldDamage = 4 -> factor = 0.75) -> _cloned = true
    const crowdedTeam = createTeam([c1, c2, c3], cacheCtx, 130);
    expect(crowdedTeam.DamageCrowdingFactor).toBeCloseTo(0.75, 6);
    expect(crowdedTeam.p1._cloned).toBe(true);
    const crowdedSum = crowdedTeam.PerChar('damageFocus');
    // Uncloned c1 cached value must stay 2 (not overwritten by crowded 1.5!)
    expect(cacheCtx.perCharValCache.get('damageFocus')?.[0]).toBeCloseTo(2, 6);
    // Crowded team must compute 1.5 + 1.5 + 2 = 5 (NOT 2 + 2 + 2 = 6!)
    expect(uncrowdedSum).toBeCloseTo(6, 6);
    expect(crowdedSum).toBeCloseTo(5, 6);

    // MaxChar also bypasses cache for _cloned
    expect(crowdedTeam.MaxChar('onFieldDamage')).toBeCloseTo(1.5, 6);
    expect(soloTeam.MaxChar('onFieldDamage')).toBeCloseTo(2, 6);
  });

  it('exposes comprehensive FORMULA_SYMBOL_DOCS covering both scopes', () => {
    const teamDocNames = new Set(
      FORMULA_SYMBOL_DOCS.filter((d) => d.scope === 'team' || d.scope === 'both').map(
        (d) => d.name
      )
    );
    const perCharDocNames = new Set(
      FORMULA_SYMBOL_DOCS.filter((d) => d.scope === 'perChar' || d.scope === 'both').map(
        (d) => d.name
      )
    );

    expect(teamDocNames.has('AuricInkAnomalyBuildup')).toBe(true);
    expect(teamDocNames.has('StunDamageMultiplierOutsideWindow')).toBe(true);
    expect(teamDocNames.has('PerChar')).toBe(true);
    expect(perCharDocNames.has('auricInkAnomalyBuildup')).toBe(true);
    expect(perCharDocNames.has('exSpecialBuffUptime')).toBe(true);
  });
});

describe('Formula Linter (All 8 LintRuleCodes)', () => {
  it('flags SYNTAX_ERROR on malformed or empty expressions', () => {
    expect(lintFormula('', 'team')[0]?.code).toBe('SYNTAX_ERROR');
    expect(lintFormula('AttackBenefit +', 'team')[0]?.code).toBe('SYNTAX_ERROR');
    expect(lintFormula("Tags.includes('unclosed", 'team')[0]?.code).toBe('SYNTAX_ERROR');
  });

  it('flags UNKNOWN_IDENTIFIER and UNKNOWN_FUNCTION', () => {
    const idDiags = lintFormula('NonExistentStat * 0.5', 'team');
    expect(idDiags.some((d) => d.code === 'UNKNOWN_IDENTIFIER')).toBe(true);

    const fnDiags = lintFormula('FooBarUptime(10)', 'team');
    expect(fnDiags.some((d) => d.code === 'UNKNOWN_FUNCTION')).toBe(true);

    const methodDiags = lintFormula("Tags.contains('Abloom')", 'team');
    expect(methodDiags.some((d) => d.code === 'UNKNOWN_FUNCTION')).toBe(true);
  });

  it('flags WRONG_SCOPE_IDENTIFIER for attackBenefit in PerChar, AnomalyDmg in team scope, etc.', () => {
    const d1 = lintFormula("PerChar('attackBenefit * 0.5')", 'team');
    expect(d1.some((d) => d.code === 'WRONG_SCOPE_IDENTIFIER' && d.suggestion === 'atkBenefit')).toBe(true);

    const d2 = lintFormula('AnomalyDmg * 0.5', 'team');
    expect(d2.some((d) => d.code === 'WRONG_SCOPE_IDENTIFIER' && d2[0]?.suggestion === 'TotalAnomalyDamage')).toBe(true);

    const d3 = lintFormula('atkBenefit * 0.5', 'team');
    expect(d3.some((d) => d.code === 'WRONG_SCOPE_IDENTIFIER')).toBe(true);

    const d4 = lintFormula('AttackBenefit * 0.5', 'perChar');
    expect(d4.some((d) => d.code === 'WRONG_SCOPE_IDENTIFIER' && d4[0]?.suggestion === 'atkBenefit')).toBe(true);
  });

  it('flags PRECEDENCE_ADD_COMPARISON and PRECEDENCE_ADD_TERNARY', () => {
    const cmpDiags = lintFormula('-CritDamageBenefit * 1.25 + NumDefensiveAssist >= 2', 'team');
    const cmp = cmpDiags.find((d) => d.code === 'PRECEDENCE_ADD_COMPARISON');
    expect(cmp).toBeDefined();
    expect(cmp?.suggestion).toContain('(NumDefensiveAssist >= 2)');

    // Properly parenthesized should NOT warn
    expect(lintFormula('-CritDamageBenefit * 1.25 + (NumDefensiveAssist >= 2)', 'team')).toEqual([]);

    const ternDiags = lintFormula('AttackBenefit + HasAftershock ? 0.6 : 0', 'team');
    const tern = ternDiags.find((d) => d.code === 'PRECEDENCE_ADD_TERNARY');
    expect(tern).toBeDefined();
    expect(tern?.suggestion).toContain('(HasAftershock ? 0.6 : 0)');

    // Properly parenthesized should NOT warn
    expect(lintFormula('AttackBenefit + (HasAftershock ? 0.6 : 0)', 'team')).toEqual([]);
  });

  it('flags POTENTIAL_DIV_BY_ZERO and REDUNDANT_ARRAY_FALLBACK', () => {
    const divZero = lintFormula('1 / 0', 'team');
    expect(divZero.some((d) => d.code === 'POTENTIAL_DIV_BY_ZERO')).toBe(true);

    const divVar = lintFormula('1 / FieldTime', 'team');
    expect(divVar.some((d) => d.code === 'POTENTIAL_DIV_BY_ZERO')).toBe(true);

    // Guarded with Max(positive, ...) should NOT warn
    expect(lintFormula('1 / Max(2, FieldTime)', 'team')).toEqual([]);

    const arrDiags = lintFormula('[0, 0, 0.05, 0.125][NumAnomaly] || 0', 'team');
    expect(arrDiags.some((d) => d.code === 'REDUNDANT_ARRAY_FALLBACK')).toBe(true);
  });

  it('parses and lints every formula in canonical JSON with zero error diagnostics', () => {
    const blocks: Array<{ src: string; b: EffectBlock }> = [];
    for (const c of CANONICAL_CHARACTERS) {
      c.synergyBonus.forEach((b) => blocks.push({ src: `${c.id}:syn`, b }));
      c.teamSynergy.forEach((b) => blocks.push({ src: `${c.id}:team`, b }));
    }
    for (const r of CANONICAL_ROTATIONS.rotations) {
      for (const s of r.slots) {
        s.effects.forEach((b) => blocks.push({ src: `rot:${r.id}:${s.id}`, b }));
      }
      for (const o of r.buffOptions ?? []) {
        o.effects.forEach((b) => blocks.push({ src: `rot:${r.id}:opt:${o.id}`, b }));
      }
    }
    for (const sb of CANONICAL_SAMPLE_BUFFS.buffs) {
      sb.effects.forEach((b) => blocks.push({ src: `sample:${sb.id}`, b }));
    }

    const formulaEntries = blocks.filter(
      (x): x is { src: string; b: Extract<EffectBlock, { type: 'formula' }> } =>
        x.b.type === 'formula'
    );
    expect(formulaEntries.length).toBeGreaterThan(150);

    for (const { src, b } of formulaEntries) {
      expect(() => parseFormula(b.expression), src).not.toThrow();
      expect(() => compileFormula(b.expression, 'team'), src).not.toThrow();
      const diags = lintFormula(b.expression, 'team');
      const errors = diags.filter((d) => d.severity === 'error');
      expect(errors, `${src}: ${JSON.stringify(errors)}`).toEqual([]);
    }
  });
});
