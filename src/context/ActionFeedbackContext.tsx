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
import {
  ConfirmActionModal,
  type ConfirmActionTone,
} from '@/components/ui/ActionConfirmModal';
import { Button } from '@/components/ui/Button';
import { CheckIcon, ResetIcon } from '@/icons';

export const ACTION_TOAST_AUTO_DISMISS_MS = 9000;
export const ACTION_TOAST_UNDONE_DISMISS_MS = 3000;

export interface ConfirmActionOptions {
  title: string;
  description: string;
  details?: readonly string[];
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmActionTone;
  onConfirm: () => void;
  undoLabel?: string;
  onUndo?: () => void;
}

export interface UndoToastOptions {
  message: string;
  onUndo?: () => void;
  undoneMessage?: string;
  durationMs?: number;
}

export interface ActionFeedbackContextValue {
  confirmAction: (options: ConfirmActionOptions) => void;
  showUndoToast: (options: UndoToastOptions) => void;
  dismissToast: () => void;
}

interface ActionToastState {
  id: number;
  message: string;
  status: 'active' | 'undone';
  onUndo?: () => void;
  undoneMessage?: string;
}

export interface ActionUndoToastProps {
  message: string;
  status?: 'active' | 'undone';
  onUndo?: () => void;
  onDismiss: () => void;
}

export function ActionUndoToast({
  message,
  status = 'active',
  onUndo,
  onDismiss,
}: ActionUndoToastProps): JSX.Element {
  const isUndone = status === 'undone';

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="action-undo-toast"
      data-toast-status={status}
      className={[
        'st-animate-sheet-up fixed bottom-20 md:bottom-5 right-4 left-4 sm:left-auto z-50 w-auto sm:w-full sm:max-w-md',
        'overflow-hidden rounded-sm border bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-2xl',
        isUndone
          ? 'border-[color-mix(in_srgb,var(--status-success)_55%,var(--border-strong))]'
          : 'border-[var(--border-strong)]',
      ].join(' ')}
    >
      <div
        className={[
          'flex flex-wrap items-center justify-between gap-2 border-l-4 px-3.5 py-2.5 sm:flex-nowrap',
          isUndone
            ? 'border-l-[var(--status-success)]'
            : 'border-l-[var(--accent-primary)]',
        ].join(' ')}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <CheckIcon
            size={16}
            className={[
              'shrink-0',
              isUndone
                ? 'text-[var(--status-success)]'
                : 'text-[var(--accent-primary-text)]',
            ].join(' ')}
          />
          <span className="min-w-0 flex-1 text-xs font-medium leading-snug text-[var(--text-primary)] sm:text-sm">
            {message}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!isUndone && onUndo ? (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<ResetIcon size={13} />}
              onClick={onUndo}
              data-testid="action-undo-toast-undo"
            >
              Undo
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            data-testid="action-undo-toast-dismiss"
            className="px-2 text-xs"
          >
            Dismiss
          </Button>
        </div>
      </div>
    </div>
  );
}

const FALLBACK_ACTION_FEEDBACK: ActionFeedbackContextValue = {
  confirmAction: (options) => {
    options.onConfirm();
  },
  showUndoToast: () => {},
  dismissToast: () => {},
};

const ActionFeedbackContext = createContext<ActionFeedbackContextValue>(
  FALLBACK_ACTION_FEEDBACK
);

export interface ActionFeedbackProviderProps {
  children: ReactNode;
}

export function ActionFeedbackProvider({
  children,
}: ActionFeedbackProviderProps): JSX.Element {
  const [pendingConfirm, setPendingConfirm] =
    useState<ConfirmActionOptions | null>(null);
  const [toast, setToast] = useState<ActionToastState | null>(null);

  const pendingConfirmRef = useRef<ConfirmActionOptions | null>(null);
  pendingConfirmRef.current = pendingConfirm;

  const toastRef = useRef<ActionToastState | null>(null);
  toastRef.current = toast;

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextToastIdRef = useRef(1);
  const undoneToastIdRef = useRef<number | null>(null);

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearToastTimer();
    };
  }, [clearToastTimer]);

  const dismissToast = useCallback(() => {
    clearToastTimer();
    setToast(null);
  }, [clearToastTimer]);

  const showUndoToast = useCallback(
    (options: UndoToastOptions) => {
      clearToastTimer();
      const id = nextToastIdRef.current++;
      const durationMs = options.durationMs ?? ACTION_TOAST_AUTO_DISMISS_MS;
      setToast({
        id,
        message: options.message,
        status: 'active',
        onUndo: options.onUndo,
        undoneMessage: options.undoneMessage,
      });

      if (durationMs > 0) {
        toastTimerRef.current = setTimeout(() => {
          setToast((prev) => (prev && prev.id === id ? null : prev));
          toastTimerRef.current = null;
        }, durationMs);
      }
    },
    [clearToastTimer]
  );

  const confirmAction = useCallback((options: ConfirmActionOptions) => {
    pendingConfirmRef.current = options;
    setPendingConfirm(options);
  }, []);

  const handleCancel = useCallback(() => {
    pendingConfirmRef.current = null;
    setPendingConfirm(null);
  }, []);

  const handleConfirm = useCallback(() => {
    const current = pendingConfirmRef.current;
    if (!current) return;
    pendingConfirmRef.current = null;
    setPendingConfirm(null);
    current.onConfirm();

    if (current.onUndo || current.undoLabel) {
      showUndoToast({
        message: current.undoLabel ?? `${current.title} completed.`,
        onUndo: current.onUndo,
      });
    }
  }, [showUndoToast]);

  const handleToastUndo = useCallback(() => {
    const current = toastRef.current;
    if (!current || current.status === 'undone' || !current.onUndo) return;
    if (undoneToastIdRef.current === current.id) return;
    undoneToastIdRef.current = current.id;

    clearToastTimer();
    const undoFn = current.onUndo;
    const undoneMessage = current.undoneMessage ?? 'Undone';
    const nextId = nextToastIdRef.current++;

    undoFn();

    setToast({
      id: nextId,
      message: undoneMessage,
      status: 'undone',
    });

    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => (prev && prev.id === nextId ? null : prev));
      toastTimerRef.current = null;
    }, ACTION_TOAST_UNDONE_DISMISS_MS);
  }, [clearToastTimer]);

  const contextValue = useMemo<ActionFeedbackContextValue>(
    () => ({
      confirmAction,
      showUndoToast,
      dismissToast,
    }),
    [confirmAction, showUndoToast, dismissToast]
  );

  return (
    <ActionFeedbackContext.Provider value={contextValue}>
      {children}

      {pendingConfirm ? (
        <ConfirmActionModal
          isOpen
          title={pendingConfirm.title}
          description={pendingConfirm.description}
          details={pendingConfirm.details}
          confirmLabel={pendingConfirm.confirmLabel}
          cancelLabel={pendingConfirm.cancelLabel}
          tone={pendingConfirm.tone}
          onConfirm={handleConfirm}
          onCancel={handleCancel}
        />
      ) : null}

      {toast ? (
        <ActionUndoToast
          message={toast.message}
          status={toast.status}
          onUndo={toast.onUndo ? handleToastUndo : undefined}
          onDismiss={dismissToast}
        />
      ) : null}
    </ActionFeedbackContext.Provider>
  );
}

export function useActionFeedback(): ActionFeedbackContextValue {
  return useContext(ActionFeedbackContext);
}
