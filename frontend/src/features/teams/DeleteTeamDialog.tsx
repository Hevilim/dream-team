import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { toastError } from '@/api/errors';
import { useDeleteTeam } from '@/api/teams';
import type { Team } from '@/api/types';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase();

/** Deleting a team needs its name typed in — it also removes project access for its members. */
export function DeleteTeamDialog({
  open,
  onOpenChange,
  team,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  team: Team;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const remove = useDeleteTeam();
  const [typed, setTyped] = useState('');
  const matches = norm(typed) === norm(team.name);

  const close = (next: boolean) => {
    if (remove.isPending) return;
    onOpenChange(next);
    if (!next) setTyped('');
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!matches) return;
    remove.mutate(team.id, {
      onSuccess: () => {
        toast.success(t('teams:delete.done', { name: team.name }));
        onOpenChange(false);
        onDeleted();
      },
      onError: toastError,
    });
  };

  const formId = 'delete-team-form';
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={t('teams:delete.title', { name: team.name })}
      dismissible={!remove.isPending}
      footer={
        <>
          <Button onClick={() => close(false)} disabled={remove.isPending}>
            {t('common:cancel')}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="danger"
            disabled={!matches}
            loading={remove.isPending}
          >
            {t('teams:delete.confirm')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
        <Alert tone="warning">{t('teams:delete.text')}</Alert>
        <FormField
          label={
            <Trans
              i18nKey="teams:delete.typeLabel"
              values={{ name: team.name }}
              components={{ b: <strong className="font-semibold break-words" /> }}
            />
          }
        >
          <Input
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </FormField>
      </form>
    </Dialog>
  );
}
