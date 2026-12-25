import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/src/utils/cn';

export type IconButtonSize = 'sm' | 'md' | 'lg';
export type IconButtonVariant = 'default' | 'outline' | 'ghost' | 'primary';

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  icon: ReactNode;
  ariaLabel: string;
  size?: IconButtonSize;
  variant?: IconButtonVariant;
}

const SIZE_CLASSES: Record<IconButtonSize, string> = {
  sm: 'h-11 w-11 rounded-xl text-sm',
  md: 'h-12 w-12 rounded-xl text-base',
  lg: 'h-[52px] w-[52px] rounded-2xl text-lg',
};

const VARIANT_CLASSES: Record<IconButtonVariant, string> = {
  default:
    'bg-[var(--spotza-warm-white)] text-[var(--spotza-deep-forest)] hover:bg-[var(--spotza-mint)] active:bg-[var(--spotza-mint)]/80',
  outline:
    'border border-[var(--spotza-deep-forest)]/15 bg-[var(--spotza-white)] text-[var(--spotza-deep-forest)] hover:border-[var(--spotza-deep-forest)]/30 hover:bg-[var(--spotza-warm-white)]',
  ghost:
    'bg-transparent text-[var(--spotza-deep-forest)] hover:bg-[var(--spotza-mint)]/60',
  primary:
    'bg-[var(--spotza-emerald)] text-[var(--spotza-deep-forest)] hover:bg-[#1BB574] active:bg-[#179F65]',
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      icon,
      ariaLabel,
      size = 'md',
      variant = 'default',
      disabled = false,
      type = 'button',
      className,
      ...rest
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        aria-label={ariaLabel}
        disabled={disabled}
        className={cn(
          'inline-flex shrink-0 items-center justify-center transition-colors duration-150',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--spotza-white)]',
          'disabled:pointer-events-none disabled:opacity-50',
          SIZE_CLASSES[size],
          VARIANT_CLASSES[variant],
          className
        )}
        {...rest}
      >
        <span aria-hidden="true" className="inline-flex items-center justify-center">
          {icon}
        </span>
      </button>
    );
  }
);

IconButton.displayName = 'IconButton';
