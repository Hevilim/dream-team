import type { FileItem, Message, MessageReplyPreview } from '@/api';

/** A message typed by the user that the server has not confirmed yet. */
export interface PendingMessage {
  tempId: string;
  body: string;
  createdAt: string;
  status: 'sending' | 'failed';
  replyTo: MessageReplyPreview | null;
  mentionIds: string[];
  attachments: FileItem[];
}

export type TimelineItem =
  | { type: 'day'; key: string; date: string }
  | { type: 'unread'; key: string }
  | { type: 'system'; key: string; message: Message }
  | {
      type: 'message';
      key: string;
      message: Message;
      own: boolean;
      /** First message of a run by the same author: shows the avatar and name. */
      first: boolean;
      /** Last message of the run: gets the bubble "tail" and extra spacing below. */
      last: boolean;
    }
  | { type: 'pending'; key: string; pending: PendingMessage; first: boolean };

/** Messages by one author less than this far apart are shown as one group. */
const GROUP_WINDOW_MS = 5 * 60_000;

const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

const groupable = (m: Message) => m.kind !== 'system' && !m.poll;

/** Flat render list: day separators, the unread divider and messages annotated with their group. */
export function buildTimeline(
  messages: Message[],
  pending: PendingMessage[],
  myId: string | undefined,
  firstUnreadId?: string | null,
): TimelineItem[] {
  const items: TimelineItem[] = [];
  let lastDay = '';
  let prev: Message | null = null;

  const sameRun = (a: Message | null | undefined, b: Message | null | undefined) =>
    Boolean(
      a &&
      b &&
      groupable(a) &&
      groupable(b) &&
      a.sender.id === b.sender.id &&
      dayKey(a.created_at) === dayKey(b.created_at) &&
      Math.abs(Date.parse(b.created_at) - Date.parse(a.created_at)) < GROUP_WINDOW_MS,
    );

  messages.forEach((message, i) => {
    const day = dayKey(message.created_at);
    if (day !== lastDay) {
      items.push({ type: 'day', key: `day-${day}`, date: message.created_at });
      lastDay = day;
      prev = null;
    }
    if (message.id === firstUnreadId) {
      items.push({ type: 'unread', key: 'unread-divider' });
      prev = null;
    }
    if (message.kind === 'system') {
      items.push({ type: 'system', key: message.id, message });
      prev = null;
      return;
    }
    const next = messages[i + 1];
    items.push({
      type: 'message',
      key: message.id,
      message,
      own: message.kind === 'user' && message.sender.id === myId,
      first: !sameRun(prev, message),
      last: !sameRun(message, next) || next?.id === firstUnreadId,
    });
    prev = message;
  });

  pending.forEach((p, i) => {
    const day = dayKey(p.createdAt);
    if (day !== lastDay) {
      items.push({ type: 'day', key: `day-${day}`, date: p.createdAt });
      lastDay = day;
    }
    items.push({ type: 'pending', key: p.tempId, pending: p, first: i === 0 });
  });
  return items;
}

/**
 * Where the "New messages" divider goes when the chat opens: the oldest of the last `unread`
 * messages written by other people. `null` when everything is read.
 */
export function findFirstUnread(
  messages: Message[],
  unread: number,
  myId: string | undefined,
): string | null {
  if (unread <= 0) return null;
  let seen = 0;
  let candidate: string | null = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as Message;
    if (m.kind === 'system' || m.sender.id === myId) continue;
    candidate = m.id;
    seen++;
    if (seen >= unread) break;
  }
  return candidate;
}
