import {
  addDays,
  differenceInCalendarDays,
  eachDayOfInterval,
  isSameMonth,
  max as maxDate,
  min as minDate,
  parseISO,
  startOfDay,
  startOfWeek,
} from 'date-fns';
import { CalendarRange, CircleDashed, Crosshair, SearchX } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { TASK_STATUSES, type Project, type Task, type TaskStatus } from '@/api/types';
import { Avatar } from '@/components/ui/Avatar';
import { StatusDot } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Segmented } from '@/components/ui/Tabs';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { formatDate, formatDay, toISODate, useFormat } from '@/lib/format';
import { useIsDesktop } from '@/lib/hooks';
import { displayName } from '@/lib/user';
import { UNASSIGNED } from '../../lib';
import { UnassignedIcon } from '../../task/MemberPicker';
import { useSaveTask } from '../../task/useSaveTask';

export interface TimelineViewProps {
  project: Project;
  /** Tasks that pass the board filters. */
  tasks: Task[];
  canManage: boolean;
  onOpenTask: (task: Task) => void;
}

type GroupBy = 'assignee' | 'status';
type Zoom = 'week' | 'month';
const DAY_WIDTH: Record<Zoom, number> = { week: 44, month: 14 };
const ROW = 40;
const SIDE = 248;

interface Span {
  start: Date;
  end: Date;
  /** `start_date` is missing: the bar starts at the creation date. */
  implicitStart: boolean;
}

const day = (iso: string) => startOfDay(parseISO(iso));

/** start_date (fallback: created) → deadline. `null` when the task has no deadline. */
function spanOf(task: Pick<Task, 'start_date' | 'created_at' | 'deadline'>): Span | null {
  if (!task.deadline) return null;
  const end = day(task.deadline);
  const raw = task.start_date ? day(task.start_date) : day(task.created_at);
  return { start: raw > end ? end : raw, end, implicitStart: !task.start_date };
}

interface Group {
  key: string;
  label: string;
  status?: TaskStatus;
  user?: Task['assignee'];
  tasks: Task[];
}

function useGroups(tasks: Task[], groupBy: GroupBy): Group[] {
  const { t } = useTranslation();
  return useMemo(() => {
    const byStart = (a: Task, b: Task) => {
      const sa = spanOf(a);
      const sb = spanOf(b);
      if (!sa || !sb) return Number(!sa) - Number(!sb) || a.position - b.position;
      return sa.start.getTime() - sb.start.getTime() || sa.end.getTime() - sb.end.getTime();
    };
    if (groupBy === 'status')
      return TASK_STATUSES.map((s) => ({
        key: s,
        label: t(`common:status.${s}`),
        status: s,
        tasks: tasks.filter((task) => task.status === s).sort(byStart),
      })).filter((g) => g.tasks.length > 0);
    const map = new Map<string, Group>();
    for (const task of tasks) {
      const key = task.assignee?.id ?? UNASSIGNED;
      const g = map.get(key) ?? {
        key,
        label: task.assignee ? displayName(task.assignee) : t('common:unassigned'),
        user: task.assignee,
        tasks: [],
      };
      g.tasks.push(task);
      map.set(key, g);
    }
    return [...map.values()]
      .map((g) => ({ ...g, tasks: g.tasks.sort(byStart) }))
      .sort((a, b) =>
        a.key === UNASSIGNED ? 1 : b.key === UNASSIGNED ? -1 : a.label.localeCompare(b.label),
      );
  }, [tasks, groupBy, t]);
}

/** Gantt-style chart on wide screens, a week-by-week agenda on phones. */
export function TimelineView({ project, tasks, canManage, onOpenTask }: TimelineViewProps) {
  const { t } = useTranslation();
  const isDesktop = useIsDesktop();
  const [groupBy, setGroupBy] = useState<GroupBy>('assignee');
  const [zoom, setZoom] = useState<Zoom>('week');

  if (tasks.length === 0)
    return (
      <EmptyState
        icon={<SearchX />}
        title={t('board:list.empty.title')}
        description={t('board:list.empty.text')}
      />
    );

  if (!isDesktop) return <Agenda tasks={tasks} onOpenTask={onOpenTask} />;

  return (
    <Chart
      project={project}
      tasks={tasks}
      canManage={canManage}
      onOpenTask={onOpenTask}
      groupBy={groupBy}
      zoom={zoom}
      toolbar={(scrollToToday) => (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Segmented<GroupBy>
            label={t('board:timeline.groupBy')}
            value={groupBy}
            onValueChange={setGroupBy}
            options={[
              { value: 'assignee', label: t('board:timeline.byAssignee') },
              { value: 'status', label: t('board:timeline.byStatus') },
            ]}
          />
          <Segmented<Zoom>
            label={t('board:timeline.zoom')}
            value={zoom}
            onValueChange={setZoom}
            options={[
              { value: 'week', label: t('board:timeline.week') },
              { value: 'month', label: t('board:timeline.month') },
            ]}
          />
          <Button size="sm" leftIcon={<Crosshair />} onClick={scrollToToday}>
            {t('board:timeline.today')}
          </Button>
          {canManage && (
            <p className="text-faint ml-auto text-xs">{t('board:timeline.dragHint')}</p>
          )}
        </div>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Desktop chart                                                       */
/* ------------------------------------------------------------------ */

interface Drag {
  id: string;
  mode: 'move' | 'start' | 'end';
  x0: number;
  delta: number;
  moved: boolean;
}

function Chart({
  project,
  tasks,
  canManage,
  onOpenTask,
  groupBy,
  zoom,
  toolbar,
}: TimelineViewProps & {
  groupBy: GroupBy;
  zoom: Zoom;
  toolbar: (scrollToToday: () => void) => React.ReactNode;
}) {
  const { t } = useTranslation();
  useFormat();
  const { save } = useSaveTask();
  const groups = useGroups(tasks, groupBy);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** Keyboard nudges in flight: task id → day delta, saved after a short pause. */
  const [nudge, setNudge] = useState<{ id: string; delta: number } | null>(null);
  const dw = DAY_WIDTH[zoom];
  const today = startOfDay(new Date());

  // Visible range: project bounds and every bar, plus some air; weeks start on Monday.
  const range = useMemo(() => {
    const dates: Date[] = [day(project.start_date), day(project.deadline), today];
    for (const task of tasks) {
      const s = spanOf(task);
      if (s) dates.push(s.start, s.end);
    }
    const from = startOfWeek(addDays(minDate(dates), -7), { weekStartsOn: 1 });
    const to = addDays(maxDate(dates), zoom === 'week' ? 14 : 30);
    return { from, days: eachDayOfInterval({ start: from, end: to }) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `today` is stable for the session
  }, [project.start_date, project.deadline, tasks, zoom]);

  const x = (d: Date) => differenceInCalendarDays(d, range.from) * dw;
  const width = range.days.length * dw;

  const scrollToToday = () => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ left: Math.max(0, x(today) - (el.clientWidth - SIDE) / 3), behavior: 'smooth' });
  };
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = Math.max(0, x(today) - (el.clientWidth - SIDE) / 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on mount and zoom change only
  }, [zoom]);

  const commit = (task: Task, mode: Drag['mode'], delta: number) => {
    const span = spanOf(task);
    if (!span || delta === 0) return;
    let start = span.start;
    let end = span.end;
    if (mode === 'move') {
      start = addDays(start, delta);
      end = addDays(end, delta);
    } else if (mode === 'start') start = minDate([addDays(start, delta), end]);
    else end = maxDate([addDays(end, delta), start]);
    const before = { start_date: task.start_date, deadline: task.deadline };
    const input = {
      ...(mode !== 'end' || span.implicitStart ? { start_date: toISODate(start) } : {}),
      ...(mode !== 'start' ? { deadline: toISODate(end) } : {}),
    };
    save(task, input, {
      onSuccess: () =>
        toast.success(
          t('board:timeline.moved', {
            title: task.title,
            from: formatDate(start, 'd MMM'),
            to: formatDate(end, 'd MMM'),
          }),
          {
            action: {
              label: t('board:timeline.undo'),
              onClick: () =>
                save(task, before, {
                  onSuccess: () => toast.success(t('board:timeline.undone')),
                }),
            },
          },
        ),
    });
  };

  // Keyboard: ←/→ move the focused bar by a day; saved 600 ms after the last key press.
  useEffect(() => {
    if (!nudge) return;
    const id = window.setTimeout(() => {
      const task = tasks.find((x) => x.id === nudge.id);
      if (task) commit(task, 'move', nudge.delta);
      setNudge(null);
    }, 600);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- commit is recreated every render
  }, [nudge]);

  const onPointerDown = (e: ReactPointerEvent, task: Task, mode: Drag['mode']) => {
    if (!canManage || e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ id: task.id, mode, x0: e.clientX, delta: 0, moved: false });
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.x0;
    const delta = Math.round(dx / dw);
    if (delta !== drag.delta || (!drag.moved && Math.abs(dx) > 3))
      setDrag({ ...drag, delta, moved: drag.moved || Math.abs(dx) > 3 });
  };
  const onPointerUp = (task: Task) => {
    if (!drag) return;
    const { mode, delta, moved } = drag;
    setDrag(null);
    if (!moved) onOpenTask(task);
    else commit(task, mode, delta);
  };

  /** Bar geometry including an in-progress drag / nudge. */
  const geometry = (task: Task) => {
    const span = spanOf(task);
    if (!span) return null;
    let { start, end } = span;
    const live = drag?.id === task.id ? drag : null;
    const delta = live?.delta ?? (nudge?.id === task.id ? nudge.delta : 0);
    const mode = live?.mode ?? 'move';
    if (delta) {
      if (mode === 'move') {
        start = addDays(start, delta);
        end = addDays(end, delta);
      } else if (mode === 'start') start = minDate([addDays(start, delta), end]);
      else end = maxDate([addDays(end, delta), start]);
    }
    return { start, end, implicitStart: span.implicitStart, changed: Boolean(delta) };
  };

  const months = useMemo(() => {
    const out: { key: string; label: string; left: number; width: number }[] = [];
    for (const d of range.days) {
      const last = out[out.length - 1];
      if (last && isSameMonth(parseISO(last.key), d)) last.width += dw;
      else
        out.push({ key: toISODate(d), label: formatDate(d, 'LLLL yyyy'), left: x(d), width: dw });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- derived from range and zoom
  }, [range, dw]);

  const projectStart = x(day(project.start_date));
  const projectEnd = x(addDays(day(project.deadline), 1));

  return (
    <div>
      {toolbar(scrollToToday)}
      <div
        ref={scrollRef}
        className="border-line bg-surface relative overflow-x-auto overflow-y-hidden rounded-xl border"
        role="region"
        aria-label={t('board:timeline.label')}
        tabIndex={-1}
      >
        <div className="relative" style={{ width: SIDE + width }}>
          {/* ------------------------------------------------ header */}
          <div className="border-line bg-surface sticky top-0 z-20 flex border-b">
            <div
              className="border-line bg-surface sticky left-0 z-30 flex shrink-0 items-end border-r px-3 pb-2 text-xs font-medium text-muted"
              style={{ width: SIDE }}
            >
              {t('board:timeline.task')}
            </div>
            <div className="relative h-12" style={{ width }}>
              {months.map((m) => (
                <div
                  key={m.key}
                  className="border-line text-ink absolute top-0 h-6 border-l text-xs font-semibold"
                  style={{ left: m.left, width: m.width }}
                >
                  {/* Sticks to the left edge so the month stays readable while scrolled. */}
                  <span
                    className="sticky inline-block max-w-full truncate px-2 pt-1 capitalize"
                    style={{ left: SIDE }}
                  >
                    {m.label}
                  </span>
                </div>
              ))}
              {range.days.map((d) => {
                const isMonday = d.getDay() === 1;
                if (zoom === 'month' && !isMonday) return null;
                const isToday = differenceInCalendarDays(d, today) === 0;
                return (
                  <div
                    key={d.toISOString()}
                    className={cn(
                      'tabular absolute top-6 flex h-6 items-center text-[11px]',
                      zoom === 'week' ? 'justify-center' : 'border-line border-l pl-1',
                      isToday ? 'text-ink font-semibold' : 'text-faint',
                    )}
                    style={{ left: x(d), width: zoom === 'week' ? dw : dw * 7 }}
                  >
                    {zoom === 'week'
                      ? `${formatDate(d, 'EEEEEE')} ${formatDate(d, 'd')}`
                      : formatDate(d, 'd MMM')}
                  </div>
                );
              })}
            </div>
          </div>

          {/* ------------------------------------------------ grid backdrop */}
          <div
            aria-hidden
            className="pointer-events-none absolute top-12 bottom-0"
            style={{ left: SIDE, width }}
          >
            {/* outside the project's dates */}
            <div className="bg-subtle/70 absolute inset-y-0 left-0" style={{ width: Math.max(0, projectStart) }} />
            <div
              className="bg-subtle/70 absolute inset-y-0 right-0"
              style={{ width: Math.max(0, width - projectEnd) }}
            />
            {range.days.map((d) =>
              d.getDay() === 1 ? (
                <div key={d.toISOString()} className="border-line absolute inset-y-0 border-l" style={{ left: x(d) }} />
              ) : zoom === 'week' && (d.getDay() === 0 || d.getDay() === 6) ? (
                <div key={d.toISOString()} className="bg-subtle/50 absolute inset-y-0" style={{ left: x(d), width: dw }} />
              ) : null,
            )}
            <Bound left={projectStart} label={t('board:timeline.projectStart')} />
            <Bound left={projectEnd} label={t('board:timeline.projectDeadline')} />
            {/* Today line (the header names the day in bold; a label here would sit under the rows). */}
            <div className="bg-brand absolute inset-y-0 w-0.5" style={{ left: x(today) + dw / 2 - 1 }} />
          </div>

          {/* ------------------------------------------------ rows */}
          {groups.map((group) => (
            <section key={group.key} aria-label={group.label}>
              <div className="border-line bg-surface/95 relative z-10 flex h-9 items-center border-b">
                <div
                  className="bg-surface/95 sticky left-0 flex min-w-0 items-center gap-2 px-3"
                  style={{ width: SIDE }}
                >
                  {group.status ? (
                    <StatusDot status={group.status} />
                  ) : group.user ? (
                    <Avatar user={group.user} size="xs" />
                  ) : (
                    <UnassignedIcon className="size-5" />
                  )}
                  <h3 className="text-ink min-w-0 truncate text-[13px] font-semibold">
                    {group.label}
                  </h3>
                  <span className="tabular text-muted text-xs">{group.tasks.length}</span>
                </div>
              </div>
              <ul>
                {group.tasks.map((task) => {
                  const g = geometry(task);
                  const overdue =
                    task.status !== 'done' &&
                    task.deadline !== null &&
                    differenceInCalendarDays(day(task.deadline), today) < 0;
                  return (
                    <li key={task.id} className="border-line relative flex border-b last:border-b-0" style={{ height: ROW }}>
                      <button
                        type="button"
                        onClick={() => onOpenTask(task)}
                        className="border-line bg-surface hover:bg-subtle sticky left-0 z-10 flex min-w-0 shrink-0 items-center gap-2 border-r px-3 text-left"
                        style={{ width: SIDE }}
                      >
                        <StatusDot status={task.status} />
                        <span
                          className={cn(
                            'min-w-0 flex-1 truncate text-[13px]',
                            task.status === 'done' ? 'text-muted' : 'text-ink',
                          )}
                        >
                          {task.title}
                        </span>
                        {groupBy === 'status' &&
                          (task.assignee ? <Avatar user={task.assignee} size="xs" /> : null)}
                      </button>
                      <div className="relative" style={{ width }}>
                        {g ? (
                          <Tooltip
                            content={`${formatDate(g.start, 'd MMM')} - ${formatDate(g.end, 'd MMM')}${
                              g.implicitStart ? ` · ${t('board:timeline.noStart')}` : ''
                            }`}
                          >
                            <div
                              role="button"
                              tabIndex={0}
                              aria-label={t('board:timeline.bar', {
                                title: task.title,
                                from: formatDate(g.start),
                                to: formatDate(g.end),
                              })}
                              aria-describedby={canManage ? 'timeline-kbd-hint' : undefined}
                              onPointerDown={(e) => onPointerDown(e, task, 'move')}
                              onPointerMove={onPointerMove}
                              onPointerUp={() => onPointerUp(task)}
                              onPointerCancel={() => setDrag(null)}
                              onClick={() => {
                                // Managers: pointerup decides between "open" and "drag".
                                if (!canManage) onOpenTask(task);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  onOpenTask(task);
                                }
                                if (canManage && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                                  e.preventDefault();
                                  const step = e.key === 'ArrowLeft' ? -1 : 1;
                                  setNudge((n) => ({
                                    id: task.id,
                                    delta: (n?.id === task.id ? n.delta : 0) + step,
                                  }));
                                }
                              }}
                              className={cn(
                                'group absolute top-2 flex h-6 items-center overflow-hidden rounded-md border text-xs font-medium outline-none select-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]',
                                canManage ? 'cursor-grab touch-none active:cursor-grabbing' : 'cursor-pointer',
                                overdue
                                  ? 'border-danger-solid bg-danger-soft text-danger-ink'
                                  : task.status === 'done'
                                    ? 'border-success-solid/60 bg-success-soft text-success-ink'
                                    : task.status === 'in_progress'
                                      ? 'border-info-solid/60 bg-info-soft text-info-ink'
                                      : 'border-line-strong bg-neutral-soft text-neutral-ink',
                                g.implicitStart && 'border-dashed',
                                g.changed && 'ring-2 ring-[var(--brand)]/40',
                                drag?.id === task.id && 'shadow-md',
                              )}
                              style={{
                                left: x(g.start) + 1,
                                width: Math.max(dw - 2, x(g.end) - x(g.start) + dw - 2),
                              }}
                            >
                              {canManage && (
                                <span
                                  aria-hidden
                                  onPointerDown={(e) => onPointerDown(e, task, 'start')}
                                  className="absolute inset-y-0 left-0 w-2 cursor-ew-resize hover:bg-ink/15"
                                />
                              )}
                              <span className="truncate px-2">{task.title}</span>
                              {canManage && (
                                <span
                                  aria-hidden
                                  onPointerDown={(e) => onPointerDown(e, task, 'end')}
                                  className="absolute inset-y-0 right-0 w-2 cursor-ew-resize hover:bg-ink/15"
                                />
                              )}
                            </div>
                          </Tooltip>
                        ) : (
                          <span className="text-faint absolute top-0 flex h-full items-center gap-1.5 text-xs" style={{ left: x(today) + dw + 8 }}>
                            <CircleDashed aria-hidden className="size-3.5" />
                            {t('board:timeline.noDeadline')}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
      {canManage && (
        <p id="timeline-kbd-hint" className="sr-only">
          {t('board:timeline.kbdHint')}
        </p>
      )}
    </div>
  );
}

function Bound({ left, label }: { left: number; label: string }) {
  return (
    <div className="border-faint absolute inset-y-0 border-l border-dashed" style={{ left }}>
      <span className="bg-surface text-muted border-line absolute bottom-1 left-1 rounded border px-1 py-px text-[10px] font-medium whitespace-nowrap">
        {label}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Phone agenda                                                        */
/* ------------------------------------------------------------------ */

function Agenda({ tasks, onOpenTask }: { tasks: Task[]; onOpenTask: (task: Task) => void }) {
  const { t } = useTranslation();
  useFormat();
  const today = startOfDay(new Date());
  const weeks = useMemo(() => {
    const map = new Map<string, { start: Date | null; tasks: Task[] }>();
    for (const task of tasks) {
      const span = spanOf(task);
      const start = span ? startOfWeek(span.end, { weekStartsOn: 1 }) : null;
      const key = start ? toISODate(start) : 'none';
      const g = map.get(key) ?? { start, tasks: [] };
      g.tasks.push(task);
      map.set(key, g);
    }
    return [...map.entries()]
      .sort(([a], [b]) => (a === 'none' ? 1 : b === 'none' ? -1 : a.localeCompare(b)))
      .map(([key, g]) => ({
        key,
        ...g,
        tasks: g.tasks.sort((a, b) => (a.deadline ?? '').localeCompare(b.deadline ?? '')),
      }));
  }, [tasks]);

  return (
    <div className="flex flex-col gap-5">
      {weeks.map((w) => {
        const current = w.start && differenceInCalendarDays(today, w.start) >= 0 && differenceInCalendarDays(today, w.start) < 7;
        return (
          <section key={w.key} aria-label={w.start ? t('board:timeline.weekOf', { date: formatDate(w.start, 'd MMM') }) : t('board:timeline.noDeadline')}>
            <h3 className="text-ink mb-2 flex items-center gap-2 text-sm font-semibold">
              <CalendarRange aria-hidden className="text-faint size-4" />
              {w.start
                ? t('board:timeline.weekRange', {
                    from: formatDate(w.start, 'd MMM'),
                    to: formatDate(addDays(w.start, 6), 'd MMM'),
                  })
                : t('board:timeline.noDeadline')}
              {current && (
                <span className="bg-brand-soft text-brand-ink rounded-full px-2 py-px text-xs font-medium">
                  {t('board:timeline.thisWeek')}
                </span>
              )}
            </h3>
            <ul className="border-line bg-surface overflow-hidden rounded-xl border">
              {w.tasks.map((task) => {
                const span = spanOf(task);
                const overdue =
                  task.status !== 'done' && span && differenceInCalendarDays(span.end, today) < 0;
                return (
                  <li key={task.id} className="border-line border-b last:border-b-0">
                    <button
                      type="button"
                      onClick={() => onOpenTask(task)}
                      className="active:bg-hover flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left"
                    >
                      <StatusDot status={task.status} />
                      <span className="min-w-0 flex-1">
                        <span className={cn('block truncate text-sm font-medium', task.status === 'done' ? 'text-muted' : 'text-ink')}>
                          {task.title}
                        </span>
                        {span && (
                          <span className={cn('tabular text-xs', overdue ? 'text-danger-ink font-medium' : 'text-muted')}>
                            {span.start.getTime() === span.end.getTime()
                              ? formatDay(span.end)
                              : `${formatDate(span.start, 'd MMM')} - ${formatDay(span.end)}`}
                          </span>
                        )}
                      </span>
                      {task.assignee ? <Avatar user={task.assignee} size="sm" /> : <UnassignedIcon />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
