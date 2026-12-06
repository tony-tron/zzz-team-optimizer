import { useEffect, useState } from 'react';
import {
  CANONICAL_CHANGELOG,
  CANONICAL_CHARACTERS,
  CANONICAL_ROTATIONS,
  CANONICAL_SAMPLE_BUFFS,
  LATEST_DATA_VERSION,
} from '@/data';
import { ATTRIBUTES, SPECIALTIES, type ThemePreference } from '@/types';

function resolveTheme(pref: ThemePreference): 'dark' | 'light' {
  if (pref !== 'system') return pref;
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches) {
    return 'light';
  }
  return 'dark';
}

export function App() {
  const [themePref, setThemePref] = useState<ThemePreference>('dark');

  useEffect(() => {
    const resolved = resolveTheme(themePref);
    document.documentElement.setAttribute('data-theme', resolved);
  }, [themePref]);

  const activeRotations = CANONICAL_ROTATIONS.rotations.filter((r) => r.active);

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <div className="hazard-bar h-1.5 w-full" aria-hidden="true" />
      <header className="border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="chamfer-sm bg-[var(--accent-primary)] px-2 py-0.5 text-xs font-bold tracking-wider text-[var(--accent-primary-ink)]">
                NEW ERIDU // STAGE 0
              </span>
              <span className="font-mono-num text-xs text-[var(--text-secondary)]">
                DATA v{LATEST_DATA_VERSION}
              </span>
            </div>
            <h1 className="font-display mt-1.5 text-xl font-bold tracking-wide sm:text-2xl">
              ZZZ Team Composition Optimizer
            </h1>
          </div>

          <div
            role="group"
            aria-label="Theme preference"
            className="inline-flex rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-1 text-xs"
          >
            {(['dark', 'light', 'system'] as const).map((mode) => {
              const active = themePref === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setThemePref(mode)}
                  className={`rounded px-2.5 py-1 font-medium capitalize transition-colors ${
                    active
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {mode}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-card)]">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Agents
            </div>
            <div className="font-mono-num mt-1 text-2xl font-bold text-[var(--accent-primary-text)]">
              {CANONICAL_CHARACTERS.length}
            </div>
            <div className="mt-1 text-xs text-[var(--text-secondary)]">
              {ATTRIBUTES.length} Attributes · {SPECIALTIES.length} Specialties
            </div>
          </div>

          <div className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-card)]">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Active Rotations
            </div>
            <div className="font-mono-num mt-1 text-2xl font-bold">
              {activeRotations.length}
            </div>
            <div className="mt-1 text-xs text-[var(--text-secondary)]">
              Shiyu F4/F5 · Deadly Assault
            </div>
          </div>

          <div className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-card)]">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Sample Buffs
            </div>
            <div className="font-mono-num mt-1 text-2xl font-bold">
              {CANONICAL_SAMPLE_BUFFS.buffs.length}
            </div>
            <div className="mt-1 text-xs text-[var(--text-secondary)]">
              Stage Buffs &amp; Boss Mechanics
            </div>
          </div>

          <div className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-card)]">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Changelog History
            </div>
            <div className="font-mono-num mt-1 text-2xl font-bold">
              {CANONICAL_CHANGELOG.entries.length}
            </div>
            <div className="mt-1 text-xs text-[var(--text-secondary)]">
              Latest v{LATEST_DATA_VERSION}
            </div>
          </div>
        </section>

        <section className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <h2 className="font-display text-sm font-bold text-[var(--text-secondary)]">
            Stage 0 Foundation Locked
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Shared TypeScript contracts in <code className="font-mono-num">src/types/</code>,
            New Eridu Street-Tech tokens in <code className="font-mono-num">src/styles/tokens.css</code>,
            and canonical dataset exports in <code className="font-mono-num">data/*.json</code> are
            ready for Stage 1 parallel workers.
          </p>
        </section>
      </main>
    </div>
  );
}
