import { Spinner, type SpinnerSize } from '@/src/components/ui/Spinner';
import { cn } from '@/src/utils/cn';

export interface LoadingStateProps {
  label?: string;
  description?: string;
  size?: SpinnerSize;
  fullHeight?: boolean;
  className?: string;
}

export function LoadingState({
  label = 'Loading content',
  description,
  size = 'lg',
  fullHeight = false,
  className,
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex w-full flex-col items-center justify-center rounded-2xl border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] px-6 py-12 text-center',
        fullHeight && 'min-h-[320px]',
        className
      )}
    >
      <Spinner size={size} tone="emerald" label={label} />

      <p className="mt-4 text-sm font-bold text-[var(--spotza-deep-forest)]">
        {label}
      </p>

      {description && (
        <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--spotza-text-secondary)]">
          {description}
        </p>
      )}
    </div>
  );
}
