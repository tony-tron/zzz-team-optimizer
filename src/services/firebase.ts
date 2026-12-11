import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics';
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

const DEFAULT_AUTH_DOMAIN = 'zzz-team-optimizer.firebaseapp.com';
const FIREBASE_HOSTING_DOMAINS = new Set([
  'zzz-team-optimizer.web.app',
  'zzz-team-optimizer.firebaseapp.com',
]);

export function resolveAuthDomain(
  hostname: string | undefined = typeof window !== 'undefined'
    ? window.location?.hostname
    : undefined
): string {
  if (hostname && FIREBASE_HOSTING_DOMAINS.has(hostname)) {
    return hostname;
  }
  return DEFAULT_AUTH_DOMAIN;
}

export const firebaseConfig = {
  apiKey: 'AIzaSyA0p_ZzASmTosK2ataBO2CLJHnA9G6Bz6s',
  authDomain: resolveAuthDomain(),
  projectId: 'zzz-team-optimizer',
  storageBucket: 'zzz-team-optimizer.firebasestorage.app',
  messagingSenderId: '402395536518',
  appId: '1:402395536518:web:7a268ad9e5174662c34507',
  measurementId: 'G-WE0N9Q88TX',
} as const;

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let cachedAnalytics: Analytics | null = null;
let analyticsInitPromise: Promise<Analytics | null> | null = null;

export function getFirebaseApp(): FirebaseApp {
  if (cachedApp) return cachedApp;
  cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  return cachedApp;
}

export function getFirebaseAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(getFirebaseApp());
  return cachedAuth;
}

export function getFirebaseDb(): Firestore {
  if (cachedDb) return cachedDb;
  cachedDb = getFirestore(getFirebaseApp());
  return cachedDb;
}

export function initFirebaseAnalytics(): Promise<Analytics | null> {
  if (cachedAnalytics) return Promise.resolve(cachedAnalytics);
  if (analyticsInitPromise) return analyticsInitPromise;
  if (typeof window === 'undefined') {
    return Promise.resolve(null);
  }
  analyticsInitPromise = isSupported()
    .then((supported) => {
      if (!supported) return null;
      cachedAnalytics = getAnalytics(getFirebaseApp());
      return cachedAnalytics;
    })
    .catch(() => null);
  return analyticsInitPromise;
}
