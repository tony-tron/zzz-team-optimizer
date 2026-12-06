import { describe, expect, it } from 'vitest';
import { computeValueDiff, tokenizeFormulaOrText } from '@/schema';
import type { EffectBlock } from '@/types';

describe('computeValueDiff — Inline Formula Token, Numeric & EffectBlock Diffs', () => {
  it('formats numeric deltas as prevBase -> newBase (yours: value)', () => {
    const diff = computeValueDiff(2.5, 3.0, 2.75);
    expect(diff.kind).toBe('number');
    if (diff.kind !== 'number') return;

    expect(diff.prevBase).toBe(2.5);
    expect(diff.newBase).toBe(3);
    expect(diff.userValue).toBe(2.75);
    expect(diff.baseDelta).toBe(0.5);
    expect(diff.userDeltaFromNewBase).toBe(-0.25);
    expect(diff.formatted).toBe('2.5 -> 3 (yours: 2.75)');
  });

  it('produces token-level inline diffs for formula expressions', () => {
    const tokens = tokenizeFormulaOrText("PerChar('electric*0.25') + CritDamageBenefit*0.05");
    expect(tokens).toContain('PerChar');
    expect(tokens).toContain('electric');
    expect(tokens).toContain('0.25');
    expect(tokens).toContain('CritDamageBenefit');

    const diff = computeValueDiff(
      "PerChar('electric*defShredBenefit*0.25') + CritDamageBenefit*0.05",
      "PerChar('electric*defShredBenefit*0.35') + CritDamageBenefit*0.10",
      "PerChar('electric*defShredBenefit*0.30') + CritDamageBenefit*0.05"
    );

    expect(diff.kind).toBe('string');
    if (diff.kind !== 'string') return;

    const removed = diff.upstreamTokens
      .filter((t) => t.status === 'removed')
      .map((t) => t.value);
    const added = diff.upstreamTokens
      .filter((t) => t.status === 'added')
      .map((t) => t.value);

    expect(removed).toEqual(['0.25', '0.05']);
    expect(added).toEqual(['0.35', '0.10']);

    const unchangedText = diff.upstreamTokens
      .filter((t) => t.status === 'unchanged')
      .map((t) => t.value)
      .join('');
    expect(unchangedText).toContain('CritDamageBenefit*');

    // User vs newBase diff highlights 0.35->0.30 and 0.10->0.05
    expect(
      diff.userVsNewBaseTokens
        .filter((t) => t.status === 'added')
        .map((t) => t.value)
    ).toEqual(['0.30', '0.05']);
  });

  it('produces item-by-item EffectBlock[] diffs with nested formula & stat diffs', () => {
    const prevBlocks: EffectBlock[] = [
      { type: 'flat', value: 1.0 },
      { type: 'formula', expression: 'EtherDamage / Max(2, FieldTime)' },
      {
        type: 'statEffect',
        scope: 'team',
        stat: 'atkPct',
        amount: 20,
      },
    ];
    const newBlocks: EffectBlock[] = [
      { type: 'flat', value: 1.0 },
      { type: 'formula', expression: 'EtherDamage / Max(1.5, FieldTime)' },
      {
        type: 'statEffect',
        scope: 'team',
        stat: 'atkPct',
        amount: 25,
      },
      {
        type: 'elementMod',
        weak: ['Ether'],
        resistant: ['Physical'],
      },
    ];
    const userBlocks: EffectBlock[] = [
      { type: 'flat', value: 1.0 },
      { type: 'formula', expression: 'EtherDamage / Max(2, FieldTime) + 0.25' },
      {
        type: 'statEffect',
        scope: 'team',
        stat: 'atkPct',
        amount: 30,
      },
    ];

    const diff = computeValueDiff(prevBlocks, newBlocks, userBlocks);
    expect(diff.kind).toBe('effectBlocks');
    if (diff.kind !== 'effectBlocks') return;

    expect(diff.items).toHaveLength(4);
    expect(diff.items[0]?.status).toBe('unchanged');
    expect(diff.items[1]?.status).toBe('modified');
    expect(diff.items[1]?.expressionDiff?.upstreamTokens.some((t) => t.value === '1.5' && t.status === 'added')).toBe(
      true
    );
    expect(diff.items[2]?.status).toBe('modified');
    expect(diff.items[2]?.numericDiff?.formatted).toBe('20 -> 25 (yours: 30)');
    expect(diff.items[3]?.status).toBe('added');
    expect(diff.items[3]?.summary).toContain('elementMod');
  });

  it('diffs string arrays (tags) cleanly', () => {
    const diff = computeValueDiff(
      ['EtherVeil'],
      ['EtherVeil', 'Abloom'],
      ['EtherVeil', 'PolarDisorder']
    );
    expect(diff.kind).toBe('stringArray');
    if (diff.kind !== 'stringArray') return;

    expect(diff.addedInUpstream).toEqual(['Abloom']);
    expect(diff.removedInUpstream).toEqual([]);
    expect(diff.addedByUser).toEqual(['PolarDisorder']);
    expect(diff.removedByUser).toEqual(['Abloom']);
  });
});
