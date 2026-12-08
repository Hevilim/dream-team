import {
  ArrowUp,
  CalendarClock,
  CalendarPlus,
  Check,
  Copy,
  Flag,
  History,
  ListTodo,
  type LucideIcon,
  RotateCw,
  Scale,
  Shuffle,
  Square,
  SquarePen,
  TimerOff,
  TrendingUp,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { qk, queryClient, toastError, useAiUsage, type AiConversationSummary, type Project } from '@/api';
import { Button, Sheet, Skeleton, toast } from '@/components/ui';
import { cn } from '@/lib/cn';
import { daysUntil } from '@/lib/format';
import { AiMark } from '../collab/AiMark';
import { copyText } from '../collab/text';
import { useFillHeight } from '../collab/useFillHeight';
import { AiError } from './AiError';
import { AssistantSteps } from './AssistantSteps';
import { assistant, useAssistant } from './aiStore';
import { ConversationList } from './ConversationList';
import { Markdown } from './Markdown';
import { ProposalCard } from './ProposalCard';

const MAX_QUESTION = 4000;
const MAX_HEIGHT = 168;
/** Unsent question per project (this session). */
const drafts = new Map<string, string>();

interface Starter {
  key: string;
  icon: LucideIcon;
  /** Leads to a proposal (changes the user confirms) instead of a plain answer. */
  action?: boolean;
  phoneHidden?: boolean;
}

/**
 * Starters that make sense for the project's current state: up to four questions plus up to
 * two requests that end in proposed changes (managers only).
 */
function startersFor(project: Project, canManage: boolean): Starter[] {
  const { progress } = project;
  const questions: Starter[] = [];
  const actions: Starter[] = [];
  const left = daysUntil(project.deadline);
  if (progress.total === 0) {
    questions.push({ key: 'breakdown', icon: ListTodo }, { key: 'firstSteps', icon: Flag });
  } else {
    if (progress.overdue > 0) questions.push({ key: 'overdue', icon: TimerOff });
    if (project.member_count > 1) questions.push({ key: 'overloaded', icon: Scale });
    questions.push({ key: 'thisWeek', icon: CalendarClock });
    if (left !== null && left >= 0 && left <= 21 && progress.done < progress.total)
      questions.push({ key: 'deadline', icon: Flag });
    if (progress.overdue === 0) questions.push({ key: 'risks', icon: TimerOff });
    questions.push({ key: 'status', icon: TrendingUp });
  }
  if (canManage) {
    if (progress.overdue > 0 && project.member_count > 1)
      actions.push({ key: 'splitOverdue', icon: Shuffle, action: true });
    actions.push({ key: 'tasksFromChat', icon: CalendarPlus, action: true });
  }
  // Phones show two questions next to the action starters, so the composer stays in view.
  return [
    ...questions.slice(0, 4).map((q, i) => ({ ...q, phoneHidden: actions.length > 0 && i >= 2 })),
    ...actions,
  ];
}

function AnswerActions({ content, onRegenerate }: { content: string; onRegenerate?: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!(await copyText(content))) return toast.error(t('ai:assistant.copyFailed'));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="mt-2 -ml-2 flex items-center gap-1">
      <Button variant="ghost" size="sm" leftIcon={copied ? <Check /> : <Copy />} onClick={() => void copy()}>
        {copied ? t('common:copied') : t('common:copy')}
      </Button>
      {onRegenerate && (
        <Button variant="ghost" size="sm" leftIcon={<RotateCw />} onClick={onRegenerate}>
          {t('ai:assistant.regenerate')}
        </Button>
      )}
    </div>
  );
}

export function AssistantTab({ project, canManage }: { project: Project; canManage: boolean }) {
  const { t } = useTranslation();
  const chat = useAssistant(project.id);
  const [historyOpen, setHistoryOpen] = useState(false);
  const usage = useAiUsage();
  const [draft, setDraft] = useState(() => drafts.get(project.id) ?? '');

  const paneRef = useFillHeight<HTMLDivElement>(360);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pinned = useRef(true);

  const starters = useMemo(() => startersFor(project, canManage), [project, canManage]);
  const { messages, streaming, error, stopped, conversationId, title, loading } = chat;
  const last = messages[messages.length - 1];
  const waiting = streaming && last?.role === 'assistant' && !last.content;
  const disabled = usage.data?.enabled === false;
  const exhausted =
    usage.data !== undefined && usage.data.daily_limit > 0 && usage.data.used_today >= usage.data.daily_limit;
  const question = draft.trim();
  const tooLong = question.length > MAX_QUESTION;
  const canSend = question.length > 0 && !tooLong && !streaming && !disabled;

  const changeDraft = (value: string) => {
    setDraft(value);
    if (value) drafts.set(project.id, value);
    else drafts.delete(project.id);
  };

  const ask = useCallback(
    (text: string) => {
      pinned.current = true;
      assistant.send(project.id, text);
    },
    [project.id],
  );

  const submit = () => {
    if (!canSend) return;
    ask(question);
    changeDraft('');
  };

  // Follow the answer while it streams, unless the user scrolled up to read.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (messages.length === 0) el.scrollTop = 0;
    else if (pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages, error, stopped, streaming]);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
    el.style.overflowY = el.scrollHeight > MAX_HEIGHT ? 'auto' : 'hidden';
  }, [draft]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (pinned.current && el.querySelector('ol')) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const empty = messages.length === 0;

  const openConversation = (conversation: AiConversationSummary) => {
    setHistoryOpen(false);
    if (conversation.id === conversationId) return;
    pinned.current = true;
    assistant.open(project.id, conversation.id).catch((e: unknown) => {
      toastError(e);
      void queryClient.invalidateQueries({ queryKey: qk.ai.conversations(project.id) });
    });
  };
  const newConversation = () => {
    setHistoryOpen(false);
    assistant.reset(project.id);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const list = (
    <ConversationList
      projectId={project.id}
      activeId={conversationId}
      loadingId={loading}
      onOpen={openConversation}
      onNew={newConversation}
      className="h-full"
    />
  );

  return (
    <div
      ref={paneRef}
      className="border-line bg-surface -mx-4 -mb-5 flex h-[calc(100dvh-24rem)] min-h-80 overflow-hidden border-y sm:mx-0 sm:mb-0 sm:rounded-xl sm:border"
    >
      <aside
        aria-label={t('ai:conversations.title')}
        className="border-line bg-canvas/40 hidden w-60 shrink-0 border-r lg:block xl:w-64"
      >
        {list}
      </aside>
      <Sheet
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        side="bottom"
        title={t('ai:conversations.title')}
        hideHeader
        className="lg:hidden"
      >
        <div className="-mx-5 h-[60dvh]">{list}</div>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
      <div className="border-line flex min-h-11 items-center gap-2 border-b py-1.5 pr-2 pl-4 sm:pl-5">
        <p className="text-ink min-w-0 flex-1 truncate text-[13px] font-medium">
          {loading ? (
            <Skeleton className="h-4 w-40" />
          ) : (
            (title ?? (empty ? t('ai:conversations.new') : t('ai:conversations.current')))
          )}
        </p>
        <Button
          size="sm"
          variant="ghost"
          leftIcon={<History />}
          className="lg:hidden"
          onClick={() => setHistoryOpen(true)}
        >
          {t('ai:conversations.open')}
        </Button>
        {!empty && (
          <Button size="sm" variant="ghost" leftIcon={<SquarePen />} className="max-lg:hidden" onClick={newConversation}>
            {t('ai:assistant.newConversation')}
          </Button>
        )}
      </div>
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {empty ? (
          <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col px-4 py-5 sm:justify-center sm:px-6 sm:py-8">
            <AiMark size="lg" className="max-sm:hidden" />
            <h2 className="text-ink text-lg sm:mt-4 font-semibold">{t('ai:assistant.empty.title')}</h2>
            <p className="text-muted mt-1 max-w-xl text-sm text-pretty">
              {t('ai:assistant.empty.text')}
            </p>
            {error ? (
              <AiError error={error} className="mt-5" />
            ) : (
              <ul className="mt-5 grid gap-2 sm:grid-cols-2">
                {starters.map(({ key, icon: Icon, action, phoneHidden }) => (
                  <li key={key} className={cn(phoneHidden && 'max-sm:hidden')}>
                    <button
                      type="button"
                      disabled={disabled || exhausted}
                      onClick={() => ask(t(`ai:assistant.starters.${key}`))}
                      className="border-line hover:border-line-strong hover:bg-subtle group flex h-full w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Icon aria-hidden className="text-muted size-4 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="text-ink block text-sm">{t(`ai:assistant.starters.${key}`)}</span>
                        {action && (
                          <span className="text-faint mt-0.5 block text-xs">{t('ai:assistant.startersAction')}</span>
                        )}
                      </span>
                      <ArrowUp
                        aria-hidden
                        className="text-faint size-4 shrink-0 rotate-45 opacity-0 transition-opacity group-hover:opacity-100"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <ol
            aria-label={t('ai:assistant.conversation')}
            aria-live="polite"
            aria-busy={streaming}
            className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-5 sm:px-6 sm:py-6"
          >
            {messages.map((message, i) => {
              const isLast = i === messages.length - 1;
              if (message.role === 'user') {
                return (
                  <li key={i} className="flex justify-end pl-10">
                    <span className="sr-only">{t('ai:assistant.youAsked')}</span>
                    <p className="bg-subtle text-ink max-w-full rounded-2xl rounded-br-md px-3.5 py-2 text-sm leading-6 whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {message.content}
                    </p>
                  </li>
                );
              }
              const live = isLast && streaming;
              const steps = message.steps ?? [];
              return (
                <li key={i} className="flex gap-3">
                  <AiMark className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-muted mb-1 text-xs font-medium">{t('ai:assistant.name')}</p>
                    <AssistantSteps steps={steps} contentLength={message.content.length} live={live} />
                    {message.content ? (
                      <Markdown className={cn(live && 'ai-streaming')}>{message.content}</Markdown>
                    ) : live && steps.length === 0 ? (
                      <p role="status" className="text-muted flex items-center gap-2 text-sm leading-6">
                        <span aria-hidden className="bg-accent-ink size-2 animate-pulse rounded-full" />
                        {t('ai:assistant.thinking')}
                      </p>
                    ) : null}
                    {message.proposal && (
                      <ProposalCard
                        proposal={message.proposal}
                        projectId={project.id}
                        conversationId={conversationId}
                        canManage={canManage}
                      />
                    )}
                    {isLast && stopped && (
                      <p className="text-faint mt-2 text-xs">{t('ai:assistant.stopped')}</p>
                    )}
                    {!live && message.content && (
                      <AnswerActions
                        content={message.content}
                        onRegenerate={isLast ? () => assistant.regenerate(project.id) : undefined}
                      />
                    )}
                  </div>
                </li>
              );
            })}
            {error && (
              <li>
                <AiError error={error} onRetry={() => assistant.regenerate(project.id)} />
              </li>
            )}
          </ol>
        )}
      </div>

      <form
        className="border-line border-t px-3 pt-2.5 pb-2.5 sm:px-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="mx-auto w-full max-w-3xl">
          <div
            className={cn(
              'border-line-strong bg-surface flex items-end gap-1.5 rounded-xl border py-1 pr-1 pl-3 shadow-xs transition-[border-color,box-shadow] duration-150',
              'focus-within:border-brand focus-within:ring-halo focus-within:ring-3',
            )}
          >
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              disabled={disabled}
              onChange={(e) => changeDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                if (window.matchMedia('(pointer: coarse)').matches) return;
                e.preventDefault();
                submit();
              }}
              placeholder={
                disabled ? t('ai:usage.disabled') : t('ai:assistant.placeholder')
              }
              aria-label={t('ai:assistant.inputLabel')}
              aria-invalid={tooLong || undefined}
              className="text-ink placeholder:text-faint min-h-9 min-w-0 flex-1 resize-none bg-transparent py-2 text-sm leading-5 outline-none disabled:cursor-not-allowed"
            />
            {streaming ? (
              <button
                type="button"
                onClick={() => assistant.stop(project.id)}
                aria-label={t('ai:assistant.stop')}
                title={t('ai:assistant.stop')}
                className="bg-ink text-canvas flex size-9 shrink-0 items-center justify-center rounded-lg transition-opacity hover:opacity-85"
              >
                <Square aria-hidden className="size-3.5" fill="currentColor" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSend}
                aria-label={t('ai:assistant.send')}
                title={t('ai:assistant.send')}
                className={cn(
                  'flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors duration-150',
                  canSend ? 'bg-brand text-on-brand hover:bg-brand-hover' : 'bg-subtle text-faint cursor-not-allowed',
                )}
              >
                <ArrowUp aria-hidden className="size-[18px]" />
              </button>
            )}
          </div>
          <div className="mt-1.5 flex min-h-6 items-center justify-between gap-3 px-1">
            <p className={cn('min-w-0 text-xs text-pretty', tooLong ? 'text-danger-ink' : 'text-faint')}>
              {tooLong
                ? t('ai:assistant.tooLong', { max: MAX_QUESTION })
                : waiting || streaming
                  ? t('ai:assistant.streamingHint')
                  : t('ai:assistant.disclaimer')}
            </p>
          </div>
        </div>
      </form>
      </div>
    </div>
  );
}
