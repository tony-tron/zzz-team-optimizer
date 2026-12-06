import { useEffect, useState } from 'react';

export type FormFactor = 'phone' | 'foldable' | 'tablet' | 'laptop' | 'desktop';

export type NavLayoutMode = 'bottom-bar' | 'rail' | 'top-bar';

export type DrawerDisplayMode =
  | 'bottom-sheet'
  | 'split-sheet'
  | 'side-sheet'
  | 'persistent-split';

export interface FormFactorBreakpoint {
  formFactor: FormFactor;
  minWidth: number;
  maxWidth: number;
  navMode: NavLayoutMode;
  drawerMode: DrawerDisplayMode;
  recommendedGridColumns: number;
}

export const FORM_FACTOR_BREAKPOINTS: Record<FormFactor, FormFactorBreakpoint> = {
  phone: {
    formFactor: 'phone',
    minWidth: 0,
    maxWidth: 599,
    navMode: 'bottom-bar',
    drawerMode: 'bottom-sheet',
    recommendedGridColumns: 1,
  },
  foldable: {
    formFactor: 'foldable',
    minWidth: 600,
    maxWidth: 839,
    navMode: 'rail',
    drawerMode: 'split-sheet',
    recommendedGridColumns: 2,
  },
  tablet: {
    formFactor: 'tablet',
    minWidth: 840,
    maxWidth: 1199,
    navMode: 'rail',
    drawerMode: 'side-sheet',
    recommendedGridColumns: 3,
  },
  laptop: {
    formFactor: 'laptop',
    minWidth: 1200,
    maxWidth: 1439,
    navMode: 'top-bar',
    drawerMode: 'persistent-split',
    recommendedGridColumns: 3,
  },
  desktop: {
    formFactor: 'desktop',
    minWidth: 1440,
    maxWidth: Number.POSITIVE_INFINITY,
    navMode: 'top-bar',
    drawerMode: 'persistent-split',
    recommendedGridColumns: 4,
  },
};

export interface FormFactorState {
  formFactor: FormFactor;
  width: number;
  navMode: NavLayoutMode;
  drawerMode: DrawerDisplayMode;
  recommendedGridColumns: number;
  isPhone: boolean;
  isFoldable: boolean;
  isTablet: boolean;
  isLaptop: boolean;
  isDesktop: boolean;
  isCompact: boolean;
  isRailLayout: boolean;
  isTopNavLayout: boolean;
  isTouch: boolean;
  isDualPane: boolean;
}

export function classifyFormFactor(width: number): FormFactor {
  if (!Number.isFinite(width)) return 'laptop';
  if (width < 600) return 'phone';
  if (width < 840) return 'foldable';
  if (width < 1200) return 'tablet';
  if (width < 1440) return 'laptop';
  return 'desktop';
}

export function getFormFactorInfo(
  width: number,
  options?: { isTouch?: boolean; isDualPane?: boolean }
): FormFactorState {
  const formFactor = classifyFormFactor(width);
  const meta = FORM_FACTOR_BREAKPOINTS[formFactor];
  const isTouch = options?.isTouch ?? formFactor === 'phone';
  const isDualPane =
    options?.isDualPane ?? (formFactor === 'foldable' || formFactor === 'tablet');

  return {
    formFactor,
    width,
    navMode: meta.navMode,
    drawerMode: meta.drawerMode,
    recommendedGridColumns: meta.recommendedGridColumns,
    isPhone: formFactor === 'phone',
    isFoldable: formFactor === 'foldable',
    isTablet: formFactor === 'tablet',
    isLaptop: formFactor === 'laptop',
    isDesktop: formFactor === 'desktop',
    isCompact: formFactor === 'phone',
    isRailLayout: meta.navMode === 'rail',
    isTopNavLayout: meta.navMode === 'top-bar',
    isTouch,
    isDualPane,
  };
}

function readBrowserEnvironment(defaultWidth: number): FormFactorState {
  if (typeof window === 'undefined') {
    return getFormFactorInfo(defaultWidth, { isTouch: false, isDualPane: false });
  }
  const width = window.innerWidth || defaultWidth;
  const isCoarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const hasViewportSegments =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(horizontal-viewport-segments: 2)').matches;

  return getFormFactorInfo(width, {
    isTouch: isCoarsePointer || width < 600,
    isDualPane: hasViewportSegments || (width >= 600 && width < 1200),
  });
}

export function useFormFactor(defaultWidth = 1280): FormFactorState {
  const [state, setState] = useState<FormFactorState>(() =>
    readBrowserEnvironment(defaultWidth)
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const update = () => {
      setState((prev) => {
        const next = readBrowserEnvironment(defaultWidth);
        if (
          prev.formFactor === next.formFactor &&
          prev.width === next.width &&
          prev.isTouch === next.isTouch &&
          prev.isDualPane === next.isDualPane
        ) {
          return prev;
        }
        return next;
      });
    };

    update();
    window.addEventListener('resize', update, { passive: true });

    const mediaQueries = [
      '(min-width: 600px)',
      '(min-width: 840px)',
      '(min-width: 1200px)',
      '(min-width: 1440px)',
      '(pointer: coarse)',
      '(horizontal-viewport-segments: 2)',
    ]
      .filter(() => typeof window.matchMedia === 'function')
      .map((query) => window.matchMedia(query));

    for (const mq of mediaQueries) {
      mq.addEventListener('change', update);
    }

    return () => {
      window.removeEventListener('resize', update);
      for (const mq of mediaQueries) {
        mq.removeEventListener('change', update);
      }
    };
  }, [defaultWidth]);

  return state;
}
