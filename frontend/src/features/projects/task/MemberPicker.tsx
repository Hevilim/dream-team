import { Check, ChevronDown, Search, UserRound } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectMember, UserPublic } from '@/api/types';
import { Avatar } from '@/components/ui/Avatar';
import { controlClass } from '@/components/ui/Input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/Popover';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import { displayName } from '@/lib/user';
import { UNASSIGNED } from '../lib';

export function UnassignedIcon({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'border-line-strong text-faint inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed',
        className,
      )}
    >
      <UserRound className="size-3.5" />
    </span>
  );
}

export interface MemberListProps {
  members: ProjectMember[] | undefined;
  /** Selected user ids (and `UNASSIGNED`). */
  selected: ReadonlySet<string>;
  onToggle: (key: string, user: UserPublic | null) => void;
  /** Offer the "Unassigned" row. */
  allowUnassigned?: boolean;
  currentUserId?: string;
  label: string;
}

/** Searchable listbox of project members (combobox pattern: focus stays in the search field). */
export function MemberList({
  members,
  selected,
  onToggle,
  allowUnassigned = true,
  currentUserId,
  label,
}: MemberListProps) {
  const { t } = useTranslation();
  const listId = useId();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);

  const rows = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase();
    const people = (members ?? [])
      .map((m) => m.user)
      .filter(
        (u) =>
          !needle ||
          displayName(u).toLocaleLowerCase().includes(needle) ||
          u.username.toLocaleLowerCase().includes(needle),
      )
      // The current user first: "assign to me" is the most common choice.
      .sort((a, b) => Number(b.id === currentUserId) - Number(a.id === currentUserId));
    const list: { key: string; user: UserPublic | null }[] = people.map((u) => ({
      key: u.id,
      user: u,
    }));
    if (allowUnassigned && !needle) list.unshift({ key: UNASSIGNED, user: null });
    return list;
  }, [members, q, allowUnassigned, currentUserId]);

  const activeIndex = Math.min(active, Math.max(0, rows.length - 1));

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!rows.length) return;
      const next = (activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
      setActive(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const row = rows[activeIndex];
      if (row) onToggle(row.key, row.user);
    }
  };

  return (
    <div className="flex max-h-[inherit] min-h-0 flex-col">
      <div className="border-line relative border-b">
        <Search
          aria-hidden
          className="text-faint pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
        />
        <input
          type="text"
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={rows.length ? `${listId}-${activeIndex}` : undefined}
          aria-label={label}
          autoComplete="off"
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder={t('board:members.search')}
          className="text-ink placeholder:text-faint h-10 w-full bg-transparent pr-3 pl-9 text-sm outline-none pointer-coarse:h-12"
        />
      </div>
      <ul id={listId} role="listbox" aria-label={label} className="max-h-64 overflow-y-auto p-1">
        {!members &&
          [0, 1, 2].map((i) => (
            <li key={i} aria-hidden className="flex h-9 items-center gap-2.5 px-2">
              <Skeleton className="size-6 rounded-full" />
              <Skeleton className="h-3 w-32" />
            </li>
          ))}
        {members && rows.length === 0 && (
          <li className="text-muted px-3 py-4 text-center text-[13px]">
            {t('board:members.empty')}
          </li>
        )}
        {rows.map((row, i) => {
          const isSelected = selected.has(row.key);
          return (
            <li
              key={row.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={isSelected}
              onMouseMove={() => setActive(i)}
              // Keep focus in the search field.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onToggle(row.key, row.user)}
              className={cn(
                'text-ink flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1 text-sm select-none pointer-coarse:min-h-11',
                i === activeIndex && 'bg-hover',
              )}
            >
              {row.user ? <Avatar user={row.user} size="sm" /> : <UnassignedIcon />}
              <span className="min-w-0 flex-1 truncate">
                {row.user ? displayName(row.user) : t('common:unassigned')}
                {row.user && row.user.id === currentUserId && (
                  <span className="text-faint ml-1.5 text-xs">{t('board:members.you')}</span>
                )}
              </span>
              {isSelected && <Check aria-hidden className="text-brand-ink size-4 shrink-0" />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export interface MemberPickerProps {
  members: ProjectMember[] | undefined;
  value: UserPublic | null;
  onChange: (user: UserPublic | null) => void;
  currentUserId?: string;
  disabled?: boolean;
  id?: string;
  'aria-describedby'?: string;
  className?: string;
}

/** Single-select assignee field: a button that opens the searchable member list. */
export function MemberPicker({
  members,
  value,
  onChange,
  currentUserId,
  disabled,
  id,
  className,
  ...aria
}: MemberPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const selected = useMemo(() => new Set([value?.id ?? UNASSIGNED]), [value]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          disabled={disabled}
          aria-describedby={aria['aria-describedby']}
          aria-haspopup="listbox"
          className={cn(
            controlClass,
            'inline-flex h-9 items-center gap-2 px-2.5 text-left pointer-coarse:h-11',
            className,
          )}
        >
          {value ? <Avatar user={value} size="xs" /> : <UnassignedIcon className="size-5" />}
          <span className={cn('min-w-0 flex-1 truncate', !value && 'text-muted')}>
            {value ? displayName(value) : t('common:unassigned')}
          </span>
          <ChevronDown aria-hidden className="text-faint size-4 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <MemberList
          members={members}
          selected={selected}
          currentUserId={currentUserId}
          label={t('board:task.assignee')}
          onToggle={(_key, user) => {
            onChange(user);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
