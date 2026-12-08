import {
  addDays,
  addMonths,
  addWeeks,
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  isSameMonth,
  isValid,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import {
  CalendarCheck,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Flag,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { useCalendar, type CalendarData } from '@/api/calendar';
import { useProjects } from '@/api/projects';
import type { Task } from '@/api/types';
import { Page } from '@/components/layout/Page';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { PageHeader } from '@/components/ui/PageHeader';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Segmented } from '@/components/ui/Tabs';
import { cn } from '@/lib/cn';
import { formatDate, formatTime, toISODate, useFormat } from '@/lib/format';
import { useIsDesktop } from '@/lib/hooks';
import { projectColor } from '@/lib/projectColor';

type Mode = 'month' | 'week';
const WEEK = { weekStartsOn: 1 as const };

/** One thing on a day: a task deadline, a project deadline or a chosen meeting. */
type CalEvent =
  | { kind: 'task'; id: string; title: string; color: string; task: Task; done: boolean; overdue: boolean }
  | { kind: 'project'; id: string; title: string; color: string; projectId: string }
  | {
      kind: 'meeting';
      id: string;
      title: string;
      color: string;
      projectId: string;
      projectName: string;
      startsAt: string;
      minutes: number;
    };

function useEvents(data: CalendarData | undefined): Map<string, CalEvent[]> {
  const projects = useProjects();
  return useMemo(() => {
    const colors = new Map<string, string>();
    for (const p of projects.data ?? []) colors.set(p.id, p.color);
    for (const p of data?.projects ?? []) colors.set(p.id, p.color);
    const color = (id: string) => projectColor(colors.get(id));
    const today = toISODate(new Date());
    const map = new Map<string, CalEvent[]>();
    const push = (date: string, e: CalEvent) => map.set(date, [...(map.get(date) ?? []), e]);
    for (const p of data?.projects ?? [])
      push(p.deadline, {
        kind: 'project',
        id: `p-${p.id}`,
        title: p.name,
        color: color(p.id),
        projectId: p.id,
      });
    for (const m of data?.meetings ?? [])
      push(toISODate(parseISO(m.starts_at)), {
        kind: 'meeting',
        id: `m-${m.id}`,
        title: m.title,
        color: color(m.project_id),
        projectId: m.project_id,
        projectName: m.project_name,
        startsAt: m.starts_at,
        minutes: m.duration_minutes,
      });
    for (const task of data?.tasks ?? [])
      if (task.deadline)
        push(task.deadline, {
          kind: 'task',
          id: task.id,
          title: task.title,
          color: color(task.project_id),
          task,
          done: task.status === 'done',
          overdue: task.status !== 'done' && task.deadline < today,
        });
    const rank = { project: 0, meeting: 1, task: 2 } as const;
    for (const list of map.values())
      list.sort(
        (a, b) =>
          rank[a.kind] - rank[b.kind] ||
          (a.kind === 'meeting' && b.kind === 'meeting' ? a.startsAt.localeCompare(b.startsAt) : 0) ||
          (a.kind === 'task' && b.kind === 'task' ? Number(a.done) - Number(b.done) : 0),
      );
    return map;
  }, [data, projects.data]);
}

const eventLink = (e: CalEvent) =>
  e.kind === 'task'
    ? routes.task(e.task)
    : routes.project(e.projectId);

/** `/app/calendar` — my deadlines, project deadlines and meetings (contract v2 `GET /calendar`). */
export default function CalendarPage() {
  const { t } = useTranslation();
  useFormat();
  const isDesktop = useIsDesktop();
  const [params, setParams] = useSearchParams();
  const today = startOfDay(new Date());
  const parsed = params.get('day') ? parseISO(params.get('day') as string) : today;
  const selected = isValid(parsed) ? startOfDay(parsed) : today;
  const mode: Mode = isDesktop && params.get('mode') === 'week' ? 'week' : 'month';

  const setSelected = (d: Date, nextMode: Mode = mode) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (differenceInCalendarDays(d, today) === 0) next.delete('day');
        else next.set('day', toISODate(d));
        if (nextMode === 'week') next.set('mode', 'week');
        else next.delete('mode');
        return next;
      },
      { replace: true },
    );

  const from =
    mode === 'week'
      ? startOfWeek(selected, WEEK)
      : startOfWeek(startOfMonth(selected), WEEK);
  const to = mode === 'week' ? endOfWeek(selected, WEEK) : endOfWeek(endOfMonth(selected), WEEK);
  const query = useCalendar(toISODate(from), toISODate(to));
  const events = useEvents(query.data);
  const days = useMemo(() => {
    const out: Date[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- from/to are derived from these
  }, [toISODate(from), toISODate(to)]);

  const step = (dir: 1 | -1) =>
    setSelected(mode === 'week' ? addWeeks(selected, dir) : addMonths(selected, dir));
  const title =
    mode === 'week'
      ? t('calendar:weekRange', {
          from: formatDate(from, 'd MMM'),
          to: formatDate(to, 'd MMM yyyy'),
        })
      : formatDate(selected, 'LLLL yyyy');
  const inRange = days.reduce((n, d) => n + (events.get(toISODate(d))?.length ?? 0), 0);

  return (
    <Page width="full" className="max-w-7xl">
      <PageHeader title={t('nav:calendar')} description={t('calendar:description')} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <IconButton
            icon={<ChevronLeft />}
            label={mode === 'week' ? t('calendar:prevWeek') : t('calendar:prevMonth')}
            onClick={() => step(-1)}
          />
          <IconButton
            icon={<ChevronRight />}
            label={mode === 'week' ? t('calendar:nextWeek') : t('calendar:nextMonth')}
            onClick={() => step(1)}
          />
        </div>
        <h2
          aria-live="polite"
          className="text-ink min-w-0 flex-1 truncate text-lg font-semibold capitalize"
        >
          {title}
        </h2>
        <Button size="sm" onClick={() => setSelected(today)}>
          {t('calendar:today')}
        </Button>
        {isDesktop && (
          <Segmented<Mode>
            label={t('calendar:mode')}
            value={mode}
            onValueChange={(m) => setSelected(selected, m)}
            options={[
              { value: 'month', label: t('calendar:month') },
              { value: 'week', label: t('calendar:week') },
            ]}
          />
        )}
      </div>

      {query.isError && !query.data ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <LoadingRegion>
          <Skeleton className="h-[28rem] w-full rounded-xl" />
        </LoadingRegion>
      ) : (
        <div className={cn('transition-opacity duration-150', query.isPlaceholderData && 'opacity-60')}>
          {!isDesktop ? (
            <MobileCalendar
              days={days}
              selected={selected}
              today={today}
              events={events}
              onSelect={setSelected}
            />
          ) : mode === 'week' ? (
            <WeekView days={days} today={today} events={events} />
          ) : (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
              <MonthGrid
                days={days}
                selected={selected}
                today={today}
                events={events}
                onSelect={setSelected}
              />
              <DayPanel day={selected} events={events.get(toISODate(selected)) ?? []} />
            </div>
          )}
          {inRange === 0 && (
            <div className="border-line-strong mt-4 rounded-xl border border-dashed">
              <EmptyState
                size="compact"
                icon={<CalendarCheck />}
                title={mode === 'week' ? t('calendar:empty.week') : t('calendar:empty.month')}
                description={t('calendar:empty.text')}
                action={
                  <Button asChild>
                    <Link to={routes.myTasks}>{t('calendar:empty.action')}</Link>
                  </Button>
                }
              />
            </div>
          )}
        </div>
      )}
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Month grid (desktop): roving focus, arrows / PageUp / PageDown       */
/* ------------------------------------------------------------------ */

function weekdayNames(days: Date[]) {
  return days.slice(0, 7).map((d) => ({
    short: formatDate(d, 'EEEEEE'),
    long: formatDate(d, 'EEEE'),
  }));
}

function useGridKeys(selected: Date, onSelect: (d: Date) => void) {
  return (e: KeyboardEvent) => {
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => addDays(selected, -1),
      ArrowRight: () => addDays(selected, 1),
      ArrowUp: () => addDays(selected, -7),
      ArrowDown: () => addDays(selected, 7),
      PageUp: () => addMonths(selected, -1),
      PageDown: () => addMonths(selected, 1),
      Home: () => startOfWeek(selected, WEEK),
      End: () => endOfWeek(selected, WEEK),
    };
    const next = moves[e.key];
    if (!next) return;
    e.preventDefault();
    onSelect(startOfDay(next()));
  };
}

function MonthGrid({
  days,
  selected,
  today,
  events,
  onSelect,
}: {
  days: Date[];
  selected: Date;
  today: Date;
  events: Map<string, CalEvent[]>;
  onSelect: (d: Date) => void;
}) {
  const { t } = useTranslation();
  const gridRef = useRef<HTMLDivElement>(null);
  const onKeyDown = useGridKeys(selected, onSelect);
  const focusWithin = useRef(false);
  const selectedKey = toISODate(selected);

  // Keep DOM focus on the selected day while navigating with the keyboard.
  useEffect(() => {
    if (!focusWithin.current) return;
    gridRef.current?.querySelector<HTMLElement>(`[data-day="${selectedKey}"]`)?.focus();
  }, [selectedKey]);

  return (
    <div
      ref={gridRef}
      role="grid"
      aria-label={formatDate(selected, 'LLLL yyyy')}
      onKeyDown={onKeyDown}
      onFocus={() => (focusWithin.current = true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) focusWithin.current = false;
      }}
      className="border-line bg-surface overflow-hidden rounded-xl border"
    >
      <div role="row" className="border-line grid grid-cols-7 border-b">
        {weekdayNames(days).map((w) => (
          <div
            key={w.long}
            role="columnheader"
            aria-label={w.long}
            className="text-muted px-2 py-2 text-xs font-medium capitalize"
          >
            {w.short}
          </div>
        ))}
      </div>
      {Array.from({ length: days.length / 7 }, (_, row) => (
        <div role="row" key={row} className="border-line grid grid-cols-7 border-b last:border-b-0">
          {days.slice(row * 7, row * 7 + 7).map((d) => {
            const key = toISODate(d);
            const list = events.get(key) ?? [];
            const isSel = key === selectedKey;
            const isToday = differenceInCalendarDays(d, today) === 0;
            const outside = !isSameMonth(d, selected);
            return (
              <div
                role="gridcell"
                key={key}
                aria-selected={isSel}
                className={cn(
                  'border-line flex min-h-28 min-w-0 flex-col border-r p-1 last:border-r-0',
                  outside && 'bg-subtle/60',
                  isSel && 'bg-brand-soft/50',
                )}
              >
                <button
                  type="button"
                  data-day={key}
                  tabIndex={isSel ? 0 : -1}
                  onClick={() => onSelect(d)}
                  aria-label={t('calendar:dayLabel', {
                    date: formatDate(d, 'EEEE, d MMMM'),
                    count: list.length,
                  })}
                  className={cn(
                    'tabular mb-0.5 flex size-7 items-center justify-center self-start rounded-full text-xs font-medium',
                    isToday ? 'bg-brand text-on-brand' : outside ? 'text-faint' : 'text-ink',
                    !isToday && 'hover:bg-hover',
                  )}
                >
                  {formatDate(d, 'd')}
                </button>
                <ul className="flex min-w-0 flex-col gap-0.5">
                  {list.slice(0, 3).map((e) => (
                    <li key={e.id} className="min-w-0">
                      <EventChip event={e} compact />
                    </li>
                  ))}
                  {list.length > 3 && (
                    <li>
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => onSelect(d)}
                        className="text-muted hover:text-ink px-1.5 text-xs font-medium"
                      >
                        {t('calendar:more', { count: list.length - 3 })}
                      </button>
                    </li>
                  )}
                </ul>
              </div>
            );
          })}
        </div>
      ))}
      <p className="sr-only">{t('calendar:keyboardHint')}</p>
    </div>
  );
}

function EventChip({ event: e, compact }: { event: CalEvent; compact?: boolean }) {
  const { t } = useTranslation();
  const label =
    e.kind === 'task'
      ? t('calendar:kinds.task', { title: e.title })
      : e.kind === 'project'
        ? t('calendar:kinds.project', { title: e.title })
        : t('calendar:kinds.meeting', { title: e.title, time: formatTime(e.startsAt) });
  return (
    <Link
      to={eventLink(e)}
      tabIndex={compact ? -1 : undefined}
      aria-label={label}
      title={label}
      className={cn(
        'hover:bg-hover flex min-w-0 items-center gap-1.5 rounded px-1.5 text-xs',
        compact ? 'h-5' : 'min-h-9 py-1.5 text-sm',
        e.kind === 'project' && 'text-ink font-semibold',
        e.kind === 'task' && (e.done ? 'text-muted line-through decoration-1' : 'text-ink'),
        e.kind === 'task' && e.overdue && 'text-danger-ink',
      )}
    >
      {e.kind === 'project' ? (
        <Flag aria-hidden className="size-3 shrink-0" style={{ color: e.color }} />
      ) : e.kind === 'meeting' ? (
        <Users aria-hidden className="size-3 shrink-0" style={{ color: e.color }} />
      ) : (
        <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: e.color }} />
      )}
      {e.kind === 'meeting' && <span className="tabular text-muted shrink-0">{formatTime(e.startsAt)}</span>}
      <span className="min-w-0 truncate">{e.title}</span>
    </Link>
  );
}

function DayPanel({ day, events }: { day: Date; events: CalEvent[] }) {
  const { t } = useTranslation();
  return (
    <aside
      aria-label={formatDate(day, 'EEEE, d MMMM')}
      className="border-line bg-surface self-start rounded-xl border p-4"
    >
      <h3 className="text-ink mb-3 text-sm font-semibold first-letter:uppercase">
        {formatDate(day, 'EEEE, d MMMM')}
      </h3>
      {events.length === 0 ? (
        <p className="text-muted text-sm">{t('calendar:dayEmpty')}</p>
      ) : (
        <EventList events={events} />
      )}
    </aside>
  );
}

function EventList({ events }: { events: CalEvent[] }) {
  const { t } = useTranslation();
  return (
    <ul className="-mx-1.5 flex flex-col">
      {events.map((e) => (
        <li key={e.id}>
          <Link
            to={eventLink(e)}
            className="hover:bg-hover flex min-h-11 items-start gap-2.5 rounded-md px-1.5 py-2"
          >
            {e.kind === 'project' ? (
              <Flag aria-hidden className="mt-0.5 size-4 shrink-0" style={{ color: e.color }} />
            ) : e.kind === 'meeting' ? (
              <Users aria-hidden className="mt-0.5 size-4 shrink-0" style={{ color: e.color }} />
            ) : (
              <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: e.color }} />
            )}
            <span className="min-w-0 flex-1">
              <span
                className={cn(
                  'block text-sm font-medium break-words',
                  e.kind === 'task' && e.done ? 'text-muted line-through decoration-1' : 'text-ink',
                )}
              >
                {e.title}
              </span>
              <span className={cn('block text-xs', e.kind === 'task' && e.overdue ? 'text-danger-ink' : 'text-muted')}>
                {e.kind === 'task'
                  ? `${e.task.project_name} · ${t(e.overdue ? 'calendar:overdue' : `common:status.${e.task.status}`)}`
                  : e.kind === 'project'
                    ? t('calendar:projectDeadline')
                    : t('calendar:meetingAt', {
                        time: formatTime(e.startsAt),
                        minutes: e.minutes,
                        project: e.projectName,
                      })}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Week (desktop): seven columns as an agenda                          */
/* ------------------------------------------------------------------ */

function WeekView({
  days,
  today,
  events,
}: {
  days: Date[];
  today: Date;
  events: Map<string, CalEvent[]>;
}) {
  const { t } = useTranslation();
  return (
    <ol className="border-line bg-surface grid grid-cols-7 overflow-hidden rounded-xl border">
      {days.map((d) => {
        const list = events.get(toISODate(d)) ?? [];
        const isToday = differenceInCalendarDays(d, today) === 0;
        return (
          <li key={toISODate(d)} className="border-line min-h-80 min-w-0 border-r p-2 last:border-r-0">
            <h3 className="mb-2 flex items-baseline gap-1.5 px-1">
              <span className="text-muted text-xs font-medium capitalize">{formatDate(d, 'EEEEEE')}</span>
              <span
                className={cn(
                  'tabular flex size-7 items-center justify-center rounded-full text-sm font-semibold',
                  isToday ? 'bg-brand text-on-brand' : 'text-ink',
                )}
              >
                {formatDate(d, 'd')}
              </span>
            </h3>
            {list.length === 0 ? (
              <p className="text-faint px-1 text-xs">{t('calendar:free')}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {list.map((e) => (
                  <li key={e.id}>
                    <EventChip event={e} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/* ------------------------------------------------------------------ */
/* Phones: compact month strip + agenda                                */
/* ------------------------------------------------------------------ */

function MobileCalendar({
  days,
  selected,
  today,
  events,
  onSelect,
}: {
  days: Date[];
  selected: Date;
  today: Date;
  events: Map<string, CalEvent[]>;
  onSelect: (d: Date) => void;
}) {
  const { t } = useTranslation();
  const onKeyDown = useGridKeys(selected, onSelect);
  const listRef = useRef<HTMLOListElement>(null);
  const selectedKey = toISODate(selected);
  const agenda = days.filter((d) => isSameMonth(d, selected) && (events.get(toISODate(d))?.length ?? 0) > 0);

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-agenda="${selectedKey}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedKey]);

  return (
    <div className="flex flex-col gap-4">
      <div
        role="grid"
        aria-label={formatDate(selected, 'LLLL yyyy')}
        onKeyDown={onKeyDown}
        className="border-line bg-surface rounded-xl border p-2"
      >
        <div role="row" className="grid grid-cols-7">
          {weekdayNames(days).map((w) => (
            <div key={w.long} role="columnheader" aria-label={w.long} className="text-faint py-1 text-center text-[11px] font-medium capitalize">
              {w.short}
            </div>
          ))}
        </div>
        {Array.from({ length: days.length / 7 }, (_, row) => (
          <div role="row" key={row} className="grid grid-cols-7">
            {days.slice(row * 7, row * 7 + 7).map((d) => {
              const key = toISODate(d);
              const list = events.get(key) ?? [];
              const isSel = key === selectedKey;
              const isToday = differenceInCalendarDays(d, today) === 0;
              return (
                <div role="gridcell" key={key} aria-selected={isSel} className="flex justify-center">
                  <button
                    type="button"
                    tabIndex={isSel ? 0 : -1}
                    onClick={() => onSelect(d)}
                    aria-label={t('calendar:dayLabel', { date: formatDate(d, 'EEEE, d MMMM'), count: list.length })}
                    className={cn(
                      'tabular flex h-11 w-10 flex-col items-center justify-center gap-0.5 rounded-lg text-sm',
                      isSel ? 'bg-brand-soft text-brand-ink font-semibold' : !isSameMonth(d, selected) ? 'text-faint' : 'text-ink',
                    )}
                  >
                    <span className={cn('flex size-6 items-center justify-center rounded-full', isToday && 'bg-brand text-on-brand')}>
                      {formatDate(d, 'd')}
                    </span>
                    <span aria-hidden className="flex h-1.5 gap-0.5">
                      {list.slice(0, 3).map((e) => (
                        <span key={e.id} className="size-1.5 rounded-full" style={{ backgroundColor: e.color }} />
                      ))}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {agenda.length > 0 && (
        <ol ref={listRef} className="flex flex-col gap-4" aria-label={t('calendar:agenda')}>
          {agenda.map((d) => {
            const key = toISODate(d);
            return (
              <li key={key} data-agenda={key} className="scroll-mt-20">
                <h3
                  className={cn(
                    'mb-1 flex items-center gap-2 text-sm font-semibold',
                    key === selectedKey ? 'text-ink' : 'text-muted',
                  )}
                >
                  <CalendarDays aria-hidden className="size-4" />
                  <span className="inline-block first-letter:uppercase">{formatDate(d, 'EEEE, d MMMM')}</span>
                </h3>
                <div className="border-line bg-surface rounded-xl border px-3 py-1">
                  <EventList events={events.get(key) ?? []} />
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
