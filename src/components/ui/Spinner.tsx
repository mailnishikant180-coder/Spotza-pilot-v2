import { cn } from '@/src/utils/cn';

export type SpinnerSize = 'sm' | 'md' | 'lg';
export type SpinnerTone = 'emerald' | 'forest' | 'white' | 'current';

export interface SpinnerProps {
  size?: SpinnerSize;
  tone?: SpinnerTone;
  label?: string;
  className?: string;
}

const SIZE_CLASSES: Record<SpinnerSize, string> = {
  sm: 'h-4 w-4 border-2',
  md: 'h-6 w-6 border-[2.5px]',
  lg: 'h-9 w-9 border-[3px]',
};

const TONE_CLASSES: Record<SpinnerTone, string> = {
  emerald: 'border-[var(--spotza-mint)] border-t-[var(--spotza-emerald)]',
  forest: 'border-[var(--spotza-deep-forest)]/15 border-t-[var(--spotza-deep-forest)]',
  white: 'border-white/30 border-t-white',
  current: 'border-current/25 border-t-current',
};

export function Spinner({
  size = 'md',
  tone = 'emerald',
  label = 'Loading',
  className,
}: SpinnerProps) {
  return (
    <span
      role="status"
      aria-label={label}
      className={cn('inline-flex items-center justify-center', className)}
    >
      <span
        aria-hidden="true"
        className={cn(
          'inline-block animate-spin rounded-full',
          SIZE_CLASSES[size],
          TONE_CLASSES[tone]
        )}
      />
      <span className="sr-only">{label}</span>
    </span>
  );
}
