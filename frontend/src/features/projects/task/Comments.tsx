import { MessageSquare, MoreHorizontal, Pencil, Send, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { toastError } from '@/api/errors';
import { useProjectMembers } from '@/api/projects';
import {
  COMMENT_MAX,
  MAX_MENTIONS,
  useAddComment,
  useDeleteComment,
  useEditComment,
  useTaskComments,
  type TaskComment,
} from '@/api/taskExtras';
import type { Task, UserPublic } from '@/api/types';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { ErrorState } from '@/components/ui/EmptyState';
import { Kbd } from '@/components/ui/Kbd';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import { formatDateTime, formatRelative, useFormat } from '@/lib/format';
import { isMac } from '@/lib/hooks';
import { displayName } from '@/lib/user';
import { linkify } from '../collab/text';

const MENTION_TOKEN = /@([\p{L}\p{N}_.-]+)/gu;
/** `@query` right before the caret (start of text or after whitespace). */
const MENTION_AT_CARET = /(^|\s)@([\p{L}\p{N}_.-]{0,40})$/u;

/** Body with @mentions emphasised and http(s) links clickable; never renders markup. */
export function CommentBody({ body, mentions }: { body: string; mentions: UserPublic[] }) {
  const known = new Map(mentions.map((u) => [u.username.toLocaleLowerCase(), u]));
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const m of body.matchAll(MENTION_TOKEN)) {
    const user = known.get((m[1] ?? '').toLocaleLowerCase());
    const start = m.index;
    if (!user || (start > 0 && !/\s/.test(body[start - 1] ?? ''))) continue;
    if (start > last) out.push(<Fragment key={key++}>{linkify(body.slice(last, start))}</Fragment>);
    out.push(
      <span key={key++} title={displayName(user)} className="bg-brand-soft text-brand-ink rounded px-0.5 font-medium">
        @{user.username}
      </span>,
    );
    last = start + m[0].length;
  }
  if (last < body.length) out.push(<Fragment key={key}>{linkify(body.slice(last))}</Fragment>);
  return <>{out}</>;
}

/** Members whose `@username` occurs in the text (as a whole token). */
function mentionIds(text: string, members: UserPublic[]): string[] {
  const names = new Set<string>();
  for (const m of text.matchAll(MENTION_TOKEN)) {
    const start = m.index;
    if (start > 0 && !/\s/.test(text[start - 1] ?? '')) continue;
    names.add((m[1] ?? '').toLocaleLowerCase());
  }
  return members
    .filter((u) => names.has(u.username.toLocaleLowerCase()))
    .map((u) => u.id)
    .slice(0, MAX_MENTIONS);
}

export interface CommentsProps {
  task: Pick<Task, 'id' | 'project_id'>;
  canManage: boolean;
  currentUserId?: string;
  onDirtyChange: (dirty: boolean) => void;
}

export function Comments({ task, canManage, currentUserId, onDirtyChange }: CommentsProps) {
  const { t } = useTranslation();
  const query = useTaskComments(task.id);
  const members = useProjectMembers(task.project_id);
  const people = useMemo(() => (members.data ?? []).map((m) => m.user), [members.data]);

  return (
    <div className="flex flex-col gap-4">
      {query.isPending ? (
        <LoadingRegion className="flex flex-col gap-4">
          {[0, 1].map((i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="size-8 rounded-full" />
              <div className="flex-1">
                <Skeleton className="h-3 w-32" />
                <Skeleton className="mt-2 h-4 w-4/5" />
              </div>
            </div>
          ))}
        </LoadingRegion>
      ) : query.isError ? (
        <ErrorState size="compact" error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.length === 0 ? (
        <p className="text-muted flex items-center gap-2 text-sm">
          <MessageSquare aria-hidden className="text-faint size-4" />
          {t('board:comments.empty')}
        </p>
      ) : (
        <ol className="flex flex-col gap-4" aria-label={t('board:comments.title')}>
          {query.data.map((c) => (
            <CommentItem
              key={c.id}
              task={task}
              comment={c}
              own={c.author.id === currentUserId}
              canDelete={canManage || c.author.id === currentUserId}
            />
          ))}
        </ol>
      )}
      <Composer task={task} people={people} currentUserId={currentUserId} onDirtyChange={onDirtyChange} />
    </div>
  );
}

function CommentItem({
  task,
  comment,
  own,
  canDelete,
}: {
  task: Pick<Task, 'id' | 'project_id'>;
  comment: TaskComment;
  own: boolean;
  canDelete: boolean;
}) {
  const { t } = useTranslation();
  useFormat();
  const confirm = useConfirm();
  const edit = useEditComment(task);
  const remove = useDeleteComment(task);
  const [draft, setDraft] = useState<string | null>(null);
  const tooLong = (draft?.trim().length ?? 0) > COMMENT_MAX;

  const save = () => {
    if (draft === null) return;
    const body = draft.trim();
    if (!body || tooLong) return;
    if (body !== comment.body)
      edit.mutate(
        { id: comment.id, body },
        { onSuccess: () => toast.success(t('board:comments.saved')), onError: toastError },
      );
    setDraft(null);
  };

  const del = async () => {
    const ok = await confirm({
      title: t('board:comments.delete.title'),
      description: t('board:comments.delete.text'),
      confirmLabel: t('board:comments.delete.confirm'),
      onConfirm: () => remove.mutateAsync(comment.id),
    });
    if (ok) toast.success(t('board:comments.deleted'));
  };

  return (
    <li className="group flex gap-3" data-comment-id={comment.id}>
      <Avatar user={comment.author} size="sm" className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex min-h-6 flex-wrap items-baseline gap-x-2">
          <span className="text-ink text-[13px] font-semibold">{displayName(comment.author)}</span>
          <time
            dateTime={comment.created_at}
            title={formatDateTime(comment.created_at)}
            className="text-faint text-xs"
          >
            {formatRelative(comment.created_at)}
          </time>
          {comment.edited_at && (
            <span className="text-faint text-xs" title={formatDateTime(comment.edited_at)}>
              {t('board:comments.edited')}
            </span>
          )}
          {(own || canDelete) && draft === null && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={t('board:comments.actions')}
                  className="text-faint hover:bg-hover hover:text-ink data-[state=open]:bg-hover ml-auto flex size-7 items-center justify-center rounded-md pointer-coarse:size-9 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100 pointer-fine:data-[state=open]:opacity-100"
                >
                  <MoreHorizontal aria-hidden className="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {own && (
                  <DropdownMenuItem icon={<Pencil />} onSelect={() => setDraft(comment.body)}>
                    {t('board:comments.edit')}
                  </DropdownMenuItem>
                )}
                {canDelete && (
                  <DropdownMenuItem tone="danger" icon={<Trash2 />} onSelect={() => void del()}>
                    {t('board:comments.delete.action')}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        {draft !== null ? (
          <div className="mt-1 flex flex-col gap-2">
            <textarea
              autoFocus
              rows={3}
              value={draft}
              aria-label={t('board:comments.editLabel')}
              aria-invalid={tooLong || undefined}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  save();
                }
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setDraft(null);
                }
              }}
              className="border-line-strong bg-surface text-ink focus:border-brand focus:ring-halo w-full resize-y rounded-md border px-3 py-2 text-sm outline-none focus:ring-3"
            />
            {tooLong && (
              <p role="alert" className="text-danger-ink text-xs">
                {t('board:comments.tooLong', { max: COMMENT_MAX })}
              </p>
            )}
            <div className="flex gap-2">
              <Button size="sm" variant="primary" onClick={save} disabled={!draft.trim() || tooLong}>
                {t('common:save')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                {t('common:cancel')}
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-ink mt-0.5 text-sm leading-6 break-words whitespace-pre-wrap [&_a]:underline [&_a]:underline-offset-2">
            <CommentBody body={comment.body} mentions={comment.mentions} />
          </p>
        )}
      </div>
    </li>
  );
}

function Composer({
  task,
  people,
  currentUserId,
  onDirtyChange,
}: {
  task: Pick<Task, 'id' | 'project_id'>;
  people: UserPublic[];
  currentUserId?: string;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { t } = useTranslation();
  const add = useAddComment(task);
  const listId = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState('');
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const tooLong = text.trim().length > COMMENT_MAX;

  useEffect(() => onDirtyChange(text.trim().length > 0), [text, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const suggestions = useMemo(() => {
    if (query === null) return [];
    const q = query.toLocaleLowerCase();
    return people
      .filter((u) => u.id !== currentUserId)
      .filter(
        (u) =>
          !q ||
          u.username.toLocaleLowerCase().includes(q) ||
          displayName(u).toLocaleLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [people, query, currentUserId]);
  const open = query !== null && suggestions.length > 0;
  const activeIndex = Math.min(active, Math.max(0, suggestions.length - 1));

  const syncQuery = (value: string, caret: number) => {
    const m = MENTION_AT_CARET.exec(value.slice(0, caret));
    setQuery(m ? (m[2] ?? '') : null);
    setActive(0);
  };

  const pick = (user: UserPublic) => {
    const el = ref.current;
    if (!el) return;
    const caret = el.selectionStart;
    const before = text.slice(0, caret).replace(MENTION_AT_CARET, (_m, lead: string) => `${lead}@${user.username} `);
    const next = before + text.slice(caret);
    setText(next);
    setQuery(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(before.length, before.length);
    });
  };

  const send = () => {
    const body = text.trim();
    if (!body || tooLong || add.isPending) return;
    add.mutate(
      { body, mention_ids: mentionIds(body, people) },
      {
        onSuccess: () => {
          setText('');
          setQuery(null);
        },
        onError: toastError,
      },
    );
  };

  return (
    <div className="relative">
      <div className="border-line-strong bg-surface focus-within:border-brand focus-within:ring-halo rounded-lg border shadow-xs focus-within:ring-3">
        <textarea
          ref={ref}
          rows={2}
          value={text}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open ? `${listId}-${activeIndex}` : undefined}
          aria-label={t('board:comments.composerLabel')}
          aria-invalid={tooLong || undefined}
          placeholder={t('board:comments.placeholder')}
          onChange={(e) => {
            setText(e.target.value);
            syncQuery(e.target.value, e.target.selectionStart);
          }}
          onSelect={(e) => syncQuery(e.currentTarget.value, e.currentTarget.selectionStart)}
          onBlur={() => window.setTimeout(() => setQuery(null), 120)}
          onKeyDown={(e) => {
            if (open) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const n = suggestions.length;
                setActive((activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + n) % n);
                return;
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                const user = suggestions[activeIndex];
                if (user) {
                  e.preventDefault();
                  pick(user);
                  return;
                }
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setQuery(null);
                return;
              }
            }
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              send();
            }
          }}
          className="text-ink placeholder:text-faint block max-h-60 min-h-16 w-full resize-y rounded-lg bg-transparent px-3 pt-2.5 text-sm leading-6 outline-none"
        />
        <div className="flex items-center justify-between gap-2 px-2 pb-2">
          <span className={cn('px-1 text-xs', tooLong ? 'text-danger-ink' : 'text-faint')}>
            {tooLong ? (
              t('board:comments.tooLong', { max: COMMENT_MAX })
            ) : (
              <span className="max-sm:hidden">
                {t('board:comments.hint')} <Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd> <Kbd>Enter</Kbd>
              </span>
            )}
          </span>
          <Button
            size="sm"
            variant="primary"
            leftIcon={<Send />}
            loading={add.isPending}
            disabled={!text.trim() || tooLong}
            onClick={send}
          >
            {t('board:comments.send')}
          </Button>
        </div>
      </div>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('board:comments.mentionList')}
          className="border-line bg-surface animate-pop-in absolute bottom-full left-0 z-20 mb-1 w-72 max-w-full overflow-hidden rounded-xl border p-1 shadow-lg"
        >
          {suggestions.map((u, i) => (
            <li
              key={u.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === activeIndex}
              onMouseMove={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(u);
              }}
              className={cn(
                'text-ink flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm pointer-coarse:min-h-11',
                i === activeIndex && 'bg-hover',
              )}
            >
              <Avatar user={u} size="xs" />
              <span className="min-w-0 flex-1 truncate">{displayName(u)}</span>
              <span className="text-faint truncate text-xs">@{u.username}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Small count next to a tab name. */
export function CountBadge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span className="tabular bg-subtle text-muted rounded-full px-1.5 text-xs font-medium">
      {count}
    </span>
  );
}
