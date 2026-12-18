import type { FormulaScope, LintDiagnostic } from '@/types';
import type { AstNode } from './ast';
import { FormulaParseError, parseFormula } from './parser';
import {
  PER_CHAR_FUNCTIONS,
  PER_CHAR_VARIABLES,
  PER_CHAR_WRONG_SCOPE_HINTS,
  TEAM_FUNCTIONS,
  TEAM_VARIABLES,
  TEAM_WRONG_SCOPE_HINTS,
} from './symbols';

const COMPARISON_OPS = new Set(['<', '<=', '>', '>=', '==', '!=', '===', '!==']);
const ARITHMETIC_OPS = new Set(['+', '-', '*', '/', '%']);

function isGuaranteedPositive(node: AstNode): boolean {
  if (node.kind === 'NumberLiteral') {
    return Number.isFinite(node.value) && node.value > 0;
  }
  if (node.kind === 'UnaryExpr' && node.operator === '-') {
    return (
      node.argument.kind === 'NumberLiteral' && node.argument.value < 0
    );
  }
  if (node.kind === 'CallExpr' && node.callee.kind === 'Identifier') {
    if (node.callee.name === 'Max') {
      return node.args.some(isGuaranteedPositive);
    }
  }
  if (
    node.kind === 'CallExpr' &&
    node.callee.kind === 'MemberExpr' &&
    node.callee.object.kind === 'Identifier' &&
    node.callee.object.name === 'Math' &&
    node.callee.property === 'max'
  ) {
    return node.args.some(isGuaranteedPositive);
  }
  return false;
}

function isGuaranteedNonZeroDivisor(node: AstNode): boolean {
  if (node.kind === 'NumberLiteral') {
    return Number.isFinite(node.value) && node.value !== 0;
  }
  if (node.kind === 'UnaryExpr' && (node.operator === '-' || node.operator === '+')) {
    return isGuaranteedNonZeroDivisor(node.argument);
  }
  if (isGuaranteedPositive(node)) {
    return true;
  }
  if (
    node.kind === 'BinaryExpr' &&
    (node.operator === '*' || node.operator === '/')
  ) {
    return (
      isGuaranteedNonZeroDivisor(node.left) &&
      isGuaranteedNonZeroDivisor(node.right)
    );
  }
  if (node.kind === 'BinaryExpr' && node.operator === '+') {
    // e.g. 1 + x when both cannot be proven non-negative; only safe if both positive constants
    return (
      isGuaranteedPositive(node.left) && isGuaranteedPositive(node.right)
    );
  }
  return false;
}

function lintAst(
  node: AstNode,
  source: string,
  scope: FormulaScope,
  diagnostics: LintDiagnostic[]
): void {
  switch (node.kind) {
    case 'NumberLiteral':
    case 'StringLiteral':
    case 'BooleanLiteral':
      return;

    case 'Identifier': {
      const name = node.name;
      if (scope === 'team') {
        if (TEAM_VARIABLES.has(name)) return;
        const hint = TEAM_WRONG_SCOPE_HINTS[name];
        if (hint || PER_CHAR_VARIABLES.has(name)) {
          diagnostics.push({
            severity: 'error',
            code: 'WRONG_SCOPE_IDENTIFIER',
            message: hint
              ? `'${name}' is not valid in team scope; did you mean '${hint}' (or wrap in PerChar('...'))?`
              : `'${name}' is a PerChar identifier and cannot be used directly in team scope; wrap it inside PerChar('...')`,
            start: node.start,
            end: node.end,
            suggestion: hint,
          });
          return;
        }
        diagnostics.push({
          severity: 'error',
          code: 'UNKNOWN_IDENTIFIER',
          message: `Unknown team variable '${name}'`,
          start: node.start,
          end: node.end,
        });
        return;
      }

      // perChar scope
      if (PER_CHAR_VARIABLES.has(name)) return;
      const hint = PER_CHAR_WRONG_SCOPE_HINTS[name];
      if (hint || TEAM_VARIABLES.has(name)) {
        diagnostics.push({
          severity: 'error',
          code: 'WRONG_SCOPE_IDENTIFIER',
          message: hint
            ? `'${name}' is not valid in PerChar scope; use '${hint}' instead`
            : `'${name}' is a team-scope variable and cannot be used inside PerChar('...')`,
          start: node.start,
          end: node.end,
          suggestion: hint,
        });
        return;
      }
      diagnostics.push({
        severity: 'error',
        code: 'UNKNOWN_IDENTIFIER',
        message: `Unknown PerChar variable '${name}'`,
        start: node.start,
        end: node.end,
      });
      return;
    }

    case 'ArrayLiteral':
      for (const el of node.elements) {
        lintAst(el, source, scope, diagnostics);
      }
      return;

    case 'UnaryExpr':
      lintAst(node.argument, source, scope, diagnostics);
      return;

    case 'BinaryExpr': {
      lintAst(node.left, source, scope, diagnostics);
      lintAst(node.right, source, scope, diagnostics);

      if (
        COMPARISON_OPS.has(node.operator) &&
        node.left.kind === 'BinaryExpr' &&
        !node.left.parenthesized &&
        (node.left.operator === '+' || node.left.operator === '-')
      ) {
        const leftPart = source.slice(node.left.left.start, node.left.left.end);
        const compLeft = source.slice(node.left.right.start, node.left.right.end);
        const compRight = source.slice(node.right.start, node.right.end);
        diagnostics.push({
          severity: 'warning',
          code: 'PRECEDENCE_ADD_COMPARISON',
          message: `Unparenthesized '${node.left.operator}' before '${node.operator}' binds as (${leftPart} ${node.left.operator} ${compLeft}) ${node.operator} ${compRight}. Wrap the comparison in parentheses if you intended ${leftPart} ${node.left.operator} (${compLeft} ${node.operator} ${compRight}).`,
          start: node.start,
          end: node.end,
          suggestion: `${leftPart} ${node.left.operator} (${compLeft} ${node.operator} ${compRight})`,
        });
      }

      if (
        (node.operator === '/' || node.operator === '%') &&
        !isGuaranteedNonZeroDivisor(node.right)
      ) {
        const rhsText = source.slice(node.right.start, node.right.end);
        diagnostics.push({
          severity: 'warning',
          code: 'POTENTIAL_DIV_BY_ZERO',
          message: `Potential division by zero in '${source.slice(node.start, node.end)}' (guarded to 0 at runtime if divisor is 0).`,
          start: node.right.start,
          end: node.right.end,
          suggestion:
            node.right.kind === 'NumberLiteral' && node.right.value === 0
              ? '1'
              : `Max(1, ${rhsText})`,
        });
      }

      if (
        node.operator === '||' &&
        node.left.kind === 'IndexExpr' &&
        node.left.object.kind === 'ArrayLiteral'
      ) {
        const arrayExprText = source.slice(node.left.start, node.left.end);
        diagnostics.push({
          severity: 'warning',
          code: 'REDUNDANT_ARRAY_FALLBACK',
          message: `Redundant '|| ${source.slice(node.right.start, node.right.end)}' fallback on array lookup; squad counts are always integers 0-3.`,
          start: node.start,
          end: node.end,
          suggestion: arrayExprText,
        });
      }
      return;
    }

    case 'ConditionalExpr': {
      lintAst(node.test, source, scope, diagnostics);
      lintAst(node.consequent, source, scope, diagnostics);
      lintAst(node.alternate, source, scope, diagnostics);

      if (
        node.test.kind === 'BinaryExpr' &&
        !node.test.parenthesized &&
        ARITHMETIC_OPS.has(node.test.operator)
      ) {
        const prefix = source.slice(node.test.left.start, node.test.left.end);
        const cond = source.slice(node.test.right.start, node.test.right.end);
        const cons = source.slice(node.consequent.start, node.consequent.end);
        const alt = source.slice(node.alternate.start, node.alternate.end);
        diagnostics.push({
          severity: 'warning',
          code: 'PRECEDENCE_ADD_TERNARY',
          message: `Unparenthesized '${node.test.operator}' in ternary condition binds as (${prefix} ${node.test.operator} ${cond}) ? ${cons} : ${alt}. Wrap the ternary in parentheses.`,
          start: node.start,
          end: node.end,
          suggestion: `${prefix} ${node.test.operator} (${cond} ? ${cons} : ${alt})`,
        });
      }
      return;
    }

    case 'IndexExpr':
      lintAst(node.object, source, scope, diagnostics);
      lintAst(node.index, source, scope, diagnostics);
      return;

    case 'MemberExpr':
      // Standalone member access without call (e.g. Math.PI or Tags.foo)
      lintAst(node.object, source, scope, diagnostics);
      diagnostics.push({
        severity: 'error',
        code: 'UNKNOWN_IDENTIFIER',
        message: `Unsupported property access '.${node.property}'`,
        start: node.propertyStart,
        end: node.propertyEnd,
      });
      return;

    case 'CallExpr': {
      for (const arg of node.args) {
        lintAst(arg, source, scope, diagnostics);
      }

      if (node.callee.kind === 'Identifier') {
        const fnName = node.callee.name;
        const allowedSet = scope === 'team' ? TEAM_FUNCTIONS : PER_CHAR_FUNCTIONS;
        const otherSet = scope === 'team' ? PER_CHAR_FUNCTIONS : TEAM_FUNCTIONS;

        if (!allowedSet.has(fnName)) {
          const scopeMap =
            scope === 'team' ? TEAM_WRONG_SCOPE_HINTS : PER_CHAR_WRONG_SCOPE_HINTS;
          const hint = scopeMap[fnName];
          if (hint || otherSet.has(fnName)) {
            diagnostics.push({
              severity: 'error',
              code: 'WRONG_SCOPE_IDENTIFIER',
              message: hint
                ? `Function '${fnName}' belongs to the other scope; use '${hint}' instead`
                : `Function '${fnName}' cannot be called in ${scope} scope`,
              start: node.callee.start,
              end: node.callee.end,
              suggestion: hint,
            });
          } else {
            diagnostics.push({
              severity: 'error',
              code: 'UNKNOWN_FUNCTION',
              message: `Unknown function '${fnName}()'`,
              start: node.callee.start,
              end: node.callee.end,
            });
          }
          return;
        }

        if (fnName === 'Max' || fnName === 'Min') {
          if (node.args.length === 0) {
            diagnostics.push({
              severity: 'error',
              code: 'SYNTAX_ERROR',
              message: `'${fnName}()' requires at least 1 argument`,
              start: node.start,
              end: node.end,
            });
          }
          return;
        }

        if (fnName === 'Nerf') {
          if (node.args.length < 1 || node.args.length > 2) {
            diagnostics.push({
              severity: 'error',
              code: 'SYNTAX_ERROR',
              message: `'Nerf()' expects 1 or 2 arguments, got ${node.args.length}`,
              start: node.start,
              end: node.end,
            });
          }
          return;
        }

        if (node.args.length !== 1) {
          diagnostics.push({
            severity: 'error',
            code: 'SYNTAX_ERROR',
            message: `'${fnName}()' expects exactly 1 argument, got ${node.args.length}`,
            start: node.start,
            end: node.end,
          });
          return;
        }

        if ((fnName === 'PerChar' || fnName === 'MaxChar') && scope === 'team') {
          const arg = node.args[0]!;
          if (arg.kind !== 'StringLiteral') {
            diagnostics.push({
              severity: 'error',
              code: 'SYNTAX_ERROR',
              message: `'${fnName}()' argument must be a string literal expression`,
              start: arg.start,
              end: arg.end,
            });
            return;
          }
          const innerDiagnostics = lintFormula(arg.value, 'perChar');
          const maxEnd = Math.max(arg.innerStart, arg.end - 1);
          for (const diag of innerDiagnostics) {
            diagnostics.push({
              ...diag,
              start: Math.min(maxEnd, arg.innerStart + diag.start),
              end: Math.min(maxEnd, arg.innerStart + diag.end),
            });
          }
        }
        return;
      }

      if (node.callee.kind === 'MemberExpr') {
        const member = node.callee;
        if (
          member.object.kind === 'Identifier' &&
          member.object.name === 'Math'
        ) {
          const fullName = `Math.${member.property}`;
          if (!TEAM_FUNCTIONS.has(fullName)) {
            diagnostics.push({
              severity: 'error',
              code: 'UNKNOWN_FUNCTION',
              message: `Unsupported Math function '${fullName}()'`,
              start: member.start,
              end: member.end,
            });
            return;
          }
          if (
            (member.property === 'max' || member.property === 'min') &&
            node.args.length === 0
          ) {
            diagnostics.push({
              severity: 'error',
              code: 'SYNTAX_ERROR',
              message: `'${fullName}()' requires at least 1 argument`,
              start: node.start,
              end: node.end,
            });
          } else if (
            member.property !== 'max' &&
            member.property !== 'min' &&
            node.args.length !== 1
          ) {
            diagnostics.push({
              severity: 'error',
              code: 'SYNTAX_ERROR',
              message: `'${fullName}()' expects 1 argument`,
              start: node.start,
              end: node.end,
            });
          }
          return;
        }

        lintAst(member.object, source, scope, diagnostics);
        if (member.property === 'includes') {
          if (node.args.length !== 1) {
            diagnostics.push({
              severity: 'error',
              code: 'SYNTAX_ERROR',
              message: `'.includes()' expects exactly 1 argument`,
              start: node.start,
              end: node.end,
            });
          }
          return;
        }

        diagnostics.push({
          severity: 'error',
          code: 'UNKNOWN_FUNCTION',
          message: `Unknown method '.${member.property}()' (supported: .includes(...))`,
          start: member.propertyStart,
          end: member.propertyEnd,
          suggestion: 'includes',
        });
        return;
      }

      lintAst(node.callee, source, scope, diagnostics);
      diagnostics.push({
        severity: 'error',
        code: 'UNKNOWN_FUNCTION',
        message: 'Target expression is not a callable function',
        start: node.callee.start,
        end: node.callee.end,
      });
      return;
    }
  }
}

export function lintFormula(
  expression: string,
  scope: FormulaScope = 'team'
): LintDiagnostic[] {
  const source = String(expression ?? '');
  if (source.trim().length === 0) {
    return [
      {
        severity: 'error',
        code: 'SYNTAX_ERROR',
        message: 'Formula expression cannot be empty',
        start: 0,
        end: source.length,
      },
    ];
  }

  let ast: AstNode;
  try {
    ast = parseFormula(source);
  } catch (err) {
    if (err instanceof FormulaParseError) {
      return [
        {
          severity: 'error',
          code: 'SYNTAX_ERROR',
          message: err.message,
          start: err.start,
          end: err.end,
        },
      ];
    }
    return [
      {
        severity: 'error',
        code: 'SYNTAX_ERROR',
        message: err instanceof Error ? err.message : 'Syntax error',
        start: 0,
        end: source.length,
      },
    ];
  }

  const diagnostics: LintDiagnostic[] = [];
  lintAst(ast, source, scope, diagnostics);
  return diagnostics;
}
