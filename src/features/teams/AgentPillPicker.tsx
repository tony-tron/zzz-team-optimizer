import { useMemo, useState, type JSX } from 'react';
import { Badge, Button, SearchInput } from '@/components/ui';
import {
  AttributeIcon,
  BanIcon,
  CloseIcon,
  PinIcon,
  SparklesIcon,
  SpecialtyIcon,
} from '@/icons';
import { ATTRIBUTES, type Attribute, type Character } from '@/types';
import { MAX_PINNED_CHARACTERS } from './teamsHelpers';

export type AgentPickerMode = 'include' | 'exclude' | 'highlight';

export interface AgentPillPickerProps {
  characters: readonly Character[];
  charactersById: ReadonlyMap<string, Character>;
  builtIdSet: ReadonlySet<string>;
  includeCharacterIds: readonly string[];
  excludeCharacterIds: readonly string[];
  highlightedCharacterIds: readonly string[];
  onToggleInclude: (characterId: string) => void;
  onToggleExclude: (characterId: string) => void;
  onToggleHighlight: (characterId: string) => void;
  onClearInclude: () => void;
  onClearExclude: () => void;
  onClearHighlight: () => void;
}

const MODE_META: Record<
  AgentPickerMode,
  {
    title: string;
    subtitle: string;
    activeClass: string;
    badgeText: string;
  }
> = {
  include: {
    title: 'Include / Pin Agents (Max 3)',
    subtitle: 'Every displayed team must include all pinned agents.',
    activeClass:
      'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]',
    badgeText: 'PIN',
  },
  exclude: {
    title: 'Exclude / Ban Agents',
    subtitle: 'Teams containing any banned agent are filtered out.',
    activeClass:
      'border-[var(--status-danger)] bg-[color-mix(in_srgb,var(--status-danger)_14%,transparent)] text-[var(--status-danger)]',
    badgeText: 'BAN',
  },
  highlight: {
    title: 'Highlight Agents (Sum 6)',
    subtitle: 'Mark preferred agents and optionally float matching teams to the top.',
    activeClass:
      'border-[var(--status-info)] bg-[color-mix(in_srgb,var(--status-info)_14%,transparent)] text-[var(--status-info)]',
    badgeText: 'HL',
  },
};

export function AgentPillPicker({
  characters,
  charactersById,
  builtIdSet,
  includeCharacterIds,
  excludeCharacterIds,
  highlightedCharacterIds,
  onToggleInclude,
  onToggleExclude,
  onToggleHighlight,
  onClearInclude,
  onClearExclude,
  onClearHighlight,
}: AgentPillPickerProps): JSX.Element {
  const [openMode, setOpenMode] = useState<AgentPickerMode | null>(null);
  const [pickerSearch, setPickerSearch] = useState<string>('');
  const [attrFilter, setAttrFilter] = useState<Attribute | 'all'>('all');

  const includeSet = useMemo(
    () => new Set(includeCharacterIds),
    [includeCharacterIds]
  );
  const excludeSet = useMemo(
    () => new Set(excludeCharacterIds),
    [excludeCharacterIds]
  );
  const highlightSet = useMemo(
    () => new Set(highlightedCharacterIds),
    [highlightedCharacterIds]
  );

  const sortedCharacters = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return characters
      .filter((char) => {
        if (attrFilter !== 'all' && char.attribute !== attrFilter) return false;
        if (!q) return true;
        return (
          char.name.toLowerCase().includes(q) ||
          char.id.toLowerCase().includes(q) ||
          char.attribute.toLowerCase().includes(q) ||
          char.specialty.toLowerCase().includes(q) ||
          char.faction.toLowerCase().includes(q)
        );
      })
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [characters, pickerSearch, attrFilter]);

  const toggleMode = (mode: AgentPickerMode) => {
    setOpenMode((prev) => (prev === mode ? null : mode));
  };

  const renderRemovableChip = (
    charId: string,
    mode: AgentPickerMode,
    onRemove: () => void
  ) => {
    const char = charactersById.get(charId);
    const label = char?.name ?? charId;
    const toneClass =
      mode === 'include'
        ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
        : mode === 'exclude'
          ? 'border-[var(--status-danger)] bg-[color-mix(in_srgb,var(--status-danger)_14%,transparent)] text-[var(--status-danger)]'
          : 'border-[var(--status-info)] bg-[color-mix(in_srgb,var(--status-info)_14%,transparent)] text-[var(--status-info)]';

    return (
      <button
        key={`${mode}-${charId}`}
        type="button"
        onClick={onRemove}
        title={`Remove ${label} from ${mode}`}
        aria-label={`Remove ${label} from ${mode}`}
        className={`st-touch-adaptive inline-flex min-h-[32px] items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs font-semibold transition-opacity hover:opacity-85 ${toneClass}`}
      >
        {char ? <AttributeIcon attribute={char.attribute} size={13} /> : null}
        <span>{label}</span>
        <CloseIcon size={12} />
      </button>
    );
  };

  const hasAnySelection =
    includeCharacterIds.length > 0 ||
    excludeCharacterIds.length > 0 ||
    highlightedCharacterIds.length > 0;

  return (
    <div className="space-y-2">
      {/* Mode Trigger Buttons */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-expanded={openMode === 'include'}
          onClick={() => toggleMode('include')}
          className={`st-touch-adaptive inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors ${
            openMode === 'include' || includeCharacterIds.length > 0
              ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
              : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
          }`}
        >
          <PinIcon size={14} filled={includeCharacterIds.length > 0} />
          <span>Include / Pin</span>
          <span className="font-mono-num rounded-sm bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs leading-none text-[var(--text-primary)]">
            {includeCharacterIds.length}/{MAX_PINNED_CHARACTERS}
          </span>
        </button>

        <button
          type="button"
          aria-expanded={openMode === 'exclude'}
          onClick={() => toggleMode('exclude')}
          className={`st-touch-adaptive inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors ${
            openMode === 'exclude' || excludeCharacterIds.length > 0
              ? 'border-[var(--status-danger)] bg-[color-mix(in_srgb,var(--status-danger)_14%,transparent)] text-[var(--status-danger)]'
              : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
          }`}
        >
          <BanIcon size={14} />
          <span>Exclude / Ban</span>
          {excludeCharacterIds.length > 0 ? (
            <span className="font-mono-num rounded-sm bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs leading-none text-[var(--text-primary)]">
              {excludeCharacterIds.length}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          aria-expanded={openMode === 'highlight'}
          onClick={() => toggleMode('highlight')}
          className={`st-touch-adaptive inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors ${
            openMode === 'highlight' || highlightedCharacterIds.length > 0
              ? 'border-[var(--status-info)] bg-[color-mix(in_srgb,var(--status-info)_14%,transparent)] text-[var(--status-info)]'
              : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
          }`}
        >
          <SparklesIcon size={14} />
          <span>Highlight (Sum 6)</span>
          {highlightedCharacterIds.length > 0 ? (
            <span className="font-mono-num rounded-sm bg-[var(--bg-elevated)] px-1.5 py-0.5 text-xs leading-none text-[var(--text-primary)]">
              {highlightedCharacterIds.length}
            </span>
          ) : null}
        </button>
      </div>

      {/* Selected Removable Pill Summary */}
      {hasAnySelection ? (
        <div className="flex flex-wrap items-center gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2">
          {includeCharacterIds.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-xs font-semibold text-[var(--accent-primary-text)]">
                Pin:
              </span>
              {includeCharacterIds.map((id) =>
                renderRemovableChip(id, 'include', () => onToggleInclude(id))
              )}
            </div>
          ) : null}

          {excludeCharacterIds.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-xs font-semibold text-[var(--status-danger)]">
                Ban:
              </span>
              {excludeCharacterIds.map((id) =>
                renderRemovableChip(id, 'exclude', () => onToggleExclude(id))
              )}
            </div>
          ) : null}

          {highlightedCharacterIds.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-xs font-semibold text-[var(--status-info)]">
                Highlight:
              </span>
              {highlightedCharacterIds.map((id) =>
                renderRemovableChip(id, 'highlight', () => onToggleHighlight(id))
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Expandable Searchable Multi-Select Agent Pill Grid */}
      {openMode ? (
        <div
          data-testid={`agent-picker-${openMode}`}
          className="space-y-2.5 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                  {MODE_META[openMode].title}
                </h4>
                {openMode === 'include' &&
                includeCharacterIds.length >= MAX_PINNED_CHARACTERS ? (
                  <Badge variant="warning">3/3 Pinned</Badge>
                ) : null}
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                {MODE_META[openMode].subtitle}
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              {openMode === 'include' && includeCharacterIds.length > 0 ? (
                <Button variant="ghost" size="sm" onClick={onClearInclude}>
                  Clear Pins
                </Button>
              ) : null}
              {openMode === 'exclude' && excludeCharacterIds.length > 0 ? (
                <Button variant="ghost" size="sm" onClick={onClearExclude}>
                  Clear Bans
                </Button>
              ) : null}
              {openMode === 'highlight' && highlightedCharacterIds.length > 0 ? (
                <Button variant="ghost" size="sm" onClick={onClearHighlight}>
                  Clear Highlights
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setOpenMode(null)}
              >
                Done
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <SearchInput
              value={pickerSearch}
              onChange={setPickerSearch}
              placeholder="Filter agents by name, attribute, specialty..."
              aria-label="Filter agent picker"
              containerClassName="sm:max-w-xs flex-1"
            />

            <div className="st-scroll-strip items-center gap-1">
              <button
                type="button"
                onClick={() => setAttrFilter('all')}
                className={`st-touch-adaptive shrink-0 rounded-sm border px-2 py-1 text-xs font-medium ${
                  attrFilter === 'all'
                    ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)] font-semibold'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                All
              </button>
              {ATTRIBUTES.map((attr) => (
                <button
                  key={attr}
                  type="button"
                  onClick={() =>
                    setAttrFilter((prev) => (prev === attr ? 'all' : attr))
                  }
                  aria-pressed={attrFilter === attr}
                  className={`st-touch-adaptive inline-flex shrink-0 items-center gap-1 rounded-sm border px-2 py-1 text-xs font-medium ${
                    attrFilter === attr
                      ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)] font-semibold'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <AttributeIcon attribute={attr} size={13} />
                  <span>{attr}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid max-h-52 grid-cols-2 gap-1.5 overflow-y-auto pr-1 lg:grid-cols-3 xl:grid-cols-4">
            {sortedCharacters.map((char) => {
              const isPinned = includeSet.has(char.id);
              const isBanned = excludeSet.has(char.id);
              const isHighlighted = highlightSet.has(char.id);
              const isBuilt = builtIdSet.has(char.id);

              const activeInCurrentMode =
                (openMode === 'include' && isPinned) ||
                (openMode === 'exclude' && isBanned) ||
                (openMode === 'highlight' && isHighlighted);

              const pinCapReached =
                openMode === 'include' &&
                !isPinned &&
                includeCharacterIds.length >= MAX_PINNED_CHARACTERS;

              const handleSelect = () => {
                if (openMode === 'include') onToggleInclude(char.id);
                else if (openMode === 'exclude') onToggleExclude(char.id);
                else onToggleHighlight(char.id);
              };

              return (
                <button
                  key={char.id}
                  type="button"
                  disabled={pinCapReached}
                  aria-pressed={activeInCurrentMode}
                  onClick={handleSelect}
                  className={`st-touch-adaptive flex min-w-0 items-center justify-between gap-1.5 rounded-sm border px-2 py-1.5 text-left text-xs transition-colors disabled:pointer-events-none disabled:opacity-45 ${
                    activeInCurrentMode
                      ? MODE_META[openMode].activeClass
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      title={isBuilt ? 'Built' : 'Not built'}
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        isBuilt
                          ? 'bg-[var(--status-success)]'
                          : 'border border-[var(--border-strong)] bg-transparent'
                      }`}
                    />
                    <AttributeIcon attribute={char.attribute} size={13} />
                    <SpecialtyIcon
                      specialty={char.specialty}
                      size={13}
                      className="text-[var(--text-secondary)]"
                    />
                    <span className="truncate font-medium">{char.name}</span>
                  </span>

                  {isPinned || isBanned || isHighlighted ? (
                    <span className="font-mono-num shrink-0 rounded-sm bg-[var(--bg-canvas)]/70 px-1 py-0.5 text-xs font-bold leading-none">
                      {isPinned ? 'PIN' : isBanned ? 'BAN' : 'HL'}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
