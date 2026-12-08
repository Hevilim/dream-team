import { SendHorizontal } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { MAX_MESSAGE_LENGTH } from '@/api';
import { Kbd } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';

/** Unsent text per project, kept while the user moves between tabs (this session only). */
const drafts = new Map<string, string>();
const MAX_HEIGHT = 168;

export interface ComposerProps {
  projectId: string;
  onSend: (body: string) => void;
  /** Called when the field grows, so the list can stay pinned to the bottom. */
  onResize?: () => void;
}

/** Multi-line, auto-growing message field. Enter sends (Shift+Enter = new line) on keyboards. */
export function Composer({ projectId, onSend, onResize }: ComposerProps) {
  const { t } = useTranslation();
  const [value, setValue] = useState(() => drafts.get(projectId) ?? '');
  const ref = useRef<HTMLTextAreaElement>(null);
  const length = value.trim().length;
  const tooLong = length > MAX_MESSAGE_LENGTH;
  const canSend = length > 0 && !tooLong;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
    el.style.overflowY = el.scrollHeight > MAX_HEIGHT ? 'auto' : 'hidden';
    onResize?.();
  }, [value, onResize]);

  const change = (next: string) => {
    setValue(next);
    if (next) drafts.set(projectId, next);
    else drafts.delete(projectId);
  };

  const submit = () => {
    if (!canSend) return;
    onSend(value.trim());
    change('');
    ref.current?.focus();
  };

  return (
    <form
      className="border-line bg-surface border-t px-3 pt-2.5 pb-2.5 sm:px-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div
        className={cn(
          'border-line-strong bg-surface flex items-end gap-1.5 rounded-xl border py-1 pr-1 pl-3 shadow-xs transition-[border-color,box-shadow] duration-150',
          'focus-within:border-brand focus-within:ring-brand/20 focus-within:ring-3',
          tooLong &&
            'border-danger-solid focus-within:border-danger-solid focus-within:ring-danger-solid/20',
        )}
      >
        <textarea
          ref={ref}
          rows={1}
          value={value}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            // On touch keyboards Enter makes a new line; the button sends.
            if (window.matchMedia('(pointer: coarse)').matches) return;
            e.preventDefault();
            submit();
          }}
          placeholder={t('chat:composer.placeholder')}
          aria-label={t('chat:composer.label')}
          aria-invalid={tooLong || undefined}
          aria-describedby={tooLong ? 'chat-composer-limit' : undefined}
          enterKeyHint="enter"
          className="text-ink placeholder:text-faint min-h-9 min-w-0 flex-1 resize-none bg-transparent py-2 text-sm leading-5 outline-none"
        />
        <button
          type="submit"
          disabled={!canSend}
          aria-label={t('chat:composer.send')}
          title={t('chat:composer.send')}
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors duration-150',
            canSend
              ? 'bg-brand text-on-brand hover:bg-brand-hover'
              : 'bg-subtle text-faint cursor-not-allowed',
          )}
        >
          <SendHorizontal className="size-[18px]" />
        </button>
      </div>
      <div
        className={cn(
          'mt-1.5 flex min-h-4 items-center justify-between gap-3 px-1',
          length <= MAX_MESSAGE_LENGTH - 400 && 'pointer-coarse:hidden',
        )}
      >
        <p className="text-faint hidden text-xs pointer-fine:block">
          <Trans i18nKey="chat:composer.hint" components={{ k: <Kbd>{''}</Kbd> }} />
        </p>
        {length > MAX_MESSAGE_LENGTH - 400 && (
          <p
            id="chat-composer-limit"
            role={tooLong ? 'alert' : undefined}
            className={cn('tabular ml-auto text-xs', tooLong ? 'text-danger-ink' : 'text-muted')}
          >
            {tooLong
              ? t('chat:composer.tooLong', {
                  count: length - MAX_MESSAGE_LENGTH,
                  formatted: formatNumber(length - MAX_MESSAGE_LENGTH),
                })
              : t('chat:composer.counter', {
                  used: formatNumber(length),
                  max: formatNumber(MAX_MESSAGE_LENGTH),
                })}
          </p>
        )}
      </div>
    </form>
  );
}
