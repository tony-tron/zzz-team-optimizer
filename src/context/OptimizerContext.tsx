import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type ReactNode,
} from 'react';
import type { AppNavTabId } from '@/components/layout';
import {
  CANONICAL_EVENTS,
  CANONICAL_ROTATIONS,
  getActiveLimitedEvents,
} from '@/data';
import { deepEqualValues } from '@/schema';
import {
  resolveRouteSeoMeta,
  type EndgameNavTab,
} from '@/seo/routeMeta';
import { useAuthSync, useMergedCharacters, useUserProfile } from '@/state';
import type {
  AbBalanceDiffRequest,
  AbBalanceDiffResult,
  AgentInvestment,
  Character,
  CharacterTierEntry,
  EffectBlock,
  EndgameTierListRequest,
  EndgameTierListResult,
  EndgameWhoToBuildRequest,
  EndgameWhoToBuildResult,
  EngineComputeStats,
  GeneralPullAdvisorRequest,
  GeneralPullAdvisorResult,
  SandboxTeamRequest,
  SandboxTeamResult,
  TierListParams,
  TierListResult,
} from '@/types';
import { createOptimizerClient, type OptimizerClient } from '@/worker';
import {
  areNavStatesEqual,
  buildNavUrlFromLocation,
  normalizeNavState,
  parseNavStateFromLocation,
  type AppNavHistoryState,
  type SettingsNavSection,
  type WhoToBuildNavMode,
} from './navigationHistory';

export interface OptimizerContextValue {
  client: OptimizerClient;
  ready: boolean;
  computing: boolean;
  engineRevision: number;
  stats: EngineComputeStats | null;
  error: string | null;
  universalEffects: EffectBlock[];
  setUniversalEffects: (effects: EffectBlock[]) => void;
  tierList: TierListResult | null;
  tierByCharacterId: ReadonlyMap<string, CharacterTierEntry>;
  activeTab: AppNavTabId;
  setActiveTab: (tab: AppNavTabId) => void;
  activeEndgameTab: EndgameNavTab;
  activeEventSlug: string | null;
  setActiveEndgameTab: (tab: EndgameNavTab, eventSlug?: string | null) => void;
  selectedCharacterId: string | null;
  openCharacterDetail: (characterId: string) => void;
  closeCharacterDetail: () => void;
  settingsSection: SettingsNavSection;
  setSettingsSection: (section: SettingsNavSection) => void;
  whoToBuildMode: WhoToBuildNavMode;
  setWhoToBuildMode: (mode: WhoToBuildNavMode) => void;
  pinnedTeamFilterCharIds: string[];
  jumpToTeamsWithCharacters: (characterIds: string[]) => void;
  computeEndgameTierList: (
    request: EndgameTierListRequest
  ) => Promise<EndgameTierListResult>;
  computeGeneralPullAdvisor: (
    request: GeneralPullAdvisorRequest
  ) => Promise<GeneralPullAdvisorResult>;
  computeEndgameWhoToBuild: (
    request: EndgameWhoToBuildRequest
  ) => Promise<EndgameWhoToBuildResult>;
  evaluateSandboxTeam: (
    request: SandboxTeamRequest
  ) => Promise<SandboxTeamResult>;
  runAbBalanceDiff: (
    request: AbBalanceDiffRequest
  ) => Promise<AbBalanceDiffResult>;
}

export interface OptimizerProviderProps {
  children: ReactNode;
  initialTab?: AppNavTabId;
  initialEndgameTab?: EndgameNavTab;
  initialWhoToBuildMode?: WhoToBuildNavMode;
  forceInThread?: boolean;
}

interface SyncedEngineSnapshot {
  client: OptimizerClient;
  charactersById: Map<string, Character>;
  builtIds: string[];
  universalEffects: EffectBlock[];
  investments: Record<string, AgentInvestment>;
  applyInvestments: boolean;
  metaStrengthThreshold: number;
  tierListParams: TierListParams | null;
}

const OptimizerContext = createContext<OptimizerContextValue | null>(null);

function areStringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sanitizeEventEndgameState(state: AppNavHistoryState): AppNavHistoryState {
  if (state.tab !== 'endgame' || state.endgameTab !== 'event') return state;
  const activeEvents = getActiveLimitedEvents();
  if (activeEvents.length === 0) {
    return { ...state, endgameTab: 'shiyu-defense', eventSlug: null };
  }
  if (state.eventSlug && activeEvents.some((e) => e.slug === state.eventSlug)) {
    return state;
  }
  return { ...state, eventSlug: activeEvents[0]!.slug };
}

function createInitialNavState(
  initialTab?: AppNavTabId,
  initialEndgameTab?: EndgameNavTab,
  initialWhoToBuildMode?: WhoToBuildNavMode
): AppNavHistoryState {
  if (initialTab || initialEndgameTab || initialWhoToBuildMode) {
    return sanitizeEventEndgameState(
      normalizeNavState(
        {
          tab: initialTab,
          ...(initialEndgameTab ? { endgameTab: initialEndgameTab } : {}),
          ...(initialWhoToBuildMode
            ? { whoToBuildMode: initialWhoToBuildMode }
            : {}),
        },
        initialTab ?? 'roster'
      )
    );
  }
  if (typeof window !== 'undefined') {
    return sanitizeEventEndgameState(
      parseNavStateFromLocation(
        window.location.pathname,
        window.location.search,
        'roster'
      )
    );
  }
  return normalizeNavState(null, 'roster');
}

function upsertHeadMeta(
  selector: string,
  createEl: () => HTMLElement,
  apply: (el: HTMLElement) => void
): void {
  const existing = document.head.querySelector(selector) as HTMLElement | null;
  const el = existing ?? createEl();
  apply(el);
  if (!existing) document.head.appendChild(el);
}

export function OptimizerProvider({
  children,
  initialTab,
  initialEndgameTab,
  initialWhoToBuildMode,
  forceInThread,
}: OptimizerProviderProps): JSX.Element {
  const { characters } = useMergedCharacters();
  const { builtIds, tierListParams, investments, applyInvestments } = useUserProfile();
  const authSync = useAuthSync();

  const [client, setClient] = useState<OptimizerClient>(() =>
    createOptimizerClient(
      forceInThread !== undefined ? { forceInThread } : undefined
    )
  );
  const clientDisposedRef = useRef<boolean>(false);
  const unmountedRef = useRef<boolean>(false);

  const [ready, setReady] = useState<boolean>(false);
  const [computing, setComputing] = useState<boolean>(true);
  const [engineRevision, setEngineRevision] = useState<number>(0);
  const [stats, setStats] = useState<EngineComputeStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [universalEffects, setUniversalEffectsState] = useState<EffectBlock[]>([]);
  const [tierList, setTierList] = useState<TierListResult | null>(null);

  const initialNavState = useMemo(
    () => createInitialNavState(initialTab, initialEndgameTab, initialWhoToBuildMode),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [activeTab, setActiveTabState] = useState<AppNavTabId>(initialNavState.tab);
  const [activeEndgameTab, setActiveEndgameTabState] = useState<EndgameNavTab>(
    initialNavState.endgameTab
  );
  const [activeEventSlug, setActiveEventSlugState] = useState<string | null>(
    initialNavState.eventSlug
  );
  const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(
    initialNavState.agentId
  );
  const [settingsSection, setSettingsSectionState] = useState<SettingsNavSection>(
    initialNavState.settingsSection
  );
  const [whoToBuildMode, setWhoToBuildModeState] = useState<WhoToBuildNavMode>(
    initialNavState.whoToBuildMode
  );
  const navStateRef = useRef<AppNavHistoryState>(initialNavState);
  const [pinnedTeamFilterCharIds, setPinnedTeamFilterCharIds] = useState<string[]>([]);

  const syncedRef = useRef<SyncedEngineSnapshot | null>(null);
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const generationRef = useRef<number>(0);
  const tierDirtyRef = useRef<boolean>(true);
  const emailLinkCheckedRef = useRef<boolean>(false);

  // Client lifecycle: handles React 19 StrictMode unmount/remount cleanly
  useEffect(() => {
    unmountedRef.current = false;
    if (clientDisposedRef.current) {
      clientDisposedRef.current = false;
      syncedRef.current = null;
      tierDirtyRef.current = true;
      setReady(false);
      setClient(
        createOptimizerClient(
          forceInThread !== undefined ? { forceInThread } : undefined
        )
      );
      return undefined;
    }

    return () => {
      unmountedRef.current = true;
      clientDisposedRef.current = true;
      syncedRef.current = null;
      client.dispose();
    };
  }, [client, forceInThread]);

  // Complete passwordless Email Link sign-in on mount if URL matches
  useEffect(() => {
    if (emailLinkCheckedRef.current || typeof window === 'undefined') return;
    try {
      if (authSync.isPendingEmailSignInLink()) {
        emailLinkCheckedRef.current = true;
        void authSync
          .completeEmailLinkSignIn(undefined, () =>
            window.prompt('Confirm your email address to complete sign-in:')
          )
          .catch((err) => {
            if (!unmountedRef.current) {
              setError(err instanceof Error ? err.message : String(err));
            }
          });
      }
    } catch {
      // Ignore auth initialization errors in test environments without browser auth
    }
  }, [authSync]);

  // Synchronize roster, builtIds, universalEffects, and tierListParams with OptimizerClient
  useEffect(() => {
    if (clientDisposedRef.current) return;

    const myGeneration = ++generationRef.current;
    const nextCharacters = characters;
    const nextBuiltIds = builtIds;
    const nextUniversalEffects = universalEffects;
    const nextTierListParams = tierListParams;
    const targetClient = client;

    setComputing(true);

    const runSync = async () => {
      if (unmountedRef.current || clientDisposedRef.current) return;

      try {
        const prev = syncedRef.current;
        let nextStats: EngineComputeStats | null = null;
        let engineMutated = false;
        let tierNeedsRecompute = tierDirtyRef.current;

        const nextCharMap = new Map<string, Character>(
          nextCharacters.map((c) => [c.id, c])
        );

        const needsFullInit =
          !prev ||
          prev.client !== targetClient ||
          prev.charactersById.size !== nextCharMap.size ||
          prev.metaStrengthThreshold !== nextTierListParams.metaStrengthThreshold ||
          nextCharacters.some((c) => !prev.charactersById.has(c.id));

        if (needsFullInit) {
          nextStats = await targetClient.initEngine(
            nextCharacters,
            nextBuiltIds,
            nextUniversalEffects,
            nextTierListParams.metaStrengthThreshold,
            {
              investments,
              applyInvestments,
            }
          );
          if (unmountedRef.current || clientDisposedRef.current) return;

          syncedRef.current = {
            client: targetClient,
            charactersById: nextCharMap,
            builtIds: [...nextBuiltIds],
            universalEffects: nextUniversalEffects,
            investments,
            applyInvestments,
            metaStrengthThreshold: nextTierListParams.metaStrengthThreshold,
            tierListParams: prev?.client === targetClient ? prev.tierListParams : null,
          };
          engineMutated = true;
          tierNeedsRecompute = true;
        } else {
          // Determine changed characters since last synced snapshot
          const changedChars: Character[] = [];
          for (const char of nextCharacters) {
            const prevChar = prev.charactersById.get(char.id);
            if (!prevChar || (prevChar !== char && !deepEqualValues(prevChar, char))) {
              changedChars.push(char);
            }
          }

          if (changedChars.length > 2) {
            nextStats = await targetClient.initEngine(
              nextCharacters,
              nextBuiltIds,
              nextUniversalEffects,
              nextTierListParams.metaStrengthThreshold,
              {
                investments,
                applyInvestments,
              }
            );
            if (unmountedRef.current || clientDisposedRef.current) return;

            syncedRef.current = {
              client: targetClient,
              charactersById: nextCharMap,
              builtIds: [...nextBuiltIds],
              universalEffects: nextUniversalEffects,
              investments,
              applyInvestments,
              metaStrengthThreshold: nextTierListParams.metaStrengthThreshold,
              tierListParams: prev.tierListParams,
            };
            engineMutated = true;
            tierNeedsRecompute = true;
          } else {
            // Incremental single/dual character update: C(N-1, 2)
            for (const char of changedChars) {
              nextStats = await targetClient.updateCharacter(char);
              if (unmountedRef.current || clientDisposedRef.current) return;
              prev.charactersById.set(char.id, char);
              engineMutated = true;
              tierNeedsRecompute = true;
            }

            if (!areStringArraysEqual(prev.builtIds, nextBuiltIds)) {
              await targetClient.setRosterMasks(nextBuiltIds);
              if (unmountedRef.current || clientDisposedRef.current) return;
              prev.builtIds = [...nextBuiltIds];
              engineMutated = true;
              tierNeedsRecompute = true;
            }

            if (
              prev.universalEffects !== nextUniversalEffects &&
              !deepEqualValues(prev.universalEffects, nextUniversalEffects)
            ) {
              nextStats = await targetClient.setUniversalEffects(nextUniversalEffects);
              if (unmountedRef.current || clientDisposedRef.current) return;
              prev.universalEffects = nextUniversalEffects;
              engineMutated = true;
              tierNeedsRecompute = true;
            }

            if (
              prev.applyInvestments !== applyInvestments ||
              (prev.investments !== investments &&
                !deepEqualValues(prev.investments, investments))
            ) {
              nextStats = await targetClient.setInvestments(
                investments,
                applyInvestments
              );
              if (unmountedRef.current || clientDisposedRef.current) return;
              prev.investments = investments;
              prev.applyInvestments = applyInvestments;
              engineMutated = true;
              tierNeedsRecompute = true;
            }
          }
        }

        const currentSnapshot = syncedRef.current;
        const tierParamsChanged =
          !currentSnapshot?.tierListParams ||
          (currentSnapshot.tierListParams !== nextTierListParams &&
            !deepEqualValues(currentSnapshot.tierListParams, nextTierListParams));

        if (tierParamsChanged) {
          tierNeedsRecompute = true;
        }

        tierDirtyRef.current = tierNeedsRecompute;

        if (nextStats !== null && !unmountedRef.current) {
          setStats(nextStats);
        }

        let tierComputed = false;
        // Skip redundant computeTierList if a newer sync generation is already queued
        if (tierNeedsRecompute && myGeneration === generationRef.current) {
          const nextTierList = await targetClient.computeTierList(nextTierListParams);
          if (unmountedRef.current || clientDisposedRef.current) return;

          if (syncedRef.current) {
            syncedRef.current.tierListParams = nextTierListParams;
          }
          tierDirtyRef.current = false;
          setTierList(nextTierList);
          tierComputed = true;
        }

        if ((engineMutated || tierComputed) && !unmountedRef.current) {
          setReady(true);
          setEngineRevision((rev) => rev + 1);
        }

        if (myGeneration === generationRef.current && !unmountedRef.current) {
          setError(null);
          setComputing(false);
        }
      } catch (err) {
        if (!unmountedRef.current && myGeneration === generationRef.current) {
          setError(err instanceof Error ? err.message : String(err));
          setComputing(false);
        }
      }
    };

    syncQueueRef.current = syncQueueRef.current.then(runSync, runSync);
  }, [client, characters, builtIds, universalEffects, tierListParams, investments, applyInvestments]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const initial = navStateRef.current;
    try {
      const targetUrl = initialTab
        ? undefined
        : buildNavUrlFromLocation(window.location.href, initial);
      window.history.replaceState({ zzzNav: initial }, '', targetUrl);
    } catch {
      // Ignore history API errors in restricted environments
    }

    const handlePopState = (event: PopStateEvent) => {
      const stateCandidate = (
        event.state as { zzzNav?: Partial<AppNavHistoryState> } | null
      )?.zzzNav;
      const next = sanitizeEventEndgameState(
        stateCandidate
          ? normalizeNavState(stateCandidate, initialTab ?? 'roster')
          : parseNavStateFromLocation(
              window.location.pathname,
              window.location.search,
              initialTab ?? 'roster'
            )
      );
      navStateRef.current = next;
      setActiveTabState(next.tab);
      setActiveEndgameTabState(next.endgameTab);
      setActiveEventSlugState(next.eventSlug);
      setSelectedCharacterId(next.agentId);
      setSettingsSectionState(next.settingsSection);
      setWhoToBuildModeState(next.whoToBuildMode);
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [initialTab]);

  // Keep document title, description, Open Graph, and canonical URL synced to active view
  useEffect(() => {
    if (typeof document === 'undefined' || !document.head) return;
    const meta = resolveRouteSeoMeta(
      {
        tab: activeTab,
        endgameTab: activeEndgameTab,
        eventSlug: activeEventSlug,
      },
      CANONICAL_ROTATIONS,
      CANONICAL_EVENTS
    );
    document.title = meta.title;
    upsertHeadMeta(
      'meta[name="description"]',
      () => {
        const m = document.createElement('meta');
        m.name = 'description';
        return m;
      },
      (el) => el.setAttribute('content', meta.description)
    );
    upsertHeadMeta(
      'meta[property="og:title"]',
      () => {
        const m = document.createElement('meta');
        m.setAttribute('property', 'og:title');
        return m;
      },
      (el) => el.setAttribute('content', meta.title)
    );
    upsertHeadMeta(
      'meta[property="og:description"]',
      () => {
        const m = document.createElement('meta');
        m.setAttribute('property', 'og:description');
        return m;
      },
      (el) => el.setAttribute('content', meta.description)
    );
    upsertHeadMeta(
      'meta[property="og:url"]',
      () => {
        const m = document.createElement('meta');
        m.setAttribute('property', 'og:url');
        return m;
      },
      (el) => el.setAttribute('content', meta.canonicalUrl)
    );
    upsertHeadMeta(
      'link[rel="canonical"]',
      () => {
        const l = document.createElement('link');
        l.rel = 'canonical';
        return l;
      },
      (el) => el.setAttribute('href', meta.canonicalUrl)
    );
  }, [activeTab, activeEndgameTab, activeEventSlug]);

  const commitNavigation = useCallback(
    (updater: (prev: AppNavHistoryState) => AppNavHistoryState) => {
      const next = sanitizeEventEndgameState(
        normalizeNavState(updater(navStateRef.current), 'roster')
      );
      if (areNavStatesEqual(navStateRef.current, next)) {
        return;
      }
      navStateRef.current = next;
      setActiveTabState(next.tab);
      setActiveEndgameTabState(next.endgameTab);
      setActiveEventSlugState(next.eventSlug);
      setSelectedCharacterId(next.agentId);
      setSettingsSectionState(next.settingsSection);
      setWhoToBuildModeState(next.whoToBuildMode);

      if (typeof window !== 'undefined' && window.history?.pushState) {
        try {
          window.history.pushState(
            { zzzNav: next },
            '',
            buildNavUrlFromLocation(window.location.href, next)
          );
        } catch {
          // Ignore pushState errors in restricted environments
        }
      }
    },
    []
  );

  const setActiveTab = useCallback(
    (tab: AppNavTabId) => {
      commitNavigation((prev) => ({
        ...prev,
        tab,
        agentId: null,
      }));
    },
    [commitNavigation]
  );

  const setActiveEndgameTab = useCallback(
    (endgameTab: EndgameNavTab, eventSlug?: string | null) => {
      commitNavigation((prev) => ({
        ...prev,
        tab: 'endgame',
        endgameTab,
        eventSlug:
          endgameTab === 'event'
            ? (eventSlug !== undefined ? eventSlug : prev.eventSlug)
            : null,
        agentId: null,
      }));
    },
    [commitNavigation]
  );

  const setSettingsSection = useCallback(
    (section: SettingsNavSection) => {
      commitNavigation((prev) => ({
        ...prev,
        tab: 'settings',
        agentId: null,
        settingsSection: section,
      }));
    },
    [commitNavigation]
  );

  const setWhoToBuildMode = useCallback(
    (mode: WhoToBuildNavMode) => {
      commitNavigation((prev) => ({
        ...prev,
        tab: 'who-to-build',
        agentId: null,
        whoToBuildMode: mode,
      }));
    },
    [commitNavigation]
  );

  const setUniversalEffects = useCallback((effects: EffectBlock[]) => {
    setUniversalEffectsState(effects);
  }, []);

  const openCharacterDetail = useCallback(
    (characterId: string) => {
      commitNavigation((prev) => ({
        ...prev,
        tab: 'roster',
        agentId: characterId,
      }));
    },
    [commitNavigation]
  );

  const closeCharacterDetail = useCallback(() => {
    commitNavigation((prev) => ({
      ...prev,
      agentId: null,
    }));
  }, [commitNavigation]);

  const jumpToTeamsWithCharacters = useCallback(
    (characterIds: string[]) => {
      const uniqueIds = Array.from(new Set(characterIds.filter(Boolean)));
      setPinnedTeamFilterCharIds(uniqueIds);
      commitNavigation((prev) => ({
        ...prev,
        tab: 'teams',
        agentId: null,
      }));
    },
    [commitNavigation]
  );

  const computeEndgameTierList = useCallback(
    (request: EndgameTierListRequest) => client.computeEndgameTierList(request),
    [client]
  );

  const computeGeneralPullAdvisor = useCallback(
    (request: GeneralPullAdvisorRequest) =>
      client.computeGeneralPullAdvisor(request),
    [client]
  );

  const computeEndgameWhoToBuild = useCallback(
    (request: EndgameWhoToBuildRequest) =>
      client.computeEndgameWhoToBuild(request),
    [client]
  );

  const evaluateSandboxTeam = useCallback(
    (request: SandboxTeamRequest) => client.evaluateSandboxTeam(request),
    [client]
  );

  const runAbBalanceDiff = useCallback(
    (request: AbBalanceDiffRequest) => client.runAbBalanceDiff(request),
    [client]
  );

  const tierByCharacterId = useMemo<ReadonlyMap<string, CharacterTierEntry>>(() => {
    if (!tierList) return new Map();
    return new Map(tierList.entries.map((entry) => [entry.characterId, entry]));
  }, [tierList]);

  const value = useMemo<OptimizerContextValue>(
    () => ({
      client,
      ready,
      computing,
      engineRevision,
      stats,
      error,
      universalEffects,
      setUniversalEffects,
      tierList,
      tierByCharacterId,
      activeTab,
      setActiveTab,
      activeEndgameTab,
      activeEventSlug,
      setActiveEndgameTab,
      selectedCharacterId,
      openCharacterDetail,
      closeCharacterDetail,
      settingsSection,
      setSettingsSection,
      whoToBuildMode,
      setWhoToBuildMode,
      pinnedTeamFilterCharIds,
      jumpToTeamsWithCharacters,
      computeEndgameTierList,
      computeGeneralPullAdvisor,
      computeEndgameWhoToBuild,
      evaluateSandboxTeam,
      runAbBalanceDiff,
    }),
    [
      client,
      ready,
      computing,
      engineRevision,
      stats,
      error,
      universalEffects,
      setUniversalEffects,
      tierList,
      tierByCharacterId,
      activeTab,
      setActiveTab,
      activeEndgameTab,
      activeEventSlug,
      setActiveEndgameTab,
      selectedCharacterId,
      openCharacterDetail,
      closeCharacterDetail,
      settingsSection,
      setSettingsSection,
      whoToBuildMode,
      setWhoToBuildMode,
      pinnedTeamFilterCharIds,
      jumpToTeamsWithCharacters,
      computeEndgameTierList,
      computeGeneralPullAdvisor,
      computeEndgameWhoToBuild,
      evaluateSandboxTeam,
      runAbBalanceDiff,
    ]
  );

  return (
    <OptimizerContext.Provider value={value}>{children}</OptimizerContext.Provider>
  );
}

export function useOptimizer(): OptimizerContextValue {
  const ctx = useContext(OptimizerContext);
  if (!ctx) {
    throw new Error('useOptimizer must be used within an OptimizerProvider.');
  }
  return ctx;
}
