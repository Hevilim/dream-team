import { useTranslation } from 'react-i18next';
import { useAiUsage } from '@/api';
import { Skeleton, Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';

/** "12 of 40 requests today" — the per-user daily AI allowance from `GET /ai/usage`. */
export function UsageMeter({ className }: { className?: string }) {
  const { t } = useTranslation();
  const usage = useAiUsage();

  if (usage.isPending) return <Skeleton className={cn('h-8 w-44', className)} />;
  if (!usage.data) return null;

  const { used_today: used, daily_limit: limit, enabled } = usage.data;
  if (!enabled) {
    return <p className={cn('text-muted text-xs', className)}>{t('ai:usage.disabled')}</p>;
  }
  const exhausted = limit > 0 && used >= limit;
  const ratio = limit > 0 ? Math.min(1, used / limit) : 0;

  return (
    <Tooltip content={t('ai:usage.hint')}>
      <div tabIndex={0} className={cn(
          'flex min-w-0 items-center gap-3 rounded-sm sm:flex-col sm:items-stretch sm:gap-1',
          className,
        )}>
        <p className={cn('tabular shrink-0 truncate text-xs', exhausted ? 'text-warning-ink font-medium' : 'text-muted')}>
          {exhausted ? t('ai:usage.exhausted', { limit }) : t('ai:usage.label', { used, limit })}
        </p>
        <div
          role="progressbar"
          aria-label={t('ai:usage.aria')}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(used, limit)}
          className="bg-hover h-1 w-full min-w-16 overflow-hidden rounded-full"
        >
          <div
            className={cn(
              'h-full rounded-full transition-[width] duration-300',
              exhausted ? 'bg-warning-solid' : 'bg-accent',
            )}
            style={{ width: `${ratio * 100}%` }}
          />
        </div>
      </div>
    </Tooltip>
  );
}
