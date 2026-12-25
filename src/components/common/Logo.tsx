import { BRAND } from '@/src/constants/brand';
import { cn } from '@/src/utils/cn';

export type LogoSize = 'sm' | 'md' | 'lg';
export type LogoVariant = 'full' | 'mark';
export type LogoTone = 'dark' | 'light';

export interface LogoProps {
  size?: LogoSize;
  variant?: LogoVariant;
  tone?: LogoTone;
  showTagline?: boolean;
  className?: string;
}

const MARK_SIZE_CLASSES: Record<LogoSize, string> = {
  sm: 'h-9 w-9 rounded-xl',
  md: 'h-11 w-11 rounded-xl',
  lg: 'h-16 w-16 rounded-2xl',
};

const SVG_PIXEL_SIZE: Record<LogoSize, number> = {
  sm: 20,
  md: 24,
  lg: 36,
};

const WORDMARK_SIZE_CLASSES: Record<LogoSize, string> = {
  sm: 'text-lg',
  md: 'text-xl',
  lg: 'text-3xl',
};

const TAGLINE_SIZE_CLASSES: Record<LogoSize, string> = {
  sm: 'text-[11px]',
  md: 'text-xs',
  lg: 'text-sm',
};

export function Logo({
  size = 'md',
  variant = 'full',
  tone = 'dark',
  showTagline = false,
  className,
}: LogoProps) {
  const iconSize = SVG_PIXEL_SIZE[size];
  const textColor =
    tone === 'light'
      ? 'text-[var(--spotza-white)]'
      : 'text-[var(--spotza-deep-forest)]';
  const taglineColor =
    tone === 'light'
      ? 'text-[var(--spotza-mint)]'
      : 'text-[var(--spotza-secondary-green)]';

  return (
    <div className={cn('inline-flex items-center gap-3', className)}>
      <span
        className={cn(
          'inline-flex shrink-0 items-center justify-center bg-[var(--spotza-deep-forest)] shadow-sm ring-1 ring-[var(--spotza-emerald)]/25',
          MARK_SIZE_CLASSES[size]
        )}
        aria-hidden={variant === 'full'}
        aria-label={variant === 'mark' ? `${BRAND.name} logo` : undefined}
      >
        <svg
          width={iconSize}
          height={iconSize}
          viewBox="0 0 36 36"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <rect
            x="4"
            y="4"
            width="28"
            height="28"
            rx="8"
            stroke="#20C982"
            strokeWidth="2.5"
          />
          <path
            d="M14 25V11H19.5C22.2614 11 24.5 13.0147 24.5 15.5C24.5 17.9853 22.2614 20 19.5 20H14"
            stroke="#DDF7EA"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="23.5" cy="24" r="2.25" fill="#20C982" />
        </svg>
      </span>

      {variant === 'full' && (
        <span className="flex flex-col leading-none">
          <span
            className={cn(
              'font-extrabold tracking-tight',
              WORDMARK_SIZE_CLASSES[size],
              textColor
            )}
          >
            {BRAND.name}
          </span>
          {showTagline && (
            <span
              className={cn(
                'mt-1 font-medium tracking-normal',
                TAGLINE_SIZE_CLASSES[size],
                taglineColor
              )}
            >
              {BRAND.tagline}
            </span>
          )}
        </span>
      )}
    </div>
  );
}
