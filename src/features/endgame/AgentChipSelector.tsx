import { useMemo, useState } from 'react';
import {
  AttributeBadge,
  Badge,
  Button,
  FilterPillBar,
  Modal,
  SearchInput,
  SpecialtyBadge,
} from '@/components/ui';
import {
  ATTRIBUTE_ICON_DEFS,
  AttributeIcon,
  BanIcon,
  CloseIcon,
  PinIcon,
  PlusIcon,
  SpecialtyIcon,
  WarningIcon,
} from '@/icons';
import {
  ATTRIBUTES,
  SPECIALTIES,
  type Attribute,
  type Character,
  type EndgameStageSlot,
  type Specialty,
} from '@/types';
import {
  MAX_PINS_PER_STAGE,
  toggleSlotBan,
  toggleSlotPin,
} from './endgameHelpers';

export interface AgentChipSelectorProps {
  slot: EndgameStageSlot;
  slotIndex: number;
  characters: readonly Character[];
  charactersById: ReadonlyMap<string, Character>;
  builtIdSet: ReadonlySet<string>;
  crossStagePinConflicts: ReadonlyMap<string, number[]>;
  onChange: (nextSlot: EndgameStageSlot) => void;
}

type PickerMode = 'pin' | 'ban' | null;

export function AgentChipSelector({
  slot,
  slotIndex,
  characters,
  charactersById,
  builtIdSet,
  crossStagePinConflicts,
  onChange,
}: AgentChipSelectorProps) {
  const [pickerMode, setPickerMode] = useState<PickerMode>(null);
  const [search, setSearch] = useState<string>('');
  const [attrFilters, setAttrFilters] = useState<Attribute[]>([]);
  const [specFilters, setSpecFilters] = useState<Specialty[]>([]);
  const [onlyBuiltFilter, setOnlyBuiltFilter] = useState<boolean>(false);

  const pinnedIds = slot.pinnedCharacterIds ?? [];
  const bannedIds = slot.bannedCharacterIds ?? [];
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds]);
  const bannedSet = useMemo(() => new Set(bannedIds), [bannedIds]);

  const attrFilterOptions = useMemo(
    () =>
      ATTRIBUTES.map((attr) => ({
        value: attr,
        label: attr,
        icon: <AttributeIcon attribute={attr} size={13} useSemanticColor={false} />,
        accentColorToken: ATTRIBUTE_ICON_DEFS[attr].colorToken,
        accentBgToken: ATTRIBUTE_ICON_DEFS[attr].bgToken,
        accentBorderToken: ATTRIBUTE_ICON_DEFS[attr].borderToken,
      })),
    []
  );

  const specFilterOptions = useMemo(
    () =>
      SPECIALTIES.map((spec) => ({
        value: spec,
        label: spec,
        icon: <SpecialtyIcon specialty={spec} size={13} />,
      })),
    []
  );

  const filteredCharacters = useMemo(() => {
    const q = search.trim().toLowerCase();
    return characters.filter((char) => {
      if (onlyBuiltFilter && !builtIdSet.has(char.id)) return false;
      if (attrFilters.length > 0 && !attrFilters.includes(char.attribute)) {
        return false;
      }
      if (specFilters.length > 0 && !specFilters.includes(char.specialty)) {
        return false;
      }
      if (!q) return true;
      return (
        char.name.toLowerCase().includes(q) ||
        char.id.toLowerCase().includes(q) ||
        char.faction.toLowerCase().includes(q) ||
        char.attribute.toLowerCase().includes(q) ||
        char.specialty.toLowerCase().includes(q)
      );
    });
  }, [characters, onlyBuiltFilter, attrFilters, specFilters, search, builtIdSet]);

  const openPicker = (mode: 'pin' | 'ban') => {
    setSearch('');
    setPickerMode(mode);
  };

  const handleToggleAttribute = (attr: Attribute) => {
    setAttrFilters((prev) =>
      prev.includes(attr) ? prev.filter((a) => a !== attr) : [...prev, attr]
    );
  };

  const handleToggleSpecialty = (spec: Specialty) => {
    setSpecFilters((prev) =>
      prev.includes(spec) ? prev.filter((s) => s !== spec) : [...prev, spec]
    );
  };

  return (
    <div className="space-y-2.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
      {/* Pin Agents Row */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs">
            <PinIcon size={14} filled={pinnedIds.length > 0} className="text-[var(--accent-primary-text)]" />
            <span className="font-display font-bold tracking-wider text-[var(--text-secondary)]">
              Pin Agents
            </span>
            <span className="font-mono-num rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)]">
              {pinnedIds.length}/{MAX_PINS_PER_STAGE}
            </span>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => openPicker('pin')}
            leftIcon={<PlusIcon size={13} />}
            aria-label={`Pin agents for ${slot.name || `Stage ${slotIndex + 1}`}`}
          >
            {pinnedIds.length >= MAX_PINS_PER_STAGE ? 'Edit Pins' : 'Pin Agent'}
          </Button>
        </div>

        {pinnedIds.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {pinnedIds.map((pid) => {
              const char = charactersById.get(pid);
              const conflictSlots = crossStagePinConflicts.get(pid);
              const hasConflict = Boolean(conflictSlots && conflictSlots.length > 1);
              return (
                <span
                  key={pid}
                  className={[
                    'inline-flex min-h-[34px] items-center gap-1.5 rounded-sm border px-2 py-1 text-xs font-medium',
                    hasConflict
                      ? 'border-[var(--status-danger)] bg-[color-mix(in_srgb,var(--status-danger)_14%,transparent)] text-[var(--text-primary)]'
                      : 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--text-primary)]',
                  ].join(' ')}
                >
                  {char ? (
                    <AttributeIcon attribute={char.attribute} size={13} />
                  ) : null}
                  <span>{char?.name ?? pid}</span>
                  {hasConflict ? (
                    <span
                      title={`Also pinned in Stage ${conflictSlots!
                        .filter((idx) => idx !== slotIndex)
                        .map((idx) => idx + 1)
                        .join(', ')}`}
                      className="inline-flex items-center gap-0.5 text-xs font-bold text-[var(--status-danger)]"
                    >
                      <WarningIcon size={12} />
                      <span>Conflict</span>
                    </span>
                  ) : null}
                  <button
                    type="button"
                    aria-label={`Unpin ${char?.name ?? pid}`}
                    onClick={() => onChange(toggleSlotPin(slot, pid))}
                    className="ml-0.5 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-sm text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                  >
                    <CloseIcon size={12} />
                  </button>
                </span>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-[var(--text-muted)]">
            No pinned agents — solver freely chooses the strongest 3-agent squad.
          </p>
        )}
      </div>

      {/* Ban Agents Row */}
      <div className="space-y-1.5 border-t border-[var(--border-default)] pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs">
            <BanIcon size={14} className="text-[var(--status-danger)]" />
            <span className="font-display font-bold tracking-wider text-[var(--text-secondary)]">
              Ban Agents
            </span>
            {bannedIds.length > 0 ? (
              <span className="font-mono-num rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs text-[var(--status-danger)]">
                {bannedIds.length} banned
              </span>
            ) : null}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => openPicker('ban')}
            leftIcon={<BanIcon size={13} />}
            aria-label={`Ban agents for ${slot.name || `Stage ${slotIndex + 1}`}`}
          >
            {bannedIds.length > 0 ? 'Edit Bans' : 'Ban Agent'}
          </Button>
        </div>

        {bannedIds.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {bannedIds.map((bid) => {
              const char = charactersById.get(bid);
              return (
                <span
                  key={bid}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-sm border border-[color-mix(in_srgb,var(--status-danger)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] px-2 py-1 text-xs font-medium text-[var(--text-primary)]"
                >
                  {char ? (
                    <AttributeIcon attribute={char.attribute} size={13} />
                  ) : null}
                  <span className="line-through decoration-[var(--status-danger)]/70">
                    {char?.name ?? bid}
                  </span>
                  <button
                    type="button"
                    aria-label={`Unban ${char?.name ?? bid}`}
                    onClick={() => onChange(toggleSlotBan(slot, bid))}
                    className="ml-0.5 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-sm text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                  >
                    <CloseIcon size={12} />
                  </button>
                </span>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* Multi-Select Pin / Ban Agent Modal */}
      <Modal
        isOpen={pickerMode !== null}
        onClose={() => setPickerMode(null)}
        size="lg"
        title={
          pickerMode === 'pin'
            ? `Pin Agents — Stage ${slotIndex + 1}${slot.name ? `: ${slot.name}` : ''}`
            : `Ban Agents — Stage ${slotIndex + 1}${slot.name ? `: ${slot.name}` : ''}`
        }
        subtitle={
          pickerMode === 'pin'
            ? `Select up to ${MAX_PINS_PER_STAGE} required agents for this stage (${pinnedIds.length}/${MAX_PINS_PER_STAGE} selected). Pinning automatically unbans an agent in this stage.`
            : `Exclude specific agents from this stage (${bannedIds.length} banned). Banning automatically unpins an agent in this stage.`
        }
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              {pickerMode === 'pin' ? (
                <span>
                  Pinned: <strong className="font-mono-num text-[var(--text-primary)]">{pinnedIds.length}/{MAX_PINS_PER_STAGE}</strong>
                </span>
              ) : (
                <span>
                  Banned: <strong className="font-mono-num text-[var(--text-primary)]">{bannedIds.length}</strong>
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {pickerMode === 'pin' && pinnedIds.length > 0 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    onChange({
                      ...slot,
                      pinnedCharacterIds: undefined,
                    })
                  }
                >
                  Clear Pins
                </Button>
              ) : null}
              {pickerMode === 'ban' && bannedIds.length > 0 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    onChange({
                      ...slot,
                      bannedCharacterIds: undefined,
                    })
                  }
                >
                  Clear Bans
                </Button>
              ) : null}
              <Button variant="primary" size="sm" onClick={() => setPickerMode(null)}>
                Done
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search agent name, attribute, specialty, faction..."
              containerClassName="flex-1 min-w-[200px]"
            />
            <button
              type="button"
              aria-pressed={onlyBuiltFilter}
              onClick={() => setOnlyBuiltFilter((prev) => !prev)}
              className={[
                'st-touch-adaptive rounded-sm border px-3 py-1.5 text-xs font-semibold transition-colors',
                onlyBuiltFilter
                  ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              ].join(' ')}
            >
              Built Only
            </button>
          </div>

          <div className="space-y-2">
            <FilterPillBar
              options={attrFilterOptions}
              selectedValues={attrFilters}
              onToggle={handleToggleAttribute}
              onReset={attrFilters.length > 0 ? () => setAttrFilters([]) : undefined}
              ariaLabel="Filter agents by attribute"
            />
            <FilterPillBar
              options={specFilterOptions}
              selectedValues={specFilters}
              onToggle={handleToggleSpecialty}
              onReset={specFilters.length > 0 ? () => setSpecFilters([]) : undefined}
              ariaLabel="Filter agents by specialty"
            />
          </div>

          <div className="grid max-h-[50dvh] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
            {filteredCharacters.map((char) => {
              const isPinnedHere = pinnedSet.has(char.id);
              const isBannedHere = bannedSet.has(char.id);
              const isSelected = pickerMode === 'pin' ? isPinnedHere : isBannedHere;
              const isBuilt = builtIdSet.has(char.id);
              const otherPinnedStages = (crossStagePinConflicts.get(char.id) ?? []).filter(
                (idx) => idx !== slotIndex
              );
              const pinCapReached =
                pickerMode === 'pin' &&
                !isPinnedHere &&
                pinnedIds.length >= MAX_PINS_PER_STAGE;

              return (
                <button
                  key={char.id}
                  type="button"
                  disabled={pinCapReached}
                  aria-pressed={isSelected}
                  onClick={() =>
                    onChange(
                      pickerMode === 'pin'
                        ? toggleSlotPin(slot, char.id)
                        : toggleSlotBan(slot, char.id)
                    )
                  }
                  className={[
                    'flex min-h-[52px] flex-col justify-between gap-1.5 rounded-sm border p-2.5 text-left transition-colors',
                    'disabled:cursor-not-allowed disabled:opacity-45',
                    isSelected
                      ? pickerMode === 'pin'
                        ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)]'
                        : 'border-[var(--status-danger)] bg-[color-mix(in_srgb,var(--status-danger)_14%,transparent)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]',
                  ].join(' ')}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          isBuilt ? 'bg-[var(--status-success)]' : 'bg-[var(--border-strong)]'
                        }`}
                        title={isBuilt ? 'Built' : 'Not Built'}
                      />
                      <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {char.name}
                      </span>
                    </div>
                    {isSelected ? (
                      <Badge
                        variant={pickerMode === 'pin' ? 'accent' : 'danger'}
                        size="sm"
                      >
                        {pickerMode === 'pin' ? 'Pinned' : 'Banned'}
                      </Badge>
                    ) : pickerMode === 'pin' && isBannedHere ? (
                      <Badge variant="danger" size="sm">
                        Banned (tap to Pin)
                      </Badge>
                    ) : pickerMode === 'ban' && isPinnedHere ? (
                      <Badge variant="accent" size="sm">
                        Pinned (tap to Ban)
                      </Badge>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <AttributeBadge attribute={char.attribute} size="sm" iconOnly />
                    <SpecialtyBadge specialty={char.specialty} size="sm" shortLabel />
                    {!char.released ? (
                      <Badge variant="warning" size="sm">
                        Upcoming
                      </Badge>
                    ) : null}
                    {otherPinnedStages.length > 0 ? (
                      <Badge variant="warning" size="sm">
                        In Stage {otherPinnedStages.map((i) => i + 1).join(',')}
                      </Badge>
                    ) : null}
                  </div>
                </button>
              );
            })}
            {filteredCharacters.length === 0 ? (
              <div className="col-span-full rounded-sm border border-dashed border-[var(--border-default)] p-6 text-center text-xs text-[var(--text-secondary)]">
                No agents match the active search or filters.
              </div>
            ) : null}
          </div>
        </div>
      </Modal>
    </div>
  );
}
