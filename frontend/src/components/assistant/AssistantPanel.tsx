import {
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  History,
  LoaderCircle,
  RotateCw,
  Search,
  Square,
  SquarePen,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { toastError, useAiUsage } from '@/api';
import {
  useAssistantConversations,
  useAssistantSuggestions,
  useDeleteAssistantConversation,
  type AssistantPage,
} from '@/api/assistantGlobal';
import { Button, IconButton, Skeleton, toast, useConfirm } from '@/components/ui';
import { AiError } from '@/features/projects/ai/AiError';
import { Markdown } from '@/features/projects/ai/Markdown';
import '@/features/projects/ai/ai.css';
import { AiMark } from '@/features/projects/collab/AiMark';
import { copyText, plainDashes } from '@/features/projects/collab/text';
import { cn } from '@/lib/cn';
import { formatRelative } from '@/lib/format';
import { globalAssistant, useGlobalAssistant, type GlobalStep } from './assistantStore';
import { ProposalBlock } from './ProposalBlock';

const MAX_QUESTION = 4000;
const MAX_INPUT_HEIGHT = 140;
const KNOWN_STEPS = [
  'list_my_projects',
  'get_project',
  'list_tasks',
  'get_task',
  'list_my_tasks',
  'search',
  'list_invitations',
  'get_dashboard',
];

function Steps({ steps, live, hasText }: { steps: GlobalStep[]; live: boolean; hasText: boolean }) {
  const { t } = useTranslation();
  if (!steps.length) return null;
  return (
    <ul aria-label={t('assistant:steps.label')} className="mb-1.5 flex flex-col gap-0.5">
      {steps.map((step, i) => {
        const running = live && !hasText && i === steps.length - 1;
        const done = KNOWN_STEPS.includes(step.name)
          ? t(`assistant:steps.${step.name}`)
          : step.name.startsWith('create') || step.name.startsWith('update') || step.name.endsWith('invitation')
            ? t('assistant:steps.write')
            : t('assistant:steps.other');
        return (
          <li key={i} className="text-muted flex min-w-0 items-center gap-1.5 text-xs leading-5">
            {running ? (
              <LoaderCircle aria-hidden className="size-3.5 shrink-0 animate-spin" />
            ) : step.name === 'search' ? (
              <Search aria-hidden className="text-faint size-3.5 shrink-0" />
            ) : (
              <Wrench aria-hidden className="text-faint size-3.5 shrink-0" />
            )}
            <span className="min-w-0 truncate">{running && step.label ? step.label : done}</span>
          </li>
        );
      })}
    </ul>
  );
}

function CopyAnswer({ content }: { content: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      className="-ml-2"
      leftIcon={copied ? <Check /> : <Copy />}
      onClick={() =>
        void copyText(content).then((ok) => {
          if (!ok) return void toast.error(t('assistant:copyFailed'));
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        })
      }
    >
      {copied ? t('common:copied') : t('common:copy')}
    </Button>
  );
}

function HistoryList({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const list = useAssistantConversations(true);
  const remove = useDeleteAssistantConversation();
  const activeId = useGlobalAssistant((s) => s.conversationId);

  if (list.isPending)
    return (
      <div className="flex flex-col gap-2 p-4">
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
      </div>
    );
  if (list.isError)
    return (
      <div className="p-4">
        <AiError error={list.error} onRetry={() => void list.refetch()} />
      </div>
    );
  if (!list.data.length)
    return <p className="text-muted p-5 text-sm">{t('assistant:history.empty')}</p>;

  return (
    <ul className="flex flex-col p-2">
      {list.data.map((c) => (
        <li key={c.id} className="group flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onDone();
              if (c.id !== activeId) globalAssistant.openConversation(c.id).catch(toastError);
            }}
            className={cn(
              'hover:bg-hover flex min-h-11 min-w-0 flex-1 flex-col rounded-md px-3 py-1.5 text-left',
              c.id === activeId && 'bg-brand-soft text-brand-ink',
            )}
          >
            <span className="text-ink w-full truncate text-sm">{plainDashes(c.title)}</span>
            <span className="text-faint text-xs">{formatRelative(c.updated_at)}</span>
          </button>
          <IconButton icon={<Trash2 />}
            label={t('assistant:history.delete')}
            size="sm"
            variant="ghost"
            onClick={() =>
              void confirm({
                title: t('assistant:history.deleteTitle'),
                description: t('assistant:history.deleteText', { title: plainDashes(c.title) }),
                confirmLabel: t('common:delete'),
                tone: 'danger',
                onConfirm: () =>
                  remove.mutateAsync(c.id).then(() => globalAssistant.forget(c.id)),
              }).then((ok) => ok && toast.success(t('assistant:history.deleted')))
            }
           />
        </li>
      ))}
    </ul>
  );
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

export function AssistantPanel({
  page,
  onClose,
  inputRef,
}: {
  page: AssistantPage;
  onClose: () => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const { t, i18n } = useTranslation();
  const { messages, streaming, stopped, error, title, loading } = useGlobalAssistant();
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const [draft, setDraft] = useState('');
  const usage = useAiUsage();
  const online = useOnline();
  const empty = messages.length === 0;
  const suggestions = useAssistantSuggestions(page.path, i18n.language, empty);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  const u = usage.data;
  const disabled = u?.enabled === false;
  const exhausted = !!u && u.daily_limit > 0 && u.used_today >= u.daily_limit;
  const question = draft.trim();
  const tooLong = question.length > MAX_QUESTION;
  const canSend = !!question && !tooLong && !streaming && !disabled && online && !loading;

  const ask = (text: string) => {
    pinned.current = true;
    globalAssistant.send(text, page);
  };
  const submit = () => {
    if (!canSend) return;
    ask(question);
    setDraft('');
  };

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages, error, stopped, view]);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_INPUT_HEIGHT)}px`;
    el.style.overflowY = el.scrollHeight > MAX_INPUT_HEIGHT ? 'auto' : 'hidden';
  }, [draft, inputRef, view]);

  const last = messages[messages.length - 1];

  return (
    <>
      <header className="border-line flex min-h-12 items-center gap-1 border-b py-1.5 pr-1.5 pl-3">
        {view === 'history' ? (
          <IconButton icon={<ArrowLeft />} label={t('assistant:history.back')} size="sm" variant="ghost" onClick={() => setView('chat')} />
        ) : (
          <AiMark size="sm" className="mr-1" />
        )}
        <h2 id="assistant-title" className="text-ink min-w-0 flex-1 truncate text-sm font-semibold">
          {view === 'history' ? t('assistant:history.title') : (title ?? t('assistant:title'))}
        </h2>
        {view === 'chat' && !empty && (
          <IconButton icon={<SquarePen />}
            label={t('assistant:newChat')}
            size="sm"
            variant="ghost"
            onClick={() => {
              globalAssistant.reset();
              inputRef.current?.focus();
            }}
           />
        )}
        {view === 'chat' && (
          <IconButton icon={<History />} label={t('assistant:history.open')} size="sm" variant="ghost" onClick={() => setView('history')} />
        )}
        <IconButton icon={<X />} label={t('common:close')} size="sm" variant="ghost" onClick={onClose} />
      </header>

      {view === 'history' ? (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <HistoryList onDone={() => setView('chat')} />
        </div>
      ) : (
        <>
          <div
            ref={scrollRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
            }}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          >
            {loading ? (
              <div className="flex flex-col gap-3 p-4">
                <Skeleton className="ml-auto h-9 w-2/3" />
                <Skeleton className="h-20" />
              </div>
            ) : empty ? (
              <div className="flex min-h-full flex-col justify-end gap-3 p-4">
                <p className="text-muted text-sm text-pretty">{t('assistant:empty')}</p>
                {error ? (
                  <AiError error={error} />
                ) : (
                  <ul className="flex flex-wrap gap-2" aria-label={t('assistant:suggestions')}>
                    {suggestions.isPending
                      ? [0, 1, 2].map((i) => (
                          <li key={i}>
                            <Skeleton className="h-9 w-40 rounded-full" />
                          </li>
                        ))
                      : (suggestions.data?.suggestions ?? []).map((s) => (
                          <li key={s} className="max-w-full">
                            <button
                              type="button"
                              disabled={disabled || exhausted || !online}
                              onClick={() => ask(s)}
                              className="border-line hover:border-line-strong hover:bg-subtle text-ink min-h-9 max-w-full rounded-full border px-3 py-1.5 text-left text-[13px] leading-5 transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {plainDashes(s)}
                            </button>
                          </li>
                        ))}
                  </ul>
                )}
              </div>
            ) : (
              <ol aria-live="polite" aria-busy={streaming} className="flex flex-col gap-5 p-4">
                {messages.map((m, i) => {
                  if (m.role === 'user')
                    return (
                      <li key={i} className="flex justify-end pl-8">
                        <span className="sr-only">{t('assistant:you')}</span>
                        <p className="bg-subtle text-ink max-w-full rounded-2xl rounded-br-md px-3 py-2 text-sm leading-6 whitespace-pre-wrap [overflow-wrap:anywhere]">
                          {m.content}
                        </p>
                      </li>
                    );
                  const live = streaming && i === messages.length - 1;
                  return (
                    <li key={i} className="min-w-0">
                      <span className="sr-only">{t('assistant:title')}</span>
                      <Steps steps={m.steps ?? []} live={live} hasText={!!m.content} />
                      {m.content ? (
                        <Markdown className={cn(live && 'ai-streaming')}>{m.content}</Markdown>
                      ) : live && !m.steps?.length ? (
                        <p role="status" className="text-muted flex items-center gap-2 text-sm">
                          <span aria-hidden className="bg-accent-ink size-2 animate-pulse rounded-full" />
                          {t('assistant:thinking')}
                        </p>
                      ) : null}
                      {m.proposal && <ProposalBlock proposal={m.proposal} />}
                      {i === messages.length - 1 && stopped && (
                        <p className="text-faint mt-1 text-xs">{t('assistant:stopped')}</p>
                      )}
                      {!live && m.content && <div className="mt-1"><CopyAnswer content={m.content} /></div>}
                    </li>
                  );
                })}
                {error && (
                  <li>
                    <AiError
                      error={error}
                      onRetry={online ? () => globalAssistant.retry(page) : undefined}
                    />
                    {error.code === 'ai_limit_reached' && u && u.daily_limit > 0 && (
                      <p className="text-muted mt-2 text-xs">{t('assistant:limit', { limit: u.daily_limit })}</p>
                    )}
                  </li>
                )}
                {!streaming && !error && last?.role === 'user' && (
                  <li>
                    <Button size="sm" variant="ghost" leftIcon={<RotateCw />} onClick={() => globalAssistant.retry(page)}>
                      {t('common:retry')}
                    </Button>
                  </li>
                )}
              </ol>
            )}
          </div>

          <form
            className="border-line border-t px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            {!online && <p className="text-warning-ink mb-1.5 text-xs">{t('assistant:offline')}</p>}
            <div className="border-line-strong bg-surface focus-within:border-brand focus-within:ring-halo flex items-end gap-1.5 rounded-xl border py-1 pr-1 pl-3 focus-within:ring-3">
              <textarea
                ref={inputRef}
                rows={1}
                value={draft}
                disabled={disabled}
                maxLength={MAX_QUESTION + 200}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                  if (window.matchMedia('(pointer: coarse)').matches) return;
                  e.preventDefault();
                  submit();
                }}
                placeholder={disabled ? t('ai:usage.disabled') : t('assistant:placeholder')}
                aria-label={t('assistant:inputLabel')}
                aria-invalid={tooLong || undefined}
                className="text-ink placeholder:text-faint min-h-9 min-w-0 flex-1 resize-none bg-transparent py-2 text-sm leading-5 outline-none disabled:cursor-not-allowed"
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={() => globalAssistant.stop()}
                  aria-label={t('assistant:stop')}
                  title={t('assistant:stop')}
                  className="bg-ink text-canvas flex size-9 shrink-0 items-center justify-center rounded-lg hover:opacity-85"
                >
                  <Square aria-hidden className="size-3.5" fill="currentColor" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!canSend}
                  aria-label={t('assistant:send')}
                  title={t('assistant:send')}
                  className={cn(
                    'flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors',
                    canSend ? 'bg-brand text-on-brand hover:bg-brand-hover' : 'bg-subtle text-faint cursor-not-allowed',
                  )}
                >
                  <ArrowUp aria-hidden className="size-[18px]" />
                </button>
              )}
            </div>
            <div className="mt-1 flex min-h-5 items-center justify-between gap-3 px-1 text-xs">
              <p className={cn('min-w-0 truncate', tooLong ? 'text-danger-ink' : 'text-faint')}>
                {tooLong ? t('assistant:tooLong', { max: MAX_QUESTION }) : t('assistant:disclaimer')}
              </p>
              {u?.enabled && u.daily_limit > 0 && (
                <p className={cn('tabular shrink-0', exhausted ? 'text-warning-ink font-medium' : 'text-faint')}>
                  {t('assistant:usage', { used: Math.min(u.used_today, u.daily_limit), limit: u.daily_limit })}
                </p>
              )}
            </div>
          </form>
        </>
      )}
    </>
  );
}
