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
import { deepEqualValues } from '@/schema';
import { useAuthSync, useMergedCharacters, useUserProfile } from '@/state';
import type {
  AbBalanceDiffRequest,
  AbBalanceDiffResult,
  AgentInvestment,
  Character,
  CharacterTierEntry,
  EffectBlock,
  EndgameWhoToBuildRequest,
  EndgameWhoToBuildResult,
  EngineComputeStats,
  SandboxTeamRequest,
  SandboxTeamResult,
  TierListParams,
  TierListResult,
} from '@/types';
import { createOptimizerClient, type OptimizerClient } from '@/worker';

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
  selectedCharacterId: string | null;
  openCharacterDetail: (characterId: string) => void;
  closeCharacterDetail: () => void;
  pinnedTeamFilterCharIds: string[];
  jumpToTeamsWithCharacters: (characterIds: string[]) => void;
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

export function OptimizerProvider({
  children,
  initialTab = 'roster',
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

  const [activeTab, setActiveTab] = useState<AppNavTabId>(initialTab);
  const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(null);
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

  const setUniversalEffects = useCallback((effects: EffectBlock[]) => {
    setUniversalEffectsState(effects);
  }, []);

  const openCharacterDetail = useCallback((characterId: string) => {
    setSelectedCharacterId(characterId);
    setActiveTab('roster');
  }, []);

  const closeCharacterDetail = useCallback(() => {
    setSelectedCharacterId(null);
  }, []);

  const jumpToTeamsWithCharacters = useCallback((characterIds: string[]) => {
    const uniqueIds = Array.from(new Set(characterIds.filter(Boolean)));
    setPinnedTeamFilterCharIds(uniqueIds);
    setActiveTab('teams');
  }, []);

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
      selectedCharacterId,
      openCharacterDetail,
      closeCharacterDetail,
      pinnedTeamFilterCharIds,
      jumpToTeamsWithCharacters,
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
      selectedCharacterId,
      openCharacterDetail,
      closeCharacterDetail,
      pinnedTeamFilterCharIds,
      jumpToTeamsWithCharacters,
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
