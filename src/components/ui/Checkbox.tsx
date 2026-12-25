import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/src/utils/cn';

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: ReactNode;
  description?: ReactNode;
  error?: string;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  (
    {
      id,
      label,
      description,
      error,
      disabled = false,
      required = false,
      checked,
      defaultChecked,
      onChange,
      className,
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const checkboxId = id ?? generatedId;
    const descriptionId = `${checkboxId}-desc`;
    const errorId = `${checkboxId}-error`;
    const hasError = Boolean(error);

    const describedBy = [
      description ? descriptionId : null,
      hasError ? errorId : null,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

    return (
      <div className={cn('flex flex-col gap-1', className)}>
        <label
          htmlFor={checkboxId}
          className={cn(
            'group inline-flex min-h-[44px] cursor-pointer items-start gap-3 py-2 select-none',
            disabled && 'cursor-not-allowed opacity-60'
          )}
        >
          <span className="relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
            <input
              ref={ref}
              id={checkboxId}
              type="checkbox"
              disabled={disabled}
              required={required}
              checked={checked}
              defaultChecked={defaultChecked}
              onChange={onChange}
              aria-invalid={hasError || undefined}
              aria-describedby={describedBy}
              className="peer sr-only"
              {...rest}
            />
            <span
              aria-hidden="true"
              className={cn(
                'flex h-5 w-5 items-center justify-center rounded-md border transition-colors duration-150',
                'border-[var(--spotza-deep-forest)]/25 bg-[var(--spotza-white)] text-transparent',
                'group-hover:border-[var(--spotza-deep-forest)]/45',
                'peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--spotza-emerald)] peer-focus-visible:ring-offset-2',
                'peer-checked:border-[var(--spotza-emerald)] peer-checked:bg-[var(--spotza-emerald)] peer-checked:text-[var(--spotza-deep-forest)]',
                hasError && 'border-[#DC2626]'
              )}
            >
              <Check className="h-3.5 w-3.5 stroke-[3]" />
            </span>
          </span>

          <span className="flex flex-col">
            <span className="text-sm font-medium leading-5 text-[var(--spotza-text-primary)]">
              {label}
              {required && (
                <span aria-hidden="true" className="ml-1 text-[#B91C1C]">
                  *
                </span>
              )}
            </span>
            {description && (
              <span
                id={descriptionId}
                className="mt-0.5 text-xs text-[var(--spotza-text-secondary)]"
              >
                {description}
              </span>
            )}
          </span>
        </label>

        {hasError && (
          <p id={errorId} role="alert" className="pl-8 text-xs font-medium text-[#B91C1C]">
            {error}
          </p>
        )}
      </div>
    );
  }
);

Checkbox.displayName = 'Checkbox';
