import { forwardRef, type InputHTMLAttributes } from 'react';
import { CloseIcon, SearchIcon } from '@/icons';

export interface SearchInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  shortcutHint?: string;
  containerClassName?: string;
}

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  function SearchInput(
    {
      value,
      onChange,
      onClear,
      placeholder = 'Search...',
      shortcutHint,
      containerClassName = '',
      className = '',
      'aria-label': ariaLabel,
      ...rest
    },
    ref
  ) {
    const handleClear = () => {
      onChange('');
      onClear?.();
    };

    return (
      <div
        className={[
          'relative flex min-w-0 items-center rounded-sm border border-[var(--border-default)] bg-[var(--bg-surface)] transition-colors focus-within:border-[var(--border-active)]',
          containerClassName,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none flex shrink-0 items-center pl-3 text-[var(--text-muted)]"
        >
          <SearchIcon size={16} />
        </span>

        <input
          ref={ref}
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={ariaLabel ?? placeholder}
          className={[
            'st-touch-adaptive min-w-0 flex-1 bg-transparent px-2.5 py-2 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none sm:min-h-[38px] sm:py-1.5 sm:text-sm',
            '[&::-webkit-search-cancel-button]:hidden',
            className,
          ]
            .filter(Boolean)
            .join(' ')}
          {...rest}
        />

        {value ? (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear search"
            className="st-touch-adaptive-icon mr-1 inline-flex min-h-[32px] min-w-[32px] shrink-0 items-center justify-center rounded-sm text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <CloseIcon size={15} />
          </button>
        ) : shortcutHint ? (
          <kbd className="mr-2.5 hidden rounded-sm border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono-num text-xs text-[var(--text-muted)] sm:inline-block">
            {shortcutHint}
          </kbd>
        ) : null}
      </div>
    );
  }
);
