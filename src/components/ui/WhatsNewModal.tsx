import { useMemo, useState } from 'react';
import { SparklesIcon } from '@/icons';
import type { ChangelogCatalog, ChangelogCategory, ChangelogEntry } from '@/types';
import { Badge, type BadgeVariant } from './Badge';
import { Button } from './Button';
import { FilterPillBar, type FilterPillOption } from './FilterPillBar';
import { Modal } from './Modal';
import { SearchInput } from './SearchInput';

const CATEGORY_LABELS: Record<ChangelogCategory, string> = {
  characters: 'Characters',
  balance: 'Balance',
  engine: 'Engine',
  rotations: 'Rotations',
  ui: 'UI / UX',
};

const CATEGORY_BADGE_VARIANT: Record<ChangelogCategory, BadgeVariant> = {
  characters: 'accent',
  balance: 'secondary',
  engine: 'info',
  rotations: 'warning',
  ui: 'success',
};

export function compareVersionStrings(a: string, b: string): number {
  const pa = a.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const pb = b.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const maxLen = Math.max(pa.length, pb.length);
  for (let i = 0; i < maxLen; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function isChangelogEntryNew(
  entryVersion: string,
  lastSeenVersion?: string
): boolean {
  if (!lastSeenVersion) return true;
  return compareVersionStrings(entryVersion, lastSeenVersion) > 0;
}

export function countUnreadChangelogEntries(
  catalog: ChangelogCatalog,
  lastSeenVersion?: string
): number {
  if (!lastSeenVersion) return catalog.entries.length;
  return catalog.entries.filter((entry) =>
    isChangelogEntryNew(entry.version, lastSeenVersion)
  ).length;
}

export interface WhatsNewModalProps {
  isOpen: boolean;
  onClose: () => void;
  catalog: ChangelogCatalog;
  lastSeenVersion?: string;
  onMarkAllRead?: (latestVersion: string) => void;
  onSelectCharacter?: (characterId: string) => void;
}

export function WhatsNewModal({
  isOpen,
  onClose,
  catalog,
  lastSeenVersion,
  onMarkAllRead,
  onSelectCharacter,
}: WhatsNewModalProps) {
  const [search, setSearch] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<ChangelogCategory[]>([]);

  const unreadCount = useMemo(
    () => countUnreadChangelogEntries(catalog, lastSeenVersion),
    [catalog, lastSeenVersion]
  );

  const categoryOptions = useMemo<FilterPillOption<ChangelogCategory>[]>(() => {
    const counts: Record<ChangelogCategory, number> = {
      characters: 0,
      balance: 0,
      engine: 0,
      rotations: 0,
      ui: 0,
    };
    for (const entry of catalog.entries) {
      for (const cat of entry.categories) {
        counts[cat] = (counts[cat] ?? 0) + 1;
      }
    }
    return (Object.keys(CATEGORY_LABELS) as ChangelogCategory[]).map((cat) => ({
      value: cat,
      label: CATEGORY_LABELS[cat],
      count: counts[cat],
    }));
  }, [catalog.entries]);

  const filteredEntries = useMemo<ChangelogEntry[]>(() => {
    const q = search.trim().toLowerCase();
    const catSet = new Set(selectedCategories);

    return catalog.entries.filter((entry) => {
      if (catSet.size > 0 && !entry.categories.some((c) => catSet.has(c))) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        entry.version,
        entry.summary,
        ...(entry.details ?? []),
        ...(entry.affectedCharacterIds ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [catalog.entries, search, selectedCategories]);

  const toggleCategory = (cat: ChangelogCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat]
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title={
        <span className="inline-flex items-center gap-2">
          <SparklesIcon size={18} className="text-[var(--accent-primary-text)]" />
          <span>What&apos;s New · Data Changelog</span>
        </span>
      }
      subtitle={`Latest canonical dataset v${catalog.latestVersion} · ${catalog.entries.length} releases`}
      headerExtra={
        unreadCount > 0 ? (
          <Badge variant="accent" chamfered mono>
            {unreadCount} NEW
          </Badge>
        ) : undefined
      }
      footer={
        <>
          {onMarkAllRead && unreadCount > 0 ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onMarkAllRead(catalog.latestVersion)}
            >
              Mark v{catalog.latestVersion} as Read
            </Button>
          ) : null}
          <Button variant="primary" size="sm" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2.5">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Filter versions, agents, or notes (e.g. 3.2.11, Armorer, Miyabi)"
          />
          <FilterPillBar
            options={categoryOptions}
            selectedValues={selectedCategories}
            onToggle={toggleCategory}
            onReset={() => setSelectedCategories([])}
            ariaLabel="Filter changelog categories"
          />
        </div>

        {filteredEntries.length === 0 ? (
          <div className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-6 text-center text-sm text-[var(--text-secondary)]">
            No changelog entries match your filter.
          </div>
        ) : (
          <ol className="space-y-3">
            {filteredEntries.map((entry) => {
              const isNew = isChangelogEntryNew(entry.version, lastSeenVersion);
              return (
                <li
                  key={entry.version}
                  className={[
                    'rounded-sm border p-3.5 transition-colors',
                    isNew
                      ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-elevated)]',
                  ].join(' ')}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="chamfer-sm bg-[var(--bg-surface)] px-2 py-0.5 font-mono-num text-xs font-bold text-[var(--text-primary)] border border-[var(--border-strong)]">
                        v{entry.version}
                      </span>
                      {isNew ? (
                        <Badge variant="accent" chamfered>
                          NEW
                        </Badge>
                      ) : null}
                      {entry.date ? (
                        <span className="font-mono-num text-xs text-[var(--text-muted)]">
                          {entry.date}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {entry.categories.map((cat) => (
                        <Badge
                          key={cat}
                          variant={CATEGORY_BADGE_VARIANT[cat]}
                          size="sm"
                        >
                          {CATEGORY_LABELS[cat]}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  <p className="mt-2 text-sm leading-relaxed text-[var(--text-primary)]">
                    {entry.summary}
                  </p>

                  {entry.details && entry.details.length > 0 ? (
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-[var(--text-secondary)]">
                      {entry.details.map((detail, idx) => (
                        <li key={idx}>{detail}</li>
                      ))}
                    </ul>
                  ) : null}

                  {entry.affectedCharacterIds && entry.affectedCharacterIds.length > 0 ? (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium text-[var(--text-muted)]">
                        Agents:
                      </span>
                      {entry.affectedCharacterIds.map((charId) =>
                        onSelectCharacter ? (
                          <button
                            key={charId}
                            type="button"
                            onClick={() => onSelectCharacter(charId)}
                            className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono-num text-xs text-[var(--text-primary)] hover:border-[var(--border-active)]"
                          >
                            {charId}
                          </button>
                        ) : (
                          <Badge key={charId} variant="outline" mono>
                            {charId}
                          </Badge>
                        )
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Modal>
  );
}
