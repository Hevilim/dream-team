import { FilterX, FolderKanban, Search, SearchX, UserRound } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { useProjects } from '@/api/projects';
import { SEARCH_MIN_LENGTH, useSearch } from '@/api/search';
import {
  PRIORITIES,
  TASK_STATUSES,
  type Project,
  type SearchResults,
  type Task,
  type UserPublic,
} from '@/api/types';
import { Page } from '@/components/layout/Page';
import { openUserProfile } from '@/components/people/UserProfileDialog';
import { DeadlineLabel } from '@/components/tasks/DeadlineLabel';
import { Avatar } from '@/components/ui/Avatar';
import { PriorityBadge, StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { Kbd } from '@/components/ui/Kbd';
import { PageHeader } from '@/components/ui/PageHeader';
import { SearchInput } from '@/components/ui/SearchInput';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { cn } from '@/lib/cn';
import { formatPercent } from '@/lib/format';
import { useDebouncedValue, useHotkey } from '@/lib/hooks';
import { displayName } from '@/lib/user';
import { excerpt, Highlight } from './Highlight';
import { projectColor } from '@/lib/projectColor';

type Tab = 'all' | 'projects' | 'tasks' | 'users';
const TABS: readonly Tab[] = ['all', 'projects', 'tasks', 'users'];
const PREVIEW = 5;
const TASK_LIMIT = 30;

const oneOf = <T extends string>(value: string | null, allowed: readonly T[]): T | undefined =>
  allowed.includes(value as T) ? (value as T) : undefined;

const rowClass =
  'group hover:bg-subtle focus-visible:bg-subtle flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-150';

/** FR-25/26: global search with task filters. The whole state lives in the URL. */
export default function SearchPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const urlQuery = params.get('q') ?? '';
  const tab = oneOf(params.get('tab'), TABS) ?? 'all';
  const status = oneOf(params.get('status'), TASK_STATUSES);
  const priority = oneOf(params.get('priority'), PRIORITIES);
  const projectId = params.get('project') || undefined;
  const mine = params.get('mine') === '1';
  const hasFilters = Boolean(status || priority || projectId || mine);

  const setParam = (key: string, value: string | undefined) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const clearFilters = () =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        ['status', 'priority', 'project', 'mine'].forEach((k) => next.delete(k));
        return next;
      },
      { replace: true },
    );

  // The input is local state, written to the URL after a pause; the URL stays the source of truth
  // (a new `?q=` from the command palette or the back button is copied back into the input).
  const [input, setInput] = useState(urlQuery);
  const written = useRef(urlQuery);
  const debounced = useDebouncedValue(input.trim(), 250);
  useEffect(() => {
    if (urlQuery !== written.current) {
      written.current = urlQuery;
      setInput(urlQuery);
    }
  }, [urlQuery]);
  useEffect(() => {
    if (debounced === written.current.trim()) return;
    written.current = debounced;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (debounced) next.set('q', debounced);
        else next.delete('q');
        return next;
      },
      { replace: true },
    );
  }, [debounced, setParams]);

  useHotkey('/', (e) => {
    e.preventDefault();
    inputRef.current?.focus();
    inputRef.current?.select();
  });

  const query = urlQuery.trim();
  const searchable = query.length >= SEARCH_MIN_LENGTH;
  const search = useSearch({
    q: searchable ? query : undefined,
    status,
    priority,
    project_id: projectId,
    mine_only: mine || undefined,
  });
  const projects = useProjects();
  const active = searchable || hasFilters;
  const data: SearchResults | undefined = active ? search.data : undefined;
  const waiting = input.trim() !== query || (active && search.isFetching);

  const counts = {
    projects: data?.projects.length ?? 0,
    tasks: data?.tasks.length ?? 0,
    users: data?.users.length ?? 0,
  };
  const total = counts.projects + counts.tasks + counts.users;
  const countOf = (key: Tab) => (key === 'all' ? total : counts[key]);

  /** Arrow keys walk through the result rows; ↑ on the first one returns to the input. */
  const rows = () =>
    Array.from(resultsRef.current?.querySelectorAll<HTMLElement>('[data-result]') ?? []);
  const onInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      const first = rows()[0];
      if (first) {
        e.preventDefault();
        first.focus();
      }
    } else if (e.key === 'Escape' && input) {
      e.preventDefault();
      setInput('');
    }
  };
  const onResultsKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const list = rows();
    const index = list.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && index === 0) inputRef.current?.focus();
    else list[Math.max(0, Math.min(list.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };

  const showFilters = tab === 'all' || tab === 'tasks';
  const projectOptions = (projects.data ?? [])
    .map((p) => ({ value: p.id, label: p.name }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const projectKnown = projectId !== undefined && projectOptions.some((o) => o.value === projectId);

  let body: ReactNode;
  if (!active) {
    body = (
      <Panel>
        <EmptyState
          icon={<Search />}
          title={t('search:idle.title')}
          description={
            input.trim().length === 1 ? t('search:minChars') : t('search:idle.text')
          }
        />
      </Panel>
    );
  } else if (search.isError && !data) {
    body = <ErrorState error={search.error} onRetry={() => void search.refetch()} />;
  } else if (!data) {
    body = (
      <LoadingRegion className="border-line bg-surface divide-line divide-y rounded-xl border">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3.5">
            <Skeleton className="size-8 rounded-lg" />
            <div className="flex-1">
              <Skeleton className="h-3.5 w-2/5" />
              <Skeleton className="mt-2 h-3 w-3/5" />
            </div>
          </div>
        ))}
      </LoadingRegion>
    );
  } else if (countOf(tab) === 0) {
    const filterOnly = !searchable;
    body = (
      <Panel>
        <EmptyState
          icon={<SearchX />}
          title={
            filterOnly
              ? tab === 'all' || tab === 'tasks'
                ? t('search:noFiltered.title')
                : t('search:needQuery.title')
              : tab === 'all' || total === 0
                ? t('search:noResults.title', { query })
                : t(`search:emptyTab.${tab}`, { query })
          }
          description={
            filterOnly
              ? tab === 'all' || tab === 'tasks'
                ? t('search:noFiltered.text')
                : t('search:needQuery.text')
              : total > 0
                ? t('search:emptyTab.text')
                : hasFilters
                  ? t('search:noResults.withFilters')
                  : t('search:noResults.text')
          }
          action={
            total > 0 && tab !== 'all' ? (
              <Button onClick={() => setParam('tab', undefined)}>{t('search:emptyTab.showAll')}</Button>
            ) : hasFilters ? (
              <Button leftIcon={<FilterX />} onClick={clearFilters}>
                {t('search:filters.reset')}
              </Button>
            ) : undefined
          }
        />
      </Panel>
    );
  } else {
    const section = (key: Exclude<Tab, 'all'>, children: ReactNode, shown: number) =>
      counts[key] > 0 &&
      (tab === 'all' || tab === key) && (
        <section key={key} aria-labelledby={`search-${key}`}>
          {tab === 'all' && (
            <h2
              id={`search-${key}`}
              className="text-faint text-2xs mb-1.5 flex items-center gap-2 px-1 font-medium tracking-wide uppercase"
            >
              {t(`search:groups.${key}`)}
              <span className="tabular bg-subtle text-muted rounded-full px-1.5 py-px">
                {counts[key]}
              </span>
            </h2>
          )}
          <ul
            aria-label={t(`search:groups.${key}`)}
            className="border-line bg-surface divide-line divide-y overflow-hidden rounded-xl border"
          >
            {children}
          </ul>
          {tab === 'all' && counts[key] > shown && (
            <button
              type="button"
              onClick={() => setParam('tab', key)}
              className="link mt-1 inline-flex min-h-8 items-center rounded-sm px-1 text-[13px]"
            >
              {t('search:showAll', { count: counts[key] })}
            </button>
          )}
        </section>
      );
    const cut = <T,>(list: T[]) => (tab === 'all' ? list.slice(0, PREVIEW) : list);
    const shownProjects = cut(data.projects);
    const shownTasks = cut(data.tasks);
    const shownUsers = cut(data.users);

    body = (
      <div
        ref={resultsRef}
        onKeyDown={onResultsKeyDown}
        className={cn(
          'flex flex-col gap-5 transition-opacity duration-150',
          search.isPlaceholderData && 'opacity-60',
        )}
      >
        {section(
          'projects',
          shownProjects.map((p) => <ProjectRow key={p.id} project={p} query={query} />),
          shownProjects.length,
        )}
        {section(
          'tasks',
          shownTasks.map((task) => <TaskRow key={task.id} task={task} query={query} />),
          shownTasks.length,
        )}
        {section(
          'users',
          shownUsers.map((u) => <UserRow key={u.id} user={u} query={query} />),
          shownUsers.length,
        )}
        {tab === 'tasks' && counts.tasks >= TASK_LIMIT && (
          <p className="text-muted px-1 text-[13px]">{t('search:limited', { count: TASK_LIMIT })}</p>
        )}
      </div>
    );
  }

  return (
    <Page>
      <PageHeader title={t('search:title')} />

      <div role="search" className="flex flex-col gap-3">
        <div className="relative">
          <SearchInput
            ref={inputRef}
            autoFocus
            size="lg"
            value={input}
            onChange={setInput}
            onKeyDown={onInputKeyDown}
            loading={waiting}
            placeholder={t('search:placeholder')}
            aria-label={t('search:placeholder')}
            aria-keyshortcuts="/"
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <p className="text-faint -mt-1 hidden items-center gap-1.5 text-xs md:flex">
          <Kbd>/</Kbd> {t('search:hints.focus')}
          <span aria-hidden className="mx-1">
            ·
          </span>
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> {t('search:hints.navigate')}
        </p>

        <Tabs value={tab} onValueChange={(v) => setParam('tab', v === 'all' ? undefined : v)}>
          <TabsList aria-label={t('search:tabs.label')}>
            {TABS.map((key) => (
              <TabsTrigger key={key} value={key}>
                {key === 'all' ? t('search:tabs.all') : t(`search:groups.${key}`)}
                {data && (
                  <span className="tabular bg-subtle text-muted rounded-full px-1.5 py-px text-xs">
                    {countOf(key)}
                  </span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>

          {showFilters && (
            <div
              role="group"
              aria-label={t('search:filters.label')}
              className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center"
            >
              <Select
                size="sm"
                className="sm:w-40"
                aria-label={t('common:status.label')}
                value={status ?? 'all'}
                onValueChange={(v) => setParam('status', v === 'all' ? undefined : v)}
                options={[
                  { value: 'all', label: t('search:filters.anyStatus') },
                  ...TASK_STATUSES.map((s) => ({ value: s, label: t(`common:status.${s}`) })),
                ]}
              />
              <Select
                size="sm"
                className="sm:w-40"
                aria-label={t('common:priority.label')}
                value={priority ?? 'all'}
                onValueChange={(v) => setParam('priority', v === 'all' ? undefined : v)}
                options={[
                  { value: 'all', label: t('search:filters.anyPriority') },
                  ...PRIORITIES.map((p) => ({ value: p, label: t(`common:priority.${p}`) })),
                ]}
              />
              <Select
                size="sm"
                className="col-span-2 sm:w-52"
                aria-label={t('search:filters.project')}
                value={projectKnown ? projectId : 'all'}
                onValueChange={(v) => setParam('project', v === 'all' ? undefined : v)}
                options={[{ value: 'all', label: t('search:filters.anyProject') }, ...projectOptions]}
              />
              <Checkbox
                className="col-span-2 min-h-8 sm:ml-1"
                checked={mine}
                onCheckedChange={(v) => setParam('mine', v ? '1' : undefined)}
                label={t('search:filters.mine')}
              />
              {hasFilters && (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<FilterX />}
                  onClick={clearFilters}
                  className="col-span-2 justify-self-start"
                >
                  {t('search:filters.reset')}
                </Button>
              )}
            </div>
          )}

          <TabsContent value={tab} tabIndex={-1}>
            <p className="sr-only" role="status" aria-live="polite">
              {data ? t('search:resultCount', { count: countOf(tab) }) : ''}
            </p>
            {body}
          </TabsContent>
        </Tabs>
      </div>
    </Page>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return <div className="border-line bg-surface rounded-xl border">{children}</div>;
}

function ProjectRow({ project, query }: { project: Project; query: string }) {
  const { t } = useTranslation();
  const text = excerpt(project.description, query);
  return (
    <li>
      <Link data-result to={routes.project(project.id)} className={rowClass}>
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-white"
          style={{ backgroundColor: projectColor(project.color) }}
        >
          <FolderKanban className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-ink flex items-center gap-2 text-sm font-medium">
            <span className="truncate">
              <Highlight text={project.name} query={query} />
            </span>
            {project.status === 'archived' && (
              <span className="text-faint shrink-0 text-xs font-normal">
                {t('nav:project.archived')}
              </span>
            )}
          </span>
          {text && (
            <span className="text-muted block truncate text-[13px]">
              <Highlight text={text} query={query} />
            </span>
          )}
        </span>
        <span className="tabular text-muted shrink-0 text-xs">
          {formatPercent(project.progress.progress_percent)}
        </span>
      </Link>
    </li>
  );
}

function TaskRow({ task, query }: { task: Task; query: string }) {
  const { t } = useTranslation();
  const text = excerpt(task.description, query);
  return (
    <li>
      <Link
        data-result
        to={routes.task(task)}
        className={cn(rowClass, 'max-sm:flex-col max-sm:items-stretch max-sm:gap-2')}
      >
        <span className="min-w-0 flex-1">
          <span className="text-ink block text-sm font-medium sm:truncate">
            <Highlight text={task.title} query={query} />
          </span>
          {text && (
            <span className="text-muted block truncate text-[13px]">
              <Highlight text={text} query={query} />
            </span>
          )}
          <span className="text-faint mt-0.5 flex items-center gap-1.5 text-xs">
            <FolderKanban aria-hidden className="size-3.5 shrink-0" />
            <span className="truncate">{task.project_name}</span>
          </span>
        </span>
        <span className="flex shrink-0 flex-wrap items-center gap-2">
          <DeadlineLabel task={task} />
          <PriorityBadge priority={task.priority} size="sm" />
          <StatusBadge status={task.status} size="sm" />
          {task.assignee ? (
            <Avatar user={task.assignee} size="sm" />
          ) : (
            <span
              className="border-line-strong text-faint flex size-6 items-center justify-center rounded-full border border-dashed"
              role="img"
              aria-label={t('common:unassigned')}
            >
              <UserRound className="size-3.5" />
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

function UserRow({ user, query }: { user: UserPublic; query: string }) {
  const { t } = useTranslation();
  return (
    <li>
      <button
        type="button"
        data-result
        onClick={() => openUserProfile(user)}
        aria-haspopup="dialog"
        className={rowClass}
      >
        <Avatar user={user} />
        <span className="min-w-0 flex-1">
          <span className="text-ink block truncate text-sm font-medium">
            <Highlight text={displayName(user)} query={query} />
          </span>
          <span className="text-muted block truncate text-[13px]">
            @<Highlight text={user.username} query={query} />
          </span>
        </span>
        <span className="text-brand-ink shrink-0 text-[13px] font-medium opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 max-sm:hidden">
          {t('search:profile.view')}
        </span>
      </button>
    </li>
  );
}
