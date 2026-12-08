import { ChartGantt, ListChecks, Plus, Rows3, Sparkles, SquareKanban } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { routes } from '@/app/navigation';
import { useProjectMembers } from '@/api/projects';
import { useProjectLabels } from '@/api/taskExtras';
import { useDeleteTask, useProjectTasks } from '@/api/tasks';
import type { Task, TaskStatus } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Segmented } from '@/components/ui/Tabs';
import { useCurrentUser } from '@/stores/auth';
import { BoardFilters } from './board/BoardFilters';
import { KanbanBoard } from './board/KanbanBoard';
import { TaskListView } from './board/TaskListView';
import { TimelineView } from './board/timeline/TimelineView';
import { applyBoardFilters, useBoardFilters, type BoardView } from './board/useBoardFilters';
import { useProjectContext } from './ProjectLayout';
import { TaskCreateDialog } from './task/TaskCreateDialog';
import { TaskDrawer } from './task/TaskDrawer';
import { useTaskParam } from './task/useTaskParam';

/** `/app/projects/:projectId/board` — kanban + list view, filters in the URL, `?task=` drawer. */
export default function ProjectBoardPage() {
  const { t } = useTranslation();
  const { project, canManage } = useProjectContext();
  const me = useCurrentUser();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const query = useProjectTasks(project.id);
  const members = useProjectMembers(project.id);
  const labels = useProjectLabels(project.id);
  const state = useBoardFilters();
  const { taskId, openTask, closeTask } = useTaskParam();
  const remove = useDeleteTask();
  const { mutateAsync: removeAsync } = remove;

  const allTasks = useMemo(() => query.data ?? [], [query.data]);
  const tasks = useMemo(
    () => applyBoardFilters(allTasks, state.filters, me?.id),
    [allTasks, state.filters, me?.id],
  );

  const creating = canManage && params.get('new') === '1';
  /** Prefill from quick add → "More options". */
  const [prefill, setPrefill] = useState<{ title: string; status: TaskStatus } | null>(null);
  const setCreating = (open: boolean) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (open) next.set('new', '1');
        else next.delete('new');
        return next;
      },
      { replace: true },
    );

  const onOpenTask = useCallback((task: Task) => openTask(task.id), [openTask]);
  const onDeleteTask = useCallback(
    async (task: Task) => {
      const ok = await confirm({
        title: t('board:task.delete.title'),
        description: t('board:task.delete.text', { title: task.title }),
        confirmLabel: t('board:task.delete.confirm'),
        onConfirm: () => removeAsync({ id: task.id, projectId: task.project_id }),
      });
      if (ok) toast.success(t('board:toast.deleted'));
    },
    [confirm, removeAsync, t],
  );

  const drawer = (
    <TaskDrawer
      taskId={taskId}
      onClose={closeTask}
      project={project}
      canManage={canManage}
      fallbackTask={taskId ? allTasks.find((task) => task.id === taskId) : undefined}
    />
  );

  if (query.isPending) {
    return (
      <LoadingRegion>
        <Skeleton className="h-9 w-full max-w-xl" />
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {[3, 2, 4].map((n, i) => (
            <div key={i} className="bg-subtle flex flex-col gap-2 rounded-xl p-2">
              <Skeleton className="m-2 h-4 w-24" />
              {Array.from({ length: n }, (_, j) => (
                <div key={j} className="border-line bg-surface rounded-lg border p-3">
                  <Skeleton className="h-4 w-4/5" />
                  <Skeleton className="mt-3 h-5 w-24" />
                </div>
              ))}
            </div>
          ))}
        </div>
        {drawer}
      </LoadingRegion>
    );
  }
  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  const newTaskButton = canManage && (
    <Button variant="primary" leftIcon={<Plus />} onClick={() => setCreating(true)}>
      {t('board:newTask')}
    </Button>
  );

  return (
    <>
      {allTasks.length === 0 ? (
        <div className="border-line-strong rounded-xl border border-dashed">
          <EmptyState
            icon={<ListChecks />}
            title={t('board:empty.title')}
            description={canManage ? t('board:empty.textManager') : t('board:empty.textMember')}
            action={
              canManage && (
                <>
                  <Button variant="primary" leftIcon={<Plus />} onClick={() => setCreating(true)}>
                    {t('board:empty.create')}
                  </Button>
                  <Button asChild leftIcon={<Sparkles className="ai-icon" />}>
                    <Link to={routes.project(project.id, 'ai')}>{t('board:empty.planWithAi')}</Link>
                  </Button>
                </>
              )
            }
          />
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-start">
            <BoardFilters
              state={state}
              members={members.data}
              labels={labels.data}
              currentUserId={me?.id}
              shown={tasks.length}
              total={allTasks.length}
            />
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
              <Segmented<BoardView>
                label={t('board:view.label')}
                value={state.view}
                onValueChange={state.setView}
                options={[
                  {
                    value: 'board',
                    label: (
                      <>
                        <SquareKanban aria-hidden />
                        {t('board:view.board')}
                      </>
                    ),
                  },
                  {
                    value: 'list',
                    label: (
                      <>
                        <Rows3 aria-hidden />
                        {t('board:view.list')}
                      </>
                    ),
                  },
                  {
                    value: 'timeline',
                    label: (
                      <>
                        <ChartGantt aria-hidden />
                        {t('board:view.timeline')}
                      </>
                    ),
                  },
                ]}
              />
              {newTaskButton}
            </div>
          </div>

          {state.view === 'board' ? (
            <KanbanBoard
              project={project}
              allTasks={allTasks}
              tasks={tasks}
              filtered={state.activeCount > 0}
              canManage={canManage}
              currentUserId={me?.id}
              onOpenTask={onOpenTask}
              onDeleteTask={onDeleteTask}
              onExpandCreate={(title, status) => {
                setPrefill({ title, status });
                setCreating(true);
              }}
            />
          ) : state.view === 'timeline' ? (
            <TimelineView
              project={project}
              tasks={tasks}
              canManage={canManage}
              onOpenTask={onOpenTask}
            />
          ) : (
            <TaskListView tasks={tasks} state={state} onOpenTask={onOpenTask} />
          )}
        </>
      )}

      {canManage && (
        <TaskCreateDialog
          open={creating}
          onOpenChange={(open) => {
            setCreating(open);
            if (!open) setPrefill(null);
          }}
          project={project}
          defaultTitle={prefill?.title}
          defaultStatus={prefill?.status}
        />
      )}
      {drawer}
    </>
  );
}
