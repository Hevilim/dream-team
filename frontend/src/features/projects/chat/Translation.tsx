import { Languages } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { isApiError, useMessageTranslation, type Message } from '@/api';
import { Skeleton } from '@/components/ui';
import { isLang } from '@/i18n/languages';
import { cn } from '@/lib/cn';
import { plainDashes } from '../collab/text';

/** "Translated from Kazakh": one full sentence per known language, a generic one otherwise. */
function useSourceLabel() {
  const { t } = useTranslation();
  return (source: string) =>
    isLang(source) ? t(`chat:translate.from.${source}`) : t('chat:translate.fromOther');
}

/** The reader's interface-language translation, shown under the original text. */
export function Translation({
  message,
  own,
  onClose,
}: {
  message: Message;
  own: boolean;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const target = isLang(i18n.language) ? i18n.language : 'en';
  const query = useMessageTranslation(message.id, target, true);
  const sourceLabel = useSourceLabel();

  // Quota / AI outages are not worth an error state: say it once, quietly, and fold away.
  const quiet =
    query.isError &&
    isApiError(query.error) &&
    ['ai_limit_reached', 'ai_unavailable', 'ai_disabled'].includes(query.error.code);
  useEffect(() => {
    if (!query.isError) return;
    const timer = window.setTimeout(onClose, 4000);
    return () => window.clearTimeout(timer);
  }, [query.isError, onClose]);

  const muted = own ? 'text-on-brand/75' : 'text-muted';
  return (
    <div
      className={cn('mt-1.5 border-t pt-1.5 whitespace-pre-wrap', own ? 'border-on-brand/20' : 'border-line')}
      aria-live="polite"
    >
      {query.isPending ? (
        <span role="status" className="flex flex-col gap-1 py-0.5">
          <span className="sr-only">{t('chat:translate.loading')}</span>
          <Skeleton className={cn('h-3 w-40 max-w-full', own && 'bg-on-brand/20')} />
          <Skeleton className={cn('h-3 w-24', own && 'bg-on-brand/20')} />
        </span>
      ) : query.isError ? (
        <span className={cn('text-xs', muted)}>
          {quiet && isApiError(query.error) && query.error.code === 'ai_limit_reached'
            ? t('chat:translate.limit')
            : t('chat:translate.unavailable')}
        </span>
      ) : query.data.source_lang === target ? (
        <span className={cn('text-xs', muted)}>{t('chat:translate.same')}</span>
      ) : (
        <>
          <span className="block">{plainDashes(query.data.text)}</span>
          <span className={cn('mt-1 flex flex-wrap items-center gap-x-2 text-[11px]', muted)}>
            <Languages aria-hidden className="size-3" />
            {sourceLabel(query.data.source_lang)}
            <button
              type="button"
              onClick={onClose}
              className="font-medium underline-offset-2 hover:underline"
            >
              {t('chat:translate.showOriginal')}
            </button>
          </span>
        </>
      )}
    </div>
  );
}
