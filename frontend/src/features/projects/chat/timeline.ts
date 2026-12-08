import type { Message } from '@/api';

/** A message typed by the user that the server has not confirmed yet. */
export interface PendingMessage {
  tempId: string;
  body: string;
  createdAt: string;
  status: 'sending' | 'failed';
}

export type TimelineItem =
  | { type: 'day'; key: string; date: string }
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

/** Flat render list: day separators + messages annotated with their position in a group. */
export function buildTimeline(
  messages: Message[],
  pending: PendingMessage[],
  myId: string | undefined,
): TimelineItem[] {
  const items: TimelineItem[] = [];
  let lastDay = '';
  let prev: Message | null = null;

  messages.forEach((message, i) => {
    const day = dayKey(message.created_at);
    if (day !== lastDay) {
      items.push({ type: 'day', key: `day-${day}`, date: message.created_at });
      lastDay = day;
      prev = null;
    }
    const sameRun = (a: Message | null | undefined, b: Message | null | undefined) =>
      Boolean(
        a &&
        b &&
        a.sender.id === b.sender.id &&
        dayKey(a.created_at) === dayKey(b.created_at) &&
        Math.abs(Date.parse(b.created_at) - Date.parse(a.created_at)) < GROUP_WINDOW_MS,
      );
    items.push({
      type: 'message',
      key: message.id,
      message,
      own: message.sender.id === myId,
      first: !sameRun(prev, message),
      last: !sameRun(message, messages[i + 1]),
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
