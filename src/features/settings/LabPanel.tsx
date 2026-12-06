import { useState, type JSX } from 'react';
import { SegmentedControl } from '@/components/ui';
import { AbBalanceDiffPanel } from './AbBalanceDiffPanel';
import { FormulaSandboxPanel } from './FormulaSandboxPanel';

export type LabSubMode = 'sandbox' | 'ab-diff';

export function LabPanel(): JSX.Element {
  const [mode, setMode] = useState<LabSubMode>('sandbox');

  return (
    <div className="space-y-4" data-testid="lab-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5">
        <div>
          <h2 className="font-display text-sm font-bold tracking-wider text-[var(--text-primary)]">
            Theorycrafting Lab
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Sandbox custom team formulas or diff calibration &amp; balance drafts in isolation.
          </p>
        </div>
        <SegmentedControl<LabSubMode>
          ariaLabel="Lab workspace tool"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'sandbox', label: 'Formula Sandbox' },
            { value: 'ab-diff', label: 'A/B Balance Diff' },
          ]}
        />
      </div>

      {mode === 'sandbox' ? <FormulaSandboxPanel /> : <AbBalanceDiffPanel />}
    </div>
  );
}
