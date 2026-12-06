import { useEffect, useId, type ReactNode } from 'react';
import { CloseIcon } from '@/icons';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  size?: ModalSize;
  hazardHeader?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  headerExtra?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}

const MODAL_SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-xl',
  lg: 'sm:max-w-3xl',
  xl: 'sm:max-w-5xl',
  full: 'sm:max-w-[calc(100vw-2rem)] sm:h-[calc(100dvh-2rem)]',
};

export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  size = 'md',
  hazardHeader = true,
  closeOnBackdrop = true,
  closeOnEscape = true,
  headerExtra,
  footer,
  children,
  className = '',
}: ModalProps) {
  const titleId = useId();

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (closeOnEscape && event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, closeOnEscape, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="st-animate-fade fixed inset-0 z-50 flex items-end justify-center p-2 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
    >
      <div
        className="fixed inset-0 bg-[var(--bg-overlay)] backdrop-blur-xs"
        aria-hidden="true"
        onClick={closeOnBackdrop ? onClose : undefined}
      />

      <div
        className={[
          'relative z-10 flex max-h-[92dvh] w-full max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-sm border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl',
          MODAL_SIZE_CLASSES[size],
          className,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {hazardHeader ? (
          <div className="hazard-bar h-1 w-full shrink-0" aria-hidden="true" />
        ) : null}

        {title || headerExtra ? (
          <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1">
              {title ? (
                <h2
                  id={titleId}
                  className="font-display text-base font-bold tracking-wide text-[var(--text-primary)] sm:text-lg"
                >
                  {title}
                </h2>
              ) : null}
              {subtitle ? (
                <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  {subtitle}
                </div>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {headerExtra}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close dialog"
                className="st-touch-adaptive-icon inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
              >
                <CloseIcon size={18} />
              </button>
            </div>
          </header>
        ) : (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="st-touch-adaptive-icon absolute top-2.5 right-2.5 z-10 inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
          >
            <CloseIcon size={18} />
          </button>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {children}
        </div>

        {footer ? (
          <footer className="st-safe-bottom flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3 sm:px-5">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>
  );
}
