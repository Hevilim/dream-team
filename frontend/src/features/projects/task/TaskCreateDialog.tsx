import { zodResolver } from '@hookform/resolvers/zod';
import { ListPlus, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { isApiError } from '@/api/client';
import { applyFieldErrors, formErrorText } from '@/api/errors';
import { useProjectMembers } from '@/api/projects';
import { useCreateTask } from '@/api/tasks';
import { MAX_INITIAL_SUBTASKS, SUBTASK_TITLE_MAX } from '@/api/taskExtras';
import type { Label, Priority, Project, Task, TaskStatus, UserPublic } from '@/api/types';
import { IconButton } from '@/components/ui/IconButton';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { DatePicker } from '@/components/ui/DatePicker';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { formatDate } from '@/lib/format';
import { useCurrentUser } from '@/stores/auth';
import { AiDraftButton, AiDraftPanel, useAiDraft } from './AiDraft';
import { LabelField } from './labels';
import { MemberPicker } from './MemberPicker';
import { usePriorityOptions, useStatusOptions } from './options';

const schema = z
  .object({
    title: z.string().trim().min(1, 'required').max(200, 'too_long'),
    description: z.string().trim().max(10000, 'too_long'),
    status: z.enum(['not_done', 'in_progress', 'done']),
    priority: z.enum(['low', 'medium', 'high']),
    deadline: z.string(),
    start_date: z.string(),
    estimate: z
      .string()
      .trim()
      .refine((v) => {
        if (!v) return true;
        const n = Number(v.replace(',', '.'));
        return Number.isFinite(n) && n >= 0 && n <= 9999;
      }, 'invalid_value'),
  })
  .refine((v) => !v.start_date || !v.deadline || v.deadline >= v.start_date, {
    path: ['deadline'],
    message: 'deadline_before_start',
  });
type Values = z.infer<typeof schema>;

export interface TaskCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: Project;
  /** Column the dialog was opened from. */
  defaultStatus?: TaskStatus;
  /** Title typed in the quick-add field before "More options". */
  defaultTitle?: string;
  onCreated?: (task: Task) => void;
}

/** Full "new task" form for project managers (FR-15, AC-09). */
export function TaskCreateDialog({
  open,
  onOpenChange,
  project,
  defaultStatus = 'not_done',
  defaultTitle = '',
  onCreated,
}: TaskCreateDialogProps) {
  const { t } = useTranslation();
  const formId = useId();
  const me = useCurrentUser();
  const members = useProjectMembers(open ? project.id : undefined);
  const create = useCreateTask(project.id);
  const ai = useAiDraft(project.id);
  const statusOptions = useStatusOptions();
  const priorityOptions = usePriorityOptions();
  const [assignee, setAssignee] = useState<UserPublic | null>(null);
  const [labels, setLabels] = useState<Label[]>([]);
  const [subtasks, setSubtasks] = useState<string[]>([]);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: defaultTitle,
      description: '',
      status: defaultStatus,
      priority: 'medium',
      deadline: '',
      start_date: '',
      estimate: '',
    },
  });
  const { errors, isDirty } = form.formState;
  const { reset } = form;
  const resetCreate = create.reset;
  const clearAi = ai.clear;

  useEffect(() => {
    if (!open) return;
    reset({
      title: defaultTitle,
      description: '',
      status: defaultStatus,
      priority: 'medium',
      deadline: '',
      start_date: '',
      estimate: '',
    });
    setAssignee(null);
    setLabels([]);
    setSubtasks([]);
    resetCreate();
    clearAi();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on open
  }, [open]);

  const setValue = <K extends keyof Values>(name: K, value: Values[K]) =>
    form.setValue(name, value as never, {
      shouldDirty: true,
      shouldValidate: form.formState.isSubmitted,
    });

  const onSubmit = form.handleSubmit((values) =>
    create.mutate(
      {
        title: values.title,
        description: values.description,
        status: values.status,
        priority: values.priority,
        deadline: values.deadline || null,
        assignee_id: assignee?.id ?? null,
        start_date: values.start_date || null,
        estimate_hours: values.estimate
          ? Math.round(Number(values.estimate.replace(',', '.')) * 10) / 10
          : null,
        ...(labels.length ? { label_ids: labels.map((l) => l.id) } : {}),
        ...(subtasks.length ? { subtasks } : {}),
      },
      {
        onSuccess: (task) => {
          toast.success(t('board:toast.created'));
          onOpenChange(false);
          onCreated?.(task);
        },
        onError: (err) => {
          applyFieldErrors(err, form.setError, {
            known: ['title', 'description', 'status', 'priority', 'deadline', 'start_date', 'estimate'],
            rename: { estimate_hours: 'estimate' },
          });
        },
      },
    ),
  );

  const assigneeError = isApiError(create.error) ? create.error.fields.assignee_id : undefined;
  const formError = assigneeError ? null : formErrorText(create.error);
  const title = form.watch('title');

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('board:create.title')}
      description={t('board:create.text', { project: project.name })}
      size="lg"
      dismissible={!create.isPending && !isDirty}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)} disabled={create.isPending}>
            {t('common:cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={create.isPending}>
            {t('board:create.submit')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && <Alert>{formError}</Alert>}
        <FormField label={t('board:task.title')} name="title" error={errors.title?.message}>
          <Input
            autoFocus
            autoComplete="off"
            maxLength={220}
            placeholder={t('board:create.titlePlaceholder')}
            {...form.register('title')}
          />
        </FormField>
        <FormField
          label={t('board:task.description')}
          name="description"
          error={errors.description?.message}
          labelAction={<AiDraftButton ai={ai} title={title} />}
        >
          <Textarea
            rows={4}
            placeholder={t('board:task.descriptionPlaceholder')}
            {...form.register('description')}
          />
        </FormField>
        <AiDraftPanel
          ai={ai}
          checklistAsSubtasks
          onApply={({ description, priority, checklist }) => {
            setValue('description', description);
            setValue('priority', priority as Priority);
            if (checklist.length)
              setSubtasks((prev) =>
                [...prev, ...checklist.map((c) => c.slice(0, SUBTASK_TITLE_MAX))].slice(
                  0,
                  MAX_INITIAL_SUBTASKS,
                ),
              );
          }}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('common:status.label')} name="status">
            <Select
              value={form.watch('status')}
              onValueChange={(v) => setValue('status', v)}
              options={statusOptions}
            />
          </FormField>
          <FormField label={t('common:priority.label')} name="priority">
            <Select
              value={form.watch('priority')}
              onValueChange={(v) => setValue('priority', v)}
              options={priorityOptions}
            />
          </FormField>
          <FormField label={t('board:task.assignee')} name="assignee_id" error={assigneeError}>
            <MemberPicker
              members={members.data}
              value={assignee}
              onChange={setAssignee}
              currentUserId={me?.id}
            />
          </FormField>
          <FormField
            label={t('board:task.deadline')}
            name="deadline"
            optional
            error={errors.deadline?.message}
            hint={t('board:task.deadlineHint', { date: formatDate(project.deadline) })}
          >
            <DatePicker value={form.watch('deadline')} onChange={(v) => setValue('deadline', v)} />
          </FormField>
          <FormField
            label={t('board:task.startDate')}
            name="start_date"
            optional
            error={errors.start_date?.message}
          >
            <DatePicker
              value={form.watch('start_date')}
              onChange={(v) => setValue('start_date', v)}
            />
          </FormField>
          <FormField
            label={t('board:estimate.label')}
            name="estimate"
            optional
            error={errors.estimate?.message}
          >
            <Input
              inputMode="decimal"
              autoComplete="off"
              placeholder={t('board:estimate.placeholder')}
              trailing={<span className="text-faint pr-2 text-xs">{t('board:estimate.unit')}</span>}
              {...form.register('estimate')}
            />
          </FormField>
        </div>
        <FormField label={t('board:labels.title')} name="label_ids" optional>
          <LabelField projectId={project.id} value={labels} onChange={setLabels} canManage />
        </FormField>
        <InitialSubtasks value={subtasks} onChange={setSubtasks} />
      </form>
    </Dialog>
  );
}

/** "Initial subtasks" editor of the create dialog: Enter adds, × removes. */
function InitialSubtasks({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [draft, setDraft] = useState('');
  const full = value.length >= MAX_INITIAL_SUBTASKS;
  const add = () => {
    const title = draft.trim().slice(0, SUBTASK_TITLE_MAX);
    if (!title || full) return;
    onChange([...value, title]);
    setDraft('');
  };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-ink text-sm font-medium">
        {t('board:subtasks.title')}{' '}
        <span className="text-faint font-normal">{t('common:optional')}</span>
      </label>
      {value.length > 0 && (
        <ol className="flex flex-col">
          {value.map((title, i) => (
            <li
              key={`${i}-${title}`}
              className="border-line flex min-h-9 items-center gap-2 border-b text-sm last:border-b-0"
            >
              <span className="tabular text-faint w-5 shrink-0 text-xs">{i + 1}.</span>
              <span className="text-ink min-w-0 flex-1 break-words">{title}</span>
              <IconButton
                size="sm"
                icon={<X />}
                label={t('board:subtasks.delete', { title })}
                onClick={() => onChange(value.filter((_, j) => j !== i))}
              />
            </li>
          ))}
        </ol>
      )}
      <Input
        id={id}
        value={draft}
        disabled={full}
        autoComplete="off"
        maxLength={SUBTASK_TITLE_MAX}
        leading={<ListPlus aria-hidden />}
        placeholder={t('board:subtasks.placeholder')}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            // Enter adds a subtask instead of submitting the whole form.
            e.preventDefault();
            add();
          }
        }}
        onBlur={add}
      />
      <p className="text-faint text-xs">
        {full ? t('board:subtasks.limit', { count: MAX_INITIAL_SUBTASKS }) : t('board:subtasks.hint')}
      </p>
    </div>
  );
}
