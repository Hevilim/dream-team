import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

/** Count of unread chat messages (`Project.unread_messages`); renders nothing at zero. */
export function UnreadBadge({ count, className }: { count: number | undefined; className?: string }) {
  const { t } = useTranslation();
  if (!count || count <= 0) return null;
  return (
    <span
      className={cn(
        'bg-brand text-on-brand tabular inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] leading-none font-semibold',
        className,
      )}
    >
      <span aria-hidden>{count > 99 ? '99+' : count}</span>
      <span className="sr-only">{t('chat:unreadBadge', { count })}</span>
    </span>
  );
}
