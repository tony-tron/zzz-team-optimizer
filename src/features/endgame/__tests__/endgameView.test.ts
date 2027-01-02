import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildFullBossEffectsPayload } from '@/components/effects';
import { OptimizerProvider } from '@/context';
import {
  CANONICAL_CHARACTERS,
  CANONICAL_EVENTS,
  CANONICAL_ROTATIONS,
  CANONICAL_SAMPLE_BUFFS,
  getActiveLimitedEvents,
} from '@/data';
import { OptimizerEngine, solveDistinctTeams } from '@/engine';
import { createDefaultUserProfile } from '@/schema';
import { UserProfileProvider } from '@/state';
import type { EndgameStageSlot, UserProfile } from '@/types';
import { OptimizerClient } from '@/worker/optimizerClient';
import {
  BuffOptionsEditor,
  ENDGAME_SESSION_STORAGE_KEY,
  EndgameView,
  MAX_PINS_PER_STAGE,
  StageSlotCard,
  TeamBreakdownDrawer,
  applySampleBuffToSlot,
  cloneEndgamePreset,
  createBuffOptionFromApplyMeta,
  createDefaultCustomPreset,
  diagnoseEmptySolveResult,
  findCrossStagePinConflicts,
  getAnnihilationSimulacrumPreset,
  getCanonicalPresetForMode,
  getDeadlyAssaultPreset,
  getEndgameSessionPresetById,
  getEventActs,
  getLatestEndgameMode,
  getShiyuPreset,
  getThresholdSimulationNodes,
  getThresholdSimulationPreset,
  hasUnseenActiveEvent,
  isPresetModified,
  isStageSlotModified,
  markEventSeen,
  rehydrateEndgameSessionFromStorage,
  resetAllEndgameSessionModes,
  resetEndgameSessionPresetById,
  resizePresetSlots,
  toggleSlotBan,
  toggleSlotPin,
  updateEndgameSessionPresetById,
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
      'Peak',
      'Ionization',
      'Flame Bloom',
    ]);
    expect(threshold.teamCount).toBe(5);
    expect(threshold.slots).toHaveLength(5);

    // Mutating the clone must not affect canonical data
    const canonicalDeadly = CANONICAL_ROTATIONS.rotations.find(
      (r) => r.id === 'deadly-assault-current'
    )!;
    const deadlyCopy = cloneEndgamePreset(deadly);
    deadlyCopy.slots[0]!.weak.push('Ether');
    deadlyCopy.slots[0]!.name = 'Custom Boss Override';
    expect(canonicalDeadly.slots[0]!.weak).not.toContain('Ether');
    expect(canonicalDeadly.slots[0]!.name).toBe('Kusarikku');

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

    const f5Preset = getShiyuPreset('frontier-5', CANONICAL_ROTATIONS.rotations);

    expect(html).toContain('endgame-view');
    expect(html).toContain('Shiyu Defense');
    expect(html).toContain('Frontier 5 (3 Teams)');
    expect(html).toContain('Frontier 4 (2 Teams)');
    expect(html).toContain('Deadly Assault');
    expect(html).toContain('Threshold Simulation');
    expect(html).toContain('Annihilation Simulacrum');
    expect(html).toContain('Event');
    expect(html).toContain('Custom (1–5 Teams)');
    expect(html).not.toContain('sm:hidden">TS<');
    expect(html).not.toContain('sm:hidden">Shiyu<');
    expect(html).not.toContain('sm:hidden">Deadly<');
    expect(html).not.toContain('sm:hidden">Simulacrum<');
    expect(html).toContain('Only Built (5)');
    expect(html).toContain('Min Team Strength');
    expect(html).toContain('Max Combinations');
    expect(html).not.toContain('min-[600px]:grid-cols-2');
    expect(html).toContain('min-[1080px]:grid-cols-2');
    for (const slot of f5Preset.slots) {
      expect(html).toContain(slot.name);
    }
    expect(html).toContain('stage-slot-summary-1');
    expect(html).toContain('Expand All');
    expect(html).toContain('Condense All');
    expect(html).not.toContain('Apply Boss / Stage Preset');
    expect(html).not.toContain('Pin Agents');
    expect(html).not.toContain('Ban Agents');
    // Stage Configurations must appear above Optimal Clear results
    const resultsIdx = html.indexOf('distinct-teams-results');
    const stagesIdx = html.indexOf('stage-slot-card-1');
    expect(stagesIdx).toBeGreaterThan(-1);
    expect(resultsIdx).toBeGreaterThan(stagesIdx);
  });

  it('provides helpers for Shiyu, Threshold Simulation, Annihilation Simulacrum, and active limited events', () => {
    const f5 = getShiyuPreset('frontier-5', CANONICAL_ROTATIONS.rotations);
    const f4 = getShiyuPreset('frontier-4', CANONICAL_ROTATIONS.rotations);
    expect(f5.teamCount).toBe(3);
    expect(f4.teamCount).toBe(2);

    const tsEasy = getThresholdSimulationNodes('easy', CANONICAL_ROTATIONS.rotations);
    const tsHard = getThresholdSimulationNodes('hard', CANONICAL_ROTATIONS.rotations);
    expect(tsEasy.map((n) => n.teamCount)).toEqual([2, 3, 4, 4]);
    expect(tsHard.map((n) => n.teamCount)).toEqual([4, 4, 5, 5]);

    const asStd = getAnnihilationSimulacrumPreset('standard', CANONICAL_ROTATIONS.rotations);
    const asExt = getAnnihilationSimulacrumPreset('extreme', CANONICAL_ROTATIONS.rotations);
    expect(asStd?.allowAgentReuseAcrossSlots).toBe(true);
    expect(asStd?.trialInvestmentMode).toBe('m0w1');
    expect(asStd?.slots).toHaveLength(3);
    expect(asExt?.allowedCharacterIds).toHaveLength(12);
    expect(asExt?.trialAgentBuffs?.length).toBeGreaterThan(0);

    const ev = CANONICAL_EVENTS.events[0]!;
    const acts = getEventActs(ev);
    expect(acts).toHaveLength(4);
    expect(acts.reduce((sum, a) => sum + a.stages.length, 0)).toBe(12);
    expect(getActiveLimitedEvents(CANONICAL_EVENTS.events, '2026-12-31')).toHaveLength(1);
    expect(getActiveLimitedEvents(CANONICAL_EVENTS.events, '2027-02-01')).toHaveLength(0);
  });

  it('diagnoses trial pool pin violations and allows duplicate pins when reuse is enabled', () => {
    const asExt = getAnnihilationSimulacrumPreset('extreme', CANONICAL_ROTATIONS.rotations)!;
    const outsideId = CANONICAL_CHARACTERS.find(
      (c) => !asExt.allowedCharacterIds!.includes(c.id)
    )!.id;
    const insideId = asExt.allowedCharacterIds![0]!;

    const diagOutside = diagnoseEmptySolveResult({
      slots: [
        {
          id: 's1',
          name: 'Boss 1',
          weak: [],
          resistant: [],
          effects: [],
          pinnedCharacterIds: [outsideId],
        },
      ],
      characters: CANONICAL_CHARACTERS,
      builtIdSet: new Set(CANONICAL_CHARACTERS.map((c) => c.id)),
      allowedCharacterIds: asExt.allowedCharacterIds,
      allowAgentReuseAcrossSlots: true,
      onlyIncludeBuilt: false,
      onlyIncludeReleased: true,
      candidateTeamsEvaluated: 10,
    });
    expect(diagOutside.hasPinBanIssues).toBe(true);
    expect(diagOutside.reasons.some((r) => r.includes('trial agent pool'))).toBe(true);

    const diagReuse = diagnoseEmptySolveResult({
      slots: [
        {
          id: 's1',
          name: 'Boss 1',
          weak: [],
          resistant: [],
          effects: [],
          pinnedCharacterIds: [insideId],
        },
        {
          id: 's2',
          name: 'Boss 2',
          weak: [],
          resistant: [],
          effects: [],
          pinnedCharacterIds: [insideId],
        },
      ],
      characters: CANONICAL_CHARACTERS,
      builtIdSet: new Set(CANONICAL_CHARACTERS.map((c) => c.id)),
      allowedCharacterIds: asExt.allowedCharacterIds,
      allowAgentReuseAcrossSlots: true,
      onlyIncludeBuilt: false,
      onlyIncludeReleased: true,
      candidateTeamsEvaluated: 50,
    });
    expect(diagReuse.hasPinBanIssues).toBe(false);
    expect(diagReuse.reasons.some((r) => r.includes('multiple stages'))).toBe(false);
  });

  it('persists preset-ID session overrides and hydrates legacy presetsByMode-only localStorage', () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
      key: (idx: number) => Array.from(store.keys())[idx] ?? null,
      get length() {
        return store.size;
      },
    };
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { localStorage: mockStorage },
    });

    try {
      const f5 = getCanonicalPresetForMode('shiyu-frontier-5');
      const sig = `${f5.id}:${f5.version ?? ''}:${f5.updatedAt ?? ''}`;
      mockStorage.setItem(
        ENDGAME_SESSION_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          presetsByMode: {
            'shiyu-frontier-5': {
              ...f5,
              slots: f5.slots.map((s, i) =>
                i === 0 ? { ...s, name: 'Legacy Hydrated Slot' } : s
              ),
            },
          },
          baseSignatures: {
            'shiyu-frontier-5': sig,
          },
        })
      );

      const hydrated = rehydrateEndgameSessionFromStorage();
      expect(hydrated.presetsByMode['shiyu-frontier-5'].slots[0]!.name).toBe(
        'Legacy Hydrated Slot'
      );
      expect(hydrated.presetsById[f5.id]?.slots[0]!.name).toBe(
        'Legacy Hydrated Slot'
      );

      const asStd = getAnnihilationSimulacrumPreset('standard', CANONICAL_ROTATIONS.rotations)!;
      updateEndgameSessionPresetById(asStd.id, asStd, (prev) => ({
        ...prev,
        slots: prev.slots.map((s, i) =>
          i === 0 ? { ...s, name: 'Custom AS Boss Override' } : s
        ),
      }));
      expect(getEndgameSessionPresetById(asStd.id, asStd).slots[0]!.name).toBe(
        'Custom AS Boss Override'
      );
      resetEndgameSessionPresetById(asStd.id, asStd);
      expect(getEndgameSessionPresetById(asStd.id, asStd).slots[0]!.name).toBe(
        asStd.slots[0]!.name
      );

      // Event badge dismissal persists across reloads and resets, and reappears for a new event
      const ev = CANONICAL_EVENTS.events[0]!;
      expect(hasUnseenActiveEvent([ev], hydrated.seenEventIds)).toBe(true);
      markEventSeen(ev.id);
      const afterSeen = rehydrateEndgameSessionFromStorage();
      expect(afterSeen.seenEventIds).toContain(ev.id);
      expect(hasUnseenActiveEvent([ev], afterSeen.seenEventIds)).toBe(false);
      expect(
        hasUnseenActiveEvent([ev, { id: 'future-event-v35' }], afterSeen.seenEventIds)
      ).toBe(true);
      resetAllEndgameSessionModes();
      expect(
        hasUnseenActiveEvent([ev], rehydrateEndgameSessionFromStorage().seenEventIds)
      ).toBe(false);
    } finally {
      mockStorage.clear();
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        Object.defineProperty(globalThis, 'window', {
          configurable: true,
          value: prevWindow,
        });
      }
      rehydrateEndgameSessionFromStorage();
    }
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

    // Current 3.4.3 canonical dataset has DA updated on 2027-01-01 vs Shiyu F5 on 2026-12-25
    expect(getLatestEndgameMode(CANONICAL_ROTATIONS.rotations)).toBe(
      'deadly-assault'
    );
  });

  it('renders expanded StageSlotCard and BuffOptionsEditor with FormulaChipBar & Compiled Math', () => {
    const deadly = getCanonicalPresetForMode('deadly-assault');
    const charsById = new Map(CANONICAL_CHARACTERS.map((c) => [c.id, c]));

    const slotWithFormula = {
      ...deadly.slots[0]!,
      effects: [
        ...deadly.slots[0]!.effects,
        {
          type: 'formula' as const,
          id: 'ssr-test-formula',
          label: 'Custom Formula Smoke Check',
          expression: 'DamageBonusBenefit * 0.25',
        },
      ],
    };

    const cardHtml = renderToStaticMarkup(
      createElement(StageSlotCard, {
        slot: slotWithFormula,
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
    expect(cardHtml).toContain('@container');
    expect(cardHtml).toContain('col-span-full');
    expect(cardHtml).toContain('Compiled Math');
    expect(cardHtml).toContain('formula-chip-bar');
    expect(cardHtml).toContain('element-weakness-bar');

    const buffCollapsedHtml = renderToStaticMarkup(
      createElement(BuffOptionsEditor, {
        buffOptions: deadly.buffOptions ?? [],
        allowDuplicateBuffOptions: true,
        onChangeBuffOptions: () => {},
        onChangeAllowDuplicates: () => {},
      })
    );
    expect(buffCollapsedHtml).toContain('buff-options-editor');
    expect(buffCollapsedHtml).toContain('buff-options-summary-strip');
    expect(buffCollapsedHtml).toContain('Dup: ON');
    expect(buffCollapsedHtml).toContain('Peak');

    const buffExpandedHtml = renderToStaticMarkup(
      createElement(BuffOptionsEditor, {
        buffOptions: deadly.buffOptions ?? [],
        allowDuplicateBuffOptions: true,
        defaultOpen: true,
        onChangeBuffOptions: () => {},
        onChangeAllowDuplicates: () => {},
      })
    );
    expect(buffExpandedHtml).toContain('Allow Duplicate Buffs: ON');
    expect(buffExpandedHtml).toContain('Peak');
  });

  it('evaluates Endgame stage & selectable buff breakdowns with exact solver parity and renders TeamBreakdownDrawer cleanly', async () => {
    const allIds = CANONICAL_CHARACTERS.map((c) => c.id);
    const charsById = new Map(CANONICAL_CHARACTERS.map((c) => [c.id, c]));
    const builtSet = new Set(allIds);
    const engine = new OptimizerEngine();
    engine.init(CANONICAL_CHARACTERS, allIds);

    // 1. Shiyu Frontier 5 parity & SSR (stage buffs + weak/resist, no selectable buff options)
    const shiyu5 = getCanonicalPresetForMode('shiyu-frontier-5');
    const shiyuSolve = solveDistinctTeams(engine, {
      slots: shiyu5.slots,
      onlyIncludeBuilt: false,
      onlyIncludeReleased: true,
      maxOptions: 5,
    });
    expect(shiyuSolve.combinations.length).toBeGreaterThan(0);
    const shiyuCombo = shiyuSolve.combinations[0]!;

    shiyuCombo.assignments.forEach((assignment, sIdx) => {
      const slot = shiyu5.slots[sIdx]!;
      const bd = engine.getTeamBreakdown(assignment.teamId, true, undefined, {
        slot,
      });
      expect(bd).not.toBeNull();
      expect(bd!.totalStrength).toBe(assignment.baseStrength);
      expect(bd!.endgameStage).toBeDefined();
      const stageBd = bd!.endgameStage!;
      expect(stageBd.slotBonus).toBe(assignment.slotBonus);
      expect(stageBd.chosenBuffBonus).toBe(0);
      expect(stageBd.effectiveStrength).toBe(assignment.effectiveStrength);
      expect(stageBd.stageEffects).toHaveLength(slot.effects.length);
      expect(stageBd.stunDurationSec).toBe(slot.stunDurationSec ?? 12);
      expect(stageBd.stunDmgMultPct).toBe(slot.stunDmgMultPct ?? 150);
      expect(typeof stageBd.stunProfileDelta).toBe('number');
      if (slot.resistant.length > 0) {
        expect(stageBd.resistantDmgPct).toBe(slot.resistantDmgPct ?? 20);
      }
      expect(
        Math.round((stageBd.weakBonus + stageBd.resistantPenalty) * 1000) / 1000
      ).toBeCloseTo(stageBd.elementMatchupTotal, 2);
      expect(
        Math.round(
          (stageBd.elementMatchupTotal +
            stageBd.stunProfileDelta +
            stageBd.stageEffectsTotal) *
            1000
        ) / 1000
      ).toBeCloseTo(stageBd.slotBonus, 2);
    });

    const shiyuAssignment0 = shiyuCombo.assignments[0]!;
    const shiyuSlot0 = shiyu5.slots[0]!;
    const shiyuBd0 = engine.getTeamBreakdown(
      shiyuAssignment0.teamId,
      true,
      undefined,
      { slot: shiyuSlot0 }
    )!;

    const shiyuDrawerHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile: createDefaultUserProfile(),
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'endgame',
          forceInThread: true,
          children: createElement(TeamBreakdownDrawer, {
            assignment: shiyuAssignment0,
            slot: shiyuSlot0,
            charactersById: charsById,
            builtIdSet: builtSet,
            initialBreakdown: shiyuBd0,
            onClose: () => {},
          }),
        }),
      })
    );

    expect(shiyuDrawerHtml).toContain(`Score Breakdown — ${shiyuSlot0.name}`);
    expect(shiyuDrawerHtml).toContain('endgame-stage-breakdown');
    expect(shiyuDrawerHtml).toContain('Elemental Matchup (Weak / Resistant)');
    expect(shiyuDrawerHtml).toContain('endgame-boss-stun-profile-breakdown');
    expect(shiyuDrawerHtml).toContain('Boss Stun Profile');
    expect(shiyuDrawerHtml).toContain('Stage Buffs &amp; Boss Mechanics');
    for (const eff of shiyuSlot0.effects) {
      if (eff.label) {
        expect(shiyuDrawerHtml).toContain(eff.label);
      }
    }
    expect(shiyuDrawerHtml).not.toContain('endgame-selectable-buff-breakdown');
    expect(shiyuDrawerHtml).toContain('Base Team Score Breakdown');

    // 2. Deadly Assault parity, client worker round-trip, & SSR (with selectable buffOptions)
    const deadly = getCanonicalPresetForMode('deadly-assault');
    const deadlySolve = solveDistinctTeams(engine, {
      slots: deadly.slots,
      buffOptions: deadly.buffOptions,
      allowDuplicateBuffOptions: deadly.allowDuplicateBuffOptions !== false,
      onlyIncludeBuilt: false,
      onlyIncludeReleased: true,
      maxOptions: 5,
    });
    expect(deadlySolve.combinations.length).toBeGreaterThan(0);
    const deadlyCombo = deadlySolve.combinations[0]!;

    const client = new OptimizerClient({ forceInThread: true });
    await client.initEngine(CANONICAL_CHARACTERS, allIds);

    for (let sIdx = 0; sIdx < deadlyCombo.assignments.length; sIdx++) {
      const assignment = deadlyCombo.assignments[sIdx]!;
      const slot = deadly.slots[sIdx]!;
      const bd = await client.getTeamBreakdown(assignment.teamId, true, {
        slot,
        buffOptions: deadly.buffOptions,
        chosenBuffOptionId: assignment.chosenBuffOptionId,
      });
      expect(bd).not.toBeNull();
      const stageBd = bd!.endgameStage!;
      expect(stageBd.slotBonus).toBe(assignment.slotBonus);
      expect(stageBd.chosenBuffBonus).toBe(assignment.chosenBuffBonus);
      expect(stageBd.effectiveStrength).toBe(assignment.effectiveStrength);
      expect(typeof stageBd.stunProfileDelta).toBe('number');
      if (sIdx === 0) {
        expect(stageBd.resistantDmgPct).toBe(40);
        expect(stageBd.stunDurationSec).toBe(12);
        expect(stageBd.stunDmgMultPct).toBe(150);
      } else if (sIdx === 1) {
        expect(stageBd.resistantDmgPct).toBe(20);
        expect(stageBd.stunDurationSec).toBe(12);
        expect(stageBd.stunDmgMultPct).toBe(200);
      } else if (sIdx === 2) {
        expect(stageBd.stunDurationSec).toBe(15);
        expect(stageBd.stunDmgMultPct).toBe(150);
      }
      expect(
        Math.round(
          (stageBd.elementMatchupTotal +
            stageBd.stunProfileDelta +
            stageBd.stageEffectsTotal) *
            1000
        ) / 1000
      ).toBeCloseTo(stageBd.slotBonus, 2);
      expect(stageBd.buffOptions).toHaveLength(
        (deadly.buffOptions ?? []).length
      );
    }

    const daAssignment0 = deadlyCombo.assignments[0]!;
    const daSlot0 = deadly.slots[0]!;
    const daBd0 = await client.getTeamBreakdown(daAssignment0.teamId, true, {
      slot: daSlot0,
      buffOptions: deadly.buffOptions,
      chosenBuffOptionId: daAssignment0.chosenBuffOptionId,
    });
    client.dispose();

    const daDrawerHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile: createDefaultUserProfile(),
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'endgame',
          forceInThread: true,
          children: createElement(TeamBreakdownDrawer, {
            assignment: daAssignment0,
            slot: daSlot0,
            buffOptions: deadly.buffOptions,
            charactersById: charsById,
            builtIdSet: builtSet,
            initialBreakdown: daBd0,
            onClose: () => {},
          }),
        }),
      })
    );

    expect(daDrawerHtml).toContain(`Score Breakdown — ${daSlot0.name}`);
    expect(daDrawerHtml).toContain('endgame-stage-breakdown');
    expect(daDrawerHtml).toContain('endgame-boss-stun-profile-breakdown');
    expect(daDrawerHtml).toContain('Boss Stun Profile');
    expect(daDrawerHtml).toContain('12s Stun · 150% Mult');
    expect(daDrawerHtml).toContain('105% Daze');
    expect(daDrawerHtml).toContain('Resist (40% DMG):');
    expect(daDrawerHtml).toContain('endgame-selectable-buff-breakdown');
    expect(daDrawerHtml).toContain('All Selectable Buff Options on This Squad');
    for (const opt of deadly.buffOptions ?? []) {
      expect(daDrawerHtml).toContain(opt.name);
    }

    const condensedSlotHtml = renderToStaticMarkup(
      createElement(StageSlotCard, {
        slot: {
          ...daSlot0,
          stunDmgMultPct: 125,
          dazeBarPct: 120,
          pinnedCharacterIds: ['miyabi'],
          bannedCharacterIds: ['nicole'],
        },
        slotIndex: 0,
        characters: CANONICAL_CHARACTERS,
        charactersById: charsById,
        builtIdSet: builtSet,
        crossStagePinConflicts: new Map(),
        onChange: () => {},
      })
    );
    expect(condensedSlotHtml).toContain('stage-slot-summary-1');
    expect(condensedSlotHtml).toContain('125% Stun');
    expect(condensedSlotHtml).toContain('120% Daze');
    expect(condensedSlotHtml).toContain('Pin: Miyabi');
    expect(condensedSlotHtml).toContain('Ban: Nicole');
    expect(condensedSlotHtml).not.toContain('data-slot-daze-bar="120"');

    const slotCardHtml = renderToStaticMarkup(
      createElement(StageSlotCard, {
        slot: {
          ...daSlot0,
          dazeBarPct: 120,
        },
        slotIndex: 0,
        characters: CANONICAL_CHARACTERS,
        charactersById: charsById,
        builtIdSet: builtSet,
        crossStagePinConflicts: new Map(),
        defaultExpanded: true,
        onChange: () => {},
      })
    );
    expect(slotCardHtml).toContain('Daze Bar');
    expect(slotCardHtml).toContain('data-slot-daze-bar="120"');
    expect(slotCardHtml).toContain('120% Daze');
  });

  it('supports Deadly Assault Trial vs Adversity sub-modes (defaults to Trial) with 1-team solver & breakdown parity', async () => {
    const daTrial = getDeadlyAssaultPreset('trial', CANONICAL_ROTATIONS.rotations)!;
    const daAdv = getDeadlyAssaultPreset('adversity', CANONICAL_ROTATIONS.rotations)!;
    expect(daTrial.id).toBe('deadly-assault-current');
    expect(daTrial.subMode).toBe('trial');
    expect(daTrial.teamCount).toBe(3);
    expect(daTrial.slots).toHaveLength(3);
    expect(daAdv.id).toBe('deadly-assault-adversity');
    expect(daAdv.subMode).toBe('adversity');
    expect(daAdv.teamCount).toBe(1);
    expect(daAdv.slots).toHaveLength(1);
    expect(daAdv.slots[0]?.name).toBe('Integrated: Stagnant Aberrant');
    expect(daAdv.buffOptions?.map((b) => b.name)).toEqual([
      'Peak',
      'Ionization',
      'Flame Bloom',
    ]);

    // SSR on Deadly Assault tab defaults to Trial (3 Teams)
    const daHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile: createDefaultUserProfile(),
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'endgame',
          initialEndgameTab: 'deadly-assault',
          forceInThread: true,
          children: createElement(EndgameView),
        }),
      })
    );
    expect(daHtml).toContain('Trial (3 Teams)');
    expect(daHtml).toContain('Adversity (1 Team)');
    expect(daHtml).toContain('Kusarikku');
    expect(daHtml).not.toContain('Integrated: Stagnant Aberrant');
    expect(daHtml).toMatch(/role="radio" aria-checked="true"[^>]*><span>Trial \(3 Teams\)<\/span>/);

    // 1-team Adversity solve & breakdown parity check
    const allIds = CANONICAL_CHARACTERS.map((c) => c.id);
    const charsById = new Map(CANONICAL_CHARACTERS.map((c) => [c.id, c]));
    const builtSet = new Set(allIds);
    const engine = new OptimizerEngine();
    engine.init(CANONICAL_CHARACTERS, allIds);

    const advSolve = solveDistinctTeams(engine, {
      slots: daAdv.slots,
      buffOptions: daAdv.buffOptions,
      allowDuplicateBuffOptions: daAdv.allowDuplicateBuffOptions !== false,
      onlyIncludeBuilt: false,
      onlyIncludeReleased: true,
      maxOptions: 5,
    });
    expect(advSolve.combinations.length).toBeGreaterThan(0);
    const top = advSolve.combinations[0]!;
    expect(top.assignments).toHaveLength(1);
    expect(top.totalStrength).toBe(top.minStrength);
    expect(top.sortScore).toBe(top.minStrength);

    const assign = top.assignments[0]!;
    expect(assign.chosenBuffOptionId).toBeTruthy();
    const bd = engine.getTeamBreakdown(assign.teamId, true, undefined, {
      slot: daAdv.slots[0]!,
      buffOptions: daAdv.buffOptions,
      chosenBuffOptionId: assign.chosenBuffOptionId,
    });
    expect(bd).not.toBeNull();
    const stageBd = bd!.endgameStage!;
    expect(stageBd.slotBonus).toBe(assign.slotBonus);
    expect(stageBd.chosenBuffBonus).toBe(assign.chosenBuffBonus);
    expect(stageBd.effectiveStrength).toBe(assign.effectiveStrength);
    expect(stageBd.stunDurationSec).toBe(12);
    expect(stageBd.stunDmgMultPct).toBe(125);
    expect(stageBd.dazeBarPct).toBe(130);

    const drawerHtml = renderToStaticMarkup(
      createElement(UserProfileProvider, {
        initialProfile: createDefaultUserProfile(),
        enableFirebaseSync: false,
        children: createElement(OptimizerProvider, {
          initialTab: 'endgame',
          initialEndgameTab: 'deadly-assault',
          forceInThread: true,
          children: createElement(TeamBreakdownDrawer, {
            assignment: assign,
            slot: daAdv.slots[0]!,
            buffOptions: daAdv.buffOptions,
            charactersById: charsById,
            builtIdSet: builtSet,
            initialBreakdown: bd,
            onClose: () => {},
          }),
        }),
      })
    );
    expect(drawerHtml).toContain('Integrated: Stagnant Aberrant');
    expect(drawerHtml).toContain('130% Daze');
    expect(drawerHtml).toContain('Peak');
    expect(drawerHtml).toContain('Ionization');
    expect(drawerHtml).toContain('Flame Bloom');
  });
});
