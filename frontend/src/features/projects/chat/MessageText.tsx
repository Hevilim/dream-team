import { Fragment, type ReactNode } from 'react';
import type { UserPublic } from '@/api';
import { cn } from '@/lib/cn';
import { displayName } from '@/lib/user';
import { linkify } from '../collab/text';

const MENTION_RE = /(^|[^\w@.])@([A-Za-z0-9_]{2,40})\b/g;

/** Mention tokens in a body that match the given usernames (plus `@ai`). */
export function mentionedUsernames(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(MENTION_RE)) out.push((m[2] as string).toLowerCase());
  return out;
}

/** True when the body calls the AI (`@ai` as a standalone token, like the server checks). */
export function callsAi(body: string): boolean {
  return mentionedUsernames(body).includes('ai');
}

/**
 * Message text: links become anchors, `@username` of a mentioned member (and `@ai`) becomes a
 * chip. Everything stays React text, so user content can never inject markup.
 */
export function MessageText({
  body,
  mentions,
  own,
  myId,
}: {
  body: string;
  mentions: UserPublic[];
  own: boolean;
  myId: string | undefined;
}) {
  const linkClass = cn(
    'underline underline-offset-2 hover:no-underline',
    own ? 'text-on-brand' : 'text-brand-ink',
  );
  const byName = new Map(mentions.map((u) => [u.username.toLowerCase(), u]));
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const m of body.matchAll(MENTION_RE)) {
    const name = (m[2] as string).toLowerCase();
    const user = byName.get(name);
    if (!user && name !== 'ai') continue;
    const start = m.index + (m[1] as string).length;
    if (start > last)
      out.push(<Fragment key={key++}>{linkify(body.slice(last, start), linkClass)}</Fragment>);
    const isMe = user?.id === myId;
    out.push(
      <span
        key={key++}
        title={user ? displayName(user) : undefined}
        className={cn(
          'rounded-[5px] px-1 py-px font-medium whitespace-nowrap',
          own
            ? 'bg-on-brand/15 text-on-brand'
            : isMe
              ? 'bg-accent text-on-accent'
              : 'bg-brand-soft text-brand-ink',
        )}
      >
        @{user ? user.username : 'ai'}
      </span>,
    );
    last = start + 1 + name.length;
  }
  if (last < body.length) out.push(<Fragment key={key}>{linkify(body.slice(last), linkClass)}</Fragment>);
  return <>{out}</>;
}
