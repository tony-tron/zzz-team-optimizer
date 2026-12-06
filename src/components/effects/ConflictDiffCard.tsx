import { CHARACTERS_BY_ID } from '@/data';
import type { OverrideConflict } from '@/types';
import {
  computeEffectBlockDiff,
  computeInlineTokenDiff,
  formatConflictValue,
  formatEffectBlockSummary,
  isEffectBlockArray,
  isNumericConflict,
  type DiffSegment,
} from './effectHelpers';

export interface ConflictDiffCardProps {
  conflict: OverrideConflict;
  characterName?: string;
  onKeepMine: (conflict: OverrideConflict) => void;
  onAcceptNewBase: (conflict: OverrideConflict) => void;
  onEdit?: (conflict: OverrideConflict) => void;
  busy?: boolean;
  className?: string;
}

function InlineTokenDiffView({ segments }: { segments: readonly DiffSegment[] }) {
  return (
    <span className="font-mono-num whitespace-pre-wrap break-words text-xs leading-relaxed">
      {segments.map((seg, idx) => {
        if (seg.kind === 'removed') {
          return (
            <del
              key={idx}
              data-diff-kind="removed"
              className="rounded bg-[rgba(239,68,68,0.18)] px-1 text-[var(--status-danger)] line-through"
            >
              {seg.text}
            </del>
          );
        }
        if (seg.kind === 'added') {
          return (
            <ins
              key={idx}
              data-diff-kind="added"
              className="rounded bg-[rgba(34,197,94,0.18)] px-1 text-[var(--status-success)] no-underline font-semibold"
            >
              {seg.text}
            </ins>
          );
        }
        return (
          <span key={idx} data-diff-kind="equal" className="text-[var(--text-primary)]">
            {seg.text}
          </span>
        );
      })}
    </span>
  );
}

export function ConflictDiffCard({
  conflict,
  characterName,
  onKeepMine,
  onAcceptNewBase,
  onEdit,
  busy = false,
  className = '',
}: ConflictDiffCardProps) {
  const resolvedName =
    characterName ??
    CHARACTERS_BY_ID.get(conflict.characterId)?.name ??
    conflict.characterId;

  const versionLabel = conflict.upstreamVersion
    ? `Upstream Updated (v${conflict.upstreamVersion})`
    : 'Upstream Updated';

  const numeric = isNumericConflict(conflict);
  const prevBlocks = isEffectBlockArray(conflict.baseAtEdit)
    ? conflict.baseAtEdit
    : null;
  const nextBlocks = isEffectBlockArray(conflict.currentCanonicalBase)
    ? conflict.currentCanonicalBase
    : null;
  const userBlocks = isEffectBlockArray(conflict.userValue)
    ? conflict.userValue
    : null;
  const blockArray =
    prevBlocks !== null && nextBlocks !== null && userBlocks !== null;

  const prevText = formatConflictValue(conflict.baseAtEdit);
  const newText = formatConflictValue(conflict.currentCanonicalBase);
  const userText = formatConflictValue(conflict.userValue);

  const upstreamTokenDiff =
    !numeric && !blockArray ? computeInlineTokenDiff(prevText, newText) : [];

  const blockDiffItems =
    prevBlocks !== null && nextBlocks !== null && userBlocks !== null
      ? computeEffectBlockDiff(prevBlocks, nextBlocks)
      : [];

  const numericDelta = numeric
    ? Math.round((conflict.currentCanonicalBase - conflict.baseAtEdit) * 10000) /
      10000
    : 0;

  return (
    <article
      data-testid="conflict-diff-card"
      data-character-id={conflict.characterId}
      data-field-path={conflict.fieldPath}
      className={`space-y-3 rounded-lg border border-[var(--status-warning)] bg-[var(--bg-surface)] p-3.5 shadow-[var(--shadow-card)] ${className}`}
    >
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="chamfer-sm bg-[var(--status-warning)] px-2 py-0.5 text-xs font-bold text-[#111319]">
            {versionLabel}
          </span>
          <span className="font-display text-sm font-bold text-[var(--text-primary)]">
            {resolvedName}
          </span>
          <code className="font-mono-num rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs text-[var(--accent-primary-text)]">
            {conflict.fieldPath}
          </code>
        </div>

        <span className="font-mono-num text-xs text-[var(--text-muted)]">
          Edited {conflict.editedAt}
        </span>
      </header>

      {/* Body: Numeric OR Block Diff OR Inline Token Diff */}
      {numeric ? (
        <div
          data-testid="conflict-numeric-diff"
          className="space-y-2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
            <span>Numeric Change</span>
            <span
              className={`font-mono-num rounded px-1.5 py-0.5 text-xs ${
                numericDelta >= 0
                  ? 'bg-[rgba(34,197,94,0.14)] text-[var(--status-success)]'
                  : 'bg-[rgba(239,68,68,0.14)] text-[var(--status-danger)]'
              }`}
            >
              {numericDelta >= 0 ? `+${numericDelta}` : String(numericDelta)}
            </span>
          </div>

          <div className="font-mono-num flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded bg-[rgba(239,68,68,0.14)] px-2 py-0.5 text-[var(--status-danger)] line-through">
              {prevText}
            </span>
            <span className="text-[var(--text-muted)]">-&gt;</span>
            <span className="rounded bg-[rgba(34,197,94,0.14)] px-2 py-0.5 font-bold text-[var(--status-success)]">
              {newText}
            </span>
            <span className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs text-[var(--accent-primary-text)]">
              (yours: {userText})
            </span>
          </div>
        </div>
      ) : prevBlocks !== null && nextBlocks !== null && userBlocks !== null ? (
        <div className="space-y-2.5" data-testid="conflict-block-diff">
          <div className="space-y-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">
              Upstream Block Diff (Base at Edit → Current Canonical)
            </div>
            {blockDiffItems.map((item) => {
              const statusBadgeClass =
                item.status === 'added'
                  ? 'border-[var(--status-success)] text-[var(--status-success)]'
                  : item.status === 'removed'
                    ? 'border-[var(--status-danger)] text-[var(--status-danger)]'
                    : item.status === 'modified'
                      ? 'border-[var(--status-warning)] text-[var(--status-warning)]'
                      : 'border-[var(--border-default)] text-[var(--text-muted)]';

              return (
                <div
                  key={item.index}
                  data-block-diff-status={item.status}
                  className="rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2 text-xs"
                >
                  <div className="mb-1 flex items-center gap-2">
                    <span className="font-mono-num text-[var(--text-muted)]">
                      Block #{item.index + 1}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-xs font-semibold uppercase ${statusBadgeClass}`}
                    >
                      {item.status}
                    </span>
                  </div>

                  {item.status === 'modified' && item.tokenDiff ? (
                    <InlineTokenDiffView segments={item.tokenDiff} />
                  ) : item.status === 'added' && item.nextBlock ? (
                    <span className="font-mono-num text-[var(--status-success)]">
                      + {formatEffectBlockSummary(item.nextBlock)}
                    </span>
                  ) : item.status === 'removed' && item.prevBlock ? (
                    <span className="font-mono-num text-[var(--status-danger)] line-through">
                      - {formatEffectBlockSummary(item.prevBlock)}
                    </span>
                  ) : item.nextBlock ? (
                    <span className="font-mono-num text-[var(--text-secondary)]">
                      {formatEffectBlockSummary(item.nextBlock)}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="rounded border border-[var(--accent-primary-text)] bg-[var(--accent-primary-soft)] p-2.5">
            <div className="mb-1 text-xs font-semibold text-[var(--accent-primary-text)]">
              Your Override
            </div>
            <div className="space-y-1">
              {userBlocks.map((blk, i) => (
                <div
                  key={blk.id ?? i}
                  className="font-mono-num rounded bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-primary)]"
                >
                  #{i + 1}: {formatEffectBlockSummary(blk)}
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5" data-testid="conflict-token-diff">
          <div className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5">
            <div className="mb-1 text-xs font-semibold text-[var(--text-secondary)]">
              Upstream Inline Token Diff (Base at Edit → Current Canonical)
            </div>
            <div className="rounded border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2">
              <InlineTokenDiffView segments={upstreamTokenDiff} />
            </div>
          </div>

          <div className="rounded border border-[var(--accent-primary-text)] bg-[var(--accent-primary-soft)] p-2.5">
            <div className="mb-1 text-xs font-semibold text-[var(--accent-primary-text)]">
              Your Override
            </div>
            <code className="font-mono-num block whitespace-pre-wrap break-words rounded bg-[var(--bg-canvas)] p-2 text-xs text-[var(--text-primary)]">
              {userText}
            </code>
          </div>
        </div>
      )}

      {/* Action Buttons */}
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-default)] pt-2.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => onEdit?.(conflict)}
          className="min-h-[44px] sm:min-h-[36px] rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-active)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Edit
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => onKeepMine(conflict)}
          className="min-h-[44px] sm:min-h-[36px] rounded border border-[var(--accent-primary-text)] bg-[var(--accent-primary-soft)] px-3.5 text-xs font-semibold text-[var(--accent-primary-text)] transition-colors hover:bg-[var(--accent-primary)] hover:text-[var(--accent-primary-ink)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Keep Mine
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => onAcceptNewBase(conflict)}
          className="chamfer-sm min-h-[44px] sm:min-h-[36px] bg-[var(--accent-primary)] px-3.5 text-xs font-bold text-[var(--accent-primary-ink)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Accept New Base
        </button>
      </footer>
    </article>
  );
}
