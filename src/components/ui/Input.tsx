import {
  forwardRef,
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { cn } from '@/src/utils/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
  leftIcon?: ReactNode;
  rightElement?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      id,
      label,
      helperText,
      error,
      disabled = false,
      required = false,
      type = 'text',
      leftIcon,
      rightElement,
      className,
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const helperId = `${inputId}-helper`;
    const errorId = `${inputId}-error`;
    const [showPassword, setShowPassword] = useState(false);

    const isPassword = type === 'password';
    const resolvedType = isPassword ? (showPassword ? 'text' : 'password') : type;
    const hasError = Boolean(error);

    const describedBy = [
      hasError ? errorId : null,
      helperText ? helperId : null,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

    return (
      <div className="flex w-full flex-col gap-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="text-sm font-semibold text-[var(--spotza-text-primary)]"
          >
            {label}
            {required && (
              <span
                aria-hidden="true"
                className="ml-1 text-[#B91C1C]"
              >
                *
              </span>
            )}
          </label>
        )}

        <div className="relative flex items-center">
          {leftIcon && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 inline-flex items-center text-[var(--spotza-text-secondary)]"
            >
              {leftIcon}
            </span>
          )}

          <input
            ref={ref}
            id={inputId}
            type={resolvedType}
            disabled={disabled}
            required={required}
            aria-invalid={hasError || undefined}
            aria-describedby={describedBy}
            className={cn(
              'min-h-[50px] w-full rounded-xl border bg-[var(--spotza-white)] px-4 text-sm font-medium text-[var(--spotza-text-primary)] transition-colors duration-150',
              'placeholder:font-normal placeholder:text-[var(--spotza-text-secondary)]',
              'focus:outline-none focus:ring-2 focus:ring-offset-0',
              hasError
                ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/20'
                : 'border-[var(--spotza-deep-forest)]/15 hover:border-[var(--spotza-deep-forest)]/30 focus:border-[var(--spotza-emerald)] focus:ring-[var(--spotza-emerald)]/25',
              'disabled:cursor-not-allowed disabled:bg-[var(--spotza-warm-white)] disabled:text-[var(--spotza-text-secondary)] disabled:opacity-75',
              Boolean(leftIcon) && 'pl-11',
              (isPassword || Boolean(rightElement)) && 'pr-12',
              className
            )}
            {...rest}
          />

          {isPassword ? (
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              disabled={disabled}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              className={cn(
                'absolute right-1.5 inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--spotza-text-secondary)] transition-colors',
                'hover:bg-[var(--spotza-warm-white)] hover:text-[var(--spotza-deep-forest)]',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)]',
                'disabled:pointer-events-none disabled:opacity-50'
              )}
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          ) : (
            rightElement && (
              <span className="absolute right-3.5 inline-flex items-center">
                {rightElement}
              </span>
            )
          )}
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

Input.displayName = 'Input';
