import { cn } from '@/lib/cn';

/**
 * The DreamTeam mark: a bold "D" on a highlighter-yellow tile, like a letter marked on paper.
 * The colours are fixed (they are the brand, not the theme). `mono` draws the tile in the current
 * text colour with the letter cut out, for one-colour use.
 */
export const MARK_TILE = '#FFE14D';
export const MARK_INK = '#16150F';
/** The letter D on a 32 px grid (outer shape + counter, even-odd). */
export const MARK_D_PATH =
  'M9 7.5h7.2c5.4 0 9.3 3.5 9.3 8.5s-3.9 8.5-9.3 8.5H9zm5.3 4.7v7.6h1.7c2.3 0 3.9-1.5 3.9-3.8s-1.6-3.8-3.9-3.8z';

export function LogoMark({
  size = 28,
  mono,
  className,
}: {
  size?: number;
  mono?: boolean;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      className={cn('shrink-0', className)}
      aria-hidden
      focusable="false"
    >
      {mono ? (
        <path
          fillRule="evenodd"
          fill="currentColor"
          d={`M7 0h18a7 7 0 0 1 7 7v18a7 7 0 0 1-7 7H7a7 7 0 0 1-7-7V7a7 7 0 0 1 7-7z${MARK_D_PATH}`}
        />
      ) : (
        <>
          <rect width="32" height="32" rx="7" fill={MARK_TILE} />
          <path fillRule="evenodd" fill={MARK_INK} d={MARK_D_PATH} />
        </>
      )}
    </svg>
  );
}

export interface LogoProps {
  /** `full` = mark + wordmark, `mark` = icon only. */
  variant?: 'full' | 'mark';
  size?: number;
  className?: string;
}

/** DreamTeam logo. The wordmark is live text in the display face, so it stays crisp and themeable. */
export function Logo({ variant = 'full', size = 28, className }: LogoProps) {
  if (variant === 'mark') return <LogoMark size={size} className={className} />;
  return (
    <span className={cn('inline-flex items-center gap-2 select-none', className)}>
      <LogoMark size={size} />
      <span
        className="font-display text-ink font-bold"
        style={{ fontSize: Math.round(size * 0.58), lineHeight: 1, letterSpacing: '-0.045em' }}
      >
        DreamTeam
      </span>
    </span>
  );
}
