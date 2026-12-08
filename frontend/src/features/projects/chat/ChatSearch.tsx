import { SearchX } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useMessageSearch, type Message } from '@/api';
import { Avatar, EmptyState, ErrorState, SkeletonList } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { useDebouncedValue } from '@/lib/hooks';
import { displayName } from '@/lib/user';
import { useMessagePreview } from './Pinned';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Snippet around the first match with every match marked. */
function highlight(text: string, q: string): ReactNode[] {
  const words = q.trim().split(/\s+/).filter((w) => w.length >= 2).map(escapeRe);
  if (words.length === 0) return [text];
  const re = new RegExp(`(${words.join('|')})`, 'gi');
  const first = text.search(re);
  const start = first > 60 ? first - 40 : 0;
  const snippet = (start > 0 ? '…' : '') + text.slice(start);
  return snippet.split(re).map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="bg-brand-soft text-ink rounded-[3px] px-0.5">
        {part}
      </mark>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

/** Results of the chat search, shown over the message list. */
export function ChatSearchResults({
  projectId,
  q,
  onPick,
}: {
  projectId: string;
  q: string;
  onPick: (message: Message) => void;
}) {
  const { t } = useTranslation();
  const debounced = useDebouncedValue(q, 250);
  const query = useMessageSearch(projectId, debounced);
  const preview = useMessagePreview();
  const term = debounced.trim();

  let content: ReactNode;
  if (term.length < 2) {
    content = <p className="text-muted px-4 py-6 text-center text-sm">{t('chat:search.hint')}</p>;
  } else if (query.isPending) {
    content = <SkeletonList className="px-4" rows={5} />;
  } else if (query.isError) {
    content = <ErrorState error={query.error} onRetry={() => void query.refetch()} size="compact" />;
  } else if (query.data.length === 0) {
    content = (
      <EmptyState
        size="compact"
        icon={<SearchX />}
        title={t('chat:search.emptyTitle')}
        description={t('chat:search.emptyText', { q: term })}
      />
    );
  } else {
    content = (
      <>
        <p className="text-muted px-4 pt-3 pb-1 text-xs" role="status">
          {query.data.length >= 30 ? t('chat:search.countMax') : t('chat:search.count', { count: query.data.length })}
        </p>
        <ul className="flex flex-col px-1.5 pb-2">
          {query.data.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => onPick(m)}
                className="hover:bg-hover focus-visible:bg-hover flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left"
              >
                <Avatar user={m.sender} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="text-ink truncate text-[13px] font-semibold">{displayName(m.sender)}</span>
                    <span className="text-faint tabular ml-auto shrink-0 text-[11px]">
                      {formatDateTime(m.created_at)}
                    </span>
                  </span>
                  <span className="text-muted line-clamp-2 text-[13px] [overflow-wrap:anywhere]">
                    {highlight(preview(m), term)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <div
      className="bg-surface absolute inset-0 z-20 overflow-y-auto overscroll-contain"
      aria-label={t('chat:search.results')}
      role="region"
    >
      {content}
    </div>
  );
}
