import type { Character, EffectBlock, UserProfile } from '@/types';
import {
  deepEqualValues,
  formatCharacterKeyOrder,
  isFiniteNumber,
  isPlainObject,
} from './characterPaths';
import { applyCharacterOverrides, type CharacterOverridesMap } from './overrides';
import {
  createDefaultUserProfile,
  CURRENT_USER_SCHEMA_VERSION,
  migrateUserProfile,
  type MigrateUserProfileOptions,
} from './schemaEvolution';

export interface DiffToken {
  value: string;
  status: 'unchanged' | 'added' | 'removed';
}

export interface NumericValueDiff {
  kind: 'number';
  prevBase: number | null;
  newBase: number | null;
  userValue: number | null;
  baseDelta: number | null;
  userDeltaFromNewBase: number | null;
  formatted: string;
}

export interface StringValueDiff {
  kind: 'string';
  prevBase: string;
  newBase: string;
  userValue: string;
  upstreamTokens: DiffToken[];
  userVsNewBaseTokens: DiffToken[];
  userVsPrevBaseTokens: DiffToken[];
  formatted: string;
}

export interface EffectBlockDiffItem {
  index: number;
  status: 'unchanged' | 'added' | 'removed' | 'modified';
  prevBaseBlock?: EffectBlock;
  newBaseBlock?: EffectBlock;
  userBlock?: EffectBlock;
  userDiffersFromNewBase: boolean;
  expressionDiff?: StringValueDiff;
  numericDiff?: NumericValueDiff;
  summary: string;
}

export interface EffectBlocksValueDiff {
  kind: 'effectBlocks';
  prevBase: EffectBlock[];
  newBase: EffectBlock[];
  userValue: EffectBlock[];
  items: EffectBlockDiffItem[];
  formatted: string;
}

export interface StringArrayValueDiff {
  kind: 'stringArray';
  prevBase: string[];
  newBase: string[];
  userValue: string[];
  addedInUpstream: string[];
  removedInUpstream: string[];
  addedByUser: string[];
  removedByUser: string[];
  tokens: DiffToken[];
  formatted: string;
}

export interface BooleanValueDiff {
  kind: 'boolean';
  prevBase: boolean | null;
  newBase: boolean | null;
  userValue: boolean | null;
  formatted: string;
}

export interface JsonValueDiff {
  kind: 'json';
  prevBase: unknown;
  newBase: unknown;
  userValue: unknown;
  tokens: DiffToken[];
  formatted: string;
}

export type ValueDiffResult =
  | NumericValueDiff
  | StringValueDiff
  | EffectBlocksValueDiff
  | StringArrayValueDiff
  | BooleanValueDiff
  | JsonValueDiff;

export interface ImportUserProfileResult {
  profile: UserProfile;
  warnings: string[];
  error?: string;
}

const FORMULA_TOKEN_RE =
  /([A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)?|>=|<=|==|!=|&&|\|\||\s+|.)/g;

function formatNumberDisplay(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'none';
  if (!Number.isFinite(value)) return String(value);
  return Number(value.toFixed(6)).toString();
}

export function tokenizeFormulaOrText(text: string): string[] {
  if (text.length === 0) return [];
  const matches = text.match(FORMULA_TOKEN_RE);
  return matches ?? [text];
}

/**
 * Computes an exact LCS token diff between two token sequences.
 */
export function diffTokenSequences(
  prevTokens: readonly string[],
  nextTokens: readonly string[]
): DiffToken[] {
  const m = prevTokens.length;
  const n = nextTokens.length;

  // Guard pathological huge strings cleanly
  if (m * n > 250_000) {
    const out: DiffToken[] = [];
    if (m > 0) out.push({ value: prevTokens.join(''), status: 'removed' });
    if (n > 0) out.push({ value: nextTokens.join(''), status: 'added' });
    return out;
  }

  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));

  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = n - 1; j >= 0; j -= 1) {
      if (prevTokens[i] === nextTokens[j]) {
        row[j] = nextRow[j + 1]! + 1;
      } else {
        const down = nextRow[j]!;
        const right = row[j + 1]!;
        row[j] = down >= right ? down : right;
      }
    }
  }

  const result: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (prevTokens[i] === nextTokens[j]) {
      result.push({ value: prevTokens[i]!, status: 'unchanged' });
      i += 1;
      j += 1;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      result.push({ value: prevTokens[i]!, status: 'removed' });
      i += 1;
    } else {
      result.push({ value: nextTokens[j]!, status: 'added' });
      j += 1;
    }
  }

  while (i < m) {
    result.push({ value: prevTokens[i]!, status: 'removed' });
    i += 1;
  }
  while (j < n) {
    result.push({ value: nextTokens[j]!, status: 'added' });
    j += 1;
  }

  return result;
}

function computeNumericDiff(
  baseAtEdit: unknown,
  newBase: unknown,
  userValue: unknown
): NumericValueDiff {
  const prevNum = isFiniteNumber(baseAtEdit) ? baseAtEdit : null;
  const newNum = isFiniteNumber(newBase) ? newBase : null;
  const userNum = isFiniteNumber(userValue) ? userValue : null;

  const baseDelta =
    prevNum !== null && newNum !== null ? Number((newNum - prevNum).toFixed(6)) : null;
  const userDeltaFromNewBase =
    newNum !== null && userNum !== null ? Number((userNum - newNum).toFixed(6)) : null;

  return {
    kind: 'number',
    prevBase: prevNum,
    newBase: newNum,
    userValue: userNum,
    baseDelta,
    userDeltaFromNewBase,
    formatted: `${formatNumberDisplay(prevNum)} -> ${formatNumberDisplay(newNum)} (yours: ${formatNumberDisplay(userNum)})`,
  };
}

function computeStringDiff(
  baseAtEdit: string,
  newBase: string,
  userValue: string
): StringValueDiff {
  const prevTokens = tokenizeFormulaOrText(baseAtEdit);
  const newTokens = tokenizeFormulaOrText(newBase);
  const userTokens = tokenizeFormulaOrText(userValue);

  return {
    kind: 'string',
    prevBase: baseAtEdit,
    newBase,
    userValue,
    upstreamTokens: diffTokenSequences(prevTokens, newTokens),
    userVsNewBaseTokens: diffTokenSequences(newTokens, userTokens),
    userVsPrevBaseTokens: diffTokenSequences(prevTokens, userTokens),
    formatted: `${baseAtEdit || '(empty)'} -> ${newBase || '(empty)'} (yours: ${userValue || '(empty)'})`,
  };
}

function describeEffectBlock(block: EffectBlock): string {
  switch (block.type) {
    case 'flat':
      return `flat(${formatNumberDisplay(block.value)})`;
    case 'formula':
      return `formula(${block.expression})`;
    case 'elementMod':
      return `elementMod(weak: [${block.weak.join(', ')}], resistant: [${block.resistant.join(', ')}])`;
    case 'statEffect':
      return `statEffect(${block.scope} ${block.stat} ${formatNumberDisplay(block.amount)})`;
  }
}

function isEffectBlockArrayCandidate(value: unknown): value is EffectBlock[] {
  if (!Array.isArray(value)) return false;
  return value.every(
    (item) =>
      isPlainObject(item) &&
      typeof item.type === 'string' &&
      ['flat', 'elementMod', 'statEffect', 'formula'].includes(item.type)
  );
}

function computeEffectBlocksDiff(
  prevBase: EffectBlock[],
  newBase: EffectBlock[],
  userValue: EffectBlock[]
): EffectBlocksValueDiff {
  const maxLen = Math.max(prevBase.length, newBase.length, userValue.length);
  const items: EffectBlockDiffItem[] = [];

  for (let i = 0; i < maxLen; i += 1) {
    const prevBlock = prevBase[i];
    const newBlock = newBase[i];
    const userBlock = userValue[i];
    const userDiffersFromNewBase = !deepEqualValues(newBlock, userBlock);

    if (prevBlock && !newBlock) {
      items.push({
        index: i,
        status: 'removed',
        prevBaseBlock: prevBlock,
        ...(userBlock ? { userBlock } : {}),
        userDiffersFromNewBase,
        summary: `Block #${i + 1} removed upstream: ${describeEffectBlock(prevBlock)}`,
      });
      continue;
    }

    if (!prevBlock && newBlock) {
      items.push({
        index: i,
        status: 'added',
        newBaseBlock: newBlock,
        ...(userBlock ? { userBlock } : {}),
        userDiffersFromNewBase,
        summary: `Block #${i + 1} added upstream: ${describeEffectBlock(newBlock)}`,
      });
      continue;
    }

    if (!prevBlock && !newBlock) {
      items.push({
        index: i,
        status: 'unchanged',
        ...(userBlock ? { userBlock } : {}),
        userDiffersFromNewBase,
        summary: userBlock
          ? `Block #${i + 1} added locally by user: ${describeEffectBlock(userBlock)}`
          : `Block #${i + 1} unchanged`,
      });
      continue;
    }

    // Both prevBlock and newBlock exist
    const unchangedUpstream = deepEqualValues(prevBlock, newBlock);
    let expressionDiff: StringValueDiff | undefined;
    let numericDiff: NumericValueDiff | undefined;

    if (prevBlock!.type === 'formula' && newBlock!.type === 'formula') {
      const userExpr = userBlock?.type === 'formula' ? userBlock.expression : '';
      expressionDiff = computeStringDiff(
        prevBlock!.expression,
        newBlock!.expression,
        userExpr
      );
    } else if (prevBlock!.type === 'flat' && newBlock!.type === 'flat') {
      const userFlat = userBlock?.type === 'flat' ? userBlock.value : undefined;
      numericDiff = computeNumericDiff(prevBlock!.value, newBlock!.value, userFlat);
    } else if (prevBlock!.type === 'statEffect' && newBlock!.type === 'statEffect') {
      const userAmount = userBlock?.type === 'statEffect' ? userBlock.amount : undefined;
      numericDiff = computeNumericDiff(prevBlock!.amount, newBlock!.amount, userAmount);
    }

    const status: EffectBlockDiffItem['status'] = unchangedUpstream
      ? 'unchanged'
      : 'modified';

    const summary =
      status === 'unchanged'
        ? `Block #${i + 1} unchanged (${describeEffectBlock(newBlock!)})`
        : expressionDiff
          ? `Block #${i + 1} formula: ${expressionDiff.formatted}`
          : numericDiff && prevBlock!.type === newBlock!.type
            ? `Block #${i + 1} (${newBlock!.type}): ${numericDiff.formatted}`
            : `Block #${i + 1}: ${describeEffectBlock(prevBlock!)} -> ${describeEffectBlock(newBlock!)}`;

    items.push({
      index: i,
      status,
      prevBaseBlock: prevBlock,
      newBaseBlock: newBlock,
      ...(userBlock ? { userBlock } : {}),
      userDiffersFromNewBase,
      ...(expressionDiff ? { expressionDiff } : {}),
      ...(numericDiff ? { numericDiff } : {}),
      summary,
    });
  }

  return {
    kind: 'effectBlocks',
    prevBase,
    newBase,
    userValue,
    items,
    formatted: items.map((item) => item.summary).join(' | ') || '(empty)',
  };
}

function computeStringArrayDiff(
  prevBase: string[],
  newBase: string[],
  userValue: string[]
): StringArrayValueDiff {
  const prevSet = new Set(prevBase);
  const newSet = new Set(newBase);
  const userSet = new Set(userValue);

  const addedInUpstream = newBase.filter((item) => !prevSet.has(item));
  const removedInUpstream = prevBase.filter((item) => !newSet.has(item));
  const addedByUser = userValue.filter((item) => !newSet.has(item));
  const removedByUser = newBase.filter((item) => !userSet.has(item));

  return {
    kind: 'stringArray',
    prevBase,
    newBase,
    userValue,
    addedInUpstream,
    removedInUpstream,
    addedByUser,
    removedByUser,
    tokens: diffTokenSequences(prevBase, newBase),
    formatted: `[${prevBase.join(', ')}] -> [${newBase.join(', ')}] (yours: [${userValue.join(', ')}])`,
  };
}

/**
 * Computes structured inline token diffs, numeric delta formatting (`prevBase -> newBase (yours: value)`),
 * string-array diffs, or item-by-item `EffectBlock[]` diffs for conflict resolution UIs.
 */
export function computeValueDiff(
  baseAtEdit: unknown,
  newBase: unknown,
  userValue: unknown
): ValueDiffResult {
  const sampleValues = [baseAtEdit, newBase, userValue].filter(
    (v) => v !== undefined && v !== null
  );

  // Number
  if (sampleValues.length > 0 && sampleValues.every((v) => isFiniteNumber(v))) {
    return computeNumericDiff(baseAtEdit, newBase, userValue);
  }

  // String / Formula
  if (sampleValues.length > 0 && sampleValues.every((v) => typeof v === 'string')) {
    return computeStringDiff(
      typeof baseAtEdit === 'string' ? baseAtEdit : '',
      typeof newBase === 'string' ? newBase : '',
      typeof userValue === 'string' ? userValue : ''
    );
  }

  // Boolean
  if (sampleValues.length > 0 && sampleValues.every((v) => typeof v === 'boolean')) {
    const prevBool = typeof baseAtEdit === 'boolean' ? baseAtEdit : null;
    const newBool = typeof newBase === 'boolean' ? newBase : null;
    const userBool = typeof userValue === 'boolean' ? userValue : null;
    return {
      kind: 'boolean',
      prevBase: prevBool,
      newBase: newBool,
      userValue: userBool,
      formatted: `${String(prevBool ?? 'none')} -> ${String(newBool ?? 'none')} (yours: ${String(userBool ?? 'none')})`,
    };
  }

  // EffectBlock[] (note: check before generic string[], and treat empty arrays as EffectBlock[] if another is non-empty EffectBlock[])
  if (
    sampleValues.length > 0 &&
    sampleValues.every((v) => isEffectBlockArrayCandidate(v)) &&
    sampleValues.some((v) => (v as EffectBlock[]).length > 0)
  ) {
    return computeEffectBlocksDiff(
      Array.isArray(baseAtEdit) ? (baseAtEdit as EffectBlock[]) : [],
      Array.isArray(newBase) ? (newBase as EffectBlock[]) : [],
      Array.isArray(userValue) ? (userValue as EffectBlock[]) : []
    );
  }

  // string[] (tags)
  if (
    sampleValues.length > 0 &&
    sampleValues.every((v) => Array.isArray(v) && v.every((el) => typeof el === 'string'))
  ) {
    return computeStringArrayDiff(
      Array.isArray(baseAtEdit) ? (baseAtEdit as string[]) : [],
      Array.isArray(newBase) ? (newBase as string[]) : [],
      Array.isArray(userValue) ? (userValue as string[]) : []
    );
  }

  // Fallback JSON diff
  const prevJson = JSON.stringify(baseAtEdit ?? null, null, 2);
  const newJson = JSON.stringify(newBase ?? null, null, 2);
  const userJson = JSON.stringify(userValue ?? null, null, 2);
  return {
    kind: 'json',
    prevBase: baseAtEdit,
    newBase,
    userValue,
    tokens: diffTokenSequences(tokenizeFormulaOrText(prevJson), tokenizeFormulaOrText(newJson)),
    formatted: `${prevJson} -> ${newJson} (yours: ${userJson})`,
  };
}

/**
 * Exports a complete `UserProfile` as 2-space indented JSON.
 */
export function exportUserProfileJson(profile: UserProfile): string {
  return `${JSON.stringify(profile, null, 2)}\n`;
}

/**
 * Imports a JSON string into a validated, schema-migrated `UserProfile`.
 * Never throws on malformed JSON — returns safe fallback defaults with diagnostics.
 */
export function importUserProfileJson(
  jsonText: string,
  options: MigrateUserProfileOptions = {}
): ImportUserProfileResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const fallback = createDefaultUserProfile(options.now);
    return {
      profile: fallback,
      warnings: [`Invalid JSON syntax: ${message}`],
      error: `Invalid JSON syntax: ${message}`,
    };
  }

  const migrated = migrateUserProfile(parsed, options);
  return {
    profile: migrated.profile,
    warnings: migrated.warnings,
  };
}

/**
 * Exports only the user's sparse overrides (and schemaVersion) as 2-space indented JSON.
 */
export function exportOverridesOnlyJson(
  profileOrOverrides: UserProfile | UserProfile['overrides']
): string {
  const overrides =
    'schemaVersion' in profileOrOverrides
      ? profileOrOverrides.overrides
      : profileOrOverrides;

  return `${JSON.stringify(
    {
      schemaVersion: CURRENT_USER_SCHEMA_VERSION,
      overrides,
    },
    null,
    2
  )}\n`;
}

/**
 * Exports merged canonical `Character[]` formatted with canonical key ordering,
 * 2-space indentation, and trailing newline matching `data/characters.json` for
 * git-first balance PR commits.
 */
export function exportMergedCanonicalCharactersJson(
  charactersOrCanonical: readonly Character[],
  overrides?: CharacterOverridesMap
): string {
  const merged = overrides
    ? applyCharacterOverrides(charactersOrCanonical, overrides).characters
    : charactersOrCanonical;
  const ordered = merged.map((char) => formatCharacterKeyOrder(char));
  return `${JSON.stringify(ordered, null, 2)}\n`;
}
