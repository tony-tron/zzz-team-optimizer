import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import {
  APP_NAV_TABS,
  AppShell,
  useFormFactor,
  type AppNavTabId,
  type AppNavTabItem,
} from '@/components/layout';
import {
  Button,
  WhatsNewModal,
  countUnreadChangelogEntries,
} from '@/components/ui';
import { TabActiveProvider, useOptimizer } from '@/context';
import { CANONICAL_CHANGELOG, LATEST_DATA_VERSION } from '@/data';
import { EndgameView } from '@/features/endgame';
import { RosterView } from '@/features/roster';
import { AuthModal, SettingsView } from '@/features/settings';
import { TeamsExplorerView } from '@/features/teams';
import { TierListView } from '@/features/tier-list';
import { WhoToBuildView } from '@/features/who-to-build';
import { WarningIcon } from '@/icons';
import { useAuthSync, useMergedCharacters, useUserProfile } from '@/state';

export function App(): JSX.Element {
  const { profile, theme, setTheme, markChangelogSeen } = useUserProfile();
  const { conflictCount } = useMergedCharacters();
  const { user, isGuest, syncStatus } = useAuthSync();
  const {
    activeTab,
    setActiveTab,
    openCharacterDetail,
    error,
    stats,
    computing,
  } = useOptimizer();

  const [visitedTabs, setVisitedTabs] = useState<ReadonlySet<AppNavTabId>>(
    () => new Set([activeTab])
  );

  useEffect(() => {
    setVisitedTabs((prev) => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);
  const { isPhone } = useFormFactor();

  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState<boolean>(false);

  const tabs = useMemo<readonly AppNavTabItem[]>(
    () =>
      APP_NAV_TABS.map((tab) => {
        if ((tab.id === 'roster' || tab.id === 'settings') && conflictCount > 0) {
          return { ...tab, badge: conflictCount };
        }
        return tab;
      }),
    [conflictCount]
  );

  const whatsNewCount = useMemo(
    () =>
      countUnreadChangelogEntries(
        CANONICAL_CHANGELOG,
        profile.lastSeenChangelogVersion
      ),
    [profile.lastSeenChangelogVersion]
  );

  const handleCloseWhatsNew = useCallback(() => {
    setWhatsNewOpen(false);
    markChangelogSeen(LATEST_DATA_VERSION);
  }, [markChangelogSeen]);

  const accountLabel = isGuest
    ? 'Sign In'
    : user?.displayName?.trim().split(/\s+/)[0] ||
      user?.email?.split('@')[0] ||
      user?.phoneNumber ||
      'Account';

  const headerActions = (
    <Button
      variant={isGuest ? 'primary' : 'outline'}
      size="sm"
      onClick={() => setAuthModalOpen(true)}
      aria-label={isGuest ? 'Sign in for cloud sync' : `Account (${accountLabel})`}
      title={isGuest ? 'Sign in with Google, Email Link, or Phone' : 'Manage Cloud Account'}
      className={
        isPhone
          ? 'max-w-[84px] truncate px-2 text-xs'
          : 'max-w-[140px] truncate'
      }
    >
      <span className="truncate">{accountLabel}</span>
    </Button>
  );

  const subtitle = computing
    ? 'Syncing Web Worker optimizer engine...'
    : stats
      ? `${stats.validTeamsCount.toLocaleString()} valid teams · Data v${LATEST_DATA_VERSION}`
      : `Data v${LATEST_DATA_VERSION}`;

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onTabChange={setActiveTab}
        tabs={tabs}
        title="ZZZ Team Optimizer"
        subtitle={subtitle}
        dataVersion={LATEST_DATA_VERSION}
        theme={theme}
        onThemeChange={setTheme}
        syncState={syncStatus}
        whatsNewCount={whatsNewCount}
        onOpenWhatsNew={() => setWhatsNewOpen(true)}
        headerActions={headerActions}
        footer={
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                ZZZ Team Composition Optimizer · Canonical Data v{LATEST_DATA_VERSION}
                {stats
                  ? ` · ${stats.validTeamsCount.toLocaleString()} / ${stats.totalCombinations.toLocaleString()} squads`
                  : ''}
              </span>
              <span className="font-mono-num text-[var(--text-muted)]">
                Client-side Web Worker · Zero eval
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Unofficial fan tool · Zenless Zone Zero icons &amp; trademarks © COGNOSPHERE PTE. LTD.
            </div>
          </div>
        }
      >
        {error ? (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-sm border border-[color-mix(in_srgb,var(--status-danger)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] px-3.5 py-2.5 text-xs text-[var(--status-danger)]"
          >
            <WarningIcon size={16} className="mt-0.5 shrink-0" />
            <div>
              <span className="font-semibold">Optimizer Engine Error: </span>
              <span>{error}</span>
            </div>
          </div>
        ) : null}

        {visitedTabs.has('roster') ? (
          <div
            className={activeTab === 'roster' ? undefined : 'hidden'}
            aria-hidden={activeTab !== 'roster'}
          >
            <TabActiveProvider active={activeTab === 'roster'}>
              <RosterView />
            </TabActiveProvider>
          </div>
        ) : null}
        {visitedTabs.has('teams') ? (
          <div
            className={activeTab === 'teams' ? undefined : 'hidden'}
            aria-hidden={activeTab !== 'teams'}
          >
            <TabActiveProvider active={activeTab === 'teams'}>
              <TeamsExplorerView />
            </TabActiveProvider>
          </div>
        ) : null}
        {visitedTabs.has('endgame') ? (
          <div
            className={activeTab === 'endgame' ? undefined : 'hidden'}
            aria-hidden={activeTab !== 'endgame'}
          >
            <TabActiveProvider active={activeTab === 'endgame'}>
              <EndgameView />
            </TabActiveProvider>
          </div>
        ) : null}
        {visitedTabs.has('who-to-build') ? (
          <div
            className={activeTab === 'who-to-build' ? undefined : 'hidden'}
            aria-hidden={activeTab !== 'who-to-build'}
          >
            <TabActiveProvider active={activeTab === 'who-to-build'}>
              <WhoToBuildView />
            </TabActiveProvider>
          </div>
        ) : null}
        {visitedTabs.has('tier-list') ? (
          <div
            className={activeTab === 'tier-list' ? undefined : 'hidden'}
            aria-hidden={activeTab !== 'tier-list'}
          >
            <TabActiveProvider active={activeTab === 'tier-list'}>
              <TierListView />
            </TabActiveProvider>
          </div>
        ) : null}
        {visitedTabs.has('settings') ? (
          <div
            className={activeTab === 'settings' ? undefined : 'hidden'}
            aria-hidden={activeTab !== 'settings'}
          >
            <TabActiveProvider active={activeTab === 'settings'}>
              <SettingsView
                onOpenAuthModal={() => setAuthModalOpen(true)}
                onOpenWhatsNew={() => setWhatsNewOpen(true)}
              />
            </TabActiveProvider>
          </div>
        ) : null}
      </AppShell>

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
      />

      <WhatsNewModal
        isOpen={whatsNewOpen}
        onClose={handleCloseWhatsNew}
        catalog={CANONICAL_CHANGELOG}
        lastSeenVersion={profile.lastSeenChangelogVersion}
        onMarkAllRead={(version) => markChangelogSeen(version)}
        onSelectCharacter={(characterId) => {
          handleCloseWhatsNew();
          openCharacterDetail(characterId);
        }}
      />
    </>
  );
}
