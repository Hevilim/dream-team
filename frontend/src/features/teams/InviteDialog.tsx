import { useQueryClient } from '@tanstack/react-query';
import { Check, Clock, SearchX, UserPlus, UserSearch } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { isApiError } from '@/api/client';
import { toastError } from '@/api/errors';
import { qk } from '@/api/keys';
import { useInviteToTeam } from '@/api/teams';
import type { ID, Invitation, TeamDetail, UserPublic } from '@/api/types';
import { useUserSearch } from '@/api/users';
import { Alert } from '@/components/ui/Alert';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState, ErrorState } from '@/components/ui/EmptyState';
import { SearchInput } from '@/components/ui/SearchInput';
import { LoadingRegion, SkeletonList } from '@/components/ui/Skeleton';
import { useDebouncedValue } from '@/lib/hooks';
import { displayName } from '@/lib/user';
import { useCurrentUser } from '@/stores/auth';

type RowState = 'member' | 'invited';

/** FR-10: find a user (`GET /users?q=`) and invite them to the team. */
export function InviteDialog({
  open,
  onOpenChange,
  team,
  pending,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  team: TeamDetail;
  /** Pending invitations of the team, to mark people who are already invited. */
  pending: Invitation[] | undefined;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const me = useCurrentUser();
  const invite = useInviteToTeam(team.id);
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<ID | null>(null);
  /** Outcome of invitations sent from this dialog (or learnt from a 409). */
  const [local, setLocal] = useState<Record<ID, RowState>>({});

  const term = query.trim();
  const debounced = useDebouncedValue(term, 250);
  const search = useUserSearch(debounced);
  const typing = term.length >= 2 && (term !== debounced || search.isFetching);
  const results = term.length >= 2 && debounced.length >= 2 ? search.data : undefined;

  const stateOf = (user: UserPublic): RowState | undefined => {
    if (team.members.some((m) => m.user.id === user.id)) return 'member';
    if (local[user.id]) return local[user.id];
    if (pending?.some((inv) => inv.invitee.id === user.id)) return 'invited';
    return undefined;
  };

  const send = (user: UserPublic) => {
    setBusyId(user.id);
    invite.mutate(user.id, {
      onSuccess: (invitation) => {
        if (invitation.status === 'accepted') {
          // Demo sandbox: sample teammates join immediately.
          setLocal((prev) => ({ ...prev, [user.id]: 'member' }));
          toast.success(t('teams:invite.joined', { name: displayName(user) }));
          void qc.invalidateQueries({ queryKey: qk.teams.all });
        } else {
          setLocal((prev) => ({ ...prev, [user.id]: 'invited' }));
          toast.success(t('teams:invite.done', { name: displayName(user) }));
        }
      },
      onError: (err) => {
        if (isApiError(err) && err.code === 'already_member') {
          setLocal((prev) => ({ ...prev, [user.id]: 'member' }));
          void qc.invalidateQueries({ queryKey: qk.teams.detail(team.id) });
        } else if (isApiError(err) && err.code === 'already_invited') {
          setLocal((prev) => ({ ...prev, [user.id]: 'invited' }));
          void qc.invalidateQueries({ queryKey: qk.teams.invitations(team.id) });
        }
        toastError(err);
      },
      onSettled: () => setBusyId(null),
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setQuery('');
          setLocal({});
        }
      }}
      title={t('teams:invite.title', { team: team.name })}
      description={t('teams:invite.text')}
      size="lg"
      footer={<Button onClick={() => onOpenChange(false)}>{t('common:done')}</Button>}
    >
      <div className="flex flex-col gap-3">
        {me?.is_demo && <Alert tone="info">{t('teams:invite.demoNote')}</Alert>}
        <SearchInput
          autoFocus
          value={query}
          onChange={setQuery}
          loading={typing}
          placeholder={t('teams:invite.placeholder')}
          aria-label={t('teams:invite.placeholder')}
        />
        <div className="min-h-56" aria-live="polite">
          {term.length < 2 ? (
            <EmptyState
              size="compact"
              icon={<UserSearch />}
              title={t('teams:invite.hint.title')}
              description={t('teams:invite.hint.text')}
            />
          ) : search.isError && !results ? (
            <ErrorState size="compact" error={search.error} onRetry={() => void search.refetch()} />
          ) : !results ? (
            <LoadingRegion>
              <SkeletonList rows={3} />
            </LoadingRegion>
          ) : results.length === 0 ? (
            <EmptyState
              size="compact"
              icon={<SearchX />}
              title={t('teams:invite.empty.title', { query: debounced })}
              description={t('teams:invite.empty.text')}
            />
          ) : (
            <ul className="divide-line flex flex-col divide-y">
              {results.map((user) => {
                const state = stateOf(user);
                return (
                  <li key={user.id} className="flex items-center gap-3 py-2.5">
                    <Avatar user={user} />
                    <div className="min-w-0 flex-1">
                      <p className="text-ink truncate text-sm font-medium">{displayName(user)}</p>
                      <p className="text-muted truncate text-[13px]">@{user.username}</p>
                    </div>
                    {state === 'member' ? (
                      <Badge tone="success" icon={<Check strokeWidth={3} />}>
                        {t('teams:invite.member')}
                      </Badge>
                    ) : state === 'invited' ? (
                      <Badge tone="warning" icon={<Clock />}>
                        {t('teams:invite.invited')}
                      </Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant="soft"
                        leftIcon={<UserPlus />}
                        loading={busyId === user.id}
                        disabled={busyId !== null}
                        onClick={() => send(user)}
                      >
                        {t('teams:invite.send')}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  );
}
