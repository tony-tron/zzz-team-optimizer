import { useSyncExternalStore } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export interface PwaInstallSnapshot {
  canInstall: boolean;
  isStandalone: boolean;
  isIosSafari: boolean;
  installing: boolean;
  installed: boolean;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installing = false;
let installed = false;
let initialized = false;
const listeners = new Set<() => void>();

let cachedSnapshot: PwaInstallSnapshot = computeSnapshot();

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mediaMatch =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return Boolean(mediaMatch || nav.standalone === true);
}

function detectIosSafari(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isWebKit = /WebKit/i.test(ua);
  const isCriOSOrFxiOS = /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return isIos && isWebKit && !isCriOSOrFxiOS;
}

function computeSnapshot(): PwaInstallSnapshot {
  const isStandalone = detectStandalone() || installed;
  return {
    canInstall: !isStandalone && deferredPrompt !== null,
    isStandalone,
    isIosSafari: detectIosSafari(),
    installing,
    installed,
  };
}

function notify(): void {
  cachedSnapshot = computeSnapshot();
  for (const listener of listeners) {
    listener();
  }
}

export function initPwaInstallListeners(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notify();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installing = false;
    installed = true;
    notify();
  });

  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(display-mode: standalone)');
    const onChange = () => notify();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
    }
  }
  notify();
}

export async function promptPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  installing = true;
  notify();
  try {
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    deferredPrompt = null;
    if (choice.outcome === 'accepted') {
      installed = true;
    }
    return choice.outcome;
  } finally {
    installing = false;
    notify();
  }
}

export function usePwaInstallStatus(): PwaInstallSnapshot {
  initPwaInstallListeners();
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => cachedSnapshot,
    () => cachedSnapshot
  );
}
