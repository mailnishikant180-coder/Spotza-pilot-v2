import type { ElementType, ReactNode } from 'react';
import { cn } from '@/src/utils/cn';

export type ContainerMaxWidth = 'sm' | 'md' | 'lg' | 'xl' | 'full';

export interface ContainerProps {
  children: ReactNode;
  maxWidth?: ContainerMaxWidth;
  padded?: boolean;
  as?: ElementType;
  className?: string;
}

const MAX_WIDTH_CLASSES: Record<ContainerMaxWidth, string> = {
  sm: 'max-w-2xl',
  md: 'max-w-4xl',
  lg: 'max-w-6xl',
  xl: 'max-w-7xl',
  full: 'max-w-full',
};

export function Container({
  children,
  maxWidth = 'lg',
  padded = true,
  as: Component = 'div',
  className,
}: ContainerProps) {
  return (
    <Component
      className={cn(
        'mx-auto w-full',
        MAX_WIDTH_CLASSES[maxWidth],
        padded && 'px-4 sm:px-6 lg:px-8',
        className
      )}
    >
      {children}
    </Component>
  );
}
