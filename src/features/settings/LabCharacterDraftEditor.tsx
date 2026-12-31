import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type JSX,
  type KeyboardEvent,
} from 'react';
import { EffectBlockListEditor } from '@/components/effects';
import {
  AttributeBadge,
  Badge,
  Button,
  SpecialtyBadge,
  Tabs,
  type TabItem,
} from '@/components/ui';
import {
  FORMULA_SYMBOL_DOCS,
  lintFormula,
  normalizeInvestmentTierModifier,
  previewEffectBlock,
} from '@/engine';
import {
  CHARACTER_BENEFITS_FIELDS,
  CHARACTER_FOCUS_FIELDS,
  DAMAGE_BREAKDOWN_FIELDS,
  clampFieldTime,
  clampNonNegativeNumber,
  filterTagSuggestions,
  formatScoreValue,
  roundStatInput,
  snapToQuarterStep,
  stepQuarterValue,
} from '@/features/roster/rosterHelpers';
import { CloseIcon, PlusIcon, ResetIcon } from '@/icons';
import {
  KNOWN_TAGS,
  getDerivedDamageFocus,
  type Character,
  type EffectBlock,
  type InvestmentEntryKey,
  type InvestmentTierModifier,
  type PotentialEntryKey,
  type PotentialTierKey,
  type WEngineRefinementEntryKey,
  type WEngineTierKey,
} from '@/types';
import {
  countDraftFieldsByTab,
  type LabCharEditorTab,
  type LabDraftCharacterPatch,
  type LabDraftCharacterPatches,
} from './labHelpers';

export interface LabCharacterDraftEditorProps {
  characters: readonly Character[];
  selectedCharId: string;
  onSelectCharId: (charId: string) => void;
  activeTab: LabCharEditorTab;
  onChangeTab: (tab: LabCharEditorTab) => void;
  baseCharacter: Character;
  draftCharacter: Character;
  activePatch: LabDraftCharacterPatch;
  allDraftPatches: LabDraftCharacterPatches;
  onSetField: (fieldPath: string, value: unknown) => void;
  onResetField: (fieldPath: string) => void;
  onResetAgent: (charId: string) => void;
}

type InvestmentTierSelection = InvestmentEntryKey;

function isPotentialTierSelection(
  key: InvestmentTierSelection
): key is PotentialEntryKey {
  return typeof key === 'string' && key.startsWith('P');
}

function potentialSelectionToTier(key: PotentialEntryKey): PotentialTierKey {
  return Number(key.slice(1)) as PotentialTierKey;
}

function isWEngineTierSelection(
  key: InvestmentTierSelection
): key is WEngineRefinementEntryKey {
  return typeof key === 'string' && /^W[2-5]$/.test(key);
}

function wEngineSelectionToTier(key: WEngineRefinementEntryKey): WEngineTierKey {
  return Number(key.slice(1)) as WEngineTierKey;
}

const INVESTMENT_TIERS: readonly {
  key: InvestmentTierSelection;
  label: string;
  fieldPath: string;
}[] = [
  { key: 'sigWEngine', label: 'W1 Sig', fieldPath: 'investmentModifiers.sigWEngine' },
  { key: 'W2', label: 'W2', fieldPath: 'investmentModifiers.wEnginePhases.2' },
  { key: 'W3', label: 'W3', fieldPath: 'investmentModifiers.wEnginePhases.3' },
  { key: 'W4', label: 'W4', fieldPath: 'investmentModifiers.wEnginePhases.4' },
  { key: 'W5', label: 'W5', fieldPath: 'investmentModifiers.wEnginePhases.5' },
  { key: 1, label: 'M1', fieldPath: 'investmentModifiers.mindscapes.1' },
  { key: 2, label: 'M2', fieldPath: 'investmentModifiers.mindscapes.2' },
  { key: 3, label: 'M3', fieldPath: 'investmentModifiers.mindscapes.3' },
  { key: 4, label: 'M4', fieldPath: 'investmentModifiers.mindscapes.4' },
  { key: 5, label: 'M5', fieldPath: 'investmentModifiers.mindscapes.5' },
  { key: 6, label: 'M6', fieldPath: 'investmentModifiers.mindscapes.6' },
  { key: 'P1', label: 'P1', fieldPath: 'investmentModifiers.potentials.1' },
  { key: 'P2', label: 'P2', fieldPath: 'investmentModifiers.potentials.2' },
  { key: 'P3', label: 'P3', fieldPath: 'investmentModifiers.potentials.3' },
  { key: 'P4', label: 'P4', fieldPath: 'investmentModifiers.potentials.4' },
  { key: 'P5', label: 'P5', fieldPath: 'investmentModifiers.potentials.5' },
  { key: 'P6', label: 'P6', fieldPath: 'investmentModifiers.potentials.6' },
] as const;

interface DraftFieldMarkerProps {
  modified: boolean;
  label: string;
  baseSummary?: string;
  onReset: () => void;
}

function DraftFieldMarker({
  modified,
  label,
  baseSummary,
  onReset,
}: DraftFieldMarkerProps): JSX.Element | null {
  if (!modified) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      {baseSummary !== undefined ? (
        <span className="font-mono-num text-[11px] text-[var(--text-muted)]">
          Base: {baseSummary}
        </span>
      ) : null}
      <span
        aria-label={`${label} modified in draft`}
        title="Draft modification active"
        className="h-2 w-2 rounded-full bg-[var(--accent-primary)] ring-1 ring-[var(--border-active)]"
      />
      <button
        type="button"
        onClick={onReset}
        aria-label={`Reset draft ${label}`}
        title={`Reset ${label} to baseline`}
        className="inline-flex min-h-[24px] items-center gap-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
      >
        <ResetIcon size={11} />
        <span>Reset</span>
      </button>
    </span>
  );
}

interface LabStatInputProps {
  label: string;
  value: number | undefined;
  baseValue?: number | undefined;
  modified: boolean;
  onCommit: (nextValue: number | undefined) => void;
  onReset: () => void;
  step?: number | 'any';
  min?: number;
  max?: number;
  placeholder?: string;
  helperText?: string;
  quarterStepper?: boolean;
  allowClear?: boolean;
  normalizeInput?: (raw: number) => number;
}

function LabStatInput({
  label,
  value,
  baseValue,
  modified,
  onCommit,
  onReset,
  step = 'any',
  min,
  max,
  placeholder,
  helperText,
  quarterStepper = false,
  allowClear = false,
  normalizeInput,
}: LabStatInputProps): JSX.Element {
  const inputId = useId();
  const formattedProp = value === undefined ? '' : String(value);

  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(formattedProp);

  useEffect(() => {
    if (!focused) {
      setDraft(value === undefined ? '' : String(value));
    }
  }, [value, focused]);

  const commitNumeric = (rawNum: number) => {
    const normalized = normalizeInput
      ? normalizeInput(rawNum)
      : roundStatInput(rawNum);
    onCommit(normalized);
  };

  const currentForStep = value ?? 0;
  const baseSummary =
    modified && baseValue !== undefined
      ? String(baseValue)
      : modified && allowClear
        ? 'Auto'
        : undefined;

  return (
    <div
      data-draft-modified={modified ? 'true' : 'false'}
      className={[
        'rounded-sm border p-2 transition-colors',
        modified
          ? 'border-[color-mix(in_srgb,var(--border-active)_60%,var(--border-default))] bg-[color-mix(in_srgb,var(--accent-primary-soft)_45%,var(--bg-surface))]'
          : 'border-[var(--border-default)] bg-[var(--bg-surface)]',
      ].join(' ')}
    >
      <div className="mb-1 flex min-h-[24px] flex-wrap items-center justify-between gap-1">
        <label
          htmlFor={inputId}
          className="text-xs font-medium text-[var(--text-secondary)]"
        >
          {label}
        </label>
        <DraftFieldMarker
          modified={modified}
          label={label}
          baseSummary={baseSummary}
          onReset={onReset}
        />
      </div>

      <div className="flex items-center gap-1">
        {quarterStepper ? (
          <button
            type="button"
            onClick={() =>
              onCommit(stepQuarterValue(currentForStep, -1, { min, max }))
            }
            disabled={min !== undefined && currentForStep <= min}
            aria-label={`Decrease ${label} by 0.25`}
            className="st-touch-adaptive inline-flex min-h-[36px] min-w-[40px] shrink-0 items-center justify-center rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5 font-mono-num text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-active)] disabled:opacity-40"
          >
            -0.25
          </button>
        ) : null}

        <input
          id={inputId}
          type="number"
          step={step}
          min={min}
          max={max}
          placeholder={placeholder}
          value={focused ? draft : formattedProp}
          onFocus={() => {
            setFocused(true);
            setDraft(formattedProp);
          }}
          onChange={(e) => {
            const raw = e.target.value;
            setDraft(raw);
            if (raw.trim() === '') {
              if (allowClear) onCommit(undefined);
              return;
            }
            if (raw === '-' || raw === '.' || raw === '-.') return;
            const parsed = Number(raw);
            if (!Number.isFinite(parsed)) return;
            if (!quarterStepper) {
              commitNumeric(parsed);
              return;
            }
            const isQuarter =
              Math.abs(parsed * 4 - Math.round(parsed * 4)) < 1e-6;
            const inBounds =
              (min === undefined || parsed >= min) &&
              (max === undefined || parsed <= max);
            if (isQuarter && inBounds) {
              commitNumeric(parsed);
            }
          }}
          onBlur={() => {
            setFocused(false);
            const trimmed = draft.trim();
            if (trimmed === '') {
              if (allowClear) {
                onCommit(undefined);
              } else {
                setDraft(formattedProp);
              }
              return;
            }
            const parsed = Number(trimmed);
            if (!Number.isFinite(parsed)) {
              setDraft(formattedProp);
              return;
            }
            commitNumeric(parsed);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              (e.currentTarget as HTMLInputElement).blur();
            }
          }}
          className="st-touch-adaptive min-h-[36px] min-w-0 flex-1 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 font-mono-num text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
        />

        {quarterStepper ? (
          <button
            type="button"
            onClick={() =>
              onCommit(stepQuarterValue(currentForStep, 1, { min, max }))
            }
            disabled={max !== undefined && currentForStep >= max}
            aria-label={`Increase ${label} by 0.25`}
            className="st-touch-adaptive inline-flex min-h-[36px] min-w-[40px] shrink-0 items-center justify-center rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5 font-mono-num text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-active)] disabled:opacity-40"
          >
            +0.25
          </button>
        ) : null}
      </div>

      {helperText ? (
        <p className="mt-1 text-[11px] text-[var(--text-muted)]">{helperText}</p>
      ) : null}
    </div>
  );
}

function cleanTierModifier(
  tier: InvestmentTierModifier
): InvestmentTierModifier | null {
  const next: InvestmentTierModifier = {};
  if (tier.summary && tier.summary.trim().length > 0) {
    next.summary = tier.summary;
  }
  if (
    typeof tier.baseStrengthDelta === 'number' &&
    Number.isFinite(tier.baseStrengthDelta) &&
    tier.baseStrengthDelta !== 0
  ) {
    next.baseStrengthDelta = tier.baseStrengthDelta;
  }
  if (tier.tagsToAdd && tier.tagsToAdd.length > 0) {
    next.tagsToAdd = tier.tagsToAdd;
  }
  if (tier.effects && tier.effects.length > 0) {
    next.effects = tier.effects;
  }
  if (tier.buildEase === 'high' || tier.buildEase === 'moderate') {
    next.buildEase = tier.buildEase;
  }
  if (tier.buildEaseNote && tier.buildEaseNote.trim().length > 0) {
    next.buildEaseNote = tier.buildEaseNote.trim();
  }
  return Object.keys(next).length > 0 ? next : null;
}

export function LabCharacterDraftEditor({
  characters,
  selectedCharId,
  onSelectCharId,
  activeTab,
  onChangeTab,
  baseCharacter,
  draftCharacter,
  activePatch,
  allDraftPatches,
  onSetField,
  onResetField,
  onResetAgent,
}: LabCharacterDraftEditorProps): JSX.Element {
  const tagInputId = useId();
  const invTagInputId = useId();
  const [tagInput, setTagInput] = useState('');
  const [tagListOpen, setTagListOpen] = useState(false);
  const [selectedInvTier, setSelectedInvTier] =
    useState<InvestmentTierSelection>('sigWEngine');
  const [invTagInput, setInvTagInput] = useState('');

  useEffect(() => {
    setTagInput('');
    setTagListOpen(false);
    setInvTagInput('');
  }, [baseCharacter.id]);

  const modifiedPaths = useMemo(
    () => new Set(Object.keys(activePatch)),
    [activePatch]
  );
  const activeAgentEditCount = modifiedPaths.size;
  const tabCounts = useMemo(
    () => countDraftFieldsByTab(activePatch),
    [activePatch]
  );

  const patchedAgentEntries = useMemo(() => {
    return Object.entries(allDraftPatches)
      .filter(([, patch]) => Object.keys(patch).length > 0)
      .map(([charId, patch]) => ({
        charId,
        name: characters.find((c) => c.id === charId)?.name ?? charId,
        count: Object.keys(patch).length,
      }));
  }, [allDraftPatches, characters]);

  const baseDamageFocus = useMemo(
    () => getDerivedDamageFocus(baseCharacter.damageBreakdown),
    [baseCharacter.damageBreakdown]
  );
  const draftDamageFocus = useMemo(
    () => getDerivedDamageFocus(draftCharacter.damageBreakdown),
    [draftCharacter.damageBreakdown]
  );
  const damageFocusDelta = draftDamageFocus - baseDamageFocus;

  const activeFocusCount = useMemo(
    () =>
      CHARACTER_FOCUS_FIELDS.filter((f) => draftCharacter.focus[f.key] !== 0)
        .length,
    [draftCharacter.focus]
  );
  const activeBenefitsCount = useMemo(
    () =>
      CHARACTER_BENEFITS_FIELDS.filter((f) => {
        const val = draftCharacter.benefits[f.key];
        return val !== undefined && val !== 0;
      }).length,
    [draftCharacter.benefits]
  );

  const minFieldTime = useMemo(
    () => Math.min(0, baseCharacter.fieldTime, draftCharacter.fieldTime),
    [baseCharacter.fieldTime, draftCharacter.fieldTime]
  );

  const tagSuggestions = useMemo(
    () => filterTagSuggestions(KNOWN_TAGS, draftCharacter.tags, tagInput),
    [draftCharacter.tags, tagInput]
  );

  const handlePreviewBlock = useCallback(
    (block: EffectBlock) =>
      previewEffectBlock(block, { selfCharacterName: draftCharacter.name }),
    [draftCharacter.name]
  );

  const handleAddTag = (rawTag: string) => {
    const cleaned = rawTag.trim();
    if (!cleaned) return;
    if (!draftCharacter.tags.includes(cleaned)) {
      onSetField('tags', [...draftCharacter.tags, cleaned]);
    }
    setTagInput('');
    setTagListOpen(false);
  };

  const handleRemoveTag = (tagToRemove: string) => {
    onSetField(
      'tags',
      draftCharacter.tags.filter((t) => t !== tagToRemove)
    );
  };

  const handleTagKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddTag(tagInput);
    } else if (e.key === 'Escape') {
      setTagListOpen(false);
    }
  };

  const activeTierMeta =
    INVESTMENT_TIERS.find((t) => t.key === selectedInvTier) ??
    INVESTMENT_TIERS[0]!;

  const rawTierEntry =
    selectedInvTier === 'sigWEngine'
      ? draftCharacter.investmentModifiers?.sigWEngine
      : isWEngineTierSelection(selectedInvTier)
        ? draftCharacter.investmentModifiers?.wEnginePhases?.[
            wEngineSelectionToTier(selectedInvTier)
          ]
        : isPotentialTierSelection(selectedInvTier)
          ? draftCharacter.investmentModifiers?.potentials?.[
              potentialSelectionToTier(selectedInvTier)
            ]
          : draftCharacter.investmentModifiers?.mindscapes?.[selectedInvTier];

  const activeTierMod = useMemo<InvestmentTierModifier>(
    () => normalizeInvestmentTierModifier(rawTierEntry),
    [rawTierEntry]
  );

  const commitTierModifier = (nextTier: InvestmentTierModifier) => {
    const cleaned = cleanTierModifier(nextTier);
    onSetField(activeTierMeta.fieldPath, cleaned);
  };

  const handleAddInvTag = (rawTag: string) => {
    const cleaned = rawTag.trim();
    if (!cleaned) return;
    const prevTags = activeTierMod.tagsToAdd ?? [];
    if (!prevTags.includes(cleaned)) {
      commitTierModifier({ ...activeTierMod, tagsToAdd: [...prevTags, cleaned] });
    }
    setInvTagInput('');
  };

  const editorTabs: TabItem<LabCharEditorTab>[] = useMemo(
    () => [
      {
        id: 'core',
        label: 'Core & Tags',
        shortLabel: 'Core',
        badge: tabCounts.core > 0 ? tabCounts.core : undefined,
      },
      {
        id: 'damage-focus',
        label: 'Damage & Focus',
        shortLabel: 'Damage',
        badge:
          tabCounts['damage-focus'] > 0 ? tabCounts['damage-focus'] : undefined,
      },
      {
        id: 'benefits',
        label: 'Benefits',
        badge: tabCounts.benefits > 0 ? tabCounts.benefits : undefined,
      },
      {
        id: 'synergy',
        label: 'Synergy & Formulas',
        shortLabel: 'Synergy',
        badge: tabCounts.synergy > 0 ? tabCounts.synergy : undefined,
      },
      {
        id: 'investments',
        label: 'Investments',
        shortLabel: 'M1–M6 / W1–W5',
        badge: tabCounts.investments > 0 ? tabCounts.investments : undefined,
      },
    ],
    [tabCounts]
  );

  return (
    <div
      className="space-y-3 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3"
      data-testid="lab-character-draft-editor"
    >
      {/* Agent Selector & Quick Patched Jump Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor="ab-draft-agent-select"
            className="text-xs font-semibold text-[var(--text-secondary)]"
          >
            Draft Agent
          </label>
          <select
            id="ab-draft-agent-select"
            value={selectedCharId}
            onChange={(e) => onSelectCharId(e.target.value)}
            className="min-h-[36px] rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
          >
            {characters.map((c) => {
              const patchCount = Object.keys(allDraftPatches[c.id] ?? {}).length;
              return (
                <option key={c.id} value={c.id}>
                  {patchCount > 0 ? '● ' : ''}
                  {c.name} (base {c.baseStrength}
                  {patchCount > 0
                    ? ` · ${patchCount} edit${patchCount === 1 ? '' : 's'}`
                    : ''}
                  )
                </option>
              );
            })}
          </select>

          <div className="flex flex-wrap items-center gap-1">
            <Badge
              variant={draftCharacter.rank === 'S' ? 'accent' : 'default'}
              size="sm"
              mono
            >
              {draftCharacter.rank}
            </Badge>
            <AttributeBadge attribute={draftCharacter.attribute} size="sm" iconOnly />
            <SpecialtyBadge specialty={draftCharacter.specialty} size="sm" iconOnly />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeAgentEditCount > 0 ? (
            <>
              <Badge variant="accent" size="sm" dot mono>
                {activeAgentEditCount} edit
                {activeAgentEditCount === 1 ? '' : 's'}
              </Badge>
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<ResetIcon size={12} />}
                onClick={() => onResetAgent(baseCharacter.id)}
              >
                Reset Agent Draft
              </Button>
            </>
          ) : (
            <span className="text-xs text-[var(--text-muted)]">
              Unmodified vs live profile
            </span>
          )}
        </div>
      </div>

      {/* Patched Agents Quick-Jump Chips */}
      {patchedAgentEntries.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-default)] pt-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            Modified Agents:
          </span>
          {patchedAgentEntries.map((entry) => {
            const isCurrent = entry.charId === baseCharacter.id;
            return (
              <button
                key={entry.charId}
                type="button"
                onClick={() => onSelectCharId(entry.charId)}
                className={[
                  'inline-flex min-h-[26px] items-center gap-1 rounded-sm border px-2 py-0.5 text-xs font-medium transition-colors',
                  isCurrent
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                <span>{entry.name}</span>
                <span className="font-mono-num text-[11px] opacity-80">
                  ({entry.count})
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Section Tabs */}
      <Tabs<LabCharEditorTab>
        items={editorTabs}
        value={activeTab}
        onChange={onChangeTab}
        variant="pill"
        ariaLabel="Draft character editing sections"
      />

      {/* Tab 1: Core & Tags */}
      {activeTab === 'core' ? (
        <div className="space-y-3" data-testid="lab-editor-tab-core">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <LabStatInput
              label="Base Strength"
              value={draftCharacter.baseStrength}
              baseValue={baseCharacter.baseStrength}
              modified={modifiedPaths.has('baseStrength')}
              step={0.25}
              quarterStepper
              helperText="0.25 increments"
              normalizeInput={(n) =>
                snapToQuarterStep(n, draftCharacter.baseStrength)
              }
              onCommit={(val) => {
                if (val !== undefined) onSetField('baseStrength', val);
              }}
              onReset={() => onResetField('baseStrength')}
            />

            <LabStatInput
              label="Field Time"
              value={draftCharacter.fieldTime}
              baseValue={baseCharacter.fieldTime}
              modified={modifiedPaths.has('fieldTime')}
              step={0.25}
              min={minFieldTime}
              max={2.0}
              quarterStepper
              helperText="0.00 to 2.00 (0.25 step)"
              normalizeInput={(n) =>
                clampFieldTime(n, {
                  min: minFieldTime,
                  max: 2.0,
                  snapToQuarter: true,
                })
              }
              onCommit={(val) => {
                if (val !== undefined) onSetField('fieldTime', val);
              }}
              onReset={() => onResetField('fieldTime')}
            />

            <LabStatInput
              label="Stun Buildup"
              value={draftCharacter.stunBuildup}
              baseValue={baseCharacter.stunBuildup}
              modified={modifiedPaths.has('stunBuildup')}
              step="any"
              onCommit={(val) => {
                if (val !== undefined) onSetField('stunBuildup', val);
              }}
              onReset={() => onResetField('stunBuildup')}
            />

            <LabStatInput
              label="Stun Extension"
              value={draftCharacter.stunExtension}
              baseValue={baseCharacter.stunExtension}
              modified={modifiedPaths.has('stunExtension')}
              step="any"
              onCommit={(val) => {
                if (val !== undefined) onSetField('stunExtension', val);
              }}
              onReset={() => onResetField('stunExtension')}
            />

            <LabStatInput
              label="Anomaly Buildup"
              value={draftCharacter.anomalyBuildup}
              baseValue={baseCharacter.anomalyBuildup}
              modified={modifiedPaths.has('anomalyBuildup')}
              step="any"
              onCommit={(val) => {
                if (val !== undefined) onSetField('anomalyBuildup', val);
              }}
              onReset={() => onResetField('anomalyBuildup')}
            />
          </div>

          {/* Interactive Tags Chip Editor */}
          <div className="space-y-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor={tagInputId}
                className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]"
              >
                Tags ({draftCharacter.tags.length})
              </label>
              <DraftFieldMarker
                modified={modifiedPaths.has('tags')}
                label="Tags"
                onReset={() => onResetField('tags')}
              />
            </div>

            {draftCharacter.tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {draftCharacter.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-sm border border-[var(--border-active)] bg-[var(--accent-primary-soft)] px-2 py-0.5 text-xs font-medium text-[var(--accent-primary-text)]"
                  >
                    <span>{tag}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(tag)}
                      aria-label={`Remove draft tag ${tag}`}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-sm hover:bg-[var(--bg-elevated)]"
                    >
                      <CloseIcon size={12} />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">No tags assigned.</p>
            )}

            <div className="flex items-center gap-2">
              <input
                id={tagInputId}
                type="text"
                value={tagInput}
                onFocus={() => setTagListOpen(true)}
                onChange={(e) => {
                  setTagInput(e.target.value);
                  setTagListOpen(true);
                }}
                onKeyDown={handleTagKeyDown}
                placeholder="Add known or custom tag..."
                aria-label="Add draft tag"
                className="st-touch-adaptive min-h-[36px] min-w-0 flex-1 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
              />
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<PlusIcon size={13} />}
                disabled={!tagInput.trim()}
                onClick={() => handleAddTag(tagInput)}
              >
                Add Tag
              </Button>
            </div>

            {tagListOpen && tagSuggestions.length > 0 ? (
              <div
                role="listbox"
                aria-label="Known tag suggestions"
                className="flex max-h-32 flex-wrap gap-1 overflow-y-auto rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2"
              >
                {tagSuggestions.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    role="option"
                    aria-selected={false}
                    onClick={() => handleAddTag(tag)}
                    className="min-h-[28px] rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs text-[var(--text-secondary)] hover:border-[var(--border-active)] hover:text-[var(--accent-primary-text)]"
                  >
                    + {tag}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Tab 2: Damage Breakdown & Focus */}
      {activeTab === 'damage-focus' ? (
        <div className="space-y-4" data-testid="lab-editor-tab-damage-focus">
          {/* Damage Breakdown (10) */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                  Damage Breakdown (10 Action Types)
                </h4>
                <Badge variant="accent" size="sm" mono>
                  Derived Damage Focus: {formatScoreValue(draftDamageFocus, 2)}
                </Badge>
                {Math.abs(damageFocusDelta) >= 0.001 ? (
                  <Badge
                    variant={damageFocusDelta > 0 ? 'success' : 'danger'}
                    size="sm"
                    mono
                  >
                    {damageFocusDelta > 0 ? '+' : ''}
                    {formatScoreValue(damageFocusDelta, 2)} vs base
                  </Badge>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {DAMAGE_BREAKDOWN_FIELDS.map((field) => (
                <LabStatInput
                  key={field.key}
                  label={field.label}
                  value={draftCharacter.damageBreakdown[field.key]}
                  baseValue={baseCharacter.damageBreakdown[field.key]}
                  modified={modifiedPaths.has(field.fieldPath)}
                  step="any"
                  min={0}
                  normalizeInput={clampNonNegativeNumber}
                  onCommit={(val) => {
                    if (val !== undefined) onSetField(field.fieldPath, val);
                  }}
                  onReset={() => onResetField(field.fieldPath)}
                />
              ))}
            </div>
          </div>

          {/* Focus Metrics (14) */}
          <div className="space-y-2 border-t border-[var(--border-default)] pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                Focus Metrics ({CHARACTER_FOCUS_FIELDS.length})
              </h4>
              <Badge variant="default" size="sm" mono>
                {activeFocusCount} active
              </Badge>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {CHARACTER_FOCUS_FIELDS.map((field) => (
                <LabStatInput
                  key={field.key}
                  label={field.label}
                  value={draftCharacter.focus[field.key]}
                  baseValue={baseCharacter.focus[field.key]}
                  modified={modifiedPaths.has(field.fieldPath)}
                  step="any"
                  onCommit={(val) => {
                    if (val !== undefined) onSetField(field.fieldPath, val);
                  }}
                  onReset={() => onResetField(field.fieldPath)}
                />
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Tab 3: Benefits (11 fields including optional damageBonus override) */}
      {activeTab === 'benefits' ? (
        <div className="space-y-2" data-testid="lab-editor-tab-benefits">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
              Stat Benefits ({CHARACTER_BENEFITS_FIELDS.length})
            </h4>
            <Badge variant="default" size="sm" mono>
              {activeBenefitsCount} active
            </Badge>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {CHARACTER_BENEFITS_FIELDS.map((field) => {
              const isDamageBonus = field.key === 'damageBonus';
              const rawValue = draftCharacter.benefits[field.key];
              const normalizedValue = rawValue === null ? undefined : rawValue;
              const baseVal = baseCharacter.benefits[field.key];
              return (
                <LabStatInput
                  key={field.key}
                  label={field.label}
                  value={normalizedValue}
                  baseValue={baseVal}
                  modified={modifiedPaths.has(field.fieldPath)}
                  step="any"
                  allowClear={isDamageBonus}
                  placeholder={
                    isDamageBonus
                      ? `Auto (${formatScoreValue(draftDamageFocus, 2)})`
                      : undefined
                  }
                  helperText={
                    isDamageBonus
                      ? `Leave blank to derive ${formatScoreValue(draftDamageFocus, 2)} from Damage Breakdown`
                      : undefined
                  }
                  onCommit={(val) => {
                    if (isDamageBonus && val === undefined) {
                      onSetField(field.fieldPath, null);
                      return;
                    }
                    if (val !== undefined) {
                      onSetField(field.fieldPath, val);
                    }
                  }}
                  onReset={() => onResetField(field.fieldPath)}
                />
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Tab 4: Synergy & Formulas */}
      {activeTab === 'synergy' ? (
        <div className="space-y-3" data-testid="lab-editor-tab-synergy">
          <EffectBlockListEditor
            title="Synergy Bonus (Additional Ability)"
            blocks={draftCharacter.synergyBonus}
            onChange={(nextBlocks) => onSetField('synergyBonus', nextBlocks)}
            formulaScope="team"
            allowSelfScope
            onLintFormula={lintFormula}
            onPreviewBlock={handlePreviewBlock}
            symbolDocs={FORMULA_SYMBOL_DOCS}
            showCompiledMathToggle
            emptyMessage="No Additional Ability synergy effects configured."
            headerActions={
              <DraftFieldMarker
                modified={modifiedPaths.has('synergyBonus')}
                label="Synergy Bonus"
                onReset={() => onResetField('synergyBonus')}
              />
            }
          />

          <EffectBlockListEditor
            title="Team Synergy (Core / Global)"
            blocks={draftCharacter.teamSynergy}
            onChange={(nextBlocks) => onSetField('teamSynergy', nextBlocks)}
            formulaScope="team"
            allowSelfScope
            onLintFormula={lintFormula}
            onPreviewBlock={handlePreviewBlock}
            symbolDocs={FORMULA_SYMBOL_DOCS}
            showCompiledMathToggle
            emptyMessage="No Core / Global team synergy effects configured."
            headerActions={
              <DraftFieldMarker
                modified={modifiedPaths.has('teamSynergy')}
                label="Team Synergy"
                onReset={() => onResetField('teamSynergy')}
              />
            }
          />
        </div>
      ) : null}

      {/* Tab 5: Investments (Mindscapes M1-M6, Awakened Potential P1-P6 & Sig W-Engine draft editing) */}
      {activeTab === 'investments' ? (
        <div className="space-y-3" data-testid="lab-editor-tab-investments">
          <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-secondary)]">
            Draft-edit Signature W-Engine (W1), Mindscape M1–M6, and Awakened Potential P1–P6 modifiers in isolation. Pair with an Investment Comparison Scenario above (such as All S-Rank M2W1, All A-Rank M0, or All Awakened Potential P0 vs P6 Baseline) to evaluate their full meta impact.
          </div>

          {/* Signature W-Engine Name */}
          <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="lab-draft-sig-name"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Signature W-Engine Name
              </label>
              <DraftFieldMarker
                modified={modifiedPaths.has('investmentModifiers.sigWEngineName')}
                label="Sig W-Engine Name"
                baseSummary={
                  baseCharacter.investmentModifiers?.sigWEngineName ?? 'None'
                }
                onReset={() => onResetField('investmentModifiers.sigWEngineName')}
              />
            </div>
            <input
              id="lab-draft-sig-name"
              type="text"
              value={draftCharacter.investmentModifiers?.sigWEngineName ?? ''}
              onChange={(e) => {
                const val = e.target.value;
                onSetField(
                  'investmentModifiers.sigWEngineName',
                  val.trim().length === 0 ? null : val
                );
              }}
              placeholder="e.g. Hailstorm Shrine"
              className="st-touch-adaptive min-h-[36px] w-full rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
            />
          </div>

          {/* Tier Selector Pills */}
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="Investment modifier tier selector"
          >
            {INVESTMENT_TIERS.map((tier) => {
              const isSelected = tier.key === selectedInvTier;
              const entry =
                tier.key === 'sigWEngine'
                  ? draftCharacter.investmentModifiers?.sigWEngine
                  : isWEngineTierSelection(tier.key)
                    ? draftCharacter.investmentModifiers?.wEnginePhases?.[
                        wEngineSelectionToTier(tier.key)
                      ]
                    : isPotentialTierSelection(tier.key)
                      ? draftCharacter.investmentModifiers?.potentials?.[
                          potentialSelectionToTier(tier.key)
                        ]
                      : draftCharacter.investmentModifiers?.mindscapes?.[tier.key];
              const norm = normalizeInvestmentTierModifier(entry);
              const hasContent =
                Boolean(norm.summary) ||
                Boolean(norm.baseStrengthDelta) ||
                (norm.tagsToAdd?.length ?? 0) > 0 ||
                (norm.effects?.length ?? 0) > 0;
              const isModified = modifiedPaths.has(tier.fieldPath);
              return (
                <button
                  key={String(tier.key)}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setSelectedInvTier(tier.key)}
                  className={[
                    'inline-flex min-h-[32px] items-center gap-1.5 rounded-sm border px-2.5 text-xs font-semibold transition-colors',
                    isSelected
                      ? 'border-[var(--border-active)] bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                      : isModified
                        ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                  ].join(' ')}
                >
                  <span>{tier.label}</span>
                  {hasContent ? (
                    <span
                      className={[
                        'h-1.5 w-1.5 rounded-full',
                        isSelected
                          ? 'bg-[var(--accent-primary-ink)]'
                          : 'bg-[var(--status-info)]',
                      ].join(' ')}
                      title="Has configured effects"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Active Tier Editor */}
          <div className="space-y-3 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                  Editing {activeTierMeta.label} Modifier
                </span>
                <DraftFieldMarker
                  modified={modifiedPaths.has(activeTierMeta.fieldPath)}
                  label={activeTierMeta.label}
                  onReset={() => onResetField(activeTierMeta.fieldPath)}
                />
              </div>

              {rawTierEntry !== undefined ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onSetField(activeTierMeta.fieldPath, null)}
                >
                  Clear {activeTierMeta.label}
                </Button>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[var(--text-secondary)]">
                  Summary Note
                </span>
                <input
                  type="text"
                  value={activeTierMod.summary ?? ''}
                  onChange={(e) =>
                    commitTierModifier({
                      ...activeTierMod,
                      summary: e.target.value,
                    })
                  }
                  placeholder={`Short note for ${activeTierMeta.label}...`}
                  className="st-touch-adaptive min-h-[36px] w-full rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
                />
              </label>

              <LabStatInput
                label="Flat Base Strength Delta"
                value={activeTierMod.baseStrengthDelta}
                modified={false}
                step={0.05}
                allowClear
                placeholder="0"
                onCommit={(val) =>
                  commitTierModifier({
                    ...activeTierMod,
                    baseStrengthDelta: val,
                  })
                }
                onReset={() =>
                  commitTierModifier({
                    ...activeTierMod,
                    baseStrengthDelta: undefined,
                  })
                }
              />
            </div>

            {/* Tier tagsToAdd */}
            <div className="space-y-1.5">
              <label
                htmlFor={invTagInputId}
                className="text-xs font-medium text-[var(--text-secondary)]"
              >
                Tags Added When Active ({activeTierMod.tagsToAdd?.length ?? 0})
              </label>
              {(activeTierMod.tagsToAdd?.length ?? 0) > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {activeTierMod.tagsToAdd!.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 rounded-sm border border-[var(--border-active)] bg-[var(--accent-primary-soft)] px-2 py-0.5 text-xs font-medium text-[var(--accent-primary-text)]"
                    >
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() =>
                          commitTierModifier({
                            ...activeTierMod,
                            tagsToAdd: (activeTierMod.tagsToAdd ?? []).filter(
                              (t) => t !== tag
                            ),
                          })
                        }
                        aria-label={`Remove tier tag ${tag}`}
                        className="inline-flex h-5 w-5 items-center justify-center rounded-sm hover:bg-[var(--bg-elevated)]"
                      >
                        <CloseIcon size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
              <div className="flex items-center gap-2">
                <input
                  id={invTagInputId}
                  type="text"
                  value={invTagInput}
                  onChange={(e) => setInvTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddInvTag(invTagInput);
                    }
                  }}
                  placeholder="Optional tag injected by this tier..."
                  className="st-touch-adaptive min-h-[34px] min-w-0 flex-1 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!invTagInput.trim()}
                  onClick={() => handleAddInvTag(invTagInput)}
                >
                  Add
                </Button>
              </div>
            </div>

            {/* Tier Effect Blocks */}
            <EffectBlockListEditor
              title={`${activeTierMeta.label} Effect Blocks`}
              blocks={activeTierMod.effects ?? []}
              onChange={(nextEffects) =>
                commitTierModifier({ ...activeTierMod, effects: nextEffects })
              }
              formulaScope="team"
              allowSelfScope
              onLintFormula={lintFormula}
              onPreviewBlock={handlePreviewBlock}
              symbolDocs={FORMULA_SYMBOL_DOCS}
              showCompiledMathToggle
              emptyMessage={`No effect blocks configured for ${activeTierMeta.label}. Add a Stat Buff (Tier 1) or Formula (Tier 2) block.`}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
