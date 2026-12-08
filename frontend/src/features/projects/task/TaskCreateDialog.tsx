import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { isApiError } from '@/api/client';
import { applyFieldErrors, formErrorText } from '@/api/errors';
import { useProjectMembers } from '@/api/projects';
import { useCreateTask } from '@/api/tasks';
import type { Priority, Project, Task, TaskStatus, UserPublic } from '@/api/types';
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
import { MemberPicker } from './MemberPicker';
import { usePriorityOptions, useStatusOptions } from './options';

const schema = z.object({
  title: z.string().trim().min(1, 'required').max(200, 'too_long'),
  description: z.string().trim().max(10000, 'too_long'),
  status: z.enum(['not_done', 'in_progress', 'done']),
  priority: z.enum(['low', 'medium', 'high']),
  deadline: z.string(),
});
type Values = z.infer<typeof schema>;

export interface TaskCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: Project;
  /** Column the dialog was opened from. */
  defaultStatus?: TaskStatus;
  onCreated?: (task: Task) => void;
}

/** Full "new task" form for project managers (FR-15, AC-09). */
export function TaskCreateDialog({
  open,
  onOpenChange,
  project,
  defaultStatus = 'not_done',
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

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: '',
      description: '',
      status: defaultStatus,
      priority: 'medium',
      deadline: '',
    },
  });
  const { errors, isDirty } = form.formState;
  const { reset } = form;
  const resetCreate = create.reset;
  const clearAi = ai.clear;

  useEffect(() => {
    if (!open) return;
    reset({ title: '', description: '', status: defaultStatus, priority: 'medium', deadline: '' });
    setAssignee(null);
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
      },
      {
        onSuccess: (task) => {
          toast.success(t('board:toast.created'));
          onOpenChange(false);
          onCreated?.(task);
        },
        onError: (err) => {
          applyFieldErrors(err, form.setError, {
            known: ['title', 'description', 'status', 'priority', 'deadline'],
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
          onApply={({ description, priority }) => {
            setValue('description', description);
            setValue('priority', priority as Priority);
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
        </div>
      </form>
    </Dialog>
  );
}
