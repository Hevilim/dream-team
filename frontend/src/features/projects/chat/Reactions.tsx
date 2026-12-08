import { SmilePlus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { REACTION_EMOJI, type MessageReaction } from '@/api';
import { Popover, PopoverContent, PopoverTrigger, Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';
import { displayName } from '@/lib/user';

/** "Aliya, Timur and 2 more" for a reaction tooltip. */
export function useReactorNames() {
  const { t } = useTranslation();
  return (reaction: MessageReaction, myId: string | undefined) => {
    const names = reaction.users.map((u) => (u.id === myId ? t('common:you') : displayName(u)));
    if (names.length <= 3) return names.join(', ');
    return t('chat:reactions.andMore', { names: names.slice(0, 3).join(', '), count: names.length - 3 });
  };
}

/** Grouped reaction chips under a message: tap toggles mine, hover lists who reacted. */
export function ReactionChips({
  reactions,
  own,
  myId,
  onToggle,
}: {
  reactions: MessageReaction[];
  own: boolean;
  myId: string | undefined;
  onToggle: (emoji: string) => void;
}) {
  const { t } = useTranslation();
  const names = useReactorNames();
  if (reactions.length === 0) return null;
  return (
    <ul
      aria-label={t('chat:reactions.label')}
      className={cn('mt-1 flex flex-wrap gap-1', own ? 'justify-end' : 'justify-start')}
    >
      {reactions.map((r) => {
        const mine = r.users.some((u) => u.id === myId);
        return (
          <li key={r.emoji}>
            <Tooltip content={names(r, myId)}>
              <button
                type="button"
                onClick={() => onToggle(r.emoji)}
                aria-pressed={mine}
                aria-label={t('chat:reactions.chip', { emoji: r.emoji, count: r.count, names: names(r, myId) })}
                className={cn(
                  'flex h-7 items-center gap-1 rounded-full border px-2 text-[13px] leading-none transition-colors',
                  mine
                    ? 'border-brand-ink/30 bg-brand-soft text-brand-ink'
                    : 'border-line bg-surface text-muted hover:bg-hover hover:text-ink',
                )}
              >
                <span aria-hidden className="text-[15px]">
                  {r.emoji}
                </span>
                <span className="tabular font-medium">{r.count}</span>
              </button>
            </Tooltip>
          </li>
        );
      })}
    </ul>
  );
}

/** Row of the fixed reaction set. */
export function EmojiRow({
  onPick,
  mine,
  size = 'md',
  className,
}: {
  onPick: (emoji: string) => void;
  mine: Set<string>;
  size?: 'md' | 'lg';
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={t('chat:reactions.pick')} className={cn('flex items-center gap-0.5', className)}>
      {REACTION_EMOJI.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onPick(emoji)}
          aria-pressed={mine.has(emoji)}
          aria-label={emoji}
          className={cn(
            'flex items-center justify-center rounded-full transition-[background-color,transform] duration-150 hover:scale-110',
            size === 'lg' ? 'size-11 text-2xl' : 'size-8 text-lg',
            mine.has(emoji) ? 'bg-brand-soft' : 'hover:bg-hover',
          )}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

/** Hover-bar button that opens the full reaction set. */
export function ReactionPicker({
  mine,
  onPick,
  side = 'top',
  align = 'center',
}: {
  mine: Set<string>;
  onPick: (emoji: string) => void;
  side?: 'top' | 'bottom';
  align?: 'start' | 'center' | 'end';
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip content={t('chat:reactions.add')}>
        <PopoverTrigger
          aria-label={t('chat:reactions.add')}
          className="text-muted hover:bg-hover hover:text-ink flex size-7 items-center justify-center rounded-md data-[state=open]:bg-hover"
        >
          <SmilePlus className="size-4" />
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent side={side} align={align} className="w-auto rounded-full p-1">
        <EmojiRow
          mine={mine}
          onPick={(emoji) => {
            onPick(emoji);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
