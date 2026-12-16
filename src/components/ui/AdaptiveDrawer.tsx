import { useEffect, useId, type ReactNode } from 'react';
import { CloseIcon } from '@/icons';
import { useFormFactor } from '@/components/layout/useFormFactor';
import { useTabActive } from '@/context/TabActiveContext';

export type AdaptiveDrawerSize = 'md' | 'lg' | 'xl';
export type PhoneDrawerVariant = 'bottom-sheet' | 'fullscreen';

export interface AdaptiveDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  size?: AdaptiveDrawerSize;
  phoneVariant?: PhoneDrawerVariant;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  headerExtra?: ReactNode;
  footer?: ReactNode;
  ariaLabel?: string;
  children: ReactNode;
  className?: string;
}

const DESKTOP_WIDTH_CLASSES: Record<AdaptiveDrawerSize, string> = {
  md: 'w-[440px]',
  lg: 'w-[540px]',
  xl: 'w-[640px]',
};

export function AdaptiveDrawer({
  isOpen,
  onClose,
  title,
  subtitle,
  size = 'md',
  phoneVariant = 'bottom-sheet',
  closeOnBackdrop = true,
  closeOnEscape = true,
  headerExtra,
  footer,
  ariaLabel,
  children,
  className = '',
}: AdaptiveDrawerProps) {
  const { formFactor, isPhone, isFoldable, isTablet } = useFormFactor();
  const isTabActive = useTabActive();
  const effectiveOpen = isOpen && isTabActive;
  const titleId = useId();

  useEffect(() => {
    if (!effectiveOpen || typeof document === 'undefined') return undefined;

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
  }, [effectiveOpen, closeOnEscape, onClose]);

  if (!effectiveOpen) return null;

  let containerPositionClass = '';
  let animationClass = 'st-animate-slide-left';

  if (isPhone) {
    if (phoneVariant === 'fullscreen') {
      containerPositionClass = 'inset-0 h-dvh w-full max-w-full border-0';
    } else {
      containerPositionClass =
        'inset-x-0 bottom-0 max-h-[88dvh] w-full max-w-full rounded-t-md border-t border-x-0 border-b-0';
      animationClass = 'st-animate-sheet-up';
    }
  } else if (isFoldable) {
    // 50/50 dual-pane split drawer on 600-839px foldables
    containerPositionClass =
      'inset-y-0 right-0 h-dvh w-1/2 min-w-[296px] max-w-[430px] border-l';
  } else if (isTablet) {
    containerPositionClass =
      'inset-y-0 right-0 h-dvh w-[min(460px,62vw)] border-l';
  } else {
    containerPositionClass = `inset-y-0 right-0 h-dvh max-w-[92vw] border-l ${DESKTOP_WIDTH_CLASSES[size]}`;
  }

  return (
    <div
      className="st-animate-fade fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
      aria-label={!title ? ariaLabel ?? 'Detail drawer' : undefined}
      data-form-factor={formFactor}
    >
      <div
        className="fixed inset-0 bg-[var(--bg-overlay)] backdrop-blur-xs"
        aria-hidden="true"
        onClick={closeOnBackdrop ? onClose : undefined}
      />

      <aside
        className={[
          'fixed z-10 flex flex-col overflow-hidden border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl',
          containerPositionClass,
          animationClass,
          className,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div className="hazard-bar h-1 w-full shrink-0" aria-hidden="true" />

        {isPhone && phoneVariant === 'bottom-sheet' ? (
          <div className="flex justify-center pt-2" aria-hidden="true">
            <span className="h-1 w-10 rounded-full bg-[var(--border-strong)]" />
          </div>
        ) : null}

        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3">
          <div className="min-w-0 flex-1">
            {title ? (
              <h2
                id={titleId}
                className="font-display text-base leading-snug font-bold tracking-wide break-words text-[var(--text-primary)]"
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
              aria-label="Close drawer"
              className="st-touch-adaptive-icon inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
            >
              <CloseIcon size={18} />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {children}
        </div>

        {footer ? (
          <footer className="st-safe-bottom flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3">
            {footer}
          </footer>
        ) : (
          <div className="st-safe-bottom shrink-0" aria-hidden="true" />
        )}
      </aside>
    </div>
  );
}
