import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { InfoIcon } from '@/icons';

const VIEWPORT_PADDING = 12;
const POPOVER_GAP = 8;
const MAX_POPOVER_WIDTH = 300;

export interface TooltipPopoverPosition {
  top: number;
  left: number;
  placement: 'top' | 'bottom';
}

export function useFloatingTooltip(
  triggerRef: RefObject<HTMLElement | null>,
  enabled: boolean
) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<TooltipPopoverPosition | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const tooltipId = useId();

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === 'undefined') return;
    const rect = trigger.getBoundingClientRect();
    const popWidth = Math.min(
      popoverRef.current?.offsetWidth || MAX_POPOVER_WIDTH,
      window.innerWidth - VIEWPORT_PADDING * 2
    );
    const popHeight = popoverRef.current?.offsetHeight || 56;

    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const placement: 'top' | 'bottom' =
      spaceBelow >= popHeight + POPOVER_GAP || spaceBelow >= spaceAbove
        ? 'bottom'
        : 'top';

    const idealLeft = rect.left + rect.width / 2 - popWidth / 2;
    const left = Math.max(
      VIEWPORT_PADDING,
      Math.min(idealLeft, window.innerWidth - popWidth - VIEWPORT_PADDING)
    );
    const rawTop =
      placement === 'bottom'
        ? rect.bottom + POPOVER_GAP
        : rect.top - popHeight - POPOVER_GAP;
    const top = Math.max(
      VIEWPORT_PADDING,
      Math.min(rawTop, window.innerHeight - popHeight - VIEWPORT_PADDING)
    );

    setPosition({ top, left, placement });
  }, [triggerRef]);

  const toggle = useCallback(
    (e?: MouseEvent<HTMLElement>) => {
      if (!enabled) return;
      e?.stopPropagation();
      setOpen((prev) => !prev);
    },
    [enabled]
  );

  const close = useCallback(() => setOpen(false), []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onDismissViewport = () => setOpen(false);

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onDismissViewport, true);
    window.addEventListener('resize', onDismissViewport);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onDismissViewport, true);
      window.removeEventListener('resize', onDismissViewport);
    };
  }, [open, triggerRef]);

  return { open, toggle, close, tooltipId, popoverRef, position };
}

export interface FloatingTooltipPopoverProps {
  id: string;
  open: boolean;
  text: string;
  popoverRef: RefObject<HTMLDivElement | null>;
  position: TooltipPopoverPosition | null;
}

export function FloatingTooltipPopover({
  id,
  open,
  text,
  popoverRef,
  position,
}: FloatingTooltipPopoverProps) {
  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={popoverRef}
      id={id}
      role="tooltip"
      data-testid="floating-tooltip-popover"
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        top: position ? `${position.top}px` : '-9999px',
        left: position ? `${position.left}px` : '-9999px',
        maxWidth: `min(${MAX_POPOVER_WIDTH}px, calc(100vw - ${VIEWPORT_PADDING * 2}px))`,
        visibility: position ? 'visible' : 'hidden',
      }}
      className="z-[90] rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs leading-snug font-normal text-[var(--text-primary)] shadow-[var(--shadow-card)]"
    >
      {text}
    </div>,
    document.body
  );
}

export interface TooltipChipProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title' | 'children'> {
  tooltip: string;
  showInfoIcon?: boolean;
  infoIconSize?: number;
  children?: ReactNode;
}

export function TooltipChip({
  tooltip,
  showInfoIcon = true,
  infoIconSize = 11,
  className = '',
  onClick,
  children,
  ...rest
}: TooltipChipProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const trimmed = tooltip.trim();
  const hasTooltip = trimmed.length > 0;
  const { open, toggle, tooltipId, popoverRef, position } = useFloatingTooltip(
    triggerRef,
    hasTooltip
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        title={hasTooltip ? trimmed : undefined}
        aria-expanded={hasTooltip ? open : undefined}
        aria-describedby={open ? tooltipId : undefined}
        data-tooltip-trigger={hasTooltip ? 'true' : undefined}
        onClick={(e) => {
          toggle(e);
          onClick?.(e);
        }}
        className={[
          'inline-flex cursor-pointer items-center gap-1 text-left transition-opacity hover:opacity-90 active:opacity-80',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...rest}
      >
        {children}
        {hasTooltip && showInfoIcon ? (
          <InfoIcon
            size={infoIconSize}
            className="shrink-0 opacity-75"
            aria-hidden="true"
          />
        ) : null}
      </button>
      {hasTooltip ? (
        <FloatingTooltipPopover
          id={tooltipId}
          open={open}
          text={trimmed}
          popoverRef={popoverRef}
          position={position}
        />
      ) : null}
    </>
  );
}
