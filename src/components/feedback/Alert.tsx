import type { ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';
import { IconButton } from '@/src/components/common/IconButton';
import { cn } from '@/src/utils/cn';

export type AlertVariant = 'success' | 'warning' | 'error' | 'info';

export interface AlertProps {
  variant?: AlertVariant;
  title?: string;
  children: ReactNode;
  icon?: ReactNode;
  onDismiss?: () => void;
  className?: string;
}

const VARIANT_CLASSES: Record<AlertVariant, string> = {
  success:
    'border-[var(--spotza-emerald)]/35 bg-[var(--spotza-mint)]/75 text-[var(--spotza-deep-forest)]',
  warning: 'border-[#D97706]/30 bg-[#FEF3C7]/85 text-[#78350F]',
  error: 'border-[#DC2626]/30 bg-[#FEE2E2]/85 text-[#7F1D1D]',
  info: 'border-[var(--spotza-secondary-green)]/20 bg-[#EDF5F1] text-[var(--spotza-deep-forest)]',
};

const DEFAULT_ICONS: Record<AlertVariant, ReactNode> = {
  success: (
    <CheckCircle2 className="h-5 w-5 text-[#138A57]" aria-hidden="true" />
  ),
  warning: (
    <AlertTriangle className="h-5 w-5 text-[#B45309]" aria-hidden="true" />
  ),
  error: <AlertCircle className="h-5 w-5 text-[#B91C1C]" aria-hidden="true" />,
  info: (
    <Info
      className="h-5 w-5 text-[var(--spotza-secondary-green)]"
      aria-hidden="true"
    />
  ),
};

const VARIANT_LABELS: Record<AlertVariant, string> = {
  success: 'Success',
  warning: 'Warning',
  error: 'Error',
  info: 'Information',
};

export function Alert({
  variant = 'info',
  title,
  children,
  icon,
  onDismiss,
  className,
}: AlertProps) {
  const role = variant === 'error' || variant === 'warning' ? 'alert' : 'status';

  return (
    <div
      role={role}
      className={cn(
        'flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-sm',
        VARIANT_CLASSES[variant],
        className
      )}
    >
      <span aria-hidden="true" className="mt-0.5 shrink-0">
        {icon ?? DEFAULT_ICONS[variant]}
      </span>

      <div className="min-w-0 flex-1">
        <p className="font-bold leading-5">
          {title ?? VARIANT_LABELS[variant]}
        </p>
        <div className="mt-1 text-sm leading-relaxed opacity-90">{children}</div>
      </div>

      {onDismiss && (
        <IconButton
          ariaLabel="Dismiss alert"
          variant="ghost"
          size="sm"
          onClick={onDismiss}
          className="-mr-1.5 -mt-1.5 h-9 w-9 min-h-[36px] min-w-[36px]"
          icon={<X className="h-4 w-4" />}
        />
      )}
    </div>
  );
}
