import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';
import { cn } from '@/src/utils/cn';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex w-full flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--spotza-deep-forest)]/15 bg-[var(--spotza-warm-white)]/70 text-center',
        compact ? 'px-5 py-8' : 'px-6 py-12',
        className
      )}
    >
      <div
        aria-hidden="true"
        className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--spotza-mint)] text-[var(--spotza-deep-forest)]"
      >
        {icon ?? <Inbox className="h-5 w-5" />}
      </div>

      <h3 className="text-base font-bold text-[var(--spotza-deep-forest)]">
        {title}
      </h3>

      {description && (
        <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-[var(--spotza-text-secondary)]">
          {description}
        </p>
      )}

      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
