import { useState, type JSX } from 'react';
import { Button, Modal } from '@/components/ui';
import { useOptimizer } from '@/context';
import { DEFAULT_TIER_LIST_PARAMS } from '@/data';
import { resolveEffectiveMetaMode } from '@/engine';
import { InfoIcon, ResetIcon, WarningIcon } from '@/icons';
import { useUserProfile } from '@/state';
import type { MetaThresholdMode } from '@/types';

export const AUTO_TOP_PERCENT_OPTIONS: ReadonlyArray<{
  value: number;
  label: string;
}> = [
  { value: 0.01, label: 'Top 1%' },
  { value: 0.025, label: 'Top 2.5%' },
  { value: 0.05, label: 'Top 5% (Def)' },
  { value: 0.1, label: 'Top 10%' },
  { value: 0.15, label: 'Top 15%' },
  { value: 0.2, label: 'Top 20%' },
];

export interface MetaThresholdFieldsProps {
  mode: MetaThresholdMode;
  autoTopPercent: number;
  customThresholdStr: string;
  resolvedMetaThreshold?: number;
  autoThresholdsByPercent?: Readonly<Record<string, number>>;
  onModeChange: (mode: MetaThresholdMode) => void;
  onAutoTopPercentChange: (pct: number) => void;
  onCustomThresholdChange: (value: string) => void;
  inputId?: string;
  showHeader?: boolean;
}

export function MetaThresholdFields({
  mode,
  autoTopPercent,
  customThresholdStr,
  resolvedMetaThreshold,
  autoThresholdsByPercent,
  onModeChange,
  onAutoTopPercentChange,
  onCustomThresholdChange,
  inputId = 'tier-meta-threshold',
  showHeader = true,
}: MetaThresholdFieldsProps): JSX.Element {
  const liveAutoPreview =
    autoThresholdsByPercent?.[String(autoTopPercent)] ?? resolvedMetaThreshold;

  return (
    <div className="space-y-2.5">
      {showHeader ? (
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={inputId}
            className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]"
          >
            Meta Team Strength Threshold
          </label>
          <span className="font-mono-num text-xs text-[var(--text-muted)]">
            Default: Auto (Top{' '}
            {Number(
              ((DEFAULT_TIER_LIST_PARAMS.metaAutoTopPercent ?? 0.05) * 100).toFixed(
                1
              )
            )}
            %)
          </span>
        </div>
      ) : null}

      <p className="text-xs text-[var(--text-secondary)]">
        Teams with Total Strength at or above this threshold count toward an
        agent&apos;s Meta Teams score.
        {mode === 'auto' && liveAutoPreview !== undefined ? (
          <>
            {' '}
            Currently resolves to{' '}
            <span className="font-mono-num font-semibold text-[var(--accent-primary-text)]">
              ≥ {liveAutoPreview.toFixed(2)}
            </span>
            .
          </>
        ) : null}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {/* Auto (Top X%) button + percentage dropdown */}
        <div className="inline-flex items-center overflow-hidden rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface)]">
          <button
            type="button"
            aria-pressed={mode === 'auto'}
            onClick={() => onModeChange('auto')}
            className={[
              'st-touch-adaptive px-2.5 py-1 text-xs font-semibold transition-colors',
              mode === 'auto'
                ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
            ].join(' ')}
          >
            Auto
          </button>
          <select
            aria-label="Auto meta threshold top percentage"
            value={String(autoTopPercent)}
            onChange={(e) => {
              onModeChange('auto');
              onAutoTopPercentChange(Number(e.target.value));
            }}
            className="st-touch-adaptive font-mono-num border-l border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-xs font-medium text-[var(--text-primary)] focus:outline-none"
          >
            {AUTO_TOP_PERCENT_OPTIONS.map((opt) => (
              <option key={opt.value} value={String(opt.value)}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Fixed presets: 12, 13, 14 */}
        <div className="flex flex-wrap gap-1.5">
          {[12, 13, 14].map((preset) => {
            const active =
              mode === 'custom' && Number(customThresholdStr) === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  onModeChange('custom');
                  onCustomThresholdChange(String(preset));
                }}
                className={[
                  'st-touch-adaptive font-mono-num rounded-sm border px-2.5 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]',
                ].join(' ')}
              >
                {preset}
              </button>
            );
          })}
        </div>

        {/* Custom numeric input */}
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-[var(--text-muted)]">
            Custom
          </span>
          <input
            id={inputId}
            type="number"
            min={0}
            max={100}
            step={0.5}
            value={customThresholdStr}
            onFocus={() => onModeChange('custom')}
            onChange={(e) => {
              onModeChange('custom');
              onCustomThresholdChange(e.target.value);
            }}
            className={[
              'st-touch-adaptive font-mono-num w-24 rounded-sm border bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm font-semibold text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none',
              mode === 'custom'
                ? 'border-[var(--border-active)]'
                : 'border-[var(--border-default)] opacity-75',
            ].join(' ')}
          />
        </div>
      </div>
    </div>
  );
}

export interface MetaThresholdInfoButtonProps {
  className?: string;
}

export function MetaThresholdInfoButton({
  className = '',
}: MetaThresholdInfoButtonProps): JSX.Element {
  const { tierList, setActiveTab } = useOptimizer();
  const { tierListParams, setTierListParams } = useUserProfile();

  const [open, setOpen] = useState<boolean>(false);
  const [draftMode, setDraftMode] = useState<MetaThresholdMode>(() =>
    resolveEffectiveMetaMode(tierListParams)
  );
  const [draftAutoPct, setDraftAutoPct] = useState<number>(
    () =>
      tierListParams.metaAutoTopPercent ??
      DEFAULT_TIER_LIST_PARAMS.metaAutoTopPercent ??
      0.05
  );
  const [draftThresholdStr, setDraftThresholdStr] = useState<string>(() =>
    String(tierListParams.metaStrengthThreshold)
  );

  const handleOpen = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setDraftMode(resolveEffectiveMetaMode(tierListParams));
    setDraftAutoPct(
      tierListParams.metaAutoTopPercent ??
        DEFAULT_TIER_LIST_PARAMS.metaAutoTopPercent ??
        0.05
    );
    setDraftThresholdStr(String(tierListParams.metaStrengthThreshold));
    setOpen(true);
  };

  const parsedCustom =
    draftThresholdStr.trim() === '' ? Number.NaN : Number(draftThresholdStr);
  const customValid =
    draftMode === 'auto' ||
    (Number.isFinite(parsedCustom) && parsedCustom >= 0 && parsedCustom <= 100);

  const handleSave = () => {
    if (!customValid) return;
    setTierListParams({
      ...tierListParams,
      metaThresholdMode: draftMode,
      metaAutoTopPercent: draftAutoPct,
      metaStrengthThreshold: Number.isFinite(parsedCustom)
        ? Math.max(0, Math.min(100, parsedCustom))
        : tierListParams.metaStrengthThreshold,
    });
    setOpen(false);
  };

  const handleResetAuto = () => {
    setDraftMode('auto');
    setDraftAutoPct(DEFAULT_TIER_LIST_PARAMS.metaAutoTopPercent ?? 0.05);
    setDraftThresholdStr(String(DEFAULT_TIER_LIST_PARAMS.metaStrengthThreshold));
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        aria-label="About Meta Threshold & customize"
        title="Meta Threshold is shared with Tier List — click to view or edit"
        className={`inline-flex h-6 w-6 items-center justify-center rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-active)] hover:text-[var(--accent-primary-text)] ${className}`.trim()}
      >
        <InfoIcon size={13} />
      </button>

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        size="sm"
        title="Meta Team Strength Threshold"
        subtitle="Shared across Tier List, Teams Explorer, and Who To Build"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setOpen(false);
                  setActiveTab('tier-list');
                }}
              >
                Open Tier List →
              </Button>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<ResetIcon size={13} />}
                onClick={handleResetAuto}
              >
                Reset Auto (5%)
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={!customValid}
                onClick={handleSave}
              >
                Save Threshold
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
            Defined in{' '}
            <strong className="font-semibold text-[var(--text-primary)]">
              Tier List
            </strong>{' '}
            weights &amp; parameters. By default, Meta automatically tracks the{' '}
            <strong className="font-semibold text-[var(--text-primary)]">
              Top 5%
            </strong>{' '}
            squad strength across valid teams (matching the spreadsheet), and
            updates dynamically with your roster and buffs.
          </div>

          {!customValid ? (
            <div
              role="alert"
              className="flex items-center gap-1.5 rounded-sm border border-[color-mix(in_srgb,var(--status-danger)_50%,transparent)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] p-2.5 text-xs text-[var(--status-danger)]"
            >
              <WarningIcon size={14} />
              <span>
                Meta strength threshold must be a finite number between 0 and 100.
              </span>
            </div>
          ) : null}

          <section className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
            <MetaThresholdFields
              inputId="quick-meta-threshold"
              showHeader={false}
              mode={draftMode}
              autoTopPercent={draftAutoPct}
              customThresholdStr={draftThresholdStr}
              resolvedMetaThreshold={tierList?.resolvedMetaThreshold}
              autoThresholdsByPercent={tierList?.autoThresholdsByPercent}
              onModeChange={setDraftMode}
              onAutoTopPercentChange={setDraftAutoPct}
              onCustomThresholdChange={setDraftThresholdStr}
            />
          </section>
        </div>
      </Modal>
    </>
  );
}
