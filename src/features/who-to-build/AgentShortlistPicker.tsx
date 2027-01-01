import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
} from 'react';
import { Badge, Button } from '@/components/ui';
import {
  AttributeIcon,
  CloseIcon,
  PlusIcon,
  ResetIcon,
  SearchIcon,
  SpecialtyIcon,
} from '@/icons';
import {
  getOnBannerTooltip,
  isCharacterOnBanner,
  type Character,
} from '@/types';

export interface AgentShortlistPickerProps {
  characters: readonly Character[];
  charactersById: ReadonlyMap<string, Character>;
  builtIdSet: ReadonlySet<string>;
  selectedAgentIds: readonly string[];
  onAddAgent: (characterId: string) => void;
  onRemoveAgent: (characterId: string) => void;
  onClearAgents: () => void;
}

export function AgentShortlistPicker({
  characters,
  charactersById,
  builtIdSet,
  selectedAgentIds,
  onAddAgent,
  onRemoveAgent,
  onClearAgents,
}: AgentShortlistPickerProps): JSX.Element {
  const [query, setQuery] = useState<string>('');
  const [open, setOpen] = useState<boolean>(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const selectedSet = useMemo(
    () => new Set(selectedAgentIds),
    [selectedAgentIds]
  );

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return characters
      .filter((char) => {
        if (selectedSet.has(char.id)) return false;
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
  }, [characters, selectedSet, query]);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const handleSelect = (characterId: string) => {
    onAddAgent(characterId);
    setQuery('');
    setOpen(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (event.key === 'Enter' && suggestions.length > 0) {
      event.preventDefault();
      handleSelect(suggestions[0]!.id);
    }
  };

  const count = selectedAgentIds.length;

  return (
    <div
      ref={containerRef}
      data-testid="agent-shortlist-picker"
      className="space-y-2 rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-display text-xs font-bold tracking-wider text-[var(--text-secondary)] uppercase">
            Filter by Agents
          </span>
          {count > 0 ? (
            <Badge
              variant="accent"
              size="sm"
              mono
              data-testid="shortlist-active-pill"
            >
              Shortlist: {count} {count === 1 ? 'agent' : 'agents'}
            </Badge>
          ) : (
            <span className="text-[11px] text-[var(--text-muted)]">
              Shortlist specific agents across General Meta &amp; Endgame Impact
            </span>
          )}
        </div>

        {count > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<ResetIcon size={12} />}
            onClick={onClearAgents}
            data-testid="clear-shortlist-agents-btn"
          >
            Clear Agents
          </Button>
        ) : null}
      </div>

      {/* Autocomplete Input + Dropdown */}
      <div className="relative">
        <div className="relative flex items-center">
          <SearchIcon
            size={14}
            className="pointer-events-none absolute left-2.5 text-[var(--text-muted)]"
          />
          <input
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Filter by Agents — type agent name to add to shortlist..."
            aria-label="Filter by Agents"
            aria-expanded={open}
            role="combobox"
            aria-autocomplete="list"
            aria-controls="wtb-agent-shortlist-listbox"
            className="st-touch-adaptive min-h-[36px] w-full rounded-sm border border-[var(--border-strong)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear agent search"
              className="absolute right-2 inline-flex h-5 w-5 items-center justify-center rounded-sm text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <CloseIcon size={12} />
            </button>
          ) : null}
        </div>

        {open ? (
          <div
            id="wtb-agent-shortlist-listbox"
            role="listbox"
            aria-label="Agent shortlist suggestions"
            className="absolute left-0 right-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 shadow-lg"
          >
            {suggestions.length === 0 ? (
              <div className="px-2.5 py-2 text-xs text-[var(--text-muted)]">
                {query.trim()
                  ? `No unselected agents match "${query.trim()}".`
                  : 'All agents are already shortlisted.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
                {suggestions.slice(0, 36).map((char) => {
                  const isBuilt = builtIdSet.has(char.id);
                  return (
                    <button
                      key={char.id}
                      type="button"
                      role="option"
                      aria-selected={false}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSelect(char.id)}
                      className="st-touch-adaptive flex min-w-0 items-center justify-between gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1.5 text-left text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-active)] hover:bg-[var(--accent-primary-soft)] hover:text-[var(--accent-primary-text)]"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span
                          title={isBuilt ? 'Built' : 'Unbuilt'}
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
                        {isCharacterOnBanner(char) ? (
                          <Badge
                            variant="warning"
                            size="sm"
                            dot
                            interactiveTooltip={false}
                            title={getOnBannerTooltip(char)}
                          >
                            UP
                          </Badge>
                        ) : null}
                      </span>
                      <PlusIcon
                        size={12}
                        className="shrink-0 text-[var(--text-muted)]"
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Selected Removable Agent Chips */}
      {count > 0 ? (
        <div
          className="flex flex-wrap items-center gap-1.5"
          data-testid="shortlist-selected-chips"
        >
          {selectedAgentIds.map((cid) => {
            const char = charactersById.get(cid);
            const label = char?.name ?? cid;
            return (
              <button
                key={cid}
                type="button"
                onClick={() => onRemoveAgent(cid)}
                title={`Remove ${label} from agent shortlist`}
                aria-label={`Remove ${label} from agent shortlist`}
                className="st-touch-adaptive inline-flex min-h-[30px] items-center gap-1.5 rounded-sm border border-[var(--border-active)] bg-[var(--accent-primary-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-primary-text)] transition-opacity hover:opacity-85"
              >
                {char ? (
                  <AttributeIcon attribute={char.attribute} size={13} />
                ) : null}
                <span>{label}</span>
                {char && isCharacterOnBanner(char) ? (
                  <Badge variant="warning" size="sm">
                    UP
                  </Badge>
                ) : null}
                <CloseIcon size={12} />
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
