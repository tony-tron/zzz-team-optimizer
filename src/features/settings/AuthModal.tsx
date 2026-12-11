import { useEffect, useId, useRef, useState, type FormEvent, type JSX } from 'react';
import type { ConfirmationResult, RecaptchaVerifier } from 'firebase/auth';
import { Badge, Button, Modal } from '@/components/ui';
import {
  CheckIcon,
  CloudCheckIcon,
  InfoIcon,
  SyncIcon,
  WarningIcon,
} from '@/icons';
import { useAuthSync, useUserProfile } from '@/state';

export interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return String(err || 'Authentication request failed.');
}

function formatByteProgress(bytes: number, maxBytes: number): string {
  const kb = (bytes / 1000).toFixed(1);
  const maxKb = (maxBytes / 1000).toFixed(0);
  return `${kb} KB / ${maxKb} KB`;
}

export function AuthModal({ isOpen, onClose }: AuthModalProps): JSX.Element {
  const authSync = useAuthSync();
  const { builtIds, profile } = useUserProfile();

  const recaptchaId = useId().replace(/:/g, '_');
  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Email Link state
  const [emailInput, setEmailInput] = useState<string>('');
  const [emailSentTo, setEmailSentTo] = useState<string | null>(null);

  // Phone SMS state
  const [phoneInput, setPhoneInput] = useState<string>('');
  const [otpInput, setOtpInput] = useState<string>('');
  const [confirmationResult, setConfirmationResult] =
    useState<ConfirmationResult | null>(null);

  const clearRecaptcha = () => {
    if (recaptchaVerifierRef.current) {
      try {
        recaptchaVerifierRef.current.clear();
      } catch {
        // Ignore cleanup errors if already disposed
      }
      recaptchaVerifierRef.current = null;
    }
    if (recaptchaContainerRef.current) {
      recaptchaContainerRef.current.innerHTML = '';
    }
  };

  useEffect(() => {
    if (!isOpen) {
      clearRecaptcha();
      setErrorMessage(null);
      setStatusMessage(null);
      setBusyAction(null);
    }
    return () => {
      clearRecaptcha();
    };
  }, [isOpen]);

  const customizedCharsCount = Object.keys(profile.overrides.characters).length;

  const handleGoogleSignIn = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('google');
    try {
      const cred = await authSync.signInWithGoogle();
      if (cred) {
        setStatusMessage('Signed in with Google. Merging local profile with cloud...');
        onClose();
      } else {
        setStatusMessage('Redirecting to Google Sign-In...');
      }
    } catch (err) {
      setErrorMessage(formatErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendEmailLink = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('email');
    try {
      const clean = emailInput.trim();
      await authSync.sendEmailSignInLink(clean);
      setEmailSentTo(clean);
      setStatusMessage(
        `Passwordless sign-in link sent to ${clean}. Open that link on this or any device to complete sign-in.`
      );
    } catch (err) {
      setErrorMessage(formatErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendPhoneOtp = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('phone-send');
    try {
      clearRecaptcha();
      const target = recaptchaContainerRef.current ?? `recaptcha_${recaptchaId}`;
      const verifier = authSync.createRecaptchaVerifier(target, {
        size: 'invisible',
      });
      recaptchaVerifierRef.current = verifier;
      const result = await authSync.sendPhoneOtp(phoneInput.trim(), verifier);
      setConfirmationResult(result);
      setOtpInput('');
      setStatusMessage(`SMS verification code sent to ${phoneInput.trim()}.`);
    } catch (err) {
      clearRecaptcha();
      setErrorMessage(formatErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmPhoneOtp = async (event: FormEvent) => {
    event.preventDefault();
    if (!confirmationResult) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('phone-confirm');
    try {
      await authSync.confirmPhoneOtp(confirmationResult, otpInput.trim());
      clearRecaptcha();
      setConfirmationResult(null);
      setOtpInput('');
      onClose();
    } catch (err) {
      setErrorMessage(formatErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSignOut = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('signout');
    try {
      await authSync.signOut();
      setStatusMessage('Signed out. Local guest profile remains saved on this device.');
    } catch (err) {
      setErrorMessage(formatErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleFlushSync = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('sync');
    try {
      await authSync.flushSync();
      setStatusMessage('Cloud profile synchronized.');
    } catch (err) {
      setErrorMessage(formatErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      title={authSync.isGuest ? 'Sign In & Cloud Sync' : 'Cloud Account'}
      subtitle={
        authSync.isGuest
          ? 'Sync built agents, formula overrides, and custom presets across devices'
          : 'Firebase Auth + 1-doc Firestore profile sync'
      }
      footer={
        <Button variant="secondary" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-4">
        {/* Guest Merge & 200KB Policy Notice */}
        <div className="rounded-sm border border-[color-mix(in_srgb,var(--status-info)_40%,transparent)] bg-[color-mix(in_srgb,var(--status-info)_10%,transparent)] p-3 text-xs text-[var(--text-primary)]">
          <div className="flex items-start gap-2">
            <InfoIcon
              size={16}
              className="mt-0.5 shrink-0 text-[var(--status-info)]"
            />
            <div className="space-y-1">
              <p className="font-semibold text-[var(--status-info)]">
                Automatic Guest Merge &amp; Safe Cloud Storage
              </p>
              <p className="leading-relaxed text-[var(--text-secondary)]">
                Signing in merges your local Guest profile ({builtIds.length} built
                agents, {customizedCharsCount} customized agents) with your cloud
                profile—unioning built flags, keeping the newest per-field overrides,
                and preserving your current theme under{' '}
                <span className="font-mono-num">
                  {formatByteProgress(
                    authSync.profileByteSize,
                    authSync.maxProfileByteSize
                  )}
                </span>
                .
              </p>
            </div>
          </div>
        </div>

        {errorMessage || (authSync.isGuest ? authSync.syncError : null) ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-sm border border-[color-mix(in_srgb,var(--status-danger)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-danger)_12%,transparent)] p-3 text-xs text-[var(--status-danger)]"
          >
            <WarningIcon size={16} className="mt-0.5 shrink-0" />
            <span>{errorMessage ?? authSync.syncError}</span>
          </div>
        ) : null}

        {statusMessage ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-sm border border-[color-mix(in_srgb,var(--status-success)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-success)_12%,transparent)] p-3 text-xs text-[var(--status-success)]"
          >
            <CheckIcon size={16} className="mt-0.5 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        ) : null}

        {!authSync.isGuest && authSync.user ? (
          <div className="space-y-3 rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <CloudCheckIcon
                    size={16}
                    className="text-[var(--status-success)]"
                  />
                  <span className="font-display text-sm font-bold text-[var(--text-primary)]">
                    Signed In
                  </span>
                </div>
                <p className="mt-1 truncate text-sm font-medium text-[var(--text-primary)]">
                  {authSync.user.displayName ||
                    authSync.user.email ||
                    authSync.user.phoneNumber ||
                    authSync.user.uid}
                </p>
                <p className="font-mono-num mt-0.5 truncate text-xs text-[var(--text-muted)]">
                  UID: {authSync.user.uid}
                </p>
              </div>
              <Badge
                variant={
                  authSync.syncStatus === 'synced'
                    ? 'success'
                    : authSync.syncStatus === 'error'
                      ? 'danger'
                      : authSync.syncStatus === 'offline'
                        ? 'warning'
                        : 'info'
                }
                dot
              >
                {authSync.syncStatus.toUpperCase()}
              </Badge>
            </div>

            {authSync.lastSyncedAt ? (
              <p className="font-mono-num text-xs text-[var(--text-secondary)]">
                Last synced: {new Date(authSync.lastSyncedAt).toLocaleString()}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                variant="primary"
                size="sm"
                loading={busyAction === 'sync'}
                onClick={handleFlushSync}
                leftIcon={<SyncIcon size={14} />}
              >
                Sync Now
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={busyAction === 'signout'}
                onClick={handleSignOut}
              >
                Sign Out
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* 1. Google Sign-In */}
            <section className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                    1 · Google Account
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    One-click popup sign-in with automatic redirect fallback on mobile
                    PWAs.
                  </p>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  loading={busyAction === 'google'}
                  disabled={busyAction !== null && busyAction !== 'google'}
                  onClick={handleGoogleSignIn}
                >
                  Continue with Google
                </Button>
              </div>
            </section>

            {/* 2. Passwordless Email Link */}
            <section className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
              <h3 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                2 · Passwordless Email Link
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Receive a one-time sign-in link in your inbox—no password required.
              </p>

              {emailSentTo ? (
                <div className="mt-2.5 space-y-2 rounded-sm border border-[color-mix(in_srgb,var(--status-success)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-success)_10%,transparent)] p-3 text-xs">
                  <p className="font-semibold text-[var(--status-success)]">
                    Email link sent to <span className="font-mono-num">{emailSentTo}</span>
                  </p>
                  <p className="text-[var(--text-secondary)]">
                    Check your inbox and click the sign-in link. You can also send to a
                    different address below.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setEmailSentTo(null)}
                  >
                    Send Another Link
                  </Button>
                </div>
              ) : (
                <form
                  onSubmit={handleSendEmailLink}
                  className="mt-2.5 flex flex-col gap-2 sm:flex-row"
                >
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="proxy@example.com"
                    aria-label="Email address for passwordless sign-in"
                    className="st-touch-adaptive min-w-0 flex-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    loading={busyAction === 'email'}
                    disabled={busyAction !== null && busyAction !== 'email'}
                  >
                    Send Sign-In Link
                  </Button>
                </form>
              )}
            </section>

            {/* 3. Phone SMS OTP */}
            <section className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-xs font-bold tracking-wider text-[var(--text-primary)]">
                  3 · Phone SMS Verification
                </h3>
                <Badge variant="outline">E.164</Badge>
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Enter your number with country code (e.g.{' '}
                <code className="font-mono-num">+15551234567</code>). Protected by
                Firebase reCAPTCHA.
              </p>

              {/* Dedicated DOM container for Firebase RecaptchaVerifier */}
              <div
                id={`recaptcha_${recaptchaId}`}
                ref={recaptchaContainerRef}
                data-testid="phone-recaptcha-container"
                className="mt-1"
              />

              {!confirmationResult ? (
                <form
                  onSubmit={handleSendPhoneOtp}
                  className="mt-2.5 flex flex-col gap-2 sm:flex-row"
                >
                  <input
                    type="tel"
                    required
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="+15551234567"
                    aria-label="Phone number in E.164 format"
                    className="font-mono-num st-touch-adaptive min-w-0 flex-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    loading={busyAction === 'phone-send'}
                    disabled={busyAction !== null && busyAction !== 'phone-send'}
                  >
                    Send SMS OTP
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleConfirmPhoneOtp} className="mt-2.5 space-y-2.5">
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      maxLength={6}
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value)}
                      placeholder="6-digit OTP code"
                      aria-label="6-digit SMS verification code"
                      className="font-mono-num st-touch-adaptive min-w-0 flex-1 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm tracking-widest text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      loading={busyAction === 'phone-confirm'}
                      disabled={busyAction !== null && busyAction !== 'phone-confirm'}
                    >
                      Verify OTP
                    </Button>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                    <span>Sent to {phoneInput}</span>
                    <button
                      type="button"
                      onClick={() => {
                        clearRecaptcha();
                        setConfirmationResult(null);
                        setOtpInput('');
                      }}
                      className="text-[var(--accent-primary-text)] underline-offset-2 hover:underline"
                    >
                      Change number
                    </button>
                  </div>
                </form>
              )}
            </section>
          </div>
        )}
      </div>
    </Modal>
  );
}
