import { zodResolver } from '@hookform/resolvers/zod';
import { addDays } from 'date-fns';
import { useEffect, useId } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { applyFieldErrors, formErrorText } from '@/api/errors';
import { useCreateProject, useUpdateProject } from '@/api/projects';
import type { Project } from '@/api/types';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { DatePicker } from '@/components/ui/DatePicker';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { toISODate } from '@/lib/format';
import { PROJECT_COLORS } from '../lib';
import { ColorPicker } from './ColorPicker';
import { projectColor } from '@/lib/projectColor';

const schema = z
  .object({
    name: z.string().trim().min(1, 'required').min(2, 'too_short').max(120, 'too_long'),
    description: z.string().trim().max(2000, 'too_long'),
    start_date: z.string().min(1, 'required'),
    deadline: z.string().min(1, 'required'),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'invalid_format'),
  })
  .refine((v) => !v.start_date || !v.deadline || v.deadline >= v.start_date, {
    path: ['deadline'],
    message: 'deadline_before_start',
  });
type Values = z.infer<typeof schema>;
const FIELDS = ['name', 'description', 'start_date', 'deadline', 'color'] as const;

function defaults(project?: Project): Values {
  if (project) {
    return {
      name: project.name,
      description: project.description,
      start_date: project.start_date,
      deadline: project.deadline,
      color: projectColor(project.color),
    };
  }
  const today = new Date();
  return {
    name: '',
    description: '',
    start_date: toISODate(today),
    deadline: toISODate(addDays(today, 30)),
    color: PROJECT_COLORS[0],
  };
}

export interface ProjectFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Edit this project; omit to create a new one. */
  project?: Project;
  /** Called with the created project (create mode only). */
  onCreated?: (project: Project) => void;
}

/** Create / edit project form (FR-09, AC-07): client validation mirrors the contract. */
export function ProjectFormDialog({
  open,
  onOpenChange,
  project,
  onCreated,
}: ProjectFormDialogProps) {
  const { t } = useTranslation();
  const formId = useId();
  const create = useCreateProject();
  const update = useUpdateProject(project?.id ?? '');
  const mutation = project ? update : create;

  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults(project) });
  const { errors, isDirty } = form.formState;
  const { reset } = form;
  const resetMutation = mutation.reset;

  // Fresh values every time the dialog opens (and never while the user is typing).
  useEffect(() => {
    if (!open) return;
    reset(defaults(project));
    resetMutation();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on open
  }, [open]);

  const onSubmit = form.handleSubmit((values) => {
    const onError = (err: unknown) => {
      applyFieldErrors(err, form.setError, { known: FIELDS });
    };
    if (project) {
      update.mutate(values, {
        onSuccess: () => {
          toast.success(t('projects:toast.updated'));
          onOpenChange(false);
        },
        onError,
      });
    } else {
      create.mutate(values, {
        onSuccess: (created) => {
          toast.success(t('projects:toast.created', { name: created.name }));
          onOpenChange(false);
          onCreated?.(created);
        },
        onError,
      });
    }
  });

  const formError = formErrorText(mutation.error);
  const startDate = form.watch('start_date');
  const setValue = (name: (typeof FIELDS)[number], value: string) =>
    form.setValue(name, value, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={project ? t('projects:form.editTitle') : t('projects:form.createTitle')}
      description={project ? undefined : t('projects:form.createText')}
      size="lg"
      dismissible={!mutation.isPending && !isDirty}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
            {t('common:cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={mutation.isPending}>
            {project ? t('common:saveChanges') : t('projects:form.submitCreate')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && <Alert>{formError}</Alert>}
        <FormField label={t('projects:form.name')} name="name" error={errors.name?.message}>
          <Input
            autoFocus={!project}
            autoComplete="off"
            maxLength={140}
            placeholder={t('projects:form.namePlaceholder')}
            {...form.register('name')}
          />
        </FormField>
        <FormField
          label={t('projects:form.description')}
          name="description"
          optional
          error={errors.description?.message}
        >
          <Textarea
            rows={3}
            placeholder={t('projects:form.descriptionPlaceholder')}
            {...form.register('description')}
          />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label={t('projects:form.startDate')}
            name="start_date"
            error={errors.start_date?.message}
          >
            <DatePicker
              value={startDate}
              onChange={(v) => {
                setValue('start_date', v);
                if (form.formState.isSubmitted) void form.trigger('deadline');
              }}
            />
          </FormField>
          <FormField
            label={t('projects:form.deadline')}
            name="deadline"
            error={errors.deadline?.message}
          >
            <DatePicker
              value={form.watch('deadline')}
              min={startDate || undefined}
              onChange={(v) => setValue('deadline', v)}
            />
          </FormField>
        </div>
        <FormField label={t('projects:form.color')} name="color" error={errors.color?.message}>
          <ColorPicker value={form.watch('color')} onChange={(v) => setValue('color', v)} />
        </FormField>
      </form>
    </Dialog>
  );
}
