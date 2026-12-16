import {
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  type DocumentData,
  type DocumentReference,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  CURRENT_USER_SCHEMA_VERSION,
  cloneValue,
  deepEqualValues,
  migrateUserProfile,
} from '@/schema';
import type {
  AccountBenchmarkConfig,
  AgentInvestment,
  EndgamePreset,
  OverrideEntry,
  TierListParams,
  UserProfile,
} from '@/types';
import { getFirebaseDb } from './firebase';

/**
 * Safe client-side ceiling below Firestore's `request.resource.size() < 204800` rule
 * (leaves headroom for Firestore document/key overhead).
 */
export const MAX_FIRESTORE_PROFILE_BYTES = 200_000;
export const DEFAULT_SYNC_DEBOUNCE_MS = 800;

export type SyncStatus = 'guest' | 'syncing' | 'synced' | 'offline' | 'error';

export class ProfileSizeLimitError extends Error {
  readonly byteSize: number;
  readonly maxBytes: number;

  constructor(byteSize: number, maxBytes: number = MAX_FIRESTORE_PROFILE_BYTES) {
    super(
      `User profile payload (${byteSize.toLocaleString()} bytes) exceeds the Firestore limit of ${maxBytes.toLocaleString()} bytes.`
    );
    this.name = 'ProfileSizeLimitError';
    this.byteSize = byteSize;
    this.maxBytes = maxBytes;
  }
}

/**
 * Recursively strips `undefined` properties (which Firestore rejects) while preserving
 * valid JSON-compatible data.
 */
export function sanitizeForFirestore<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (val !== undefined) {
      out[key] = sanitizeForFirestore(val);
    }
  }
  return out as T;
}

/**
 * Measures UTF-8 serialized payload size in bytes as stored in Firestore.
 */
export function getProfileUtf8ByteSize(profile: UserProfile): number {
  const sanitized = sanitizeForFirestore(profile);
  const json = JSON.stringify(sanitized);
  return new TextEncoder().encode(json).length;
}

/**
 * Ensures the profile fits strictly under `200_000` UTF-8 bytes before writing to Firestore.
 */
export function assertProfileWithinSizeLimit(
  profile: UserProfile,
  maxBytes: number = MAX_FIRESTORE_PROFILE_BYTES
): number {
  const byteSize = getProfileUtf8ByteSize(profile);
  if (byteSize >= maxBytes) {
    throw new ProfileSizeLimitError(byteSize, maxBytes);
  }
  return byteSize;
}

function pickNewerEntry<T>(guestEntry: OverrideEntry<T>, cloudEntry: OverrideEntry<T>): OverrideEntry<T> {
  const guestMs = Date.parse(guestEntry.editedAt);
  const cloudMs = Date.parse(cloudEntry.editedAt);
  const guestValid = !Number.isNaN(guestMs);
  const cloudValid = !Number.isNaN(cloudMs);

  if (guestValid && cloudValid) {
    return guestMs >= cloudMs ? cloneValue(guestEntry) : cloneValue(cloudEntry);
  }
  if (guestValid) return cloneValue(guestEntry);
  if (cloudValid) return cloneValue(cloudEntry);
  return cloneValue(guestEntry);
}

function compareVersionStrings(a: string, b: string): number {
  const partsA = a.split('.').map((p) => Number.parseInt(p, 10) || 0);
  const partsB = b.split('.').map((p) => Number.parseInt(p, 10) || 0);
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i += 1) {
    const numA = partsA[i] ?? 0;
    const numB = partsB[i] ?? 0;
    if (numA !== numB) return numA - numB;
  }
  return 0;
}

function mergeEndgamePresets(
  guestPresets: readonly EndgamePreset[] | undefined,
  cloudPresets: readonly EndgamePreset[] | undefined
): EndgamePreset[] | undefined {
  const byId = new Map<string, EndgamePreset>();

  for (const preset of cloudPresets ?? []) {
    byId.set(preset.id, cloneValue(preset));
  }

  for (const guestPreset of guestPresets ?? []) {
    const existing = byId.get(guestPreset.id);
    if (!existing) {
      byId.set(guestPreset.id, cloneValue(guestPreset));
      continue;
    }

    const guestMs = guestPreset.updatedAt ? Date.parse(guestPreset.updatedAt) : Number.NaN;
    const cloudMs = existing.updatedAt ? Date.parse(existing.updatedAt) : Number.NaN;
    const guestValid = !Number.isNaN(guestMs);
    const cloudValid = !Number.isNaN(cloudMs);

    if (cloudValid && (!guestValid || cloudMs > guestMs)) {
      continue;
    }
    byId.set(guestPreset.id, cloneValue(guestPreset));
  }

  const merged = Array.from(byId.values());
  return merged.length > 0 ? merged : undefined;
}

export interface MergeProfileOptions {
  /**
   * Fresh-guest default zero-investment seeds (e.g. `M0W0` / `P0` for A-Ranks,
   * Pyrois, Standard S-Ranks, and Awakened Potential agents) that must NOT
   * overwrite an existing cloud profile's investments during initial sign-in merge.
   */
  ignoreGuestZeroSeeds?: Readonly<Record<string, AgentInvestment>>;
}

function stripMatchingGuestZeroSeed(
  guestEntry: AgentInvestment | undefined,
  seedEntry: AgentInvestment | undefined
): AgentInvestment | undefined {
  if (!guestEntry) return undefined;
  if (!seedEntry) return guestEntry;

  const filtered: AgentInvestment = {};
  if (
    guestEntry.mindscape !== undefined &&
    !(seedEntry.mindscape !== undefined && guestEntry.mindscape === seedEntry.mindscape)
  ) {
    filtered.mindscape = guestEntry.mindscape;
  }
  if (
    guestEntry.wEnginePhase !== undefined &&
    !(
      seedEntry.wEnginePhase !== undefined &&
      guestEntry.wEnginePhase === seedEntry.wEnginePhase
    )
  ) {
    filtered.wEnginePhase = guestEntry.wEnginePhase;
  }
  if (
    guestEntry.hasSigWEngine !== undefined &&
    !(
      seedEntry.hasSigWEngine !== undefined &&
      guestEntry.hasSigWEngine === seedEntry.hasSigWEngine
    )
  ) {
    filtered.hasSigWEngine = guestEntry.hasSigWEngine;
  }
  if (
    guestEntry.potential !== undefined &&
    !(seedEntry.potential !== undefined && guestEntry.potential === seedEntry.potential)
  ) {
    filtered.potential = guestEntry.potential;
  }

  return filtered;
}

function mergeInvestments(
  guestInv: Record<string, AgentInvestment> | undefined,
  cloudInv: Record<string, AgentInvestment> | undefined,
  ignoreGuestZeroSeeds?: Readonly<Record<string, AgentInvestment>>
): Record<string, AgentInvestment> | undefined {
  const allIds = new Set([
    ...Object.keys(cloudInv ?? {}),
    ...Object.keys(guestInv ?? {}),
  ]);
  if (allIds.size === 0) return undefined;

  const merged: Record<string, AgentInvestment> = {};
  for (const charId of allIds) {
    const filteredGuest = ignoreGuestZeroSeeds
      ? stripMatchingGuestZeroSeed(guestInv?.[charId], ignoreGuestZeroSeeds[charId])
      : guestInv?.[charId];
    const combined: AgentInvestment = {
      ...(cloudInv?.[charId] ?? {}),
      ...(filteredGuest ?? {}),
    };
    if (
      combined.mindscape !== undefined ||
      combined.wEnginePhase !== undefined ||
      combined.hasSigWEngine !== undefined ||
      combined.potential !== undefined
    ) {
      merged[charId] = combined;
    }
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

/**
 * Merges a local Guest `UserProfile` with a Cloud `UserProfile` upon sign-in / account linking:
 * - Unions `builtIds`
 * - Merges `overrides.characters` per dot-path keeping latest `editedAt`
 * - Merges `overrides.tierListParams` keeping latest `editedAt`
 * - Merges `investments` per character ID (local device overrides win per field,
 *   optionally ignoring untouched fresh-guest zero seeds)
 * - Merges `customEndgamePresets` by `id`
 * - Preserves the user's currently active local `theme` (`guest.theme`)
 */
export function mergeGuestAndCloudProfiles(
  guest: UserProfile,
  cloud: UserProfile,
  now: string = new Date().toISOString(),
  options?: MergeProfileOptions
): UserProfile {
  const builtSet = new Set<string>();
  const builtIds: string[] = [];
  for (const id of [...cloud.builtIds, ...guest.builtIds]) {
    if (id && !builtSet.has(id)) {
      builtSet.add(id);
      builtIds.push(id);
    }
  }

  const mergedCharacters: Record<string, Record<string, OverrideEntry>> = {};
  const allCharIds = new Set([
    ...Object.keys(cloud.overrides.characters),
    ...Object.keys(guest.overrides.characters),
  ]);

  for (const charId of allCharIds) {
    const cloudChar = cloud.overrides.characters[charId] ?? {};
    const guestChar = guest.overrides.characters[charId] ?? {};
    const fieldPaths = new Set([...Object.keys(cloudChar), ...Object.keys(guestChar)]);
    const mergedChar: Record<string, OverrideEntry> = {};

    for (const fieldPath of fieldPaths) {
      const gEntry = guestChar[fieldPath];
      const cEntry = cloudChar[fieldPath];
      if (gEntry && cEntry) {
        mergedChar[fieldPath] = pickNewerEntry(gEntry, cEntry);
      } else if (gEntry) {
        mergedChar[fieldPath] = cloneValue(gEntry);
      } else if (cEntry) {
        mergedChar[fieldPath] = cloneValue(cEntry);
      }
    }

    if (Object.keys(mergedChar).length > 0) {
      mergedCharacters[charId] = mergedChar;
    }
  }

  let tierListParams: OverrideEntry<TierListParams> | undefined;
  if (guest.overrides.tierListParams && cloud.overrides.tierListParams) {
    tierListParams = pickNewerEntry(
      guest.overrides.tierListParams,
      cloud.overrides.tierListParams
    );
  } else if (guest.overrides.tierListParams) {
    tierListParams = cloneValue(guest.overrides.tierListParams);
  } else if (cloud.overrides.tierListParams) {
    tierListParams = cloneValue(cloud.overrides.tierListParams);
  }

  let accountBenchmark: OverrideEntry<AccountBenchmarkConfig> | undefined;
  if (guest.overrides.accountBenchmark && cloud.overrides.accountBenchmark) {
    accountBenchmark = pickNewerEntry(
      guest.overrides.accountBenchmark,
      cloud.overrides.accountBenchmark
    );
  } else if (guest.overrides.accountBenchmark) {
    accountBenchmark = cloneValue(guest.overrides.accountBenchmark);
  } else if (cloud.overrides.accountBenchmark) {
    accountBenchmark = cloneValue(cloud.overrides.accountBenchmark);
  }

  const customEndgamePresets = mergeEndgamePresets(
    guest.customEndgamePresets,
    cloud.customEndgamePresets
  );

  let lastSeenChangelogVersion: string | undefined;
  if (guest.lastSeenChangelogVersion && cloud.lastSeenChangelogVersion) {
    lastSeenChangelogVersion =
      compareVersionStrings(
        guest.lastSeenChangelogVersion,
        cloud.lastSeenChangelogVersion
      ) >= 0
        ? guest.lastSeenChangelogVersion
        : cloud.lastSeenChangelogVersion;
  } else {
    lastSeenChangelogVersion =
      guest.lastSeenChangelogVersion ?? cloud.lastSeenChangelogVersion;
  }

  const rosterSort = guest.rosterSort ?? cloud.rosterSort;
  const investments = mergeInvestments(
    guest.investments,
    cloud.investments,
    options?.ignoreGuestZeroSeeds
  );
  const applyInvestments = guest.applyInvestments ?? cloud.applyInvestments;

  return {
    schemaVersion: CURRENT_USER_SCHEMA_VERSION,
    theme: guest.theme,
    ...(rosterSort ? { rosterSort } : {}),
    builtIds,
    overrides: {
      characters: mergedCharacters,
      ...(tierListParams ? { tierListParams } : {}),
      ...(accountBenchmark ? { accountBenchmark } : {}),
    },
    ...(investments ? { investments } : {}),
    ...(applyInvestments !== undefined ? { applyInvestments } : {}),
    ...(customEndgamePresets ? { customEndgamePresets } : {}),
    ...(lastSeenChangelogVersion ? { lastSeenChangelogVersion } : {}),
    updatedAt: now,
  };
}

export function getUserProfileDocRef(
  uid: string,
  db: Firestore = getFirebaseDb()
): DocumentReference<DocumentData, DocumentData> {
  return doc(db, 'users', uid);
}

export interface ReadCloudProfileResult {
  exists: boolean;
  profile: UserProfile | null;
  warnings: string[];
}

export async function readCloudUserProfile(
  uid: string,
  db: Firestore = getFirebaseDb()
): Promise<ReadCloudProfileResult> {
  const snap = await getDoc(getUserProfileDocRef(uid, db));
  if (!snap.exists()) {
    return { exists: false, profile: null, warnings: [] };
  }
  const migrated = migrateUserProfile(snap.data());
  return {
    exists: true,
    profile: migrated.profile,
    warnings: migrated.warnings,
  };
}

/**
 * Validates `< 200_000` byte size limit and writes the single `users/{uid}` profile document.
 */
export async function writeCloudUserProfile(
  uid: string,
  profile: UserProfile,
  db: Firestore = getFirebaseDb()
): Promise<number> {
  const sanitized = sanitizeForFirestore({
    ...profile,
    schemaVersion: CURRENT_USER_SCHEMA_VERSION,
  });
  const byteSize = assertProfileWithinSizeLimit(sanitized);
  await setDoc(getUserProfileDocRef(uid, db), sanitized);
  return byteSize;
}

export async function deleteCloudUserProfile(
  uid: string,
  db: Firestore = getFirebaseDb()
): Promise<void> {
  await deleteDoc(getUserProfileDocRef(uid, db));
}

export interface SubscribeCloudProfileHandlers {
  onRemoteProfile: (profile: UserProfile, warnings: string[]) => void;
  onMissing?: () => void;
  onError?: (error: unknown) => void;
}

export function subscribeCloudUserProfile(
  uid: string,
  handlers: SubscribeCloudProfileHandlers,
  db: Firestore = getFirebaseDb()
): Unsubscribe {
  return onSnapshot(
    getUserProfileDocRef(uid, db),
    (snapshot) => {
      if (snapshot.metadata.hasPendingWrites) {
        return;
      }
      if (!snapshot.exists()) {
        handlers.onMissing?.();
        return;
      }
      const { profile, warnings } = migrateUserProfile(snapshot.data());
      handlers.onRemoteProfile(profile, warnings);
    },
    (error) => {
      handlers.onError?.(error);
    }
  );
}

function isOfflineError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = String((error as { code?: unknown }).code ?? '');
    return code === 'unavailable' || code.endsWith('/unavailable');
  }
  return false;
}

function profilesAreSemanticallyEqual(a: UserProfile, b: UserProfile): boolean {
  return (
    a.schemaVersion === b.schemaVersion &&
    a.theme === b.theme &&
    a.lastSeenChangelogVersion === b.lastSeenChangelogVersion &&
    (a.applyInvestments ?? true) === (b.applyInvestments ?? true) &&
    deepEqualValues(a.rosterSort ?? null, b.rosterSort ?? null) &&
    deepEqualValues(a.builtIds, b.builtIds) &&
    deepEqualValues(a.overrides, b.overrides) &&
    deepEqualValues(a.investments ?? {}, b.investments ?? {}) &&
    deepEqualValues(a.customEndgamePresets ?? [], b.customEndgamePresets ?? [])
  );
}

function computeProfileContentSignature(profile: UserProfile): string {
  return JSON.stringify(
    sanitizeForFirestore({
      schemaVersion: profile.schemaVersion,
      theme: profile.theme,
      lastSeenChangelogVersion: profile.lastSeenChangelogVersion,
      rosterSort: profile.rosterSort,
      builtIds: profile.builtIds,
      overrides: profile.overrides,
      investments: profile.investments,
      applyInvestments: profile.applyInvestments ?? true,
      customEndgamePresets: profile.customEndgamePresets,
    })
  );
}

export interface FirestoreSyncCallbacks {
  getLocalProfile: () => UserProfile;
  /**
   * Returns `true` when the local profile is an unmodified fresh-guest seed
   * (no persisted localStorage profile and zero local mutations prior to sign-in).
   * When `true` and an existing cloud profile is found, the cloud profile is
   * adopted verbatim without merging or writing back local guest defaults.
   */
  isPristineGuest?: () => boolean;
  onProfileSyncedFromCloud: (profile: UserProfile, warnings: string[]) => void;
  onStatusChange: (status: SyncStatus, error: string | null, lastSyncedAt: string | null) => void;
}

export interface FirestoreSyncDeps {
  readProfile?: (uid: string) => Promise<ReadCloudProfileResult>;
  writeProfile?: (uid: string, profile: UserProfile) => Promise<number>;
  subscribeProfile?: (uid: string, handlers: SubscribeCloudProfileHandlers) => Unsubscribe;
  debounceMs?: number;
  /**
   * Canonical fresh-guest zero-investment seed map. Passed to `mergeGuestAndCloudProfiles`
   * on initial sign-in so untouched fresh-guest `0` seeds never clobber an existing
   * cloud profile's investments even if the user made unrelated edits (such as theme
   * or changelog dismissal) before signing in.
   */
  freshGuestSeedInvestments?: Readonly<Record<string, AgentInvestment>>;
}

export interface FirestoreSyncController {
  start: () => Promise<void>;
  scheduleWrite: (profile: UserProfile) => void;
  flush: () => Promise<void>;
  dispose: () => void;
}

/**
 * Manages the debounced (~800ms) 1-doc Firestore sync lifecycle for an authenticated `uid`:
 * 1. Reads initial `users/{uid}` and merges with the local guest profile if present.
 * 2. Subscribes via `onSnapshot` for live cross-device updates.
 * 3. Debounces local edits before calling `setDoc` (enforcing `< 200_000` bytes).
 */
export function createFirestoreSyncController(
  uid: string,
  callbacks: FirestoreSyncCallbacks,
  deps: FirestoreSyncDeps = {}
): FirestoreSyncController {
  const readFn = deps.readProfile ?? ((id) => readCloudUserProfile(id));
  const writeFn = deps.writeProfile ?? ((id, profile) => writeCloudUserProfile(id, profile));
  const subscribeFn =
    deps.subscribeProfile ?? ((id, handlers) => subscribeCloudUserProfile(id, handlers));
  const debounceMs = deps.debounceMs ?? DEFAULT_SYNC_DEBOUNCE_MS;

  let disposed = false;
  let unsubscribeSnapshot: Unsubscribe | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingProfile: UserProfile | null = null;
  let lastSyncedSignature: string | null = null;
  let lastSyncedAt: string | null = null;
  let initialized = false;

  const setStatus = (status: SyncStatus, error: string | null = null) => {
    if (disposed) return;
    callbacks.onStatusChange(status, error, lastSyncedAt);
  };

  const performWrite = async (profile: UserProfile): Promise<void> => {
    if (disposed) return;
    const signature = computeProfileContentSignature(profile);
    if (signature === lastSyncedSignature) {
      setStatus('synced', null);
      return;
    }

    setStatus('syncing', null);
    try {
      // Enforce 200KB guard even if a custom writeFn is injected
      assertProfileWithinSizeLimit(profile);
      await writeFn(uid, profile);
      if (disposed) return;
      lastSyncedSignature = signature;
      lastSyncedAt = new Date().toISOString();
      setStatus('synced', null);
    } catch (error) {
      if (disposed) return;
      if (isOfflineError(error)) {
        setStatus('offline', 'Offline — changes saved locally and will sync when reconnected.');
      } else {
        const message = error instanceof Error ? error.message : String(error);
        setStatus('error', message);
      }
    }
  };

  const flush = async (): Promise<void> => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (!pendingProfile || disposed) return;
    const toWrite = pendingProfile;
    pendingProfile = null;
    await performWrite(toWrite);
  };

  const scheduleWrite = (profile: UserProfile): void => {
    if (disposed) return;
    const signature = computeProfileContentSignature(profile);
    if (signature === lastSyncedSignature) return;

    // Validate payload size eagerly so user receives immediate error feedback
    try {
      assertProfileWithinSizeLimit(profile);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      pendingProfile = null;
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      setStatus('error', message);
      return;
    }

    pendingProfile = profile;
    if (initialized) {
      setStatus('syncing', null);
    }

    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void flush();
    }, debounceMs);
  };

  const start = async (): Promise<void> => {
    if (disposed) return;
    setStatus('syncing', null);

    try {
      const localGuest = callbacks.getLocalProfile();
      const cloudResult = await readFn(uid);
      if (disposed) return;

      if (cloudResult.exists && cloudResult.profile) {
        const isPristineGuest = callbacks.isPristineGuest?.() === true;
        const merged = isPristineGuest
          ? cloudResult.profile
          : mergeGuestAndCloudProfiles(localGuest, cloudResult.profile, undefined, {
              ignoreGuestZeroSeeds: deps.freshGuestSeedInvestments,
            });
        const cloudSig = computeProfileContentSignature(cloudResult.profile);
        const mergedSig = computeProfileContentSignature(merged);

        if (!profilesAreSemanticallyEqual(merged, localGuest)) {
          callbacks.onProfileSyncedFromCloud(merged, cloudResult.warnings);
        }

        if (mergedSig !== cloudSig || cloudResult.warnings.length > 0) {
          await performWrite(merged);
        } else {
          lastSyncedSignature = cloudSig;
          lastSyncedAt = new Date().toISOString();
          setStatus('synced', null);
        }
      } else {
        await performWrite(localGuest);
      }
    } catch (error) {
      if (disposed) return;
      if (isOfflineError(error)) {
        setStatus('offline', 'Offline — using local profile until connection resumes.');
      } else {
        const message = error instanceof Error ? error.message : String(error);
        setStatus('error', message);
      }
    }

    if (disposed) return;
    initialized = true;

    unsubscribeSnapshot = subscribeFn(uid, {
      onRemoteProfile: (remoteProfile, warnings) => {
        if (disposed) return;
        const remoteSig = computeProfileContentSignature(remoteProfile);
        if (remoteSig === lastSyncedSignature) {
          return;
        }
        // If there's a pending local write, keep local pending edit or merge cleanly
        if (pendingProfile) {
          const merged = mergeGuestAndCloudProfiles(pendingProfile, remoteProfile);
          pendingProfile = merged;
          callbacks.onProfileSyncedFromCloud(merged, warnings);
          return;
        }
        lastSyncedSignature = remoteSig;
        lastSyncedAt = new Date().toISOString();
        callbacks.onProfileSyncedFromCloud(remoteProfile, warnings);
        setStatus('synced', null);
      },
      onError: (error) => {
        if (disposed) return;
        if (isOfflineError(error)) {
          setStatus('offline', 'Offline — sync paused.');
        } else {
          const message = error instanceof Error ? error.message : String(error);
          setStatus('error', message);
        }
      },
    });
  };

  const dispose = (): void => {
    disposed = true;
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    pendingProfile = null;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
  };

  return {
    start,
    scheduleWrite,
    flush,
    dispose,
  };
}
