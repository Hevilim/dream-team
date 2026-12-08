import {
  CalendarClock,
  FolderKanban,
  MessageSquare,
  Plus,
  SearchX,
  UsersRound,
} from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { useProjects } from '@/api/projects';
import type { Project, ProjectStatus } from '@/api/types';
import { Page } from '@/components/layout/Page';
import { RoleBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { ProgressBar } from '@/components/ui/Progress';
import { SearchInput } from '@/components/ui/SearchInput';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, SkeletonCards } from '@/components/ui/Skeleton';
import { Segmented } from '@/components/ui/Tabs';
import { cn } from '@/lib/cn';
import { daysUntil, formatDate, formatPercent, useFormat } from '@/lib/format';
import { useCurrentUser } from '@/stores/auth';
import { ProjectActionsMenu } from './components/ProjectActionsMenu';
import { ProjectFormDialog } from './components/ProjectFormDialog';
import { canManageProject, daysLeftLabel, deadlineTone } from './lib';
import { projectColor } from '@/lib/projectColor';

const SORTS = ['deadline', 'name', 'progress', 'updated'] as const;
type Sort = (typeof SORTS)[number];

const sorters: Record<Sort, (a: Project, b: Project) => number> = {
  deadline: (a, b) => a.deadline.localeCompare(b.deadline) || a.name.localeCompare(b.name),
  name: (a, b) => a.name.localeCompare(b.name),
  progress: (a, b) =>
    b.progress.progress_percent - a.progress.progress_percent || a.name.localeCompare(b.name),
  updated: (a, b) => b.updated_at.localeCompare(a.updated_at),
};

/** `/app/projects` — every project the user can access (FR-08…10). */
export default function ProjectsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const status: ProjectStatus = params.get('status') === 'archived' ? 'archived' : 'active';
  const q = params.get('q') ?? '';
  const sortParam = params.get('sort') as Sort | null;
  const sort: Sort = sortParam && SORTS.includes(sortParam) ? sortParam : 'deadline';
  const creating = params.get('new') === '1';

  const setParam = (key: string, value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const query = useProjects(status);
  const shown = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase();
    const list = (query.data ?? []).filter(
      (p) =>
        !needle ||
        p.name.toLocaleLowerCase().includes(needle) ||
        p.description.toLocaleLowerCase().includes(needle),
    );
    return list.sort(sorters[sort]);
  }, [query.data, q, sort]);

  const createButton = (
    <Button variant="primary" leftIcon={<Plus />} onClick={() => setParam('new', '1')}>
      {t('projects:create')}
    </Button>
  );

  return (
    <Page>
      <PageHeader
        title={t('nav:projects')}
        description={t('projects:list.subtitle')}
        actions={createButton}
      />

      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <Segmented
          label={t('projects:list.statusFilter')}
          value={status}
          onValueChange={(v) => setParam('status', v === 'active' ? null : v)}
          options={[
            { value: 'active', label: t('projects:list.active') },
            { value: 'archived', label: t('projects:list.archived') },
          ]}
        />
        <SearchInput
          value={q}
          onChange={(v) => setParam('q', v || null)}
          placeholder={t('projects:list.searchPlaceholder')}
          aria-label={t('projects:list.searchPlaceholder')}
          className="sm:ml-auto sm:w-64"
        />
        <Select<Sort>
          value={sort}
          onValueChange={(v) => setParam('sort', v === 'deadline' ? null : v)}
          aria-label={t('projects:list.sortLabel')}
          className="sm:w-52"
          options={SORTS.map((s) => ({ value: s, label: t(`projects:list.sort.${s}`) }))}
        />
      </div>

      {query.isPending ? (
        <LoadingRegion>
          <SkeletonCards count={6} />
        </LoadingRegion>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.length === 0 ? (
        <div className="border-line-strong rounded-xl border border-dashed">
          {status === 'active' ? (
            <EmptyState
              icon={<FolderKanban />}
              title={t('projects:list.empty.title')}
              description={t('projects:list.empty.text')}
              action={createButton}
            />
          ) : (
            <EmptyState
              icon={<FolderKanban />}
              title={t('projects:list.emptyArchived.title')}
              description={t('projects:list.emptyArchived.text')}
            />
          )}
        </div>
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<SearchX />}
          title={t('projects:list.noResults.title')}
          description={t('projects:list.noResults.text', { q: q.trim() })}
          action={
            <Button onClick={() => setParam('q', null)}>{t('projects:list.clearSearch')}</Button>
          }
        />
      ) : (
        <>
          <p className="sr-only" role="status">
            {t('common:counts.projects', { count: shown.length })}
          </p>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((project) => (
              <li key={project.id} className="min-w-0">
                <ProjectCard project={project} />
              </li>
            ))}
          </ul>
        </>
      )}

      <ProjectFormDialog
        open={creating}
        onOpenChange={(open) => setParam('new', open ? '1' : null)}
        onCreated={(project) => navigate(routes.project(project.id))}
      />
    </Page>
  );
}

function ProjectCard({ project }: { project: Project }) {
  const { t } = useTranslation();
  useFormat();
  const user = useCurrentUser();
  const { progress } = project;
  const archived = project.status === 'archived';
  const finished = progress.total > 0 && progress.done === progress.total;
  const days = daysUntil(project.deadline) ?? 0;
  const tone = archived ? 'done' : deadlineTone(project.deadline, finished, 3);

  return (
    <article className="border-line bg-surface hover:border-line-strong relative flex h-full flex-col rounded-xl border p-4 transition-[border-color,box-shadow] duration-150 hover:shadow-sm sm:p-5">
      <div className="flex items-start gap-2.5">
        <span
          aria-hidden
          className="mt-1.5 size-3 shrink-0 rounded-[4px]"
          style={{ backgroundColor: projectColor(project.color) }}
        />
        <h2 className="text-ink min-w-0 flex-1 text-[15px] leading-6 font-semibold">
          <Link
            to={routes.project(project.id)}
            className="line-clamp-2 rounded-sm break-words outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-[var(--brand)]"
          >
            {project.name}
          </Link>
        </h2>
        {canManageProject(project, user) && (
          <ProjectActionsMenu project={project} className="relative z-10 -mt-1 -mr-2" />
        )}
      </div>

      <p
        className={cn(
          'mt-1.5 line-clamp-2 min-h-10 text-[13px] leading-5',
          project.description ? 'text-muted' : 'text-faint',
        )}
      >
        {project.description || t('projects:list.noDescription')}
      </p>

      <div className="mt-4">
        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
          <span className="text-muted truncate">
            {progress.total === 0
              ? t('projects:list.noTasks')
              : t('projects:list.tasksDone', { done: progress.done, total: progress.total })}
          </span>
          <span className="tabular text-ink font-semibold">
            {formatPercent(progress.progress_percent)}
          </span>
        </div>
        <ProgressBar
          value={progress.progress_percent}
          tone={finished ? 'success' : 'brand'}
          label={t('projects:list.progressLabel', { name: project.name })}
        />
      </div>

      <div className="text-muted mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
        <span className="inline-flex items-center gap-1.5">
          <UsersRound aria-hidden className="text-faint size-4" />
          {t('common:counts.members', { count: project.member_count })}
        </span>
        {(project.unread_messages ?? 0) > 0 && (
          <Link
            to={routes.project(project.id, 'chat')}
            className="text-ink relative z-10 inline-flex items-center gap-1.5 rounded-sm font-medium hover:underline"
          >
            <MessageSquare aria-hidden className="size-4" />
            {t('chat:unreadBadge', { count: project.unread_messages })}
          </Link>
        )}
        <span
          className={cn(
            'inline-flex items-center gap-1.5',
            tone === 'overdue' && 'text-danger-ink font-medium',
            tone === 'soon' && 'text-warning-ink font-medium',
          )}
          title={formatDate(project.deadline)}
        >
          <CalendarClock
            aria-hidden
            className={cn('size-4', tone === 'normal' || tone === 'done' ? 'text-faint' : '')}
          />
          {tone === 'done' ? formatDate(project.deadline) : daysLeftLabel(t, days)}
        </span>
        <RoleBadge role={project.my_role} size="sm" className="ml-auto" />
      </div>
    </article>
  );
}
