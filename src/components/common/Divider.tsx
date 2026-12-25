import { cn } from '@/src/utils/cn';

export type DividerSpacing = 'none' | 'sm' | 'md' | 'lg';

export interface DividerProps {
  label?: string;
  spacing?: DividerSpacing;
  className?: string;
}

const SPACING_CLASSES: Record<DividerSpacing, string> = {
  none: 'my-0',
  sm: 'my-4',
  md: 'my-6',
  lg: 'my-8',
};

export function Divider({ label, spacing = 'md', className }: DividerProps) {
  if (label) {
    return (
      <div
        role="separator"
        aria-orientation="horizontal"
        className={cn('flex items-center gap-3', SPACING_CLASSES[spacing], className)}
      >
        <span className="h-px flex-1 bg-[var(--spotza-border-subtle)]" />
        <span className="text-xs font-semibold text-[var(--spotza-text-secondary)]">
          {label}
        </span>
        <span className="h-px flex-1 bg-[var(--spotza-border-subtle)]" />
      </div>
    );
  }

  return (
    <hr
      className={cn(
        'h-px w-full border-0 bg-[var(--spotza-border-subtle)]',
        SPACING_CLASSES[spacing],
        className
      )}
    />
  );
}
