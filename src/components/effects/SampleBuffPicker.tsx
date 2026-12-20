import { useMemo, useState } from 'react';
import { CANONICAL_SAMPLE_BUFFS } from '@/data';
import type {
  Attribute,
  EffectBlock,
  ResistantDmgPct,
  SampleBuffPreset,
} from '@/types';
import { AttributeGlyph, getAttributeCssVars } from './AttributeBadge';
import {
  buildFullBossEffectsPayload,
  cloneEffectBlocksWithIds,
  filterSampleBuffs,
  formatBossCombatProfileSubtext,
  formatStatEffectSummary,
  groupSampleBuffsByBoss,
  sanitizeElementModifiers,
  type SampleBuffFilterCategory,
} from './effectHelpers';

export interface SampleBuffApplyMeta {
  mode: 'preset' | 'fullBoss';
  label: string;
  presetIds: string[];
  presets: SampleBuffPreset[];
  bossGroup?: string;
  weak?: Attribute[];
  resistant?: Attribute[];
  resistantDmgPct?: ResistantDmgPct;
  stunDurationSec?: number;
  stunDmgMultPct?: number;
  dazeBarPct?: number;
}

export interface SampleBuffPickerProps {
  buffs?: readonly SampleBuffPreset[];
  onApplyEffects: (effects: EffectBlock[], meta: SampleBuffApplyMeta) => void;
  onSelectPreset?: (preset: SampleBuffPreset) => void;
  onApplyBossGroup?: (
    bossGroup: string,
    payload: ReturnType<typeof buildFullBossEffectsPayload>
  ) => void;
  presentation?: 'drawer' | 'popover' | 'inline';
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  triggerLabel?: string;
  closeOnApply?: boolean;
  initialCategory?: SampleBuffFilterCategory;
  title?: string;
  className?: string;
}

function PresetEffectPreview({ preset }: { preset: SampleBuffPreset }) {
  return (
    <div className="mt-2 space-y-1.5">
      {preset.effects.map((eff, idx) => {
        if (eff.type === 'elementMod') {
          const clean = sanitizeElementModifiers(eff.weak, eff.resistant);
          return (
            <div
              key={`${preset.id}-elem-${idx}`}
              className="flex flex-wrap items-center gap-1.5 text-xs"
            >
              {clean.weak.length > 0 && (
                <span className="inline-flex flex-wrap items-center gap-1 rounded border border-[var(--status-success)] bg-[rgba(34,197,94,0.1)] px-1.5 py-0.5 text-[var(--status-success)]">
                  <span className="font-semibold">Weak:</span>
                  {clean.weak.map((attr) => (
                    <span
                      key={attr}
                      className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)]"
                    >
                      <AttributeGlyph attribute={attr} size={12} />
                      {attr}
                    </span>
                  ))}
                </span>
              )}
              {clean.resistant.length > 0 && (
                <span className="inline-flex flex-wrap items-center gap-1 rounded border border-[var(--status-danger)] bg-[rgba(239,68,68,0.1)] px-1.5 py-0.5 text-[var(--status-danger)]">
                  <span className="font-semibold">
                    Resist{eff.resistantDmgPct === 40 ? ' (-40% DMG)' : ''}:
                  </span>
                  {clean.resistant.map((attr) => {
                    const { colorVar } = getAttributeCssVars(attr);
                    return (
                      <span
                        key={attr}
                        className="inline-flex items-center gap-1 font-medium"
                        style={{ color: colorVar }}
                      >
                        <AttributeGlyph attribute={attr} size={12} />
                        {attr}
                      </span>
                    );
                  })}
                </span>
              )}
              {clean.weak.length === 0 && clean.resistant.length === 0 && (
                <span className="text-xs text-[var(--text-muted)]">
                  Neutral elemental modifiers
                </span>
              )}
            </div>
          );
        }

        if (eff.type === 'formula') {
          return (
            <code
              key={`${preset.id}-formula-${idx}`}
              className="font-mono-num block truncate rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-secondary)]"
              title={eff.expression}
            >
              {eff.expression}
            </code>
          );
        }

        return (
          <div
            key={`${preset.id}-other-${idx}`}
            className="font-mono-num text-xs text-[var(--text-secondary)]"
          >
            {eff.type === 'flat' ? `Flat ${eff.value}` : formatStatEffectSummary(eff)}
          </div>
        );
      })}
    </div>
  );
}

export function SampleBuffPicker({
  buffs = CANONICAL_SAMPLE_BUFFS.buffs,
  onApplyEffects,
  onSelectPreset,
  onApplyBossGroup,
  presentation = 'drawer',
  open: controlledOpen,
  defaultOpen,
  onOpenChange,
  triggerLabel = 'Sample Buffs & Bosses',
  closeOnApply = true,
  initialCategory = 'all',
  title = 'Canonical Sample Buffs & Boss Mechanics',
  className = '',
}: SampleBuffPickerProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState<boolean>(
    defaultOpen ?? presentation === 'inline'
  );
  const [category, setCategory] =
    useState<SampleBuffFilterCategory>(initialCategory);
  const [search, setSearch] = useState<string>('');

  const isOpen =
    presentation === 'inline'
      ? true
      : controlledOpen !== undefined
        ? controlledOpen
        : uncontrolledOpen;

  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };

  const stageBuffCount = useMemo(
    () => buffs.filter((b) => b.category === 'stageBuff').length,
    [buffs]
  );
  const bossMechCount = useMemo(
    () => buffs.filter((b) => b.category === 'bossMechanic').length,
    [buffs]
  );

  const filteredBuffs = useMemo(
    () => filterSampleBuffs(buffs, { category, search }),
    [buffs, category, search]
  );

  const groupedEntries = useMemo(
    () => groupSampleBuffsByBoss(filteredBuffs),
    [filteredBuffs]
  );

  const handleSelectIndividual = (preset: SampleBuffPreset) => {
    const cloned = cloneEffectBlocksWithIds(
      preset.effects.map((eff) => ({
        ...eff,
        label:
          eff.label ??
          `${preset.name}${preset.subtitle ? ` — ${preset.subtitle}` : ''}`,
      })),
      preset.id
    );

    const elemBlock = cloned.find((e) => e.type === 'elementMod');
    const resDmgPct =
      (elemBlock?.type === 'elementMod' ? elemBlock.resistantDmgPct : undefined) ??
      preset.resistantDmgPct;
    onSelectPreset?.(preset);
    onApplyEffects(cloned, {
      mode: 'preset',
      label: preset.name,
      presetIds: [preset.id],
      presets: [preset],
      bossGroup: preset.bossGroup,
      weak: elemBlock?.type === 'elementMod' ? elemBlock.weak : undefined,
      resistant:
        elemBlock?.type === 'elementMod' ? elemBlock.resistant : undefined,
      ...(resDmgPct !== undefined ? { resistantDmgPct: resDmgPct } : {}),
      ...(preset.stunDurationSec !== undefined
        ? { stunDurationSec: preset.stunDurationSec }
        : {}),
      ...(preset.stunDmgMultPct !== undefined
        ? { stunDmgMultPct: preset.stunDmgMultPct }
        : {}),
      ...(preset.dazeBarPct !== undefined
        ? { dazeBarPct: preset.dazeBarPct }
        : {}),
    });

    if (closeOnApply && presentation !== 'inline') {
      setOpen(false);
    }
  };

  const handleApplyFullBoss = (bossGroup: string) => {
    // Always resolve full boss from ALL buffs so even if filtered by search,
    // both Elements + Mechanics from that bossGroup are applied!
    const payload = buildFullBossEffectsPayload(buffs, bossGroup);
    onApplyBossGroup?.(bossGroup, payload);
    onApplyEffects(payload.effects, {
      mode: 'fullBoss',
      label: payload.name,
      presetIds: payload.presets.map((p) => p.id),
      presets: payload.presets,
      bossGroup,
      weak: payload.weak,
      resistant: payload.resistant,
      ...(payload.resistantDmgPct !== undefined
        ? { resistantDmgPct: payload.resistantDmgPct }
        : {}),
      ...(payload.stunDurationSec !== undefined
        ? { stunDurationSec: payload.stunDurationSec }
        : {}),
      ...(payload.stunDmgMultPct !== undefined
        ? { stunDmgMultPct: payload.stunDmgMultPct }
        : {}),
      ...(payload.dazeBarPct !== undefined
        ? { dazeBarPct: payload.dazeBarPct }
        : {}),
    });

    if (closeOnApply && presentation !== 'inline') {
      setOpen(false);
    }
  };

  const pickerBody = (
    <div
      data-testid="sample-buff-picker-panel"
      className={`flex flex-col gap-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 shadow-xl ${
        presentation === 'drawer'
          ? 'h-full max-h-[85dvh] w-full max-w-2xl overflow-hidden'
          : presentation === 'popover'
            ? 'max-h-[75dvh] w-full max-w-xl overflow-hidden'
            : 'w-full'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] pb-2.5">
        <div>
          <h3 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
            {title}
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Pick an individual preset or apply a boss&apos;s combined Elements + Mechanics in one click.
          </p>
        </div>

        {presentation !== 'inline' && (
          <button
            type="button"
            aria-label="Close sample buff picker"
            onClick={() => setOpen(false)}
            className="min-h-[44px] sm:min-h-[34px] rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            Close
          </button>
        )}
      </div>

      {/* Category Filter Tabs + Search */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="flex flex-wrap gap-1.5"
          role="tablist"
          aria-label="Sample buff categories"
        >
          {(
            [
              { key: 'all', label: `All (${buffs.length})` },
              { key: 'stageBuff', label: `Stage Buffs (${stageBuffCount})` },
              { key: 'bossMechanic', label: `Boss Mechanics (${bossMechCount})` },
            ] as const
          ).map((tab) => {
            const active = category === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(tab.key)}
                className={`min-h-[44px] sm:min-h-[34px] rounded px-3 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                    : 'border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, boss, element, formula..."
          aria-label="Search sample buffs"
          className="min-h-[44px] sm:min-h-[34px] w-full rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none sm:max-w-xs"
        />
      </div>

      {/* Preset List */}
      <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
        {groupedEntries.length === 0 ? (
          <div className="rounded border border-dashed border-[var(--border-default)] bg-[var(--bg-subtle)] p-6 text-center text-xs text-[var(--text-secondary)]">
            No presets match &ldquo;{search}&rdquo;.
          </div>
        ) : (
          groupedEntries.map((group) => {
            if (group.bossGroup) {
              const fullGroupPresets = buffs.filter(
                (b) => b.bossGroup === group.bossGroup
              );
              const groupHasFullBoss =
                fullGroupPresets.length > 1 ||
                (group.hasElementMod && group.hasMechanics);
              const bossProfileSubtext =
                group.stunDurationSec !== undefined ||
                group.stunDmgMultPct !== undefined ||
                group.dazeBarPct !== undefined ||
                group.resistantDmgPct !== undefined
                  ? formatBossCombatProfileSubtext({
                      resistant: group.hasResistant ? ['Ice'] : [],
                      resistantDmgPct: group.resistantDmgPct,
                      stunDurationSec: group.stunDurationSec,
                      stunDmgMultPct: group.stunDmgMultPct,
                      dazeBarPct: group.dazeBarPct,
                      includeDefaults: true,
                    })
                  : '';

              return (
                <div
                  key={`group-${group.bossGroup}`}
                  data-boss-group={group.bossGroup}
                  className="rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-xs font-bold tracking-wide text-[var(--text-primary)]">
                        {group.title}
                      </span>
                      <span className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs text-[var(--accent-secondary)]">
                        Boss Group · {fullGroupPresets.length} part
                        {fullGroupPresets.length === 1 ? '' : 's'}
                      </span>
                      {bossProfileSubtext && (
                        <span
                          data-testid={`boss-profile-subtext-${group.bossGroup}`}
                          className="font-mono-num text-xs text-[var(--text-secondary)]"
                        >
                          {bossProfileSubtext}
                        </span>
                      )}
                    </div>

                    {groupHasFullBoss && (
                      <button
                        type="button"
                        onClick={() => handleApplyFullBoss(group.bossGroup!)}
                        className="chamfer-sm min-h-[44px] sm:min-h-[32px] bg-[var(--accent-primary)] px-3 text-xs font-bold text-[var(--accent-primary-ink)] transition-opacity hover:opacity-90"
                      >
                        Apply Full Boss (Elements + Mechanics)
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    {group.presets.map((preset) => (
                      <div
                        key={preset.id}
                        data-preset-id={preset.id}
                        className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-[var(--text-primary)]">
                                {preset.subtitle ?? preset.name}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSelectIndividual(preset)}
                            className="min-h-[44px] sm:min-h-[32px] shrink-0 rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-active)] hover:text-[var(--accent-primary-text)]"
                          >
                            Apply Preset
                          </button>
                        </div>
                        <PresetEffectPreview preset={preset} />
                      </div>
                    ))}
                  </div>
                </div>
              );
            }

            // Ungrouped (Stage Buff or standalone Boss Mechanic)
            const preset = group.presets[0]!;
            return (
              <div
                key={preset.id}
                data-preset-id={preset.id}
                className="rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {preset.name}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-xs font-medium ${
                        preset.category === 'stageBuff'
                          ? 'border-[var(--status-info)] bg-[rgba(56,189,248,0.12)] text-[var(--status-info)]'
                          : 'border-[var(--accent-secondary)] bg-[var(--accent-secondary-soft)] text-[var(--accent-secondary)]'
                      }`}
                    >
                      {preset.category === 'stageBuff'
                        ? 'Stage Buff'
                        : 'Boss Mechanic'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSelectIndividual(preset)}
                    className="min-h-[44px] sm:min-h-[32px] shrink-0 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-active)] hover:text-[var(--accent-primary-text)]"
                  >
                    Apply Preset
                  </button>
                </div>
                <PresetEffectPreview preset={preset} />
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  if (presentation === 'inline') {
    return (
      <div className={className} data-testid="sample-buff-picker">
        {pickerBody}
      </div>
    );
  }

  return (
    <div
      className={`relative inline-block ${className}`}
      data-testid="sample-buff-picker"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && isOpen) setOpen(false);
      }}
    >
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setOpen(!isOpen)}
        className="min-h-[44px] sm:min-h-[34px] rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-active)] hover:text-[var(--accent-primary-text)]"
      >
        {triggerLabel}
      </button>

      {isOpen && presentation === 'popover' && (
        <div className="absolute right-0 top-full z-40 mt-2 w-[min(92vw,36rem)]">
          {pickerBody}
        </div>
      )}

      {isOpen && presentation === 'drawer' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] p-3 sm:justify-end sm:p-4"
        >
          {pickerBody}
        </div>
      )}
    </div>
  );
}
