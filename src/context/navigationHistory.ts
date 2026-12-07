import type { AppNavTabId } from '@/components/layout';

export type SettingsNavSection = 'general' | 'lab' | 'maintainer';
export type WhoToBuildNavMode = 'general' | 'endgame';

export interface AppNavHistoryState {
  tab: AppNavTabId;
  agentId: string | null;
  settingsSection: SettingsNavSection;
  whoToBuildMode: WhoToBuildNavMode;
}

const VALID_TABS: ReadonlySet<string> = new Set<AppNavTabId>([
  'roster',
  'teams',
  'endgame',
  'who-to-build',
  'tier-list',
  'settings',
]);

function normalizeTab(raw: unknown, fallback: AppNavTabId = 'roster'): AppNavTabId {
  return typeof raw === 'string' && VALID_TABS.has(raw)
    ? (raw as AppNavTabId)
    : fallback;
}

function normalizeSettingsSection(raw: unknown): SettingsNavSection {
  if (raw === 'lab') return 'lab';
  return raw === 'maintainer' ? 'maintainer' : 'general';
}

function normalizeWhoToBuildMode(raw: unknown): WhoToBuildNavMode {
  return raw === 'endgame' ? 'endgame' : 'general';
}

function normalizeAgentId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeNavState(
  raw: Partial<AppNavHistoryState> | null | undefined,
  fallbackTab: AppNavTabId = 'roster'
): AppNavHistoryState {
  const tab = normalizeTab(raw?.tab, fallbackTab);
  const agentId = tab === 'roster' ? normalizeAgentId(raw?.agentId) : null;
  const settingsSection = normalizeSettingsSection(raw?.settingsSection);
  const whoToBuildMode = normalizeWhoToBuildMode(raw?.whoToBuildMode);
  return {
    tab,
    agentId,
    settingsSection,
    whoToBuildMode,
  };
}

export function parseNavStateFromSearch(
  search: string,
  fallbackTab: AppNavTabId = 'roster'
): AppNavHistoryState {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const tab = normalizeTab(params.get('tab'), fallbackTab);
  const agentId = tab === 'roster' ? normalizeAgentId(params.get('agent')) : null;
  const settingsSection = normalizeSettingsSection(params.get('section'));
  const whoToBuildMode = normalizeWhoToBuildMode(params.get('wtb'));
  return {
    tab,
    agentId,
    settingsSection,
    whoToBuildMode,
  };
}

export function buildNavUrlFromLocation(
  currentHref: string,
  state: AppNavHistoryState
): string {
  const url = new URL(currentHref, 'https://zzz-team-optimizer.local');
  const params = url.searchParams;

  if (state.tab === 'roster' && !state.agentId) {
    params.delete('tab');
  } else {
    params.set('tab', state.tab);
  }

  if (state.tab === 'roster' && state.agentId) {
    params.set('agent', state.agentId);
  } else {
    params.delete('agent');
  }

  if (state.tab === 'settings' && state.settingsSection !== 'general') {
    params.set('section', state.settingsSection);
  } else {
    params.delete('section');
  }

  if (state.tab === 'who-to-build' && state.whoToBuildMode !== 'general') {
    params.set('wtb', state.whoToBuildMode);
  } else {
    params.delete('wtb');
  }

  const queryString = params.toString();
  return `${url.pathname}${queryString ? `?${queryString}` : ''}${url.hash}`;
}

export function areNavStatesEqual(
  a: AppNavHistoryState,
  b: AppNavHistoryState
): boolean {
  return (
    a.tab === b.tab &&
    a.agentId === b.agentId &&
    a.settingsSection === b.settingsSection &&
    a.whoToBuildMode === b.whoToBuildMode
  );
}
