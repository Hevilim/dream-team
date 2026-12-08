import { KeyRound, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAdminPasswordResets } from '@/api/admin';
import type { PasswordResetRequest } from '@/api/types';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Table, type Column } from '@/components/ui/Table';
import { useFormat } from '@/lib/format';
import { displayName } from '@/lib/user';
import { AdminQueryError } from './components/AdminQueryError';
import { CopyButton } from './components/CopyButton';

/**
 * Pending “forgot password” requests. There is no outgoing e-mail in this deployment, so the
 * administrator hands the one-time link to the user personally.
 */
export default function AdminPasswordResetsPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const requests = useAdminPasswordResets();

  const columns: Column<PasswordResetRequest>[] = [
    {
      key: 'user',
      header: t('admin:resets.columns.user'),
      mobile: 'title',
      cell: (request) => (
        <div className="flex min-w-0 items-center gap-3">
          <Avatar user={request.user} size="md" />
          <div className="min-w-0">
            <div className="truncate font-medium">{displayName(request.user)}</div>
            <div className="text-muted truncate text-[13px] font-normal">
              @{request.user.username} · {request.email}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'requested',
      header: t('admin:resets.columns.requested'),
      cell: (request) => (
        <time
          dateTime={request.created_at}
          title={f.dateTime(request.created_at)}
          className="text-muted whitespace-nowrap"
        >
          {f.relative(request.created_at)}
        </time>
      ),
    },
    {
      key: 'expires',
      header: t('admin:resets.columns.expires'),
      cell: (request) => {
        const minutesLeft = (new Date(request.expires_at).getTime() - Date.now()) / 60_000;
        if (minutesLeft <= 0) return <Badge tone="neutral">{t('admin:resets.expired')}</Badge>;
        return (
          <span className="inline-flex items-center gap-2 whitespace-nowrap">
            <time dateTime={request.expires_at} className="tabular text-muted">
              {f.time(request.expires_at)}
            </time>
            <Badge tone={minutesLeft < 15 ? 'warning' : 'neutral'} size="sm">
              {f.relative(request.expires_at)}
            </Badge>
          </span>
        );
      },
    },
    {
      key: 'link',
      // Visible as the row label of the mobile card, screen-reader only in the table head.
      header: (
        <span className="relative">
          <span className="md:sr-only">{t('admin:resets.columns.link')}</span>
        </span>
      ),
      align: 'right',
      mobile: 'meta',
      cell: (request) => (
        <CopyButton
          value={request.reset_url}
          label={t('admin:resets.copyFor', { name: displayName(request.user) })}
          copiedMessage={t('admin:resets.copied')}
        >
          {t('admin:resets.copy')}
        </CopyButton>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-muted max-w-2xl text-[13px] leading-5">{t('admin:resets.intro')}</p>
        <Button
          leftIcon={<RefreshCw />}
          onClick={() => void requests.refetch()}
          loading={requests.isRefetching}
          className="shrink-0 self-start"
        >
          {t('admin:resets.refresh')}
        </Button>
      </div>

      {requests.isError ? (
        <AdminQueryError error={requests.error} onRetry={() => void requests.refetch()} />
      ) : (
        <Table
          label={t('nav:adminTabs.passwordResets')}
          columns={columns}
          rows={requests.data}
          rowKey={(request) => request.id}
          loading={requests.isPending}
          skeletonRows={4}
          empty={
            <div className="border-line bg-surface rounded-xl border">
              <EmptyState
                icon={<KeyRound />}
                title={t('admin:resets.empty.title')}
                description={t('admin:resets.empty.text')}
              />
            </div>
          }
        />
      )}
    </div>
  );
}
