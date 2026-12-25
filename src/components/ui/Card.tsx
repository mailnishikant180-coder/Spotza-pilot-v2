import type { KeyboardEvent, ReactNode } from 'react';
import { cn } from '@/src/utils/cn';

export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps {
  children: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
  interactive?: boolean;
  onClick?: () => void;
  padding?: CardPadding;
  className?: string;
}

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: 'p-0',
  sm: 'p-4',
  md: 'p-6',
  lg: 'p-8',
};

const HEADER_FOOTER_PADDING: Record<CardPadding, string> = {
  none: 'px-6 py-4',
  sm: 'px-4 py-3',
  md: 'px-6 py-4',
  lg: 'px-8 py-5',
};

export function Card({
  children,
  header,
  footer,
  interactive = false,
  onClick,
  padding = 'md',
  className,
}: CardProps) {
  const isClickable = interactive || Boolean(onClick);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onClick) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onClick();
    }
  };

  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={onClick ? handleKeyDown : undefined}
      className={cn(
        'overflow-hidden rounded-[16px] border border-[var(--spotza-border-subtle)] bg-[var(--spotza-white)] text-[var(--spotza-text-primary)] shadow-[0_2px_12px_rgba(16,45,37,0.04)]',
        isClickable &&
          'cursor-pointer transition-all duration-150 hover:-translate-y-0.5 hover:border-[var(--spotza-emerald)]/50 hover:shadow-[0_10px_28px_rgba(16,45,37,0.08)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--spotza-emerald)] focus-visible:ring-offset-2',
        className
      )}
    >
      {header && (
        <div
          className={cn(
            'border-b border-[var(--spotza-border-subtle)]',
            HEADER_FOOTER_PADDING[padding]
          )}
        >
          {header}
        </div>
      )}

      <div className={PADDING_CLASSES[padding]}>{children}</div>

      {footer && (
        <div
          className={cn(
            'border-t border-[var(--spotza-border-subtle)] bg-[var(--spotza-warm-white)]/70',
            HEADER_FOOTER_PADDING[padding]
          )}
        >
          {footer}
        </div>
      )}
    </div>
  );
}
