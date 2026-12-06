import type { AstNode, BinaryOperator } from './ast';

export class FormulaParseError extends Error {
  readonly start: number;
  readonly end: number;

  constructor(message: string, start: number, end: number) {
    super(message);
    this.name = 'FormulaParseError';
    this.start = start;
    this.end = end;
  }
}

type TokenKind =
  | 'Number'
  | 'String'
  | 'Boolean'
  | 'Identifier'
  | 'Operator'
  | 'Punctuation'
  | 'EOF';

interface Token {
  kind: TokenKind;
  value: string;
  start: number;
  end: number;
  quote?: "'" | '"';
  innerStart?: number;
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isIdentStart(ch: string): boolean {
  return (
    (ch >= 'a' && ch <= 'z') ||
    (ch >= 'A' && ch <= 'Z') ||
    ch === '_' ||
    ch === '$'
  );
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || isDigit(ch);
}

export function tokenizeFormula(source: string): Token[] {
  const tokens: Token[] = [];
  const len = source.length;
  let i = 0;

  while (i < len) {
    const ch = source[i]!;

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }

    // Numbers: 123, 12.34, .5, 1e-3
    if (isDigit(ch) || (ch === '.' && i + 1 < len && isDigit(source[i + 1]!))) {
      const start = i;
      if (ch === '.') {
        i++;
        while (i < len && isDigit(source[i]!)) i++;
      } else {
        while (i < len && isDigit(source[i]!)) i++;
        if (i < len && source[i] === '.') {
          i++;
          while (i < len && isDigit(source[i]!)) i++;
        }
      }
      if (i < len && (source[i] === 'e' || source[i] === 'E')) {
        const expPos = i;
        i++;
        if (i < len && (source[i] === '+' || source[i] === '-')) {
          i++;
        }
        if (i < len && isDigit(source[i]!)) {
          while (i < len && isDigit(source[i]!)) i++;
        } else {
          i = expPos;
        }
      }
      tokens.push({
        kind: 'Number',
        value: source.slice(start, i),
        start,
        end: i,
      });
      continue;
    }

    // String literals: '...' or "..."
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const start = i;
      i++;
      const innerStart = i;
      let str = '';
      let closed = false;
      while (i < len) {
        const cur = source[i]!;
        if (cur === '\\') {
          i++;
          if (i >= len) break;
          const esc = source[i]!;
          switch (esc) {
            case 'n':
              str += '\n';
              break;
            case 'r':
              str += '\r';
              break;
            case 't':
              str += '\t';
              break;
            case '\\':
              str += '\\';
              break;
            case "'":
              str += "'";
              break;
            case '"':
              str += '"';
              break;
            default:
              str += esc;
              break;
          }
          i++;
          continue;
        }
        if (cur === quote) {
          closed = true;
          i++;
          break;
        }
        str += cur;
        i++;
      }
      if (!closed) {
        throw new FormulaParseError(`Unterminated string literal`, start, len);
      }
      tokens.push({
        kind: 'String',
        value: str,
        start,
        end: i,
        quote,
        innerStart,
      });
      continue;
    }

    // Identifiers and booleans
    if (isIdentStart(ch)) {
      const start = i;
      i++;
      while (i < len && isIdentPart(source[i]!)) i++;
      const word = source.slice(start, i);
      if (word === 'true' || word === 'false') {
        tokens.push({
          kind: 'Boolean',
          value: word,
          start,
          end: i,
        });
      } else {
        tokens.push({
          kind: 'Identifier',
          value: word,
          start,
          end: i,
        });
      }
      continue;
    }

    // Multi-character operators
    const three = source.slice(i, i + 3);
    if (three === '===' || three === '!==') {
      tokens.push({ kind: 'Operator', value: three, start: i, end: i + 3 });
      i += 3;
      continue;
    }

    const two = source.slice(i, i + 2);
    if (
      two === '<=' ||
      two === '>=' ||
      two === '==' ||
      two === '!=' ||
      two === '&&' ||
      two === '||'
    ) {
      tokens.push({ kind: 'Operator', value: two, start: i, end: i + 2 });
      i += 2;
      continue;
    }

    // Single-character operators
    if (
      ch === '+' ||
      ch === '-' ||
      ch === '*' ||
      ch === '/' ||
      ch === '%' ||
      ch === '<' ||
      ch === '>' ||
      ch === '!'
    ) {
      tokens.push({ kind: 'Operator', value: ch, start: i, end: i + 1 });
      i++;
      continue;
    }

    // Punctuation
    if (
      ch === '(' ||
      ch === ')' ||
      ch === '[' ||
      ch === ']' ||
      ch === '.' ||
      ch === ',' ||
      ch === '?' ||
      ch === ':'
    ) {
      tokens.push({ kind: 'Punctuation', value: ch, start: i, end: i + 1 });
      i++;
      continue;
    }

    throw new FormulaParseError(`Unexpected character '${ch}'`, i, i + 1);
  }

  tokens.push({ kind: 'EOF', value: '', start: len, end: len });
  return tokens;
}

class FormulaParser {
  private readonly tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.pos]!;
  }

  private consume(): Token {
    const tok = this.tokens[this.pos]!;
    if (tok.kind !== 'EOF') {
      this.pos++;
    }
    return tok;
  }

  private matchPunct(val: string): boolean {
    const tok = this.peek();
    if (tok.kind === 'Punctuation' && tok.value === val) {
      this.pos++;
      return true;
    }
    return false;
  }

  private matchOp(ops: readonly string[]): BinaryOperator | null {
    const tok = this.peek();
    if (tok.kind === 'Operator' && ops.includes(tok.value)) {
      this.pos++;
      return tok.value as BinaryOperator;
    }
    return null;
  }

  private expectPunct(val: string, context: string): Token {
    const tok = this.peek();
    if (tok.kind === 'Punctuation' && tok.value === val) {
      this.pos++;
      return tok;
    }
    throw new FormulaParseError(
      `Expected '${val}' ${context}`,
      tok.start,
      Math.max(tok.end, tok.start + 1)
    );
  }

  parseRoot(): AstNode {
    const tok = this.peek();
    if (tok.kind === 'EOF') {
      throw new FormulaParseError('Formula expression is empty', 0, 0);
    }
    const expr = this.parseConditional();
    const tail = this.peek();
    if (tail.kind !== 'EOF') {
      throw new FormulaParseError(
        `Unexpected token '${tail.value || tail.kind}'`,
        tail.start,
        Math.max(tail.end, tail.start + 1)
      );
    }
    return expr;
  }

  private parseConditional(): AstNode {
    const test = this.parseLogicalOr();
    if (this.matchPunct('?')) {
      const consequent = this.parseConditional();
      this.expectPunct(':', 'in ternary conditional expression');
      const alternate = this.parseConditional();
      return {
        kind: 'ConditionalExpr',
        test,
        consequent,
        alternate,
        start: test.start,
        end: alternate.end,
        parenthesized: false,
      };
    }
    return test;
  }

  private parseLogicalOr(): AstNode {
    let left = this.parseLogicalAnd();
    let op: BinaryOperator | null;
    while ((op = this.matchOp(['||'])) !== null) {
      const right = this.parseLogicalAnd();
      left = {
        kind: 'BinaryExpr',
        operator: op,
        left,
        right,
        start: left.start,
        end: right.end,
        parenthesized: false,
      };
    }
    return left;
  }

  private parseLogicalAnd(): AstNode {
    let left = this.parseEquality();
    let op: BinaryOperator | null;
    while ((op = this.matchOp(['&&'])) !== null) {
      const right = this.parseEquality();
      left = {
        kind: 'BinaryExpr',
        operator: op,
        left,
        right,
        start: left.start,
        end: right.end,
        parenthesized: false,
      };
    }
    return left;
  }

  private parseEquality(): AstNode {
    let left = this.parseRelational();
    let op: BinaryOperator | null;
    while ((op = this.matchOp(['==', '!=', '===', '!=='])) !== null) {
      const right = this.parseRelational();
      left = {
        kind: 'BinaryExpr',
        operator: op,
        left,
        right,
        start: left.start,
        end: right.end,
        parenthesized: false,
      };
    }
    return left;
  }

  private parseRelational(): AstNode {
    let left = this.parseAdditive();
    let op: BinaryOperator | null;
    while ((op = this.matchOp(['<', '<=', '>', '>='])) !== null) {
      const right = this.parseAdditive();
      left = {
        kind: 'BinaryExpr',
        operator: op,
        left,
        right,
        start: left.start,
        end: right.end,
        parenthesized: false,
      };
    }
    return left;
  }

  private parseAdditive(): AstNode {
    let left = this.parseMultiplicative();
    let op: BinaryOperator | null;
    while ((op = this.matchOp(['+', '-'])) !== null) {
      const right = this.parseMultiplicative();
      left = {
        kind: 'BinaryExpr',
        operator: op,
        left,
        right,
        start: left.start,
        end: right.end,
        parenthesized: false,
      };
    }
    return left;
  }

  private parseMultiplicative(): AstNode {
    let left = this.parseUnary();
    let op: BinaryOperator | null;
    while ((op = this.matchOp(['*', '/', '%'])) !== null) {
      const right = this.parseUnary();
      left = {
        kind: 'BinaryExpr',
        operator: op,
        left,
        right,
        start: left.start,
        end: right.end,
        parenthesized: false,
      };
    }
    return left;
  }

  private parseUnary(): AstNode {
    const tok = this.peek();
    if (
      tok.kind === 'Operator' &&
      (tok.value === '-' || tok.value === '+' || tok.value === '!')
    ) {
      this.consume();
      const argument = this.parseUnary();
      return {
        kind: 'UnaryExpr',
        operator: tok.value,
        argument,
        start: tok.start,
        end: argument.end,
        parenthesized: false,
      };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): AstNode {
    let expr = this.parsePrimary();

    while (true) {
      if (this.matchPunct('(')) {
        const args: AstNode[] = [];
        if (this.peek().kind !== 'Punctuation' || this.peek().value !== ')') {
          while (true) {
            args.push(this.parseConditional());
            if (!this.matchPunct(',')) break;
            if (this.peek().kind === 'Punctuation' && this.peek().value === ')') {
              break;
            }
          }
        }
        const close = this.expectPunct(')', 'after function arguments');
        expr = {
          kind: 'CallExpr',
          callee: expr,
          args,
          start: expr.start,
          end: close.end,
          parenthesized: false,
        };
        continue;
      }

      if (this.matchPunct('[')) {
        const index = this.parseConditional();
        const close = this.expectPunct(']', 'after array index');
        expr = {
          kind: 'IndexExpr',
          object: expr,
          index,
          start: expr.start,
          end: close.end,
          parenthesized: false,
        };
        continue;
      }

      if (this.matchPunct('.')) {
        const propTok = this.peek();
        if (propTok.kind !== 'Identifier') {
          throw new FormulaParseError(
            'Expected property name after "."',
            propTok.start,
            Math.max(propTok.end, propTok.start + 1)
          );
        }
        this.consume();
        expr = {
          kind: 'MemberExpr',
          object: expr,
          property: propTok.value,
          propertyStart: propTok.start,
          propertyEnd: propTok.end,
          start: expr.start,
          end: propTok.end,
          parenthesized: false,
        };
        continue;
      }

      break;
    }

    return expr;
  }

  private parsePrimary(): AstNode {
    const tok = this.peek();

    if (tok.kind === 'Number') {
      this.consume();
      const num = Number(tok.value);
      if (Number.isNaN(num)) {
        throw new FormulaParseError(
          `Invalid numeric literal '${tok.value}'`,
          tok.start,
          tok.end
        );
      }
      return {
        kind: 'NumberLiteral',
        value: num,
        start: tok.start,
        end: tok.end,
        parenthesized: false,
      };
    }

    if (tok.kind === 'String') {
      this.consume();
      return {
        kind: 'StringLiteral',
        value: tok.value,
        quote: tok.quote ?? "'",
        innerStart: tok.innerStart ?? tok.start + 1,
        start: tok.start,
        end: tok.end,
        parenthesized: false,
      };
    }

    if (tok.kind === 'Boolean') {
      this.consume();
      return {
        kind: 'BooleanLiteral',
        value: tok.value === 'true',
        start: tok.start,
        end: tok.end,
        parenthesized: false,
      };
    }

    if (tok.kind === 'Identifier') {
      this.consume();
      return {
        kind: 'Identifier',
        name: tok.value,
        start: tok.start,
        end: tok.end,
        parenthesized: false,
      };
    }

    if (this.matchPunct('(')) {
      const inner = this.parseConditional();
      const close = this.expectPunct(')', 'to close parenthesized expression');
      return {
        ...inner,
        start: tok.start,
        end: close.end,
        parenthesized: true,
      };
    }

    if (this.matchPunct('[')) {
      const elements: AstNode[] = [];
      if (this.peek().kind !== 'Punctuation' || this.peek().value !== ']') {
        while (true) {
          elements.push(this.parseConditional());
          if (!this.matchPunct(',')) break;
          if (this.peek().kind === 'Punctuation' && this.peek().value === ']') {
            break;
          }
        }
      }
      const close = this.expectPunct(']', 'to close array literal');
      return {
        kind: 'ArrayLiteral',
        elements,
        start: tok.start,
        end: close.end,
        parenthesized: false,
      };
    }

    throw new FormulaParseError(
      tok.kind === 'EOF'
        ? 'Unexpected end of expression'
        : `Unexpected token '${tok.value}'`,
      tok.start,
      Math.max(tok.end, tok.start + 1)
    );
  }
}

const astCache = new Map<string, AstNode>();

export function parseFormula(expression: string): AstNode {
  const cached = astCache.get(expression);
  if (cached) return cached;
  const tokens = tokenizeFormula(expression);
  const parser = new FormulaParser(tokens);
  const ast = parser.parseRoot();
  if (astCache.size > 4096) {
    astCache.clear();
  }
  astCache.set(expression, ast);
  return ast;
}
