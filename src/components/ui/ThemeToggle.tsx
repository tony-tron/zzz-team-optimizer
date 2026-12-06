import { MonitorIcon, MoonIcon, SunIcon } from '@/icons';
import type { ThemePreference } from '@/types';

const THEME_ORDER: readonly ThemePreference[] = ['dark', 'light', 'system'];

const THEME_LABELS: Record<ThemePreference, string> = {
  dark: 'Dark',
  light: 'Light',
  system: 'System',
};

export function resolveThemePreference(
  preference: ThemePreference,
  prefersLight?: boolean
): 'dark' | 'light' {
  if (preference === 'dark' || preference === 'light') {
    return preference;
  }
  if (prefersLight !== undefined) {
    return prefersLight ? 'light' : 'dark';
  }
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: light)').matches
  ) {
    return 'light';
  }
  return 'dark';
}

export function applyThemePreference(preference: ThemePreference): 'dark' | 'light' {
  const resolved = resolveThemePreference(preference);
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', resolved);
  }
  return resolved;
}

export function getNextThemePreference(current: ThemePreference): ThemePreference {
  const index = THEME_ORDER.indexOf(current);
  return THEME_ORDER[(index + 1) % THEME_ORDER.length];
}

export interface ThemeToggleProps {
  value: ThemePreference;
  onChange: (next: ThemePreference) => void;
  variant?: 'segmented' | 'compact';
  showLabels?: boolean;
  className?: string;
}

function ThemeModeIcon({ mode }: { mode: ThemePreference }) {
  if (mode === 'dark') return <MoonIcon size={15} />;
  if (mode === 'light') return <SunIcon size={15} />;
  return <MonitorIcon size={15} />;
}

export function ThemeToggle({
  value,
  onChange,
  variant = 'segmented',
  showLabels = true,
  className = '',
}: ThemeToggleProps) {
  if (variant === 'compact') {
    const next = getNextThemePreference(value);
    return (
      <button
        type="button"
        onClick={() => onChange(next)}
        aria-label={`Theme: ${THEME_LABELS[value]}. Switch to ${THEME_LABELS[next]}`}
        title={`Theme: ${THEME_LABELS[value]} (click for ${THEME_LABELS[next]})`}
        className={[
          'st-touch-adaptive-icon inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-active)]',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <ThemeModeIcon mode={value} />
        {showLabels ? <span className="hidden sm:inline">{THEME_LABELS[value]}</span> : null}
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label="Theme preference"
      className={[
        'inline-flex items-center rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-1 gap-0.5',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {THEME_ORDER.map((mode) => {
        const active = value === mode;
        return (
          <button
            key={mode}
            type="button"
            aria-pressed={active}
            aria-label={`${THEME_LABELS[mode]} theme`}
            onClick={() => onChange(mode)}
            className={[
              'st-touch-adaptive inline-flex min-h-[32px] items-center justify-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap',
              active
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]',
            ].join(' ')}
          >
            <ThemeModeIcon mode={mode} />
            {showLabels ? <span>{THEME_LABELS[mode]}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
