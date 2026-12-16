import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import {
  DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
  DEFAULT_TIER_LIST_PARAMS,
} from '@/data';
import { createDefaultUserProfile } from '@/schema';
import {
  DEFAULT_SYNC_DEBOUNCE_MS,
  MAX_FIRESTORE_PROFILE_BYTES,
  ProfileSizeLimitError,
  assertProfileWithinSizeLimit,
  createFirestoreSyncController,
  getProfileUtf8ByteSize,
  mergeGuestAndCloudProfiles,
  readCloudUserProfile,
  sanitizeForFirestore,
  subscribeCloudUserProfile,
  writeCloudUserProfile,
  type SyncStatus,
} from '@/services/firestoreSync';
import {
  UserProfileProvider,
  buildFreshGuestSeedInvestments,
  createFreshGuestUserProfile,
  resolveThemePreference,
  useAuthSync,
  useMergedCharacters,
  useUserProfile,
} from '@/state';
import type { EndgamePreset, UserProfile } from '@/types';

// Mock firebase/auth and firebase/firestore for clean unit tests without network calls
const firebaseAuthMocks = vi.hoisted(() => ({
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  getRedirectResult: vi.fn(),
  sendSignInLinkToEmail: vi.fn(),
  isSignInWithEmailLink: vi.fn(),
  signInWithEmailLink: vi.fn(),
  signInWithPhoneNumber: vi.fn(),
  onAuthStateChanged: vi.fn(),
  signOut: vi.fn(),
  RecaptchaVerifier: vi.fn(function MockRecaptchaVerifier(
    this: Record<string, unknown>,
    auth: unknown,
    container: unknown,
    params: unknown
  ) {
    this.type = 'recaptcha';
    this.auth = auth;
    this.container = container;
    this.params = params;
  }),
  GoogleAuthProvider: vi.fn(function MockGoogleProvider(this: Record<string, unknown>) {
    this.setCustomParameters = vi.fn();
  }),
}));

const firestoreMocks = vi.hoisted(() => ({
  doc: vi.fn((_db: unknown, collection: string, id: string) => ({ path: `${collection}/${id}` })),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  deleteDoc: vi.fn(),
  onSnapshot: vi.fn(),
}));

vi.mock('firebase/auth', () => firebaseAuthMocks);
vi.mock('firebase/firestore', () => firestoreMocks);

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Guest + Cloud Profile Merge & <200KB Size Guard', () => {
  it('merges builtIds union, per-dot-path overrides by latest editedAt, presets by id, and preserves active guest theme', () => {
    const presetCloudOnly: EndgamePreset = {
      id: 'cloud-preset',
      mode: 'custom',
      name: 'Cloud Custom',
      active: true,
      teamCount: 2,
      updatedAt: '2026-12-01T00:00:00.000Z',
      slots: [],
    };
    const presetSharedOld: EndgamePreset = {
      id: 'shared-preset',
      mode: 'custom',
      name: 'Old Shared',
      active: true,
      teamCount: 2,
      updatedAt: '2026-12-01T00:00:00.000Z',
      slots: [],
    };
    const presetSharedNew: EndgamePreset = {
      id: 'shared-preset',
      mode: 'custom',
      name: 'Updated Shared',
      active: true,
      teamCount: 3,
      updatedAt: '2026-12-04T00:00:00.000Z',
      slots: [],
    };

    const guest: UserProfile = {
      schemaVersion: 1,
      lastSeenChangelogVersion: '3.2.10',
      theme: 'light', // active theme on current device must win
      builtIds: ['miyabi', 'nicole'],
      overrides: {
        characters: {
          nicole: {
            baseStrength: {
              value: 3.5,
              baseAtEdit: 2.5,
              editedAt: '2026-12-05T10:00:00.000Z', // newer than cloud
            },
            fieldTime: {
              value: 0.25,
              baseAtEdit: 0,
              editedAt: '2026-12-01T10:00:00.000Z', // older than cloud
            },
          },
          vivian: {
            baseStrength: {
              value: -2.5,
              baseAtEdit: -3,
              editedAt: '2026-12-02T00:00:00.000Z',
            },
          },
        },
        tierListParams: {
          value: { ...DEFAULT_TIER_LIST_PARAMS, metaStrengthThreshold: 14 },
          baseAtEdit: DEFAULT_TIER_LIST_PARAMS,
          editedAt: '2026-12-05T00:00:00.000Z',
        },
        accountBenchmark: {
          value: {
            ...DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
            benchmarkSpan: 9.0,
          },
          baseAtEdit: DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
          editedAt: '2026-12-02T00:00:00.000Z',
        },
      },
      investments: {
        miyabi: { mindscape: 2, hasSigWEngine: true },
      },
      applyInvestments: false,
      customEndgamePresets: [presetSharedNew],
      updatedAt: '2026-12-05T10:00:00.000Z',
    };

    const cloud: UserProfile = {
      schemaVersion: 1,
      lastSeenChangelogVersion: '3.2.11',
      theme: 'dark',
      builtIds: ['nicole', 'anby'],
      overrides: {
        characters: {
          nicole: {
            baseStrength: {
              value: 2.75,
              baseAtEdit: 2.5,
              editedAt: '2026-12-03T10:00:00.000Z',
            },
            fieldTime: {
              value: 0.75,
              baseAtEdit: 0,
              editedAt: '2026-12-04T10:00:00.000Z', // newer than guest
            },
          },
          anby: {
            baseStrength: {
              value: 2.5,
              baseAtEdit: 2,
              editedAt: '2026-12-02T00:00:00.000Z',
            },
          },
        },
        tierListParams: {
          value: { ...DEFAULT_TIER_LIST_PARAMS, metaStrengthThreshold: 11 },
          baseAtEdit: DEFAULT_TIER_LIST_PARAMS,
          editedAt: '2026-12-01T00:00:00.000Z',
        },
        accountBenchmark: {
          value: {
            ...DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
            benchmarkSpan: 6.5,
          },
          baseAtEdit: DEFAULT_ACCOUNT_BENCHMARK_CONFIG,
          editedAt: '2026-12-05T06:00:00.000Z', // newer than guest
        },
      },
      investments: {
        miyabi: { mindscape: 1 },
        'astra-yao': { hasSigWEngine: true },
      },
      applyInvestments: true,
      customEndgamePresets: [presetCloudOnly, presetSharedOld],
      updatedAt: '2026-12-04T10:00:00.000Z',
    };

    const merged = mergeGuestAndCloudProfiles(guest, cloud, '2026-12-05T12:00:00.000Z');

    expect(merged.theme).toBe('light');
    expect(merged.lastSeenChangelogVersion).toBe('3.2.11');
    expect(merged.builtIds).toEqual(['nicole', 'anby', 'miyabi']);
    expect(merged.overrides.characters.nicole?.baseStrength?.value).toBe(3.5);
    expect(merged.overrides.characters.nicole?.fieldTime?.value).toBe(0.75);
    expect(merged.overrides.characters.vivian?.baseStrength?.value).toBe(-2.5);
    expect(merged.overrides.characters.anby?.baseStrength?.value).toBe(2.5);
    expect(merged.overrides.tierListParams?.value.metaStrengthThreshold).toBe(14);
    expect(merged.overrides.accountBenchmark?.value.benchmarkSpan).toBe(6.5);
    expect(merged.investments).toEqual({
      miyabi: { mindscape: 2, hasSigWEngine: true },
      'astra-yao': { hasSigWEngine: true },
    });
    expect(merged.applyInvestments).toBe(false);
    expect(merged.customEndgamePresets?.map((p) => p.id).sort()).toEqual([
      'cloud-preset',
      'shared-preset',
    ]);
    expect(
      merged.customEndgamePresets?.find((p) => p.id === 'shared-preset')?.name
    ).toBe('Updated Shared');
  });

  it('strips undefined values for Firestore and enforces < 200,000 UTF-8 bytes guard', () => {
    const profile = createDefaultUserProfile('2026-12-05T00:00:00.000Z');
    profile.overrides.characters.billy = {
      'benefits.damageBonus': {
        value: 1.5,
        baseAtEdit: undefined,
        editedAt: '2026-12-05T00:00:00.000Z',
      },
    };

    const sanitized = sanitizeForFirestore(profile);
    expect(
      Object.hasOwn(sanitized.overrides.characters.billy!['benefits.damageBonus']!, 'baseAtEdit')
    ).toBe(false);

    expect(getProfileUtf8ByteSize(profile)).toBeLessThan(MAX_FIRESTORE_PROFILE_BYTES);
    expect(() => assertProfileWithinSizeLimit(profile)).not.toThrow();

    // Multi-byte UTF-8 payload >= 200_000 bytes must be rejected
    const oversized = createDefaultUserProfile('2026-12-05T00:00:00.000Z');
    oversized.overrides.characters.nicole = {
      tags: {
        value: [ '星'.repeat(70_000) ], // 3 UTF-8 bytes per char -> ~210 KB
        baseAtEdit: [],
        editedAt: '2026-12-05T00:00:00.000Z',
      },
    };

    expect(getProfileUtf8ByteSize(oversized)).toBeGreaterThanOrEqual(MAX_FIRESTORE_PROFILE_BYTES);
    expect(() => assertProfileWithinSizeLimit(oversized)).toThrow(ProfileSizeLimitError);
  });

  it('enforces <200KB guard before calling setDoc in writeCloudUserProfile, strips undefined, and migrates cloud reads', async () => {
    vi.clearAllMocks();
    const mockDb = {} as never;

    const validProfile = createDefaultUserProfile('2026-12-05T00:00:00.000Z');
    validProfile.overrides.characters.billy = {
      'benefits.damageBonus': {
        value: 1.5,
        baseAtEdit: undefined,
        editedAt: '2026-12-05T00:00:00.000Z',
      },
    };

    firestoreMocks.setDoc.mockResolvedValueOnce(undefined);
    const writtenBytes = await writeCloudUserProfile('uid-1', validProfile, mockDb);
    expect(writtenBytes).toBeLessThan(MAX_FIRESTORE_PROFILE_BYTES);
    expect(firestoreMocks.doc).toHaveBeenCalledWith(mockDb, 'users', 'uid-1');
    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
    const writtenDoc = firestoreMocks.setDoc.mock.calls[0]?.[1] as UserProfile;
    expect(
      Object.hasOwn(writtenDoc.overrides.characters.billy!['benefits.damageBonus']!, 'baseAtEdit')
    ).toBe(false);

    // Oversized profile rejects BEFORE calling setDoc
    const huge = createDefaultUserProfile('2026-12-05T00:00:00.000Z');
    huge.overrides.characters.nicole = {
      tags: { value: ['x'.repeat(205_000)], baseAtEdit: [], editedAt: '2026-12-05T00:00:00.000Z' },
    };
    await expect(writeCloudUserProfile('uid-1', huge, mockDb)).rejects.toThrow(
      ProfileSizeLimitError
    );
    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);

    // readCloudUserProfile migrates legacy doc fields automatically
    firestoreMocks.getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        schemaVersion: 1,
        theme: 'dark',
        builtIds: ['nicole'],
        overrides: {
          characters: {
            nicole: {
              'benefits.dmgBonus': {
                value: 2,
                baseAtEdit: null,
                editedAt: '2026-12-01T00:00:00.000Z',
              },
            },
          },
        },
      }),
    });
    const readRes = await readCloudUserProfile('uid-1', mockDb);
    expect(readRes.exists).toBe(true);
    expect(readRes.profile?.overrides.characters.nicole?.['benefits.damageBonus']?.value).toBe(2);
    expect(readRes.warnings.some((w) => w.includes('benefits.dmgBonus'))).toBe(true);

    // subscribeCloudUserProfile ignores hasPendingWrites echoes and passes server snapshots
    const remoteHandler = vi.fn();
    firestoreMocks.onSnapshot.mockImplementationOnce(
      (_ref: unknown, onNext: (snap: unknown) => void) => {
        onNext({
          metadata: { hasPendingWrites: true },
          exists: () => true,
          data: () => validProfile,
        });
        onNext({
          metadata: { hasPendingWrites: false },
          exists: () => true,
          data: () => validProfile,
        });
        return () => {};
      }
    );
    subscribeCloudUserProfile('uid-1', { onRemoteProfile: remoteHandler }, mockDb);
    expect(remoteHandler).toHaveBeenCalledTimes(1);
  });
});

describe('Debounced 1-doc Firestore Sync Controller', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('merges on sign-in, debounces rapid writes (~800ms), handles remote snapshots, and blocks oversized writes', async () => {
    let localProfile: UserProfile = {
      ...createDefaultUserProfile('2026-12-05T00:00:00.000Z'),
      builtIds: ['miyabi'],
      theme: 'light',
    };
    const cloudProfile: UserProfile = {
      ...createDefaultUserProfile('2026-12-04T00:00:00.000Z'),
      builtIds: ['nicole'],
      theme: 'dark',
    };

    const statuses: SyncStatus[] = [];
    const errors: Array<string | null> = [];
    const writes: UserProfile[] = [];
    let remoteCallback: ((p: UserProfile, warnings: string[]) => void) | undefined;

    const controller = createFirestoreSyncController(
      'user-123',
      {
        getLocalProfile: () => localProfile,
        onProfileSyncedFromCloud: (next) => {
          localProfile = next;
        },
        onStatusChange: (status, err) => {
          statuses.push(status);
          errors.push(err);
        },
      },
      {
        debounceMs: DEFAULT_SYNC_DEBOUNCE_MS,
        readProfile: async () => ({ exists: true, profile: cloudProfile, warnings: [] }),
        writeProfile: async (_uid, p) => {
          writes.push(p);
          return getProfileUtf8ByteSize(p);
        },
        subscribeProfile: (_uid, handlers) => {
          remoteCallback = handlers.onRemoteProfile;
          return () => {
            remoteCallback = undefined;
          };
        },
      }
    );

    await controller.start();

    expect(localProfile.builtIds).toEqual(['nicole', 'miyabi']);
    expect(localProfile.theme).toBe('light');
    expect(writes).toHaveLength(1);
    expect(statuses[statuses.length - 1]).toBe('synced');

    // Rapid edits coalesce into a single debounced write after 800ms
    controller.scheduleWrite({ ...localProfile, builtIds: ['nicole', 'miyabi', 'anby'] });
    controller.scheduleWrite({
      ...localProfile,
      builtIds: ['nicole', 'miyabi', 'anby', 'lycaon'],
    });

    await vi.advanceTimersByTimeAsync(799);
    expect(writes).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(writes).toHaveLength(2);
    expect(writes[1]?.builtIds).toEqual(['nicole', 'miyabi', 'anby', 'lycaon']);

    // Remote snapshot from another device updates local state without triggering writeback
    const remoteUpdate: UserProfile = {
      ...writes[1]!,
      builtIds: ['nicole', 'miyabi', 'anby', 'lycaon', 'vivian'],
    };
    remoteCallback?.(remoteUpdate, []);
    expect(localProfile.builtIds).toContain('vivian');
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes).toHaveLength(2);

    // Oversized write fails immediately before hitting Firestore writeProfile
    const huge: UserProfile = {
      ...localProfile,
      overrides: {
        characters: {
          nicole: {
            tags: {
              value: ['a'.repeat(205_000)],
              baseAtEdit: [],
              editedAt: '2026-12-05T00:00:00.000Z',
            },
          },
        },
      },
    };
    controller.scheduleWrite(huge);
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes).toHaveLength(2);
    expect(statuses[statuses.length - 1]).toBe('error');
    expect(errors[errors.length - 1]).toContain('200,000');

    controller.dispose();
  });

  it('adopts existing cloud profile verbatim for a pristine fresh guest without clobbering investments or theme or writing back', async () => {
    let localProfile: UserProfile = createFreshGuestUserProfile('2026-12-15T00:00:00.000Z');
    let isPristineGuest = true;
    const cloudProfile: UserProfile = {
      ...createDefaultUserProfile('2026-12-14T00:00:00.000Z'),
      theme: 'light',
      builtIds: ['miyabi', 'nicole', 'pyrois', 'vivian', 'lycaon'],
      // Sparse cloud representation:
      // - nicole, pyrois omitted => canonical M6W5
      // - vivian omitted => canonical M0W0P6
      // - lycaon mindscape 4 only => M4W1P6
      // - miyabi M2W1 explicit
      investments: {
        lycaon: { mindscape: 4 },
        miyabi: { mindscape: 2, wEnginePhase: 1, hasSigWEngine: true },
      },
    };

    const writes: UserProfile[] = [];
    const statuses: SyncStatus[] = [];

    const controller = createFirestoreSyncController(
      'user-existing',
      {
        getLocalProfile: () => localProfile,
        isPristineGuest: () => isPristineGuest,
        onProfileSyncedFromCloud: (next) => {
          isPristineGuest = false;
          localProfile = next;
        },
        onStatusChange: (status) => {
          statuses.push(status);
        },
      },
      {
        freshGuestSeedInvestments: buildFreshGuestSeedInvestments(),
        readProfile: async () => ({ exists: true, profile: cloudProfile, warnings: [] }),
        writeProfile: async (_uid, p) => {
          writes.push(p);
          return getProfileUtf8ByteSize(p);
        },
        subscribeProfile: () => () => {},
      }
    );

    await controller.start();

    expect(writes).toHaveLength(0);
    expect(isPristineGuest).toBe(false);
    expect(localProfile.theme).toBe('light');
    expect(localProfile.builtIds).toEqual(cloudProfile.builtIds);
    expect(localProfile.investments).toEqual(cloudProfile.investments);
    expect(localProfile.investments?.nicole).toBeUndefined();
    expect(localProfile.investments?.pyrois).toBeUndefined();
    expect(localProfile.investments?.vivian).toBeUndefined();
    expect(statuses[statuses.length - 1]).toBe('synced');

    controller.dispose();
  });

  it('ignores untouched fresh-guest zero seeds when a guest with light edits signs into an existing cloud profile', async () => {
    const freshGuest = createFreshGuestUserProfile('2026-12-15T00:00:00.000Z');
    // Simulate a guest who dismissed changelog, marked an agent built, and customized
    // miyabi + nicole mindscape (leaving nicole W-Engine and all other seeds at 0)
    let localProfile: UserProfile = {
      ...freshGuest,
      theme: 'light',
      builtIds: ['sunbringer'],
      investments: {
        ...(freshGuest.investments ?? {}),
        nicole: { mindscape: 4, wEnginePhase: 0, hasSigWEngine: false },
        sunbringer: { wEnginePhase: 1, hasSigWEngine: true },
      },
    };
    const cloudProfile: UserProfile = {
      ...createDefaultUserProfile('2026-12-14T00:00:00.000Z'),
      theme: 'dark',
      builtIds: ['miyabi', 'nicole', 'pyrois', 'vivian', 'lycaon'],
      investments: {
        lycaon: { mindscape: 4 },
        miyabi: { mindscape: 2, wEnginePhase: 1, hasSigWEngine: true },
      },
    };

    const writes: UserProfile[] = [];
    const controller = createFirestoreSyncController(
      'user-partial-guest',
      {
        getLocalProfile: () => localProfile,
        isPristineGuest: () => false,
        onProfileSyncedFromCloud: (next) => {
          localProfile = next;
        },
        onStatusChange: () => {},
      },
      {
        freshGuestSeedInvestments: buildFreshGuestSeedInvestments(),
        readProfile: async () => ({ exists: true, profile: cloudProfile, warnings: [] }),
        writeProfile: async (_uid, p) => {
          writes.push(p);
          return getProfileUtf8ByteSize(p);
        },
        subscribeProfile: () => () => {},
      }
    );

    await controller.start();

    expect(writes).toHaveLength(1);
    expect(localProfile.builtIds).toEqual([
      'miyabi',
      'nicole',
      'pyrois',
      'vivian',
      'lycaon',
      'sunbringer',
    ]);
    // Untouched 0 seeds did NOT clobber cloud baseline M6W5 / P6 / M4W1P6
    expect(localProfile.investments?.pyrois).toBeUndefined();
    expect(localProfile.investments?.vivian).toBeUndefined();
    expect(localProfile.investments?.lycaon).toEqual({ mindscape: 4 });
    expect(localProfile.investments?.miyabi).toEqual({
      mindscape: 2,
      wEnginePhase: 1,
      hasSigWEngine: true,
    });
    // Non-seed guest investment edits WERE preserved without clobbering Nicole's W-Engine
    expect(localProfile.investments?.nicole).toEqual({ mindscape: 4 });
    expect(localProfile.investments?.sunbringer).toEqual({
      wEnginePhase: 1,
      hasSigWEngine: true,
    });

    controller.dispose();
  });

  it('preserves fresh-guest M0W0/P0 seeds when creating a brand-new cloud profile', async () => {
    const localProfile = createFreshGuestUserProfile('2026-12-15T00:00:00.000Z');
    const writes: UserProfile[] = [];

    const controller = createFirestoreSyncController(
      'user-brand-new',
      {
        getLocalProfile: () => localProfile,
        isPristineGuest: () => true,
        onProfileSyncedFromCloud: () => {},
        onStatusChange: () => {},
      },
      {
        freshGuestSeedInvestments: buildFreshGuestSeedInvestments(),
        readProfile: async () => ({ exists: false, profile: null, warnings: [] }),
        writeProfile: async (_uid, p) => {
          writes.push(p);
          return getProfileUtf8ByteSize(p);
        },
        subscribeProfile: () => () => {},
      }
    );

    await controller.start();

    expect(writes).toHaveLength(1);
    expect(writes[0]?.investments?.nicole).toEqual({
      mindscape: 0,
      wEnginePhase: 0,
      hasSigWEngine: false,
    });
    expect(writes[0]?.investments?.vivian).toEqual({ potential: 0 });

    controller.dispose();
  });

  it('preserves an authenticated user intentional M0W0/P0 pending edit during remote snapshot conflicts', async () => {
    let localProfile: UserProfile = {
      ...createDefaultUserProfile('2026-12-14T00:00:00.000Z'),
      builtIds: ['nicole', 'vivian'],
    };
    let remoteCallback: ((p: UserProfile, warnings: string[]) => void) | undefined;

    const controller = createFirestoreSyncController(
      'user-authenticated',
      {
        getLocalProfile: () => localProfile,
        isPristineGuest: () => false,
        onProfileSyncedFromCloud: (next) => {
          localProfile = next;
        },
        onStatusChange: () => {},
      },
      {
        debounceMs: DEFAULT_SYNC_DEBOUNCE_MS,
        freshGuestSeedInvestments: buildFreshGuestSeedInvestments(),
        readProfile: async () => ({ exists: true, profile: localProfile, warnings: [] }),
        writeProfile: async (_uid, p) => getProfileUtf8ByteSize(p),
        subscribeProfile: (_uid, handlers) => {
          remoteCallback = handlers.onRemoteProfile;
          return () => {
            remoteCallback = undefined;
          };
        },
      }
    );

    await controller.start();

    // Authenticated user intentionally sets Nicole to M0W0 and Vivian to P0 while a write is pending
    const intentionalZeroEdit: UserProfile = {
      ...localProfile,
      investments: {
        nicole: { mindscape: 0, wEnginePhase: 0, hasSigWEngine: false },
        vivian: { potential: 0 },
      },
    };
    controller.scheduleWrite(intentionalZeroEdit);

    // Concurrent remote snapshot adds another built agent without those investment edits
    remoteCallback?.(
      {
        ...localProfile,
        builtIds: ['nicole', 'vivian', 'miyabi'],
      },
      []
    );

    expect(localProfile.builtIds).toEqual(['nicole', 'vivian', 'miyabi']);
    expect(localProfile.investments?.nicole).toEqual({
      mindscape: 0,
      wEnginePhase: 0,
      hasSigWEngine: false,
    });
    expect(localProfile.investments?.vivian).toEqual({ potential: 0 });

    controller.dispose();
  });
});

describe('Firebase Auth Flows (Google, Email Link, Phone SMS)', () => {
  const originalLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  it('supports Google Sign-In via popup, falls back to redirect when blocked, and resolves same-origin authDomain on Firebase Hosting', async () => {
    const { signInWithGoogle, completeGoogleRedirectSignIn } = await import('@/services/auth');
    const { resolveAuthDomain } = await import('@/services/firebase');
    const mockAuth = { app: {} } as never;

    expect(resolveAuthDomain('zzz-team-optimizer.web.app')).toBe('zzz-team-optimizer.web.app');
    expect(resolveAuthDomain('zzz-team-optimizer.firebaseapp.com')).toBe(
      'zzz-team-optimizer.firebaseapp.com'
    );
    expect(resolveAuthDomain('localhost')).toBe('zzz-team-optimizer.firebaseapp.com');
    expect(resolveAuthDomain(undefined)).toBe('zzz-team-optimizer.firebaseapp.com');

    const fakeCred = { user: { uid: 'g-1' } } as never;
    firebaseAuthMocks.signInWithPopup.mockResolvedValueOnce(fakeCred);
    const res1 = await signInWithGoogle({ auth: mockAuth });
    expect(res1).toBe(fakeCred);
    expect(firebaseAuthMocks.signInWithRedirect).not.toHaveBeenCalled();

    // Popup blocked -> triggers redirect fallback and returns null
    firebaseAuthMocks.signInWithPopup.mockRejectedValueOnce({ code: 'auth/popup-blocked' });
    firebaseAuthMocks.signInWithRedirect.mockResolvedValueOnce(undefined);
    const res2 = await signInWithGoogle({ auth: mockAuth });
    expect(res2).toBeNull();
    expect(firebaseAuthMocks.signInWithRedirect).toHaveBeenCalledTimes(1);

    // Explicit forceRedirect -> skips popup
    firebaseAuthMocks.signInWithRedirect.mockResolvedValueOnce(undefined);
    const res3 = await signInWithGoogle({ auth: mockAuth, forceRedirect: true });
    expect(res3).toBeNull();
    expect(firebaseAuthMocks.signInWithRedirect).toHaveBeenCalledTimes(2);

    firebaseAuthMocks.getRedirectResult.mockResolvedValueOnce(fakeCred);
    expect(await completeGoogleRedirectSignIn(mockAuth)).toBe(fakeCred);
  });

  it('supports Email Link passwordless sign-in with localStorage and cross-device fallback email callback', async () => {
    const {
      PENDING_EMAIL_STORAGE_KEY,
      completeEmailLinkSignIn,
      isEmailSignInLink,
      sendEmailSignInLink,
    } = await import('@/services/auth');
    const mockAuth = { app: {} } as never;

    firebaseAuthMocks.sendSignInLinkToEmail.mockResolvedValueOnce(undefined);
    await sendEmailSignInLink('proxy@new-eridu.dev', {
      auth: mockAuth,
      actionCodeSettings: { url: 'https://zzz-team-optimizer.web.app/auth' },
    });

    expect(globalThis.localStorage.getItem(PENDING_EMAIL_STORAGE_KEY)).toBe(
      'proxy@new-eridu.dev'
    );

    firebaseAuthMocks.isSignInWithEmailLink.mockReturnValue(true);
    expect(isEmailSignInLink('https://zzz-team-optimizer.web.app/?oobCode=123', mockAuth)).toBe(
      true
    );

    const emailCred = { user: { uid: 'e-1', email: 'proxy@new-eridu.dev' } } as never;
    firebaseAuthMocks.signInWithEmailLink.mockResolvedValueOnce(emailCred);
    const sameDeviceRes = await completeEmailLinkSignIn(
      'https://zzz-team-optimizer.web.app/?oobCode=123',
      undefined,
      mockAuth
    );
    expect(sameDeviceRes).toBe(emailCred);
    expect(globalThis.localStorage.getItem(PENDING_EMAIL_STORAGE_KEY)).toBeNull();

    // Cross-device: localStorage empty -> invokes getFallbackEmail callback
    const fallbackCred = { user: { uid: 'e-2', email: 'other@new-eridu.dev' } } as never;
    firebaseAuthMocks.signInWithEmailLink.mockResolvedValueOnce(fallbackCred);
    const getFallbackEmail = vi.fn(async () => 'other@new-eridu.dev');
    const crossDeviceRes = await completeEmailLinkSignIn(
      {
        emailLink: 'https://zzz-team-optimizer.web.app/?oobCode=456',
        getFallbackEmail,
        auth: mockAuth,
      }
    );
    expect(getFallbackEmail).toHaveBeenCalledTimes(1);
    expect(firebaseAuthMocks.signInWithEmailLink).toHaveBeenLastCalledWith(
      mockAuth,
      'other@new-eridu.dev',
      'https://zzz-team-optimizer.web.app/?oobCode=456'
    );
    expect(crossDeviceRes).toBe(fallbackCred);
  });

  it('supports Phone SMS OTP sign-in via createRecaptchaVerifier, sendPhoneOtp, and confirmPhoneOtp', async () => {
    const { confirmPhoneOtp, createRecaptchaVerifier, sendPhoneOtp } = await import(
      '@/services/auth'
    );
    const mockAuth = { app: {} } as never;

    const verifier = createRecaptchaVerifier('recaptcha-container', {
      size: 'invisible',
      auth: mockAuth,
    });
    expect(firebaseAuthMocks.RecaptchaVerifier).toHaveBeenCalledWith(
      mockAuth,
      'recaptcha-container',
      { size: 'invisible' }
    );

    const mockUserCred = { user: { uid: 'p-1', phoneNumber: '+15551234567' } } as never;
    const mockConfirm = vi.fn().mockResolvedValueOnce(mockUserCred);
    const mockConfirmationResult = { verificationId: 'v-1', confirm: mockConfirm };
    firebaseAuthMocks.signInWithPhoneNumber.mockResolvedValueOnce(mockConfirmationResult);

    const confirmation = await sendPhoneOtp('+15551234567', verifier, mockAuth);
    expect(firebaseAuthMocks.signInWithPhoneNumber).toHaveBeenCalledWith(
      mockAuth,
      '+15551234567',
      verifier
    );

    const cred = await confirmPhoneOtp(confirmation, ' 123456 ');
    expect(mockConfirm).toHaveBeenCalledWith('123456');
    expect(cred).toBe(mockUserCred);
  });
});

describe('State Provider, Hooks & Theme Resolution', () => {
  it('resolves dark, light, and system themes accurately', () => {
    expect(resolveThemePreference('dark', true)).toBe('dark');
    expect(resolveThemePreference('light', false)).toBe('light');
    expect(resolveThemePreference('system', true)).toBe('light');
    expect(resolveThemePreference('system', false)).toBe('dark');
  });

  it('hydrates UserProfileProvider and provides useUserProfile, useMergedCharacters, and useAuthSync hooks', () => {
    const initial = createDefaultUserProfile('2026-12-05T00:00:00.000Z');
    initial.builtIds = ['nicole', 'miyabi'];
    initial.overrides.characters.nicole = {
      baseStrength: {
        value: 3.5,
        baseAtEdit: 2.5,
        editedAt: '2026-12-05T00:00:00.000Z',
      },
    };

    function Probe() {
      const { builtIds, resolvedTheme, theme } = useUserProfile();
      const { charactersById, customizedFieldsByChar, conflictCount } = useMergedCharacters();
      const { isGuest, syncStatus, maxProfileByteSize } = useAuthSync();

      return createElement(
        'div',
        null,
        `${theme}|${resolvedTheme}|${builtIds.join(',')}|${charactersById.get('nicole')?.baseStrength}|${customizedFieldsByChar.nicole?.join(',')}|${conflictCount}|${isGuest}|${syncStatus}|${maxProfileByteSize}`
      );
    }

    const html = renderToString(
      createElement(UserProfileProvider, {
        initialProfile: initial,
        enableFirebaseSync: false,
        children: createElement(Probe),
      })
    );

    expect(html).toContain('dark|dark|nicole,miyabi|3.5|baseStrength|0|true|guest|200000');
  });

  it('seeds createFreshGuestUserProfile with M0W0 and P0 across canonical agents without mutating createDefaultUserProfile', () => {
    const schemaDefault = createDefaultUserProfile('2026-12-08T00:00:00.000Z');
    expect(schemaDefault.investments).toBeUndefined();

    const freshGuest = createFreshGuestUserProfile('2026-12-08T00:00:00.000Z');
    for (const id of [
      'lycaon',
      'nekomata',
      'rina',
      'koleda',
      'grace',
      'soldier-11',
    ]) {
      expect(freshGuest.investments?.[id]).toEqual({
        mindscape: 0,
        wEnginePhase: 0,
        hasSigWEngine: false,
        potential: 0,
      });
    }
    for (const id of ['nicole', 'pyrois']) {
      expect(freshGuest.investments?.[id]).toEqual({
        mindscape: 0,
        wEnginePhase: 0,
        hasSigWEngine: false,
      });
    }
    for (const id of [
      'ellen',
      'soldier-0-anby',
      'burnice',
      'harumasa',
      'jane-doe',
      'ju-fufu',
      'vivian',
    ]) {
      expect(freshGuest.investments?.[id]).toEqual({
        potential: 0,
      });
    }
    expect(freshGuest.investments?.['miyabi']).toBeUndefined();
  });
});
