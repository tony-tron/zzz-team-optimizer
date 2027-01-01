import type { AppNavTabId } from '@/components/layout';
import {
  getCanonicalPathForState,
  parseRouteFromPathname,
  type EndgameNavTab,
} from '@/seo/routeMeta';

export type { EndgameNavTab };
export type SettingsNavSection = 'general' | 'lab' | 'maintainer';
export type WhoToBuildNavMode = 'general' | 'endgame';

export interface AppNavHistoryState {
  tab: AppNavTabId;
  endgameTab: EndgameNavTab;
  eventSlug: string | null;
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

const VALID_ENDGAME_TABS: ReadonlySet<string> = new Set<EndgameNavTab>([
  'shiyu-defense',
  'deadly-assault',
  'threshold-simulation',
  'annihilation-simulacrum',
  'event',
  'custom',
]);

function normalizeTab(raw: unknown, fallback: AppNavTabId = 'roster'): AppNavTabId {
  return typeof raw === 'string' && VALID_TABS.has(raw)
    ? (raw as AppNavTabId)
    : fallback;
}

function normalizeEndgameTab(
  raw: unknown,
  fallback: EndgameNavTab = 'shiyu-defense'
): EndgameNavTab {
  return typeof raw === 'string' && VALID_ENDGAME_TABS.has(raw)
    ? (raw as EndgameNavTab)
    : fallback;
}

function normalizeEventSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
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
  const endgameTab = normalizeEndgameTab(raw?.endgameTab, 'shiyu-defense');
  const eventSlug =
    tab === 'endgame' && endgameTab === 'event'
      ? normalizeEventSlug(raw?.eventSlug)
      : null;
  const agentId = tab === 'roster' ? normalizeAgentId(raw?.agentId) : null;
  const settingsSection = normalizeSettingsSection(raw?.settingsSection);
  const whoToBuildMode = normalizeWhoToBuildMode(raw?.whoToBuildMode);
  return {
    tab,
    endgameTab,
    eventSlug,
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
  const endgameTab = normalizeEndgameTab(params.get('stage'), 'shiyu-defense');
  const eventSlug =
    tab === 'endgame' && endgameTab === 'event'
      ? normalizeEventSlug(params.get('event'))
      : null;
  const agentId = tab === 'roster' ? normalizeAgentId(params.get('agent')) : null;
  const settingsSection = normalizeSettingsSection(params.get('section'));
  const whoToBuildMode = normalizeWhoToBuildMode(params.get('wtb'));
  return {
    tab,
    endgameTab,
    eventSlug,
    agentId,
    settingsSection,
    whoToBuildMode,
  };
}

export function parseNavStateFromLocation(
  pathname: string,
  search: string,
  fallbackTab: AppNavTabId = 'roster'
): AppNavHistoryState {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  // Honor legacy ?tab=... query params first for full backwards compatibility.
  if (params.has('tab') || params.has('agent')) {
    return parseNavStateFromSearch(search, fallbackTab);
  }
  const pathMatch = parseRouteFromPathname(pathname);
  const tab = normalizeTab(pathMatch.tab, fallbackTab);
  const endgameTab = normalizeEndgameTab(
    pathMatch.endgameTab ?? params.get('stage'),
    'shiyu-defense'
  );
  const eventSlug =
    tab === 'endgame' && endgameTab === 'event'
      ? normalizeEventSlug(pathMatch.eventSlug ?? params.get('event'))
      : null;
  const settingsSection = normalizeSettingsSection(params.get('section'));
  const whoToBuildMode = normalizeWhoToBuildMode(params.get('wtb'));
  return {
    tab,
    endgameTab,
    eventSlug,
    agentId: null,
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

  // Always emit clean canonical pathnames and remove legacy tab/stage/event query params
  // while preserving unrelated params (e.g. Firebase Auth ?mode=signIn&oobCode=...).
  const canonicalPath = getCanonicalPathForState({
    tab: state.tab,
    endgameTab: state.endgameTab,
    eventSlug: state.eventSlug,
  });
  params.delete('tab');
  params.delete('stage');
  params.delete('event');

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
  return `${canonicalPath}${queryString ? `?${queryString}` : ''}${url.hash}`;
}

export function areNavStatesEqual(
  a: AppNavHistoryState,
  b: AppNavHistoryState
): boolean {
  return (
    a.tab === b.tab &&
    a.endgameTab === b.endgameTab &&
    a.eventSlug === b.eventSlug &&
    a.agentId === b.agentId &&
    a.settingsSection === b.settingsSection &&
    a.whoToBuildMode === b.whoToBuildMode
  );
}
