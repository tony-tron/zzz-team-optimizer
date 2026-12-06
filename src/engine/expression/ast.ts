export type UnaryOperator = '-' | '+' | '!';

export type BinaryOperator =
  | '+'
  | '-'
  | '*'
  | '/'
  | '%'
  | '<'
  | '<='
  | '>'
  | '>='
  | '=='
  | '!='
  | '==='
  | '!=='
  | '&&'
  | '||';

export interface AstBase {
  start: number;
  end: number;
  parenthesized: boolean;
}

export interface NumberLiteralNode extends AstBase {
  kind: 'NumberLiteral';
  value: number;
}

export interface StringLiteralNode extends AstBase {
  kind: 'StringLiteral';
  value: string;
  quote: "'" | '"';
  /** Start offset of inner string content (after opening quote) in source. */
  innerStart: number;
}

export interface BooleanLiteralNode extends AstBase {
  kind: 'BooleanLiteral';
  value: boolean;
}

export interface IdentifierNode extends AstBase {
  kind: 'Identifier';
  name: string;
}

export interface ArrayLiteralNode extends AstBase {
  kind: 'ArrayLiteral';
  elements: AstNode[];
}

export interface UnaryExprNode extends AstBase {
  kind: 'UnaryExpr';
  operator: UnaryOperator;
  argument: AstNode;
}

export interface BinaryExprNode extends AstBase {
  kind: 'BinaryExpr';
  operator: BinaryOperator;
  left: AstNode;
  right: AstNode;
}

export interface ConditionalExprNode extends AstBase {
  kind: 'ConditionalExpr';
  test: AstNode;
  consequent: AstNode;
  alternate: AstNode;
}

export interface MemberExprNode extends AstBase {
  kind: 'MemberExpr';
  object: AstNode;
  property: string;
  propertyStart: number;
  propertyEnd: number;
}

export interface IndexExprNode extends AstBase {
  kind: 'IndexExpr';
  object: AstNode;
  index: AstNode;
}

export interface CallExprNode extends AstBase {
  kind: 'CallExpr';
  callee: AstNode;
  args: AstNode[];
}

export type AstNode =
  | NumberLiteralNode
  | StringLiteralNode
  | BooleanLiteralNode
  | IdentifierNode
  | ArrayLiteralNode
  | UnaryExprNode
  | BinaryExprNode
  | ConditionalExprNode
  | MemberExprNode
  | IndexExprNode
  | CallExprNode;
