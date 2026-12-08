import * as RD from '@radix-ui/react-dialog';
import {
  CalendarDays,
  CircleCheck,
  Clock,
  FileQuestion,
  History as HistoryIcon,
  Link2,
  Lock,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { routes } from '@/app/navigation';
import { isApiError } from '@/api/client';
import { useProjectMembers } from '@/api/projects';
import { toastError } from '@/api/errors';
import { applyLabelsOptimistically, useAddSubtask, type TaskDetail } from '@/api/taskExtras';
import { useDeleteTask, useTask } from '@/api/tasks';
import type { Label, Priority, Project, Task } from '@/api/types';
import { Avatar } from '@/components/ui/Avatar';
import { PriorityBadge, StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { DatePicker } from '@/components/ui/DatePicker';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton, SkeletonText } from '@/components/ui/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { cn } from '@/lib/cn';
import { useFocusReturn } from '@/lib/focusReturn';
import { daysUntil, formatDate, formatNumber, useFormat } from '@/lib/format';
import { displayName } from '@/lib/user';
import { useRealtimeEvent } from '@/realtime';
import { useCurrentUser } from '@/stores/auth';
import { canMoveTask, daysLeftLabel, deadlineTone } from '../lib';
import { AiDraftButton, AiDraftPanel, useAiDraft } from './AiDraft';
import { Attachments, useAttachmentUploads } from './Attachments';
import { Comments, CountBadge } from './Comments';
import { History } from './History';
import { LabelField } from './labels';
import { MemberPicker, UnassignedIcon } from './MemberPicker';
import { usePriorityOptions, useStatusOptions } from './options';
import { Subtasks } from './Subtasks';
import { useSaveTask } from './useSaveTask';
import { projectColor } from '@/lib/projectColor';

export interface TaskDrawerProps {
  /** Open when set. */
  taskId: string | null;
  onClose: () => void;
  project: Project;
  canManage: boolean;
  /** Task from an already loaded list — shown instantly while the detail request runs. */
  fallbackTask?: Task;
}

/**
 * Task details drawer (FR-16…18). Structure, top to bottom:
 *   header  — project crumb + actions (copy link, delete, close)
 *   title
 *   main    — description (+ AI draft)          | side — status, priority, assignee, deadline
 *           + subtasks and attachments under the description; labels, dates, estimate in the side
 *   tabs    — Comments (live, @mentions) and History (`/tasks/{id}/events`).
 * Files dropped anywhere on the drawer are attached to the task.
 * Fields save on their own (no global "Save"), so a change made by someone else only ever
 * replaces a field the user is not typing in.
 */
export function TaskDrawer({ taskId, onClose, project, canManage, fallbackTask }: TaskDrawerProps) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const query = useTask(taskId ?? undefined);
  const task: Task | TaskDetail | undefined =
    query.data ?? (fallbackTask?.id === taskId ? fallbackTask : undefined);
  /** Unsaved text in the drawer → ask before closing. */
  const dirtyRef = useRef(false);
  /** A field wants the next Escape for itself (cancel the inline edit). */
  const escapeRef = useRef<(() => void) | null>(null);
  const deletingRef = useRef(false);
  const focusReturn = useFocusReturn(Boolean(taskId));

  // The link points at another project's board (old notification, pasted URL) → go there.
  const foreignProject = task && task.project_id !== project.id ? task.project_id : null;
  useEffect(() => {
    if (foreignProject && taskId)
      navigate(routes.taskById(foreignProject, taskId), { replace: true });
  }, [foreignProject, taskId, navigate]);

  useEffect(() => {
    deletingRef.current = false;
  }, [taskId]);

  useRealtimeEvent(
    'task.deleted',
    ({ task_id }) => {
      if (task_id !== taskId || deletingRef.current) return;
      toast.info(t('board:task.deletedElsewhere'));
      dirtyRef.current = false;
      onClose();
    },
    Boolean(taskId),
  );

  const requestClose = async () => {
    if (dirtyRef.current) {
      const ok = await confirm({
        title: t('board:task.discard.title'),
        description: t('board:task.discard.text'),
        confirmLabel: t('board:task.discard.confirm'),
        tone: 'danger',
      });
      if (!ok) return;
      dirtyRef.current = false;
    }
    onClose();
  };

  // 422 = a malformed task id in the URL (`?task=abc`): nothing to retry, same as not found.
  const notFound =
    isApiError(query.error) &&
    (query.error.isNotFound || query.error.isForbidden || query.error.status === 422);

  return (
    <RD.Root open={Boolean(taskId)} onOpenChange={(open) => !open && void requestClose()}>
      <RD.Portal>
        <RD.Overlay className="animate-fade-in bg-overlay fixed inset-0 z-50" />
        <RD.Content
          aria-describedby={undefined}
          tabIndex={-1}
          // Focus the panel itself: no tooltip pops up and phones don't open a keyboard.
          onCloseAutoFocus={focusReturn.onClose}
          onOpenAutoFocus={(e) => {
            focusReturn.onOpen(e);
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
          onEscapeKeyDown={(e) => {
            if (escapeRef.current) {
              e.preventDefault();
              escapeRef.current();
            }
          }}
          // Toasts and popovers render outside the drawer; clicking them must not close it.
          onInteractOutside={(e) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest('[data-sonner-toaster]')) e.preventDefault();
          }}
          className="animate-slide-in-right border-line bg-surface fixed inset-y-0 right-0 z-50 flex h-full w-full flex-col border-l shadow-lg outline-none sm:max-w-2xl"
        >
          {task && !foreignProject ? (
            <TaskDetails
              key={task.id}
              task={task}
              project={project}
              canManage={canManage}
              dirtyRef={dirtyRef}
              escapeRef={escapeRef}
              deletingRef={deletingRef}
              onDeleted={onClose}
            />
          ) : (
            <>
              <div className="border-line flex h-14 shrink-0 items-center justify-between gap-3 border-b px-4 sm:px-5">
                <RD.Title className="text-muted truncate text-[13px] font-medium">
                  {t('board:task.heading')}
                </RD.Title>
                <CloseButton />
              </div>
              {query.isError ? (
                notFound ? (
                  <EmptyState
                    icon={<FileQuestion />}
                    title={t('board:task.notFound.title')}
                    description={t('board:task.notFound.text')}
                    action={<Button onClick={onClose}>{t('board:task.notFound.action')}</Button>}
                  />
                ) : (
                  <ErrorState error={query.error} onRetry={() => void query.refetch()} />
                )
              ) : (
                <LoadingRegion className="p-5">
                  <Skeleton className="h-7 w-3/4" />
                  <SkeletonText className="mt-6" lines={4} />
                  <Skeleton className="mt-8 h-24 w-full" />
                </LoadingRegion>
              )}
            </>
          )}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}

function CloseButton() {
  const { t } = useTranslation();
  return (
    <RD.Close asChild>
      <IconButton label={t('common:close')} icon={<X />} size="sm" noTooltip />
    </RD.Close>
  );
}

interface TaskDetailsProps {
  task: Task | TaskDetail;
  project: Project;
  canManage: boolean;
  dirtyRef: React.RefObject<boolean>;
  escapeRef: React.RefObject<(() => void) | null>;
  deletingRef: React.RefObject<boolean>;
  onDeleted: () => void;
}

function TaskDetails({
  task,
  project,
  canManage,
  dirtyRef,
  escapeRef,
  deletingRef,
  onDeleted,
}: TaskDetailsProps) {
  const { t } = useTranslation();
  useFormat();
  const me = useCurrentUser();
  const confirm = useConfirm();
  const members = useProjectMembers(canManage ? project.id : undefined);
  const { save } = useSaveTask();
  const remove = useDeleteTask();
  const ai = useAiDraft(project.id);
  const statusOptions = useStatusOptions();
  const priorityOptions = usePriorityOptions();

  const canStatus = canMoveTask(task, me?.id, canManage);
  const saved = () => toast.success(t('board:toast.saved'));
  const qc = useQueryClient();
  const detail = 'subtasks' in task ? task : null;
  const uploads = useAttachmentUploads(task);
  const addSubtask = useAddSubtask(task);
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') === 'history' ? 'history' : 'comments');
  const tabsRef = useRef<HTMLDivElement>(null);
  const [commentDirty, setCommentDirty] = useState(false);
  const onCommentDirty = useCallback((dirty: boolean) => setCommentDirty(dirty), []);
  const [dragOver, setDragOver] = useState(false);
  const dragDepth = useRef(0);

  // Deep link from a comment / mention notification: bring the thread into view.
  const wantsComments = params.get('tab') === 'comments';
  useEffect(() => {
    if (!wantsComments) return;
    setTab('comments');
    const id = window.setTimeout(
      () => tabsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
      250,
    );
    return () => window.clearTimeout(id);
  }, [wantsComments]);

  const saveLabels = (labels: Label[]) => {
    applyLabelsOptimistically(qc, task, labels);
    save(task, { label_ids: labels.map((l) => l.id) }, { onSuccess: saved });
  };

  /* ---- estimate: free text while typing, saved on blur / Enter ---- */
  const [estimateDraft, setEstimateDraft] = useState<string | null>(null);
  const commitEstimate = () => {
    if (estimateDraft === null) return;
    const raw = estimateDraft.trim().replace(',', '.');
    setEstimateDraft(null);
    const value = raw === '' ? null : Math.round(Number(raw) * 10) / 10;
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > 9999)) {
      toast.error(t('board:estimate.invalid'));
      return;
    }
    if (value === task.estimate_hours) return;
    save(task, { estimate_hours: value }, { onSuccess: saved });
  };

  /* ---- title: a draft exists only while the field is being edited ---- */
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const titleValue = titleDraft ?? task.title;
  const titleTooLong = titleValue.trim().length > 200;
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [titleValue]);

  const commitTitle = () => {
    if (titleDraft === null) return;
    const next = titleDraft.trim();
    if (!next || next === task.title) {
      setTitleDraft(null);
      return;
    }
    if (next.length > 200) return; // keep the draft, the error is shown under the field
    save(task, { title: next }, { onSuccess: saved });
    setTitleDraft(null);
  };

  /* ---- description: explicit edit mode with Save / Cancel ---- */
  const [descDraft, setDescDraft] = useState<string | null>(null);
  /** Priority suggested by the AI draft, saved together with the description. */
  const [aiPriority, setAiPriority] = useState<Priority | null>(null);
  const editingDesc = descDraft !== null;
  const descDirty = editingDesc && descDraft.trim() !== task.description.trim();
  const cancelDesc = () => {
    setDescDraft(null);
    setAiPriority(null);
  };
  const saveDesc = () => {
    if (descDraft === null) return;
    const description = descDraft.trim();
    const input = {
      ...(description !== task.description ? { description } : {}),
      ...(aiPriority && aiPriority !== task.priority ? { priority: aiPriority } : {}),
    };
    if (Object.keys(input).length) save(task, input, { onSuccess: saved });
    cancelDesc();
  };

  // Tell the drawer shell about unsaved text and inline edits that own the Escape key.
  useEffect(() => {
    dirtyRef.current = descDirty || commentDirty;
    escapeRef.current =
      titleDraft !== null
        ? () => {
            setTitleDraft(null);
            titleRef.current?.blur();
          }
        : editingDesc && !descDirty
          ? cancelDesc
          : null;
    return () => {
      dirtyRef.current = false;
      escapeRef.current = null;
    };
  });

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin + routes.task(task));
      toast.success(t('board:task.linkCopied'));
    } catch {
      toast.error(t('board:task.linkCopyFailed'));
    }
  };

  const deleteTask = async () => {
    const ok = await confirm({
      title: t('board:task.delete.title'),
      description: t('board:task.delete.text', { title: task.title }),
      confirmLabel: t('board:task.delete.confirm'),
      onConfirm: () => {
        deletingRef.current = true;
        return remove.mutateAsync({ id: task.id, projectId: task.project_id }).then(
          () => {
            // Close in the same tick the task leaves the cache (no "not found" flash).
            dirtyRef.current = false;
            onDeleted();
          },
          (err: unknown) => {
            deletingRef.current = false;
            throw err;
          },
        );
      },
    });
    if (ok) toast.success(t('board:toast.deleted'));
  };

  const finished = task.status === 'done';
  const tone = deadlineTone(task.deadline, finished);
  const days = daysUntil(task.deadline);

  return (
    <>
      {/* ------------------------------------------------ header */}
      <div className="border-line flex h-14 shrink-0 items-center gap-2 border-b pr-2 pl-4 sm:pr-3 sm:pl-5">
        <span
          aria-hidden
          className="size-2.5 shrink-0 rounded-[3px]"
          style={{ backgroundColor: projectColor(project.color) }}
        />
        <p className="text-muted min-w-0 flex-1 truncate text-[13px] font-medium">{project.name}</p>
        <IconButton
          label={t('board:task.copyLink')}
          icon={<Link2 />}
          size="sm"
          onClick={() => void copyLink()}
        />
        {canManage && (
          <IconButton
            label={t('board:task.delete.action')}
            icon={<Trash2 />}
            size="sm"
            variant="danger"
            onClick={() => void deleteTask()}
          />
        )}
        <CloseButton />
      </div>

      <div
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
        onDragEnter={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          dragDepth.current++;
          setDragOver(true);
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) e.preventDefault();
        }}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragOver(false);
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          dragDepth.current = 0;
          setDragOver(false);
          uploads.add(Array.from(e.dataTransfer.files));
        }}
      >
        {dragOver && (
          <div
            aria-hidden
            className="border-brand bg-brand-soft/80 text-brand-ink pointer-events-none sticky top-0 z-20 -mb-24 flex h-24 items-center justify-center gap-2 border-2 border-dashed text-sm font-medium"
          >
            <Paperclip className="size-4" />
            {t('board:attachments.dropHere')}
          </div>
        )}
        <div className="px-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-5">
          {/* ---------------------------------------------- permission note */}
          {!canManage && (
            <p className="bg-subtle text-muted mb-3 flex items-start gap-2 rounded-lg px-3 py-2 text-[13px] leading-5">
              {canStatus ? (
                <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
              ) : (
                <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
              )}
              {canStatus ? t('board:task.access.assignee') : t('board:task.access.readonly')}
            </p>
          )}

          {/* ---------------------------------------------- title */}
          {canManage ? (
            <div>
              <RD.Title asChild>
                <h2 className="sr-only">{task.title}</h2>
              </RD.Title>
              <textarea
                ref={titleRef}
                rows={1}
                value={titleValue}
                aria-label={t('board:task.title')}
                aria-invalid={titleTooLong || undefined}
                onChange={(e) => setTitleDraft(e.target.value.replace(/\n/g, ' '))}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
                className="font-display text-ink hover:bg-subtle focus:bg-subtle -mx-2 block w-[calc(100%+1rem)] resize-none overflow-hidden rounded-md bg-transparent px-2 py-1 text-xl leading-7 font-semibold outline-none focus:ring-2 focus:ring-[var(--brand)]/30"
              />
              {titleTooLong && (
                <p role="alert" className="text-danger-ink mt-1 text-[13px]">
                  {t('errors:fieldSpecific.title.too_long')}
                </p>
              )}
            </div>
          ) : (
            <RD.Title asChild>
              <h2 className="font-display text-ink py-1 text-xl leading-7 font-semibold break-words">
                {task.title}
              </h2>
            </RD.Title>
          )}

          <div className="mt-4 grid gap-x-6 gap-y-5 sm:grid-cols-[minmax(0,1fr)_14.5rem]">
            {/* -------------------------------------------- side meta (first on phones) */}
            <aside
              aria-label={t('board:task.properties')}
              className="grid grid-cols-2 content-start gap-x-3 gap-y-3 sm:order-last sm:grid-cols-1"
            >
              <Field label={t('common:status.label')}>
                {(id) =>
                  canStatus ? (
                    <Select
                      id={id}
                      value={task.status}
                      options={statusOptions}
                      onValueChange={(status) => {
                        if (status !== task.status) save(task, { status }, { onSuccess: saved });
                      }}
                    />
                  ) : (
                    <ReadOnly>
                      <StatusBadge status={task.status} />
                    </ReadOnly>
                  )
                }
              </Field>
              <Field label={t('common:priority.label')}>
                {(id) =>
                  canManage ? (
                    <Select
                      id={id}
                      value={task.priority}
                      options={priorityOptions}
                      onValueChange={(priority) => {
                        if (priority !== task.priority)
                          save(task, { priority }, { onSuccess: saved });
                      }}
                    />
                  ) : (
                    <ReadOnly>
                      <PriorityBadge priority={task.priority} />
                    </ReadOnly>
                  )
                }
              </Field>
              <Field label={t('board:task.assignee')} className="col-span-2 sm:col-span-1">
                {(id) =>
                  canManage ? (
                    <MemberPicker
                      id={id}
                      members={members.data}
                      value={task.assignee}
                      currentUserId={me?.id}
                      onChange={(user) => {
                        if ((user?.id ?? null) === (task.assignee?.id ?? null)) return;
                        save(
                          task,
                          { assignee_id: user?.id ?? null },
                          { assignee: user, onSuccess: saved },
                        );
                      }}
                    />
                  ) : (
                    <ReadOnly>
                      {task.assignee ? (
                        <>
                          <Avatar user={task.assignee} size="sm" />
                          <span className="truncate">{displayName(task.assignee)}</span>
                        </>
                      ) : (
                        <>
                          <UnassignedIcon />
                          <span className="text-muted">{t('common:unassigned')}</span>
                        </>
                      )}
                    </ReadOnly>
                  )
                }
              </Field>
              <Field
                label={t('board:task.deadline')}
                className="col-span-2 sm:col-span-1"
                hint={
                  task.deadline && days !== null && !finished ? (
                    <span
                      className={cn(
                        tone === 'overdue' && 'text-danger-ink font-medium',
                        tone === 'soon' && 'text-warning-ink font-medium',
                      )}
                    >
                      {daysLeftLabel(t, days)}
                    </span>
                  ) : undefined
                }
              >
                {(id) =>
                  canManage ? (
                    <div className="flex items-center gap-1">
                      <DatePicker
                        id={id}
                        value={task.deadline ?? ''}
                        onChange={(value) => {
                          // Ignore partially typed dates; an emptied field clears the deadline.
                          if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
                          if ((value || null) === task.deadline) return;
                          save(task, { deadline: value || null }, { onSuccess: saved });
                        }}
                      />
                      {task.deadline && (
                        <IconButton
                          label={t('board:task.clearDeadline')}
                          icon={<X />}
                          size="sm"
                          onClick={() => save(task, { deadline: null }, { onSuccess: saved })}
                        />
                      )}
                    </div>
                  ) : (
                    <ReadOnly>
                      <CalendarDays aria-hidden className="text-faint size-4 shrink-0" />
                      <span className={cn(!task.deadline && 'text-muted')}>
                        {task.deadline ? formatDate(task.deadline) : t('common:noDeadline')}
                      </span>
                    </ReadOnly>
                  )
                }
              </Field>
              <Field label={t('board:task.startDate')}>
                {(id) =>
                  canManage ? (
                    <div className="flex items-center gap-1">
                      <DatePicker
                        id={id}
                        value={task.start_date ?? ''}
                        max={task.deadline ?? undefined}
                        onChange={(value) => {
                          if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
                          if ((value || null) === task.start_date) return;
                          if (value && task.deadline && value > task.deadline) {
                            toast.error(t('errors:fields.deadline_before_start'));
                            return;
                          }
                          save(task, { start_date: value || null }, { onSuccess: saved });
                        }}
                      />
                      {task.start_date && (
                        <IconButton
                          label={t('board:task.clearStartDate')}
                          icon={<X />}
                          size="sm"
                          className="max-sm:hidden"
                          onClick={() => save(task, { start_date: null }, { onSuccess: saved })}
                        />
                      )}
                    </div>
                  ) : (
                    <ReadOnly>
                      <span className={cn(!task.start_date && 'text-muted')}>
                        {task.start_date ? formatDate(task.start_date) : t('board:task.noStartDate')}
                      </span>
                    </ReadOnly>
                  )
                }
              </Field>
              <Field label={t('board:estimate.label')}>
                {(id) =>
                  canManage ? (
                    <Input
                      id={id}
                      inputMode="decimal"
                      value={
                        estimateDraft ??
                        (task.estimate_hours == null ? '' : formatNumber(task.estimate_hours))
                      }
                      placeholder={t('board:estimate.placeholder')}
                      onFocus={() =>
                        setEstimateDraft(task.estimate_hours == null ? '' : String(task.estimate_hours))
                      }
                      onChange={(e) => setEstimateDraft(e.target.value)}
                      onBlur={commitEstimate}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          setEstimateDraft(null);
                          e.currentTarget.blur();
                        }
                      }}
                      trailing={<span className="text-faint pr-2 text-xs">{t('board:estimate.unit')}</span>}
                    />
                  ) : (
                    <ReadOnly>
                      <Clock aria-hidden className="text-faint size-4 shrink-0" />
                      <span className={cn(task.estimate_hours == null && 'text-muted')}>
                        {task.estimate_hours == null
                          ? t('board:estimate.none')
                          : t('board:estimate.hours', {
                              count: task.estimate_hours,
                              value: formatNumber(task.estimate_hours),
                            })}
                      </span>
                    </ReadOnly>
                  )
                }
              </Field>
              <Field label={t('board:labels.title')} className="col-span-2 sm:col-span-1">
                {(id) => (
                  <LabelField
                    id={id}
                    projectId={project.id}
                    value={task.labels ?? []}
                    canManage={canManage}
                    readOnly={!canManage}
                    onChange={saveLabels}
                  />
                )}
              </Field>
              <dl className="border-line text-muted col-span-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 border-t pt-3 text-[13px] sm:col-span-1">
                <dt>{t('board:task.createdBy')}</dt>
                <dd className="text-ink flex min-w-0 items-center gap-1.5">
                  <Avatar user={task.created_by} size="xs" />
                  <span className="truncate">{displayName(task.created_by)}</span>
                </dd>
                <dt>{t('board:task.createdAt')}</dt>
                <dd className="text-ink">{formatDate(task.created_at)}</dd>
                {task.completed_at && (
                  <>
                    <dt>{t('board:task.completedAt')}</dt>
                    <dd className="text-ink">{formatDate(task.completed_at)}</dd>
                  </>
                )}
              </dl>
            </aside>

            {/* -------------------------------------------- main */}
            <div className="min-w-0">
              <section aria-labelledby="task-desc-heading">
                <div className="mb-1.5 flex min-h-8 items-center justify-between gap-2">
                  <h3 id="task-desc-heading" className="text-ink text-[13px] font-semibold">
                    {t('board:task.description')}
                  </h3>
                  {canManage && <AiDraftButton ai={ai} title={titleValue} />}
                </div>
                {editingDesc ? (
                  <div className="flex flex-col gap-2">
                    <Textarea
                      autoFocus
                      rows={8}
                      value={descDraft}
                      aria-labelledby="task-desc-heading"
                      placeholder={t('board:task.descriptionPlaceholder')}
                      onChange={(e) => setDescDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveDesc();
                      }}
                    />
                    {aiPriority && aiPriority !== task.priority && (
                      <p className="text-muted flex flex-wrap items-center gap-1.5 text-[13px]">
                        {t('board:ai.priorityNote')}
                        <PriorityBadge priority={aiPriority} size="sm" />
                      </p>
                    )}
                    <div className="flex gap-2">
                      <Button variant="primary" size="sm" onClick={saveDesc}>
                        {t('common:save')}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={cancelDesc}>
                        {t('common:cancel')}
                      </Button>
                    </div>
                  </div>
                ) : task.description ? (
                  <div className="group relative">
                    <p className="text-ink text-sm leading-6 break-words whitespace-pre-wrap">
                      {task.description}
                    </p>
                    {canManage && (
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<Pencil />}
                        className="mt-1 -ml-3"
                        onClick={() => setDescDraft(task.description)}
                      >
                        {t('board:task.editDescription')}
                      </Button>
                    )}
                  </div>
                ) : canManage ? (
                  <button
                    type="button"
                    onClick={() => setDescDraft('')}
                    className="border-line-strong text-muted hover:bg-subtle hover:text-ink flex min-h-16 w-full items-center gap-2 rounded-lg border border-dashed px-3 text-left text-sm transition-colors"
                  >
                    <Plus aria-hidden className="size-4" />
                    {t('board:task.addDescription')}
                  </button>
                ) : (
                  <p className="text-faint text-sm">{t('board:task.noDescription')}</p>
                )}
                <div className="mt-3 empty:hidden">
                  <AiDraftPanel
                    ai={ai}
                    applyLabel={t('board:ai.applyToTask')}
                    checklistAsSubtasks={canStatus}
                    onApply={({ description, priority, checklist }) => {
                      setDescDraft(description);
                      setAiPriority(priority);
                      // Kept checklist items become real subtasks right away.
                      checklist.forEach((title) =>
                        addSubtask.mutate(title.slice(0, 200), { onError: toastError }),
                      );
                    }}
                  />
                </div>
              </section>

              <div className="mt-6 flex flex-col gap-6">
                {detail ? (
                  <>
                    <Subtasks task={task} subtasks={detail.subtasks} canEdit={canStatus} />
                    <Attachments
                      task={task}
                      attachments={detail.attachments}
                      uploads={uploads}
                      canManage={canManage}
                      currentUserId={me?.id}
                    />
                  </>
                ) : (
                  <LoadingRegion className="flex flex-col gap-3">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-9 w-full" />
                    <Skeleton className="h-9 w-full" />
                  </LoadingRegion>
                )}
              </div>
            </div>
          </div>

          {/* ---------------------------------------------- comments / history */}
          <Tabs value={tab} onValueChange={setTab} className="mt-8 scroll-mt-4" ref={tabsRef}>
            <TabsList>
              <TabsTrigger value="comments">
                <MessageSquare />
                {t('board:comments.title')}
                <CountBadge count={task.comments_count ?? 0} />
              </TabsTrigger>
              <TabsTrigger value="history">
                <HistoryIcon />
                {t('board:history.title')}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="comments">
              <Comments
                task={task}
                canManage={canManage}
                currentUserId={me?.id}
                onDirtyChange={onCommentDirty}
              />
            </TabsContent>
            <TabsContent value="history">
              <History taskId={task.id} />
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </>
  );
}

function Field({
  label,
  hint,
  className,
  children,
}: {
  label: string;
  hint?: ReactNode;
  className?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-muted text-xs font-medium">
          {label}
        </label>
        {hint && <span className="text-muted truncate text-xs">{hint}</span>}
      </div>
      {children(id)}
    </div>
  );
}

function ReadOnly({ children }: { children: ReactNode }) {
  return <div className="text-ink flex min-h-9 min-w-0 items-center gap-2 text-sm">{children}</div>;
}
