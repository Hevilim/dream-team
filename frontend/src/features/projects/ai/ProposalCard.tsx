import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
  ListPlus,
  MessageSquare,
  PencilLine,
  Plus,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  aiApi,
  isApiError,
  toastError,
  useApplyAiProposal,
  useDismissAiProposal,
  useProjectMembers,
  useProjectTasks,
  type AiProposal,
  type AiProposalAction,
  type AiProposalResult,
  type AiUpdateTaskPayload,
  type ID,
  type Priority,
  type Task,
  type TaskStatus,
  type UserPublic,
} from '@/api';
import { routes } from '@/app/navigation';
import { Avatar, Badge, Button, Checkbox, PriorityBadge, StatusBadge, toast, useConfirm } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate, formatTime } from '@/lib/format';
import { displayName } from '@/lib/user';
import { useAuthStore } from '@/stores/auth';
import { AiMark } from '../collab/AiMark';
import { plainDashes } from '../collab/text';
import { assistant } from './aiStore';

const ICONS: Record<AiProposalAction['type'], LucideIcon> = {
  create_task: Plus,
  update_task: PencilLine,
  delete_task: Trash2,
  add_subtasks: ListPlus,
  post_chat_message: MessageSquare,
};
const KNOWN_ERRORS = ['forbidden', 'not_found', 'validation_error', 'internal_error'];
const FIELD_ORDER = ['title', 'status', 'assignee_id', 'deadline', 'priority', 'description'] as const;
type Field = (typeof FIELD_ORDER)[number];

interface Lookup {
  members: Map<ID, UserPublic>;
  tasks: Map<ID, Task>;
  meId: ID | null;
  canManage: boolean;
}

/** Ticks every 20 s so the expiry hint and the "expired" state follow the clock. */
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

/** Whether the current user may apply this action (mirrors the server's rules for members). */
function allowed(action: AiProposalAction, lookup: Lookup): boolean {
  if (lookup.canManage) return true;
  switch (action.type) {
    case 'post_chat_message':
      return true;
    case 'add_subtasks':
      return lookup.tasks.get(action.payload.task_id)?.assignee?.id === lookup.meId;
    case 'update_task': {
      const onlyStatus = Object.keys(action.payload.fields ?? {}).every((f) => f === 'status');
      return onlyStatus && lookup.tasks.get(action.payload.task_id)?.assignee?.id === lookup.meId;
    }
    default:
      return false;
  }
}

/* ------------------------------------------------------------------ */
/* Values                                                              */
/* ------------------------------------------------------------------ */

function Person({ id, lookup }: { id: ID | null | undefined; lookup: Lookup }) {
  const { t } = useTranslation();
  if (!id) return <span className="text-muted">{t('common:unassigned')}</span>;
  const user = lookup.members.get(id);
  if (!user) return <span className="text-muted">{t('ai:proposal.unknownMember')}</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 align-middle">
      <Avatar user={user} size="xs" />
      <span className="truncate">{displayName(user)}</span>
    </span>
  );
}

function FieldValue({ field, value, lookup }: { field: Field; value: unknown; lookup: Lookup }) {
  const { t } = useTranslation();
  if (value === null || value === undefined || value === '') {
    if (field === 'assignee_id') return <Person id={null} lookup={lookup} />;
    if (field === 'deadline') return <span className="text-muted">{t('common:noDeadline')}</span>;
    return <span className="text-faint">{t('ai:proposal.empty')}</span>;
  }
  switch (field) {
    case 'status':
      return <StatusBadge status={value as TaskStatus} />;
    case 'priority':
      return <PriorityBadge priority={value as Priority} />;
    case 'assignee_id':
      return <Person id={String(value)} lookup={lookup} />;
    case 'deadline':
      return <span className="tabular">{formatDate(String(value))}</span>;
    default:
      return <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{plainDashes(String(value))}</span>;
  }
}

function currentValue(task: Task | undefined, field: Field): unknown {
  if (!task) return undefined;
  if (field === 'assignee_id') return task.assignee?.id ?? null;
  return task[field];
}

/* ------------------------------------------------------------------ */
/* One action                                                          */
/* ------------------------------------------------------------------ */

function Quoted({ children }: { children: string }) {
  const { t } = useTranslation();
  return <>{t('ai:proposal.quoted', { text: plainDashes(children) })}</>;
}

/** The one-line headline of an action, built from its payload. */
function Headline({ action, lookup }: { action: AiProposalAction; lookup: Lookup }) {
  const { t } = useTranslation();
  switch (action.type) {
    case 'create_task':
      return <>{t('ai:proposal.line.create', { title: plainDashes(action.payload.title) })}</>;
    case 'update_task':
      return <>{t('ai:proposal.line.update', { title: plainDashes(action.payload.task_title) })}</>;
    case 'delete_task':
      return <>{t('ai:proposal.line.delete', { title: plainDashes(action.payload.task_title) })}</>;
    case 'add_subtasks':
      return (
        <>
          {t('ai:proposal.line.subtasks', {
            count: action.payload.titles?.length ?? 0,
            title: plainDashes(action.payload.task_title),
          })}
        </>
      );
    case 'post_chat_message':
      return <>{t('ai:proposal.line.message')}</>;
    default: {
      const unknown = action as { summary?: string };
      void lookup;
      return <>{plainDashes(unknown.summary ?? '')}</>;
    }
  }
}

/** Compact facts under the headline (who, when, how important, what changes). */
function Facts({ action, lookup }: { action: AiProposalAction; lookup: Lookup }) {
  const { t } = useTranslation();
  const chip = 'text-muted inline-flex min-w-0 items-center gap-1.5 text-xs';
  if (action.type === 'create_task') {
    const p = action.payload;
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className={chip}>
          <Person id={p.assignee_id} lookup={lookup} />
        </span>
        <span className={cn(chip, 'tabular')}>
          {p.deadline ? t('ai:proposal.due', { date: formatDate(p.deadline) }) : t('common:noDeadline')}
        </span>
        {p.priority && <PriorityBadge priority={p.priority} size="sm" />}
      </div>
    );
  }
  if (action.type === 'update_task') {
    const fields = FIELD_ORDER.filter((f) => f in (action.payload.fields ?? {}));
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {fields.map((field) => (
          <span key={field} className={chip}>
            <span>{t(`ai:proposal.fields.${field}`)}</span>
            <ArrowRight aria-hidden className="size-3 shrink-0" />
            {field === 'description' || field === 'title' ? (
              <span className="text-ink">{t('ai:proposal.changed')}</span>
            ) : (
              <span className="text-ink inline-flex min-w-0">
                <FieldValue field={field} value={action.payload.fields[field]} lookup={lookup} />
              </span>
            )}
          </span>
        ))}
      </div>
    );
  }
  if (action.type === 'post_chat_message') {
    return (
      <p className="border-line text-muted mt-1.5 line-clamp-2 border-l-2 pl-2.5 text-[13px] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]">
        {plainDashes(action.payload.body)}
      </p>
    );
  }
  return null;
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:gap-3">
      <dt className="text-muted text-xs font-medium sm:pt-0.5">{label}</dt>
      <dd className="text-ink min-w-0 text-[13px] leading-5">{children}</dd>
    </div>
  );
}

function BeforeAfter({
  payload,
  lookup,
}: {
  payload: AiUpdateTaskPayload;
  lookup: Lookup;
}) {
  const { t } = useTranslation();
  const task = lookup.tasks.get(payload.task_id);
  const fields = FIELD_ORDER.filter((f) => f in (payload.fields ?? {}));
  return (
    <>
      {fields.map((field) => {
        const before = currentValue(task, field);
        const long = field === 'description';
        return (
          <DetailRow key={field} label={t(`ai:proposal.fields.${field}`)}>
            <div className={cn('flex min-w-0 gap-x-2 gap-y-1', long ? 'flex-col' : 'flex-wrap items-center')}>
              {before !== undefined && (
                <>
                  <span className={cn('min-w-0', long ? 'text-muted line-clamp-4' : 'opacity-70')}>
                    <span className="sr-only">{t('ai:proposal.before')}</span>
                    <FieldValue field={field} value={before} lookup={lookup} />
                  </span>
                  <ArrowRight aria-hidden className={cn('text-faint size-3.5 shrink-0', long && 'rotate-90')} />
                </>
              )}
              <span className="min-w-0">
                <span className="sr-only">{t('ai:proposal.after')}</span>
                <FieldValue field={field} value={payload.fields[field]} lookup={lookup} />
              </span>
            </div>
          </DetailRow>
        );
      })}
    </>
  );
}

function Details({ action, lookup }: { action: AiProposalAction; lookup: Lookup }) {
  const { t } = useTranslation();
  let rows: ReactNode = null;
  switch (action.type) {
    case 'create_task': {
      const p = action.payload;
      rows = (
        <>
          <DetailRow label={t('ai:proposal.fields.title')}>{plainDashes(p.title)}</DetailRow>
          <DetailRow label={t('ai:proposal.fields.description')}>
            <FieldValue field="description" value={p.description} lookup={lookup} />
          </DetailRow>
          <DetailRow label={t('ai:proposal.fields.assignee_id')}>
            <Person id={p.assignee_id} lookup={lookup} />
          </DetailRow>
          <DetailRow label={t('ai:proposal.fields.deadline')}>
            <FieldValue field="deadline" value={p.deadline} lookup={lookup} />
          </DetailRow>
          <DetailRow label={t('ai:proposal.fields.priority')}>
            <FieldValue field="priority" value={p.priority ?? 'medium'} lookup={lookup} />
          </DetailRow>
          <DetailRow label={t('ai:proposal.fields.status')}>
            <StatusBadge status="not_done" />
          </DetailRow>
        </>
      );
      break;
    }
    case 'update_task':
      rows = <BeforeAfter payload={action.payload} lookup={lookup} />;
      break;
    case 'delete_task': {
      const task = lookup.tasks.get(action.payload.task_id);
      rows = (
        <>
          <DetailRow label={t('ai:proposal.fields.title')}>{plainDashes(action.payload.task_title)}</DetailRow>
          {task && (
            <DetailRow label={t('ai:proposal.fields.status')}>
              <StatusBadge status={task.status} />
            </DetailRow>
          )}
          <p className="text-danger-ink text-xs">{t('ai:proposal.deleteNote')}</p>
        </>
      );
      break;
    }
    case 'add_subtasks':
      rows = (
        <DetailRow label={t('ai:proposal.checklist')}>
          <ul className="flex flex-col gap-1">
            {(action.payload.titles ?? []).map((title, i) => (
              <li key={i} className="flex gap-2">
                <span aria-hidden className="border-line-strong mt-0.5 size-3.5 shrink-0 rounded-[4px] border" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{plainDashes(title)}</span>
              </li>
            ))}
          </ul>
        </DetailRow>
      );
      break;
    case 'post_chat_message':
      rows = (
        <DetailRow label={t('ai:proposal.messageText')}>
          <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{plainDashes(action.payload.body)}</span>
        </DetailRow>
      );
      break;
  }
  return <dl className="bg-subtle mt-2.5 flex flex-col gap-2.5 rounded-lg px-3 py-2.5">{rows}</dl>;
}

function ResultLine({
  action,
  result,
  projectId,
}: {
  action: AiProposalAction;
  result: AiProposalResult | undefined;
  projectId: ID;
}) {
  const { t } = useTranslation();
  if (!result) {
    return <p className="text-faint mt-1.5 text-xs">{t('ai:proposal.result.discarded')}</p>;
  }
  if (!result.ok) {
    const code = result.error && KNOWN_ERRORS.includes(result.error) ? result.error : 'internal_error';
    return (
      <p className="text-danger-ink mt-1.5 flex items-start gap-1.5 text-xs">
        <CircleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
        {t(`ai:proposal.result.failed.${code}`)}
      </p>
    );
  }
  const link =
    action.type === 'post_chat_message'
      ? routes.project(projectId, 'chat')
      : action.type !== 'delete_task' && result.task_id
        ? routes.taskById(projectId, result.task_id)
        : null;
  return (
    <p className="text-success-ink mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium">
      <span className="inline-flex items-center gap-1.5">
        <Check aria-hidden className="size-3.5" />
        {t(`ai:proposal.result.done.${action.type}`)}
      </span>
      {link && (
        <Link to={link} className="link text-ink font-normal">
          {action.type === 'post_chat_message' ? t('ai:proposal.openChat') : t('ai:proposal.openTask')}
        </Link>
      )}
    </p>
  );
}

function ActionRow({
  action,
  index,
  lookup,
  selectable,
  checked,
  permitted,
  onCheck,
  result,
  showResult,
  projectId,
  muted,
}: {
  action: AiProposalAction;
  index: number;
  lookup: Lookup;
  selectable: boolean;
  checked: boolean;
  permitted: boolean;
  onCheck: (value: boolean) => void;
  result: AiProposalResult | undefined;
  showResult: boolean;
  projectId: ID;
  muted: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const Icon = ICONS[action.type] ?? PencilLine;
  const detailsId = `proposal-details-${index}-${action.type}`;
  return (
    <li className={cn('flex gap-3 px-3 py-3 sm:px-4', muted && 'opacity-70')}>
      {selectable && (
        <div className="flex h-6 items-center">
          <Checkbox
            checked={checked}
            disabled={!permitted}
            onCheckedChange={onCheck}
            aria-label={t('ai:proposal.include', { n: index + 1 })}
          />
        </div>
      )}
      <span
        aria-hidden
        className={cn(
          'bg-subtle text-muted mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md [&>svg]:size-3',
          action.type === 'delete_task' && 'bg-danger-soft text-danger-ink',
        )}
      >
        <Icon />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <p
            className={cn(
              'text-ink min-w-0 flex-1 text-sm leading-6 font-medium [overflow-wrap:anywhere]',
              action.type === 'delete_task' && 'text-danger-ink',
            )}
          >
            <Headline action={action} lookup={lookup} />
          </p>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={detailsId}
            className="text-muted hover:text-ink hover:bg-hover touch-target -mr-1 inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs font-medium"
          >
            {t('ai:proposal.details')}
            <ChevronDown aria-hidden className={cn('size-3.5 transition-transform duration-150', open && 'rotate-180')} />
          </button>
        </div>
        <Facts action={action} lookup={lookup} />
        {!permitted && selectable && (
          <p className="text-warning-ink mt-1.5 text-xs">{t('ai:proposal.notPermitted')}</p>
        )}
        {open && (
          <div id={detailsId}>
            <Details action={action} lookup={lookup} />
          </div>
        )}
        {showResult && <ResultLine action={action} result={result} projectId={projectId} />}
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Card                                                                */
/* ------------------------------------------------------------------ */

/**
 * The assistant's proposed changes. Nothing happens until the user ticks the actions and
 * presses "Apply"; a proposal is single use (applying a subset discards the rest) and expires
 * after an hour.
 */
export function ProposalCard({
  proposal,
  projectId,
  conversationId,
  canManage,
}: {
  proposal: AiProposal;
  projectId: ID;
  conversationId: ID | null;
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const meId = useAuthStore((s) => s.user?.id ?? null);
  const members = useProjectMembers(projectId);
  const tasks = useProjectTasks(projectId);
  const apply = useApplyAiProposal(projectId);
  const dismiss = useDismissAiProposal();

  const lookup: Lookup = useMemo(
    () => ({
      members: new Map((members.data ?? []).map((m) => [m.user.id, m.user])),
      tasks: new Map((tasks.data ?? []).map((task) => [task.id, task])),
      meId,
      canManage,
    }),
    [members.data, tasks.data, meId, canManage],
  );

  const actions = proposal.actions;
  const permittedList = useMemo(() => actions.map((a) => allowed(a, lookup)), [actions, lookup]);
  const [selected, setSelected] = useState<boolean[]>(() => permittedList.slice());
  const [touched, setTouched] = useState(false);
  // Rights become known once members / tasks load: everything allowed starts ticked, and a
  // forbidden action is never kept ticked.
  useEffect(() => {
    setSelected((prev) =>
      touched ? prev.map((v, i) => v && (permittedList[i] ?? false)) : permittedList.slice(),
    );
  }, [permittedList, touched]);
  const choose = (next: (prev: boolean[]) => boolean[]) => {
    setTouched(true);
    setSelected(next);
  };

  const now = useNow(proposal.status === 'pending');
  const expiresAt = Date.parse(proposal.expires_at);
  const timedOut = proposal.status === 'pending' && Number.isFinite(expiresAt) && expiresAt <= now;
  const status = timedOut ? 'expired' : proposal.status;
  const pending = status === 'pending';
  const busy = apply.isPending || dismiss.isPending;

  const chosen = selected.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
  const permittedCount = permittedList.filter(Boolean).length;
  const discardedCount = actions.length - chosen.length;
  const resultsByIndex = new Map((proposal.results ?? []).map((r) => [r.index, r]));
  const okCount = (proposal.results ?? []).filter((r) => r.ok).length;

  const syncFromServer = async () => {
    if (!conversationId) return;
    try {
      const conversation = await aiApi.conversation(conversationId);
      const fresh = conversation.messages.find((m) => m.proposal?.id === proposal.id)?.proposal;
      if (fresh) assistant.patchProposal(projectId, proposal.id, fresh);
    } catch {
      /* the toast already explained it */
    }
  };

  const onFailure = (error: unknown) => {
    if (isApiError(error) && error.code === 'proposal_expired') {
      assistant.patchProposal(projectId, proposal.id, { status: 'expired' });
      toast.error(t('ai:proposal.toast.expired'));
    } else if (isApiError(error) && error.status === 409) {
      toast.error(t('ai:proposal.toast.used'));
      void syncFromServer();
    } else if (isApiError(error) && error.status === 404) {
      toast.error(t('ai:proposal.toast.gone'));
      assistant.patchProposal(projectId, proposal.id, { status: 'expired' });
    } else {
      toastError(error);
    }
  };

  const run = async () => {
    if (!chosen.length || busy) return;
    const deletions = chosen.filter((i) => actions[i]?.type === 'delete_task').length;
    if (deletions > 0) {
      const ok = await confirm({
        title: t('ai:proposal.confirmDelete.title', { count: deletions }),
        description: t('ai:proposal.confirmDelete.text'),
        confirmLabel: t('ai:proposal.confirmDelete.confirm'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    const all = chosen.length === actions.length;
    apply.mutate(
      { id: proposal.id, indexes: all ? undefined : chosen },
      {
        onSuccess: ({ applied }) => {
          const results: AiProposalResult[] = applied.map((a) => ({
            index: a.index,
            type: a.type,
            ok: a.ok,
            error: a.error ?? null,
            task_id: a.task?.id ?? null,
          }));
          assistant.patchProposal(projectId, proposal.id, { status: 'applied', results });
          const good = results.filter((r) => r.ok).length;
          if (good === results.length) toast.success(t('ai:proposal.toast.applied', { count: good }));
          else toast.warning(t('ai:proposal.toast.partial', { ok: good, total: results.length }));
        },
        onError: onFailure,
      },
    );
  };

  const runDismiss = () =>
    dismiss.mutate(proposal.id, {
      onSuccess: () => assistant.patchProposal(projectId, proposal.id, { status: 'dismissed' }),
      onError: onFailure,
    });

  const headline =
    status === 'applied'
      ? t('ai:proposal.status.applied', { ok: okCount, total: proposal.results?.length ?? 0 })
      : status === 'dismissed'
        ? t('ai:proposal.status.dismissed')
        : status === 'expired'
          ? t('ai:proposal.status.expired')
          : t('ai:proposal.title', { count: actions.length });

  return (
    <section
      aria-label={t('ai:proposal.aria')}
      className={cn(
        'border-line-strong bg-surface mt-3 overflow-hidden rounded-xl border',
        !pending && 'border-line',
      )}
    >
      <header className="border-line flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-2.5 sm:px-4">
        <AiMark size="sm" />
        <h3 className="text-ink min-w-0 flex-1 text-sm font-semibold">{headline}</h3>
        {pending && Number.isFinite(expiresAt) && (
          <span className="tabular text-muted text-xs">
            {t('ai:proposal.until', { time: formatTime(proposal.expires_at) })}
          </span>
        )}
        {status === 'applied' && (
          <Badge tone={okCount === (proposal.results?.length ?? 0) ? 'success' : 'warning'} size="sm">
            {t('ai:proposal.badge.applied')}
          </Badge>
        )}
        {status === 'expired' && (
          <Badge tone="neutral" size="sm">
            {t('ai:proposal.badge.expired')}
          </Badge>
        )}
      </header>

      {pending && (
        <p className="text-muted px-3 pt-2.5 text-[13px] text-pretty sm:px-4">
          {canManage ? t('ai:proposal.intro') : t('ai:proposal.introMember')}
        </p>
      )}

      <ol className="divide-line divide-y">
        {actions.map((action, i) => (
          <ActionRow
            key={i}
            action={action}
            index={i}
            lookup={lookup}
            selectable={pending}
            checked={selected[i] ?? false}
            permitted={permittedList[i] ?? false}
            onCheck={(value) => choose((prev) => prev.map((v, j) => (j === i ? value : v)))}
            result={resultsByIndex.get(i)}
            showResult={status === 'applied'}
            projectId={projectId}
            muted={status === 'dismissed' || status === 'expired'}
          />
        ))}
      </ol>

      {pending ? (
        <footer className="border-line bg-subtle/60 flex flex-col gap-2.5 border-t px-3 py-3 sm:px-4">
          {chosen.length > 0 && discardedCount > 0 && (
            <p className="text-warning-ink text-xs text-pretty" role="status">
              {t('ai:proposal.subsetNote', { count: discardedCount })}
            </p>
          )}
          {permittedCount === 0 && (
            <p className="text-muted text-xs text-pretty">{t('ai:proposal.nothingPermitted')}</p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {actions.length > 1 && permittedCount > 0 && (
              <Button
                size="sm"
                variant="ghost"
                className="mr-auto"
                onClick={() => choose(() => permittedList.map((p) => p && chosen.length !== permittedCount))}
              >
                {chosen.length === permittedCount ? t('ai:proposal.selectNone') : t('ai:proposal.selectAll')}
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={runDismiss} loading={dismiss.isPending} disabled={busy}>
              {t('ai:proposal.dismiss')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => void run()}
              loading={apply.isPending}
              disabled={busy || chosen.length === 0}
            >
              {chosen.length === actions.length && actions.length > 1
                ? t('ai:proposal.applyAll', { count: chosen.length })
                : t('ai:proposal.apply', { count: chosen.length })}
            </Button>
          </div>
        </footer>
      ) : status === 'expired' ? (
        <p className="border-line text-muted border-t px-3 py-2.5 text-xs sm:px-4">{t('ai:proposal.expiredNote')}</p>
      ) : status === 'dismissed' ? (
        <p className="border-line text-muted border-t px-3 py-2.5 text-xs sm:px-4">{t('ai:proposal.dismissedNote')}</p>
      ) : null}
    </section>
  );
}
