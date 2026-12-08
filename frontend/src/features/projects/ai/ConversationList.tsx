import { MessagesSquare, SquarePen, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  toastError,
  useAiConversations,
  useDeleteAiConversation,
  type AiConversationSummary,
  type ID,
} from '@/api';
import { ErrorState, IconButton, Skeleton, toast, useConfirm } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatRelative } from '@/lib/format';
import { plainDashes } from '../collab/text';
import { assistant } from './aiStore';

/**
 * My stored conversations with the assistant in this project (newest first). Used as the side
 * list on wide screens and inside a bottom sheet on phones.
 */
export function ConversationList({
  projectId,
  activeId,
  loadingId,
  onOpen,
  onNew,
  className,
}: {
  projectId: ID;
  activeId: ID | null;
  loadingId: ID | null;
  onOpen: (conversation: AiConversationSummary) => void;
  onNew: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const list = useAiConversations(projectId);
  const remove = useDeleteAiConversation(projectId);

  const askDelete = async (conversation: AiConversationSummary) => {
    const ok = await confirm({
      title: t('ai:conversations.delete.title'),
      description: t('ai:conversations.delete.text', { title: plainDashes(conversation.title) }),
      confirmLabel: t('common:delete'),
      tone: 'danger',
      onConfirm: () =>
        remove.mutateAsync(conversation.id).catch((e: unknown) => {
          toastError(e);
          throw e;
        }),
    });
    if (ok) {
      assistant.forget(projectId, conversation.id);
      toast.success(t('ai:conversations.delete.done'));
    }
  };

  const sorted = [...(list.data ?? [])].sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
        <h2 className="text-muted min-w-0 truncate text-xs font-medium">{t('ai:conversations.title')}</h2>
        <IconButton
          size="sm"
          icon={<SquarePen />}
          label={t('ai:assistant.newConversation')}
          onClick={onNew}
          className="-mr-1 shrink-0"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {list.isPending ? (
          <div className="flex flex-col gap-2 px-1 py-1" aria-busy>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-11 w-full rounded-lg" />
            ))}
          </div>
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} size="compact" />
        ) : sorted.length === 0 ? (
          <div className="text-muted flex flex-col items-center gap-2 px-3 py-8 text-center text-[13px]">
            <MessagesSquare aria-hidden className="text-faint size-5" />
            <p className="text-pretty">{t('ai:conversations.empty')}</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {sorted.map((conversation) => {
              const active = conversation.id === activeId;
              return (
                <li key={conversation.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => onOpen(conversation)}
                    aria-current={active || undefined}
                    disabled={loadingId === conversation.id}
                    className={cn(
                      'flex w-full min-w-0 flex-col rounded-lg py-2 pr-10 pl-2.5 text-left transition-colors duration-150 pointer-coarse:min-h-11',
                      active ? 'bg-brand-soft text-brand-ink' : 'hover:bg-hover text-ink',
                      loadingId === conversation.id && 'opacity-60',
                    )}
                  >
                    <span className="w-full truncate text-[13px] font-medium">
                      {plainDashes(conversation.title) || t('ai:conversations.untitled')}
                    </span>
                    <span className={cn('text-xs', active ? 'text-brand-ink/80' : 'text-faint')}>
                      {formatRelative(conversation.updated_at)}
                    </span>
                  </button>
                  <IconButton
                    label={t('ai:conversations.delete.label', { title: plainDashes(conversation.title) })}
                    icon={<Trash2 />}
                    size="sm"
                    variant="danger"
                    noTooltip
                    onClick={() => void askDelete(conversation)}
                    className="absolute top-1/2 right-1 -translate-y-1/2 opacity-100 focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100 pointer-coarse:opacity-100"
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
