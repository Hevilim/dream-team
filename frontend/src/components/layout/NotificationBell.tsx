import { Bell, BellOff, CheckCheck } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
  useUnreadCount,
} from '@/api/notifications';
import type { Notification } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/Popover';
import { Sheet } from '@/components/ui/Sheet';
import { SkeletonList } from '@/components/ui/Skeleton';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { formatRelative } from '@/lib/format';
import { useIsDesktop } from '@/lib/hooks';
import { useHistoryOverlay } from './useHistoryOverlay';
import {
  NOTIFICATION_STYLE,
  notificationDetail,
  notificationLink,
  NotificationTitle,
} from './notifications';

const toneClass = {
  neutral: 'bg-neutral-soft text-neutral-ink',
  brand: 'bg-brand-soft text-brand-ink',
  success: 'bg-success-soft text-success-ink',
  warning: 'bg-warning-soft text-warning-ink',
  danger: 'bg-danger-soft text-danger-ink',
  info: 'bg-info-soft text-info-ink',
  accent: 'bg-accent-soft text-accent-ink',
} as const;

function NotificationRow({ n, onOpen }: { n: Notification; onOpen: (n: Notification) => void }) {
  const { t } = useTranslation();
  const style = NOTIFICATION_STYLE[n.type] ?? NOTIFICATION_STYLE.task_updated;
  const Icon = style.icon;
  const unread = !n.read_at;
  const detail = notificationDetail(n, t);
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(n)}
        className="hover:bg-hover focus-visible:bg-hover flex w-full items-start gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors duration-150"
      >
        <span
          aria-hidden
          className={cn(
            'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full',
            toneClass[style.tone],
          )}
        >
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block text-[13px] leading-5', unread ? 'text-ink' : 'text-muted')}>
            <NotificationTitle notification={n} />
          </span>
          <span className="text-faint mt-0.5 block text-xs leading-4">
            {detail && <>{detail} · </>}
            <time dateTime={n.created_at}>{formatRelative(n.created_at)}</time>
          </span>
        </span>
        {unread && (
          <span className="bg-brand mt-2 size-2 shrink-0 rounded-full">
            <span className="sr-only">{t('notifications:unread')}</span>
          </span>
        )}
      </button>
    </li>
  );
}

/** List body shared by the desktop popover and the mobile sheet. */
function NotificationList({ onNavigate }: { onNavigate: (to: string) => void }) {
  const { t } = useTranslation();
  const query = useNotifications({ limit: 30 });
  const markRead = useMarkNotificationRead();

  const open = (n: Notification) => {
    if (!n.read_at) markRead.mutate(n.id);
    onNavigate(notificationLink(n));
  };

  if (query.isPending) return <SkeletonList rows={5} className="px-3 py-1" />;
  if (query.isError)
    return (
      <ErrorState
        size="compact"
        title={t('notifications:loadFailed')}
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  if (query.data.length === 0)
    return (
      <EmptyState
        size="compact"
        icon={<BellOff />}
        title={t('notifications:empty.title')}
        description={t('notifications:empty.text')}
        className="py-10"
      />
    );
  return (
    <ul className="flex flex-col gap-0.5 p-1.5">
      {query.data.map((n) => (
        <NotificationRow key={n.id} n={n} onOpen={open} />
      ))}
    </ul>
  );
}

function MarkAllButton({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation();
  const markAll = useMarkAllNotificationsRead();
  return (
    <Button
      variant="ghost"
      size="sm"
      leftIcon={<CheckCheck />}
      disabled={disabled}
      onClick={() => markAll.mutate()}
    >
      {t('notifications:markAllRead')}
    </Button>
  );
}

/** Bell with unread badge; opens a popover on desktop and a bottom sheet on phones. */
export function NotificationBell({ className }: { className?: string }) {
  const { t } = useTranslation();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const navigate = useNavigate();
  // On phones the sheet is a history entry, so the Back button closes it.
  const sheet = useHistoryOverlay('notifications');
  const isDesktop = useIsDesktop();
  const open = isDesktop ? popoverOpen : sheet.open;
  const setOpen = setPopoverOpen;
  const { data: unread = 0 } = useUnreadCount();
  const label =
    unread > 0 ? t('notifications:unreadCount', { count: unread }) : t('notifications:title');

  const trigger = (
    <button
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={isDesktop ? undefined : sheet.show}
      className={cn(
        'touch-target text-muted hover:bg-hover hover:text-ink relative inline-flex size-9 shrink-0 items-center justify-center rounded-md transition-colors duration-150',
        className,
      )}
    >
      <Bell className="size-[18px]" />
      {unread > 0 && (
        <span
          aria-hidden
          className="tabular bg-danger-solid ring-surface absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold text-white ring-2"
        >
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </button>
  );

  if (!isDesktop) {
    return (
      <>
        {trigger}
        <Sheet
          open={open}
          onOpenChange={(next) => (next ? sheet.show() : sheet.hide())}
          side="bottom"
          title={t('notifications:title')}
          className="h-[80dvh]"
        >
          <div className="-mx-3">
            <div className="flex justify-end px-1.5 pb-1">
              <MarkAllButton disabled={unread === 0} />
            </div>
            {open && <NotificationList onNavigate={sheet.go} />}
          </div>
        </Sheet>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip content={t('notifications:title')} disabled={open}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      </Tooltip>
      <PopoverContent className="flex w-[400px] flex-col" aria-label={t('notifications:title')}>
        <div className="border-line flex items-center justify-between gap-2 border-b py-2 pr-2 pl-4">
          <h2 className="text-ink font-sans text-sm font-semibold tracking-normal">
            {t('notifications:title')}
          </h2>
          <MarkAllButton disabled={unread === 0} />
        </div>
        <div className="max-h-[min(60dvh,480px)] overflow-y-auto">
          <NotificationList
            onNavigate={(to) => {
              setOpen(false);
              navigate(to);
            }}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}
