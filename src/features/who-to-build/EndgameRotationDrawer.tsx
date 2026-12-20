import { type JSX } from 'react';
import { formatBossCombatProfileSubtext } from '@/components/effects';
import {
  AdaptiveDrawer,
  AttributeBadge,
  Badge,
  Button,
} from '@/components/ui';
import { previewEffectBlock } from '@/engine';
import { EndgameIcon, ResetIcon, SettingsIcon } from '@/icons';
import type { EndgamePreset } from '@/types';
import {
  COMBINED_SD5_DA_PRESET_ID,
  COMBINED_SD5_DA_PRESET_NAME,
  formatEndgamePresetShortTag,
  type EndgameAdvisorPresetCatalog,
} from './whoToBuildHelpers';

export interface EndgameRotationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  catalog: EndgameAdvisorPresetCatalog;
  selectedPresetId: string;
  onSelectPresetId: (presetId: string) => void;
  onJumpToEndgameTab?: () => void;
}

export function EndgameRotationDrawer({
  isOpen,
  onClose,
  catalog,
  selectedPresetId,
  onSelectPresetId,
  onJumpToEndgameTab,
}: EndgameRotationDrawerProps): JSX.Element {
  const hasCombinedOption = catalog.combinedPair.length >= 2;
  const isCombinedMode =
    hasCombinedOption && selectedPresetId === COMBINED_SD5_DA_PRESET_ID;
  const activeSinglePreset =
    catalog.individualPresets.find((p) => p.id === selectedPresetId) ??
    catalog.individualPresets[0];
  const effectiveSelectedId = isCombinedMode
    ? COMBINED_SD5_DA_PRESET_ID
    : (activeSinglePreset?.id ?? '');
  const isCustomized = effectiveSelectedId !== catalog.defaultPresetId;

  const previewPresets: EndgamePreset[] = isCombinedMode
    ? catalog.combinedPair
    : activeSinglePreset
      ? [activeSinglePreset]
      : [];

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
          <span>Target Endgame Rotation</span>
        </span>
      }
      subtitle="Select which active or custom Endgame rotation to rank Pulls & Upgrades against, and inspect boss weaknesses and stage buffs."
      headerExtra={
        isCustomized ? (
          <Badge variant="accent" size="sm">
            Custom Selection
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
            onClick={() => onSelectPresetId(catalog.defaultPresetId)}
            disabled={!isCustomized}
            leftIcon={<ResetIcon size={14} />}
          >
            Reset Default
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            {onJumpToEndgameTab ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<EndgameIcon size={14} />}
                onClick={() => {
                  onClose();
                  onJumpToEndgameTab();
                }}
              >
                Edit Presets in Endgame
              </Button>
            ) : null}
            <Button type="button" variant="primary" size="sm" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {/* 1. Rotation Preset Selection */}
        <section className="space-y-3 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
          <div>
            <label
              htmlFor="wtb-endgame-preset-select"
              className="block text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase"
            >
              Target Endgame Rotation
            </label>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Combined mode averages active Shiyu Defense F5 and Deadly Assault
              using real stage matchups and buff choices.
            </p>
          </div>

          <select
            id="wtb-endgame-preset-select"
            value={effectiveSelectedId}
            onChange={(e) => onSelectPresetId(e.target.value)}
            className="st-touch-adaptive min-h-[40px] w-full rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm font-medium text-[var(--text-primary)] focus:border-[var(--border-active)] focus:outline-none"
          >
            {hasCombinedOption ? (
              <option value={COMBINED_SD5_DA_PRESET_ID}>
                {COMBINED_SD5_DA_PRESET_NAME}
              </option>
            ) : null}
            {catalog.individualPresets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name} ({preset.teamCount}-team)
              </option>
            ))}
          </select>

          <div className="grid gap-1.5">
            {hasCombinedOption ? (
              <button
                type="button"
                aria-pressed={isCombinedMode}
                onClick={() => onSelectPresetId(COMBINED_SD5_DA_PRESET_ID)}
                className={`cursor-pointer rounded-sm border px-3 py-2 text-left transition-colors ${
                  isCombinedMode
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                  <span>{COMBINED_SD5_DA_PRESET_NAME}</span>
                  <Badge variant={isCombinedMode ? 'accent' : 'default'} size="sm">
                    Default · 2 Modes
                  </Badge>
                </div>
                <div className="mt-0.5 text-[11px] opacity-80">
                  50/50 balanced average across Shiyu Frontier 5 and Deadly Assault
                </div>
              </button>
            ) : null}

            {catalog.individualPresets.map((preset) => {
              const selected = !isCombinedMode && effectiveSelectedId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectPresetId(preset.id)}
                  className={`cursor-pointer rounded-sm border px-3 py-2 text-left transition-colors ${
                    selected
                      ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                    <span>{preset.name}</span>
                    <Badge variant={selected ? 'accent' : 'outline'} size="sm" mono>
                      {preset.teamCount}-team
                    </Badge>
                  </div>
                  <div className="mt-0.5 text-[11px] opacity-80">
                    {preset.slots
                      .map((s) => s.bossName ?? s.name)
                      .join(' · ')}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Active Stage Matchups & Selectable Buffs Preview */}
        {previewPresets.length > 0 ? (
          <section className="space-y-3 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
            <div>
              <h3 className="text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase">
                Active Boss Matchups &amp; Stage Buffs
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Elemental weaknesses, resistances, and stage mechanics evaluated for{' '}
                {isCombinedMode ? COMBINED_SD5_DA_PRESET_NAME : activeSinglePreset?.name}.
              </p>
            </div>

            <div className="space-y-3">
              {previewPresets.map((preset) => {
                const tag = formatEndgamePresetShortTag(preset.id, preset.name);
                return (
                  <div
                    key={preset.id}
                    className="space-y-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--text-primary)]">
                      <span>
                        <span className="font-mono-num mr-1.5 text-[var(--accent-primary-text)]">
                          {tag}
                        </span>
                        {preset.name}
                      </span>
                      <Badge variant="outline" size="sm" mono>
                        {preset.teamCount}-team
                      </Badge>
                    </div>

                    <div className="space-y-1.5">
                      {preset.slots.map((slot) => {
                        const activeEffects = slot.effects.filter(
                          (b) => b.enabled !== false
                        );
                        const profileSubtext = formatBossCombatProfileSubtext({
                          resistant: slot.resistant,
                          resistantDmgPct: slot.resistantDmgPct,
                          stunDurationSec: slot.stunDurationSec,
                          stunDmgMultPct: slot.stunDmgMultPct,
                          dazeBarPct: slot.dazeBarPct,
                          includeDefaults: false,
                        });
                        return (
                          <div
                            key={slot.id}
                            className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="font-semibold text-[var(--text-primary)]">
                                {slot.bossName ?? slot.name}
                              </span>
                              <div className="flex flex-wrap items-center gap-1">
                                {slot.weak.map((attr) => (
                                  <AttributeBadge
                                    key={`w-${attr}`}
                                    attribute={attr}
                                    size="sm"
                                    shortLabel
                                  />
                                ))}
                                {slot.resistant.length > 0 ? (
                                  <span className="text-[10px] font-medium text-[var(--text-muted)]">
                                    Res: {slot.resistant.join(', ')}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                            {profileSubtext ? (
                              <div className="mt-1 font-mono-num text-[11px] text-[var(--text-secondary)]">
                                {profileSubtext}
                              </div>
                            ) : null}
                            {activeEffects.length > 0 ? (
                              <ul className="mt-1 space-y-0.5 text-[11px] text-[var(--text-secondary)]">
                                {activeEffects.map((block, bIdx) => (
                                  <li key={block.id ?? `${slot.id}-fx-${bIdx}`}>
                                    •{' '}
                                    {block.label?.trim() ||
                                      previewEffectBlock(block).summary}
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>

                    {preset.buffOptions && preset.buffOptions.length > 0 ? (
                      <div className="space-y-1 border-t border-[var(--border-default)] pt-2">
                        <div className="text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                          Selectable Stage Buffs ({preset.buffOptions.length})
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {preset.buffOptions.map((opt) => (
                            <Badge
                              key={opt.id}
                              variant="outline"
                              size="sm"
                              title={opt.description ?? opt.name}
                            >
                              {opt.name}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}
      </div>
    </AdaptiveDrawer>
  );
}
