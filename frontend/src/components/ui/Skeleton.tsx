import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

/** Placeholder block. Size it with classes: `<Skeleton className="h-4 w-40" />`. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('skeleton rounded-md', className)} />;
}

/** A few text lines of varying width. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  const widths = ['w-full', 'w-11/12', 'w-4/5', 'w-2/3', 'w-3/4'];
  return (
    <div aria-hidden className={cn('flex flex-col gap-2', className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn('h-3.5', widths[i % widths.length])} />
      ))}
    </div>
  );
}

/** List placeholder: avatar + two lines per row. */
export function SkeletonList({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div aria-hidden className={cn('flex flex-col', className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 py-2.5">
          <Skeleton className="size-8 rounded-full" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Grid of card placeholders. */
export function SkeletonCards({ count = 3, className }: { count?: number; className?: string }) {
  return (
    <div aria-hidden className={cn('grid gap-3 sm:grid-cols-2 xl:grid-cols-3', className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="border-line bg-surface rounded-xl border p-5">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="mt-3 h-3 w-4/5" />
          <Skeleton className="mt-6 h-1.5 w-full" />
        </div>
      ))}
    </div>
  );
}

/**
 * Wrap page-level skeletons so assistive tech announces the loading state once:
 *   if (query.isPending) return <LoadingRegion><SkeletonCards /></LoadingRegion>;
 */
export function LoadingRegion({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <div role="status" aria-busy="true" aria-live="polite" className={className}>
      <span className="sr-only">{t('common:loading')}</span>
      {children}
    </div>
  );
}
