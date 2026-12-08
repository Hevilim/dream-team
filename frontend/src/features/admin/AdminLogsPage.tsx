import { Download, Lock, ScrollText } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_PAGE_SIZE, useAdminLogs, useExportLogs } from '@/api/admin';
import { toastError } from '@/api/errors';
import type { ActivityLog, AdminLogsParams } from '@/api/types';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/Button';
import { DatePicker } from '@/components/ui/DatePicker';
import { EmptyState } from '@/components/ui/EmptyState';
import { controlClass } from '@/components/ui/Input';
import { Pagination } from '@/components/ui/Pagination';
import { SearchInput } from '@/components/ui/SearchInput';
import { Select } from '@/components/ui/Select';
import { Table, type Column } from '@/components/ui/Table';
import { cn } from '@/lib/cn';
import { useFormat } from '@/lib/format';
import { actionLabel } from './actionLabels';
import { AdminQueryError } from './components/AdminQueryError';
import { entityLabel, LogDetailSheet, ResultBadge } from './components/LogDetailSheet';
import { ActionFilter, UserFilter } from './components/LogFilters';
import { isoDateParam, oneOf, usePageInRange, useUrlFilters, useUrlSearch } from './urlState';

type Result = ActivityLog['result'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function AdminLogsPage() {
  const { t } = useTranslation();
  const f = useFormat();

  const url = useUrlFilters();
  const q = url.get('q') ?? '';
  const userRaw = url.get('user');
  const userId = userRaw && UUID_RE.test(userRaw) ? userRaw : undefined;
  const action = url.get('action');
  const result = oneOf<Result>(url.get('result'), ['success', 'failure']);
  const from = isoDateParam(url.get('from'));
  const to = isoDateParam(url.get('to'));
  const [search, setSearch] = useUrlSearch('q', url.set, q);
  const filtered = Boolean(q || userId || action || result || from || to);

  const filters: Omit<AdminLogsParams, 'page' | 'page_size'> = {
    q: q || undefined,
    user_id: userId,
    action,
    result,
    date_from: from,
    date_to: to,
  };
  const logs = useAdminLogs({ ...filters, page: url.page, page_size: DEFAULT_PAGE_SIZE });
  usePageInRange(logs.data, url.setPage);
  const exportCsv = useExportLogs();
  const [openEntry, setOpenEntry] = useState<ActivityLog | null>(null);

  const clearFilters = () => {
    setSearch('');
    url.set({ q: null, user: null, action: null, result: null, from: null, to: null });
  };

  const download = () =>
    exportCsv.mutate(filters, {
      onSuccess: () => toast.success(t('admin:logs.export.done')),
      onError: toastError,
    });

  const columns: Column<ActivityLog>[] = [
    {
      key: 'timestamp',
      header: t('admin:logs.columns.timestamp'),
      className: 'md:w-44',
      cell: (entry) => (
        <time dateTime={entry.timestamp} className="tabular text-muted whitespace-nowrap">
          {f.date(entry.timestamp, 'PP, HH:mm:ss')}
        </time>
      ),
    },
    {
      key: 'user',
      header: t('admin:logs.columns.user'),
      cell: (entry) =>
        entry.username ? (
          <span className="inline-block max-w-40 truncate align-bottom font-medium">
            {entry.username}
          </span>
        ) : (
          <span className="text-faint">{t('admin:logs.noUser')}</span>
        ),
    },
    {
      key: 'action',
      header: t('admin:logs.columns.action'),
      mobile: 'title',
      cell: (entry) => (
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium">{actionLabel(t, entry.action)}</span>
          <span className="md:hidden">
            {entry.result === 'failure' && <ResultBadge result={entry.result} />}
          </span>
        </span>
      ),
    },
    {
      key: 'details',
      header: t('admin:logs.columns.details'),
      className: 'md:min-w-72',
      cell: (entry) => (
        <span className="text-muted line-clamp-2 max-w-md min-w-0 text-[13px]">
          {entry.description || t('admin:logs.none')}
        </span>
      ),
    },
    {
      key: 'entity',
      header: t('admin:logs.columns.entity'),
      mobile: 'hidden',
      cell: (entry) =>
        entry.entity_type ? (
          <span className="text-muted whitespace-nowrap">
            {entityLabel(t, entry.entity_type)}
            {entry.entity_id && (
              <code className="text-faint ml-1.5 font-mono text-xs">
                {entry.entity_id.slice(0, 8)}
              </code>
            )}
          </span>
        ) : (
          <span className="text-faint">{t('admin:logs.none')}</span>
        ),
    },
    {
      key: 'result',
      header: t('admin:logs.columns.result'),
      mobile: 'hidden',
      cell: (entry) => <ResultBadge result={entry.result} />,
    },
    {
      key: 'ip',
      header: t('admin:logs.columns.ip'),
      mobile: 'hidden',
      cell: (entry) =>
        entry.ip ? (
          <code className="text-muted font-mono text-xs whitespace-nowrap">{entry.ip}</code>
        ) : (
          <span className="text-faint">{t('admin:logs.none')}</span>
        ),
    },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-muted flex items-start gap-2 text-[13px] leading-5">
            <Lock className="text-faint mt-0.5 size-4 shrink-0" aria-hidden />
            {t('admin:logs.appendOnly')}
          </p>
          <Button
            leftIcon={<Download />}
            onClick={download}
            loading={exportCsv.isPending}
            disabled={logs.data?.total === 0}
            className="shrink-0"
          >
            {t(filtered ? 'admin:logs.export.filtered' : 'admin:logs.export.all')}
          </Button>
        </div>

        <div
          role="search"
          aria-label={t('admin:logs.filters.label')}
          className="grid grid-cols-2 gap-2 lg:grid-cols-4 2xl:grid-cols-[minmax(0,1.4fr)_repeat(5,minmax(0,1fr))_auto]"
        >
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={t('admin:logs.filters.search')}
            aria-label={t('admin:logs.filters.search')}
            loading={logs.isFetching && search.trim() !== q}
            className="col-span-2 lg:col-span-2 2xl:col-span-1"
          />
          <UserFilter
            value={userId}
            onChange={(id) => url.set({ user: id ?? null })}
            className="col-span-2 sm:col-span-1"
          />
          <ActionFilter
            value={action}
            onChange={(next) => url.set({ action: next ?? null })}
            className="col-span-2 sm:col-span-1"
          />
          <Select<Result | 'all'>
            value={result ?? 'all'}
            onValueChange={(v) => url.set({ result: v === 'all' ? null : v })}
            aria-label={t('admin:logs.columns.result')}
            className="col-span-2 sm:col-span-1 lg:col-span-2 2xl:col-span-1"
            options={[
              { value: 'all', label: t('admin:logs.filters.anyResult') },
              { value: 'success', label: t('admin:logs.result.success') },
              { value: 'failure', label: t('admin:logs.result.failure') },
            ]}
          />
          <DateField
            label={t('admin:logs.filters.from')}
            prefix={t('admin:logs.filters.fromShort')}
            value={from}
            max={to}
            // Keep the range valid: a start after the end moves the end with it.
            onChange={(value) =>
              url.set(
                value && to && value > to ? { from: value, to: value } : { from: value || null },
              )
            }
          />
          <DateField
            label={t('admin:logs.filters.to')}
            prefix={t('admin:logs.filters.toShort')}
            value={to}
            min={from}
            onChange={(value) =>
              url.set(
                value && from && value < from ? { from: value, to: value } : { to: value || null },
              )
            }
          />
          {filtered && (
            <Button
              variant="ghost"
              onClick={clearFilters}
              className="col-span-2 justify-self-start"
            >
              {t('admin:clearFilters')}
            </Button>
          )}
        </div>
      </div>

      {logs.isError ? (
        <AdminQueryError error={logs.error} onRetry={() => void logs.refetch()} />
      ) : (
        <>
          <Table
            label={t('nav:adminTabs.logs')}
            columns={columns}
            rows={logs.data?.items}
            rowKey={(entry) => entry.id}
            onRowClick={setOpenEntry}
            loading={logs.isPending}
            skeletonRows={10}
            rowClassName={(entry) =>
              entry.result === 'failure'
                ? 'bg-danger-soft/45 hover:bg-danger-soft/70 shadow-[inset_3px_0_0_var(--danger-solid)]'
                : undefined
            }
            className={cn('min-w-0', logs.isPlaceholderData && 'opacity-60 transition-opacity')}
            empty={
              <div className="border-line bg-surface rounded-xl border">
                <EmptyState
                  icon={<ScrollText />}
                  title={t(filtered ? 'admin:logs.empty.filteredTitle' : 'admin:logs.empty.title')}
                  description={t(
                    filtered ? 'admin:logs.empty.filteredText' : 'admin:logs.empty.text',
                  )}
                  action={
                    filtered ? (
                      <Button onClick={clearFilters}>{t('admin:clearFilters')}</Button>
                    ) : undefined
                  }
                />
              </div>
            }
          />
          {logs.data && (
            <Pagination
              page={logs.data.page}
              pageSize={logs.data.page_size}
              total={logs.data.total}
              onPageChange={url.setPage}
            />
          )}
        </>
      )}

      <LogDetailSheet
        entry={openEntry}
        onClose={() => setOpenEntry(null)}
        onFilterUser={(id) => {
          url.set({ user: id });
          setOpenEntry(null);
        }}
        onFilterAction={(next) => {
          url.set({ action: next });
          setOpenEntry(null);
        }}
      />
    </div>
  );
}

/** Date input with a short visible prefix (“From” / “To”) inside the control. */
function DateField({
  label,
  prefix,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  prefix: string;
  value: string | undefined;
  min?: string;
  max?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label
      className={cn(
        controlClass,
        'focus-within:border-brand focus-within:ring-halo col-span-2 flex h-9 min-w-0 items-center gap-2 pl-3 focus-within:ring-3 min-[420px]:col-span-1 pointer-coarse:h-11',
      )}
    >
      <span className="text-muted shrink-0 text-[13px]">{prefix}</span>
      <DatePicker
        value={value ?? ''}
        min={min}
        max={max}
        onChange={onChange}
        aria-label={label}
        className="h-full min-w-0 flex-1 border-0 bg-transparent px-0 pr-2 shadow-none focus:ring-0"
      />
    </label>
  );
}
