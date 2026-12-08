import { Copy, Languages, Pencil, Pin, PinOff, Reply, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Message } from '@/api';
import { Sheet } from '@/components/ui';
import { cn } from '@/lib/cn';
import { displayName } from '@/lib/user';
import { messagePermissions, useChatActions } from './context';
import { useMessagePreview } from './Pinned';
import { EmojiRow, useReactorNames } from './Reactions';
import { useTranslateStore } from './translateStore';

/** Touch: long-press on a message opens this sheet (reactions, who reacted, actions). */
export function MessageSheet({
  message,
  onOpenChange,
}: {
  message: Message | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const actions = useChatActions();
  const preview = useMessagePreview();
  const names = useReactorNames();
  const translating = useTranslateStore((s) => (message ? Boolean(s.open[message.id]) : false));
  const toggleTranslate = useTranslateStore((s) => s.toggle);
  if (!message) return null;
  const perms = messagePermissions(message, actions.myId, actions.canManage);
  const mine = new Set(
    message.reactions.filter((r) => r.users.some((u) => u.id === actions.myId)).map((r) => r.emoji),
  );
  const close = () => onOpenChange(false);
  const run = (fn: () => void) => () => {
    close();
    fn();
  };

  const item = (icon: ReactNode, label: string, onClick: () => void, danger = false) => (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          'hover:bg-hover flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-sm [&>svg]:size-[18px]',
          danger ? 'text-danger-ink' : 'text-ink',
        )}
      >
        {icon}
        {label}
      </button>
    </li>
  );

  return (
    <Sheet
      open
      onOpenChange={onOpenChange}
      side="bottom"
      title={displayName(message.sender)}
      description={preview(message).slice(0, 140)}
    >
      <div className="-mx-2 flex flex-col gap-3 px-0 pb-4">
        {perms.canReact && (
          <EmojiRow
            size="lg"
            mine={mine}
            className="justify-between px-1"
            onPick={(emoji) => {
              close();
              actions.react(message, emoji);
            }}
          />
        )}
        {message.reactions.length > 0 && (
          <ul className="border-line flex flex-col gap-1 border-y px-3 py-2.5" aria-label={t('chat:reactions.who')}>
            {message.reactions.map((r) => (
              <li key={r.emoji} className="flex items-start gap-2 text-[13px]">
                <span aria-hidden className="w-6 text-base leading-5">
                  {r.emoji}
                </span>
                <span className="text-muted min-w-0 flex-1">{names(r, actions.myId)}</span>
              </li>
            ))}
          </ul>
        )}
        <ul className="flex flex-col">
          {perms.canReact && item(<Reply />, t('chat:message.reply'), run(() => actions.reply(message)))}
          {message.body.trim() && item(<Copy />, t('chat:message.copy'), run(() => actions.copy(message)))}
          {perms.canTranslate &&
            actions.aiEnabled &&
            item(
              <Languages />,
              translating ? t('chat:translate.hide') : t('chat:translate.action'),
              run(() => toggleTranslate(message.id)),
            )}
          {perms.canEdit && message.body.trim() && item(<Pencil />, t('common:edit'), run(() => actions.edit(message)))}
          {perms.canPin &&
            item(
              message.is_pinned ? <PinOff /> : <Pin />,
              message.is_pinned ? t('chat:pinned.unpin') : t('chat:pinned.pin'),
              run(() => actions.pin(message, !message.is_pinned)),
            )}
          {perms.canDelete && item(<Trash2 />, t('common:delete'), run(() => actions.remove(message)), true)}
        </ul>
      </div>
    </Sheet>
  );
}
