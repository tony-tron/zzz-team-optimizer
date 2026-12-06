import {
  GoogleAuthProvider,
  RecaptchaVerifier,
  getRedirectResult,
  isSignInWithEmailLink as firebaseIsSignInWithEmailLink,
  onAuthStateChanged,
  sendSignInLinkToEmail as firebaseSendSignInLinkToEmail,
  signInWithEmailLink as firebaseSignInWithEmailLink,
  signInWithPhoneNumber,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type ActionCodeSettings,
  type ApplicationVerifier,
  type Auth,
  type ConfirmationResult,
  type Unsubscribe,
  type User,
  type UserCredential,
} from 'firebase/auth';
import { getFirebaseAuth } from './firebase';

export const PENDING_EMAIL_STORAGE_KEY = 'zzz_pending_email_signin';

const POPUP_FALLBACK_ERROR_CODES = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
  'auth/web-storage-unsupported',
]);

export interface GoogleSignInOptions {
  forceRedirect?: boolean;
  auth?: Auth;
}

export interface SendEmailSignInLinkOptions {
  actionCodeSettings?: Partial<ActionCodeSettings>;
  auth?: Auth;
}

export interface CompleteEmailLinkSignInOptions {
  emailLink?: string;
  getFallbackEmail?: () => string | null | Promise<string | null>;
  auth?: Auth;
}

export interface RecaptchaVerifierOptions {
  size?: 'invisible' | 'normal' | 'compact';
  callback?: () => void;
  expiredCallback?: () => void;
  auth?: Auth;
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function getFirebaseErrorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function isLikelyMobileOrStandaloneBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent ?? '';
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const isStandalone =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return isMobileUa && isStandalone;
}

export function getPendingEmailForSignIn(): string | null {
  const storage = getSafeLocalStorage();
  if (!storage) return null;
  try {
    const value = storage.getItem(PENDING_EMAIL_STORAGE_KEY);
    return value && value.trim().length > 0 ? value.trim() : null;
  } catch {
    return null;
  }
}

export function setPendingEmailForSignIn(email: string): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;
  try {
    storage.setItem(PENDING_EMAIL_STORAGE_KEY, email.trim());
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function clearPendingEmailForSignIn(): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(PENDING_EMAIL_STORAGE_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Signs in with Google via `signInWithPopup`, automatically falling back to
 * `signInWithRedirect` on popup-blocked or mobile standalone PWA environments.
 * Returns `null` when a redirect flow has been initiated.
 */
export async function signInWithGoogle(
  options: GoogleSignInOptions = {}
): Promise<UserCredential | null> {
  const auth = options.auth ?? getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  if (options.forceRedirect || isLikelyMobileOrStandaloneBrowser()) {
    await signInWithRedirect(auth, provider);
    return null;
  }

  try {
    return await signInWithPopup(auth, provider);
  } catch (error) {
    const code = getFirebaseErrorCode(error);
    if (code && POPUP_FALLBACK_ERROR_CODES.has(code)) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw error;
  }
}

/**
 * Completes a pending OAuth redirect sign-in on page load, if present.
 */
export async function completeGoogleRedirectSignIn(
  auth: Auth = getFirebaseAuth()
): Promise<UserCredential | null> {
  return getRedirectResult(auth);
}

/**
 * Sends a passwordless email sign-in link and stores the email in `localStorage`
 * so the same device can complete sign-in without re-prompting.
 */
export async function sendEmailSignInLink(
  email: string,
  options: SendEmailSignInLinkOptions = {}
): Promise<void> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }

  const auth = options.auth ?? getFirebaseAuth();
  const fallbackUrl =
    typeof window !== 'undefined' && window.location
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://zzz-team-optimizer.web.app/';

  const actionCodeSettings: ActionCodeSettings = {
    url: fallbackUrl,
    handleCodeInApp: true,
    ...options.actionCodeSettings,
  };

  await firebaseSendSignInLinkToEmail(auth, cleanEmail, actionCodeSettings);
  setPendingEmailForSignIn(cleanEmail);
}

/**
 * Checks whether the given URL (or `window.location.href`) is a Firebase email sign-in link.
 */
export function isEmailSignInLink(
  emailLink?: string,
  auth: Auth = getFirebaseAuth()
): boolean {
  const targetUrl =
    emailLink ??
    (typeof window !== 'undefined' && window.location ? window.location.href : '');
  if (!targetUrl) return false;
  return firebaseIsSignInWithEmailLink(auth, targetUrl);
}

/**
 * Completes a passwordless email-link sign-in. Reads the pending email from `localStorage`,
 * or invokes `getFallbackEmail` when opened on a different device/browser.
 */
export async function completeEmailLinkSignIn(
  urlOrOptions?: string | CompleteEmailLinkSignInOptions,
  getFallbackEmailArg?: () => string | null | Promise<string | null>,
  authArg?: Auth
): Promise<UserCredential | null> {
  const opts: CompleteEmailLinkSignInOptions =
    typeof urlOrOptions === 'string' || urlOrOptions === undefined
      ? {
          emailLink: urlOrOptions,
          getFallbackEmail: getFallbackEmailArg,
          auth: authArg,
        }
      : urlOrOptions;

  const auth = opts.auth ?? getFirebaseAuth();
  const targetUrl =
    opts.emailLink ??
    (typeof window !== 'undefined' && window.location ? window.location.href : '');

  if (!targetUrl || !firebaseIsSignInWithEmailLink(auth, targetUrl)) {
    return null;
  }

  let email = getPendingEmailForSignIn();
  if (!email && opts.getFallbackEmail) {
    const provided = await opts.getFallbackEmail();
    email = provided && provided.trim().length > 0 ? provided.trim() : null;
  }

  if (!email) {
    throw new Error(
      'Email address is required to complete email-link sign-in on a new device.'
    );
  }

  const credential = await firebaseSignInWithEmailLink(auth, email, targetUrl);
  clearPendingEmailForSignIn();
  return credential;
}

/**
 * Creates a Firebase Phone Auth `RecaptchaVerifier` bound to the given DOM container or element ID.
 */
export function createRecaptchaVerifier(
  containerOrId: HTMLElement | string,
  options: RecaptchaVerifierOptions = {}
): RecaptchaVerifier {
  const auth = options.auth ?? getFirebaseAuth();
  return new RecaptchaVerifier(auth, containerOrId, {
    size: options.size ?? 'invisible',
    ...(options.callback ? { callback: options.callback } : {}),
    ...(options.expiredCallback ? { 'expired-callback': options.expiredCallback } : {}),
  });
}

/**
 * Sends a Phone SMS OTP verification code using an initialized `ApplicationVerifier`
 * (typically from `createRecaptchaVerifier`).
 */
export async function sendPhoneOtp(
  phoneNumber: string,
  verifier: ApplicationVerifier,
  auth: Auth = getFirebaseAuth()
): Promise<ConfirmationResult> {
  const cleanPhone = phoneNumber.trim();
  if (!cleanPhone.startsWith('+') || cleanPhone.length < 6) {
    throw new Error(
      'Phone number must be in E.164 format including country code (e.g. +15551234567).'
    );
  }
  return signInWithPhoneNumber(auth, cleanPhone, verifier);
}

/**
 * Verifies the 6-digit SMS OTP code and returns the authenticated `UserCredential` (with `.user`).
 */
export async function confirmPhoneOtp(
  confirmationResult: ConfirmationResult,
  verificationCode: string
): Promise<UserCredential> {
  const cleanCode = verificationCode.trim();
  if (!cleanCode) {
    throw new Error('Verification code is required.');
  }
  return confirmationResult.confirm(cleanCode);
}

export function subscribeToAuthState(
  callback: (user: User | null) => void,
  auth: Auth = getFirebaseAuth()
): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

export async function signOutUser(auth: Auth = getFirebaseAuth()): Promise<void> {
  await signOut(auth);
}
