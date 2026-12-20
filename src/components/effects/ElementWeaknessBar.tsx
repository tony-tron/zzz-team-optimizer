import { ATTRIBUTES, type Attribute, type ResistantDmgPct } from '@/types';
import { AttributeGlyph, getAttributeCssVars } from './AttributeBadge';
import {
  cycleAttributeModifier,
  sanitizeElementModifiers,
  toggleResistantAttribute,
  toggleWeakAttribute,
} from './effectHelpers';

export interface ElementWeaknessBarProps {
  weak: readonly Attribute[];
  resistant: readonly Attribute[];
  resistantDmgPct?: ResistantDmgPct;
  onChange: (next: { weak: Attribute[]; resistant: Attribute[] }) => void;
  onChangeResistantDmgPct?: (pct: ResistantDmgPct) => void;
  compact?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  label?: string;
  showClear?: boolean;
  className?: string;
}

export function ElementWeaknessBar({
  weak,
  resistant,
  resistantDmgPct = 20,
  onChange,
  onChangeResistantDmgPct,
  compact = false,
  disabled = false,
  readOnly = false,
  label,
  showClear = true,
  className = '',
}: ElementWeaknessBarProps) {
  const sanitized = sanitizeElementModifiers(weak, resistant);
  const weakSet = new Set(sanitized.weak);
  const resistantSet = new Set(sanitized.resistant);
  const isLocked = disabled || readOnly;
  const hasAny = sanitized.weak.length > 0 || sanitized.resistant.length > 0;
  const resPct: ResistantDmgPct = resistantDmgPct === 40 ? 40 : 20;
  const resistTooltip =
    resPct === 40
      ? '40% DMG RES · 20% Daze & Anomaly RES'
      : '20% DMG, Daze & Anomaly RES';

  const handleToggleWeak = (attribute: Attribute) => {
    if (isLocked) return;
    onChange(toggleWeakAttribute(sanitized.weak, sanitized.resistant, attribute));
  };

  const handleToggleResistant = (attribute: Attribute) => {
    if (isLocked) return;
    onChange(
      toggleResistantAttribute(sanitized.weak, sanitized.resistant, attribute)
    );
  };

  const handleCycle = (attribute: Attribute) => {
    if (isLocked) return;
    onChange(cycleAttributeModifier(sanitized.weak, sanitized.resistant, attribute));
  };

  const handleClear = () => {
    if (isLocked || !hasAny) return;
    onChange({ weak: [], resistant: [] });
  };

  const resistanceTierToggle =
    onChangeResistantDmgPct && !readOnly ? (
      <div
        className="inline-flex items-center rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-0.5 text-[11px]"
        role="group"
        aria-label="Resistance DMG tier"
      >
        {([20, 40] as const).map((pct) => {
          const active = resPct === pct;
          return (
            <button
              key={pct}
              type="button"
              disabled={isLocked}
              aria-pressed={active}
              data-resist-pct={pct}
              onClick={() => onChangeResistantDmgPct(pct)}
              title={
                pct === 40
                  ? '40% DMG RES (20% Daze & Anomaly RES)'
                  : '20% DMG, Daze & Anomaly RES'
              }
              className={`rounded px-1.5 py-0.5 font-mono-num font-semibold transition-colors ${
                active
                  ? 'bg-[rgba(239,68,68,0.18)] text-[var(--status-danger)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              } ${isLocked ? 'cursor-not-allowed opacity-65' : 'cursor-pointer'}`}
            >
              {pct}%
            </button>
          );
        })}
      </div>
    ) : null;

  if (compact) {
    return (
      <div
        className={`rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] p-2.5 ${className}`}
        data-testid="element-weakness-bar"
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-display font-bold tracking-wider text-[var(--text-secondary)]">
              {label ?? 'Element Modifiers'}
            </span>
            <span className="font-mono-num text-[var(--text-muted)]">
              Tap to cycle: Neutral → Weak → Resist ({resPct === 40 ? '-40% DMG' : '-20%'})
            </span>
            {resistanceTierToggle}
          </div>
          {showClear && hasAny && !isLocked && (
            <button
              type="button"
              onClick={handleClear}
              className="min-h-[32px] rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              Clear
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Attribute modifiers">
          {ATTRIBUTES.map((attribute) => {
            const isWeak = weakSet.has(attribute);
            const isResistant = resistantSet.has(attribute);
            const { bgVar, borderVar, colorVar } = getAttributeCssVars(attribute);

            const stateLabel = isWeak ? 'Weak' : isResistant ? 'Resist' : 'Neutral';

            return (
              <button
                key={attribute}
                type="button"
                disabled={isLocked}
                onClick={() => handleCycle(attribute)}
                aria-label={`${attribute}: ${stateLabel}`}
                aria-pressed={isWeak || isResistant}
                data-attribute={attribute}
                data-mod-state={isWeak ? 'weak' : isResistant ? 'resistant' : 'neutral'}
                style={
                  isWeak
                    ? {
                        backgroundColor: bgVar,
                        borderColor: borderVar,
                        color: 'var(--text-primary)',
                      }
                    : isResistant
                      ? {
                          backgroundColor: 'rgba(239, 68, 68, 0.12)',
                          borderColor: 'var(--status-danger)',
                          color: 'var(--text-primary)',
                        }
                      : undefined
                }
                className={`inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                  isWeak || isResistant
                    ? ''
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                } ${isLocked ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
              >
                <AttributeGlyph attribute={attribute} size={14} />
                <span>{attribute}</span>
                {isWeak && (
                  <span
                    className="font-mono-num rounded px-1 py-0.5 text-xs font-bold leading-none"
                    style={{ color: colorVar }}
                  >
                    +W
                  </span>
                )}
                {isResistant && (
                  <span className="font-mono-num rounded px-1 py-0.5 text-xs font-bold leading-none text-[var(--status-danger)]">
                    -R
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`@container min-w-0 space-y-2.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 ${className}`}
      data-testid="element-weakness-bar"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-display font-bold tracking-wider text-[var(--text-secondary)]">
            {label ?? 'Weakness & Resistance'}
          </span>
          <span className="font-mono-num rounded bg-[var(--bg-surface)] px-2 py-0.5 text-[var(--text-secondary)] border border-[var(--border-default)]">
            {sanitized.weak.length} Weak · {sanitized.resistant.length} Resist
          </span>
        </div>

        {showClear && hasAny && !isLocked && (
          <button
            type="button"
            onClick={handleClear}
            className="min-h-[36px] rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            Clear All
          </button>
        )}
      </div>

      {/* Weak Row */}
      <div className="flex flex-col gap-1.5 @[540px]:flex-row @[540px]:items-center @[540px]:gap-3">
        <div className="flex w-28 shrink-0 items-center gap-1.5 text-xs font-semibold text-[var(--status-success)]">
          <span
            className="inline-block h-2 w-2 rounded-full bg-[var(--status-success)]"
            aria-hidden="true"
          />
          <span>WEAK (+20%)</span>
        </div>
        <div
          className="flex flex-1 flex-wrap gap-1.5"
          role="group"
          aria-label="Weak attributes"
        >
          {ATTRIBUTES.map((attribute) => {
            const active = weakSet.has(attribute);
            const isOpp = resistantSet.has(attribute);
            const { bgVar, borderVar } = getAttributeCssVars(attribute);

            return (
              <button
                key={attribute}
                type="button"
                disabled={isLocked}
                aria-pressed={active}
                data-row="weak"
                data-attribute={attribute}
                onClick={() => handleToggleWeak(attribute)}
                style={
                  active
                    ? {
                        backgroundColor: bgVar,
                        borderColor: borderVar,
                        color: 'var(--text-primary)',
                      }
                    : undefined
                }
                className={`inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'font-semibold shadow-sm'
                    : isOpp
                      ? 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-muted)] opacity-75 hover:opacity-100 hover:border-[var(--border-strong)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                } ${isLocked ? 'cursor-not-allowed opacity-65' : 'cursor-pointer'}`}
              >
                <AttributeGlyph attribute={attribute} size={14} />
                <span>{attribute}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Resistant Row */}
      <div className="flex flex-col gap-1.5 @[540px]:flex-row @[540px]:items-center @[540px]:gap-3">
        <div
          className="flex shrink-0 flex-wrap items-center gap-1.5 text-xs font-semibold text-[var(--status-danger)] @[540px]:w-48"
          title={resistTooltip}
        >
          <span
            className="inline-block h-2 w-2 rounded-full bg-[var(--status-danger)]"
            aria-hidden="true"
          />
          <span>{resPct === 40 ? 'RESIST (-40% DMG)' : 'RESIST (-20%)'}</span>
          {resistanceTierToggle}
        </div>
        <div
          className="flex flex-1 flex-wrap gap-1.5"
          role="group"
          aria-label="Resistant attributes"
        >
          {ATTRIBUTES.map((attribute) => {
            const active = resistantSet.has(attribute);
            const isOpp = weakSet.has(attribute);

            return (
              <button
                key={attribute}
                type="button"
                disabled={isLocked}
                aria-pressed={active}
                data-row="resistant"
                data-attribute={attribute}
                onClick={() => handleToggleResistant(attribute)}
                style={
                  active
                    ? {
                        backgroundColor: 'rgba(239, 68, 68, 0.14)',
                        borderColor: 'var(--status-danger)',
                        color: 'var(--text-primary)',
                      }
                    : undefined
                }
                className={`inline-flex min-h-[44px] sm:min-h-[34px] items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'font-semibold shadow-sm'
                    : isOpp
                      ? 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-muted)] opacity-75 hover:opacity-100 hover:border-[var(--border-strong)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                } ${isLocked ? 'cursor-not-allowed opacity-65' : 'cursor-pointer'}`}
              >
                <AttributeGlyph attribute={attribute} size={14} />
                <span>{attribute}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
