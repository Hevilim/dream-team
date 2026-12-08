import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { UserPublic } from '@/api';
import { displayName } from '@/lib/user';
import { useRealtimeEvent } from '@/realtime';
import { AiMark } from '../collab/AiMark';

/** A typing event shows for this long unless another arrives (server throttles to 1 per 3 s). */
const TYPING_TTL_MS = 4500;
/** The bot sends no "stopped" event: give up after this long without its message. */
const AI_TTL_MS = 90_000;

/** Who is typing in this chat right now, and whether the AI is writing an answer. */
export function useTypingState(projectId: string, myId: string | undefined) {
  const [typing, setTyping] = useState<Record<string, { user: UserPublic; until: number }>>({});
  const [aiUntil, setAiUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useRealtimeEvent('typing', ({ project_id, user }) => {
    if (project_id !== projectId || user.id === myId) return;
    setTyping((m) => ({ ...m, [user.id]: { user, until: Date.now() + TYPING_TTL_MS } }));
    setNow(Date.now());
  });
  useRealtimeEvent('ai.typing', ({ project_id }) => {
    if (project_id !== projectId) return;
    setAiUntil(Date.now() + AI_TTL_MS);
    setNow(Date.now());
  });
  useRealtimeEvent('message.new', ({ project_id, message }) => {
    if (project_id !== projectId) return;
    if (message.kind === 'ai' || (message.kind === 'system' && message.body.includes('ai_error')))
      setAiUntil(0);
    setTyping((m) => {
      if (!m[message.sender.id]) return m;
      const next = { ...m };
      delete next[message.sender.id];
      return next;
    });
  });

  const active = Object.values(typing).filter((x) => x.until > now);
  const ai = aiUntil > now;
  const pending = active.length > 0 || ai;
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [pending]);

  return { users: active.map((x) => x.user), ai };
}

function Dots() {
  return (
    <span aria-hidden className="chat-typing-dots inline-flex items-center gap-0.5">
      <span />
      <span />
      <span />
    </span>
  );
}

/** "Aliya is typing…" pill floating over the bottom of the message list. */
export function TypingIndicator({ users, ai }: { users: UserPublic[]; ai: boolean }) {
  const { t } = useTranslation();
  const names = users.map((u) => displayName(u).split(' ')[0] ?? displayName(u));
  let text = '';
  if (names.length === 1) text = t('chat:typing.one', { name: names[0] });
  else if (names.length === 2) text = t('chat:typing.two', { a: names[0], b: names[1] });
  else if (names.length > 2)
    text = t('chat:typing.many', { a: names[0], b: names[1], count: names.length - 2 });

  if (!ai && !text) return null;
  return (
    <div className="text-muted border-line bg-surface flex max-w-[calc(100%-1.5rem)] items-center gap-3 overflow-hidden rounded-full border px-3 py-1 text-xs shadow-xs">
      {ai && (
        <span className="flex min-w-0 items-center gap-1.5">
          <AiMark size="sm" className="size-4 rounded-[4px] [&>svg]:size-2.5" />
          <span className="truncate">{t('chat:typing.ai')}</span>
          <Dots />
        </span>
      )}
      {text && (
        <span className="flex min-w-0 items-center gap-1.5">
          <Dots />
          <span className="truncate">{text}</span>
        </span>
      )}
    </div>
  );
}
