import { CheckCircle2, FolderPlus, LogIn, LogOut } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { parseSystemEvent, type Message, type UserPublic } from '@/api';
import { formatDateTime, formatTime } from '@/lib/format';
import { displayName } from '@/lib/user';
import { AiMark } from '../collab/AiMark';
import { useChatActions } from './context';

/** A centred event line for `kind: 'system'` messages (joins, completed tasks, AI failures). */
export const SystemLine = memo(function SystemLine({ message }: { message: Message }) {
  const { t } = useTranslation();
  const { myId, projectId, jumpTo } = useChatActions();
  const event = parseSystemEvent(message.body);
  if (event.event === 'unknown') return null;

  const who = (user: UserPublic | undefined) =>
    !user ? t('chat:system.someone') : user.id === myId ? t('common:you') : displayName(user);
  const self = 'user' in event && event.user?.id === myId;

  let icon: ReactNode;
  let text: ReactNode;
  switch (event.event) {
    case 'project_created':
      icon = <FolderPlus />;
      text = t(self ? 'chat:system.projectCreatedSelf' : 'chat:system.projectCreated', { name: who(event.user) });
      break;
    case 'member_joined':
      icon = <LogIn />;
      text = t(self ? 'chat:system.memberJoinedSelf' : 'chat:system.memberJoined', { name: who(event.user) });
      break;
    case 'member_left':
      icon = <LogOut />;
      text = t(self ? 'chat:system.memberLeftSelf' : 'chat:system.memberLeft', { name: who(event.user) });
      break;
    case 'task_done': {
      icon = <CheckCircle2 className="text-success-solid" />;
      const title = event.task_title ?? '';
      text = (
        <Trans
          i18nKey={self ? 'chat:system.taskDoneSelf' : 'chat:system.taskDone'}
          values={{ name: who(event.user), title }}
          components={{
            task: event.task_id ? (
              <Link
                to={routes.taskById(projectId, event.task_id)}
                className="text-ink font-medium underline-offset-2 hover:underline"
              />
            ) : (
              <span className="text-ink font-medium" />
            ),
          }}
        />
      );
      break;
    }
    case 'ai_error':
      icon = <AiMark size="sm" className="size-4 rounded-[5px] [&>svg]:size-2.5" />;
      text = (
        <>
          {t(event.code === 'ai_limit_reached' ? 'chat:system.aiLimit' : 'chat:system.aiUnavailable')}
          {event.reply_to && (
            <>
              {' '}
              <button
                type="button"
                onClick={() => jumpTo(event.reply_to as string)}
                className="text-ink font-medium underline-offset-2 hover:underline"
              >
                {t('chat:system.showQuestion')}
              </button>
            </>
          )}
        </>
      );
      break;
  }

  return (
    <li data-message-id={message.id} className="my-2 flex justify-center px-2">
      <p className="text-muted bg-subtle inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs leading-5 [&>svg]:size-3.5 [&>svg]:shrink-0">
        {icon}
        <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
        <time dateTime={message.created_at} title={formatDateTime(message.created_at)} className="text-faint tabular shrink-0">
          {formatTime(message.created_at)}
        </time>
      </p>
    </li>
  );
});
