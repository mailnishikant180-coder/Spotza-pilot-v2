import type { ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
} from 'lucide-react';
import { cn } from '@/src/utils/cn';

export type BadgeVariant =
  | 'default'
  | 'success'
  | 'warning'
  | 'error'
  | 'info';

export interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
  icon?: ReactNode;
  showIcon?: boolean;
  className?: string;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  default:
    'border-[var(--spotza-deep-forest)]/12 bg-[var(--spotza-warm-white)] text-[var(--spotza-text-primary)]',
  success:
    'border-[var(--spotza-emerald)]/35 bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]',
  warning: 'border-[#D97706]/30 bg-[#FEF3C7] text-[#78350F]',
  error: 'border-[#DC2626]/30 bg-[#FEE2E2] text-[#7F1D1D]',
  info: 'border-[var(--spotza-secondary-green)]/20 bg-[#EDF5F1] text-[var(--spotza-secondary-green)]',
};

const DEFAULT_ICONS: Record<BadgeVariant, ReactNode> = {
  default: null,
  success: <CheckCircle2 className="h-3.5 w-3.5 text-[#138A57]" aria-hidden="true" />,
  warning: <AlertTriangle className="h-3.5 w-3.5 text-[#B45309]" aria-hidden="true" />,
  error: <AlertCircle className="h-3.5 w-3.5 text-[#B91C1C]" aria-hidden="true" />,
  info: <Info className="h-3.5 w-3.5 text-[var(--spotza-secondary-green)]" aria-hidden="true" />,
};

export function Badge({
  children,
  variant = 'default',
  icon,
  showIcon = true,
  className,
}: BadgeProps) {
  const resolvedIcon = icon ?? (showIcon ? DEFAULT_ICONS[variant] : null);

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-semibold leading-none',
        VARIANT_CLASSES[variant],
        className
      )}
    >
      {resolvedIcon && (
        <span aria-hidden="true" className="inline-flex shrink-0 items-center">
          {resolvedIcon}
        </span>
      )}
      <span>{children}</span>
    </span>
  );
}
