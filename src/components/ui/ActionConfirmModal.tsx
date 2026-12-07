import { useEffect, useId, useRef } from 'react';
import { CloseIcon, InfoIcon, WarningIcon } from '@/icons';
import { Button } from './Button';

export type ConfirmActionTone = 'primary' | 'danger';

export interface ConfirmActionModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  details?: readonly string[];
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmActionTone;
  onConfirm: () => void;
  onCancel: () => void;
  className?: string;
}

export function ConfirmActionModal({
  isOpen,
  title,
  description,
  details,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  onConfirm,
  onCancel,
  className = '',
}: ConfirmActionModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const prevFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialogCardRef.current
      ?.querySelector<HTMLButtonElement>('[data-testid="confirm-action-cancel"]')
      ?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onCancel();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown, true);
      prevFocused?.focus();
    };
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  const isDanger = tone === 'danger';
  const hasDetails = Boolean(details && details.length > 0);

  return (
    <div
      className="st-animate-fade fixed inset-0 z-[60] flex items-end justify-center p-2 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      data-testid="confirm-action-modal"
      data-tone={tone}
    >
      <div
        className="fixed inset-0 bg-[var(--bg-overlay)] backdrop-blur-xs"
        aria-hidden="true"
        onClick={onCancel}
      />

      <div
        ref={dialogCardRef}
        className={[
          'relative z-10 flex max-h-[90dvh] w-full max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-sm border bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl sm:max-w-md',
          isDanger
            ? 'border-[color-mix(in_srgb,var(--status-danger)_55%,var(--border-strong))]'
            : 'border-[var(--border-strong)]',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {isDanger ? (
          <div
            className="h-1 w-full shrink-0 bg-[var(--status-danger)]"
            aria-hidden="true"
          />
        ) : (
          <div className="hazard-bar h-1 w-full shrink-0" aria-hidden="true" />
        )}

        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <span
              aria-hidden="true"
              className={[
                'mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border',
                isDanger
                  ? 'border-[color-mix(in_srgb,var(--status-danger)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-danger)_14%,transparent)] text-[var(--status-danger)]'
                  : 'border-[var(--border-active)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary-text)]',
              ].join(' ')}
            >
              {isDanger ? <WarningIcon size={16} /> : <InfoIcon size={16} />}
            </span>
            <h2
              id={titleId}
              className="font-display min-w-0 flex-1 pt-0.5 text-base font-bold tracking-wide text-[var(--text-primary)]"
            >
              {title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Close dialog"
            className="st-touch-adaptive-icon inline-flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
          >
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-5">
          <p
            id={descriptionId}
            className="text-sm leading-relaxed text-[var(--text-primary)]"
          >
            {description}
          </p>

          {hasDetails && details ? (
            <div
              data-testid="confirm-action-details"
              className="rounded-sm border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3"
            >
              <ul className="space-y-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                {details.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className={[
                        'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-xs',
                        isDanger
                          ? 'bg-[var(--status-danger)]'
                          : 'bg-[var(--accent-primary-text)]',
                      ].join(' ')}
                    />
                    <span className="min-w-0 flex-1">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <footer className="st-safe-bottom flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3 sm:px-5">
          <Button
            variant="outline"
            size="sm"
            onClick={onCancel}
            data-testid="confirm-action-cancel"
          >
            {cancelLabel}
          </Button>
          <Button
            variant={isDanger ? 'danger' : 'primary'}
            size="sm"
            onClick={onConfirm}
            data-testid="confirm-action-confirm"
            className={isDanger ? 'font-semibold' : undefined}
          >
            {confirmLabel}
          </Button>
        </footer>
      </div>
    </div>
  );
}
