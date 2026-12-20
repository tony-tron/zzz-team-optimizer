import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  CANONICAL_CHARACTERS,
  CANONICAL_ROTATIONS,
  CANONICAL_SAMPLE_BUFFS,
} from '@/data';
import {
  ATTRIBUTES,
  type EffectBlock,
  type FormulaScope,
  type OverrideConflict,
} from '@/types';
import {
  ConflictDiffCard,
  DEFAULT_FORMULA_SYMBOL_DOCS,
  EffectBlockCard,
  EffectBlockListEditor,
  ElementWeaknessBar,
  FormulaChipBar,
  SampleBuffPicker,
  applyDiagnosticSuggestion,
  buildCompiledEffectPreviewFallback,
  buildFormulaChipCatalog,
  buildFullBossEffectsPayload,
  computeEffectBlockDiff,
  computeInlineTokenDiff,
  convertEffectBlock,
  createDefaultElementModBlock,
  createDefaultFlatBlock,
  createDefaultFormulaBlock,
  createDefaultStatEffectBlock,
  createDefaultTrigger,
  cycleAttributeModifier,
  filterAutocompleteChips,
  filterSampleBuffs,
  formatStatEffectSummary,
  getChipInsertPayload,
  groupSampleBuffsByBoss,
  insertFormulaChip,
  lintFormulaFallback,
  reorderEffectBlocks,
  replaceIdentifierAtCursor,
  sanitizeElementModifiers,
  toggleResistantAttribute,
  toggleWeakAttribute,
  tokenizeFormula,
} from '../index';

describe('Formula Tokenizer & Chip Insertion Helpers', () => {
  it('tokenizes complex ZZZ formulas losslessly without eval', () => {
    const expr =
      "Tags.includes('EtherVeil') * (AttackBenefit * 0.5 + .25) + PerChar('atkBenefit * 0.2') + (NumDefensiveAssist >= 2)";
    const tokens = tokenizeFormula(expr);

    expect(tokens.map((t) => t.text).join('')).toBe(expr);
    expect(tokens.some((t) => t.kind === 'function' && t.text === 'Tags.includes')).toBe(
      true
    );
    expect(tokens.some((t) => t.kind === 'function' && t.text === 'PerChar')).toBe(true);
    expect(tokens.some((t) => t.kind === 'identifier' && t.text === 'AttackBenefit')).toBe(
      true
    );
    expect(tokens.some((t) => t.kind === 'number' && t.text === '0.5')).toBe(true);
    expect(tokens.some((t) => t.kind === 'number' && t.text === '.25')).toBe(true);
    expect(tokens.some((t) => t.kind === 'operator' && t.text === '>=')).toBe(true);
    expect(tokens.some((t) => t.kind === 'string' && t.text === "'EtherVeil'")).toBe(true);
  });

  it('builds chip payloads with accurate cursor placement inside parentheses and quotes', () => {
    const catalog = buildFormulaChipCatalog(DEFAULT_FORMULA_SYMBOL_DOCS, 'team');
    const maxDoc = catalog.find((c) => c.doc.name === 'Max')?.doc;
    const perCharDoc = catalog.find((c) => c.doc.name === 'PerChar')?.doc;
    const sqrtDoc = catalog.find((c) => c.doc.name === 'Sqrt')?.doc;
    const stunMultDoc = catalog.find((c) => c.doc.name === 'StunDamageMultiplier')?.doc;

    expect(maxDoc).toBeDefined();
    expect(perCharDoc).toBeDefined();
    expect(sqrtDoc).toBeDefined();
    expect(stunMultDoc).toBeDefined();

    expect(getChipInsertPayload(maxDoc!)).toEqual({
      insertText: 'Max(, )',
      cursorOffset: 4,
      pillLabel: 'Max( , )',
    });
    expect(getChipInsertPayload(perCharDoc!)).toEqual({
      insertText: "PerChar('')",
      cursorOffset: 9,
      pillLabel: "PerChar('')",
    });
    expect(getChipInsertPayload(sqrtDoc!)).toEqual({
      insertText: 'Sqrt()',
      cursorOffset: 5,
      pillLabel: 'Sqrt( )',
    });
    expect(getChipInsertPayload(stunMultDoc!)).toEqual({
      insertText: 'StunDamageMultiplier()',
      cursorOffset: 21,
      pillLabel: 'StunDamageMultiplier( )',
    });
  });

  it('inserts chips with smart `+` spacing and replaces autocomplete prefixes cleanly', () => {
    // Appending a variable after an operand adds ` + `
    const afterVar = insertFormulaChip('FieldTime', 9, 9, 'StunUptime', 10);
    expect(afterVar.nextValue).toBe('FieldTime + StunUptime');
    expect(afterVar.nextCursor).toBe('FieldTime + StunUptime'.length);

    // Inside empty quotes of PerChar('') inserts without `+`
    const insidePerChar = insertFormulaChip("PerChar('')", 9, 9, 'atkBenefit', 10);
    expect(insidePerChar.nextValue).toBe("PerChar('atkBenefit')");
    expect(insidePerChar.nextCursor).toBe(19);

    // Inside Max(, ) inserts cleanly without `+`
    const insideMax = insertFormulaChip('Max(, )', 4, 4, 'FieldTime', 9);
    expect(insideMax.nextValue).toBe('Max(FieldTime, )');

    // Autocomplete prefix replacement
    const completed = replaceIdentifierAtCursor(
      'TotalAnom * 0.2',
      9,
      'TotalAnomalyDamage',
      18
    );
    expect(completed.nextValue).toBe('TotalAnomalyDamage * 0.2');
    expect(completed.nextCursor).toBe(18);
  });

  it('filters autocomplete suggestions by scope and prefix priority', () => {
    const teamCatalog = buildFormulaChipCatalog(DEFAULT_FORMULA_SYMBOL_DOCS, 'team');
    const teamMatches = filterAutocompleteChips(teamCatalog, 'TotalAnom', 'team');
    expect(teamMatches[0]?.doc.name).toBe('TotalAnomalyDamage');
    expect(teamMatches.some((m) => m.doc.name === 'TotalAnomalyBuildup')).toBe(true);
    expect(teamMatches.some((m) => m.doc.scope === 'perChar')).toBe(false);

    const perCharCatalog = buildFormulaChipCatalog(DEFAULT_FORMULA_SYMBOL_DOCS, 'perChar');
    const perCharMatches = filterAutocompleteChips(perCharCatalog, 'atk', 'perChar');
    expect(perCharMatches[0]?.doc.name).toBe('atkBenefit');
  });

  it('detects precedence traps and supports 1-click suggestion apply', () => {
    const expr = 'CritDamageBenefit * 0.6 + NumDefensiveAssist >= 2';
    const diagnostics = lintFormulaFallback(expr, 'team');
    const precWarn = diagnostics.find((d) => d.code === 'PRECEDENCE_ADD_COMPARISON');

    expect(precWarn).toBeDefined();
    expect(precWarn?.severity).toBe('warning');
    expect(precWarn?.suggestion).toBe('(NumDefensiveAssist >= 2)');

    const fixed = applyDiagnosticSuggestion(expr, precWarn!);
    expect(fixed).toBe('CritDamageBenefit * 0.6 + (NumDefensiveAssist >= 2)');
    expect(lintFormulaFallback(fixed, 'team')).toEqual([]);
  });

  it('detects wrong-scope identifiers inside PerChar and top-level scope, plus syntax errors', () => {
    const nested = lintFormulaFallback("PerChar('attackBenefit * 0.5')", 'team');
    expect(nested.some((d) => d.code === 'WRONG_SCOPE_IDENTIFIER')).toBe(true);
    expect(nested[0]?.suggestion).toBe('atkBenefit');

    const fixedNested = applyDiagnosticSuggestion(
      "PerChar('attackBenefit * 0.5')",
      nested[0]!
    );
    expect(fixedNested).toBe("PerChar('atkBenefit * 0.5')");

    const unbalanced = lintFormulaFallback('Max(2, FieldTime', 'team');
    expect(unbalanced.some((d) => d.code === 'SYNTAX_ERROR')).toBe(true);

    const divZero = lintFormulaFallback('AttackBenefit / 0', 'team');
    expect(divZero.some((d) => d.code === 'POTENTIAL_DIV_BY_ZERO')).toBe(true);

    expect(
      DEFAULT_FORMULA_SYMBOL_DOCS.some(
        (d) =>
          d.name === 'CountChars' ||
          d.name === 'anomalyBuffUptime' ||
          d.name === 'stunBuffUptime' ||
          d.name === 'chainBuffUptime'
      )
    ).toBe(false);

    const unsupportedPerChar = lintFormulaFallback(
      "PerChar('anomalyBuffUptime(15)')",
      'team'
    );
    expect(unsupportedPerChar.some((d) => d.code === 'UNKNOWN_FUNCTION')).toBe(true);
  });

  it('produces zero false-positive errors or warnings across all 201 canonical formulas', () => {
    const exprs: string[] = [];
    const pushBlocks = (blocks: readonly EffectBlock[]) => {
      for (const b of blocks) {
        if (b.type === 'formula') exprs.push(b.expression);
      }
    };
    for (const c of CANONICAL_CHARACTERS) {
      pushBlocks(c.synergyBonus);
      pushBlocks(c.teamSynergy);
    }
    for (const r of CANONICAL_ROTATIONS.rotations) {
      for (const s of r.slots) pushBlocks(s.effects);
      for (const o of r.buffOptions ?? []) pushBlocks(o.effects);
    }
    for (const b of CANONICAL_SAMPLE_BUFFS.buffs) {
      pushBlocks(b.effects);
    }

    expect(exprs.length).toBeGreaterThanOrEqual(150);
    for (const expr of exprs) {
      const diags = lintFormulaFallback(expr, 'team');
      expect(diags, `Unexpected diagnostic for canonical formula: ${expr}`).toEqual([]);
    }
  });
});

describe('ElementWeaknessBar Mutual-Exclusion Logic', () => {
  it('prevents an attribute from being both Weak and Resistant simultaneously', () => {
    // Adding Ice to weak removes Ice from resistant
    const step1 = toggleWeakAttribute(['Fire'], ['Ice', 'Ether'], 'Ice');
    expect(step1.weak).toEqual(['Fire', 'Ice']);
    expect(step1.resistant).toEqual(['Ether']);

    // Adding Fire to resistant removes Fire from weak
    const step2 = toggleResistantAttribute(step1.weak, step1.resistant, 'Fire');
    expect(step2.weak).toEqual(['Ice']);
    expect(step2.resistant).toEqual(['Fire', 'Ether']);

    // Toggling Fire in resistant again clears it
    const step3 = toggleResistantAttribute(step2.weak, step2.resistant, 'Fire');
    expect(step3.weak).toEqual(['Ice']);
    expect(step3.resistant).toEqual(['Ether']);
  });

  it('cycles Neutral -> Weak -> Resistant -> Neutral and sanitizes overlapping input', () => {
    const c1 = cycleAttributeModifier([], [], 'Wind');
    expect(c1).toEqual({ weak: ['Wind'], resistant: [] });

    const c2 = cycleAttributeModifier(c1.weak, c1.resistant, 'Wind');
    expect(c2).toEqual({ weak: [], resistant: ['Wind'] });

    const c3 = cycleAttributeModifier(c2.weak, c2.resistant, 'Wind');
    expect(c3).toEqual({ weak: [], resistant: [] });

    const sanitized = sanitizeElementModifiers(
      ['Lumiflux', 'Physical', 'Lumiflux'],
      ['Physical', 'Ether']
    );
    expect(sanitized.weak).toEqual(['Physical', 'Lumiflux']);
    expect(sanitized.resistant).toEqual(['Ether']);
  });
});

describe('StatEffectBlock & EffectBlock Factory / Conversion Helpers', () => {
  it('creates valid StatEffectBlock and trigger defaults across all 5 trigger kinds', () => {
    const defaultStat = createDefaultStatEffectBlock();
    expect(defaultStat.type).toBe('statEffect');
    expect(defaultStat.scope).toBe('team');
    expect(defaultStat.stat).toBe('dmgBonusPct');
    expect(defaultStat.amount).toBe(25);
    expect(defaultStat.enabled).toBe(true);
    expect(defaultStat.trigger).toEqual({ kind: 'always' });

    const uptimeTrigger = createDefaultTrigger('uptime');
    const stunTrigger = createDefaultTrigger('stunWindow');
    const thresholdTrigger = createDefaultTrigger('squadThreshold');
    const countTableTrigger = createDefaultTrigger('squadCountTable');
    const squadTagTrigger = createDefaultTrigger('squadTag');

    expect(uptimeTrigger).toEqual({
      kind: 'uptime',
      source: 'exSpecial',
      durationSec: 15,
    });
    expect(stunTrigger).toEqual({ kind: 'stunWindow', outsideWindow: false });
    expect(thresholdTrigger).toEqual({
      kind: 'squadThreshold',
      metric: 'defensiveAssist',
      op: '>=',
      value: 2,
    });
    expect(countTableTrigger).toEqual({
      kind: 'squadCountTable',
      specialty: 'Anomaly',
      values: [0, 0, 0.5, 1],
    });
    expect(squadTagTrigger).toEqual({
      kind: 'squadTag',
      tag: 'CounterAssist',
    });
  });

  it('converts between EffectBlock variants and compiles fallback math preview cleanly', () => {
    const statBlock = createDefaultStatEffectBlock({
      id: 'shiyu-wind-res',
      label: 'Ignore 20% Wind RES (15s)',
      scope: 'perMatchingAgent',
      filter: { attributes: ['Wind'] },
      trigger: { kind: 'uptime', source: 'exSpecial', durationSec: 15 },
      stat: 'resShredPct',
      amount: 20,
    });

    const preview = buildCompiledEffectPreviewFallback(statBlock);
    expect(preview.compiledFormula).toBe(
      "EXSpecialBuffUptime(15) * (PerChar('wind * (resShredBenefit * 0.2)'))"
    );

    const converted = convertEffectBlock(statBlock, 'formula');
    expect(converted.type).toBe('formula');
    expect(converted.id).toBe('shiyu-wind-res');
    expect(converted.label).toBe('Ignore 20% Wind RES (15s)');
    if (converted.type === 'formula') {
      expect(converted.expression).toBe(preview.compiledFormula);
    }

    const flat = createDefaultFlatBlock({ id: 'f1', value: -1 });
    const flatToFormula = convertEffectBlock(flat, 'formula');
    expect(flatToFormula.type).toBe('formula');
    if (flatToFormula.type === 'formula') {
      expect(flatToFormula.expression).toBe('-1');
    }

    const reordered = reorderEffectBlocks([flat, statBlock], 0, 1);
    expect(reordered.map((b) => b.id)).toEqual(['shiyu-wind-res', 'f1']);

    const hpBuff = createDefaultStatEffectBlock({
      stat: 'hpPct',
      amount: 30,
      trigger: { kind: 'squadThreshold', metric: 'etherVeil', op: '>', value: 0 },
    });
    expect(buildCompiledEffectPreviewFallback(hpBuff).compiledFormula).toBe(
      '(EtherVeilFocus > 0) * (HPBenefit * 0.6)'
    );

    const tagBuff = createDefaultStatEffectBlock({
      stat: 'flatScore',
      amount: 0.5,
      trigger: { kind: 'squadTag', tag: 'CounterAssist' },
    });
    expect(buildCompiledEffectPreviewFallback(tagBuff).compiledFormula).toBe(
      'Tags.includes("CounterAssist") * (0.5)'
    );

    const perAgentUltBuff = createDefaultStatEffectBlock({
      scope: 'perMatchingAgent',
      stat: 'critDmgPct',
      amount: 40,
      trigger: { kind: 'uptime', source: 'ultimate', durationSec: 30, perAgent: true },
    });
    expect(buildCompiledEffectPreviewFallback(perAgentUltBuff).compiledFormula).toBe(
      "PerChar('ultimateBuffUptime(30) * (critDamageBenefit * 0.4)')"
    );

    const elemPreview = buildCompiledEffectPreviewFallback(
      createDefaultElementModBlock({ weak: ['Ice'], resistant: ['Physical'] })
    );
    expect(elemPreview.compiledFormula).toBe("Buff('ice') + Nerf('physical')");
  });
});

describe('SampleBuffPicker Filtering & Boss Grouping', () => {
  it('filters Stage Buffs vs Boss Mechanics and supports search queries', () => {
    const all = CANONICAL_SAMPLE_BUFFS.buffs;
    const stageBuffs = filterSampleBuffs(all, { category: 'stageBuff' });
    const bossMechs = filterSampleBuffs(all, { category: 'bossMechanic' });

    expect(stageBuffs.length).toBe(89);
    expect(bossMechs.length).toBe(54);

    const butcher = filterSampleBuffs(all, {
      category: 'bossMechanic',
      search: 'Dead End Butcher',
    });
    expect(butcher.length).toBeGreaterThanOrEqual(4);
    expect(butcher.some((b) => b.id === 'dead-end-butcher-elements')).toBe(true);
    expect(butcher.some((b) => b.id === 'dead-end-butcher-mechanics')).toBe(true);
  });

  it('groups presets by bossGroup and builds 1-click Full Boss (Elements + Mechanics) payload', () => {
    const all = CANONICAL_SAMPLE_BUFFS.buffs;
    const bossGroups = groupSampleBuffsByBoss(
      filterSampleBuffs(all, { category: 'bossMechanic' })
    );

    const defilerGroup = bossGroups.find((g) => g.bossGroup === 'the-defiler');
    expect(defilerGroup).toBeDefined();
    expect(defilerGroup?.hasElementMod).toBe(true);
    expect(defilerGroup?.hasMechanics).toBe(true);
    expect(defilerGroup?.hasResistant).toBe(true);
    expect(defilerGroup?.resistantDmgPct).toBe(40);
    expect(defilerGroup?.stunDurationSec).toBe(12);
    expect(defilerGroup?.stunDmgMultPct).toBe(125);
    expect(defilerGroup?.presets).toHaveLength(2);

    const payload = buildFullBossEffectsPayload(all, 'the-defiler');
    expect(payload.weak).toEqual(['Physical', 'Electric']);
    expect(payload.resistant).toEqual(['Ice']);
    expect(payload.resistantDmgPct).toBe(40);
    expect(payload.stunDurationSec).toBe(12);
    expect(payload.stunDmgMultPct).toBe(125);
    expect(payload.effects).toHaveLength(2);
    expect(payload.effects[0]?.type).toBe('elementMod');
    if (payload.effects[0]?.type === 'elementMod') {
      expect(payload.effects[0].resistantDmgPct).toBe(40);
    }
    expect(payload.effects[1]?.type).toBe('formula');
  });
});

describe('ConflictDiffCard Token & Block Diffing Helpers', () => {
  it('computes inline token diffs and EffectBlock array diffs', () => {
    const segs = computeInlineTokenDiff(
      'AttackBenefit * 0.4 + StunUptime * 0.1',
      'AttackBenefit * 0.5 + StunUptime * 0.1'
    );
    expect(segs.some((s) => s.kind === 'removed' && s.text.includes('0.4'))).toBe(true);
    expect(segs.some((s) => s.kind === 'added' && s.text.includes('0.5'))).toBe(true);

    const prevBlocks: EffectBlock[] = [
      createDefaultFormulaBlock({ expression: 'TotalAnomalyDamage * 0.2' }),
    ];
    const nextBlocks: EffectBlock[] = [
      createDefaultFormulaBlock({ expression: 'TotalAnomalyDamage * 0.3' }),
      createDefaultFlatBlock({ value: 0.5 }),
    ];

    const diff = computeEffectBlockDiff(prevBlocks, nextBlocks);
    expect(diff).toHaveLength(2);
    expect(diff[0]?.status).toBe('modified');
    expect(diff[1]?.status).toBe('added');
  });
});

describe('SSR Smoke Rendering of All 6 Effect Components', () => {
  it('renders FormulaChipBar with chips, token highlights, and 1-click diagnostic fix', () => {
    const html = renderToStaticMarkup(
      createElement(FormulaChipBar, {
        value: 'CritDamageBenefit * 0.6 + NumDefensiveAssist >= 2',
        onChange: () => {},
      })
    );
    expect(html).toContain('formula-chip-bar');
    expect(html).toContain('PRECEDENCE_ADD_COMPARISON');
    expect(html).toContain('Apply Fix:');
    expect(html).toContain('(NumDefensiveAssist &gt;= 2)');
    expect(html).toContain('Max( , )');
    expect(html).toContain("PerChar(&#x27;&#x27;)");
  });

  it('renders EffectBlockListEditor & EffectBlockCard for all 4 variants with Compiled Math preview', () => {
    const blocks: EffectBlock[] = [
      createDefaultStatEffectBlock({ stat: 'atkPct', amount: 20 }),
      createDefaultFormulaBlock({ expression: 'DisorderFocus * 0.4' }),
      createDefaultElementModBlock({ weak: ['Fire'], resistant: ['Ice'] }),
      createDefaultFlatBlock({ value: 0.75 }),
    ];

    const html = renderToStaticMarkup(
      createElement(EffectBlockListEditor, {
        blocks,
        onChange: () => {},
        defaultCompiledMath: true,
        onPreviewBlock: (blk) => ({
          compiledFormula: blk.type === 'flat' ? '0.75' : 'PreviewFormula()',
          summary: 'Custom engine preview',
          diagnostics: [],
        }),
      })
    );

    expect(html).toContain('effect-block-list-editor');
    expect(html).toContain('Compiled Math');
    expect(html).toContain('PreviewFormula()');
    expect(html).toContain('4/4 active');
    expect(html).toContain('+ Add Effect');

    // Also render standalone card
    const cardHtml = renderToStaticMarkup(
      createElement(EffectBlockCard, {
        block: blocks[0]!,
        onChange: () => {},
        defaultCompiledMath: true,
        formulaScope: 'team' as FormulaScope,
      })
    );
    expect(cardHtml).toContain('compiled-math-panel');
    expect(cardHtml).toContain('AttackBenefit * 0.5');
    expect(cardHtml).toContain('Field-Time Distributed');
    expect(cardHtml).not.toContain('Self Only');

    const charCardHtml = renderToStaticMarkup(
      createElement(EffectBlockCard, {
        block: blocks[0]!,
        onChange: () => {},
        allowSelfScope: true,
        formulaScope: 'team' as FormulaScope,
      })
    );
    expect(charCardHtml).toContain('Field-Time Distributed');
    expect(charCardHtml).toContain('Self Only');
  });

  it('renders ElementWeaknessBar with all 7 attributes in split and compact modes', () => {
    const splitHtml = renderToStaticMarkup(
      createElement(ElementWeaknessBar, {
        weak: ['Ice', 'Ether'],
        resistant: ['Physical'],
        onChange: () => {},
      })
    );
    for (const attr of ATTRIBUTES) {
      expect(splitHtml).toContain(attr);
    }
    expect(splitHtml).toContain('2 Weak · 1 Resist');

    const compactHtml = renderToStaticMarkup(
      createElement(ElementWeaknessBar, {
        weak: ['Fire'],
        resistant: ['Ice'],
        resistantDmgPct: 40,
        compact: true,
        onChange: () => {},
        onChangeResistantDmgPct: () => {},
      })
    );
    expect(compactHtml).toContain('+W');
    expect(compactHtml).toContain('-R');
    expect(compactHtml).toContain('-40% DMG');
    expect(compactHtml).toContain('data-resist-pct="40"');

    const res40SplitHtml = renderToStaticMarkup(
      createElement(ElementWeaknessBar, {
        weak: ['Fire'],
        resistant: ['Ice'],
        resistantDmgPct: 40,
        onChange: () => {},
        onChangeResistantDmgPct: () => {},
      })
    );
    expect(res40SplitHtml).toContain('RESIST (-40% DMG)');

    const stunDurCardHtml = renderToStaticMarkup(
      createElement(EffectBlockCard, {
        block: createDefaultStatEffectBlock({
          stat: 'stunDmgMultPct',
          amount: 0,
          trigger: { kind: 'stunWindow', windowDurationSec: 15 },
        }),
        onChange: () => {},
      })
    );
    expect(stunDurCardHtml).toContain('Stun Window Duration (s)');
    expect(stunDurCardHtml).toContain('data-stun-window-preset="15"');
    expect(stunDurCardHtml).toContain('In Stun Window (15s)');
  });

  it('renders SampleBuffPicker with Stage Buffs, Boss Mechanics, and Apply Full Boss button', () => {
    const html = renderToStaticMarkup(
      createElement(SampleBuffPicker, {
        presentation: 'inline',
        onApplyEffects: () => {},
      })
    );
    expect(html).toContain('Stage Buffs (89)');
    expect(html).toContain('Boss Mechanics (54)');
    expect(html).toContain('Apply Full Boss (Elements + Mechanics)');
    expect(html).toContain('Newborn Chain - Nameless Kelim');
    expect(html).toContain('40% DMG RES (20% Daze/Anom) · 12s Stun · 125% Mult');
  });

  it('renders ConflictDiffCard for numeric and formula conflicts with all 3 action buttons', () => {
    const numericConflict: OverrideConflict<number> = {
      characterId: 'miyabi',
      fieldPath: 'baseStrength',
      baseAtEdit: 4,
      currentCanonicalBase: 4.5,
      userValue: 4.25,
      editedAt: '2026-12-01',
      upstreamVersion: '3.2.11',
    };
    const numHtml = renderToStaticMarkup(
      createElement(ConflictDiffCard, {
        conflict: numericConflict,
        onKeepMine: () => {},
        onAcceptNewBase: () => {},
        onEdit: () => {},
      })
    );
    expect(numHtml).toContain('Upstream Updated (v3.2.11)');
    expect(numHtml).toContain('(yours: 4.25)');
    expect(numHtml).toContain('Keep Mine');
    expect(numHtml).toContain('Accept New Base');
    expect(numHtml).toContain('Edit');

    const formulaConflict: OverrideConflict<string> = {
      characterId: 'nicole',
      fieldPath: 'teamSynergy.0.expression',
      baseAtEdit: '(DefenseShredBenefit * 1.2) / Max(2, FieldTime)',
      currentCanonicalBase: '(DefenseShredBenefit * 1.5) / Max(2, FieldTime)',
      userValue: '(DefenseShredBenefit * 1.4) / Max(2, FieldTime)',
      editedAt: '2026-12-02',
      upstreamVersion: '3.2.11',
    };
    const formulaHtml = renderToStaticMarkup(
      createElement(ConflictDiffCard, {
        conflict: formulaConflict,
        onKeepMine: () => {},
        onAcceptNewBase: () => {},
        onEdit: () => {},
      })
    );
    expect(formulaHtml).toContain('data-diff-kind="removed"');
    expect(formulaHtml).toContain('data-diff-kind="added"');

    const blockConflict: OverrideConflict<EffectBlock[]> = {
      characterId: 'lucy',
      fieldPath: 'teamSynergy',
      baseAtEdit: [createDefaultStatEffectBlock({ stat: 'atkPct', amount: 15 })],
      currentCanonicalBase: [
        createDefaultStatEffectBlock({ stat: 'atkPct', amount: 20 }),
      ],
      userValue: [createDefaultStatEffectBlock({ stat: 'atkPct', amount: 25 })],
      editedAt: '2026-12-03',
      upstreamVersion: '3.2.11',
    };
    const blockHtml = renderToStaticMarkup(
      createElement(ConflictDiffCard, {
        conflict: blockConflict,
        onKeepMine: () => {},
        onAcceptNewBase: () => {},
        onEdit: () => {},
      })
    );
    expect(blockHtml).toContain('conflict-block-diff');
    expect(blockHtml).toContain('data-block-diff-status="modified"');
  });

  it('detects PRECEDENCE_ADD_TERNARY and applies 1-click fix', () => {
    const expr = '0.2 + (NumAttack >= 2) ? 0.5 : 0';
    const diags = lintFormulaFallback(expr, 'team');
    const tern = diags.find((d) => d.code === 'PRECEDENCE_ADD_TERNARY');
    expect(tern).toBeDefined();
    expect(applyDiagnosticSuggestion(expr, tern!)).toBe(
      '0.2 + ((NumAttack >= 2) ? 0.5 : 0)'
    );
  });

  it('renders same-condition additionalBonuses rows and multi-bonus summaries in EffectBlockCard', () => {
    const multiBlock = createDefaultStatEffectBlock({
      scope: 'team',
      stat: 'stunDmgMultPct',
      amount: 35,
      trigger: {
        kind: 'squadThreshold',
        metric: 'defensiveAssist',
        op: '>=',
        value: 2,
      },
      additionalBonuses: [
        {
          stat: 'lacerationDmgPct',
          amount: 30,
          scope: 'fieldTimeDistributed',
          filter: { attributes: ['Wind'] },
        },
      ],
    });

    const summary = formatStatEffectSummary(multiBlock);
    expect(summary).toContain('Stun Mult% +35%');
    expect(summary).toContain('Laceration% +30% [Field-Time Distributed] (Wind)');

    const html = renderToStaticMarkup(
      createElement(EffectBlockCard, {
        block: multiBlock,
        index: 0,
        formulaScope: 'team',
        onChange: () => {},
        onDelete: () => {},
        onMoveUp: () => {},
        onMoveDown: () => {},
      })
    );

    expect(html).toContain('data-testid="add-same-condition-bonus"');
    expect(html).toContain('data-testid="additional-bonus-row-0"');
    expect(html).toContain('data-testid="additional-bonus-filter-toggle-0"');
    expect(html).toContain('Filter: Wind');
    expect(html).toContain('data-testid="reset-additional-bonus-filter-0"');
    expect(html).toContain('Bonus Stat #2');
    expect(html).toContain('@container');
    expect(html).toContain('@[540px]:grid-cols-3');
    expect(html).toContain('minmax(0,1.25fr)');
    expect(html).not.toContain('sm:grid-cols-[1fr_1fr_1fr_auto]');
  });
});
