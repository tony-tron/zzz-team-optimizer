import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  ApplicationVerifier,
  ConfirmationResult,
  RecaptchaVerifier,
  User,
  UserCredential,
} from 'firebase/auth';
import {
  CANONICAL_CHARACTERS,
  CHARACTERS_BY_ID,
  DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
  DEFAULT_TIER_LIST_PARAMS,
  LATEST_DATA_VERSION,
} from '@/data';
import {
  clampWEnginePhase,
  defaultInvestmentForCharacter,
  defaultInvestmentForRank,
  resolveWEnginePhase,
} from '@/engine';
import {
  acceptUpstreamBase,
  applyCharacterOverrides,
  cloneValue,
  computeValueDiff,
  createDefaultUserProfile,
  deepEqualValues,
  exportMergedCanonicalCharactersJson,
  exportOverridesOnlyJson,
  exportUserProfileJson,
  getCharacterFieldValue,
  importUserProfileJson,
  keepUserOverride,
  migrateUserProfile,
  resetAllCharacterOverrides,
  resetCharacterOverrides,
  setCharacterFieldOverride,
  type ValueDiffResult,
} from '@/schema';
import {
  completeEmailLinkSignIn as authCompleteEmailLinkSignIn,
  completeGoogleRedirectSignIn,
  createRecaptchaVerifier as authCreateRecaptchaVerifier,
  isEmailSignInLink as authIsEmailSignInLink,
  sendEmailSignInLink as authSendEmailSignInLink,
  sendPhoneOtp as authSendPhoneOtp,
  confirmPhoneOtp as authConfirmPhoneOtp,
  signInWithGoogle as authSignInWithGoogle,
  signOutUser as authSignOutUser,
  subscribeToAuthState,
  type GoogleSignInOptions,
} from '@/services/auth';
import {
  MAX_FIRESTORE_PROFILE_BYTES,
  createFirestoreSyncController,
  getProfileUtf8ByteSize,
  type FirestoreSyncController,
  type SyncStatus,
} from '@/services/firestoreSync';
import type {
  AccountBenchmarkConfig,
  AgentInvestment,
  MindscapeLevel,
  PotentialLevel,
  Character,
  EndgamePreset,
  OverrideConflict,
  OverrideEntry,
  RosterSortPreference,
  ThemePreference,
  TierListParams,
  UserProfile,
} from '@/types';

export const USER_PROFILE_STORAGE_KEY = 'zzz_user_profile_v1';

export const DEFAULT_ROSTER_SORT: RosterSortPreference = {
  by: 'releaseDate',
  direction: 'desc',
};

export interface ProfileFieldsRestorePatch {
  builtIds?: readonly string[];
  investments?: Record<string, AgentInvestment> | undefined;
  overrides?: UserProfile['overrides'];
  tierListParams?: OverrideEntry<TierListParams> | TierListParams | undefined;
  accountBenchmark?: OverrideEntry<AccountBenchmarkConfig> | AccountBenchmarkConfig | undefined;
  applyInvestments?: boolean | undefined;
}

function isOverrideEntryValue<T>(
  value: OverrideEntry<T> | T
): value is OverrideEntry<T> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'value' in value &&
    'baseAtEdit' in value &&
    'editedAt' in value
  );
}

export function applyProfileFieldsRestorePatch(
  prev: UserProfile,
  patch: ProfileFieldsRestorePatch,
  now: string = new Date().toISOString()
): UserProfile {
  const next: UserProfile = {
    ...prev,
    updatedAt: now,
  };

  if ('builtIds' in patch && patch.builtIds !== undefined) {
    next.builtIds = Array.from(new Set(patch.builtIds));
  }

  if ('investments' in patch) {
    const clonedInv = patch.investments ? cloneValue(patch.investments) : undefined;
    if (!clonedInv || Object.keys(clonedInv).length === 0) {
      delete next.investments;
    } else {
      next.investments = clonedInv;
    }
  }

  if ('overrides' in patch && patch.overrides !== undefined) {
    next.overrides = cloneValue(patch.overrides);
  }

  if ('tierListParams' in patch) {
    const nextOverrides: UserProfile['overrides'] = {
      characters: cloneValue(next.overrides.characters),
      ...(next.overrides.tierListParams
        ? { tierListParams: cloneValue(next.overrides.tierListParams) }
        : {}),
      ...(next.overrides.accountBenchmark
        ? { accountBenchmark: cloneValue(next.overrides.accountBenchmark) }
        : {}),
    };
    const raw = patch.tierListParams;
    if (raw === undefined) {
      delete nextOverrides.tierListParams;
    } else if (isOverrideEntryValue<TierListParams>(raw)) {
      nextOverrides.tierListParams = cloneValue(raw);
    } else if (deepEqualValues(raw, DEFAULT_TIER_LIST_PARAMS)) {
      delete nextOverrides.tierListParams;
    } else {
      nextOverrides.tierListParams = {
        value: cloneValue(raw),
        baseAtEdit: cloneValue(DEFAULT_TIER_LIST_PARAMS),
        editedAt: now,
      };
    }
    next.overrides = nextOverrides;
  }

  if ('accountBenchmark' in patch) {
    const nextOverrides: UserProfile['overrides'] = {
      characters: cloneValue(next.overrides.characters),
      ...(next.overrides.tierListParams
        ? { tierListParams: cloneValue(next.overrides.tierListParams) }
        : {}),
      ...(next.overrides.accountBenchmark
        ? { accountBenchmark: cloneValue(next.overrides.accountBenchmark) }
        : {}),
    };
    const raw = patch.accountBenchmark;
    if (raw === undefined) {
      delete nextOverrides.accountBenchmark;
    } else if (isOverrideEntryValue<AccountBenchmarkConfig>(raw)) {
      nextOverrides.accountBenchmark = cloneValue(raw);
    } else if (deepEqualValues(raw, DEFAULT_ACCOUNT_BENCHMARK_CONFIG)) {
      delete nextOverrides.accountBenchmark;
    } else {
      nextOverrides.accountBenchmark = {
        value: cloneValue(raw),
        baseAtEdit: cloneValue(DEFAULT_ACCOUNT_BENCHMARK_CONFIG),
        editedAt: now,
      };
    }
    next.overrides = nextOverrides;
  }

  if ('applyInvestments' in patch) {
    if (patch.applyInvestments === undefined || patch.applyInvestments === true) {
      delete next.applyInvestments;
    } else {
      next.applyInvestments = false;
    }
  }

  return next;
}

export interface UserProfileContextValue {
  profile: UserProfile;
  migrationWarnings: string[];
  theme: ThemePreference;
  resolvedTheme: 'dark' | 'light';
  setTheme: (theme: ThemePreference) => void;
  rosterSort: RosterSortPreference;
  setRosterSort: (sort: RosterSortPreference) => void;
  investments: Record<string, AgentInvestment>;
  applyInvestments: boolean;
  setAgentInvestment: (characterId: string, patch: Partial<AgentInvestment>) => void;
  resetAgentInvestment: (characterId: string) => void;
  resetAllInvestments: () => void;
  setApplyInvestments: (enabled: boolean) => void;
  builtIds: string[];
  builtIdSet: ReadonlySet<string>;
  isBuilt: (characterId: string) => boolean;
  toggleBuilt: (characterId: string) => void;
  setBuiltIds: (builtIds: string[]) => void;
  setCharacterOverride: (characterId: string, fieldPath: string, value: unknown) => void;
  resetCharacterOverrides: (characterId: string) => void;
  resetFieldOverride: (characterId: string, fieldPath: string) => void;
  resetAllCharacterOverrides: () => void;
  keepOverrideConflict: (characterId: string, fieldPath: string) => void;
  acceptUpstreamConflict: (characterId: string, fieldPath: string) => void;
  tierListParams: TierListParams;
  isTierListParamsCustomized: boolean;
  setTierListParams: (params: TierListParams) => void;
  resetTierListParams: () => void;
  accountBenchmark: AccountBenchmarkConfig;
  isAccountBenchmarkCustomized: boolean;
  setAccountBenchmark: (config: AccountBenchmarkConfig) => void;
  resetAccountBenchmark: () => void;
  customEndgamePresets: EndgamePreset[];
  upsertCustomEndgamePreset: (preset: EndgamePreset) => void;
  deleteCustomEndgamePreset: (presetId: string) => void;
  markChangelogSeen: (version?: string) => void;
  hasUnreadChangelog: boolean;
  restoreProfileFields: (patch: ProfileFieldsRestorePatch) => void;
  replaceProfile: (next: UserProfile) => void;
  importProfileFromJson: (jsonText: string) => { warnings: string[]; error?: string };
  exportProfileAsJson: () => string;
  exportOverridesAsJson: () => string;
  exportMergedCharactersAsJson: () => string;
}

export interface MergedCharactersContextValue {
  characters: Character[];
  charactersById: ReadonlyMap<string, Character>;
  customizedFieldsByChar: Record<string, string[]>;
  conflictsByChar: Record<string, OverrideConflict[]>;
  allConflicts: OverrideConflict[];
  conflictCount: number;
  getValueDiff: (conflict: OverrideConflict) => ValueDiffResult;
}

export interface AuthSyncContextValue {
  user: User | null;
  isGuest: boolean;
  authLoading: boolean;
  syncStatus: SyncStatus;
  syncError: string | null;
  lastSyncedAt: string | null;
  profileByteSize: number;
  maxProfileByteSize: number;
  signInWithGoogle: (options?: GoogleSignInOptions) => Promise<UserCredential | null>;
  sendEmailSignInLink: (email: string) => Promise<void>;
  isPendingEmailSignInLink: (url?: string) => boolean;
  completeEmailLinkSignIn: (
    url?: string,
    getFallbackEmail?: () => string | null | Promise<string | null>
  ) => Promise<UserCredential | null>;
  createRecaptchaVerifier: (
    containerOrId: HTMLElement | string,
    options?: { size?: 'invisible' | 'normal' | 'compact' }
  ) => RecaptchaVerifier;
  sendPhoneOtp: (
    phoneNumber: string,
    verifier: ApplicationVerifier
  ) => Promise<ConfirmationResult>;
  confirmPhoneOtp: (
    confirmationResult: ConfirmationResult,
    verificationCode: string
  ) => Promise<UserCredential>;
  signOut: () => Promise<void>;
  flushSync: () => Promise<void>;
}

const UserProfileContext = createContext<UserProfileContextValue | null>(null);
const MergedCharactersContext = createContext<MergedCharactersContextValue | null>(null);
const AuthSyncContext = createContext<AuthSyncContextValue | null>(null);

export function resolveThemePreference(
  preference: ThemePreference,
  systemPrefersLight?: boolean
): 'dark' | 'light' {
  if (preference !== 'system') return preference;
  if (systemPrefersLight !== undefined) {
    return systemPrefersLight ? 'light' : 'dark';
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function buildFreshGuestSeedInvestments(): Record<string, AgentInvestment> {
  const initialInvestments: Record<string, AgentInvestment> = {};
  for (const char of CANONICAL_CHARACTERS) {
    const charBase = defaultInvestmentForCharacter(char);
    const needsMWZero =
      charBase.mindscape !== 0 ||
      charBase.wEnginePhase !== 0 ||
      charBase.hasSigWEngine;
    const needsPZero =
      charBase.potential !== undefined && charBase.potential !== 0;
    if (!needsMWZero && !needsPZero) continue;

    initialInvestments[char.id] = {
      ...(needsMWZero
        ? {
            mindscape: 0,
            wEnginePhase: 0,
            hasSigWEngine: false,
          }
        : {}),
      ...(needsPZero ? { potential: 0 } : {}),
    };
  }
  return initialInvestments;
}

export function createFreshGuestUserProfile(
  now: string = new Date().toISOString()
): UserProfile {
  const base = createDefaultUserProfile(now);
  const initialInvestments = buildFreshGuestSeedInvestments();
  if (Object.keys(initialInvestments).length === 0) {
    return base;
  }
  return {
    ...base,
    investments: initialInvestments,
  };
}

function loadInitialProfile(
  storageKey: string,
  initialProfile?: UserProfile
): { profile: UserProfile; warnings: string[]; isPristineGuest: boolean } {
  if (initialProfile) {
    return { ...migrateUserProfile(initialProfile), isPristineGuest: false };
  }
  const storage = getSafeStorage();
  if (!storage) {
    return {
      profile: createFreshGuestUserProfile(),
      warnings: [],
      isPristineGuest: true,
    };
  }
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) {
      return {
        profile: createFreshGuestUserProfile(),
        warnings: [],
        isPristineGuest: true,
      };
    }
    const parsed = JSON.parse(raw) as unknown;
    return { ...migrateUserProfile(parsed), isPristineGuest: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      profile: createFreshGuestUserProfile(),
      warnings: [`Failed to parse stored local profile (${msg}); initialized clean defaults.`],
      isPristineGuest: true,
    };
  }
}

function saveLocalProfile(storageKey: string, profile: UserProfile): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(storageKey, JSON.stringify(profile));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export interface UserProfileProviderProps {
  children: ReactNode;
  storageKey?: string;
  initialProfile?: UserProfile;
  enableFirebaseSync?: boolean;
}

export function UserProfileProvider({
  children,
  storageKey = USER_PROFILE_STORAGE_KEY,
  initialProfile,
  enableFirebaseSync = typeof window !== 'undefined',
}: UserProfileProviderProps) {
  const initialState = useMemo(
    () => loadInitialProfile(storageKey, initialProfile),
    // Run only on mount for initial hydration
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [profile, setProfile] = useState<UserProfile>(initialState.profile);
  const [migrationWarnings, setMigrationWarnings] = useState<string[]>(
    initialState.warnings
  );
  const [systemPrefersLight, setSystemPrefersLight] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: light)').matches;
    }
    return false;
  });

  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(enableFirebaseSync);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('guest');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const profileRef = useRef<UserProfile>(profile);
  profileRef.current = profile;
  const isPristineGuestRef = useRef<boolean>(initialState.isPristineGuest);

  const syncControllerRef = useRef<FirestoreSyncController | null>(null);

  const resolvedTheme = useMemo(
    () => resolveThemePreference(profile.theme, systemPrefersLight),
    [profile.theme, systemPrefersLight]
  );

  // Sync `data-theme` DOM attribute and listen to OS `prefers-color-scheme`
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', resolvedTheme);
    }
  }, [resolvedTheme]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: light)');
    setSystemPrefersLight(media.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      setSystemPrefersLight(event.matches);
    };

    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', handleChange);
      return () => media.removeEventListener('change', handleChange);
    }
    media.addListener(handleChange);
    return () => media.removeListener(handleChange);
  }, []);

  // Persist locally immediately on initial hydration if needed & on every update
  const updateLocalProfile = useCallback(
    (updater: (prev: UserProfile) => UserProfile, shouldSyncToCloud = true) => {
      setProfile((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        isPristineGuestRef.current = false;
        profileRef.current = next;
        saveLocalProfile(storageKey, next);
        if (shouldSyncToCloud) {
          syncControllerRef.current?.scheduleWrite(next);
        }
        return next;
      });
    },
    [storageKey]
  );

  // Firebase Auth listener + 1-doc Firestore sync controller lifecycle
  useEffect(() => {
    if (!enableFirebaseSync) {
      setAuthLoading(false);
      setSyncStatus('guest');
      return;
    }

    let unmounted = false;
    let redirectError: string | null = null;

    void completeGoogleRedirectSignIn()
      .then((cred) => {
        if (!unmounted && cred?.user) {
          redirectError = null;
          setSyncError(null);
        }
      })
      .catch((err) => {
        if (!unmounted) {
          const message = err instanceof Error ? err.message : String(err);
          redirectError = message;
          setSyncError(message);
        }
      });

    const unsubscribeAuth = subscribeToAuthState((nextUser) => {
      if (unmounted) return;
      setUser(nextUser);
      setAuthLoading(false);

      syncControllerRef.current?.dispose();
      syncControllerRef.current = null;

      if (!nextUser) {
        setSyncStatus(redirectError ? 'error' : 'guest');
        setSyncError(redirectError);
        return;
      }

      redirectError = null;

      const controller = createFirestoreSyncController(
        nextUser.uid,
        {
          getLocalProfile: () => profileRef.current,
          isPristineGuest: () => isPristineGuestRef.current,
          onProfileSyncedFromCloud: (cloudProfile, warnings) => {
            if (unmounted) return;
            isPristineGuestRef.current = false;
            profileRef.current = cloudProfile;
            saveLocalProfile(storageKey, cloudProfile);
            setProfile(cloudProfile);
            if (warnings.length > 0) {
              setMigrationWarnings((prev) => [...prev, ...warnings]);
            }
          },
          onStatusChange: (status, error, syncedAt) => {
            if (unmounted) return;
            setSyncStatus(status);
            setSyncError(error);
            if (syncedAt) setLastSyncedAt(syncedAt);
          },
        },
        {
          freshGuestSeedInvestments: buildFreshGuestSeedInvestments(),
        }
      );

      syncControllerRef.current = controller;
      void controller.start();
    });

    const handleOnline = () => {
      if (syncControllerRef.current) {
        void syncControllerRef.current.flush();
      }
    };
    const handleOffline = () => {
      if (syncControllerRef.current) {
        setSyncStatus('offline');
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    return () => {
      unmounted = true;
      unsubscribeAuth();
      syncControllerRef.current?.dispose();
      syncControllerRef.current = null;
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
    };
  }, [enableFirebaseSync, storageKey]);

  // Actions
  const setTheme = useCallback(
    (theme: ThemePreference) => {
      updateLocalProfile((prev) => {
        if (prev.theme === theme) return prev;
        return { ...prev, theme, updatedAt: new Date().toISOString() };
      });
    },
    [updateLocalProfile]
  );

  const rosterSort = useMemo<RosterSortPreference>(
    () => profile.rosterSort ?? DEFAULT_ROSTER_SORT,
    [profile.rosterSort]
  );

  const setAgentInvestment = useCallback(
    (characterId: string, patch: Partial<AgentInvestment>) => {
      updateLocalProfile((prev) => {
        const canonical = CHARACTERS_BY_ID.get(characterId);
        const baseline = canonical
          ? defaultInvestmentForCharacter(canonical)
          : defaultInvestmentForRank('S');
        const currentMap = prev.investments ?? {};
        const current = currentMap[characterId] ?? {};
        const nextMindscape = (patch.mindscape ??
          current.mindscape ??
          baseline.mindscape) as MindscapeLevel;
        const nextWEnginePhase =
          patch.wEnginePhase !== undefined
            ? clampWEnginePhase(patch.wEnginePhase, baseline.wEnginePhase)
            : patch.hasSigWEngine !== undefined
              ? patch.hasSigWEngine
                ? baseline.wEnginePhase >= 1
                  ? baseline.wEnginePhase
                  : 1
                : 0
              : resolveWEnginePhase(current, baseline.wEnginePhase);
        const nextSig = nextWEnginePhase >= 1;
        const baselinePotential = baseline.potential ?? 6;
        const rawNextPotential =
          patch.potential !== undefined
            ? patch.potential
            : current.potential !== undefined
              ? current.potential
              : baseline.potential;
        const nextPotential =
          rawNextPotential !== undefined
            ? (Math.max(0, Math.min(6, Math.round(rawNextPotential))) as PotentialLevel)
            : undefined;
        const potentialMatchesBaseline =
          nextPotential === undefined || nextPotential === baselinePotential;

        const nextMap = { ...currentMap };
        if (
          nextMindscape === baseline.mindscape &&
          nextWEnginePhase === baseline.wEnginePhase &&
          potentialMatchesBaseline
        ) {
          delete nextMap[characterId];
        } else {
          nextMap[characterId] = {
            ...(nextMindscape !== baseline.mindscape
              ? { mindscape: nextMindscape }
              : {}),
            ...(nextWEnginePhase !== baseline.wEnginePhase
              ? { wEnginePhase: nextWEnginePhase, hasSigWEngine: nextSig }
              : {}),
            ...(!potentialMatchesBaseline && nextPotential !== undefined
              ? { potential: nextPotential }
              : {}),
          };
        }

        const nextProfile: UserProfile = {
          ...prev,
          updatedAt: new Date().toISOString(),
        };
        if (Object.keys(nextMap).length === 0) {
          delete nextProfile.investments;
        } else {
          nextProfile.investments = nextMap;
        }
        return nextProfile;
      });
    },
    [updateLocalProfile]
  );

  const resetAgentInvestment = useCallback(
    (characterId: string) => {
      updateLocalProfile((prev) => {
        if (!prev.investments || !(characterId in prev.investments)) return prev;
        const nextMap = { ...prev.investments };
        delete nextMap[characterId];
        const nextProfile: UserProfile = {
          ...prev,
          updatedAt: new Date().toISOString(),
        };
        if (Object.keys(nextMap).length === 0) {
          delete nextProfile.investments;
        } else {
          nextProfile.investments = nextMap;
        }
        return nextProfile;
      });
    },
    [updateLocalProfile]
  );

  const resetAllInvestments = useCallback(() => {
    updateLocalProfile((prev) => {
      if (!prev.investments) return prev;
      const nextProfile: UserProfile = {
        ...prev,
        updatedAt: new Date().toISOString(),
      };
      delete nextProfile.investments;
      return nextProfile;
    });
  }, [updateLocalProfile]);

  const setApplyInvestments = useCallback(
    (enabled: boolean) => {
      updateLocalProfile((prev) => {
        if ((prev.applyInvestments ?? true) === enabled) return prev;
        const nextProfile: UserProfile = {
          ...prev,
          updatedAt: new Date().toISOString(),
        };
        if (enabled) {
          delete nextProfile.applyInvestments;
        } else {
          nextProfile.applyInvestments = false;
        }
        return nextProfile;
      });
    },
    [updateLocalProfile]
  );

  const setRosterSort = useCallback(
    (nextSort: RosterSortPreference) => {
      updateLocalProfile((prev) => {
        const current = prev.rosterSort ?? DEFAULT_ROSTER_SORT;
        if (current.by === nextSort.by && current.direction === nextSort.direction) {
          return prev;
        }
        return {
          ...prev,
          rosterSort: nextSort,
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [updateLocalProfile]
  );

  const builtIdSet = useMemo<ReadonlySet<string>>(
    () => new Set(profile.builtIds),
    [profile.builtIds]
  );

  const isBuilt = useCallback(
    (characterId: string) => builtIdSet.has(characterId),
    [builtIdSet]
  );

  const toggleBuilt = useCallback(
    (characterId: string) => {
      updateLocalProfile((prev) => {
        const exists = prev.builtIds.includes(characterId);
        const builtIds = exists
          ? prev.builtIds.filter((id) => id !== characterId)
          : [...prev.builtIds, characterId];
        return {
          ...prev,
          builtIds,
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [updateLocalProfile]
  );

  const setBuiltIds = useCallback(
    (builtIds: string[]) => {
      updateLocalProfile((prev) => ({
        ...prev,
        builtIds: Array.from(new Set(builtIds)),
        updatedAt: new Date().toISOString(),
      }));
    },
    [updateLocalProfile]
  );

  const setCharacterOverride = useCallback(
    (characterId: string, fieldPath: string, value: unknown) => {
      const canonical = CHARACTERS_BY_ID.get(characterId);
      const canonicalBase = canonical
        ? getCharacterFieldValue(canonical, fieldPath)
        : undefined;
      updateLocalProfile((prev) =>
        setCharacterFieldOverride(prev, characterId, fieldPath, value, canonicalBase)
      );
    },
    [updateLocalProfile]
  );

  const handleResetCharacterOverrides = useCallback(
    (characterId: string) => {
      updateLocalProfile((prev) => resetCharacterOverrides(prev, characterId));
    },
    [updateLocalProfile]
  );

  const resetFieldOverride = useCallback(
    (characterId: string, fieldPath: string) => {
      updateLocalProfile((prev) => acceptUpstreamBase(prev, characterId, fieldPath));
    },
    [updateLocalProfile]
  );

  const handleResetAllCharacterOverrides = useCallback(() => {
    updateLocalProfile((prev) => resetAllCharacterOverrides(prev));
  }, [updateLocalProfile]);

  const keepOverrideConflict = useCallback(
    (characterId: string, fieldPath: string) => {
      const canonical = CHARACTERS_BY_ID.get(characterId);
      if (!canonical) return;
      const currentBase = getCharacterFieldValue(canonical, fieldPath);
      updateLocalProfile((prev) =>
        keepUserOverride(prev, characterId, fieldPath, currentBase)
      );
    },
    [updateLocalProfile]
  );

  const acceptUpstreamConflict = useCallback(
    (characterId: string, fieldPath: string) => {
      updateLocalProfile((prev) => acceptUpstreamBase(prev, characterId, fieldPath));
    },
    [updateLocalProfile]
  );

  const tierListParams = useMemo<TierListParams>(
    () => profile.overrides.tierListParams?.value ?? DEFAULT_TIER_LIST_PARAMS,
    [profile.overrides.tierListParams]
  );

  const isTierListParamsCustomized = profile.overrides.tierListParams !== undefined;

  const setTierListParams = useCallback(
    (params: TierListParams) => {
      const now = new Date().toISOString();
      updateLocalProfile((prev) => {
        if (deepEqualValues(params, DEFAULT_TIER_LIST_PARAMS)) {
          if (!prev.overrides.tierListParams) return prev;
          const nextOverrides = { ...prev.overrides };
          delete nextOverrides.tierListParams;
          return {
            ...prev,
            overrides: nextOverrides,
            updatedAt: now,
          };
        }
        return {
          ...prev,
          overrides: {
            ...prev.overrides,
            tierListParams: {
              value: params,
              baseAtEdit: DEFAULT_TIER_LIST_PARAMS,
              editedAt: now,
            },
          },
          updatedAt: now,
        };
      });
    },
    [updateLocalProfile]
  );

  const resetTierListParams = useCallback(() => {
    updateLocalProfile((prev) => {
      if (!prev.overrides.tierListParams) return prev;
      const nextOverrides = { ...prev.overrides };
      delete nextOverrides.tierListParams;
      return {
        ...prev,
        overrides: nextOverrides,
        updatedAt: new Date().toISOString(),
      };
    });
  }, [updateLocalProfile]);

  const accountBenchmark = useMemo<AccountBenchmarkConfig>(
    () => profile.overrides.accountBenchmark?.value ?? DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
    [profile.overrides.accountBenchmark]
  );

  const isAccountBenchmarkCustomized = profile.overrides.accountBenchmark !== undefined;

  const setAccountBenchmark = useCallback(
    (config: AccountBenchmarkConfig) => {
      const now = new Date().toISOString();
      updateLocalProfile((prev) => {
        if (deepEqualValues(config, DEFAULT_ACCOUNT_BENCHMARK_CONFIG)) {
          if (!prev.overrides.accountBenchmark) return prev;
          const nextOverrides = { ...prev.overrides };
          delete nextOverrides.accountBenchmark;
          return {
            ...prev,
            overrides: nextOverrides,
            updatedAt: now,
          };
        }
        return {
          ...prev,
          overrides: {
            ...prev.overrides,
            accountBenchmark: {
              value: config,
              baseAtEdit: DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
              editedAt: now,
            },
          },
          updatedAt: now,
        };
      });
    },
    [updateLocalProfile]
  );

  const resetAccountBenchmark = useCallback(() => {
    updateLocalProfile((prev) => {
      if (!prev.overrides.accountBenchmark) return prev;
      const nextOverrides = { ...prev.overrides };
      delete nextOverrides.accountBenchmark;
      return {
        ...prev,
        overrides: nextOverrides,
        updatedAt: new Date().toISOString(),
      };
    });
  }, [updateLocalProfile]);

  const customEndgamePresets = useMemo<EndgamePreset[]>(
    () => profile.customEndgamePresets ?? [],
    [profile.customEndgamePresets]
  );

  const upsertCustomEndgamePreset = useCallback(
    (preset: EndgamePreset) => {
      const now = new Date().toISOString();
      updateLocalProfile((prev) => {
        const existing = prev.customEndgamePresets ?? [];
        const stamped: EndgamePreset = { ...preset, updatedAt: preset.updatedAt ?? now };
        const idx = existing.findIndex((p) => p.id === preset.id);
        const nextPresets =
          idx >= 0
            ? existing.map((p, i) => (i === idx ? stamped : p))
            : [...existing, stamped];
        return {
          ...prev,
          customEndgamePresets: nextPresets,
          updatedAt: now,
        };
      });
    },
    [updateLocalProfile]
  );

  const deleteCustomEndgamePreset = useCallback(
    (presetId: string) => {
      updateLocalProfile((prev) => {
        const existing = prev.customEndgamePresets;
        if (!existing || !existing.some((p) => p.id === presetId)) return prev;
        const filtered = existing.filter((p) => p.id !== presetId);
        const next: UserProfile = {
          ...prev,
          updatedAt: new Date().toISOString(),
        };
        if (filtered.length > 0) {
          next.customEndgamePresets = filtered;
        } else {
          delete next.customEndgamePresets;
        }
        return next;
      });
    },
    [updateLocalProfile]
  );

  const markChangelogSeen = useCallback(
    (version: string = LATEST_DATA_VERSION) => {
      updateLocalProfile((prev) => {
        if (prev.lastSeenChangelogVersion === version) return prev;
        return {
          ...prev,
          lastSeenChangelogVersion: version,
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [updateLocalProfile]
  );

  const hasUnreadChangelog = profile.lastSeenChangelogVersion !== LATEST_DATA_VERSION;

  const restoreProfileFields = useCallback(
    (patch: ProfileFieldsRestorePatch) => {
      updateLocalProfile((prev) => applyProfileFieldsRestorePatch(prev, patch));
    },
    [updateLocalProfile]
  );

  const replaceProfile = useCallback(
    (next: UserProfile) => {
      const migrated = migrateUserProfile(next);
      setMigrationWarnings(migrated.warnings);
      updateLocalProfile(() => migrated.profile);
    },
    [updateLocalProfile]
  );

  const importProfileFromJson = useCallback(
    (jsonText: string) => {
      const result = importUserProfileJson(jsonText);
      setMigrationWarnings(result.warnings);
      if (!result.error) {
        updateLocalProfile(() => result.profile);
      }
      return {
        warnings: result.warnings,
        ...(result.error ? { error: result.error } : {}),
      };
    },
    [updateLocalProfile]
  );

  const exportProfileAsJson = useCallback(() => exportUserProfileJson(profile), [profile]);
  const exportOverridesAsJson = useCallback(
    () => exportOverridesOnlyJson(profile),
    [profile]
  );
  const exportMergedCharactersAsJson = useCallback(
    () => exportMergedCanonicalCharactersJson(CANONICAL_CHARACTERS, profile.overrides.characters),
    [profile.overrides.characters]
  );

  const profileValue = useMemo<UserProfileContextValue>(
    () => ({
      profile,
      migrationWarnings,
      theme: profile.theme,
      resolvedTheme,
      setTheme,
      rosterSort,
      setRosterSort,
      investments: profile.investments ?? {},
      applyInvestments: profile.applyInvestments ?? true,
      setAgentInvestment,
      resetAgentInvestment,
      resetAllInvestments,
      setApplyInvestments,
      builtIds: profile.builtIds,
      builtIdSet,
      isBuilt,
      toggleBuilt,
      setBuiltIds,
      setCharacterOverride,
      resetCharacterOverrides: handleResetCharacterOverrides,
      resetFieldOverride,
      resetAllCharacterOverrides: handleResetAllCharacterOverrides,
      keepOverrideConflict,
      acceptUpstreamConflict,
      tierListParams,
      isTierListParamsCustomized,
      setTierListParams,
      resetTierListParams,
      accountBenchmark,
      isAccountBenchmarkCustomized,
      setAccountBenchmark,
      resetAccountBenchmark,
      customEndgamePresets,
      upsertCustomEndgamePreset,
      deleteCustomEndgamePreset,
      markChangelogSeen,
      hasUnreadChangelog,
      restoreProfileFields,
      replaceProfile,
      importProfileFromJson,
      exportProfileAsJson,
      exportOverridesAsJson,
      exportMergedCharactersAsJson,
    }),
    [
      profile,
      migrationWarnings,
      resolvedTheme,
      setTheme,
      rosterSort,
      setRosterSort,
      setAgentInvestment,
      resetAgentInvestment,
      resetAllInvestments,
      setApplyInvestments,
      builtIdSet,
      isBuilt,
      toggleBuilt,
      setBuiltIds,
      setCharacterOverride,
      handleResetCharacterOverrides,
      resetFieldOverride,
      handleResetAllCharacterOverrides,
      keepOverrideConflict,
      acceptUpstreamConflict,
      tierListParams,
      isTierListParamsCustomized,
      setTierListParams,
      resetTierListParams,
      accountBenchmark,
      isAccountBenchmarkCustomized,
      setAccountBenchmark,
      resetAccountBenchmark,
      customEndgamePresets,
      upsertCustomEndgamePreset,
      deleteCustomEndgamePreset,
      markChangelogSeen,
      hasUnreadChangelog,
      restoreProfileFields,
      replaceProfile,
      importProfileFromJson,
      exportProfileAsJson,
      exportOverridesAsJson,
      exportMergedCharactersAsJson,
    ]
  );

  const mergedCharactersValue = useMemo<MergedCharactersContextValue>(() => {
    const applied = applyCharacterOverrides(
      CANONICAL_CHARACTERS,
      profile.overrides.characters
    );
    const charactersById = new Map(applied.characters.map((c) => [c.id, c]));
    const allConflicts = Object.values(applied.conflictsByChar).flat();
    return {
      characters: applied.characters,
      charactersById,
      customizedFieldsByChar: applied.customizedFieldsByChar,
      conflictsByChar: applied.conflictsByChar,
      allConflicts,
      conflictCount: allConflicts.length,
      getValueDiff: (conflict: OverrideConflict) =>
        computeValueDiff(
          conflict.baseAtEdit,
          conflict.currentCanonicalBase,
          conflict.userValue
        ),
    };
  }, [profile.overrides.characters]);

  const profileByteSize = useMemo(() => getProfileUtf8ByteSize(profile), [profile]);

  const signInWithGoogle = useCallback(
    (options?: GoogleSignInOptions) => authSignInWithGoogle(options),
    []
  );

  const sendEmailSignInLink = useCallback(
    (email: string) => authSendEmailSignInLink(email),
    []
  );

  const isPendingEmailSignInLink = useCallback(
    (url?: string) => authIsEmailSignInLink(url),
    []
  );

  const completeEmailLinkSignIn = useCallback(
    (
      url?: string,
      getFallbackEmail?: () => string | null | Promise<string | null>
    ) => authCompleteEmailLinkSignIn(url, getFallbackEmail),
    []
  );

  const createRecaptchaVerifier = useCallback(
    (
      containerOrId: HTMLElement | string,
      options?: { size?: 'invisible' | 'normal' | 'compact' }
    ) => authCreateRecaptchaVerifier(containerOrId, options),
    []
  );

  const sendPhoneOtp = useCallback(
    (phoneNumber: string, verifier: ApplicationVerifier) =>
      authSendPhoneOtp(phoneNumber, verifier),
    []
  );

  const confirmPhoneOtp = useCallback(
    (confirmationResult: ConfirmationResult, verificationCode: string) =>
      authConfirmPhoneOtp(confirmationResult, verificationCode),
    []
  );

  const signOut = useCallback(async () => {
    await syncControllerRef.current?.flush();
    syncControllerRef.current?.dispose();
    syncControllerRef.current = null;
    await authSignOutUser();
  }, []);

  const flushSync = useCallback(async () => {
    await syncControllerRef.current?.flush();
  }, []);

  const authSyncValue = useMemo<AuthSyncContextValue>(
    () => ({
      user,
      isGuest: user === null,
      authLoading,
      syncStatus,
      syncError,
      lastSyncedAt,
      profileByteSize,
      maxProfileByteSize: MAX_FIRESTORE_PROFILE_BYTES,
      signInWithGoogle,
      sendEmailSignInLink,
      isPendingEmailSignInLink,
      completeEmailLinkSignIn,
      createRecaptchaVerifier,
      sendPhoneOtp,
      confirmPhoneOtp,
      signOut,
      flushSync,
    }),
    [
      user,
      authLoading,
      syncStatus,
      syncError,
      lastSyncedAt,
      profileByteSize,
      signInWithGoogle,
      sendEmailSignInLink,
      isPendingEmailSignInLink,
      completeEmailLinkSignIn,
      createRecaptchaVerifier,
      sendPhoneOtp,
      confirmPhoneOtp,
      signOut,
      flushSync,
    ]
  );

  return (
    <UserProfileContext.Provider value={profileValue}>
      <MergedCharactersContext.Provider value={mergedCharactersValue}>
        <AuthSyncContext.Provider value={authSyncValue}>
          {children}
        </AuthSyncContext.Provider>
      </MergedCharactersContext.Provider>
    </UserProfileContext.Provider>
  );
}

export function useUserProfile(): UserProfileContextValue {
  const ctx = useContext(UserProfileContext);
  if (!ctx) {
    throw new Error('useUserProfile must be used within a UserProfileProvider.');
  }
  return ctx;
}

export function useMergedCharacters(): MergedCharactersContextValue {
  const ctx = useContext(MergedCharactersContext);
  if (!ctx) {
    throw new Error('useMergedCharacters must be used within a UserProfileProvider.');
  }
  return ctx;
}

export function useAuthSync(): AuthSyncContextValue {
  const ctx = useContext(AuthSyncContext);
  if (!ctx) {
    throw new Error('useAuthSync must be used within a UserProfileProvider.');
  }
  return ctx;
}
