import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type KeyboardEvent,
} from 'react';
import { ConflictDiffCard, EffectBlockListEditor } from '@/components/effects';
import {
  AttributeBadge,
  Badge,
  Button,
  Card,
  SpecialtyBadge,
  TierStamp,
} from '@/components/ui';
import {
  FORMULA_SYMBOL_DOCS,
  lintFormula,
  previewEffectBlock,
} from '@/engine';
import {
  AnomalySubtypeIcon,
  AttributeIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  PlusIcon,
  ResetIcon,
  TeamsIcon,
  WarningIcon,
} from '@/icons';
import {
  KNOWN_TAGS,
  formatBannerEndDateShort,
  getDerivedDamageFocus,
  getOnBannerTooltip,
  isCharacterOnBanner,
  type AgentInvestment,
  type Character,
  type CharacterInvestmentBreakdownResult,
  type CharacterTierEntry,
  type CompactTeamSummary,
  type EffectBlock,
  type OverrideConflict,
  type TierListParams,
} from '@/types';
import type { OptimizerClient } from '@/worker';
import { CharacterInvestmentSection } from './CharacterInvestmentSection';
import {
  CHARACTER_BENEFITS_FIELDS,
  CHARACTER_FOCUS_FIELDS,
  DAMAGE_BREAKDOWN_FIELDS,
  clampFieldTime,
  clampNonNegativeNumber,
  filterTagSuggestions,
  formatAdditionalAbilityCondition,
  formatAgentPredicate,
  formatScoreValue,
  getAdditionalAbilityMatchingCharacters,
  getCharacterTraitBadges,
  getExtraSynergyMatchingCharacters,
  hasGroupCustomization,
  isFieldCustomized,
  roundStatInput,
  snapToQuarterStep,
  stepQuarterValue,
} from './rosterHelpers';

export interface CharacterDetailPanelProps {
  character: Character;
  canonicalCharacter?: Character;
  tierEntry?: CharacterTierEntry;
  customizedFields: readonly string[];
  conflicts: readonly OverrideConflict[];
  isBuilt: boolean;
  onToggleBuilt: (characterId: string) => void;
  investment?: AgentInvestment;
  applyInvestments?: boolean;
  onSetInvestment?: (patch: Partial<AgentInvestment>) => void;
  onResetInvestment?: () => void;
  onSetOverride: (characterId: string, fieldPath: string, value: unknown) => void;
  onResetField: (characterId: string, fieldPath: string) => void;
  onResetCharacter: (characterId: string) => void;
  onKeepConflict: (characterId: string, fieldPath: string) => void;
  onAcceptConflict: (characterId: string, fieldPath: string) => void;
  onJumpToTeams: (characterIds: string[]) => void;
  onOpenCharacterDetail?: (characterId: string) => void;
  allCharactersById: ReadonlyMap<string, Character>;
  tierListParams?: TierListParams;
  builtCharacterIds?: string[];
  investments?: Record<string, AgentInvestment>;
  investmentBreakdown?: CharacterInvestmentBreakdownResult | null;
  client?: OptimizerClient;
  engineReady?: boolean;
  engineRevision?: number;
}

interface CustomizedMarkerProps {
  customized: boolean;
  label: string;
  onReset: () => void;
}

function CustomizedMarker({ customized, label, onReset }: CustomizedMarkerProps) {
  if (!customized) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-label={`${label} customized`}
        title="Customized override active"
        className="h-2 w-2 rounded-full bg-[var(--accent-primary)] ring-1 ring-[var(--border-active)]"
      />
      <button
        type="button"
        onClick={onReset}
        aria-label={`Reset ${label}`}
        title={`Reset ${label} to canonical`}
        className="inline-flex min-h-[26px] items-center gap-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
      >
        <ResetIcon size={12} />
        <span>Reset</span>
      </button>
    </span>
  );
}

interface StatFieldInputProps {
  id?: string;
  label: string;
  value: number | undefined;
  customized: boolean;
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

function StatFieldInput({
  id,
  label,
  value,
  customized,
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
}: StatFieldInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const formattedProp = value === undefined ? '' : String(value);

  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(formattedProp);

  useEffect(() => {
    if (!focused) {
      setDraft(value === undefined ? '' : String(value));
    }
  }, [value, focused]);

  const commitNumeric = (rawNum: number) => {
    const normalized = normalizeInput ? normalizeInput(rawNum) : roundStatInput(rawNum);
    onCommit(normalized);
  };

  const currentForStep = value ?? 0;

  return (
    <div
      data-field-customized={customized ? 'true' : 'false'}
      className={[
        'rounded-sm border p-2.5 transition-colors',
        customized
          ? 'border-[color-mix(in_srgb,var(--border-active)_55%,var(--border-default))] bg-[color-mix(in_srgb,var(--accent-primary-soft)_45%,var(--bg-subtle))]'
          : 'border-[var(--border-default)] bg-[var(--bg-subtle)]',
      ].join(' ')}
    >
      <div className="mb-1.5 flex min-h-[26px] flex-wrap items-center justify-between gap-1.5">
        <label
          htmlFor={inputId}
          className="text-xs font-medium text-[var(--text-secondary)]"
        >
          {label}
        </label>
        <CustomizedMarker customized={customized} label={label} onReset={onReset} />
      </div>

      <div className="flex items-center gap-1.5">
        {quarterStepper ? (
          <button
            type="button"
            onClick={() =>
              onCommit(
                stepQuarterValue(currentForStep, -1, {
                  min,
                  max,
                })
              )
            }
            disabled={min !== undefined && currentForStep <= min}
            aria-label={`Decrease ${label} by 0.25`}
            className="st-touch-adaptive inline-flex min-h-[40px] min-w-[44px] shrink-0 items-center justify-center rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 font-mono-num text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-active)] disabled:opacity-40"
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
              if (allowClear) {
                onCommit(undefined);
              }
              return;
            }
            if (raw === '-' || raw === '.' || raw === '-.') return;
            const parsed = Number(raw);
            if (!Number.isFinite(parsed)) return;
            if (!quarterStepper) {
              commitNumeric(parsed);
              return;
            }
            const isQuarter = Math.abs(parsed * 4 - Math.round(parsed * 4)) < 1e-6;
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
          className="st-touch-adaptive min-h-[40px] min-w-0 flex-1 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono-num text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
        />

        {quarterStepper ? (
          <button
            type="button"
            onClick={() =>
              onCommit(
                stepQuarterValue(currentForStep, 1, {
                  min,
                  max,
                })
              )
            }
            disabled={max !== undefined && currentForStep >= max}
            aria-label={`Increase ${label} by 0.25`}
            className="st-touch-adaptive inline-flex min-h-[40px] min-w-[44px] shrink-0 items-center justify-center rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 font-mono-num text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-active)] disabled:opacity-40"
          >
            +0.25
          </button>
        ) : null}
      </div>

      {helperText ? (
        <p className="mt-1 text-xs text-[var(--text-muted)]">{helperText}</p>
      ) : null}
    </div>
  );
}

export function CharacterDetailPanel({
  character,
  canonicalCharacter,
  tierEntry,
  customizedFields,
  conflicts,
  isBuilt,
  onToggleBuilt,
  investment,
  applyInvestments = true,
  onSetInvestment,
  onResetInvestment,
  onSetOverride,
  onResetField,
  onResetCharacter,
  onKeepConflict,
  onAcceptConflict,
  onJumpToTeams,
  onOpenCharacterDetail,
  allCharactersById,
  tierListParams,
  builtCharacterIds,
  investments,
  investmentBreakdown,
  client,
  engineReady = false,
  engineRevision = 0,
}: CharacterDetailPanelProps) {
  const [damageBreakdownOpen, setDamageBreakdownOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [benefitsOpen, setBenefitsOpen] = useState(false);
  const [additionalMatchesOpen, setAdditionalMatchesOpen] = useState(false);
  const [extraSynergyMatchesOpen, setExtraSynergyMatchesOpen] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [tagListOpen, setTagListOpen] = useState(false);
  const [fallbackTeams, setFallbackTeams] = useState<CompactTeamSummary[]>([]);

  const tagInputId = useId();
  const sectionIds = {
    core: useId(),
    tags: useId(),
    synergyBonus: useId(),
    teamSynergy: useId(),
    damageBreakdown: useId(),
    focus: useId(),
    benefits: useId(),
  };

  // Reset transient UI state when switching selected character
  useEffect(() => {
    setTagInput('');
    setTagListOpen(false);
    setAdditionalMatchesOpen(false);
    setExtraSynergyMatchesOpen(false);
  }, [character.id]);

  const additionalAbilityMatches = useMemo(
    () => getAdditionalAbilityMatchingCharacters(character, allCharactersById.values()),
    [character, allCharactersById]
  );

  const extraSynergyMatches = useMemo(
    () => getExtraSynergyMatchingCharacters(character, allCharactersById.values()),
    [character, allCharactersById]
  );

  // Fallback strongest teams query if character is excluded by Tier List filters (e.g. onlyIncludeBuilt)
  const tierStrongest = useMemo(
    () => (tierEntry?.strongestTeams ?? []).slice(0, 3),
    [tierEntry]
  );

  useEffect(() => {
    if (tierStrongest.length > 0 || !engineReady || !client) {
      setFallbackTeams([]);
      return;
    }

    let cancelled = false;
    void client
      .queryTeams({
        onlyIncludeBuilt: false,
        onlyIncludeReleased: false,
        includeCharacterIds: [character.id],
        offset: 0,
        limit: 3,
      })
      .then((res) => {
        if (!cancelled) {
          setFallbackTeams(res.teams.slice(0, 3));
        }
      })
      .catch(() => {
        if (!cancelled) setFallbackTeams([]);
      });

    return () => {
      cancelled = true;
    };
  }, [character.id, tierStrongest.length, engineReady, engineRevision, client]);

  const strongestTeams =
    tierStrongest.length > 0 ? tierStrongest : fallbackTeams;
  const isFallbackTeamsPreview =
    tierStrongest.length === 0 && fallbackTeams.length > 0;

  const derivedDamageFocus = useMemo(
    () => getDerivedDamageFocus(character.damageBreakdown),
    [character.damageBreakdown]
  );

  const traitBadges = useMemo(
    () => getCharacterTraitBadges(character.traits),
    [character.traits]
  );

  const tagSuggestions = useMemo(
    () => filterTagSuggestions(KNOWN_TAGS, character.tags, tagInput),
    [character.tags, tagInput]
  );

  const minFieldTime = useMemo(() => {
    const canonicalMin = canonicalCharacter?.fieldTime ?? 0;
    return Math.min(0, canonicalMin, character.fieldTime);
  }, [canonicalCharacter?.fieldTime, character.fieldTime]);

  const anyCustomized = customizedFields.length > 0;
  const damageCustomized = hasGroupCustomization(customizedFields, 'damageBreakdown');
  const focusCustomized = hasGroupCustomization(customizedFields, 'focus');
  const benefitsCustomized = hasGroupCustomization(customizedFields, 'benefits');

  const activeFocusCount = useMemo(
    () =>
      CHARACTER_FOCUS_FIELDS.filter((f) => character.focus[f.key] !== 0).length,
    [character.focus]
  );
  const activeBenefitsCount = useMemo(
    () =>
      CHARACTER_BENEFITS_FIELDS.filter((f) => {
        const val = character.benefits[f.key];
        return val !== undefined && val !== 0;
      }).length,
    [character.benefits]
  );

  const handlePreviewBlock = useCallback(
    (block: EffectBlock) =>
      previewEffectBlock(block, { selfCharacterName: character.name }),
    [character.name]
  );

  const handleAddTag = (rawTag: string) => {
    const cleaned = rawTag.trim();
    if (!cleaned) return;
    if (!character.tags.includes(cleaned)) {
      onSetOverride(character.id, 'tags', [...character.tags, cleaned]);
    }
    setTagInput('');
    setTagListOpen(false);
  };

  const handleRemoveTag = (tagToRemove: string) => {
    onSetOverride(
      character.id,
      'tags',
      character.tags.filter((t) => t !== tagToRemove)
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

  const handleFocusConflictSection = (fieldPath: string) => {
    let targetId = sectionIds.core;
    if (fieldPath.startsWith('damageBreakdown')) {
      setDamageBreakdownOpen(true);
      targetId = sectionIds.damageBreakdown;
    } else if (fieldPath.startsWith('focus')) {
      setFocusOpen(true);
      targetId = sectionIds.focus;
    } else if (fieldPath.startsWith('benefits')) {
      setBenefitsOpen(true);
      targetId = sectionIds.benefits;
    } else if (fieldPath === 'tags') {
      targetId = sectionIds.tags;
    } else if (fieldPath === 'synergyBonus') {
      targetId = sectionIds.synergyBonus;
    } else if (fieldPath === 'teamSynergy') {
      targetId = sectionIds.teamSynergy;
    }

    if (typeof document !== 'undefined') {
      const el = document.getElementById(targetId);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  return (
    <div
      data-testid="character-detail-panel"
      data-character-id={character.id}
      className="@container min-w-0 space-y-4"
    >
      {/* 1. Identity & Tier Header */}
      <Card variant="elevated" padding="sm" className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-lg font-bold tracking-wide text-[var(--text-primary)]">
                {character.name}
              </h3>
              {isCharacterOnBanner(character) ? (
                <Badge
                  variant="warning"
                  size="sm"
                  dot
                  data-testid="on-banner-badge"
                  title={getOnBannerTooltip(character)}
                >
                  {(() => {
                    const end = formatBannerEndDateShort(character.bannerEndDate);
                    return end ? `UP · Ends ${end}` : 'UP';
                  })()}
                </Badge>
              ) : null}
              {!character.released ? (
                <Badge variant="warning" size="sm">
                  Unreleased
                </Badge>
              ) : null}
              {anyCustomized ? (
                <Badge variant="accent" size="sm" dot>
                  {customizedFields.length} Override{customizedFields.length === 1 ? '' : 's'}
                </Badge>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={character.rank === 'S' ? 'accent' : 'default'} size="sm" mono>
                {character.rank}-Rank
              </Badge>
              <AttributeBadge attribute={character.attribute} size="sm" />
              <SpecialtyBadge specialty={character.specialty} size="sm" />
              <Badge variant="outline" size="sm">
                {character.assistType} Assist
              </Badge>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={isBuilt}
              onClick={() => onToggleBuilt(character.id)}
              className={[
                'st-touch-adaptive inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border px-3 py-1.5 text-xs font-bold uppercase tracking-wide transition-colors',
                isBuilt
                  ? 'border-[var(--status-success)] bg-[color-mix(in_srgb,var(--status-success)_16%,transparent)] text-[var(--status-success)]'
                  : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-active)] hover:text-[var(--text-primary)]',
              ].join(' ')}
            >
              <CheckIcon size={15} />
              <span>{isBuilt ? 'Built' : 'Mark Built'}</span>
            </button>
          </div>
        </div>

        {/* Metadata tags */}
        <dl className="grid grid-cols-1 gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 text-xs @[440px]:grid-cols-3">
          <div>
            <dt className="text-[var(--text-muted)]">Faction</dt>
            <dd className="font-medium text-[var(--text-primary)]">{character.faction}</dd>
          </div>
          <div>
            <dt className="text-[var(--text-muted)]">Core Stat</dt>
            <dd className="font-medium text-[var(--text-primary)]">{character.coreStat}</dd>
          </div>
          <div>
            <dt className="text-[var(--text-muted)]">Attack Type</dt>
            <dd className="font-medium text-[var(--text-primary)]">{character.attackType}</dd>
          </div>
        </dl>

        {/* Tier Score & Meta Teams Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5">
          <div className="flex items-center gap-2.5">
            {tierEntry ? (
              <TierStamp tier={tierEntry.tier} size="lg" showFullLabel />
            ) : (
              <Badge variant="default" size="md">
                Unranked
              </Badge>
            )}
            <div>
              <div className="text-xs text-[var(--text-muted)]">
                {builtCharacterIds && builtCharacterIds.length >= 3
                  ? isBuilt
                    ? 'Tier Score (Your Roster)'
                    : 'Tier Score (What-If)'
                  : 'Tier Score (Unranked)'}
              </div>
              <div className="font-mono-num text-sm font-bold text-[var(--text-primary)]">
                {tierEntry ? tierEntry.tierScore.toFixed(3) : '—'}
              </div>
              {!tierEntry &&
              builtCharacterIds !== undefined &&
              builtCharacterIds.length < 3 ? (
                <p
                  className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]"
                  data-testid="character-unranked-helper"
                >
                  Mark at least 3 Built agents to compute roster-relative tiers (
                  {builtCharacterIds.length}/3 built).
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="text-right">
              <div className="text-xs text-[var(--text-muted)]">Meta Teams</div>
              <div className="font-mono-num text-sm font-bold text-[var(--accent-primary-text)]">
                {tierEntry ? tierEntry.numMetaTeams.toLocaleString() : '—'}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-[var(--text-muted)]">Peak Team</div>
              <div className="font-mono-num text-sm font-bold text-[var(--text-primary)]">
                {tierEntry ? tierEntry.maxTeamStrength.toFixed(2) : '—'}
              </div>
            </div>
          </div>
        </div>

        {anyCustomized ? (
          <div className="flex justify-end">
            <Button
              variant="danger"
              size="sm"
              leftIcon={<ResetIcon size={14} />}
              onClick={() => onResetCharacter(character.id)}
              title={`Reset all custom overrides for ${character.name} back to canonical data`}
              data-testid="reset-character-btn"
            >
              Reset Agent to Canonical
            </Button>
          </div>
        ) : null}
      </Card>

      {/* 2. Upstream Conflict Banner */}
      {conflicts.length > 0 ? (
        <section
          aria-label="Upstream override conflicts"
          className="space-y-2.5 rounded-sm border border-[var(--status-warning)] bg-[color-mix(in_srgb,var(--status-warning)_8%,transparent)] p-3"
        >
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--status-warning)]">
            <WarningIcon size={16} />
            <span>
              {conflicts.length} Upstream Override Conflict{conflicts.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="space-y-2.5">
            {conflicts.map((conflict) => (
              <ConflictDiffCard
                key={`${conflict.characterId}:${conflict.fieldPath}`}
                conflict={conflict}
                characterName={character.name}
                onKeepMine={(c) => onKeepConflict(c.characterId, c.fieldPath)}
                onAcceptNewBase={(c) => onAcceptConflict(c.characterId, c.fieldPath)}
                onEdit={(c) => handleFocusConflictSection(c.fieldPath)}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* 3. Top 3 Strongest Teams */}
      <section className="space-y-2" aria-label="Top 3 Strongest Teams">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
            Top 3 Strongest Teams
          </h4>
          {isFallbackTeamsPreview ? (
            <Badge variant="info" size="sm">
              All-Roster Preview
            </Badge>
          ) : null}
        </div>

        {strongestTeams.length === 0 ? (
          <div className="rounded-sm border border-dashed border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-muted)]">
            {engineReady
              ? 'No valid teams found under current constraints.'
              : 'Computing optimal squad combinations...'}
          </div>
        ) : (
          <div className="space-y-2">
            {strongestTeams.map((team, idx) => (
              <div
                key={team.teamId}
                className="space-y-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="chamfer-sm bg-[var(--bg-elevated)] px-2 py-0.5 font-mono-num text-xs font-bold text-[var(--text-secondary)]">
                      #{idx + 1}
                    </span>
                    <span className="font-mono-num text-sm font-bold text-[var(--accent-primary-text)]">
                      {team.totalStrength.toFixed(2)}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<TeamsIcon size={14} />}
                    onClick={() => onJumpToTeams(team.characterIds)}
                  >
                    Inspect in Teams
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {team.characterIds.map((memberId, slotIdx) => {
                    const member = allCharactersById.get(memberId);
                    const isCurrent = memberId === character.id;
                    return (
                      <button
                        key={`${team.teamId}-${memberId}-${slotIdx}`}
                        type="button"
                        disabled={isCurrent || !onOpenCharacterDetail}
                        onClick={() => onOpenCharacterDetail?.(memberId)}
                        className={[
                          'inline-flex min-h-[30px] items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs transition-colors',
                          isCurrent
                            ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary-text)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-active)]',
                          isCurrent || !onOpenCharacterDetail ? 'cursor-default' : 'cursor-pointer',
                        ].join(' ')}
                      >
                        {member ? (
                          <AttributeIcon attribute={member.attribute} size={13} />
                        ) : null}
                        <span>{member?.name ?? memberId}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3b. Mindscapes & Signature W-Engine */}
      <CharacterInvestmentSection
        character={character}
        canonicalCharacter={canonicalCharacter}
        investment={investment}
        applyInvestments={applyInvestments}
        customizedFields={customizedFields}
        onSetInvestment={onSetInvestment}
        onResetInvestment={onResetInvestment}
        onSetOverride={onSetOverride}
        onResetField={onResetField}
        onPreviewBlock={handlePreviewBlock}
        tierListParams={tierListParams}
        builtCharacterIds={builtCharacterIds}
        investments={investments}
        investmentBreakdown={investmentBreakdown}
        client={client}
        engineReady={engineReady}
        engineRevision={engineRevision}
      />

      {/* 4. Declarative Synergy Rules & Traits */}
      <section
        aria-label="Declarative Synergy Rules"
        className="space-y-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3"
      >
        <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
          Declarative Synergy Rules &amp; Traits
        </h4>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-medium text-[var(--text-muted)]">
              Additional Ability (Any Match)
            </div>
            <button
              type="button"
              aria-expanded={additionalMatchesOpen}
              onClick={() => setAdditionalMatchesOpen((prev) => !prev)}
              data-testid="additional-ability-matches-toggle"
              className="inline-flex min-h-[26px] items-center gap-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
            >
              <span>Matching Agents ({additionalAbilityMatches.length})</span>
              {additionalMatchesOpen ? (
                <ChevronUpIcon size={13} />
              ) : (
                <ChevronDownIcon size={13} />
              )}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {character.additionalAbility.any.map((cond, idx) => (
              <Badge key={`${cond.field}-${cond.value}-${idx}`} variant="outline" size="sm">
                {formatAdditionalAbilityCondition(cond)}
              </Badge>
            ))}
          </div>
          {additionalMatchesOpen ? (
            <div
              data-testid="additional-ability-matches-list"
              className="mt-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2"
            >
              {additionalAbilityMatches.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  No matching agents in roster.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {additionalAbilityMatches.map((mate) => (
                    <button
                      key={mate.id}
                      type="button"
                      disabled={!onOpenCharacterDetail}
                      onClick={() => onOpenCharacterDetail?.(mate.id)}
                      title={`${mate.name} · ${mate.attribute} ${mate.specialty} (${mate.faction})`}
                      className={[
                        'inline-flex min-h-[28px] items-center gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-active)]',
                        !onOpenCharacterDetail ? 'cursor-default' : 'cursor-pointer',
                      ].join(' ')}
                    >
                      <AttributeIcon attribute={mate.attribute} size={13} />
                      <span>{mate.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {character.extraSynergy ? (
          <div className="space-y-1.5 border-t border-[var(--border-default)] pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium text-[var(--text-muted)]">
                Extra Synergy Rule
              </div>
              <button
                type="button"
                aria-expanded={extraSynergyMatchesOpen}
                onClick={() => setExtraSynergyMatchesOpen((prev) => !prev)}
                data-testid="extra-synergy-matches-toggle"
                className="inline-flex min-h-[26px] items-center gap-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
              >
                <span>Matching Agents ({extraSynergyMatches.length})</span>
                {extraSynergyMatchesOpen ? (
                  <ChevronUpIcon size={13} />
                ) : (
                  <ChevronDownIcon size={13} />
                )}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info" size="sm">
                {formatAgentPredicate(character.extraSynergy.condition)}
              </Badge>
              <span className="font-mono-num rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs text-[var(--accent-primary-text)]">
                Bonuses: [{character.extraSynergy.bonuses[0]}, {character.extraSynergy.bonuses[1]}]
              </span>
            </div>
            {extraSynergyMatchesOpen ? (
              <div
                data-testid="extra-synergy-matches-list"
                className="mt-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] p-2"
              >
                {extraSynergyMatches.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No matching agents in roster.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {extraSynergyMatches.map((mate) => (
                      <button
                        key={mate.id}
                        type="button"
                        disabled={!onOpenCharacterDetail}
                        onClick={() => onOpenCharacterDetail?.(mate.id)}
                        title={`${mate.name} · ${mate.attribute} ${mate.specialty} (${mate.faction})`}
                        className={[
                          'inline-flex min-h-[28px] items-center gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-active)]',
                          !onOpenCharacterDetail ? 'cursor-default' : 'cursor-pointer',
                        ].join(' ')}
                      >
                        <AttributeIcon attribute={mate.attribute} size={13} />
                        <span>{mate.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        ) : null}

        {traitBadges.length > 0 ? (
          <div className="space-y-1.5 border-t border-[var(--border-default)] pt-2">
            <div className="text-xs font-medium text-[var(--text-muted)]">
              Special Engine Traits
            </div>
            <div className="flex flex-wrap gap-1.5">
              {traitBadges.map((trait) => (
                <Badge
                  key={trait.key}
                  variant={trait.variant}
                  size="sm"
                  title={trait.detail}
                  icon={
                    trait.key === 'subtype' && character.traits?.anomalySubtype ? (
                      <AnomalySubtypeIcon
                        subtype={character.traits.anomalySubtype}
                        size={14}
                      />
                    ) : undefined
                  }
                >
                  {trait.label}
                  {trait.detail && trait.label === 'Dynamic Attribute'
                    ? ` (${trait.detail})`
                    : ''}
                </Badge>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {/* 5. Core Subjective Model Numbers */}
      <section id={sectionIds.core} className="space-y-2.5" aria-label="Core Subjective Stats">
        <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]">
          Core Subjective Model Stats
        </h4>

        <div className="grid grid-cols-1 gap-2.5 @[440px]:grid-cols-2">
          <StatFieldInput
            label="Base Strength"
            value={character.baseStrength}
            customized={isFieldCustomized(customizedFields, 'baseStrength')}
            step={0.25}
            quarterStepper
            normalizeInput={(n) => snapToQuarterStep(n, character.baseStrength)}
            onCommit={(val) => {
              if (val !== undefined) {
                onSetOverride(character.id, 'baseStrength', val);
              }
            }}
            onReset={() => onResetField(character.id, 'baseStrength')}
          />

          <StatFieldInput
            label="Field Time"
            value={character.fieldTime}
            customized={isFieldCustomized(customizedFields, 'fieldTime')}
            step={0.25}
            min={minFieldTime}
            max={2.0}
            quarterStepper
            helperText="0.00 to 2.00 (0.25 step)"
            normalizeInput={(n) =>
              clampFieldTime(n, { min: minFieldTime, max: 2.0, snapToQuarter: true })
            }
            onCommit={(val) => {
              if (val !== undefined) {
                onSetOverride(character.id, 'fieldTime', val);
              }
            }}
            onReset={() => onResetField(character.id, 'fieldTime')}
          />

          <StatFieldInput
            label="Stun Buildup"
            value={character.stunBuildup}
            customized={isFieldCustomized(customizedFields, 'stunBuildup')}
            step="any"
            onCommit={(val) => {
              if (val !== undefined) {
                onSetOverride(character.id, 'stunBuildup', val);
              }
            }}
            onReset={() => onResetField(character.id, 'stunBuildup')}
          />

          <StatFieldInput
            label="Stun Extension"
            value={character.stunExtension}
            customized={isFieldCustomized(customizedFields, 'stunExtension')}
            step="any"
            onCommit={(val) => {
              if (val !== undefined) {
                onSetOverride(character.id, 'stunExtension', val);
              }
            }}
            onReset={() => onResetField(character.id, 'stunExtension')}
          />

          <StatFieldInput
            label="Anomaly Buildup"
            value={character.anomalyBuildup}
            customized={isFieldCustomized(customizedFields, 'anomalyBuildup')}
            step="any"
            onCommit={(val) => {
              if (val !== undefined) {
                onSetOverride(character.id, 'anomalyBuildup', val);
              }
            }}
            onReset={() => onResetField(character.id, 'anomalyBuildup')}
          />
        </div>
      </section>

      {/* 6. Interactive Tags Chip Editor */}
      <section
        id={sectionIds.tags}
        aria-label="Agent Tags Editor"
        className="space-y-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={tagInputId}
            className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)]"
          >
            Tags ({character.tags.length})
          </label>
          <CustomizedMarker
            customized={isFieldCustomized(customizedFields, 'tags')}
            label="Tags"
            onReset={() => onResetField(character.id, 'tags')}
          />
        </div>

        {character.tags.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {character.tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-sm border border-[var(--border-active)] bg-[var(--accent-primary-soft)] px-2 py-1 text-xs font-medium text-[var(--accent-primary-text)]"
              >
                <span>{tag}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveTag(tag)}
                  aria-label={`Remove tag ${tag}`}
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

        <div className="relative">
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
              placeholder="Add KNOWN_TAGS or custom tag..."
              aria-label="Add tag"
              className="st-touch-adaptive min-h-[40px] min-w-0 flex-1 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
            />
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<PlusIcon size={14} />}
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
              className="mt-1.5 flex max-h-40 flex-wrap gap-1 overflow-y-auto rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2"
            >
              {tagSuggestions.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => handleAddTag(tag)}
                  className="min-h-[30px] rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs text-[var(--text-secondary)] hover:border-[var(--border-active)] hover:text-[var(--accent-primary-text)]"
                >
                  + {tag}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      {/* 7. Additional Ability Synergy Bonus Editor */}
      <div id={sectionIds.synergyBonus}>
        <EffectBlockListEditor
          title="Synergy Bonus (Additional Ability)"
          blocks={character.synergyBonus}
          onChange={(nextBlocks) =>
            onSetOverride(character.id, 'synergyBonus', nextBlocks)
          }
          formulaScope="team"
          allowSelfScope
          onLintFormula={lintFormula}
          onPreviewBlock={handlePreviewBlock}
          symbolDocs={FORMULA_SYMBOL_DOCS}
          showCompiledMathToggle
          emptyMessage="No Additional Ability synergy effects configured."
          headerActions={
            <CustomizedMarker
              customized={isFieldCustomized(customizedFields, 'synergyBonus')}
              label="Synergy Bonus"
              onReset={() => onResetField(character.id, 'synergyBonus')}
            />
          }
        />
      </div>

      {/* 8. Core/Global Team Synergy Editor */}
      <div id={sectionIds.teamSynergy}>
        <EffectBlockListEditor
          title="Team Synergy (Core / Global)"
          blocks={character.teamSynergy}
          onChange={(nextBlocks) =>
            onSetOverride(character.id, 'teamSynergy', nextBlocks)
          }
          formulaScope="team"
          allowSelfScope
          onLintFormula={lintFormula}
          onPreviewBlock={handlePreviewBlock}
          symbolDocs={FORMULA_SYMBOL_DOCS}
          showCompiledMathToggle
          emptyMessage="No Core / Global team synergy effects configured."
          headerActions={
            <CustomizedMarker
              customized={isFieldCustomized(customizedFields, 'teamSynergy')}
              label="Team Synergy"
              onReset={() => onResetField(character.id, 'teamSynergy')}
            />
          }
        />
      </div>

      {/* 9. Collapsible Damage Breakdown (10 action inputs + live Damage Focus sum) */}
      <section
        id={sectionIds.damageBreakdown}
        className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)]"
      >
        <button
          type="button"
          aria-expanded={damageBreakdownOpen}
          onClick={() => setDamageBreakdownOpen((prev) => !prev)}
          className="st-touch-adaptive flex w-full items-center justify-between gap-2 bg-[var(--bg-elevated)] px-3 py-2.5 text-left"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
              Damage Breakdown
            </span>
            <Badge variant="accent" size="sm" mono>
              Damage Focus: {formatScoreValue(derivedDamageFocus, 2)}
            </Badge>
            {damageCustomized ? (
              <span
                className="h-2 w-2 rounded-full bg-[var(--accent-primary)] ring-1 ring-[var(--border-active)]"
                title="Has customized Damage Breakdown fields"
              />
            ) : null}
          </div>
          {damageBreakdownOpen ? (
            <ChevronUpIcon size={16} />
          ) : (
            <ChevronDownIcon size={16} />
          )}
        </button>

        {damageBreakdownOpen ? (
          <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--border-default)] p-3 @[440px]:grid-cols-2">
            {DAMAGE_BREAKDOWN_FIELDS.map((field) => (
              <StatFieldInput
                key={field.key}
                label={field.label}
                value={character.damageBreakdown[field.key]}
                customized={isFieldCustomized(customizedFields, field.fieldPath)}
                step="any"
                min={0}
                normalizeInput={clampNonNegativeNumber}
                onCommit={(val) => {
                  if (val !== undefined) {
                    onSetOverride(character.id, field.fieldPath, val);
                  }
                }}
                onReset={() => onResetField(character.id, field.fieldPath)}
              />
            ))}
          </div>
        ) : null}
      </section>

      {/* 10. Collapsible Focus (14 fields) */}
      <section
        id={sectionIds.focus}
        className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)]"
      >
        <button
          type="button"
          aria-expanded={focusOpen}
          onClick={() => setFocusOpen((prev) => !prev)}
          className="st-touch-adaptive flex w-full items-center justify-between gap-2 bg-[var(--bg-elevated)] px-3 py-2.5 text-left"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
              Focus Metrics (14)
            </span>
            <Badge variant="default" size="sm" mono>
              {activeFocusCount} active
            </Badge>
            {focusCustomized ? (
              <span
                className="h-2 w-2 rounded-full bg-[var(--accent-primary)] ring-1 ring-[var(--border-active)]"
                title="Has customized Focus fields"
              />
            ) : null}
          </div>
          {focusOpen ? <ChevronUpIcon size={16} /> : <ChevronDownIcon size={16} />}
        </button>

        {focusOpen ? (
          <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--border-default)] p-3 @[440px]:grid-cols-2">
            {CHARACTER_FOCUS_FIELDS.map((field) => (
              <StatFieldInput
                key={field.key}
                label={field.label}
                value={character.focus[field.key]}
                customized={isFieldCustomized(customizedFields, field.fieldPath)}
                step="any"
                onCommit={(val) => {
                  if (val !== undefined) {
                    onSetOverride(character.id, field.fieldPath, val);
                  }
                }}
                onReset={() => onResetField(character.id, field.fieldPath)}
              />
            ))}
          </div>
        ) : null}
      </section>

      {/* 11. Collapsible Benefits (11 fields, derived placeholder for damageBonus) */}
      <section
        id={sectionIds.benefits}
        className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)]"
      >
        <button
          type="button"
          aria-expanded={benefitsOpen}
          onClick={() => setBenefitsOpen((prev) => !prev)}
          className="st-touch-adaptive flex w-full items-center justify-between gap-2 bg-[var(--bg-elevated)] px-3 py-2.5 text-left"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
              Stat Benefits (11)
            </span>
            <Badge variant="default" size="sm" mono>
              {activeBenefitsCount} active
            </Badge>
            {benefitsCustomized ? (
              <span
                className="h-2 w-2 rounded-full bg-[var(--accent-primary)] ring-1 ring-[var(--border-active)]"
                title="Has customized Benefits fields"
              />
            ) : null}
          </div>
          {benefitsOpen ? (
            <ChevronUpIcon size={16} />
          ) : (
            <ChevronDownIcon size={16} />
          )}
        </button>

        {benefitsOpen ? (
          <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--border-default)] p-3 @[440px]:grid-cols-2">
            {CHARACTER_BENEFITS_FIELDS.map((field) => {
              const isDamageBonus = field.key === 'damageBonus';
              const rawValue = character.benefits[field.key];
              const normalizedValue =
                rawValue === null ? undefined : rawValue;
              return (
                <StatFieldInput
                  key={field.key}
                  label={field.label}
                  value={normalizedValue}
                  customized={isFieldCustomized(customizedFields, field.fieldPath)}
                  step="any"
                  allowClear={isDamageBonus}
                  placeholder={
                    isDamageBonus
                      ? `Auto (${formatScoreValue(derivedDamageFocus, 2)})`
                      : undefined
                  }
                  helperText={
                    isDamageBonus
                      ? `Derived default: ${formatScoreValue(derivedDamageFocus, 2)} (from Damage Breakdown)`
                      : undefined
                  }
                  onCommit={(val) => {
                    if (isDamageBonus && val === undefined) {
                      if (canonicalCharacter?.benefits.damageBonus !== undefined) {
                        onSetOverride(character.id, field.fieldPath, null);
                      } else {
                        onResetField(character.id, field.fieldPath);
                      }
                      return;
                    }
                    if (val !== undefined) {
                      onSetOverride(character.id, field.fieldPath, val);
                    }
                  }}
                  onReset={() => onResetField(character.id, field.fieldPath)}
                />
              );
            })}
          </div>
        ) : null}
      </section>
    </div>
  );
}
