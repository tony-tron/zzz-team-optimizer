import { useMemo } from 'react';
import { CHARACTERS_BY_ID } from '@/data';
import {
  defaultInvestmentForCharacter,
  getEffectiveAgentInvestment,
} from '@/engine';
import type { AgentInvestment } from '@/types';

export interface InvestmentModeToggleProps {
  applyInvestments: boolean;
  onToggle: (apply: boolean) => void;
  investments?: Readonly<Record<string, AgentInvestment>>;
  compact?: boolean;
  className?: string;
}

export function InvestmentModeToggle({
  applyInvestments,
  onToggle,
  investments,
  compact = false,
  className = '',
}: InvestmentModeToggleProps) {
  const nonBaselineCount = useMemo(() => {
    if (!investments) return 0;
    let count = 0;
    for (const [charId, inv] of Object.entries(investments)) {
      const char = CHARACTERS_BY_ID.get(charId);
      if (!char) continue;
      const base = defaultInvestmentForCharacter(char);
      const eff = getEffectiveAgentInvestment(char, { [charId]: inv }, true);
      const isModified =
        eff.mindscape !== base.mindscape ||
        eff.wEnginePhase !== base.wEnginePhase ||
        eff.hasSigWEngine !== base.hasSigWEngine ||
        eff.potential !== base.potential;
      if (isModified) count++;
    }
    return count;
  }, [investments]);

  return (
    <div
      role="group"
      aria-label="Investment calculation mode"
      className={[
        'inline-flex flex-wrap items-center rounded-sm border border-[var(--border-default)] bg-[var(--bg-elevated)] p-0.5',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <button
        type="button"
        aria-pressed={applyInvestments}
        onClick={() => onToggle(true)}
        className={[
          'st-touch-adaptive inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap',
          applyInvestments
            ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] shadow-xs'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
        ].join(' ')}
      >
        <span>{compact ? 'Invested' : 'My Investments'}</span>
        {nonBaselineCount > 0 ? (
          <span
            className={[
              'font-mono-num rounded-sm px-1 text-[10px] font-bold',
              applyInvestments
                ? 'bg-[rgba(11,12,16,0.2)] text-current'
                : 'bg-[var(--bg-subtle)] text-[var(--accent-primary-text)]',
            ].join(' ')}
          >
            {nonBaselineCount}
          </span>
        ) : null}
      </button>
      <button
        type="button"
        aria-pressed={!applyInvestments}
        title="Limited S-Rank M0W0 · Standard S-Rank M2W1 · A-Rank / Free M6W5 · Awakened Potential P6"
        onClick={() => onToggle(false)}
        className={[
          'st-touch-adaptive inline-flex items-center rounded-sm px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap',
          !applyInvestments
            ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] ring-1 ring-[var(--border-strong)]'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
        ].join(' ')}
      >
        {compact ? 'Baseline' : 'Baseline (M0 / M2W1 / M6W5)'}
      </button>
    </div>
  );
}
