import {
  forwardRef,
  useId,
  useState,
  type ChangeEvent,
  type TextareaHTMLAttributes,
} from 'react';
import { AlertCircle } from 'lucide-react';
import { cn } from '@/src/utils/cn';

export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  helperText?: string;
  error?: string;
  showCharacterCount?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      id,
      label,
      helperText,
      error,
      disabled = false,
      required = false,
      maxLength,
      showCharacterCount = Boolean(maxLength),
      rows = 4,
      value,
      defaultValue,
      onChange,
      className,
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const textareaId = id ?? generatedId;
    const helperId = `${textareaId}-helper`;
    const errorId = `${textareaId}-error`;

    const initialLength =
      typeof value === 'string'
        ? value.length
        : typeof defaultValue === 'string'
          ? defaultValue.length
          : 0;

    const [uncontrolledLength, setUncontrolledLength] = useState(initialLength);

    const currentLength =
      typeof value === 'string' ? value.length : uncontrolledLength;

    const hasError = Boolean(error);
    const describedBy = [
      hasError ? errorId : null,
      helperText ? helperId : null,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

    const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
      if (value === undefined) {
        setUncontrolledLength(event.target.value.length);
      }
      onChange?.(event);
    };

    return (
      <div className="flex w-full flex-col gap-1.5">
        {label && (
          <label
            htmlFor={textareaId}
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

        <textarea
          ref={ref}
          id={textareaId}
          rows={rows}
          disabled={disabled}
          required={required}
          maxLength={maxLength}
          value={value}
          defaultValue={defaultValue}
          onChange={handleChange}
          aria-invalid={hasError || undefined}
          aria-describedby={describedBy}
          className={cn(
            'min-h-[112px] w-full rounded-xl border bg-[var(--spotza-white)] px-4 py-3 text-sm font-medium text-[var(--spotza-text-primary)] transition-colors duration-150',
            'placeholder:font-normal placeholder:text-[var(--spotza-text-secondary)]',
            'focus:outline-none focus:ring-2 focus:ring-offset-0',
            hasError
              ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/20'
              : 'border-[var(--spotza-deep-forest)]/15 hover:border-[var(--spotza-deep-forest)]/30 focus:border-[var(--spotza-emerald)] focus:ring-[var(--spotza-emerald)]/25',
            'disabled:cursor-not-allowed disabled:bg-[var(--spotza-warm-white)] disabled:text-[var(--spotza-text-secondary)] disabled:opacity-75',
            className
          )}
          {...rest}
        />

        <div className="flex items-start justify-between gap-3">
          <div className="flex-1">
            {hasError ? (
              <p
                id={errorId}
                role="alert"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B91C1C]"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </p>
            ) : (
              helperText && (
                <p
                  id={helperId}
                  className="text-xs text-[var(--spotza-text-secondary)]"
                >
                  {helperText}
                </p>
              )
            )}
          </div>

          {showCharacterCount && (
            <span
              className={cn(
                'shrink-0 text-xs font-medium tabular-nums',
                maxLength !== undefined && currentLength >= maxLength
                  ? 'text-[#B91C1C]'
                  : 'text-[var(--spotza-text-secondary)]'
              )}
            >
              {maxLength !== undefined
                ? `${currentLength}/${maxLength}`
                : `${currentLength} chars`}
            </span>
          )}
        </div>
      </div>
    );
  }
);

Textarea.displayName = 'Textarea';
