/**
 * Multi-word Uint32Array bitset utilities supporting unlimited roster sizes (64, 128, 256+ agents).
 */

export function wordsForCount(count: number): number {
  return Math.max(1, Math.ceil(Math.max(0, count) / 32));
}

export function createMask(wordCount: number): Uint32Array {
  return new Uint32Array(Math.max(1, wordCount));
}

export function setBit(mask: Uint32Array, index: number): void {
  const word = index >>> 5;
  if (word >= mask.length) return;
  mask[word]! |= 1 << (index & 31);
}

export function clearBit(mask: Uint32Array, index: number): void {
  const word = index >>> 5;
  if (word >= mask.length) return;
  mask[word]! &= ~(1 << (index & 31));
}

export function hasBit(mask: Uint32Array, index: number): boolean {
  const word = index >>> 5;
  if (word >= mask.length) return false;
  return (mask[word]! & (1 << (index & 31))) !== 0;
}

export function intersects(a: Uint32Array, b: Uint32Array): boolean {
  const len = Math.min(a.length, b.length);
  for (let w = 0; w < len; w++) {
    if ((a[w]! & b[w]!) !== 0) return true;
  }
  return false;
}

/**
 * Returns true iff every bit set in `subset` is also set in `superset`.
 */
export function isSubset(subset: Uint32Array, superset: Uint32Array): boolean {
  for (let w = 0; w < subset.length; w++) {
    const s = subset[w]!;
    if (s !== 0 && (s & ~(superset[w] ?? 0)) !== 0) {
      return false;
    }
  }
  return true;
}

export function orInto(target: Uint32Array, source: Uint32Array): void {
  const len = Math.min(target.length, source.length);
  for (let w = 0; w < len; w++) {
    target[w]! |= source[w]!;
  }
}

export function cloneMask(mask: Uint32Array): Uint32Array {
  return new Uint32Array(mask);
}

export function popCount(mask: Uint32Array): number {
  let count = 0;
  for (let w = 0; w < mask.length; w++) {
    let x = mask[w]!;
    while (x !== 0) {
      x &= x - 1;
      count++;
    }
  }
  return count;
}

export function maskFromIndices(
  indices: Iterable<number>,
  wordCount: number
): Uint32Array {
  const mask = createMask(wordCount);
  for (const idx of indices) {
    if (idx >= 0) setBit(mask, idx);
  }
  return mask;
}
