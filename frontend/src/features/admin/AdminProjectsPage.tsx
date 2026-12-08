import { ExternalLink, FolderKanban, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { DEFAULT_PAGE_SIZE, useAdminProjects } from '@/api/admin';
import { qk } from '@/api/keys';
import { useDeleteProject } from '@/api/projects';
import type { Project } from '@/api/types';
import { routes } from '@/app/navigation';
import { toast } from '@/components/ui';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Pagination } from '@/components/ui/Pagination';
import { ProgressBar } from '@/components/ui/Progress';
import { SearchInput } from '@/components/ui/SearchInput';
import { Table, type Column } from '@/components/ui/Table';
import { cn } from '@/lib/cn';
import { daysUntil, useFormat } from '@/lib/format';
import { displayName } from '@/lib/user';
import { AdminQueryError } from './components/AdminQueryError';
import { ProjectEditDialog } from './components/ProjectEditDialog';
import { TypedConfirmDialog } from './components/TypedConfirmDialog';
import { usePageInRange, useUrlFilters, useUrlSearch } from './urlState';
import { projectColor } from '@/lib/projectColor';

export default function AdminProjectsPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const url = useUrlFilters();
  const q = url.get('q') ?? '';
  const [search, setSearch] = useUrlSearch('q', url.set, q);

  const projects = useAdminProjects({
    q: q || undefined,
    page: url.page,
    page_size: DEFAULT_PAGE_SIZE,
  });
  usePageInRange(projects.data, url.setPage);
  const remove = useDeleteProject();
  const [editing, setEditing] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState<Project | null>(null);

  const columns: Column<Project>[] = [
    {
      key: 'project',
      header: t('admin:projects.columns.project'),
      mobile: 'title',
      cell: (project) => (
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden
            className="size-2.5 shrink-0 rounded-[3px]"
            style={{ backgroundColor: projectColor(project.color) }}
          />
          <Link
            to={routes.project(project.id)}
            onClick={(e) => e.stopPropagation()}
            className="hover:underline underline-offset-2 min-w-0 truncate rounded-sm font-medium md:max-w-56 xl:max-w-72 2xl:max-w-96"
          >
            {project.name}
          </Link>
        </div>
      ),
    },
    {
      key: 'owner',
      header: t('admin:projects.columns.owner'),
      cell: (project) => (
        <span className="inline-flex max-w-40 min-w-0 items-center gap-2">
          <Avatar user={project.owner} size="sm" />
          <span className="truncate">{displayName(project.owner)}</span>
        </span>
      ),
    },
    {
      key: 'members',
      header: t('admin:projects.columns.members'),
      align: 'right',
      cell: (project) => <span className="tabular">{f.number(project.member_count)}</span>,
    },
    {
      key: 'progress',
      header: t('admin:projects.columns.progress'),
      className: 'md:w-56',
      cell: (project) => (
        <div className="flex items-center justify-end gap-3 md:justify-start">
          <ProgressBar
            value={project.progress.progress_percent}
            tone={project.progress.progress_percent === 100 ? 'success' : 'brand'}
            label={t('admin:projects.progressLabel', { name: project.name })}
            className="w-20 md:w-24"
          />
          <span className="tabular text-muted text-[13px] whitespace-nowrap">
            {f.percent(project.progress.progress_percent)}
            <span className="text-faint">
              {' · '}
              {t('admin:projects.doneOfTotal', {
                done: project.progress.done,
                total: project.progress.total,
              })}
            </span>
          </span>
        </div>
      ),
    },
    {
      key: 'deadline',
      header: t('admin:projects.columns.deadline'),
      cell: (project) => {
        const late =
          project.status === 'active' &&
          (daysUntil(project.deadline) ?? 0) < 0 &&
          project.progress.done < project.progress.total;
        return (
          <span
            className={cn('tabular whitespace-nowrap', late ? 'text-danger-ink' : 'text-muted')}
          >
            {f.date(project.deadline)}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: t('common:status.label'),
      cell: (project) =>
        project.status === 'active' ? (
          <Badge tone="success" dot>
            {t('admin:projects.status.active')}
          </Badge>
        ) : (
          <Badge tone="neutral" dot>
            {t('admin:projects.status.archived')}
          </Badge>
        ),
    },
    {
      key: 'actions',
      // `relative` keeps the absolutely positioned sr-only text inside the table's scroll box.
      header: (
        <span className="relative">
          <span className="sr-only">{t('admin:actionsColumn')}</span>
        </span>
      ),
      align: 'right',
      className: 'w-12',
      mobile: 'actions',
      cell: (project) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              label={t('admin:projects.menu', { name: project.name })}
              icon={<MoreHorizontal />}
              size="sm"
              noTooltip
              onClick={(e) => e.stopPropagation()}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-52">
            <DropdownMenuItem
              icon={<ExternalLink />}
              onSelect={() => navigate(routes.project(project.id))}
            >
              {t('admin:projects.actions.open')}
            </DropdownMenuItem>
            <DropdownMenuItem icon={<Pencil />} onSelect={() => setEditing(project)}>
              {t('admin:projects.actions.edit')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem icon={<Trash2 />} tone="danger" onSelect={() => setDeleting(project)}>
              {t('admin:projects.actions.delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={t('admin:projects.searchPlaceholder')}
          aria-label={t('admin:projects.searchPlaceholder')}
          loading={projects.isFetching && search.trim() !== q}
          className="sm:w-80"
        />
        {projects.data && (
          <p className="text-muted tabular text-[13px]">
            {t('admin:projects.total', { count: projects.data.total })}
          </p>
        )}
      </div>

      {projects.isError ? (
        <AdminQueryError error={projects.error} onRetry={() => void projects.refetch()} />
      ) : (
        <>
          <Table
            label={t('nav:adminTabs.projects')}
            columns={columns}
            rows={projects.data?.items}
            rowKey={(project) => project.id}
            loading={projects.isPending}
            skeletonRows={8}
            className={cn('min-w-0', projects.isPlaceholderData && 'opacity-60 transition-opacity')}
            empty={
              <div className="border-line bg-surface rounded-xl border">
                <EmptyState
                  icon={<FolderKanban />}
                  title={t(q ? 'admin:projects.empty.filteredTitle' : 'admin:projects.empty.title')}
                  description={t(
                    q ? 'admin:projects.empty.filteredText' : 'admin:projects.empty.text',
                    { q },
                  )}
                  action={
                    q ? (
                      <Button
                        onClick={() => {
                          setSearch('');
                          url.set({ q: null });
                        }}
                      >
                        {t('admin:clearSearch')}
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            }
          />
          {projects.data && (
            <Pagination
              page={projects.data.page}
              pageSize={projects.data.page_size}
              total={projects.data.total}
              onPageChange={url.setPage}
            />
          )}
        </>
      )}

      {editing && (
        <ProjectEditDialog key={editing.id} project={editing} onClose={() => setEditing(null)} />
      )}
      <TypedConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('admin:projects.delete.title')}
        expected={deleting?.name ?? ''}
        inputLabel={
          <Trans
            i18nKey="admin:projects.delete.typeToConfirm"
            values={{ name: deleting?.name ?? '' }}
            components={{ b: <span className="font-semibold" /> }}
          />
        }
        confirmLabel={t('admin:projects.delete.submit')}
        onConfirm={async () => {
          if (!deleting) return;
          await remove.mutateAsync(deleting.id);
          void qc.invalidateQueries({ queryKey: qk.admin.stats });
          toast.success(t('admin:projects.delete.done', { name: deleting.name }));
        }}
      >
        <p>
          {t('admin:projects.delete.text', {
            name: deleting?.name ?? '',
            owner: deleting ? displayName(deleting.owner) : '',
          })}
        </p>
        <p>
          {t('admin:projects.delete.cascade', {
            count: deleting?.progress.total ?? 0,
          })}
        </p>
      </TypedConfirmDialog>
    </div>
  );
}
