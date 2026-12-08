import { cn } from '@/lib/cn';

/** Five-point star with rounded corners — the DreamTeam mark. */
export const STAR_PATH =
  'M12 3 14.47 8.6 20.56 9.22 15.99 13.3 17.29 19.28 12 16.2 6.71 19.28 8.01 13.3 3.44 9.22 9.53 8.6Z';

export function StarMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={cn('shrink-0', className)}
      aria-hidden
      focusable="false"
    >
      <path
        d={STAR_PATH}
        fill="var(--color-star)"
        stroke="var(--color-star)"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** App icon: the star on a violet rounded square. */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      className={cn('shrink-0', className)}
      aria-hidden
      focusable="false"
    >
      <rect width="32" height="32" rx="8" fill="#5B21D6" />
      <g transform="translate(4.6 4.2) scale(0.95)">
        <path
          d={STAR_PATH}
          fill="var(--color-star)"
          stroke="var(--color-star)"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

export interface LogoProps {
  /** `full` = mark + wordmark, `mark` = icon only. */
  variant?: 'full' | 'mark';
  size?: number;
  /** `onDark` renders the wordmark in white (night-sky hero). */
  onDark?: boolean;
  className?: string;
}

/** DreamTeam logo. The wordmark is live text in the display face, so it stays crisp and themeable. */
export function Logo({ variant = 'full', size = 28, onDark, className }: LogoProps) {
  if (variant === 'mark') return <LogoMark size={size} className={className} />;
  return (
    <span className={cn('inline-flex items-center gap-2 select-none', className)}>
      <LogoMark size={size} />
      <span
        className={cn('font-display font-bold tracking-tight', onDark ? 'text-white' : 'text-ink')}
        style={{ fontSize: Math.round(size * 0.64), lineHeight: 1 }}
      >
        Dream<span className={onDark ? 'text-star' : 'text-brand-ink'}>Team</span>
      </span>
    </span>
  );
}
