import {
  ArrowRight,
  CircleCheckBig,
  Info,
  Lock,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  toastError,
  useAiUsage,
  useBulkCreateTasks,
  useProjectMembers,
  type Priority,
  type Project,
  type ProjectMember,
  type TaskCreateInput,
} from '@/api';
import { routes } from '@/app/navigation';
import {
  Alert,
  Avatar,
  Button,
  Card,
  Checkbox,
  DatePicker,
  EmptyState,
  IconButton,
  Input,
  Select,
  Textarea,
  toast,
  useConfirm,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate, formatNumber } from '@/lib/format';
import { displayName } from '@/lib/user';
import { AiMark } from '../collab/AiMark';
import { AiError } from './AiError';
import {
  BRIEF_MAX,
  BRIEF_MIN,
  MAX_PLAN_ROWS,
  planner,
  usePlanner,
  type PlanRow,
} from './aiStore';

const EXAMPLES = ['app', 'research', 'event'] as const;
const PRIORITIES: readonly Priority[] = ['high', 'medium', 'low'];
const TITLE_MAX = 200;
const NONE = 'none';

const parseHours = (value: string): number | null => {
  const n = Number(value.replace(',', '.'));
  return value.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

type RowProblem = 'title' | 'titleLong' | 'deadline';

function rowProblem(row: PlanRow, project: Project): RowProblem | null {
  if (!row.title.trim()) return 'title';
  if (row.title.trim().length > TITLE_MAX) return 'titleLong';
  if (row.deadline && (row.deadline < project.start_date || row.deadline > project.deadline))
    return 'deadline';
  return null;
}

/* ------------------------------------------------------------------ */
/* Generating                                                          */
/* ------------------------------------------------------------------ */

function Generating({ projectId, startedAt }: { projectId: string; startedAt: number }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const seconds = Math.max(0, Math.round((now - startedAt) / 1000));
  // Honest progress: we only know the elapsed time, so describe what typically happens when.
  const step = seconds < 4 ? 'reading' : seconds < 12 ? 'team' : seconds < 45 ? 'drafting' : 'slow';
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <Card className="mx-auto max-w-2xl">
      <div role="status" aria-live="polite" className="flex items-start gap-3">
        <AiMark size="lg" />
        <div className="min-w-0 flex-1">
          <h2 className="text-ink text-base font-semibold">{t('ai:planner.generating.title')}</h2>
          <p className="text-muted mt-1 text-sm">{t(`ai:planner.generating.steps.${step}`)}</p>
        </div>
        <span className="tabular text-muted mt-0.5 text-sm" aria-hidden>
          {clock}
        </span>
      </div>
      <div aria-hidden className="skeleton mt-5 h-1 w-full rounded-full" />
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-muted text-[13px] text-pretty">{t('ai:planner.generating.note')}</p>
        <Button className="shrink-0" onClick={() => planner.cancel(projectId)}>
          {t('common:cancel')}
        </Button>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Review row                                                          */
/* ------------------------------------------------------------------ */

const GRID =
  'xl:grid xl:grid-cols-[1.75rem_minmax(0,1fr)_8.5rem_10rem_12rem_5.5rem_2.25rem] xl:items-start xl:gap-3';

function FieldLabel({ children }: { children: string }) {
  return <span className="text-muted mb-1 block text-xs font-medium xl:sr-only">{children}</span>;
}

function RowEditor({
  row,
  index,
  project,
  members,
  autoFocus,
}: {
  row: PlanRow;
  index: number;
  project: Project;
  members: ProjectMember[];
  autoFocus: boolean;
}) {
  const { t } = useTranslation();
  const update = (change: Partial<PlanRow>) => planner.updateRow(project.id, row.key, change);
  const problem = row.selected ? rowProblem(row, project) : null;
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) titleRef.current?.focus();
  }, [autoFocus]);

  const assigneeOptions = useMemo(
    () => [
      { value: NONE, label: t('common:unassigned') },
      ...members.map((m) => ({
        value: m.user.id,
        label: displayName(m.user),
        icon: <Avatar user={m.user} size="xs" />,
      })),
    ],
    [members, t],
  );

  return (
    <li
      className={cn(
        'border-line px-3 py-3 sm:px-4 xl:py-2.5',
        GRID,
        'max-xl:grid max-xl:grid-cols-2 max-xl:gap-x-3 max-xl:gap-y-2.5',
        !row.selected && 'bg-subtle/50',
      )}
    >
      <div className="flex items-center gap-2 max-xl:col-span-2 xl:h-9 xl:justify-center">
        <Checkbox
          checked={row.selected}
          onCheckedChange={(selected) => update({ selected })}
          aria-label={t('ai:planner.row.include', { n: index + 1 })}
        />
        <span className="text-muted text-xs font-medium xl:hidden">
          {t('ai:planner.row.number', { n: index + 1 })}
        </span>
        <IconButton
          label={t('ai:planner.row.remove', { n: index + 1 })}
          icon={<X />}
          size="sm"
          variant="danger"
          className="ml-auto xl:hidden"
          onClick={() => planner.removeRow(project.id, row.key)}
          noTooltip
        />
      </div>

      <div className={cn('flex min-w-0 flex-col gap-1.5 max-xl:col-span-2', !row.selected && 'opacity-60')}>
        <label className="block">
          <FieldLabel>{t('ai:planner.columns.title')}</FieldLabel>
          <Input
            ref={titleRef}
            value={row.title}
            onChange={(e) => update({ title: e.target.value })}
            placeholder={t('ai:planner.row.titlePlaceholder')}
            invalid={problem === 'title' || problem === 'titleLong'}
            className="font-medium"
          />
        </label>
        <label className="block">
          <FieldLabel>{t('ai:planner.columns.description')}</FieldLabel>
          <Textarea
            rows={2}
            value={row.description}
            onChange={(e) => update({ description: e.target.value })}
            placeholder={t('ai:planner.row.descriptionPlaceholder')}
            className="text-muted min-h-14 text-[13px]"
          />
        </label>
        {problem && (
          <p role="alert" className="text-danger-ink text-xs">
            {t(`ai:planner.problems.${problem}`, {
              start: formatDate(project.start_date),
              end: formatDate(project.deadline),
            })}
          </p>
        )}
      </div>

      <label className={cn('block min-w-0', !row.selected && 'opacity-60')}>
        <FieldLabel>{t('common:priority.label')}</FieldLabel>
        <Select<Priority>
          value={row.priority}
          onValueChange={(priority) => update({ priority })}
          aria-label={t('common:priority.label')}
          options={PRIORITIES.map((p) => ({ value: p, label: t(`common:priority.${p}`) }))}
        />
      </label>

      <label className={cn('block min-w-0', !row.selected && 'opacity-60')}>
        <FieldLabel>{t('ai:planner.columns.deadline')}</FieldLabel>
        <DatePicker
          value={row.deadline}
          onChange={(deadline) => update({ deadline })}
          min={project.start_date}
          max={project.deadline}
          invalid={problem === 'deadline'}
          aria-label={t('ai:planner.columns.deadline')}
        />
      </label>

      <label className={cn('block min-w-0', !row.selected && 'opacity-60')}>
        <FieldLabel>{t('ai:planner.columns.assignee')}</FieldLabel>
        <Select
          value={row.assignee_id ?? NONE}
          onValueChange={(value) => update({ assignee_id: value === NONE ? null : value })}
          aria-label={t('ai:planner.columns.assignee')}
          options={assigneeOptions}
        />
      </label>

      <label className={cn('block min-w-0', !row.selected && 'opacity-60')}>
        <FieldLabel>{t('ai:planner.columns.estimate')}</FieldLabel>
        <Input
          value={row.estimate}
          onChange={(e) => update({ estimate: e.target.value.replace(/[^\d.,]/g, '').slice(0, 5) })}
          inputMode="decimal"
          placeholder="-"
          aria-label={t('ai:planner.columns.estimate')}
          className="tabular"
        />
      </label>

      <div className="hidden h-9 items-center xl:flex">
        <IconButton
          label={t('ai:planner.row.remove', { n: index + 1 })}
          icon={<X />}
          size="sm"
          variant="danger"
          onClick={() => planner.removeRow(project.id, row.key)}
        />
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Review                                                              */
/* ------------------------------------------------------------------ */

function Review({ project }: { project: Project }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const state = usePlanner(project.id);
  const members = useProjectMembers(project.id);
  const save = useBulkCreateTasks(project.id);
  const [focusKey, setFocusKey] = useState<string | null>(null);

  const { rows } = state;
  const selected = rows.filter((row) => row.selected);
  const invalid = selected.filter((row) => rowProblem(row, project)).length;
  const tooMany = selected.length > MAX_PLAN_ROWS;
  const totalHours = selected.reduce((sum, row) => sum + (parseHours(row.estimate) ?? 0), 0);
  const allSelected = rows.length > 0 && selected.length === rows.length;

  const workload = useMemo(() => {
    const counts = new Map<string, number>();
    let unassigned = 0;
    for (const row of selected) {
      if (row.assignee_id) counts.set(row.assignee_id, (counts.get(row.assignee_id) ?? 0) + 1);
      else unassigned++;
    }
    const people = (members.data ?? [])
      .filter((m) => counts.has(m.user.id))
      .map((m) => ({ user: m.user, count: counts.get(m.user.id) ?? 0 }))
      .sort((a, b) => b.count - a.count);
    return { people, unassigned };
  }, [selected, members.data]);

  const submit = () => {
    if (selected.length === 0 || invalid > 0 || tooMany) return;
    const tasks: TaskCreateInput[] = selected.map((row) => {
      const hours = parseHours(row.estimate);
      // v1 tasks have no estimate field: keep the number as the last line of the description.
      const estimate = hours ? t('ai:planner.estimateLine', { hours: formatNumber(hours) }) : '';
      const description = [row.description.trim(), estimate].filter(Boolean).join('\n\n');
      return {
        title: row.title.trim(),
        description,
        priority: row.priority,
        deadline: row.deadline || null,
        assignee_id: row.assignee_id,
      };
    });
    save.mutate(tasks, {
      onSuccess: (created) => {
        planner.markSaved(project.id, created.length);
        toast.success(t('ai:planner.saved.toast', { count: created.length }));
      },
      onError: toastError,
    });
  };

  const discard = async () => {
    const ok = await confirm({
      title: t('ai:planner.discard.title'),
      description: t('ai:planner.discard.text'),
      confirmLabel: t('ai:planner.discard.confirm'),
    });
    if (ok) planner.discard(project.id);
  };

  return (
    <div className="flex flex-col gap-4">
      <Alert tone="info" title={t('ai:planner.review.notSavedTitle')}>
        {t('ai:planner.review.notSavedText')}
      </Alert>

      {state.summary && (
        <Card>
          <div className="flex items-start gap-3">
            <AiMark />
            <div className="min-w-0 flex-1">
              <h2 className="text-ink text-sm font-semibold">{t('ai:planner.review.summaryTitle')}</h2>
              <p className="text-ink mt-1 max-w-3xl text-sm leading-6 whitespace-pre-wrap">{state.summary}</p>
            </div>
          </div>
          {(workload.people.length > 0 || workload.unassigned > 0) && (
            <div className="border-line mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-3">
              <span className="text-muted text-xs font-medium">{t('ai:planner.review.workload')}</span>
              {workload.people.map(({ user, count }) => (
                <span key={user.id} className="text-ink inline-flex min-w-0 items-center gap-1.5 text-[13px]">
                  <Avatar user={user} size="xs" />
                  <span className="truncate">{displayName(user)}</span>
                  <span className="tabular text-muted">{count}</span>
                </span>
              ))}
              {workload.unassigned > 0 && (
                <span className="text-muted inline-flex items-center gap-1.5 text-[13px]">
                  {t('common:unassigned')}
                  <span className="tabular">{workload.unassigned}</span>
                </span>
              )}
            </div>
          )}
        </Card>
      )}

      <div className="border-line bg-surface rounded-xl border">
        <div className="border-line flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 py-2.5 sm:px-4">
          <Checkbox
            checked={allSelected ? true : selected.length > 0 ? 'indeterminate' : false}
            onCheckedChange={(checked) => planner.selectAll(project.id, checked)}
            label={
              <span className="tabular">
                {t('ai:planner.review.selected', { selected: selected.length, total: rows.length })}
              </span>
            }
            className="pointer-coarse:min-h-9"
          />
          {totalHours > 0 && (
            <span className="tabular text-muted text-[13px]">
              {t('ai:planner.review.totalHours', { hours: formatNumber(totalHours) })}
            </span>
          )}
          <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1">
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<Plus />}
              disabled={rows.length >= MAX_PLAN_ROWS}
              onClick={() => setFocusKey(planner.addRow(project.id, ''))}
            >
              {t('ai:planner.review.addRow')}
            </Button>
            <Button size="sm" variant="ghost" leftIcon={<Trash2 />} onClick={() => void discard()}>
              {t('ai:planner.review.discard')}
            </Button>
          </div>
        </div>

        <div
          aria-hidden
          className={cn('border-line text-muted hidden border-b px-4 py-2 text-xs font-medium', GRID)}
        >
          <span />
          <span>{t('ai:planner.columns.task')}</span>
          <span>{t('common:priority.label')}</span>
          <span>{t('ai:planner.columns.deadline')}</span>
          <span>{t('ai:planner.columns.assignee')}</span>
          <span>{t('ai:planner.columns.estimate')}</span>
          <span />
        </div>

        {rows.length === 0 ? (
          <EmptyState
            size="compact"
            title={t('ai:planner.review.noRows')}
            action={
              <Button leftIcon={<Plus />} onClick={() => setFocusKey(planner.addRow(project.id, ''))}>
                {t('ai:planner.review.addRow')}
              </Button>
            }
          />
        ) : (
          <ol aria-label={t('ai:planner.review.listLabel')} className="divide-line divide-y">
            {rows.map((row, index) => (
              <RowEditor
                key={row.key}
                row={row}
                index={index}
                project={project}
                members={members.data ?? []}
                autoFocus={row.key === focusKey}
              />
            ))}
          </ol>
        )}
      </div>

      <p className="text-muted flex items-start gap-2 text-[13px] text-pretty">
        <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
        {t('ai:planner.review.estimateNote')}
      </p>

      <div className="border-line bg-surface/95 sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 -mx-4 flex flex-col gap-2 border-y px-4 py-3 backdrop-blur-sm sm:mx-0 sm:flex-row sm:items-center sm:justify-between sm:rounded-xl sm:border md:bottom-4">
        <p
          className={cn('text-[13px] text-pretty', invalid > 0 || tooMany ? 'text-danger-ink' : 'text-muted')}
          role={invalid > 0 || tooMany ? 'alert' : undefined}
        >
          {tooMany
            ? t('ai:planner.review.tooMany', { max: MAX_PLAN_ROWS })
            : invalid > 0
              ? t('ai:planner.review.invalid', { count: invalid })
              : selected.length === 0
                ? t('ai:planner.review.nothingSelected')
                : t('ai:planner.review.ready')}
        </p>
        <Button
          variant="primary"
          size="lg"
          className="shrink-0"
          disabled={selected.length === 0 || invalid > 0 || tooMany}
          loading={save.isPending}
          onClick={submit}
        >
          {t('ai:planner.review.submit', { count: selected.length })}
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tab                                                                 */
/* ------------------------------------------------------------------ */

export function PlannerTab({ project, canManage }: { project: Project; canManage: boolean }) {
  const { t } = useTranslation();
  const state = usePlanner(project.id);
  const usage = useAiUsage();

  if (!canManage) {
    return (
      <div className="border-line bg-surface rounded-xl border">
        <EmptyState
          icon={<Lock />}
          title={t('ai:planner.locked.title')}
          description={t('ai:planner.locked.text')}
        />
      </div>
    );
  }

  if (state.status === 'generating' && state.startedAt)
    return <Generating projectId={project.id} startedAt={state.startedAt} />;

  if (state.status === 'review') return <Review project={project} />;

  if (state.status === 'saved') {
    return (
      <Card className="mx-auto max-w-2xl">
        <div className="flex flex-col items-center px-2 py-8 text-center">
          <span
            aria-hidden
            className="bg-success-soft text-success-ink mb-4 flex size-12 items-center justify-center rounded-xl"
          >
            <CircleCheckBig className="size-6" />
          </span>
          <h2 className="text-ink text-base font-semibold">
            {t('ai:planner.saved.title', { count: state.savedCount })}
          </h2>
          <p className="text-muted mt-1 max-w-md text-sm text-pretty">{t('ai:planner.saved.text')}</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <Button asChild variant="primary" rightIcon={<ArrowRight />}>
              <Link to={routes.project(project.id, 'board')}>{t('ai:planner.saved.openBoard')}</Link>
            </Button>
            <Button leftIcon={<Undo2 />} onClick={() => planner.startOver(project.id)}>
              {t('ai:planner.saved.another')}
            </Button>
          </div>
        </div>
      </Card>
    );
  }

  const length = state.brief.trim().length;
  const tooShort = length < BRIEF_MIN;
  const tooLong = length > BRIEF_MAX;
  const disabled = usage.data?.enabled === false;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <Card>
        <div className="flex items-start gap-3">
          <AiMark size="lg" />
          <div className="min-w-0">
            <h2 className="text-ink text-base font-semibold">{t('ai:planner.compose.title')}</h2>
            <p className="text-muted mt-1 text-sm text-pretty">
              {t('ai:planner.compose.text', {
                start: formatDate(project.start_date),
                end: formatDate(project.deadline),
                members: t('common:counts.members', { count: project.member_count }),
              })}
            </p>
          </div>
        </div>

        <form
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            void planner.generate(project.id);
          }}
        >
          <label htmlFor="ai-brief" className="text-ink text-[13px] font-medium">
            {t('ai:planner.compose.label')}
          </label>
          <Textarea
            id="ai-brief"
            rows={8}
            value={state.brief}
            onChange={(e) => planner.setBrief(project.id, e.target.value)}
            placeholder={t('ai:planner.compose.placeholder')}
            invalid={tooLong}
            aria-describedby="ai-brief-hint"
            className="mt-1.5 min-h-40 leading-6"
          />
          <div id="ai-brief-hint" className="mt-1.5 flex items-start justify-between gap-3 text-xs">
            <p className={cn('text-pretty', tooLong ? 'text-danger-ink' : 'text-muted')}>
              {tooLong
                ? t('errors:fieldSpecific.brief.too_long')
                : length > 0 && tooShort
                  ? t('errors:fieldSpecific.brief.too_short')
                  : t('ai:planner.compose.hint')}
            </p>
            <span className={cn('tabular shrink-0', tooLong ? 'text-danger-ink' : 'text-faint')}>
              {formatNumber(length)} / {formatNumber(BRIEF_MAX)}
            </span>
          </div>

          <div className="mt-4">
            <p className="text-muted text-xs font-medium">{t('ai:planner.compose.examples')}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {EXAMPLES.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => planner.setBrief(project.id, t(`ai:planner.examples.${key}.brief`))}
                  className="border-line text-ink hover:border-line-strong hover:bg-subtle touch-target inline-flex h-8 items-center rounded-full border px-3 text-[13px] transition-colors duration-150"
                >
                  {t(`ai:planner.examples.${key}.label`)}
                </button>
              ))}
            </div>
          </div>

          {state.error && (
            <AiError error={state.error} className="mt-4" onRetry={() => void planner.generate(project.id)} />
          )}

          <div className="border-line mt-5 flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-muted flex items-start gap-2 text-[13px] text-pretty">
              <ShieldCheck aria-hidden className="text-success-ink mt-0.5 size-4 shrink-0" />
              {t('ai:planner.compose.safety')}
            </p>
            <Button
              type="submit"
              variant="primary"
              className="shrink-0"
              leftIcon={<Sparkles />}
              disabled={tooShort || tooLong || disabled}
            >
              {t('ai:planner.compose.submit')}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
