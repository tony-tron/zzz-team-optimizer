import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  TEAMS_SCROLLBAR_MIN_THUMB_PX,
  TEAMS_SCROLLBAR_MIN_THUMB_TOUCH_PX,
  clampScrollRatio,
  computeFloatingPillTop,
  computeKeyboardNextIndex,
  computeRatioFromPointerPosition,
  computeScrollRatioFromElement,
  computeScrollbarMetrics,
  computeScrollbarPageStep,
  formatScore,
  formatScrollbarReadout,
  indexToScrollRatio,
  scrollRatioToIndex,
} from './teamsHelpers';

const TRANSIENT_READOUT_MS = 850;
const PILL_HEIGHT_PX = 30;

export interface TeamsScrollbarProps {
  /** Scrollable viewport element (e.g. listParentRef.current). */
  scrollElement: HTMLDivElement | null;
  /** DOM id of the controlled virtualized list element for aria-controls. */
  controlsId: string;
  /** Total matching teams across all batches. */
  totalCount: number;
  /** Currently loaded teams count in memory. */
  loadedCount: number;
  /** Virtualizer's current total pixel height. */
  totalSize: number;
  /** Estimated row height in px (for keyboard page stepping). */
  estimatedRowHeight: number;
  /** Returns totalStrength for a 0-based team index, or null if not yet loaded. */
  getStrengthAtIndex: (index: number) => number | null;
  /** Called on thumb drag, track click, and keyboard scrollbar navigation. */
  onScrubRatio: (
    ratio: number,
    meta: { isEnd: boolean; targetIndex: number }
  ) => void;
  /** Whether an additional batch is currently loading from the worker. */
  isLoadingMore?: boolean;
  /** Changing key resets scrollbar ratio to top (0) when active query changes. */
  resetKey?: string | number;
  /** Enlarges minimum thumb & hit target on compact touch viewports. */
  isCompactTouch?: boolean;
  /** Pre-measurement / SSR fallback viewport height in px. */
  fallbackViewportHeight?: number;
  /** Optional initial ratio in [0, 1] (primarily for SSR / tests). */
  initialRatio?: number;
  /** Forces the floating rank/strength pill to render (useful for SSR tests). */
  forceShowReadout?: boolean;
}

export function TeamsScrollbar({
  scrollElement,
  controlsId,
  totalCount,
  loadedCount,
  totalSize,
  estimatedRowHeight,
  getStrengthAtIndex,
  onScrubRatio,
  isLoadingMore = false,
  resetKey,
  isCompactTouch = false,
  fallbackViewportHeight = 560,
  initialRatio = 0,
  forceShowReadout = false,
}: TeamsScrollbarProps): JSX.Element | null {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);

  const [viewportHeight, setViewportHeight] = useState<number>(
    fallbackViewportHeight
  );
  const [measuredContentHeight, setMeasuredContentHeight] = useState<number>(0);
  const [trackHeight, setTrackHeight] = useState<number>(
    Math.max(120, fallbackViewportHeight - 16)
  );
  const [scrollRatio, setScrollRatio] = useState<number>(() =>
    clampScrollRatio(initialRatio)
  );
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [transientReadout, setTransientReadout] = useState<boolean>(false);

  const isDraggingRef = useRef<boolean>(false);
  const activePointerIdRef = useRef<number | null>(null);
  const grabOffsetRef = useRef<number>(0);
  const lastDragRatioRef = useRef<number>(clampScrollRatio(initialRatio));
  const syncRafRef = useRef<number | null>(null);
  const readoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearReadoutTimer = useCallback(() => {
    if (readoutTimerRef.current !== null) {
      clearTimeout(readoutTimerRef.current);
      readoutTimerRef.current = null;
    }
  }, []);

  const flashTransientReadout = useCallback(() => {
    clearReadoutTimer();
    setTransientReadout(true);
    readoutTimerRef.current = setTimeout(() => {
      setTransientReadout(false);
      readoutTimerRef.current = null;
    }, TRANSIENT_READOUT_MS);
  }, [clearReadoutTimer]);

  // Reset thumb position cleanly when active query/filter changes
  const prevResetKeyRef = useRef<string | number | undefined>(resetKey);
  useEffect(() => {
    if (prevResetKeyRef.current === resetKey) return;
    prevResetKeyRef.current = resetKey;
    clearReadoutTimer();
    setTransientReadout(false);
    isDraggingRef.current = false;
    activePointerIdRef.current = null;
    setIsDragging(false);
    lastDragRatioRef.current = 0;
    setScrollRatio(0);
  }, [resetKey, clearReadoutTimer]);

  // Cleanup timers & RAF on unmount
  useEffect(() => {
    return () => {
      clearReadoutTimer();
      if (syncRafRef.current !== null) {
        cancelAnimationFrame(syncRafRef.current);
        syncRafRef.current = null;
      }
    };
  }, [clearReadoutTimer]);

  const syncFromDom = useCallback(() => {
    const trackEl = trackRef.current;
    if (trackEl && trackEl.clientHeight > 0) {
      const nextTrackH = trackEl.clientHeight;
      setTrackHeight((prev) => (prev === nextTrackH ? prev : nextTrackH));
    }

    if (!scrollElement) return;
    const nextClientH = scrollElement.clientHeight;
    const nextScrollH = scrollElement.scrollHeight;
    if (nextClientH > 0) {
      setViewportHeight((prev) => (prev === nextClientH ? prev : nextClientH));
    }
    if (nextScrollH > 0) {
      setMeasuredContentHeight((prev) =>
        prev === nextScrollH ? prev : nextScrollH
      );
    }

    const awaitingBeyondLoaded =
      isLoadingMore &&
      loadedCount < totalCount &&
      scrollRatioToIndex(lastDragRatioRef.current, totalCount) >= loadedCount;

    if (!isDraggingRef.current && !awaitingBeyondLoaded && nextClientH > 0) {
      const nextRatio = computeScrollRatioFromElement(
        scrollElement.scrollTop,
        Math.max(nextScrollH, totalSize),
        nextClientH,
        loadedCount,
        totalCount
      );
      lastDragRatioRef.current = nextRatio;
      setScrollRatio((prev) =>
        Math.abs(prev - nextRatio) < 0.00005 ? prev : nextRatio
      );
    }
  }, [scrollElement, totalSize, loadedCount, totalCount, isLoadingMore]);

  // Sync on native scroll (wheel / touch swipe / programmatic) + ResizeObserver
  useEffect(() => {
    syncFromDom();
    if (!scrollElement) return undefined;

    const handleScroll = () => {
      if (isDraggingRef.current) return;
      if (syncRafRef.current !== null) return;
      syncRafRef.current = requestAnimationFrame(() => {
        syncRafRef.current = null;
        syncFromDom();
      });
    };

    scrollElement.addEventListener('scroll', handleScroll, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        syncFromDom();
      });
      resizeObserver.observe(scrollElement);
      if (trackRef.current) {
        resizeObserver.observe(trackRef.current);
      }
    }

    return () => {
      scrollElement.removeEventListener('scroll', handleScroll);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      if (syncRafRef.current !== null) {
        cancelAnimationFrame(syncRafRef.current);
        syncRafRef.current = null;
      }
    };
  }, [scrollElement, syncFromDom]);

  const effectiveContentHeight = Math.max(measuredContentHeight, totalSize);
  const minThumbPx = isCompactTouch
    ? TEAMS_SCROLLBAR_MIN_THUMB_TOUCH_PX
    : TEAMS_SCROLLBAR_MIN_THUMB_PX;

  const metrics = useMemo(
    () =>
      computeScrollbarMetrics({
        ratio: scrollRatio,
        trackHeight,
        viewportHeight,
        contentHeight: effectiveContentHeight,
        totalCount,
        loadedCount,
        minThumbPx,
      }),
    [
      scrollRatio,
      trackHeight,
      viewportHeight,
      effectiveContentHeight,
      totalCount,
      loadedCount,
      minThumbPx,
    ]
  );

  // Observe track element once it renders if scrollbar transitioned from hidden -> visible
  useEffect(() => {
    const trackEl = trackRef.current;
    if (!metrics.overflows || !trackEl) return undefined;
    if (trackEl.clientHeight > 0) {
      setTrackHeight((prev) =>
        prev === trackEl.clientHeight ? prev : trackEl.clientHeight
      );
    }
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => {
      if (trackEl.clientHeight > 0) {
        setTrackHeight((prev) =>
          prev === trackEl.clientHeight ? prev : trackEl.clientHeight
        );
      }
    });
    ro.observe(trackEl);
    return () => ro.disconnect();
  }, [metrics.overflows]);

  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;

  const emitRatio = useCallback(
    (nextRatio: number, isEnd: boolean) => {
      const clamped = clampScrollRatio(nextRatio);
      lastDragRatioRef.current = clamped;
      setScrollRatio(clamped);
      const targetIndex = scrollRatioToIndex(clamped, totalCount);
      onScrubRatio(clamped, { isEnd, targetIndex });
    },
    [onScrubRatio, totalCount]
  );

  const handlePointerDown = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const trackEl = trackRef.current;
      if (!trackEl) return;
      const trackRect = trackEl.getBoundingClientRect();
      if (trackRect.height <= 0) return;

      e.preventDefault();
      clearReadoutTimer();

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointer events in unit tests may not support capture
      }
      e.currentTarget.focus({ preventScroll: true });

      const currentMetrics = metricsRef.current;
      const thumbEl = thumbRef.current;
      const thumbRect = thumbEl?.getBoundingClientRect();
      const clickedThumb =
        thumbRect !== undefined &&
        e.clientY >= thumbRect.top &&
        e.clientY <= thumbRect.bottom;

      activePointerIdRef.current = e.pointerId;
      isDraggingRef.current = true;
      setIsDragging(true);

      if (clickedThumb && thumbRect) {
        grabOffsetRef.current = e.clientY - thumbRect.top;
        lastDragRatioRef.current = currentMetrics.ratio;
      } else {
        // Click-on-track jump: center the thumb directly under the pointer
        const centerOffset = currentMetrics.thumbHeight / 2;
        grabOffsetRef.current = centerOffset;
        const nextRatio = computeRatioFromPointerPosition(
          e.clientY,
          trackRect.top,
          trackRect.height,
          currentMetrics.thumbHeight,
          centerOffset
        );
        emitRatio(nextRatio, false);
      }
    },
    [clearReadoutTimer, emitRatio]
  );

  const handlePointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (!isDraggingRef.current || activePointerIdRef.current !== e.pointerId) {
        return;
      }
      const trackEl = trackRef.current;
      if (!trackEl) return;
      const trackRect = trackEl.getBoundingClientRect();
      if (trackRect.height <= 0) return;

      e.preventDefault();
      const nextRatio = computeRatioFromPointerPosition(
        e.clientY,
        trackRect.top,
        trackRect.height,
        metricsRef.current.thumbHeight,
        grabOffsetRef.current
      );
      emitRatio(nextRatio, false);
    },
    [emitRatio]
  );

  const finishDrag = useCallback(
    (e: PointerEvent<HTMLDivElement>, emitEnd: boolean) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors if pointer capture was already lost
      }
      activePointerIdRef.current = null;
      isDraggingRef.current = false;
      setIsDragging(false);

      if (emitEnd) {
        emitRatio(lastDragRatioRef.current, true);
        flashTransientReadout();
      }
    },
    [emitRatio, flashTransientReadout]
  );

  const handleLostPointerCapture = useCallback(() => {
    if (!isDraggingRef.current) return;
    activePointerIdRef.current = null;
    isDraggingRef.current = false;
    setIsDragging(false);
  }, []);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const visibleRows = Math.max(
        1,
        Math.floor(viewportHeight / Math.max(1, estimatedRowHeight))
      );
      const pageStep = computeScrollbarPageStep(totalCount, visibleRows);
      const nextIndex = computeKeyboardNextIndex(
        e.key,
        metricsRef.current.currentIndex,
        totalCount,
        pageStep
      );
      if (nextIndex === null) return;
      e.preventDefault();
      const nextRatio = indexToScrollRatio(nextIndex, totalCount);
      emitRatio(nextRatio, true);
      flashTransientReadout();
    },
    [
      viewportHeight,
      estimatedRowHeight,
      totalCount,
      emitRatio,
      flashTransientReadout,
    ]
  );

  if (!metrics.overflows) {
    return null;
  }

  const previewStrength = getStrengthAtIndex(metrics.currentIndex);
  const readoutText = formatScrollbarReadout(
    metrics.currentRank,
    totalCount,
    previewStrength
  );
  const showReadout = forceShowReadout || isDragging || transientReadout;
  const pillTop = computeFloatingPillTop(
    metrics.thumbOffset,
    metrics.thumbHeight,
    trackHeight,
    PILL_HEIGHT_PX
  );

  return (
    <div
      data-testid="teams-scrollbar"
      role="scrollbar"
      tabIndex={0}
      aria-label="Ranked teams position"
      aria-orientation="vertical"
      aria-controls={controlsId}
      aria-valuemin={1}
      aria-valuemax={Math.max(1, totalCount)}
      aria-valuenow={Math.max(1, metrics.currentRank)}
      aria-valuetext={readoutText}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishDrag(e, true)}
      onPointerCancel={(e) => finishDrag(e, false)}
      onLostPointerCapture={handleLostPointerCapture}
      onKeyDown={handleKeyDown}
      className={`group relative flex shrink-0 cursor-pointer flex-col items-center border-l border-[var(--border-default)] bg-[var(--bg-subtle)] py-2 select-none touch-none transition-colors ${
        isCompactTouch ? 'w-8' : 'w-7'
      } ${
        isDragging
          ? 'bg-[var(--bg-elevated)]'
          : 'hover:bg-[var(--bg-elevated)]'
      }`}
    >
      {/* Track Rail + Scale Notches + Thumb */}
      <div
        ref={trackRef}
        data-testid="teams-scrollbar-track"
        className="relative flex h-full w-full justify-center"
      >
        {/* Center guide groove */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded-full bg-[var(--border-default)]"
        />

        {/* Subtle progress trace while dragging */}
        <div
          aria-hidden="true"
          style={{
            height: `${Math.max(0, metrics.thumbOffset + metrics.thumbHeight / 2)}px`,
          }}
          className={`pointer-events-none absolute top-0 left-1/2 w-1 -translate-x-1/2 rounded-full transition-opacity ${
            isDragging
              ? 'bg-[var(--border-active)] opacity-60'
              : 'bg-[var(--border-strong)] opacity-35'
          }`}
        />

        {/* Subtle Street-Tech 25% / 50% / 75% tick notches */}
        {[25, 50, 75].map((pct) => (
          <span
            key={pct}
            aria-hidden="true"
            style={{ top: `${pct}%` }}
            className="pointer-events-none absolute left-1/2 h-px w-2.5 -translate-x-1/2 bg-[var(--border-strong)] opacity-55"
          />
        ))}

        {/* Draggable Thumb */}
        <div
          ref={thumbRef}
          data-testid="teams-scrollbar-thumb"
          aria-hidden="true"
          style={{
            height: `${metrics.thumbHeight}px`,
            transform: `translateY(${metrics.thumbOffset}px)`,
          }}
          className={`absolute top-0 left-1/2 flex w-3.5 -translate-x-1/2 flex-col items-center justify-center gap-[3px] rounded-sm border transition-colors ${
            isDragging
              ? 'cursor-grabbing border-[var(--border-active)] bg-[var(--accent-primary)] shadow-[0_0_10px_var(--accent-primary-soft)]'
              : 'cursor-grab border-[var(--border-strong)] bg-[var(--bg-elevated)] group-hover:border-[var(--border-active)] group-hover:bg-[var(--accent-primary-soft)]'
          }`}
        >
          <span
            className={`h-[1.5px] w-2 rounded-full ${
              isDragging
                ? 'bg-[var(--accent-primary-ink)]'
                : 'bg-[var(--text-muted)] group-hover:bg-[var(--accent-primary-text)]'
            }`}
          />
          <span
            className={`h-[1.5px] w-2 rounded-full ${
              isDragging
                ? 'bg-[var(--accent-primary-ink)]'
                : 'bg-[var(--text-muted)] group-hover:bg-[var(--accent-primary-text)]'
            }`}
          />
          <span
            className={`h-[1.5px] w-2 rounded-full ${
              isDragging
                ? 'bg-[var(--accent-primary-ink)]'
                : 'bg-[var(--text-muted)] group-hover:bg-[var(--accent-primary-text)]'
            }`}
          />
        </div>

        {/* Floating Rank & Strength Readout Pill */}
        {showReadout ? (
          <div
            data-testid="teams-scrollbar-readout"
            role="status"
            aria-live="off"
            style={{ top: `${pillTop}px` }}
            className="chamfer-sm font-mono-num pointer-events-none absolute right-full z-20 mr-2.5 flex items-center gap-1.5 whitespace-nowrap border border-[var(--border-active)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-bold leading-none text-[var(--text-primary)] shadow-[var(--shadow-card)]"
          >
            <span className="text-[var(--accent-primary-text)]">
              #{metrics.currentRank.toLocaleString()}
            </span>
            <span className="text-[var(--text-muted)]">
              / {totalCount.toLocaleString()}
            </span>
            {previewStrength !== null ? (
              <>
                <span aria-hidden="true" className="text-[var(--border-strong)]">
                  ·
                </span>
                <span>{formatScore(previewStrength)}</span>
              </>
            ) : isLoadingMore ? (
              <>
                <span aria-hidden="true" className="text-[var(--border-strong)]">
                  ·
                </span>
                <span className="text-[var(--text-secondary)]">Loading...</span>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
