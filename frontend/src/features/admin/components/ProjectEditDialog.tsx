import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { applyFieldErrors, toastError } from '@/api/errors';
import { qk } from '@/api/keys';
import { useUpdateProject } from '@/api/projects';
import type { Project, ProjectStatus } from '@/api/types';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/Button';
import { DatePicker } from '@/components/ui/DatePicker';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { projectEditSchema, type ProjectEditValues } from '../schemas';

const FIELDS = ['name', 'description', 'start_date', 'deadline', 'status'] as const;

/**
 * Admin edit of any project (the normal `PATCH /projects/{id}`; an admin passes every check).
 * Mount it with `key={project.id}` — the form takes its initial values from the project once.
 */
export function ProjectEditDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const update = useUpdateProject(project.id);
  const form = useForm<ProjectEditValues>({
    resolver: zodResolver(projectEditSchema),
    mode: 'onTouched',
    defaultValues: {
      name: project.name,
      description: project.description,
      start_date: project.start_date,
      deadline: project.deadline,
      status: project.status,
    },
  });
  const { errors, isDirty } = form.formState;

  const onSubmit = form.handleSubmit((values) =>
    update.mutate(values, {
      onSuccess: () => {
        void qc.invalidateQueries({ queryKey: qk.admin.projectsAll });
        void qc.invalidateQueries({ queryKey: qk.admin.stats });
        toast.success(t('admin:projects.edit.done'));
        onClose();
      },
      onError: (err) => {
        if (!applyFieldErrors(err, form.setError, { known: FIELDS })) toastError(err);
      },
    }),
  );

  return (
    <Dialog
      open
      onOpenChange={(next) => !next && !update.isPending && onClose()}
      title={t('admin:projects.edit.title')}
      description={t('admin:projects.edit.text', { owner: `@${project.owner.username}` })}
      size="lg"
      dismissible={!update.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={update.isPending}>
            {t('common:cancel')}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="admin-project-edit"
            loading={update.isPending}
            disabled={!isDirty}
          >
            {t('common:saveChanges')}
          </Button>
        </>
      }
    >
      <form id="admin-project-edit" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <FormField label={t('admin:projects.fields.name')} name="name" error={errors.name?.message}>
          <Input autoComplete="off" {...form.register('name')} />
        </FormField>
        <FormField
          label={t('admin:projects.fields.description')}
          name="description"
          optional
          error={errors.description?.message}
        >
          <Textarea rows={3} {...form.register('description')} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label={t('admin:projects.fields.startDate')}
            name="start_date"
            error={errors.start_date?.message}
          >
            <Controller
              control={form.control}
              name="start_date"
              render={({ field }) => (
                <DatePicker value={field.value} onChange={field.onChange} onBlur={field.onBlur} />
              )}
            />
          </FormField>
          <FormField
            label={t('admin:projects.fields.deadline')}
            name="deadline"
            error={errors.deadline?.message}
          >
            <Controller
              control={form.control}
              name="deadline"
              render={({ field }) => (
                <DatePicker
                  value={field.value}
                  onChange={(value) => {
                    field.onChange(value);
                    void form.trigger('deadline');
                  }}
                  onBlur={field.onBlur}
                />
              )}
            />
          </FormField>
        </div>
        <FormField
          label={t('common:status.label')}
          name="status"
          error={errors.status?.message}
          hint={t('admin:projects.edit.statusHint')}
        >
          <Controller
            control={form.control}
            name="status"
            render={({ field }) => (
              <Select<ProjectStatus>
                value={field.value}
                onValueChange={field.onChange}
                options={[
                  { value: 'active', label: t('admin:projects.status.active') },
                  { value: 'archived', label: t('admin:projects.status.archived') },
                ]}
              />
            )}
          />
        </FormField>
      </form>
    </Dialog>
  );
}
