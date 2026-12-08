import { BarChart3, Check, Lock } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Poll } from '@/api';
import { AvatarStack, Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatPercent } from '@/lib/format';
import { displayName } from '@/lib/user';
import { useChatActions } from './context';

/**
 * A poll inside the chat. Before I vote (and while it is open) the options are buttons;
 * afterwards, or when it is closed, everyone sees the results with voters.
 */
export function PollCard({ poll }: { poll: Poll }) {
  const { t } = useTranslation();
  const { myId, canManage, vote, closePoll } = useChatActions();
  const myChoice = poll.options.filter((o) => o.voters.some((u) => u.id === myId)).map((o) => o.id);
  const voted = myChoice.length > 0;
  const [changing, setChanging] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const showResults = poll.closed || (voted && !changing);
  const canClose = !poll.closed && (poll.created_by.id === myId || canManage);
  const maxVotes = Math.max(1, ...poll.options.map((o) => o.votes));

  const pick = (optionId: string) => {
    if (!poll.multiple) {
      vote(poll, [optionId]);
      setChanging(false);
      return;
    }
    setDraft((d) => (d.includes(optionId) ? d.filter((x) => x !== optionId) : [...d, optionId]));
  };

  return (
    <div className="border-line bg-surface text-ink w-[min(22rem,100%)] rounded-xl border p-3 sm:p-3.5">
      <div className="flex items-start gap-2">
        <BarChart3 aria-hidden className="text-muted mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-5 font-semibold [overflow-wrap:anywhere]">{poll.question}</p>
          <p className="text-muted mt-0.5 text-xs">
            {poll.closed
              ? t('chat:poll.closedMeta', { count: poll.total_voters })
              : t(poll.multiple ? 'chat:poll.multipleMeta' : 'chat:poll.singleMeta', {
                  count: poll.total_voters,
                })}
          </p>
        </div>
        {poll.closed && (
          <span className="bg-neutral-soft text-neutral-ink inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium">
            <Lock aria-hidden className="size-3" />
            {t('chat:poll.closed')}
          </span>
        )}
      </div>

      {showResults ? (
        <ul className="mt-3 flex flex-col gap-2.5" aria-label={t('chat:poll.results')}>
          {poll.options.map((o) => {
            const share = poll.total_voters ? o.votes / poll.total_voters : 0;
            const mine = myChoice.includes(o.id);
            const leading = poll.closed && o.votes === maxVotes && o.votes > 0;
            return (
              <li key={o.id}>
                <div className="flex items-baseline gap-2 text-[13px]">
                  <span className={cn('min-w-0 flex-1 [overflow-wrap:anywhere]', leading && 'font-semibold')}>
                    {mine && <Check aria-label={t('chat:poll.yourVote')} className="text-ink mr-1 inline size-3.5 align-[-2px]" />}
                    {o.text}
                  </span>
                  <span className="tabular text-muted shrink-0 text-xs">
                    {formatPercent(share * 100)} · {o.votes}
                  </span>
                </div>
                <div className="bg-subtle mt-1 h-2 overflow-hidden rounded-full">
                  <div
                    className={cn(
                      'h-full rounded-full transition-[width] duration-300',
                      mine ? 'bg-brand' : 'bg-line-strong',
                    )}
                    style={{ width: `${Math.round(share * 100)}%` }}
                  />
                </div>
                {o.voters.length > 0 && (
                  <div className="mt-1 flex items-center gap-1.5" title={o.voters.map(displayName).join(', ')}>
                    <AvatarStack users={o.voters} max={5} size="xs" />
                    <span className="sr-only">{o.voters.map(displayName).join(', ')}</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div
          role={poll.multiple ? 'group' : 'radiogroup'}
          aria-label={poll.question}
          className="mt-3 flex flex-col gap-1.5"
        >
          {poll.options.map((o) => {
            const checked = poll.multiple ? draft.includes(o.id) : myChoice.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                role={poll.multiple ? 'checkbox' : 'radio'}
                aria-checked={checked}
                onClick={() => pick(o.id)}
                className={cn(
                  'flex min-h-10 items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-[13px] transition-colors',
                  checked ? 'border-brand bg-brand-soft' : 'border-line hover:bg-hover',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'flex size-4 shrink-0 items-center justify-center border',
                    poll.multiple ? 'rounded-[4px]' : 'rounded-full',
                    checked ? 'border-brand bg-brand text-on-brand' : 'border-line-strong',
                  )}
                >
                  {checked && <Check className="size-3" />}
                </span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{o.text}</span>
              </button>
            );
          })}
          {poll.multiple && (
            <Button
              size="sm"
              variant="primary"
              className="mt-1 self-start"
              disabled={draft.length === 0}
              onClick={() => {
                vote(poll, draft);
                setChanging(false);
              }}
            >
              {t('chat:poll.vote')}
            </Button>
          )}
        </div>
      )}

      {(voted || canClose || changing) && (
        <div className="border-line mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2.5">
          {voted && !poll.closed && !changing && (
            <button
              type="button"
              className="text-muted hover:text-ink min-h-6 text-xs font-medium hover:underline"
              onClick={() => {
                setDraft(myChoice);
                setChanging(true);
              }}
            >
              {t('chat:poll.change')}
            </button>
          )}
          {changing && (
            <>
              <button
                type="button"
                className="text-muted hover:text-ink min-h-6 text-xs font-medium hover:underline"
                onClick={() => setChanging(false)}
              >
                {t('common:cancel')}
              </button>
              <button
                type="button"
                className="text-muted hover:text-ink min-h-6 text-xs font-medium hover:underline"
                onClick={() => {
                  vote(poll, []);
                  setChanging(false);
                }}
              >
                {t('chat:poll.retract')}
              </button>
            </>
          )}
          {canClose && (
            <button
              type="button"
              className="text-muted hover:text-ink ml-auto min-h-6 text-xs font-medium hover:underline"
              onClick={() => closePoll(poll)}
            >
              {t('chat:poll.close')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
