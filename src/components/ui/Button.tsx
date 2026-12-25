import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/src/utils/cn';
import { Spinner } from './Spinner';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger';

export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  loadingText?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--spotza-emerald)] text-[var(--spotza-deep-forest)] hover:bg-[#1BB574] active:bg-[#179F65] shadow-xs',
  secondary:
    'bg-[var(--spotza-deep-forest)] text-[var(--spotza-white)] hover:bg-[var(--spotza-secondary-green)] active:bg-[#0B201A] shadow-xs',
  outline:
    'border border-[var(--spotza-deep-forest)]/20 bg-[var(--spotza-white)] text-[var(--spotza-deep-forest)] hover:border-[var(--spotza-deep-forest)]/40 hover:bg-[var(--spotza-warm-white)]',
  ghost:
    'bg-transparent text-[var(--spotza-deep-forest)] hover:bg-[var(--spotza-mint)]/65 active:bg-[var(--spotza-mint)]',
  danger:
    'bg-[#B91C1C] text-[var(--spotza-white)] hover:bg-[#991B1B] active:bg-[#7F1D1D] shadow-xs',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[44px] h-11 px-4 text-sm rounded-xl gap-2',
  md: 'min-h-[48px] h-12 px-5 text-sm rounded-xl gap-2',
  lg: 'min-h-[52px] h-[52px] px-6 text-base rounded-xl gap-2.5',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      children,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      loadingText,
      leftIcon,
      rightIcon,
      fullWidth = false,
      disabled = false,
      type = 'button',
      className,
      ...rest
    },
    ref
  ) => {
    const isDisabled = disabled || isLoading;

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={isLoading || undefined}
        className={cn(
          'inline-flex shrink-0 items-center justify-center whitespace-nowrap font-semibold transition-colors duration-150',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--spotza-white)]',
          'disabled:pointer-events-none disabled:opacity-50',
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          fullWidth && 'w-full',
          className
        )}
        {...rest}
      >
        {isLoading ? (
          <>
            <Spinner size="sm" tone="current" label={loadingText || 'Loading'} />
            <span>{loadingText ?? children}</span>
          </>
        ) : (
          <>
            {leftIcon && (
              <span aria-hidden="true" className="inline-flex shrink-0 items-center">
                {leftIcon}
              </span>
            )}
            <span>{children}</span>
            {rightIcon && (
              <span aria-hidden="true" className="inline-flex shrink-0 items-center">
                {rightIcon}
              </span>
            )}
          </>
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';
