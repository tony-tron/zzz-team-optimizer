import { useEffect, useMemo, useState } from 'react';
import { EffectBlockListEditor } from '@/components/effects';
import { AdaptiveDrawer, Badge, Button } from '@/components/ui';
import { DEFAULT_ACCOUNT_BENCHMARK_CONFIG } from '@/data';
import {
  buildAccountBenchmarkGauntlet,
  FORMULA_SYMBOL_DOCS,
  lintFormula,
  previewEffectBlock,
} from '@/engine';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  PlusIcon,
  ResetIcon,
  SettingsIcon,
  TrashIcon,
  WarningIcon,
} from '@/icons';
import { cloneValue, deepEqualValues } from '@/schema';
import type {
  AccountBenchmarkConfig,
  AccountBenchmarkPillar,
  AccountBenchmarkPillarVariant,
  AccountBenchmarkTrait,
  Character,
  EffectBlock,
  Specialty,
} from '@/types';
import { validateAccountBenchmarkConfig } from './whoToBuildHelpers';

export interface AccountBenchmarkDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  config: AccountBenchmarkConfig;
  characters: readonly Character[];
  isCustomized: boolean;
  onApply: (config: AccountBenchmarkConfig) => void;
  onReset: () => void;
}

const SPECIALTY_CHOICES: readonly Specialty[] = [
  'Attack',
  'Anomaly',
  'Rupture',
  'Armorer',
  'Stun',
  'Support',
  'Defense',
];

export function AccountBenchmarkDrawer({
  isOpen,
  onClose,
  config,
  characters,
  isCustomized,
  onApply,
  onReset,
}: AccountBenchmarkDrawerProps) {
  const [draft, setDraft] = useState<AccountBenchmarkConfig>(() => cloneValue(config));
  const [expandedVariants, setExpandedVariants] = useState<Record<string, boolean>>({});
  const [expandedTraits, setExpandedTraits] = useState<Record<string, boolean>>({});
  const [previewExpanded, setPreviewExpanded] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraft(cloneValue(config));
    }
  }, [isOpen, config]);

  const validationErrors = useMemo(
    () => validateAccountBenchmarkConfig(draft),
    [draft]
  );

  const previewGauntlet = useMemo(
    () => buildAccountBenchmarkGauntlet(characters, draft),
    [characters, draft]
  );

  const hasUnsavedChanges = useMemo(
    () => !deepEqualValues(draft, config),
    [draft, config]
  );

  const matchesDefaults = useMemo(
    () => deepEqualValues(draft, DEFAULT_ACCOUNT_BENCHMARK_CONFIG),
    [draft]
  );

  const toggleVariantExpand = (key: string) => {
    setExpandedVariants((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleTraitExpand = (id: string) => {
    setExpandedTraits((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const updatePillar = (
    pillarIdx: number,
    updater: (pillar: AccountBenchmarkPillar) => AccountBenchmarkPillar
  ) => {
    setDraft((prev) => ({
      ...prev,
      pillars: prev.pillars.map((p, i) => (i === pillarIdx ? updater(p) : p)),
    }));
  };

  const updateVariant = (
    pillarIdx: number,
    variantIdx: number,
    updater: (variant: AccountBenchmarkPillarVariant) => AccountBenchmarkPillarVariant
  ) => {
    updatePillar(pillarIdx, (pillar) => ({
      ...pillar,
      variants: pillar.variants.map((v, i) => (i === variantIdx ? updater(v) : v)),
    }));
  };

  const addCustomPillar = () => {
    const uid = `pillar-${Date.now().toString(36)}`;
    const varId = `${uid}-v1`;
    setDraft((prev) => ({
      ...prev,
      pillars: [
        ...prev.pillars,
        {
          id: uid,
          label: `Custom Pillar ${prev.pillars.length + 1}`,
          enabled: true,
          variants: [
            {
              id: varId,
              label: 'Default Variant',
              weight: 1,
              effects: [],
            },
          ],
        },
      ],
    }));
    setExpandedVariants((prev) => ({ ...prev, [`${uid}:${varId}`]: true }));
  };

  const addVariantToPillar = (pillarIdx: number, pillarId: string) => {
    const varId = `var-${Date.now().toString(36)}`;
    updatePillar(pillarIdx, (pillar) => ({
      ...pillar,
      variants: [
        ...pillar.variants,
        {
          id: varId,
          label: `${pillar.label} · Variant ${pillar.variants.length + 1}`,
          weight: 1,
          effects: [],
        },
      ],
    }));
    setExpandedVariants((prev) => ({ ...prev, [`${pillarId}:${varId}`]: true }));
  };

  const addTrait = () => {
    const tid = `trait-${Date.now().toString(36)}`;
    setDraft((prev) => ({
      ...prev,
      traits: [
        ...(prev.traits ?? []),
        {
          id: tid,
          label: 'Custom Boss Trait',
          enabled: true,
          everyNSlots: 3,
          effects: [],
        },
      ],
    }));
    setExpandedTraits((prev) => ({ ...prev, [tid]: true }));
  };

  const updateTrait = (
    traitIdx: number,
    updater: (trait: AccountBenchmarkTrait) => AccountBenchmarkTrait
  ) => {
    setDraft((prev) => ({
      ...prev,
      traits: (prev.traits ?? []).map((t, i) => (i === traitIdx ? updater(t) : t)),
    }));
  };

  const removeTrait = (traitIdx: number) => {
    setDraft((prev) => ({
      ...prev,
      traits: (prev.traits ?? []).filter((_, i) => i !== traitIdx),
    }));
  };

  const handleApply = () => {
    if (validationErrors.length > 0) return;
    onApply(cloneValue(draft));
    onClose();
  };

  const handleReset = () => {
    setDraft(cloneValue(DEFAULT_ACCOUNT_BENCHMARK_CONFIG));
    onReset();
  };

  return (
    <AdaptiveDrawer
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title={
        <span className="inline-flex items-center gap-2">
          <SettingsIcon
            size={18}
            className="shrink-0 text-[var(--accent-primary-text)]"
          />
          <span>Account Benchmark</span>
        </span>
      }
      subtitle="Customize Evergreen Gauntlet matchups, precision mode, urgency curve, pillars, and meta shift traits."
      headerExtra={
        isCustomized ? (
          <Badge variant="accent" size="sm">
            Customized
          </Badge>
        ) : (
          <Badge variant="default" size="sm">
            Default
          </Badge>
        )
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleReset}
            disabled={matchesDefaults && !isCustomized}
            leftIcon={<ResetIcon size={14} />}
          >
            Reset Defaults
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleApply}
              disabled={validationErrors.length > 0 || !hasUnsavedChanges}
            >
              Apply Benchmark
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {validationErrors.length > 0 ? (
          <div className="rounded-sm border border-[var(--status-danger)] bg-[color-mix(in_srgb,var(--status-danger)_10%,transparent)] p-3 text-xs text-[var(--status-danger)]">
            <div className="flex items-center gap-1.5 font-semibold">
              <WarningIcon size={14} />
              <span>Benchmark Validation Issues</span>
            </div>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {validationErrors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* 1. Gauntlet & Curve Knobs */}
        <section className="space-y-3.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
          <div>
            <h3 className="text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase">
              Gauntlet &amp; Urgency Curve
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Anchors Account Strength to 100.0 against all released agents at
              baseline M0W0 investment.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              Gauntlet Precision
            </label>
            <div
              className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
              data-testid="benchmark-gauntlet-mode"
            >
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => {
                    const next = { ...prev };
                    delete next.gauntletMode;
                    return next;
                  })
                }
                aria-pressed={draft.gauntletMode !== 'highPrecision'}
                className={`cursor-pointer rounded-sm border px-2.5 py-2 text-left transition-colors ${
                  draft.gauntletMode !== 'highPrecision'
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <div className="text-xs font-semibold">Standard (8 Rotations)</div>
                <div className="mt-0.5 text-[11px] opacity-80">
                  Single-weakness 6×4 core gauntlet · fastest
                </div>
              </button>
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    gauntletMode: 'highPrecision',
                  }))
                }
                aria-pressed={draft.gauntletMode === 'highPrecision'}
                className={`cursor-pointer rounded-sm border px-2.5 py-2 text-left transition-colors ${
                  draft.gauntletMode === 'highPrecision'
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <div className="text-xs font-semibold">
                  High Precision (2×8 Parallel)
                </div>
                <div className="mt-0.5 text-[11px] opacity-80">
                  Core + Dual-Weakness shifted gauntlet (multi-element teams)
                </div>
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              Resistances / Slot
            </label>
            <div className="grid grid-cols-4 gap-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-1">
              {[0, 1, 2, 3].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, resistancesPerSlot: val }))
                  }
                  className={`cursor-pointer rounded-sm py-1 text-xs font-semibold transition-colors ${
                    draft.resistancesPerSlot === val
                      ? 'border border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {val}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="benchmark-span-input"
                className="block text-[11px] font-semibold text-[var(--text-secondary)]"
              >
                Urgency Span
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  id="benchmark-span-input"
                  type="number"
                  min={2}
                  max={15}
                  step={0.5}
                  value={draft.benchmarkSpan}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      benchmarkSpan: Number(e.target.value),
                    }))
                  }
                  className="font-mono-num w-20 shrink-0 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-sm font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    { v: 5.0, label: 'Steep' },
                    { v: 7.0, label: 'Bal' },
                    { v: 10.0, label: 'Flat' },
                  ].map((preset) => (
                    <button
                      key={preset.v}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, benchmarkSpan: preset.v }))
                      }
                      className={`cursor-pointer rounded-sm border px-2 py-1 text-[11px] font-medium ${
                        Math.abs(draft.benchmarkSpan - preset.v) < 1e-6
                          ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="benchmark-overkill-input"
                className="block text-[11px] font-semibold text-[var(--text-secondary)]"
              >
                Overkill Slope (≥100)
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  id="benchmark-overkill-input"
                  type="number"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={draft.overkillSlope}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      overkillSlope: Number(e.target.value),
                    }))
                  }
                  className="font-mono-num w-20 shrink-0 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-sm font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-1">
                  {[0.2, 0.4, 0.65].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, overkillSlope: preset }))
                      }
                      className={`font-mono-num cursor-pointer rounded-sm border px-2 py-1 text-[11px] font-medium ${
                        Math.abs(draft.overkillSlope - preset) < 1e-6
                          ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                          : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Archetype Pillars & Sub-Variants */}
        <section className="space-y-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase">
                Archetype Pillars &amp; Variants
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Each enabled pillar pairs with all {previewGauntlet.elements.length}{' '}
                non-Lumiflux elements. Variant weights apportion across slots.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={addCustomPillar}
              leftIcon={<PlusIcon size={12} />}
            >
              Add Pillar
            </Button>
          </div>

          <div className="space-y-2.5">
            {draft.pillars.map((pillar, pIdx) => (
              <div
                key={pillar.id}
                className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        checked={pillar.enabled !== false}
                        onChange={(e) =>
                          updatePillar(pIdx, (p) => ({
                            ...p,
                            enabled: e.target.checked,
                          }))
                        }
                        className="accent-[var(--accent-primary)]"
                      />
                      <input
                        type="text"
                        value={pillar.label}
                        onChange={(e) =>
                          updatePillar(pIdx, (p) => ({ ...p, label: e.target.value }))
                        }
                        aria-label={`Pillar label for ${pillar.id}`}
                        className="w-36 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
                      />
                    </label>

                    <select
                      value={pillar.requiresSpecialty ?? ''}
                      onChange={(e) => {
                        const val = e.target.value as Specialty | '';
                        updatePillar(pIdx, (p) => {
                          const next = { ...p };
                          if (val) next.requiresSpecialty = val;
                          else delete next.requiresSpecialty;
                          return next;
                        });
                      }}
                      aria-label={`Required specialty for ${pillar.label}`}
                      className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]"
                    >
                      <option value="">Always active</option>
                      {SPECIALTY_CHOICES.map((spec) => (
                        <option key={spec} value={spec}>
                          Requires {spec}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => addVariantToPillar(pIdx, pillar.id)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
                    >
                      <PlusIcon size={11} />
                      <span>Variant</span>
                    </button>
                    {draft.pillars.length > 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            pillars: prev.pillars.filter((_, i) => i !== pIdx),
                          }))
                        }
                        aria-label={`Remove pillar ${pillar.label}`}
                        className="cursor-pointer rounded-sm p-1 text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                      >
                        <TrashIcon size={13} />
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="mt-2.5 space-y-2">
                  {pillar.variants.map((variant, vIdx) => {
                    const expKey = `${pillar.id}:${variant.id}`;
                    const isVarExpanded = Boolean(expandedVariants[expKey]);
                    return (
                      <div
                        key={variant.id}
                        className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={variant.label}
                              onChange={(e) =>
                                updateVariant(pIdx, vIdx, (v) => ({
                                  ...v,
                                  label: e.target.value,
                                }))
                              }
                              aria-label={`Variant label ${variant.id}`}
                              className="w-44 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--text-primary)]"
                            />
                            <label className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                              <span>Weight</span>
                              <input
                                type="number"
                                min={0}
                                max={20}
                                step={1}
                                value={variant.weight}
                                onChange={(e) =>
                                  updateVariant(pIdx, vIdx, (v) => ({
                                    ...v,
                                    weight: Number(e.target.value),
                                  }))
                                }
                                className="font-mono-num w-14 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs font-semibold text-[var(--text-primary)]"
                              />
                            </label>
                            <Badge variant="default" size="sm">
                              {variant.effects.length} effects
                            </Badge>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => toggleVariantExpand(expKey)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            >
                              <span>{isVarExpanded ? 'Hide' : 'Edit Effects'}</span>
                              {isVarExpanded ? (
                                <ChevronUpIcon size={11} />
                              ) : (
                                <ChevronDownIcon size={11} />
                              )}
                            </button>
                            {pillar.variants.length > 1 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  updatePillar(pIdx, (p) => ({
                                    ...p,
                                    variants: p.variants.filter((_, i) => i !== vIdx),
                                  }))
                                }
                                aria-label={`Remove variant ${variant.label}`}
                                className="cursor-pointer rounded-sm p-1 text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                              >
                                <TrashIcon size={12} />
                              </button>
                            ) : null}
                          </div>
                        </div>

                        {isVarExpanded ? (
                          <div className="mt-2.5 border-t border-[var(--border-default)] pt-2.5">
                            <EffectBlockListEditor
                              blocks={variant.effects}
                              onChange={(nextBlocks: EffectBlock[]) =>
                                updateVariant(pIdx, vIdx, (v) => ({
                                  ...v,
                                  effects: nextBlocks,
                                }))
                              }
                              title={`${variant.label} Stage Buffs`}
                              emptyMessage="No pillar stage modifiers yet."
                              formulaScope="team"
                              onLintFormula={lintFormula}
                              onPreviewBlock={(block) => previewEffectBlock(block)}
                              symbolDocs={FORMULA_SYMBOL_DOCS}
                              allowSelfScope={false}
                            />
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 3. Cross-Cutting Boss Traits */}
        <section className="space-y-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase">
                Cross-Cutting Boss Traits (Meta Shifts)
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Optional recurring mechanics injected every N gauntlet slots (e.g.,
                Evasive Assist Check).
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={addTrait}
              leftIcon={<PlusIcon size={12} />}
            >
              Add Trait
            </Button>
          </div>

          {(draft.traits ?? []).length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] italic">
              No cross-cutting traits configured.
            </p>
          ) : (
            <div className="space-y-2">
              {(draft.traits ?? []).map((trait, tIdx) => {
                const isExpanded = Boolean(expandedTraits[trait.id]);
                return (
                  <div
                    key={trait.id}
                    className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={trait.enabled}
                            onChange={(e) =>
                              updateTrait(tIdx, (t) => ({
                                ...t,
                                enabled: e.target.checked,
                              }))
                            }
                            className="accent-[var(--accent-primary)]"
                          />
                          <input
                            type="text"
                            value={trait.label}
                            onChange={(e) =>
                              updateTrait(tIdx, (t) => ({
                                ...t,
                                label: e.target.value,
                              }))
                            }
                            aria-label={`Trait label ${trait.id}`}
                            className="w-48 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-0.5 text-xs font-semibold text-[var(--text-primary)]"
                          />
                        </label>
                        <label className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                          <span>Every</span>
                          <input
                            type="number"
                            min={1}
                            max={24}
                            step={1}
                            value={trait.everyNSlots}
                            onChange={(e) =>
                              updateTrait(tIdx, (t) => ({
                                ...t,
                                everyNSlots: Number(e.target.value),
                              }))
                            }
                            className="font-mono-num w-12 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs font-semibold text-[var(--text-primary)]"
                          />
                          <span>slots</span>
                        </label>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleTraitExpand(trait.id)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <span>{isExpanded ? 'Hide' : 'Edit Effects'}</span>
                          {isExpanded ? (
                            <ChevronUpIcon size={11} />
                          ) : (
                            <ChevronDownIcon size={11} />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeTrait(tIdx)}
                          aria-label={`Remove trait ${trait.label}`}
                          className="cursor-pointer rounded-sm p-1 text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                        >
                          <TrashIcon size={12} />
                        </button>
                      </div>
                    </div>

                    {isExpanded ? (
                      <div className="mt-2.5 border-t border-[var(--border-default)] pt-2.5">
                        <EffectBlockListEditor
                          blocks={trait.effects}
                          onChange={(nextBlocks: EffectBlock[]) =>
                            updateTrait(tIdx, (t) => ({ ...t, effects: nextBlocks }))
                          }
                          title={`${trait.label} Effects`}
                          emptyMessage="No trait effects yet."
                          formulaScope="team"
                          onLintFormula={lintFormula}
                          onPreviewBlock={(block) => previewEffectBlock(block)}
                          symbolDocs={FORMULA_SYMBOL_DOCS}
                          allowSelfScope={false}
                        />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 4. Generated Gauntlet Preview */}
        <section className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
          <button
            type="button"
            onClick={() => setPreviewExpanded((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between text-left"
          >
            <div>
              <h3 className="text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase">
                Generated Gauntlet Preview
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {previewGauntlet.elements.length} elements ×{' '}
                {previewGauntlet.pillars.length} pillars = {previewGauntlet.slots.length}{' '}
                matchups across {previewGauntlet.rotations.length} rotations
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary-text)]">
              <span>{previewExpanded ? 'Hide Grid' : 'Inspect Grid'}</span>
              {previewExpanded ? (
                <ChevronUpIcon size={14} />
              ) : (
                <ChevronDownIcon size={14} />
              )}
            </span>
          </button>

          {previewExpanded ? (
            <div className="mt-3 max-h-72 overflow-y-auto rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)]">
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="sticky top-0 bg-[var(--bg-elevated)] text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                  <tr>
                    <th className="border-b border-[var(--border-default)] px-2 py-1.5">
                      Rot
                    </th>
                    <th className="border-b border-[var(--border-default)] px-2 py-1.5">
                      Weak
                    </th>
                    <th className="border-b border-[var(--border-default)] px-2 py-1.5">
                      Variant
                    </th>
                    <th className="border-b border-[var(--border-default)] px-2 py-1.5">
                      Resistant
                    </th>
                    <th className="border-b border-[var(--border-default)] px-2 py-1.5">
                      Traits
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {previewGauntlet.slots.map((slot) => (
                    <tr
                      key={slot.id}
                      className="border-b border-[var(--border-default)] last:border-b-0"
                    >
                      <td className="font-mono-num px-2 py-1 text-[var(--text-muted)]">
                        R{slot.rotationIndex + 1}
                      </td>
                      <td className="px-2 py-1 font-semibold text-[var(--text-primary)]">
                        {slot.weakElement}
                      </td>
                      <td className="px-2 py-1 text-[var(--text-secondary)]">
                        {slot.variantLabel}
                      </td>
                      <td className="px-2 py-1 text-[var(--text-muted)]">
                        {slot.resistantElements.length > 0
                          ? slot.resistantElements.join(', ')
                          : '—'}
                      </td>
                      <td className="px-2 py-1 text-[var(--accent-primary-text)]">
                        {slot.traitCompiledIndices.length > 0
                          ? `${slot.traitCompiledIndices.length} active`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      </div>
    </AdaptiveDrawer>
  );
}
