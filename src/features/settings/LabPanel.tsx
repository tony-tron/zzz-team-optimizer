import type { JSX } from 'react';
import { SegmentedControl } from '@/components/ui';
import { AbBalanceDiffPanel } from './AbBalanceDiffPanel';
import { FormulaSandboxPanel } from './FormulaSandboxPanel';
import type { LabSubMode } from './labHelpers';
import { setLabMode, useLabSessionState } from './labSessionStore';

export type { LabSubMode };

export function LabPanel(): JSX.Element {
  const { mode } = useLabSessionState();

  return (
    <div className="space-y-4" data-testid="lab-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5">
        <div>
          <h2 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
            Theorycrafting Lab
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Sandbox custom team formulas or diff character, investment, and calibration balance drafts in isolation.
          </p>
        </div>
        <SegmentedControl<LabSubMode>
          ariaLabel="Lab workspace tool"
          value={mode}
          onChange={setLabMode}
          options={[
            { value: 'sandbox', label: 'Formula Sandbox' },
            { value: 'ab-diff', label: 'A/B Balance Diff' },
          ]}
        />
      </div>

      {/* Keep both panels mounted via CSS hidden so active UI state survives sub-mode switches */}
      <div
        className={mode === 'sandbox' ? '' : 'hidden'}
        aria-hidden={mode !== 'sandbox'}
      >
        <FormulaSandboxPanel />
      </div>
      <div
        className={mode === 'ab-diff' ? '' : 'hidden'}
        aria-hidden={mode !== 'ab-diff'}
      >
        <AbBalanceDiffPanel isActive={mode === 'ab-diff'} />
      </div>
    </div>
  );
}
