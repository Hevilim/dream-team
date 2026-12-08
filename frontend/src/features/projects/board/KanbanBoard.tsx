import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { toastError } from '@/api/errors';
import { useProjectLabels } from '@/api/taskExtras';
import { useCreateTask, useMoveTask } from '@/api/tasks';
import { TASK_STATUSES, type Label, type Project, type Task, type TaskStatus } from '@/api/types';
import { StatusDot } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { IconButton } from '@/components/ui/IconButton';
import { Spinner } from '@/components/ui/Spinner';
import { cn } from '@/lib/cn';
import { canMoveTask } from '../lib';
import { LabelChip } from '../task/labels';
import { cardClass, TaskCard, TaskCardBody } from './TaskCard';

type Columns = Record<TaskStatus, string[]>;
const COLUMN_PREFIX = 'column:';
const columnId = (status: TaskStatus) => `${COLUMN_PREFIX}${status}`;

/** Ignore presses that start on a control inside the card (the ⋯ menu). */
const fromControl = (target: EventTarget | null) =>
  target instanceof Element && Boolean(target.closest('[data-no-dnd]'));

class CardMouseSensor extends MouseSensor {
  static activators = [
    {
      eventName: 'onMouseDown' as const,
      handler: ({ nativeEvent }: React.MouseEvent) =>
        nativeEvent.button === 0 && !fromControl(nativeEvent.target),
    },
  ];
}
class CardTouchSensor extends TouchSensor {
  static activators = [
    {
      eventName: 'onTouchStart' as const,
      handler: ({ nativeEvent }: React.TouchEvent) =>
        nativeEvent.touches.length === 1 && !fromControl(nativeEvent.target),
    },
  ];
}

function group(tasks: Task[]): Columns {
  const columns: Columns = { not_done: [], in_progress: [], done: [] };
  for (const task of [...tasks].sort((a, b) => a.position - b.position)) {
    columns[task.status].push(task.id);
  }
  return columns;
}

/** Keep the user's in-flight order, but drop cards that vanished and add ones that appeared. */
function reconcile(local: Columns, tasks: Task[]): Columns {
  const known = new Set(tasks.map((t) => t.id));
  const placed = new Set<string>();
  const next: Columns = { not_done: [], in_progress: [], done: [] };
  for (const status of TASK_STATUSES) {
    for (const id of local[status]) {
      if (known.has(id) && !placed.has(id)) {
        next[status].push(id);
        placed.add(id);
      }
    }
  }
  for (const task of tasks) if (!placed.has(task.id)) next[task.status].push(task.id);
  return next;
}

/**
 * Index to send to `POST /tasks/{id}/move`: positions count *all* cards of the target column,
 * while the user may be looking at a filtered subset — anchor on the visible neighbours.
 */
function serverPosition(
  allTasks: Task[],
  visibleColumn: string[],
  taskId: string,
  status: TaskStatus,
): number {
  const full = allTasks
    .filter((t) => t.status === status && t.id !== taskId)
    .sort((a, b) => a.position - b.position)
    .map((t) => t.id);
  const index = visibleColumn.indexOf(taskId);
  const after = visibleColumn[index + 1];
  if (after && full.includes(after)) return full.indexOf(after);
  const before = visibleColumn[index - 1];
  if (before && full.includes(before)) return full.indexOf(before) + 1;
  return index <= 0 ? 0 : full.length;
}

export interface KanbanBoardProps {
  project: Project;
  /** Every task of the project (positions are computed against these). */
  allTasks: Task[];
  /** Tasks that pass the filters. */
  tasks: Task[];
  filtered: boolean;
  canManage: boolean;
  currentUserId?: string;
  onOpenTask: (task: Task) => void;
  onDeleteTask: (task: Task) => void;
  /** Quick add → "More options": open the full dialog with what was typed. */
  onExpandCreate?: (title: string, status: TaskStatus) => void;
}

/** Three-column kanban with drag & drop between and within columns (FR-15…18, AC-10). */
export function KanbanBoard({
  project,
  allTasks,
  tasks,
  filtered,
  canManage,
  currentUserId,
  onOpenTask,
  onDeleteTask,
  onExpandCreate,
}: KanbanBoardProps) {
  const { t } = useTranslation();
  const move = useMoveTask();
  const { mutateAsync: moveAsync } = move;

  const byId = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  /**
   * While a card is being dragged — and until the server confirmed the drop — the board renders
   * this local order instead of the cache, so events from other people (which keep patching the
   * cache) can neither yank the card out of the user's hand nor undo the drop for a frame.
   */
  const [local, setLocal] = useState<Columns | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const pendingMoves = useRef(0);
  const draggingRef = useRef(false);

  const columns = useMemo(() => (local ? reconcile(local, tasks) : group(tasks)), [local, tasks]);
  const columnsRef = useRef(columns);
  useEffect(() => {
    columnsRef.current = columns;
  });

  const totals = useMemo(() => {
    const count: Record<TaskStatus, number> = { not_done: 0, in_progress: 0, done: 0 };
    for (const task of allTasks) count[task.status]++;
    return count;
  }, [allTasks]);

  const sensors = useSensors(
    useSensor(CardMouseSensor, { activationConstraint: { distance: 6 } }),
    // Long-press to pick a card up, so a normal swipe still scrolls the page / the columns.
    useSensor(CardTouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      // Enter opens the task; Space picks the card up and drops it.
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  );

  const containerOf = (id: string, cols: Columns): TaskStatus | null => {
    if (id.startsWith(COLUMN_PREFIX)) return id.slice(COLUMN_PREFIX.length) as TaskStatus;
    return TASK_STATUSES.find((s) => cols[s].includes(id)) ?? null;
  };

  const commitMove = useCallback(
    (task: Task, status: TaskStatus, position: number) => {
      pendingMoves.current++;
      moveAsync({ id: task.id, projectId: task.project_id, status, position })
        .catch((err: unknown) => toastError(err))
        .finally(() => {
          pendingMoves.current--;
          if (pendingMoves.current === 0 && !draggingRef.current) setLocal(null);
        });
    },
    [moveAsync],
  );

  const onDragStart = ({ active }: DragStartEvent) => {
    draggingRef.current = true;
    setActiveId(String(active.id));
    setLocal(columnsRef.current);
    navigator.vibrate?.(8);
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return;
    const id = String(active.id);
    const overId = String(over.id);
    setLocal((prev) => {
      const cols = reconcile(prev ?? columnsRef.current, tasks);
      const from = containerOf(id, cols);
      const to = containerOf(overId, cols);
      if (!from || !to || from === to) return prev;
      const target = cols[to];
      const overIndex = target.indexOf(overId);
      let index = target.length;
      if (overIndex >= 0) {
        const below =
          active.rect.current.translated &&
          active.rect.current.translated.top > over.rect.top + over.rect.height / 2;
        index = overIndex + (below ? 1 : 0);
      }
      return {
        ...cols,
        [from]: cols[from].filter((x) => x !== id),
        [to]: [...target.slice(0, index), id, ...target.slice(index)],
      };
    });
  };

  const finishDrag = () => {
    draggingRef.current = false;
    setActiveId(null);
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    finishDrag();
    const id = String(active.id);
    const task = byId.get(id);
    let cols = columnsRef.current;
    const status = containerOf(id, cols);
    if (!task || !status || !over) {
      if (pendingMoves.current === 0) setLocal(null);
      return;
    }
    const overId = String(over.id);
    if (
      overId !== id &&
      containerOf(overId, cols) === status &&
      !overId.startsWith(COLUMN_PREFIX)
    ) {
      const column = cols[status];
      cols = { ...cols, [status]: arrayMove(column, column.indexOf(id), column.indexOf(overId)) };
    }
    const before = group(tasks);
    const unchanged =
      task.status === status && before[status].indexOf(id) === cols[status].indexOf(id);
    if (unchanged) {
      if (pendingMoves.current === 0) setLocal(null);
      return;
    }
    setLocal(cols);
    commitMove(task, status, serverPosition(allTasks, cols[status], id, status));
  };

  const onDragCancel = () => {
    finishDrag();
    if (pendingMoves.current === 0) setLocal(null);
  };

  /** "Move to…" from the card menu: the non-drag alternative. Lands at the end of the column. */
  const moveTo = useCallback(
    (task: Task, status: TaskStatus) => {
      if (task.status === status) return;
      const position = allTasks.filter((x) => x.status === status && x.id !== task.id).length;
      commitMove(task, status, position);
    },
    [allTasks, commitMove],
  );

  const statusName = (status: TaskStatus | null) => (status ? t(`common:status.${status}`) : '');
  const titleOf = (id: string | number) => byId.get(String(id))?.title ?? '';
  const announcements: Announcements = {
    onDragStart: ({ active }) => t('board:dnd.picked', { title: titleOf(active.id) }),
    onDragOver: ({ active, over }) =>
      over
        ? t('board:dnd.over', {
            title: titleOf(active.id),
            column: statusName(containerOf(String(over.id), columnsRef.current)),
          })
        : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? t('board:dnd.dropped', {
            title: titleOf(active.id),
            column: statusName(containerOf(String(active.id), columnsRef.current)),
          })
        : t('board:dnd.cancelled', { title: titleOf(active.id) }),
    onDragCancel: ({ active }) => t('board:dnd.cancelled', { title: titleOf(active.id) }),
  };

  /* ---- phones: one column per "page", swipe or tap the tabs ---- */
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const onScroll = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const first = el.children[0] as HTMLElement | undefined;
    const second = el.children[1] as HTMLElement | undefined;
    if (!first || !second) return;
    const step = second.offsetLeft - first.offsetLeft;
    if (step > 0) setPage(Math.max(0, Math.min(2, Math.round(el.scrollLeft / step))));
  };
  const goTo = (index: number) =>
    scrollerRef.current?.children[index]?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });

  const activeTask = activeId ? byId.get(activeId) : undefined;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: t('board:dnd.instructions') },
      }}
    >
      <div
        role="group"
        aria-label={t('board:columns.label')}
        className="bg-subtle mb-3 grid grid-cols-3 gap-0.5 rounded-lg p-0.5 md:hidden"
      >
        {TASK_STATUSES.map((status, i) => (
          <button
            key={status}
            type="button"
            aria-pressed={page === i}
            onClick={() => goTo(i)}
            className={cn(
              'flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-md px-1.5 text-[13px] font-medium transition-colors duration-150',
              page === i ? 'bg-surface text-ink shadow-xs' : 'text-muted',
            )}
          >
            <StatusDot status={status} />
            <span className="truncate">{t(`common:status.${status}`)}</span>
            <span className="tabular text-faint shrink-0 text-xs">{columns[status].length}</span>
          </button>
        ))}
      </div>

      <div
        ref={scrollerRef}
        onScroll={onScroll}
        className={cn(
          'no-scrollbar -mx-4 flex items-start gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 md:mx-0 md:grid md:grid-cols-3 md:gap-4 md:overflow-visible md:px-0',
          // Snap one column per swipe — but not while dragging, so edge auto-scroll can work.
          !activeId && 'snap-x snap-mandatory',
        )}
      >
        {TASK_STATUSES.map((status) => (
          <Column
            key={status}
            status={status}
            project={project}
            ids={columns[status]}
            byId={byId}
            total={totals[status]}
            filtered={filtered}
            canManage={canManage}
            currentUserId={currentUserId}
            dragging={Boolean(activeId)}
            onOpenTask={onOpenTask}
            onMove={moveTo}
            onDeleteTask={onDeleteTask}
            onExpandCreate={onExpandCreate}
          />
        ))}
      </div>

      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
        {activeTask && (
          // dnd-kit measures the overlay's first child: keep it untransformed, tilt the inner card.
          <div>
            <div className={cn(cardClass, 'border-brand/60 rotate-2 cursor-grabbing shadow-lg')}>
              <TaskCardBody
                task={activeTask}
                status={containerOf(activeTask.id, columns) ?? activeTask.status}
                movable
              />
            </div>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

interface ColumnProps {
  status: TaskStatus;
  project: Project;
  ids: string[];
  byId: Map<string, Task>;
  total: number;
  filtered: boolean;
  canManage: boolean;
  currentUserId?: string;
  dragging: boolean;
  onOpenTask: (task: Task) => void;
  onMove: (task: Task, status: TaskStatus) => void;
  onDeleteTask: (task: Task) => void;
  onExpandCreate?: (title: string, status: TaskStatus) => void;
}

function Column({
  status,
  project,
  ids,
  byId,
  total,
  filtered,
  canManage,
  currentUserId,
  dragging,
  onOpenTask,
  onMove,
  onDeleteTask,
  onExpandCreate,
}: ColumnProps) {
  const { t } = useTranslation();
  const { setNodeRef, isOver } = useDroppable({ id: columnId(status) });
  const [adding, setAdding] = useState(false);
  const name = t(`common:status.${status}`);
  const headingId = `board-column-${status}`;

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        'bg-subtle flex w-[84vw] max-w-[22rem] shrink-0 snap-center flex-col rounded-xl p-2 transition-shadow duration-150 md:w-auto md:max-w-none',
        dragging && isOver && 'ring-brand/40 ring-2',
      )}
    >
      <header className="flex h-9 items-center gap-2 pr-0.5 pl-2">
        <StatusDot status={status} />
        <h2 id={headingId} className="text-ink min-w-0 truncate text-[13px] font-semibold">
          {name}
        </h2>
        <span
          className="tabular text-muted text-xs font-medium"
          aria-label={t('common:counts.tasks', { count: ids.length })}
        >
          {filtered && ids.length !== total ? `${ids.length} / ${total}` : ids.length}
        </span>
        {canManage && (
          <IconButton
            label={t('board:quickAdd.open', { column: name })}
            icon={<Plus />}
            size="sm"
            className="ml-auto"
            aria-expanded={adding}
            // Keep the quick-add field focused: its blur handler would close and this reopen it.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setAdding((v) => !v)}
          />
        )}
      </header>

      {adding && (
        <QuickAdd
          project={project}
          status={status}
          onClose={() => setAdding(false)}
          onExpand={
            onExpandCreate
              ? (title) => {
                  setAdding(false);
                  onExpandCreate(title, status);
                }
              : undefined
          }
        />
      )}

      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul
          ref={setNodeRef}
          aria-labelledby={headingId}
          className="flex min-h-24 flex-1 flex-col gap-2 pt-1 pb-1"
        >
          {ids.map((id) => {
            const task = byId.get(id);
            if (!task) return null;
            return (
              <TaskCard
                key={id}
                task={task}
                status={status}
                movable={canMoveTask(task, currentUserId, canManage)}
                canManage={canManage}
                onOpen={onOpenTask}
                onMove={onMove}
                onDelete={onDeleteTask}
              />
            );
          })}
          {ids.length === 0 && (
            <li
              className={cn(
                'text-faint flex flex-1 list-none items-center justify-center rounded-lg border border-dashed px-3 py-6 text-center text-[13px]',
                dragging ? 'border-brand/40 text-brand-ink' : 'border-line-strong',
              )}
            >
              {dragging
                ? t('board:columns.dropHere')
                : filtered && total > 0
                  ? t('board:columns.noMatches')
                  : t('board:columns.empty')}
            </li>
          )}
        </ul>
      </SortableContext>
    </section>
  );
}

/** Inline "type a title, press Enter" form at the top of a column (managers). */
/** `#label` tokens of the quick-add text that name a project label (longest names first). */
function parseLabels(text: string, labels: Label[] | undefined): { title: string; found: Label[] } {
  let rest = text;
  const found: Label[] = [];
  const sorted = [...(labels ?? [])].sort((a, b) => b.name.length - a.name.length);
  for (const label of sorted) {
    const escaped = label.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|\\s)#${escaped}(?=\\s|$)`, 'iu');
    if (re.test(rest)) {
      found.push(label);
      rest = rest.replace(re, ' ');
    }
  }
  return { title: rest.replace(/\s+/g, ' ').trim(), found: found.slice(0, 10) };
}

function QuickAdd({
  project,
  status,
  onClose,
  onExpand,
}: {
  project: Project;
  status: TaskStatus;
  onClose: () => void;
  onExpand?: (title: string) => void;
}) {
  const { t } = useTranslation();
  const create = useCreateTask(project.id);
  const labels = useProjectLabels(project.id);
  const [title, setTitle] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const parsed = parseLabels(title, labels.data);
  const tooLong = parsed.title.length > 200;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = parsed.title;
    if (!value || tooLong || create.isPending) return;
    create.mutate(
      {
        title: value,
        status,
        ...(parsed.found.length ? { label_ids: parsed.found.map((l) => l.id) } : {}),
      },
      {
        onSuccess: () => {
          toast.success(t('board:toast.created'));
          setTitle('');
          // Stay open: adding several tasks in a row is the common case.
          inputRef.current?.focus();
        },
        onError: toastError,
      },
    );
  };

  return (
    <form onSubmit={submit} className="px-0.5 pt-1 pb-1.5">
      <Input
        ref={inputRef}
        autoFocus
        value={title}
        maxLength={220}
        enterKeyHint="done"
        autoComplete="off"
        invalid={tooLong}
        aria-label={t('board:quickAdd.label', { column: t(`common:status.${status}`) })}
        placeholder={t('board:quickAdd.placeholder')}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
        onBlur={(e) => {
          // Clicking "More options" must not close the form first.
          if (e.relatedTarget?.closest('[data-quick-add]')) return;
          if (!title.trim() && !create.isPending) onClose();
        }}
        trailing={
          create.isPending ? (
            <span className="flex size-8 items-center justify-center">
              <Spinner label={null} />
            </span>
          ) : undefined
        }
      />
      {parsed.found.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1 px-0.5">
          {parsed.found.map((l) => (
            <LabelChip key={l.id} label={l} size="sm" />
          ))}
        </div>
      )}
      <div className="mt-1 flex items-start justify-between gap-2 px-1" data-quick-add>
        <p className={cn('text-xs', tooLong ? 'text-danger-ink' : 'text-faint')}>
          {tooLong
            ? t('errors:fieldSpecific.title.too_long')
            : (labels.data?.length ?? 0) > 0
              ? t('board:quickAdd.hintLabels')
              : t('board:quickAdd.hint')}
        </p>
        {onExpand && (
          <button
            type="button"
            onClick={() => onExpand(title.trim())}
            className="link text-muted hover:text-ink shrink-0 text-xs font-medium"
          >
            {t('board:quickAdd.more')}
          </button>
        )}
      </div>
    </form>
  );
}
