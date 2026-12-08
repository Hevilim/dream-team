import { Check, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAssignTeamToProject, useTeams, type Team } from '@/api';
import {
  Alert,
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  SkeletonList,
  toast,
} from '@/components/ui';
import { routes } from '@/app/navigation';
import { cn } from '@/lib/cn';
import { memberErrorText } from './errors';

export interface AssignTeamDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  assigned: Team[];
}

/**
 * Give one of the caller's teams access to the project.
 * Mount it only while open so every opening starts clean.
 */
export function AssignTeamDialog({ open, onOpenChange, projectId, assigned }: AssignTeamDialogProps) {
  const onDone = () => onOpenChange(false);
  const { t } = useTranslation();
  const teams = useTeams();
  const assign = useAssignTeamToProject(projectId);
  const [selected, setSelected] = useState<Team | null>(null);

  const assignedIds = new Set(assigned.map((team) => team.id));
  const available = teams.data?.filter((team) => !assignedIds.has(team.id));

  const submit = () => {
    if (!selected) return;
    assign.mutate(selected.id, {
      onSuccess: () => {
        toast.success(t('members:teams.assign.done', { team: selected.name }));
        onDone();
      },
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('members:teams.assign.title')}
      description={t('members:teams.assign.description')}
      footer={
        <>
          <Button onClick={onDone}>{t('common:cancel')}</Button>
          <Button variant="primary" disabled={!selected} loading={assign.isPending} onClick={submit}>
            {t('members:teams.assign.submit')}
          </Button>
        </>
      }
    >
      <div>
        {teams.isPending ? (
          <SkeletonList rows={3} />
        ) : teams.isError ? (
          <ErrorState size="compact" error={teams.error} onRetry={() => void teams.refetch()} />
        ) : !available || available.length === 0 ? (
          <EmptyState
            size="compact"
            icon={<UsersRound />}
            title={
              teams.data.length === 0
                ? t('members:teams.assign.noTeams')
                : t('members:teams.assign.allAssigned')
            }
            description={t('members:teams.assign.noTeamsText')}
            action={
              <Button asChild>
                <Link to={routes.teams}>{t('members:teams.assign.goToTeams')}</Link>
              </Button>
            }
          />
        ) : (
          <ul role="listbox" aria-label={t('members:teams.assign.title')} className="flex flex-col gap-0.5">
            {available.map((team) => {
              const active = selected?.id === team.id;
              return (
                <li key={team.id} role="option" aria-selected={active}>
                  <button
                    type="button"
                    onClick={() => setSelected(active ? null : team)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors duration-150 pointer-coarse:min-h-12',
                      active ? 'bg-brand-soft' : 'hover:bg-hover',
                    )}
                  >
                    <span
                      aria-hidden
                      className="bg-subtle text-muted flex size-8 shrink-0 items-center justify-center rounded-lg"
                    >
                      <UsersRound className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="text-ink block truncate text-sm font-medium">{team.name}</span>
                      <span className="text-muted block truncate text-xs">
                        {t('common:counts.members', { count: team.member_count })}
                      </span>
                    </span>
                    {active && <Check aria-hidden className="text-brand-ink size-4 shrink-0" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {selected && (
          <p className="text-muted border-line mt-3 border-t pt-3 text-[13px] text-pretty">
            {t('members:teams.assign.effect', { count: selected.member_count })}
          </p>
        )}
        {assign.isError && <Alert className="mt-3">{memberErrorText(assign.error, t)}</Alert>}
      </div>
    </Dialog>
  );
}
