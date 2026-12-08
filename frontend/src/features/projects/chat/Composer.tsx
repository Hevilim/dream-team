import {
  BarChart3,
  Check,
  Paperclip,
  Pencil,
  Plus,
  Reply,
  RotateCw,
  SendHorizontal,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
  isApiError,
  MAX_MESSAGE_ATTACHMENTS,
  MAX_MESSAGE_LENGTH,
  useUploadFile,
  validateFile,
  type FileItem,
  type Message,
  type UserPublic,
} from '@/api';
import {
  Avatar,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Kbd,
  toast,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { displayName } from '@/lib/user';
import { realtime } from '@/realtime';
import { AiMark } from '../collab/AiMark';
import { fileKind, KIND_ICON, KIND_TONE } from '../files/fileKind';
import { isImage } from './Attachments';

/** Unsent text per project, kept while the user moves between tabs (this session only). */
const drafts = new Map<string, string>();
const MAX_HEIGHT = 168;
const TYPING_EVERY_MS = 3000;
let uploadSeq = 0;

export interface ComposerSendInput {
  body: string;
  mentionIds: string[];
  attachments: FileItem[];
}

export interface ComposerHandle {
  focus: () => void;
  addFiles: (files: File[]) => void;
}

export interface ComposerProps {
  projectId: string;
  /** Other members, for `@` suggestions. */
  members: UserPublic[];
  aiEnabled: boolean;
  replyTo: Message | null;
  editing: Message | null;
  onCancelReply: () => void;
  onCancelEdit: () => void;
  onSend: (input: ComposerSendInput) => void;
  onEdit: (message: Message, body: string) => void;
  /** Arrow-Up in an empty field: start editing my last message. Returns false if there is none. */
  onEditLast: () => boolean;
  onCreatePoll: () => void;
  /** Called when the field grows, so the list can stay pinned to the bottom. */
  onResize?: () => void;
}

interface Upload {
  id: string;
  file: File;
  preview: string | null;
  progress: number;
  status: 'uploading' | 'done' | 'error';
  item?: FileItem;
  code?: string;
}

type Suggestion = { kind: 'ai' } | { kind: 'user'; user: UserPublic };

/** `@query` right before the caret, or null. */
function mentionAt(value: string, caret: number): { start: number; query: string } | null {
  const before = value.slice(0, caret);
  const m = /(^|\s)@([A-Za-z0-9_]{0,40})$/.exec(before);
  if (!m) return null;
  return { start: caret - (m[2] as string).length - 1, query: (m[2] as string).toLowerCase() };
}

/** Multi-line, auto-growing message field with mentions, attachments, reply and edit modes. */
export const Composer = forwardRef<ComposerHandle, ComposerProps>(function Composer(
  {
    projectId,
    members,
    aiEnabled,
    replyTo,
    editing,
    onCancelReply,
    onCancelEdit,
    onSend,
    onEdit,
    onEditLast,
    onCreatePoll,
    onResize,
  },
  handle,
) {
  const { t } = useTranslation();
  const [value, setValue] = useState(() => drafts.get(projectId) ?? '');
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const savedDraft = useRef<string | null>(null);
  const lastTyping = useRef(0);
  const upload = useUploadFile(projectId);
  const uploadRef = useRef(upload.mutateAsync);
  uploadRef.current = upload.mutateAsync;

  const length = value.trim().length;
  const tooLong = length > MAX_MESSAGE_LENGTH;
  const uploading = uploads.some((u) => u.status === 'uploading');
  const ready = uploads.filter((u) => u.status === 'done' && u.item);
  const canSend = editing
    ? length > 0 && !tooLong
    : (length > 0 || ready.length > 0) && !tooLong && !uploading;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
    el.style.overflowY = el.scrollHeight > MAX_HEIGHT ? 'auto' : 'hidden';
    onResize?.();
  }, [value, uploads.length, replyTo, editing, onResize]);

  const change = useCallback(
    (next: string, persist = true) => {
      setValue(next);
      if (!persist) return;
      if (next) drafts.set(projectId, next);
      else drafts.delete(projectId);
    },
    [projectId],
  );

  // Entering edit mode puts the message text in the field; leaving it restores the draft.
  const editingId = editing?.id;
  useEffect(() => {
    if (!editing) return;
    if (savedDraft.current === null) savedDraft.current = ref.current?.value ?? '';
    change(editing.body, false);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when another message is picked
  }, [editingId]);

  const leaveEdit = () => {
    const draft = savedDraft.current ?? '';
    savedDraft.current = null;
    change(draft);
    onCancelEdit();
  };

  useEffect(() => {
    if (replyTo) ref.current?.focus();
  }, [replyTo]);

  /* ---- attachments --------------------------------------------------- */

  const startUpload = useCallback((u: Upload) => {
    setUploads((list) =>
      list.map((x) => (x.id === u.id ? { ...x, status: 'uploading', progress: 0, code: undefined } : x)),
    );
    let shown = 0;
    uploadRef
      .current({
        file: u.file,
        onProgress: (fraction) => {
          if (fraction - shown < 0.03 && fraction < 1) return;
          shown = fraction;
          setUploads((list) => list.map((x) => (x.id === u.id ? { ...x, progress: fraction } : x)));
        },
      })
      .then((item) =>
        setUploads((list) =>
          list.map((x) => (x.id === u.id ? { ...x, status: 'done', progress: 1, item } : x)),
        ),
      )
      .catch((err: unknown) =>
        setUploads((list) =>
          list.map((x) =>
            x.id === u.id ? { ...x, status: 'error', code: isApiError(err) ? err.code : 'unknown' } : x,
          ),
        ),
      );
  }, []);

  const addFiles = useCallback(
    (files: File[]) => {
      if (editing || files.length === 0) return;
      const room = MAX_MESSAGE_ATTACHMENTS - uploads.length;
      if (files.length > room) toast.error(t('chat:attachments.tooMany', { count: MAX_MESSAGE_ATTACHMENTS }));
      const accepted: Upload[] = [];
      for (const file of files.slice(0, Math.max(0, room))) {
        const code = file.size === 0 ? 'empty_file' : validateFile(file);
        if (code) {
          toast.error(t('chat:attachments.rejected', { name: file.name, reason: code === 'empty_file' ? t('chat:attachments.empty') : t(`errors:codes.${code}`) }));
          continue;
        }
        accepted.push({
          id: `up${++uploadSeq}`,
          file,
          preview: isImage({ filename: file.name, size: file.size }) ? URL.createObjectURL(file) : null,
          progress: 0,
          status: 'uploading',
        });
      }
      if (accepted.length === 0) return;
      setUploads((list) => [...list, ...accepted]);
      accepted.forEach(startUpload);
      ref.current?.focus();
    },
    [editing, uploads.length, startUpload, t],
  );

  const removeUpload = (id: string) =>
    setUploads((list) => {
      const gone = list.find((u) => u.id === id);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return list.filter((u) => u.id !== id);
    });

  useImperativeHandle(handle, () => ({ focus: () => ref.current?.focus(), addFiles }), [addFiles]);

  /* ---- mentions ------------------------------------------------------- */

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!mention) return [];
    const q = mention.query;
    const out: Suggestion[] = [];
    if (aiEnabled && 'ai'.startsWith(q)) out.push({ kind: 'ai' });
    for (const user of members) {
      if (
        !q ||
        user.username.toLowerCase().startsWith(q) ||
        (user.full_name ?? '')
          .toLowerCase()
          .split(/\s+/)
          .some((part) => part.startsWith(q))
      )
        out.push({ kind: 'user', user });
      if (out.length >= 7) break;
    }
    return out;
  }, [mention, members, aiEnabled]);
  const showSuggestions = suggestions.length > 0;

  const syncMention = (el: HTMLTextAreaElement) => {
    const next = mentionAt(el.value, el.selectionStart ?? el.value.length);
    setMention(next);
    if (next?.query !== mention?.query) setActive(0);
  };

  const pickSuggestion = (s: Suggestion) => {
    const el = ref.current;
    if (!el || !mention) return;
    const name = s.kind === 'ai' ? 'ai' : s.user.username;
    const caret = el.selectionStart ?? value.length;
    const next = `${value.slice(0, mention.start)}@${name} ${value.slice(caret)}`;
    change(next, !editing);
    setMention(null);
    const pos = mention.start + name.length + 2;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  };

  /* ---- submit --------------------------------------------------------- */

  const submit = () => {
    if (!canSend) return;
    const body = value.trim();
    if (editing) {
      if (body !== editing.body) onEdit(editing, body);
      leaveEdit();
      return;
    }
    const names = new Set(
      [...body.matchAll(/(^|[^\w@.])@([A-Za-z0-9_]{2,40})\b/g)].map((m) => (m[2] as string).toLowerCase()),
    );
    const mentionIds = members.filter((u) => names.has(u.username.toLowerCase())).map((u) => u.id);
    onSend({ body, mentionIds, attachments: ready.map((u) => u.item as FileItem) });
    uploads.forEach((u) => u.preview && URL.revokeObjectURL(u.preview));
    setUploads([]);
    change('');
    setMention(null);
    lastTyping.current = 0;
    ref.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (showSuggestions) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setActive((i) => (i + step + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pickSuggestion(suggestions[active] ?? (suggestions[0] as Suggestion));
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMention(null);
        return;
      }
    }
    if (e.key === 'Escape') {
      if (editing) {
        e.preventDefault();
        leaveEdit();
      } else if (replyTo) {
        e.preventDefault();
        onCancelReply();
      }
      return;
    }
    if (e.key === 'ArrowUp' && !value && uploads.length === 0 && !editing) {
      if (onEditLast()) e.preventDefault();
      return;
    }
    if (e.key !== 'Enter' || e.shiftKey) return;
    // On touch keyboards Enter makes a new line; the button sends.
    if (window.matchMedia('(pointer: coarse)').matches) return;
    e.preventDefault();
    submit();
  };

  const onChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    change(e.target.value, !editing);
    syncMention(e.target);
    if (e.target.value.trim() && !editing && Date.now() - lastTyping.current > TYPING_EVERY_MS) {
      lastTyping.current = Date.now();
      realtime.sendTyping(projectId);
    }
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...e.clipboardData.files];
    if (files.length === 0) return;
    e.preventDefault();
    addFiles(
      files.map((f, i) =>
        // Pasted screenshots are all called "image.png": give them distinct names.
        f.name === 'image.png'
          ? new File([f], `screenshot-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}${i ? `-${i}` : ''}.png`, {
              type: f.type,
            })
          : f,
      ),
    );
  };

  const banner = editing
    ? { icon: <Pencil />, title: t('chat:composer.editing'), text: editing.body, cancel: leaveEdit }
    : replyTo
      ? {
          icon: <Reply />,
          title: t('chat:composer.replyingTo', { name: displayName(replyTo.sender) }),
          text: replyTo.body || t('chat:reply.attachment'),
          cancel: onCancelReply,
        }
      : null;

  return (
    <form
      className="border-line bg-surface relative border-t px-3 pt-2.5 pb-2.5 sm:px-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {showSuggestions && (
        <ul
          id="chat-mention-list"
          role="listbox"
          aria-label={t('chat:mentions.label')}
          className="border-line bg-surface animate-pop-in absolute right-3 bottom-full left-3 z-20 mb-1 max-h-72 overflow-y-auto rounded-xl border p-1 shadow-lg sm:right-auto sm:w-80"
        >
          {suggestions.map((s, i) => (
            <li
              key={s.kind === 'ai' ? 'ai' : s.user.id}
              id={`chat-mention-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pickSuggestion(s)}
              onMouseEnter={() => setActive(i)}
              className={cn(
                'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5',
                i === active && 'bg-hover',
              )}
            >
              {s.kind === 'ai' ? (
                <>
                  <AiMark size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="text-ink block text-sm font-medium">@ai</span>
                    <span className="text-muted block truncate text-xs">{t('chat:mentions.aiHint')}</span>
                  </span>
                </>
              ) : (
                <>
                  <Avatar user={s.user} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="text-ink block truncate text-sm font-medium">{displayName(s.user)}</span>
                    <span className="text-muted block truncate text-xs">@{s.user.username}</span>
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {banner && (
        <div className="mb-2 flex items-center gap-2.5 pl-1">
          <span aria-hidden className="text-muted [&>svg]:size-4">
            {banner.icon}
          </span>
          <div className="border-ink/50 min-w-0 flex-1 border-l-2 pl-2">
            <p className="text-ink truncate text-xs font-semibold">{banner.title}</p>
            <p className="text-muted truncate text-xs">{banner.text}</p>
          </div>
          <button
            type="button"
            onClick={banner.cancel}
            aria-label={editing ? t('chat:composer.cancelEdit') : t('chat:composer.cancelReply')}
            className="touch-target text-faint hover:bg-hover hover:text-ink flex size-7 shrink-0 items-center justify-center rounded-md"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {uploads.length > 0 && (
        <ul aria-label={t('chat:attachments.label')} className="mb-2 flex gap-2 overflow-x-auto pb-1">
          {uploads.map((u) => {
            const kind = fileKind(u.file.name);
            const Icon = KIND_ICON[kind];
            return (
              <li
                key={u.id}
                className={cn(
                  'border-line bg-surface relative flex h-14 w-44 shrink-0 items-center gap-2 overflow-hidden rounded-lg border p-1.5 pr-7',
                  u.status === 'error' && 'border-danger-solid/50 bg-danger-soft',
                )}
              >
                {u.preview ? (
                  <img src={u.preview} alt="" className="size-10 shrink-0 rounded-md object-cover" />
                ) : (
                  <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-md', KIND_TONE[kind])}>
                    <Icon aria-hidden className="size-4" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="text-ink block truncate text-xs font-medium">{u.file.name}</span>
                  {u.status === 'error' ? (
                    <button
                      type="button"
                      onClick={() => startUpload(u)}
                      className="text-danger-ink flex items-center gap-1 text-[11px] font-medium hover:underline"
                    >
                      <TriangleAlert aria-hidden className="size-3" />
                      {t('common:retry')}
                      <RotateCw aria-hidden className="size-3" />
                    </button>
                  ) : u.status === 'done' ? (
                    <span className="text-success-ink flex items-center gap-1 text-[11px]">
                      <Check aria-hidden className="size-3" />
                      {t('chat:attachments.ready')}
                    </span>
                  ) : (
                    <span
                      role="progressbar"
                      aria-label={t('chat:attachments.uploading', { name: u.file.name })}
                      aria-valuenow={Math.round(u.progress * 100)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="bg-subtle mt-1 block h-1 overflow-hidden rounded-full"
                    >
                      <span
                        className="bg-brand block h-full transition-[width] duration-150"
                        style={{ width: `${Math.round(u.progress * 100)}%` }}
                      />
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => removeUpload(u.id)}
                  aria-label={t('chat:attachments.remove', { name: u.file.name })}
                  className="text-faint hover:bg-hover hover:text-ink absolute top-1 right-1 flex size-6 items-center justify-center rounded-md"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div
        className={cn(
          'border-line-strong bg-surface flex items-end gap-1 rounded-xl border py-1 pr-1 pl-1 shadow-xs transition-[border-color,box-shadow] duration-150',
          'focus-within:border-brand focus-within:ring-halo focus-within:ring-3',
          tooLong &&
            'border-danger-solid focus-within:border-danger-solid focus-within:ring-danger-solid/20',
        )}
      >
        {!editing && (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={t('chat:composer.attach')}
              title={t('chat:composer.attach')}
              className="text-muted hover:bg-hover hover:text-ink data-[state=open]:bg-hover flex size-9 shrink-0 items-center justify-center rounded-lg"
            >
              <Plus className="size-[18px]" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top">
              <DropdownMenuItem icon={<Paperclip />} onSelect={() => fileInput.current?.click()}>
                {t('chat:composer.attachFile')}
              </DropdownMenuItem>
              <DropdownMenuItem icon={<BarChart3 />} onSelect={onCreatePoll}>
                {t('chat:composer.createPoll')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            addFiles([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
        <textarea
          ref={ref}
          rows={1}
          value={value}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onSelect={(e) => mention && syncMention(e.currentTarget)}
          onBlur={() => setMention(null)}
          placeholder={editing ? t('chat:composer.editPlaceholder') : t('chat:composer.placeholder')}
          aria-label={t('chat:composer.label')}
          aria-invalid={tooLong || undefined}
          aria-describedby={tooLong ? 'chat-composer-limit' : undefined}
          aria-autocomplete="list"
          aria-controls={showSuggestions ? 'chat-mention-list' : undefined}
          aria-expanded={showSuggestions}
          aria-activedescendant={showSuggestions ? `chat-mention-${active}` : undefined}
          role="combobox"
          enterKeyHint="enter"
          className={cn(
            'text-ink placeholder:text-faint min-h-9 min-w-0 flex-1 resize-none bg-transparent py-2 text-sm leading-5 outline-none',
            editing && 'pl-2',
          )}
        />
        <button
          type="submit"
          disabled={!canSend}
          aria-label={editing ? t('common:save') : t('chat:composer.send')}
          title={uploading ? t('chat:attachments.waiting') : editing ? t('common:save') : t('chat:composer.send')}
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors duration-150',
            canSend
              ? 'bg-brand text-on-brand hover:bg-brand-hover'
              : 'bg-subtle text-faint cursor-not-allowed',
          )}
        >
          {editing ? <Check className="size-[18px]" /> : <SendHorizontal className="size-[18px]" />}
        </button>
      </div>
      <div
        className={cn(
          'mt-1.5 flex min-h-4 items-center justify-between gap-3 px-1',
          length <= MAX_MESSAGE_LENGTH - 400 && !uploading && 'pointer-coarse:hidden',
        )}
      >
        <p className="text-faint hidden truncate text-xs pointer-fine:block">
          {uploading ? (
            t('chat:attachments.waiting')
          ) : editing ? (
            <Trans i18nKey="chat:composer.editHint" components={{ k: <Kbd>{''}</Kbd> }} />
          ) : (
            <Trans i18nKey="chat:composer.hint" components={{ k: <Kbd>{''}</Kbd> }} />
          )}
        </p>
        {uploading && <p className="text-faint text-xs pointer-fine:hidden">{t('chat:attachments.waiting')}</p>}
        {length > MAX_MESSAGE_LENGTH - 400 && (
          <p
            id="chat-composer-limit"
            role={tooLong ? 'alert' : undefined}
            className={cn('tabular ml-auto text-xs', tooLong ? 'text-danger-ink' : 'text-muted')}
          >
            {tooLong
              ? t('chat:composer.tooLong', {
                  count: length - MAX_MESSAGE_LENGTH,
                  formatted: formatNumber(length - MAX_MESSAGE_LENGTH),
                })
              : t('chat:composer.counter', {
                  used: formatNumber(length),
                  max: formatNumber(MAX_MESSAGE_LENGTH),
                })}
          </p>
        )}
      </div>
    </form>
  );
});
