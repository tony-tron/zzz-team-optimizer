import type { ReactNode } from 'react';
import { CloseIcon } from '@/icons';
import { useFormFactor } from '@/components/layout/useFormFactor';
import { AdaptiveDrawer, type PhoneDrawerVariant } from './AdaptiveDrawer';

export type SplitThreshold = 'foldable' | 'tablet' | 'laptop';

export interface MasterDetailLayoutProps {
  master: ReactNode;
  detail: ReactNode | null;
  hasSelection?: boolean;
  onCloseDetail?: () => void;
  detailTitle?: ReactNode;
  detailSubtitle?: ReactNode;
  detailHeaderExtra?: ReactNode;
  detailFooter?: ReactNode;
  emptyDetail?: ReactNode;
  splitOn?: SplitThreshold;
  phoneDrawerVariant?: PhoneDrawerVariant;
  stickyInspector?: boolean;
  className?: string;
  masterClassName?: string;
  detailClassName?: string;
}

export function MasterDetailLayout({
  master,
  detail,
  hasSelection,
  onCloseDetail,
  detailTitle,
  detailSubtitle,
  detailHeaderExtra,
  detailFooter,
  emptyDetail,
  splitOn = 'tablet',
  phoneDrawerVariant = 'bottom-sheet',
  stickyInspector = true,
  className = '',
  masterClassName = '',
  detailClassName = '',
}: MasterDetailLayoutProps) {
  const { isFoldable, isTablet, isLaptop, isDesktop } = useFormFactor();

  const selectionActive = hasSelection ?? Boolean(detail);
  const canSplitInline =
    isLaptop ||
    isDesktop ||
    (splitOn === 'tablet' && isTablet) ||
    (splitOn === 'foldable' && (isFoldable || isTablet));

  return (
    <div
      data-split={splitOn}
      className={[
        'min-w-0 w-full',
        canSplitInline ? 'st-master-detail' : 'block',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className={`min-w-0 ${masterClassName}`.trim()}>{master}</div>

      {canSplitInline ? (
        <aside
          aria-label={typeof detailTitle === 'string' ? detailTitle : 'Inspector panel'}
          className={[
            'min-w-0 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)]',
            stickyInspector ? 'st-sticky-inspector' : '',
            detailClassName,
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {selectionActive && detail ? (
            <div className="flex flex-col">
              <div className="sticky top-0 z-10">
                <div className="hazard-bar h-1 w-full shrink-0" aria-hidden="true" />
                {detailTitle || onCloseDetail || detailHeaderExtra ? (
                  <div className="flex items-start justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3">
                    <div className="min-w-0 flex-1">
                      {detailTitle ? (
                        <h2 className="font-display truncate text-sm font-bold tracking-wide text-[var(--text-primary)]">
                          {detailTitle}
                        </h2>
                      ) : null}
                      {detailSubtitle ? (
                        <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          {detailSubtitle}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {detailHeaderExtra}
                      {onCloseDetail ? (
                        <button
                          type="button"
                          onClick={onCloseDetail}
                          aria-label="Clear selection"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-active)] hover:text-[var(--text-primary)]"
                        >
                          <CloseIcon size={15} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="p-4">{detail}</div>

              {detailFooter ? (
                <div className="border-t border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3">
                  {detailFooter}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="p-5">
              {emptyDetail ?? (
                <div className="flex min-h-[220px] flex-col items-center justify-center text-center">
                  <span className="chamfer-sm bg-[var(--bg-elevated)] px-2.5 py-1 font-display text-xs font-semibold tracking-wider text-[var(--text-muted)]">
                    INSPECTOR STANDBY
                  </span>
                  <p className="mt-2 max-w-[28ch] text-xs text-[var(--text-secondary)]">
                    Select an item from the list to inspect full breakdown and parameters.
                  </p>
                </div>
              )}
            </div>
          )}
        </aside>
      ) : (
        <AdaptiveDrawer
          isOpen={selectionActive && Boolean(detail)}
          onClose={() => onCloseDetail?.()}
          title={detailTitle}
          subtitle={detailSubtitle}
          headerExtra={detailHeaderExtra}
          footer={detailFooter}
          phoneVariant={phoneDrawerVariant}
        >
          {detail}
        </AdaptiveDrawer>
      )}
    </div>
  );
}
