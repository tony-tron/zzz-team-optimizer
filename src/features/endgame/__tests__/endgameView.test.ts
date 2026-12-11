import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildFullBossEffectsPayload } from '@/components/effects';
import { OptimizerProvider } from '@/context';
import {
  CANONICAL_CHARACTERS,
  CANONICAL_ROTATIONS,
  CANONICAL_SAMPLE_BUFFS,
} from '@/data';
import { createDefaultUserProfile } from '@/schema';
import { UserProfileProvider } from '@/state';
import type { EndgameStageSlot, UserProfile } from '@/types';
import {
  BuffOptionsEditor,
  EndgameView,
  MAX_PINS_PER_STAGE,
  StageSlotCard,
  applySampleBuffToSlot,
  cloneEndgamePreset,
  createBuffOptionFromApplyMeta,
  createDefaultCustomPreset,
  diagnoseEmptySolveResult,
  findCrossStagePinConflicts,
  getCanonicalPresetForMode,
  getLatestEndgameMode,
  getThresholdSimulationPreset,
  isPresetModified,
  isStageSlotModified,
  resizePresetSlots,
  toggleSlotBan,
  toggleSlotPin,
} from '../index';

describe('Endgame Preset Cloning & Custom-Slot Resizing (1..5)', () => {
  it('clones canonical presets without mutating CANONICAL_ROTATIONS and tracks edits', () => {
    const shiyu4 = getCanonicalPresetForMode('shiyu-frontier-4');
    const shiyu5 = getCanonicalPresetForMode('shiyu-frontier-5');
    const deadly = getCanonicalPresetForMode('deadly-assault');
    const threshold = getThresholdSimulationPreset();

    expect(shiyu4.teamCount).toBe(2);
    expect(shiyu4.slots).toHaveLength(2);
    expect(shiyu5.teamCount).toBe(3);
    expect(shiyu5.slots).toHaveLength(3);
    expect(deadly.teamCount).toBe(3);
    expect(deadly.buffOptions?.map((b) => b.name)).toEqual([
      'Temper',
      'Encircle',
      'Blazing Oblivion',
    ]);
    expect(threshold.teamCount).toBe(5);
    expect(threshold.slots).toHaveLength(5);

    // Mutating the clone must not affect canonical data
    const canonicalDeadly = CANONICAL_ROTATIONS.rotations.find(
      (r) => r.id === 'deadly-assault-current'
    )!;
    const deadlyCopy = cloneEndgamePreset(deadly);
    deadlyCopy.slots[0]!.weak.push('Electric');
    deadlyCopy.slots[0]!.name = 'Custom Boss Override';
    expect(canonicalDeadly.slots[0]!.weak).not.toContain('Electric');
    expect(canonicalDeadly.slots[0]!.name).toBe('Newborn Chain - ???');

    expect(isPresetModified(deadly, canonicalDeadly)).toBe(false);
    expect(isPresetModified(deadlyCopy, canonicalDeadly)).toBe(true);
  });

  it('resizes custom slots cleanly across 1..5 while preserving existing slots', () => {
    const base = createDefaultCustomPreset(2);
    base.slots[0] = {
      ...base.slots[0]!,
      name: 'Boss Alpha',
      weak: ['Fire'],
      pinnedCharacterIds: ['miyabi'],
    };
    base.slots[1] = {
      ...base.slots[1]!,
      name: 'Boss Beta',
      resistant: ['Ice'],
      bannedCharacterIds: ['nicole'],
    };

    // Expand 2 -> 5
    const expanded = resizePresetSlots(base, 5);
    expect(expanded.teamCount).toBe(5);
    expect(expanded.slots).toHaveLength(5);
    expect(expanded.slots[0]?.name).toBe('Boss Alpha');
    expect(expanded.slots[0]?.pinnedCharacterIds).toEqual(['miyabi']);
    expect(expanded.slots[1]?.name).toBe('Boss Beta');
    expect(expanded.slots[1]?.bannedCharacterIds).toEqual(['nicole']);
    expect(new Set(expanded.slots.map((s) => s.id)).size).toBe(5);

    // Original preset stays untouched
    expect(base.slots).toHaveLength(2);

    // Shrink 5 -> 3 -> 1
    const shrunk3 = resizePresetSlots(expanded, 3);
    expect(shrunk3.teamCount).toBe(3);
    expect(shrunk3.slots).toHaveLength(3);
    expect(shrunk3.slots[1]?.name).toBe('Boss Beta');

    const shrunk1 = resizePresetSlots(shrunk3, 1);
    expect(shrunk1.teamCount).toBe(1);
    expect(shrunk1.slots).toHaveLength(1);
    expect(shrunk1.slots[0]?.name).toBe('Boss Alpha');

    // Clamps out-of-range counts to 1..5
    expect(resizePresetSlots(base, 0).teamCount).toBe(1);
    expect(resizePresetSlots(base, 99).teamCount).toBe(5);
    expect(resizePresetSlots(base, Number.NaN).teamCount).toBe(3);
  });
});

describe('Per-Stage Pin / Ban Mutual Exclusion & SampleBuffPicker Sync', () => {
  it('enforces mutual exclusion between pinned and banned agents and caps pins at 3', () => {
    let slot: EndgameStageSlot = {
      id: 'slot-1',
      name: 'Stage 1',
      weak: [],
      resistant: [],
      effects: [],
    };

    // Pin 3 agents
    slot = toggleSlotPin(slot, 'miyabi');
    slot = toggleSlotPin(slot, 'yanagi');
    slot = toggleSlotPin(slot, 'astra');
    expect(slot.pinnedCharacterIds).toEqual(['miyabi', 'yanagi', 'astra']);

    // 4th pin is ignored (max 3)
    slot = toggleSlotPin(slot, 'nicole');
    expect(slot.pinnedCharacterIds).toHaveLength(MAX_PINS_PER_STAGE);
    expect(slot.pinnedCharacterIds).not.toContain('nicole');

    // Banning a pinned agent removes it from pinnedCharacterIds
    slot = toggleSlotBan(slot, 'yanagi');
    expect(slot.pinnedCharacterIds).toEqual(['miyabi', 'astra']);
    expect(slot.bannedCharacterIds).toEqual(['yanagi']);

    // Pinning a banned agent removes it from bannedCharacterIds
    slot = toggleSlotPin(slot, 'yanagi');
    expect(slot.pinnedCharacterIds).toEqual(['miyabi', 'astra', 'yanagi']);
    expect(slot.bannedCharacterIds).toBeUndefined();

    // Unpinning all cleans up field
    slot = toggleSlotPin(slot, 'miyabi');
    slot = toggleSlotPin(slot, 'astra');
    slot = toggleSlotPin(slot, 'yanagi');
    expect(slot.pinnedCharacterIds).toBeUndefined();
  });

  it('detects cross-stage pin conflicts across slots', () => {
    const slots: EndgameStageSlot[] = [
      {
        id: 'slot-1',
        name: 'Stage 1',
        weak: [],
        resistant: [],
        effects: [],
        pinnedCharacterIds: ['miyabi', 'astra'],
      },
      {
        id: 'slot-2',
        name: 'Stage 2',
        weak: [],
        resistant: [],
        effects: [],
        pinnedCharacterIds: ['miyabi', 'nicole'],
      },
    ];

    const conflicts = findCrossStagePinConflicts(slots);
    expect(conflicts.size).toBe(1);
    expect(conflicts.get('miyabi')).toEqual([0, 1]);
  });

  it('applies full boss from SampleBuffPicker without duplicating elementMod in slot.effects', () => {
    const slot: EndgameStageSlot = {
      id: 'slot-1',
      name: 'Stage 1',
      weak: ['Fire'],
      resistant: [],
      effects: [{ type: 'flat', value: 1 }],
    };

    const payload = buildFullBossEffectsPayload(
      CANONICAL_SAMPLE_BUFFS.buffs,
      'the-defiler'
    );
    const updated = applySampleBuffToSlot(slot, payload.effects, {
      mode: 'fullBoss',
      label: payload.name,
      presetIds: payload.presets.map((p) => p.id),
      presets: payload.presets,
      bossGroup: 'the-defiler',
      weak: payload.weak,
      resistant: payload.resistant,
    });

    expect(updated.name).toBe('The Defiler');
    expect(updated.bossName).toBe('The Defiler');
    expect(updated.weak).toEqual(['Physical', 'Electric']);
    expect(updated.resistant).toEqual(['Ice']);
    expect(updated.effects.some((e) => e.type === 'elementMod')).toBe(false);
    expect(updated.effects).toHaveLength(1);
    expect(updated.effects[0]?.type).toBe('formula');
  });

  it('diagnoses empty solve results for insufficient built agents and conflicting pins', () => {
    const builtIds = CANONICAL_CHARACTERS.slice(0, 4).map((c) => c.id);
    const diagBuilt = diagnoseEmptySolveResult({
      slots: [
        { id: 's1', name: 'S1', weak: [], resistant: [], effects: [] },
        { id: 's2', name: 'S2', weak: [], resistant: [], effects: [] },
      ],
      characters: CANONICAL_CHARACTERS,
      builtIdSet: new Set(builtIds),
      onlyIncludeBuilt: true,
      onlyIncludeReleased: true,
      candidateTeamsEvaluated: 4,
    });
    expect(diagBuilt.canPreviewAllAgents).toBe(true);
    expect(diagBuilt.reasons.some((r) => r.includes('at least 6'))).toBe(true);

    const diagPins = diagnoseEmptySolveResult({
      slots: [
        {
          id: 's1',
          name: 'S1',
          weak: [],
          resistant: [],
          effects: [],
          pinnedCharacterIds: [CANONICAL_CHARACTERS[0]!.id],
        },
        {
          id: 's2',
          name: 'S2',
          weak: [],
          resistant: [],
          effects: [],
          pinnedCharacterIds: [CANONICAL_CHARACTERS[0]!.id],
        },
      ],
      characters: CANONICAL_CHARACTERS,
      builtIdSet: new Set(CANONICAL_CHARACTERS.map((c) => c.id)),
      onlyIncludeBuilt: false,
      onlyIncludeReleased: false,
      candidateTeamsEvaluated: 100,
    });
    expect(diagPins.hasPinBanIssues).toBe(true);
    expect(diagPins.reasons.some((r) => r.includes('multiple stages'))).toBe(true);
  });

  it('detects per-stage slot edits and converts SampleBuffPicker selections to SelectableBuffOption', () => {
    const shiyu4 = getCanonicalPresetForMode('shiyu-frontier-4');
    const baselineSlot = shiyu4.slots[0]!;
    const editedSlot: EndgameStageSlot = {
      ...baselineSlot,
      weak: ['Fire'],
    };

    expect(isStageSlotModified(baselineSlot, baselineSlot)).toBe(false);
    expect(isStageSlotModified(editedSlot, baselineSlot)).toBe(true);

    const payload = buildFullBossEffectsPayload(
      CANONICAL_SAMPLE_BUFFS.buffs,
      'the-defiler'
    );
    const buffOpt = createBuffOptionFromApplyMeta(payload.effects, {
      mode: 'fullBoss',
      label: payload.name,
      presetIds: payload.presets.map((p) => p.id),
      presets: payload.presets,
      bossGroup: 'the-defiler',
      weak: payload.weak,
      resistant: payload.resistant,
    });
    expect(buffOpt.name).toBe('The Defiler');
    expect(buffOpt.effects.every((e) => e.type !== 'elementMod')).toBe(true);
    expect(buffOpt.effects.length).toBeGreaterThan(0);
  });
});

describe('EndgameView & Subcomponents SSR Smoke Render', () => {
  it('renders EndgameView cleanly via SSR with UserProfileProvider and OptimizerProvider', () => {
    const initialProfile: UserProfile = {
      ...createDefaultUserProfile(),
      builtIds: CANONICAL_CHARACTERS.slice(0, 5).map((c) => c.id),
      customEndgamePresets: [createDefaultCustomPreset(4)],
    };

    const html = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile,
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'endgame',
          forceInThread: true,
          children: createElement(EndgameView),
        }),
      })
    );

    const latestMode = getLatestEndgameMode(CANONICAL_ROTATIONS.rotations);
    const latestPreset = getCanonicalPresetForMode(latestMode);

    expect(html).toContain('endgame-view');
    expect(html).toContain('Shiyu Frontier 4');
    expect(html).toContain('Shiyu Frontier 5');
    expect(html).toContain('Deadly Assault');
    expect(html).toContain('Custom (1–5 Teams)');
    expect(html).toContain('Only Built (5)');
    expect(html).toContain('Min Team Strength');
    expect(html).toContain('Max Combinations');
    for (const slot of latestPreset.slots) {
      expect(html).toContain(slot.name);
    }
    if (latestMode === 'deadly-assault') {
      expect(html).toContain('Selectable Buff Options');
      for (const opt of latestPreset.buffOptions ?? []) {
        expect(html).toContain(opt.name);
      }
    }
    expect(html).toContain('Apply Boss / Stage Preset');
    expect(html).toContain('Pin Agents');
    expect(html).toContain('Ban Agents');
  });

  it('selects the most recently updated endgame mode (Shiyu F5 vs Deadly Assault)', () => {
    const shiyu5 = getCanonicalPresetForMode('shiyu-frontier-5');
    const deadly = getCanonicalPresetForMode('deadly-assault');

    expect(
      getLatestEndgameMode([
        { ...shiyu5, updatedAt: '2026-12-11' },
        { ...deadly, updatedAt: '2026-12-05' },
      ])
    ).toBe('shiyu-frontier-5');

    expect(
      getLatestEndgameMode([
        { ...shiyu5, updatedAt: '2026-12-11' },
        { ...deadly, updatedAt: '2026-12-18' },
      ])
    ).toBe('deadly-assault');

    // Current 3.4.1 canonical dataset has Shiyu F5 updated on 2026-12-11 vs DA on 2026-12-05
    expect(getLatestEndgameMode(CANONICAL_ROTATIONS.rotations)).toBe(
      'shiyu-frontier-5'
    );
  });

  it('renders expanded StageSlotCard and BuffOptionsEditor with FormulaChipBar & Compiled Math', () => {
    const deadly = getCanonicalPresetForMode('deadly-assault');
    const charsById = new Map(CANONICAL_CHARACTERS.map((c) => [c.id, c]));

    const cardHtml = renderToStaticMarkup(
      createElement(StageSlotCard, {
        slot: deadly.slots[0]!,
        slotIndex: 0,
        characters: CANONICAL_CHARACTERS,
        charactersById: charsById,
        builtIdSet: new Set(['nicole', 'anby']),
        crossStagePinConflicts: new Map(),
        defaultEffectsExpanded: true,
        onChange: () => {},
      })
    );

    expect(cardHtml).toContain('stage-slot-card-1');
    expect(cardHtml).toContain('Compiled Math');
    expect(cardHtml).toContain('formula-chip-bar');
    expect(cardHtml).toContain('element-weakness-bar');

    const buffHtml = renderToStaticMarkup(
      createElement(BuffOptionsEditor, {
        buffOptions: deadly.buffOptions ?? [],
        allowDuplicateBuffOptions: true,
        onChangeBuffOptions: () => {},
        onChangeAllowDuplicates: () => {},
      })
    );

    expect(buffHtml).toContain('buff-options-editor');
    expect(buffHtml).toContain('Allow Duplicate Buffs: ON');
    expect(buffHtml).toContain('Temper');
  });
});
