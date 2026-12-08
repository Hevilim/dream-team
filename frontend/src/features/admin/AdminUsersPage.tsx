import {
  KeyRound,
  MoreHorizontal,
  Pencil,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
  DEFAULT_PAGE_SIZE,
  useAdminDeleteUser,
  useAdminResetUserPassword,
  useAdminUpdateUser,
  useAdminUsers,
} from '@/api/admin';
import { ROLES, type Role, type User } from '@/api/types';
import { toast } from '@/components/ui';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, RoleBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Pagination } from '@/components/ui/Pagination';
import { SearchInput } from '@/components/ui/SearchInput';
import { Select } from '@/components/ui/Select';
import { Table, type Column } from '@/components/ui/Table';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { useFormat } from '@/lib/format';
import { displayName } from '@/lib/user';
import { useAuthStore } from '@/stores/auth';
import { AdminQueryError } from './components/AdminQueryError';
import { TypedConfirmDialog } from './components/TypedConfirmDialog';
import {
  ChangeRoleDialog,
  CreateUserDialog,
  EditUserDialog,
  TempPasswordDialog,
} from './components/UserDialogs';
import { oneOf, usePageInRange, useUrlFilters, useUrlSearch } from './urlState';

type ActiveFilter = 'true' | 'false';
type RowDialog = { type: 'edit' | 'role' | 'delete'; user: User } | null;

export default function AdminUsersPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const confirm = useConfirm();
  const me = useAuthStore((s) => s.user);

  const url = useUrlFilters();
  const q = url.get('q') ?? '';
  const role = oneOf<Role>(url.get('role'), ROLES);
  const active = oneOf<ActiveFilter>(url.get('active'), ['true', 'false']);
  const [search, setSearch] = useUrlSearch('q', url.set, q);
  const filtered = Boolean(q || role || active);

  const users = useAdminUsers({
    q: q || undefined,
    role,
    is_active: active === undefined ? undefined : active === 'true',
    page: url.page,
    page_size: DEFAULT_PAGE_SIZE,
  });
  usePageInRange(users.data, url.setPage);
  const update = useAdminUpdateUser();
  const remove = useAdminDeleteUser();
  const resetPassword = useAdminResetUserPassword();

  const [createOpen, setCreateOpen] = useState(false);
  const [dialog, setDialog] = useState<RowDialog>(null);
  const [tempPassword, setTempPassword] = useState<{ user: User; password: string } | null>(null);

  const clearFilters = () => {
    setSearch('');
    url.set({ q: null, role: null, active: null });
  };

  const setActive = async (user: User, next: boolean) => {
    const name = displayName(user);
    const ok = await confirm({
      title: t(next ? 'admin:users.activate.title' : 'admin:users.deactivate.title', { name }),
      description: t(next ? 'admin:users.activate.text' : 'admin:users.deactivate.text'),
      confirmLabel: t(next ? 'admin:users.activate.submit' : 'admin:users.deactivate.submit'),
      tone: next ? 'primary' : 'danger',
      onConfirm: () => update.mutateAsync({ id: user.id, input: { is_active: next } }),
    });
    if (ok)
      toast.success(
        t(next ? 'admin:users.activate.done' : 'admin:users.deactivate.done', { name }),
      );
  };

  const reset = async (user: User) => {
    let password: string | undefined;
    const ok = await confirm({
      title: t('admin:users.reset.title', { name: displayName(user) }),
      description: t('admin:users.reset.text'),
      confirmLabel: t('admin:users.reset.submit'),
      tone: 'primary',
      onConfirm: async () => {
        password = (await resetPassword.mutateAsync(user.id)).temporary_password;
      },
    });
    if (ok && password) setTempPassword({ user, password });
  };

  const columns: Column<User>[] = [
    {
      key: 'user',
      header: t('admin:users.columns.user'),
      mobile: 'title',
      cell: (user) => (
        <div className="flex min-w-0 items-center gap-3">
          <Avatar user={user} size="md" className={cn(!user.is_active && 'opacity-50')} />
          <div className="min-w-0 md:max-w-[26rem]">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className={cn('truncate font-medium', !user.is_active && 'text-muted')}>
                {displayName(user)}
              </span>
              {user.id === me?.id && (
                <Badge tone="brand" size="sm">
                  {t('common:you')}
                </Badge>
              )}
              {user.is_demo && (
                <Badge tone="accent" size="sm">
                  {t('common:demo.badge')}
                </Badge>
              )}
            </div>
            <div className="text-muted truncate text-[13px] font-normal">
              @{user.username} · {user.email}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: t('common:role.label'),
      cell: (user) => <RoleBadge role={user.role} />,
    },
    {
      key: 'status',
      header: t('admin:users.columns.status'),
      cell: (user) =>
        user.is_active ? (
          <Badge tone="success" dot>
            {t('admin:users.status.active')}
          </Badge>
        ) : (
          <Badge tone="neutral" dot>
            {t('admin:users.status.inactive')}
          </Badge>
        ),
    },
    {
      key: 'last_login',
      header: t('admin:users.columns.lastLogin'),
      cell: (user) =>
        user.last_login_at ? (
          <time
            dateTime={user.last_login_at}
            title={f.dateTime(user.last_login_at)}
            className="text-muted whitespace-nowrap"
          >
            {f.relative(user.last_login_at)}
          </time>
        ) : (
          <span className="text-faint">{t('admin:users.neverLoggedIn')}</span>
        ),
    },
    {
      key: 'created',
      header: t('admin:users.columns.created'),
      cell: (user) => (
        <time dateTime={user.created_at} className="text-muted tabular whitespace-nowrap">
          {f.date(user.created_at)}
        </time>
      ),
    },
    {
      key: 'actions',
      // `relative` keeps the absolutely positioned sr-only text inside the table's scroll box.
      header: (
        <span className="relative">
          <span className="sr-only">{t('admin:actionsColumn')}</span>
        </span>
      ),
      align: 'right',
      className: 'w-12',
      mobile: 'actions',
      cell: (user) => (
        <UserMenu
          user={user}
          isSelf={user.id === me?.id}
          onEdit={() => setDialog({ type: 'edit', user })}
          onRole={() => setDialog({ type: 'role', user })}
          onReset={() => void reset(user)}
          onToggleActive={() => void setActive(user, !user.is_active)}
          onDelete={() => setDialog({ type: 'delete', user })}
        />
      ),
    },
  ];

  const deleting = dialog?.type === 'delete' ? dialog.user : null;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={t('admin:users.searchPlaceholder')}
          aria-label={t('admin:users.searchPlaceholder')}
          loading={users.isFetching && search.trim() !== q}
          className="sm:w-80 xl:w-96"
        />
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Select<Role | 'all'>
            value={role ?? 'all'}
            onValueChange={(v) => url.set({ role: v === 'all' ? null : v })}
            aria-label={t('common:role.label')}
            className="sm:w-44"
            options={[
              { value: 'all', label: t('admin:users.filters.anyRole') },
              ...ROLES.map((r) => ({ value: r, label: t(`common:role.${r}`) })),
            ]}
          />
          <Select<ActiveFilter | 'all'>
            value={active ?? 'all'}
            onValueChange={(v) => url.set({ active: v === 'all' ? null : v })}
            aria-label={t('admin:users.columns.status')}
            className="sm:w-44"
            options={[
              { value: 'all', label: t('admin:users.filters.anyStatus') },
              { value: 'true', label: t('admin:users.status.active') },
              { value: 'false', label: t('admin:users.status.inactive') },
            ]}
          />
        </div>
        {filtered && (
          <Button variant="ghost" onClick={clearFilters} className="self-start">
            {t('admin:clearFilters')}
          </Button>
        )}
        <Button
          variant="primary"
          leftIcon={<UserPlus />}
          onClick={() => setCreateOpen(true)}
          className="sm:ml-auto"
        >
          {t('admin:users.create.open')}
        </Button>
      </div>

      {users.isError ? (
        <AdminQueryError error={users.error} onRetry={() => void users.refetch()} />
      ) : (
        <>
          <Table
            label={t('nav:adminTabs.users')}
            columns={columns}
            rows={users.data?.items}
            rowKey={(user) => user.id}
            loading={users.isPending}
            skeletonRows={8}
            className={cn('min-w-0', users.isPlaceholderData && 'opacity-60 transition-opacity')}
            empty={
              <div className="border-line bg-surface rounded-xl border">
                <EmptyState
                  icon={<Users />}
                  title={t(
                    filtered ? 'admin:users.empty.filteredTitle' : 'admin:users.empty.title',
                  )}
                  description={t(
                    filtered ? 'admin:users.empty.filteredText' : 'admin:users.empty.text',
                  )}
                  action={
                    filtered ? (
                      <Button onClick={clearFilters}>{t('admin:clearFilters')}</Button>
                    ) : (
                      <Button
                        variant="primary"
                        leftIcon={<UserPlus />}
                        onClick={() => setCreateOpen(true)}
                      >
                        {t('admin:users.create.open')}
                      </Button>
                    )
                  }
                />
              </div>
            }
          />
          {users.data && (
            <Pagination
              page={users.data.page}
              pageSize={users.data.page_size}
              total={users.data.total}
              onPageChange={url.setPage}
            />
          )}
        </>
      )}

      <CreateUserDialog open={createOpen} onOpenChange={setCreateOpen} />
      <EditUserDialog
        user={dialog?.type === 'edit' ? dialog.user : null}
        onOpenChange={(open) => !open && setDialog(null)}
      />
      <ChangeRoleDialog
        user={dialog?.type === 'role' ? dialog.user : null}
        onOpenChange={(open) => !open && setDialog(null)}
      />
      <TypedConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('admin:users.delete.title', { name: deleting ? displayName(deleting) : '' })}
        expected={deleting?.username ?? ''}
        inputLabel={
          <Trans
            i18nKey="admin:users.delete.typeToConfirm"
            values={{ username: deleting?.username ?? '' }}
            components={{ b: <span className="font-mono font-semibold" /> }}
          />
        }
        confirmLabel={t('admin:users.delete.submit')}
        onConfirm={async () => {
          if (!deleting) return;
          await remove.mutateAsync(deleting.id);
          toast.success(t('admin:users.delete.done', { name: displayName(deleting) }));
        }}
      >
        <p>{t('admin:users.delete.text')}</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>{t('admin:users.delete.transfer')}</li>
          <li>{t('admin:users.delete.sessions')}</li>
          {deleting?.is_demo && <li>{t('admin:users.delete.demo')}</li>}
        </ul>
      </TypedConfirmDialog>
      <TempPasswordDialog result={tempPassword} onClose={() => setTempPassword(null)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */

interface UserMenuProps {
  user: User;
  isSelf: boolean;
  onEdit: () => void;
  onRole: () => void;
  onReset: () => void;
  onToggleActive: () => void;
  onDelete: () => void;
}

/**
 * Row actions. An admin cannot demote, deactivate or delete their own account (the server
 * answers 403): those items stay visible but disabled, with the reason in a tooltip and —
 * for keyboard and touch users, who never see a tooltip on a disabled item — as a note.
 */
function UserMenu({
  user,
  isSelf,
  onEdit,
  onRole,
  onReset,
  onToggleActive,
  onDelete,
}: UserMenuProps) {
  const { t } = useTranslation();

  const locked = (item: ReactNode) =>
    isSelf ? (
      <Tooltip content={t('admin:users.self.tooltip')} side="left">
        <div>{item}</div>
      </Tooltip>
    ) : (
      item
    );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          label={t('admin:users.menu', { name: displayName(user) })}
          icon={<MoreHorizontal />}
          size="sm"
          noTooltip
          onClick={(e) => e.stopPropagation()}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        <DropdownMenuItem icon={<Pencil />} onSelect={onEdit}>
          {t('admin:users.actions.edit')}
        </DropdownMenuItem>
        {locked(
          <DropdownMenuItem icon={<ShieldCheck />} onSelect={onRole} disabled={isSelf}>
            {t('admin:users.actions.role')}
          </DropdownMenuItem>,
        )}
        {locked(
          <DropdownMenuItem icon={<KeyRound />} onSelect={onReset} disabled={isSelf}>
            {t('admin:users.actions.reset')}
          </DropdownMenuItem>,
        )}
        <DropdownMenuSeparator />
        {locked(
          <DropdownMenuItem
            icon={user.is_active ? <UserX /> : <UserCheck />}
            onSelect={onToggleActive}
            disabled={isSelf}
          >
            {t(user.is_active ? 'admin:users.actions.deactivate' : 'admin:users.actions.activate')}
          </DropdownMenuItem>,
        )}
        {locked(
          <DropdownMenuItem icon={<Trash2 />} tone="danger" onSelect={onDelete} disabled={isSelf}>
            {t('admin:users.actions.delete')}
          </DropdownMenuItem>,
        )}
        {isSelf && (
          <p className="text-faint border-line mt-1 border-t px-2 pt-2 pb-1 text-xs leading-4">
            {t('admin:users.self.note')}
          </p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
