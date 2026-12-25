import { forwardRef, useId, type SelectHTMLAttributes } from 'react';
import { AlertCircle, ChevronDown } from 'lucide-react';
import { cn } from '@/src/utils/cn';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  options: readonly SelectOption[];
  placeholder?: string;
  helperText?: string;
  error?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      id,
      label,
      options,
      placeholder,
      helperText,
      error,
      disabled = false,
      required = false,
      className,
      defaultValue,
      value,
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const selectId = id ?? generatedId;
    const helperId = `${selectId}-helper`;
    const errorId = `${selectId}-error`;
    const hasError = Boolean(error);

    const describedBy = [
      hasError ? errorId : null,
      helperText ? helperId : null,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

    const resolvedDefaultValue =
      value === undefined && defaultValue === undefined && placeholder
        ? ''
        : defaultValue;

    return (
      <div className="flex w-full flex-col gap-1.5">
        {label && (
          <label
            htmlFor={selectId}
            className="text-sm font-semibold text-[var(--spotza-text-primary)]"
          >
            {label}
            {required && (
              <span aria-hidden="true" className="ml-1 text-[#B91C1C]">
                *
              </span>
            )}
          </label>
        )}

        <div className="relative flex items-center">
          <select
            ref={ref}
            id={selectId}
            disabled={disabled}
            required={required}
            value={value}
            defaultValue={resolvedDefaultValue}
            aria-invalid={hasError || undefined}
            aria-describedby={describedBy}
            className={cn(
              'min-h-[50px] w-full appearance-none rounded-xl border bg-[var(--spotza-white)] pl-4 pr-11 text-sm font-medium text-[var(--spotza-text-primary)] transition-colors duration-150',
              'focus:outline-none focus:ring-2 focus:ring-offset-0',
              hasError
                ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/20'
                : 'border-[var(--spotza-deep-forest)]/15 hover:border-[var(--spotza-deep-forest)]/30 focus:border-[var(--spotza-emerald)] focus:ring-[var(--spotza-emerald)]/25',
              'disabled:cursor-not-allowed disabled:bg-[var(--spotza-warm-white)] disabled:text-[var(--spotza-text-secondary)] disabled:opacity-75',
              className
            )}
            {...rest}
          >
            {placeholder && (
              <option value="" disabled>
                {placeholder}
              </option>
            )}
            {options.map((option) => (
              <option
                key={option.value}
                value={option.value}
                disabled={option.disabled}
              >
                {option.label}
              </option>
            ))}
          </select>

          <ChevronDown
            aria-hidden="true"
            className="pointer-events-none absolute right-3.5 h-4 w-4 text-[var(--spotza-text-secondary)]"
          />
        </div>

        {hasError && (
          <p
            id={errorId}
            role="alert"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B91C1C]"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}

        {helperText && !hasError && (
          <p
            id={helperId}
            className="text-xs text-[var(--spotza-text-secondary)]"
          >
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

Select.displayName = 'Select';
