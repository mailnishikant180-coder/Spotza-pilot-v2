import { useEffect, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { IconButton } from '@/src/components/common/IconButton';
import { cn } from '@/src/utils/cn';

export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastData {
  id: string;
  variant: ToastVariant;
  title?: string;
  message: string;
  durationMs?: number;
}

export interface ToastProps {
  variant?: ToastVariant;
  title?: string;
  message: string;
  onClose?: () => void;
  durationMs?: number;
  className?: string;
}

const VARIANT_CLASSES: Record<ToastVariant, string> = {
  success:
    'border-[var(--spotza-emerald)]/40 bg-[var(--spotza-white)] text-[var(--spotza-deep-forest)]',
  error: 'border-[#DC2626]/35 bg-[var(--spotza-white)] text-[#7F1D1D]',
  info: 'border-[var(--spotza-deep-forest)]/15 bg-[var(--spotza-white)] text-[var(--spotza-deep-forest)]',
};

const ICON_BADGE_CLASSES: Record<ToastVariant, string> = {
  success: 'bg-[var(--spotza-mint)] text-[#138A57]',
  error: 'bg-[#FEE2E2] text-[#B91C1C]',
  info: 'bg-[#EDF5F1] text-[var(--spotza-secondary-green)]',
};

const DEFAULT_ICONS: Record<ToastVariant, ReactNode> = {
  success: <CheckCircle2 className="h-4 w-4" aria-hidden="true" />,
  error: <AlertCircle className="h-4 w-4" aria-hidden="true" />,
  info: <Info className="h-4 w-4" aria-hidden="true" />,
};

const DEFAULT_TITLES: Record<ToastVariant, string> = {
  success: 'Success',
  error: 'Error',
  info: 'Notice',
};

export function Toast({
  variant = 'info',
  title,
  message,
  onClose,
  durationMs,
  className,
}: ToastProps) {
  useEffect(() => {
    if (!durationMs || !onClose) return;
    const timer = window.setTimeout(onClose, durationMs);
    return () => window.clearTimeout(timer);
  }, [durationMs, onClose]);

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      aria-live={variant === 'error' ? 'assertive' : 'polite'}
      className={cn(
        'flex w-full max-w-sm items-start gap-3 rounded-2xl border p-4 shadow-[0_12px_32px_rgba(16,45,37,0.12)]',
        VARIANT_CLASSES[variant],
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
          ICON_BADGE_CLASSES[variant]
        )}
      >
        {DEFAULT_ICONS[variant]}
      </span>

      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold leading-5">
          {title ?? DEFAULT_TITLES[variant]}
        </p>
        <p className="mt-0.5 text-xs leading-relaxed text-[var(--spotza-text-secondary)]">
          {message}
        </p>
      </div>

      {onClose && (
        <IconButton
          ariaLabel="Close notification"
          variant="ghost"
          size="sm"
          onClick={onClose}
          className="-mr-1.5 -mt-1.5 h-9 w-9 min-h-[36px] min-w-[36px]"
          icon={<X className="h-4 w-4" />}
        />
      )}
    </div>
  );
}

export interface ToastContainerProps {
  toasts: readonly ToastData[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) {
    return null;
  }

  return (
    <div
      aria-label="Notifications"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2.5 sm:right-6 sm:bottom-6"
    >
      {toasts.map((toast) => (
        <div key={toast.id} className="pointer-events-auto">
          <Toast
            variant={toast.variant}
            title={toast.title}
            message={toast.message}
            durationMs={toast.durationMs ?? 4500}
            onClose={() => onDismiss(toast.id)}
          />
        </div>
      ))}
    </div>
  );
}
