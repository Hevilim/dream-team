import {
  AlarmClock,
  AtSign,
  CalendarX,
  CircleCheck,
  FolderPlus,
  MailPlus,
  MessageSquareText,
  PencilLine,
  Trophy,
  UserCheck,
  UserMinus,
  UserPlus,
  UserX,
  type LucideIcon,
} from 'lucide-react';
import type { TFunction } from 'i18next';
import { Trans, useTranslation } from 'react-i18next';
import { routes } from '@/app/navigation';
import type { Notification, NotificationType } from '@/api/types';
import type { BadgeTone } from '@/components/ui/Badge';
import { formatDate } from '@/lib/format';
import { displayName } from '@/lib/user';

/** Icon + colour per notification type. */
export const NOTIFICATION_STYLE: Record<NotificationType, { icon: LucideIcon; tone: BadgeTone }> = {
  task_assigned: { icon: UserPlus, tone: 'brand' },
  task_updated: { icon: PencilLine, tone: 'neutral' },
  task_status_changed: { icon: CircleCheck, tone: 'success' },
  deadline_soon: { icon: AlarmClock, tone: 'warning' },
  task_overdue: { icon: CalendarX, tone: 'danger' },
  team_invitation: { icon: MailPlus, tone: 'brand' },
  invitation_accepted: { icon: UserCheck, tone: 'success' },
  invitation_rejected: { icon: UserX, tone: 'neutral' },
  project_added: { icon: FolderPlus, tone: 'brand' },
  team_removed: { icon: UserMinus, tone: 'danger' },
  task_comment: { icon: MessageSquareText, tone: 'neutral' },
  mention: { icon: AtSign, tone: 'brand' },
  achievement_unlocked: { icon: Trophy, tone: 'success' },
};

/** Where a click on the notification leads. */
export function notificationLink(n: Notification): string {
  switch (n.type) {
    case 'task_assigned':
    case 'task_updated':
    case 'task_status_changed':
    case 'deadline_soon':
    case 'task_overdue':
      return routes.taskById(n.data.project_id, n.data.task_id);
    case 'team_invitation':
      return routes.invitations;
    case 'invitation_accepted':
    case 'invitation_rejected':
      return routes.team(n.data.team_id);
    case 'project_added':
      return routes.project(n.data.project_id);
    case 'team_removed':
      return routes.teams;
    // v2: comments and mentions open the task on its Comments tab (a chat mention opens the chat).
    case 'task_comment':
      return routes.taskComments(n.data.project_id, n.data.task_id);
    case 'mention':
      return n.data.where === 'chat' || !n.data.task_id
        ? routes.project(n.data.project_id, 'chat')
        : routes.taskComments(n.data.project_id, n.data.task_id);
    default:
      return routes.app;
  }
}

/** Interpolation values for `notifications:types.<type>`. */
function values(n: Notification, t: TFunction): Record<string, string> {
  const d = n.data as Record<string, unknown>;
  const actor = d.actor as Parameters<typeof displayName>[0] | undefined;
  return {
    task: String(d.task_title ?? ''),
    project: String(d.project_name ?? ''),
    team: String(d.team_name ?? ''),
    actor: displayName(actor),
    status: typeof d.status === 'string' ? t(`common:status.${d.status}`) : '',
  };
}

const known = (n: Notification) => n.type in NOTIFICATION_STYLE;

/** Translation key of the headline (a chat mention reads differently from a task one). */
const typeKey = (n: Notification) =>
  n.type === 'mention' && (n.data.where === 'chat' || !n.data.task_id)
    ? 'notifications:types.mention_chat'
    : `notifications:types.${n.type}`;

/** Localised headline with emphasised names. */
export function NotificationTitle({ notification: n }: { notification: Notification }) {
  const { t } = useTranslation();
  if (!known(n)) return <>{t('notifications:toastTitle')}</>;
  return (
    <Trans
      i18nKey={typeKey(n)}
      values={values(n, t)}
      components={{ b: <span className="text-ink font-semibold" /> }}
    />
  );
}

/** Plain-text headline (toasts, aria-labels). */
export function notificationText(n: Notification, t: TFunction): string {
  if (!known(n)) return t('notifications:toastTitle');
  return t(typeKey(n), values(n, t)).replace(/<\/?b>/g, '');
}

/** Secondary line: what changed / time left / who and where. */
export function notificationDetail(n: Notification, t: TFunction): string {
  const parts: string[] = [];
  switch (n.type) {
    case 'task_updated': {
      const fields = (n.data.changes ?? [])
        .map((f) => t(`notifications:fields.${f}`, { defaultValue: f }))
        .join(', ');
      if (fields) parts.push(t('notifications:details.changed', { fields }));
      break;
    }
    case 'deadline_soon': {
      const hours = Math.round(n.data.hours_left);
      parts.push(
        hours < 1
          ? t('notifications:details.lessThanHour')
          : t('notifications:details.hoursLeft', { count: hours }),
      );
      break;
    }
    case 'task_overdue':
      parts.push(t('notifications:details.wasDue', { date: formatDate(n.data.deadline) }));
      break;
    case 'task_comment':
    case 'mention':
      if (n.data.excerpt) parts.push(t('notifications:details.excerpt', { text: n.data.excerpt }));
      break;
    default:
      break;
  }
  const d = n.data as Record<string, unknown>;
  // The actor is already in the headline for these two types.
  if (
    d.actor &&
    !['invitation_accepted', 'invitation_rejected', 'task_comment', 'mention'].includes(n.type)
  ) {
    parts.push(displayName(d.actor as Parameters<typeof displayName>[0]));
  }
  if (typeof d.project_name === 'string' && n.type !== 'project_added') parts.push(d.project_name);
  return parts.join(' · ');
}
