import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { applyFieldErrors, toastError } from '@/api/errors';
import { useCreateTeam, useUpdateTeam } from '@/api/teams';
import type { Team, TeamDetail } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';

const schema = z.object({
  name: z.string().trim().min(1, 'required').min(2, 'too_short').max(80, 'too_long'),
  description: z.string().trim().max(2000, 'too_long'),
});
type Values = z.infer<typeof schema>;

/** Create a team, or edit one when `team` is passed. */
export function TeamFormDialog({
  open,
  onOpenChange,
  team,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  team?: Team;
  onCreated?: (team: TeamDetail) => void;
}) {
  const { t } = useTranslation();
  const create = useCreateTeam();
  const update = useUpdateTeam(team?.id ?? '');
  const pending = create.isPending || update.isPending;

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: team?.name ?? '', description: team?.description ?? '' },
  });
  const { errors } = form.formState;

  useEffect(() => {
    if (open) form.reset({ name: team?.name ?? '', description: team?.description ?? '' });
  }, [open, team?.name, team?.description, form]);

  const onError = (err: unknown) => {
    if (!applyFieldErrors(err, form.setError, { known: ['name', 'description'] })) toastError(err);
  };

  const onSubmit = form.handleSubmit((values) => {
    if (team) {
      update.mutate(values, {
        onSuccess: () => {
          toast.success(t('teams:form.updated'));
          onOpenChange(false);
        },
        onError,
      });
    } else {
      create.mutate(values, {
        onSuccess: (created) => {
          toast.success(t('teams:form.created', { name: created.name }));
          onOpenChange(false);
          onCreated?.(created);
        },
        onError,
      });
    }
  });

  const formId = 'team-form';
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !pending && onOpenChange(next)}
      title={team ? t('teams:form.editTitle') : t('teams:form.createTitle')}
      description={team ? undefined : t('teams:form.createText')}
      dismissible={!pending}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)} disabled={pending}>
            {t('common:cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={pending}>
            {team ? t('common:saveChanges') : t('teams:form.createSubmit')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <FormField label={t('teams:form.name')} name="name" error={errors.name?.message}>
          <Input
            autoFocus
            autoComplete="off"
            maxLength={80}
            placeholder={t('teams:form.namePlaceholder')}
            {...form.register('name')}
          />
        </FormField>
        <FormField
          label={t('teams:form.description')}
          name="description"
          optional
          error={errors.description?.message}
          hint={t('teams:form.descriptionHint')}
        >
          <Textarea rows={3} maxLength={2000} {...form.register('description')} />
        </FormField>
      </form>
    </Dialog>
  );
}
