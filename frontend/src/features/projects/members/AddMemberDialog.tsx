import { Check, SearchX, UserRoundSearch } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useAddProjectMember,
  useUserSearch,
  type ProjectMember,
  type ScopedRole,
  type UserPublic,
} from '@/api';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  SearchInput,
  Segmented,
  SkeletonList,
  toast,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { useDebouncedValue } from '@/lib/hooks';
import { displayName } from '@/lib/user';
import { useCurrentUser } from '@/stores/auth';
import { memberErrorText } from './errors';

export interface AddMemberDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  members: ProjectMember[];
}

/**
 * Managers add a user to the project directly: debounced `/users?q=` search → pick → role.
 * Mount it only while open (`{open && <AddMemberDialog … />}`) so every opening starts clean.
 */
export function AddMemberDialog({ open, onOpenChange, projectId, members }: AddMemberDialogProps) {
  const onDone = () => onOpenChange(false);
  const { t } = useTranslation();
  const me = useCurrentUser();
  const add = useAddProjectMember(projectId);
  const [term, setTerm] = useState('');
  const [selected, setSelected] = useState<UserPublic | null>(null);
  const [role, setRole] = useState<ScopedRole>('member');
  const debounced = useDebouncedValue(term, 250);
  const search = useUserSearch(debounced);
  const query = debounced.trim();
  const typing = term.trim() !== query;

  const byId = useMemo(() => new Map(members.map((m) => [m.user.id, m])), [members]);

  const submit = () => {
    if (!selected) return;
    add.mutate(
      { userId: selected.id, role },
      {
        onSuccess: () => {
          toast.success(t('members:add.done', { name: displayName(selected) }));
          onDone();
        },
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('members:add.title')}
      description={t('members:add.description')}
      footer={
        <>
          <Button onClick={onDone}>{t('common:cancel')}</Button>
          <Button variant="primary" disabled={!selected} loading={add.isPending} onClick={submit}>
            {selected
              ? t('members:add.submitNamed', { name: displayName(selected) })
              : t('members:add.submit')}
          </Button>
        </>
      }
    >
      <div>
        <SearchInput
          autoFocus
          value={term}
          onChange={(value) => {
            setTerm(value);
            add.reset();
          }}
          loading={query.length >= 2 && (search.isFetching || typing)}
          placeholder={t('members:add.searchPlaceholder')}
          aria-label={t('members:add.searchPlaceholder')}
        />

        <div className="mt-3 min-h-56">
          {query.length < 2 ? (
            <EmptyState
              size="compact"
              icon={<UserRoundSearch />}
              title={t('members:add.hintTitle')}
              description={me?.is_demo ? t('members:add.hintDemo') : t('members:add.hint')}
            />
          ) : search.isError ? (
            <ErrorState size="compact" error={search.error} onRetry={() => void search.refetch()} />
          ) : !search.data ? (
            <SkeletonList rows={3} />
          ) : search.data.length === 0 ? (
            <EmptyState
              size="compact"
              icon={<SearchX />}
              title={t('members:add.noResults', { query })}
              description={me?.is_demo ? t('members:add.hintDemo') : t('members:add.noResultsText')}
            />
          ) : (
            <ul role="listbox" aria-label={t('members:add.results')} className="flex flex-col gap-0.5">
              {search.data.map((user) => {
                const existing = byId.get(user.id);
                const direct = existing?.source === 'direct';
                const active = selected?.id === user.id;
                return (
                  <li key={user.id} role="option" aria-selected={active} aria-disabled={direct}>
                    <button
                      type="button"
                      disabled={direct}
                      onClick={() => setSelected(active ? null : user)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors duration-150 pointer-coarse:min-h-12',
                        active ? 'bg-brand-soft' : 'hover:bg-hover',
                        direct && 'cursor-not-allowed opacity-60 hover:bg-transparent',
                      )}
                    >
                      <Avatar user={user} />
                      <span className="min-w-0 flex-1">
                        <span className="text-ink block truncate text-sm font-medium">
                          {displayName(user)}
                        </span>
                        <span className="text-muted block truncate text-xs">@{user.username}</span>
                      </span>
                      {direct ? (
                        <Badge size="sm">{t('members:add.alreadyMember')}</Badge>
                      ) : existing?.team ? (
                        <Badge size="sm" tone="info">
                          {t('members:add.viaTeam', { team: existing.team.name })}
                        </Badge>
                      ) : null}
                      {active && <Check aria-hidden className="text-brand-ink size-4 shrink-0" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {selected && (
          <div className="border-line mt-3 flex flex-col gap-2.5 border-t pt-4">
            <div className="min-w-0">
              <p className="text-ink text-[13px] font-medium">{t('members:add.roleLabel')}</p>
              <p className="text-muted text-xs text-pretty">
                {role === 'manager' ? t('members:add.roleManagerHint') : t('members:add.roleMemberHint')}
              </p>
            </div>
            <Segmented<ScopedRole>
              className="shrink-0 [&>button]:whitespace-nowrap"
              label={t('members:add.roleLabel')}
              value={role}
              onValueChange={setRole}
              options={[
                { value: 'member', label: t('common:role.member') },
                { value: 'manager', label: t('common:role.manager') },
              ]}
            />
          </div>
        )}
        {add.isError && <Alert className="mt-3">{memberErrorText(add.error, t)}</Alert>}
      </div>
    </Dialog>
  );
}
