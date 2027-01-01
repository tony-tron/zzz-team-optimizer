import type { ReactNode } from 'react';
import '@/styles/responsive.css';
import {
  CloudCheckIcon,
  CloudOffIcon,
  EndgameIcon,
  RosterIcon,
  SettingsIcon,
  SparklesIcon,
  SyncIcon,
  TeamsIcon,
  TierListIcon,
  WarningIcon,
  WhoToBuildIcon,
} from '@/icons';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import type { ThemePreference } from '@/types';
import { useFormFactor } from './useFormFactor';

export type AppNavTabId =
  | 'roster'
  | 'teams'
  | 'endgame'
  | 'who-to-build'
  | 'tier-list'
  | 'settings';

export type AppSyncState = 'guest' | 'syncing' | 'synced' | 'offline' | 'error';

export interface AppNavTabItem {
  id: AppNavTabId;
  label: string;
  shortLabel: string;
  icon?: ReactNode;
  badge?: string | number;
}

export const APP_NAV_TABS: readonly AppNavTabItem[] = [
  {
    id: 'roster',
    label: 'Roster',
    shortLabel: 'Roster',
    icon: <RosterIcon size={18} />,
  },
  {
    id: 'teams',
    label: 'Teams',
    shortLabel: 'Teams',
    icon: <TeamsIcon size={18} />,
  },
  {
    id: 'endgame',
    label: 'Endgame',
    shortLabel: 'Stages',
    icon: <EndgameIcon size={18} />,
  },
  {
    id: 'who-to-build',
    label: 'Who To Build',
    shortLabel: 'Invest',
    icon: <WhoToBuildIcon size={18} />,
  },
  {
    id: 'tier-list',
    label: 'Tier List',
    shortLabel: 'Tiers',
    icon: <TierListIcon size={18} />,
  },
  {
    id: 'settings',
    label: 'Settings',
    shortLabel: 'Config',
    icon: <SettingsIcon size={18} />,
  },
];

export interface AppShellProps {
  activeTab: AppNavTabId;
  onTabChange: (tab: AppNavTabId) => void;
  tabs?: readonly AppNavTabItem[];
  title?: string;
  subtitle?: string;
  dataVersion?: string;
  theme?: ThemePreference;
  onThemeChange?: (theme: ThemePreference) => void;
  themeSlot?: ReactNode;
  syncStatus?: ReactNode;
  syncState?: AppSyncState;
  whatsNewCount?: number;
  onOpenWhatsNew?: () => void;
  headerActions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}

function DefaultSyncPill({
  state,
  compact = false,
  onClick,
}: {
  state: AppSyncState;
  compact?: boolean;
  onClick?: () => void;
}) {
  const config: Record<
    AppSyncState,
    { label: string; colorClass: string; icon: ReactNode }
  > = {
    guest: {
      label: 'Local',
      colorClass:
        'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
      icon: <CloudOffIcon size={14} />,
    },
    syncing: {
      label: 'Syncing',
      colorClass:
        'border-[color-mix(in_srgb,var(--status-info)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-info)_14%,transparent)] text-[var(--status-info)]',
      icon: <SyncIcon size={14} className="animate-spin" />,
    },
    synced: {
      label: 'Synced',
      colorClass:
        'border-[color-mix(in_srgb,var(--status-success)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-success)_14%,transparent)] text-[var(--status-success)]',
      icon: <CloudCheckIcon size={14} />,
    },
    offline: {
      label: 'Offline',
      colorClass:
        'border-[color-mix(in_srgb,var(--status-warning)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-warning)_14%,transparent)] text-[var(--status-warning)]',
      icon: <CloudOffIcon size={14} />,
    },
    error: {
      label: 'Sync Err',
      colorClass:
        'border-[color-mix(in_srgb,var(--status-danger)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-danger)_14%,transparent)] text-[var(--status-danger)]',
      icon: <WarningIcon size={14} />,
    },
  };

  const info = config[state];
  const tooltip =
    state === 'error'
      ? 'Sync error — click to open Settings & view details'
      : `Sync status: ${info.label} (click to open Settings)`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={tooltip}
        title={tooltip}
        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-sm border px-2 py-1 text-xs font-medium whitespace-nowrap transition-opacity hover:opacity-85 ${info.colorClass}`}
      >
        {info.icon}
        {!compact ? <span>{info.label}</span> : <span className="sr-only">{info.label}</span>}
      </button>
    );
  }

  return (
    <span
      aria-label={`Sync status: ${info.label}`}
      title={`Sync status: ${info.label}`}
      className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 text-xs font-medium whitespace-nowrap ${info.colorClass}`}
    >
      {info.icon}
      {!compact ? <span>{info.label}</span> : <span className="sr-only">{info.label}</span>}
    </span>
  );
}

function WhatsNewButton({
  count = 0,
  compact = false,
  onClick,
}: {
  count?: number;
  compact?: boolean;
  onClick?: () => void;
}) {
  if (!onClick) return null;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={count > 0 ? `What's New (${count} unread updates)` : "What's New"}
      title="What's New · Data Changelog"
      className={[
        'st-touch-adaptive-icon relative inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-sm border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap',
        count > 0
          ? 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)] hover:brightness-110'
          : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-active)] hover:text-[var(--text-primary)]',
      ].join(' ')}
    >
      <SparklesIcon size={15} />
      {!compact ? <span>What&apos;s New</span> : null}
      {count > 0 ? (
        <span className="font-mono-num rounded-sm bg-[var(--accent-primary)] px-1.5 py-0.5 text-xs font-bold leading-none text-[var(--accent-primary-ink)]">
          {count}
        </span>
      ) : null}
    </button>
  );
}

export function AppShell({
  activeTab,
  onTabChange,
  tabs = APP_NAV_TABS,
  title = 'ZZZ Team Optimizer',
  subtitle,
  dataVersion,
  theme = 'dark',
  onThemeChange,
  themeSlot,
  syncStatus,
  syncState = 'guest',
  whatsNewCount = 0,
  onOpenWhatsNew,
  headerActions,
  footer,
  children,
  className = '',
}: AppShellProps) {
  const { formFactor, isPhone, isFoldable, isTablet, isRailLayout, isTopNavLayout } =
    useFormFactor();
  const isLaptop = formFactor === 'laptop';

  const resolvedThemeNode =
    themeSlot ??
    (onThemeChange ? (
      <ThemeToggle
        value={theme}
        onChange={onThemeChange}
        variant={isPhone || isFoldable ? 'compact' : 'segmented'}
        showLabels={!isPhone && !isLaptop}
      />
    ) : null);

  const resolvedSyncNode =
    syncStatus ?? (
      <DefaultSyncPill
        state={syncState}
        compact={isPhone || isLaptop}
        onClick={() => onTabChange('settings')}
      />
    );

  const activeItem = tabs.find((t) => t.id === activeTab);

  return (
    <div
      data-form-factor={formFactor}
      className={`min-h-dvh w-full max-w-full overflow-x-clip bg-[var(--bg-canvas)] text-[var(--text-primary)] ${className}`.trim()}
    >
      {/* Top sticky hazard-accent header on Laptop/Desktop, compact utility header on Phone/Foldable/Tablet */}
      {isTopNavLayout ? (
        <header className="sticky top-0 z-40 border-b border-[var(--border-default)] bg-[var(--bg-surface)]/95 backdrop-blur-sm">
          <div className="hazard-bar h-1 w-full" aria-hidden="true" />
          <div className="st-shell-container flex items-center justify-between gap-3 px-4 py-2.5 xl:px-6">
            <div className="flex min-w-0 flex-1 items-center gap-2.5 xl:gap-3">
              <div className="flex shrink-0 flex-col">
                <div className="flex items-center gap-2">
                  <span className="chamfer-sm bg-[var(--accent-primary)] px-2 py-0.5 font-display text-xs font-bold tracking-wider text-[var(--accent-primary-ink)]">
                    NEW ERIDU
                  </span>
                  {dataVersion ? (
                    <span className="font-mono-num text-xs font-medium text-[var(--text-secondary)]">
                      v{dataVersion}
                    </span>
                  ) : null}
                </div>
                <span className="font-display mt-0.5 truncate text-sm font-bold tracking-wide text-[var(--text-primary)] xl:text-base">
                  {title}
                </span>
              </div>

              <nav
                aria-label="Primary navigation"
                className="st-scroll-strip ml-2 flex min-w-0 flex-1 items-center gap-1"
              >
                {tabs.map((tab) => {
                  const active = tab.id === activeTab;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => onTabChange(tab.id)}
                      aria-current={active ? 'page' : undefined}
                      className={[
                        'inline-flex min-h-[38px] shrink-0 items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold transition-all whitespace-nowrap xl:px-3',
                        active
                          ? 'chamfer-sm bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] font-display tracking-wide'
                          : 'rounded-sm text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]',
                      ].join(' ')}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                      {tab.badge !== undefined ? (
                        <span
                          className={[
                            'rounded-sm px-1.5 py-0.5 leading-none',
                            typeof tab.badge === 'string'
                              ? 'text-[10px] font-bold uppercase tracking-wide'
                              : 'font-mono-num text-xs',
                            active
                              ? 'bg-black/15 text-current'
                              : typeof tab.badge === 'string'
                                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)]'
                                : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
                          ].join(' ')}
                        >
                          {tab.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {headerActions}
              {resolvedSyncNode}
              <WhatsNewButton
                count={whatsNewCount}
                compact={isLaptop}
                onClick={onOpenWhatsNew}
              />
              {resolvedThemeNode}
            </div>
          </div>
        </header>
      ) : null}

      <div className="flex min-h-dvh w-full min-w-0">
        {/* Side Navigation Rail for Foldables (600-839px) and Tablets (840-1199px) */}
        {isRailLayout ? (
          <aside
            aria-label="Primary navigation rail"
            className={[
              'sticky top-0 z-40 flex h-dvh shrink-0 flex-col border-r border-[var(--border-default)] bg-[var(--bg-surface)]',
              isFoldable ? 'w-[72px]' : 'w-[88px]',
            ].join(' ')}
          >
            <div className="hazard-bar h-1 w-full shrink-0" aria-hidden="true" />
            <div className="flex flex-col items-center border-b border-[var(--border-default)] px-1.5 py-3">
              <span className="chamfer-sm bg-[var(--accent-primary)] px-2 py-1 font-display text-xs font-bold tracking-wider text-[var(--accent-primary-ink)]">
                ZZZ
              </span>
              {dataVersion ? (
                <span className="font-mono-num mt-1 text-xs text-[var(--text-muted)]">
                  v{dataVersion}
                </span>
              ) : null}
            </div>

            <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-1.5 py-2.5">
              {tabs.map((tab) => {
                const active = tab.id === activeTab;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onTabChange(tab.id)}
                    aria-current={active ? 'page' : undefined}
                    aria-label={tab.label}
                    title={tab.label}
                    className={[
                      'relative flex min-h-[52px] w-full flex-col items-center justify-center gap-1 rounded-sm px-1 py-1.5 text-xs font-medium transition-colors',
                      active
                        ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-1.5 left-0 w-0.5 bg-[var(--border-active)]"
                      />
                    ) : null}
                    {tab.icon}
                    <span className="w-full truncate text-center text-[12px] leading-tight tracking-tight">
                      {tab.shortLabel}
                    </span>
                    {tab.badge !== undefined ? (
                      <span
                        className={[
                          'absolute top-1 right-1 rounded-sm bg-[var(--accent-primary)] px-1 py-0.5 font-bold leading-none text-[var(--accent-primary-ink)]',
                          typeof tab.badge === 'string'
                            ? 'text-[9px] uppercase tracking-tight'
                            : 'font-mono-num text-xs',
                        ].join(' ')}
                      >
                        {tab.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </aside>
        ) : null}

        {/* Content Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Compact Top Bar for Phone (360-599px) & Utility Top Bar for Rail Layouts */}
          {!isTopNavLayout ? (
            <header className="st-safe-top sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--bg-surface)]/95 backdrop-blur-sm">
              {isPhone ? (
                <div className="hazard-bar h-1 w-full" aria-hidden="true" />
              ) : null}
              <div className="flex items-center justify-between gap-2 px-3 py-2 sm:px-4">
                <div className="flex min-w-0 items-center gap-2">
                  {isPhone ? (
                    <span className="chamfer-sm shrink-0 bg-[var(--accent-primary)] px-2 py-0.5 font-display text-xs font-bold tracking-wider text-[var(--accent-primary-ink)]">
                      ZZZ
                    </span>
                  ) : null}
                  <div className="min-w-0">
                    <h1 className="font-display truncate text-sm font-bold tracking-wide text-[var(--text-primary)] sm:text-base">
                      {activeItem?.label ?? title}
                    </h1>
                    {subtitle && !isPhone ? (
                      <p className="truncate text-xs text-[var(--text-secondary)]">
                        {subtitle}
                      </p>
                    ) : isPhone && dataVersion ? (
                      <span className="font-mono-num block text-xs text-[var(--text-muted)]">
                        v{dataVersion}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                  {headerActions}
                  {resolvedSyncNode}
                  <WhatsNewButton
                    count={whatsNewCount}
                    compact={isPhone}
                    onClick={onOpenWhatsNew}
                  />
                  {resolvedThemeNode}
                </div>
              </div>
            </header>
          ) : null}

          <main
            className={[
              'st-shell-container min-w-0 flex-1',
              isPhone ? 'px-3 pt-3 st-bottom-bar-pad' : '',
              isFoldable ? 'px-4 py-4' : '',
              isTablet ? 'px-5 py-5' : '',
              isTopNavLayout ? 'px-5 py-5 xl:px-6 xl:py-6' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            {children}
          </main>

          {footer && !isPhone ? (
            <footer className="st-shell-container border-t border-[var(--border-default)] px-5 py-3 text-xs text-[var(--text-secondary)]">
              {footer}
            </footer>
          ) : null}
        </div>
      </div>

      {/* Persistent thumb-zone bottom navigation bar on Phones (360px-599px) */}
      {isPhone ? (
        <nav
          aria-label="Mobile bottom navigation"
          className="st-safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border-strong)] bg-[var(--bg-surface)]/95 backdrop-blur-md"
        >
          <div
            className="grid min-h-14 w-full"
            style={{
              gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))`,
            }}
          >
            {tabs.map((tab) => {
              const active = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  aria-current={active ? 'page' : undefined}
                  aria-label={tab.label}
                  className={[
                    'relative flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 text-xs font-medium transition-colors',
                    active
                      ? 'text-[var(--accent-primary-text)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  ].join(' ')}
                >
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-2 top-0 h-0.5 bg-[var(--border-active)]"
                    />
                  ) : null}
                  {tab.badge !== undefined ? (
                    <span
                      className={[
                        'absolute top-0.5 right-1 rounded-sm bg-[var(--accent-primary)] px-1 py-0.5 font-bold leading-none text-[var(--accent-primary-ink)]',
                        typeof tab.badge === 'string'
                          ? 'text-[9px] uppercase tracking-tight'
                          : 'font-mono-num text-[10px]',
                      ].join(' ')}
                    >
                      {tab.badge}
                    </span>
                  ) : null}
                  {tab.icon}
                  <span className="max-w-full truncate pb-0.5 text-[12px] leading-tight tracking-tight">
                    {tab.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
