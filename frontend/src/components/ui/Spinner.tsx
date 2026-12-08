import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

export interface SpinnerProps {
  size?: number;
  className?: string;
  /** Accessible label; defaults to "Loading…". Pass `null` when the spinner is decorative. */
  label?: string | null;
}

/** Inline progress indicator for buttons and small async areas. Page content uses Skeleton. */
export function Spinner({ size = 16, className, label }: SpinnerProps) {
  const { t } = useTranslation();
  const text = label === undefined ? t('common:loading') : label;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={cn('shrink-0 animate-spin', className)}
      role={text ? 'status' : undefined}
      aria-label={text ?? undefined}
      aria-hidden={text ? undefined : true}
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.22" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
