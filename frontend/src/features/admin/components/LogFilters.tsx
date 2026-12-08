import { Check, ChevronDown, UserRound, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAdminLogActions, useAdminUsers } from '@/api/admin';
import { ACTIVITY_ACTIONS, type ID } from '@/api/types';
import { useUser } from '@/api/users';
import { Avatar } from '@/components/ui/Avatar';
import {
  DropdownMenu,
  DropdownMenuCheckItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { controlClass } from '@/components/ui/Input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/Popover';
import { SearchInput } from '@/components/ui/SearchInput';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import { useDebouncedValue } from '@/lib/hooks';
import { displayName } from '@/lib/user';
import { actionLabel, groupActions, groupLabel } from '../actionLabels';

const triggerClass = cn(
  controlClass,
  'inline-flex h-9 items-center justify-between gap-2 px-3 text-left pointer-coarse:h-11',
);

/* ------------------------------------------------------------------ */
/* Action type                                                         */
/* ------------------------------------------------------------------ */

/** Action filter: the server's distinct actions, grouped by prefix, with localised names. */
export function ActionFilter({
  value,
  onChange,
  className,
}: {
  value: string | undefined;
  onChange: (action: string | undefined) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const actions = useAdminLogActions();
  // Until the list arrives (or if it fails) fall back to the contract's list.
  const available: readonly string[] = actions.data ?? ACTIVITY_ACTIONS;
  const all = value && !available.includes(value) ? [...available, value] : available;
  const groups = groupActions(all);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t('admin:logs.filters.action')}
        className={cn(triggerClass, className)}
      >
        <span className={cn('min-w-0 truncate', !value && 'text-muted')}>
          {value ? actionLabel(t, value) : t('admin:logs.filters.anyAction')}
        </span>
        <ChevronDown className="text-faint size-4 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] w-72"
      >
        <DropdownMenuCheckItem checked={!value} onSelect={() => onChange(undefined)}>
          {t('admin:logs.filters.anyAction')}
        </DropdownMenuCheckItem>
        {groups.map(({ group, actions: list }) => (
          <DropdownMenuGroup key={group}>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{groupLabel(t, group)}</DropdownMenuLabel>
            {list.map((action) => (
              <DropdownMenuCheckItem
                key={action}
                checked={value === action}
                onSelect={() => onChange(action)}
              >
                {actionLabel(t, action)}
              </DropdownMenuCheckItem>
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* ------------------------------------------------------------------ */
/* User                                                                */
/* ------------------------------------------------------------------ */

/** Searchable user picker (all accounts, through the admin user list). */
export function UserFilter({
  value,
  onChange,
  className,
}: {
  value: ID | undefined;
  onChange: (userId: ID | undefined) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim(), 250);
  const results = useAdminUsers(open ? { q: q || undefined, page_size: 8 } : { page_size: 8 });
  const selected = useUser(value);

  const selectedName = selected.data ? displayName(selected.data) : undefined;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch('');
      }}
    >
      <div className={cn('relative', className)}>
        <PopoverTrigger
          aria-label={t('admin:logs.filters.user')}
          className={cn(triggerClass, value && 'pr-9')}
        >
          <span className="flex min-w-0 items-center gap-2">
            {value && selected.data ? (
              <Avatar user={selected.data} size="xs" />
            ) : (
              <UserRound className="text-faint size-4 shrink-0" />
            )}
            <span className={cn('min-w-0 truncate', !value && 'text-muted')}>
              {value
                ? (selectedName ?? t('admin:logs.filters.selectedUser'))
                : t('admin:logs.filters.anyUser')}
            </span>
          </span>
          {!value && <ChevronDown className="text-faint size-4 shrink-0" />}
        </PopoverTrigger>
        {value && (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            aria-label={t('admin:logs.filters.clearUser')}
            className="text-faint hover:text-ink absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-md"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      <PopoverContent align="start" className="flex w-80 flex-col">
        <div className="border-line border-b p-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={t('admin:logs.filters.userSearch')}
            aria-label={t('admin:logs.filters.userSearch')}
            autoFocus
          />
        </div>
        <ul className="max-h-72 overflow-y-auto p-1" aria-label={t('admin:logs.filters.user')}>
          {results.isPending ? (
            Array.from({ length: 4 }, (_, i) => (
              <li key={i} className="flex items-center gap-2.5 px-2 py-2">
                <Skeleton className="size-6 rounded-full" />
                <Skeleton className="h-3.5 w-36" />
              </li>
            ))
          ) : results.isError ? (
            <li className="text-muted px-3 py-6 text-center text-sm">{t('common:loadFailed')}</li>
          ) : results.data.items.length === 0 ? (
            <li className="text-muted px-3 py-6 text-center text-sm">
              {t('admin:logs.filters.userNone')}
            </li>
          ) : (
            results.data.items.map((user) => (
              <li key={user.id}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(user.id);
                    setOpen(false);
                    setSearch('');
                  }}
                  className="hover:bg-hover focus-visible:bg-hover flex min-h-10 w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm pointer-coarse:min-h-11"
                >
                  <Avatar user={user} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="text-ink block truncate">{displayName(user)}</span>
                    <span className="text-muted block truncate text-xs">@{user.username}</span>
                  </span>
                  {user.id === value && <Check className="text-brand-ink size-4 shrink-0" />}
                </button>
              </li>
            ))
          )}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
