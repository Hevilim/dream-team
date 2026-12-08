import { createContext, useContext } from 'react';
import type { FileItem, Message, Poll } from '@/api';

/**
 * Everything a message row can ask the chat page to do. The value is created once per page
 * (stable callbacks), so memoised rows do not re-render when the list changes.
 */
export interface ChatActions {
  projectId: string;
  myId: string | undefined;
  canManage: boolean;
  aiEnabled: boolean;
  reply: (message: Message) => void;
  edit: (message: Message) => void;
  remove: (message: Message) => void;
  copy: (message: Message) => void;
  react: (message: Message, emoji: string) => void;
  pin: (message: Message, pinned: boolean) => void;
  /** Scroll to a message (loading older pages when needed) and flash it. */
  jumpTo: (messageId: string) => void;
  openAttachment: (files: FileItem[], fileId: string) => void;
  /** Open the touch action sheet for a message. */
  openSheet: (message: Message) => void;
  vote: (poll: Poll, optionIds: string[]) => void;
  closePoll: (poll: Poll) => void;
}

export const ChatActionsContext = createContext<ChatActions | null>(null);

export function useChatActions(): ChatActions {
  const value = useContext(ChatActionsContext);
  if (!value) throw new Error('useChatActions outside ChatActionsContext');
  return value;
}

/** Rules of contract B for what can be done with a message. */
export function messagePermissions(message: Message, myId: string | undefined, canManage: boolean) {
  const own = message.kind === 'user' && message.sender.id === myId;
  const conversational = message.kind !== 'system';
  return {
    own,
    canEdit: own && !message.poll,
    canDelete: own || canManage,
    canPin: canManage && conversational,
    canReact: conversational,
    canTranslate: conversational && !message.poll && message.body.trim().length > 0,
  };
}
