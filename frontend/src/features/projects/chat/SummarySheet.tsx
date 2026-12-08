import { Check, CircleCheckBig, Copy, ListChecks, RotateCw, ScrollText } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { isApiError, type AiChatSummary } from '@/api';
import { Alert, Button, EmptyState, Sheet, SkeletonText, toast } from '@/components/ui';
import { useIsDesktop } from '@/lib/hooks';
import { AiMark } from '../collab/AiMark';
import { copyText, plainDashes } from '../collab/text';

export interface SummarySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  summary: AiChatSummary | undefined;
  isPending: boolean;
  error: unknown;
  onGenerate: () => void;
}

function Section({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="mt-5 first:mt-0">
      <h3 className="text-ink flex items-center gap-2 text-[13px] font-semibold">
        <span aria-hidden className="text-muted [&>svg]:size-4">
          {icon}
        </span>
        {title}
      </h3>
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** AI digest of the latest chat messages: summary, action items, decisions + copy. */
export function SummarySheet({
  open,
  onOpenChange,
  summary: raw,
  isPending,
  error,
  onGenerate,
}: SummarySheetProps) {
  const { t } = useTranslation();
  const isDesktop = useIsDesktop();
  // AI text follows the house style too: no em / en dashes.
  const summary = raw && {
    summary: plainDashes(raw.summary),
    action_items: raw.action_items.map(plainDashes),
    decisions: raw.decisions.map(plainDashes),
  };
  const [copied, setCopied] = useState(false);

  const isEmpty =
    summary !== undefined &&
    !summary.summary.trim() &&
    summary.action_items.length === 0 &&
    summary.decisions.length === 0;
  const hasResult = summary !== undefined && !isEmpty && !isPending && !error;

  const copy = async () => {
    if (!summary) return;
    const list = (items: string[]) => items.map((item) => `• ${item}`).join('\n');
    const parts = [`${t('chat:summary.sections.summary')}\n${summary.summary.trim()}`];
    if (summary.action_items.length)
      parts.push(`${t('chat:summary.sections.actions')}\n${list(summary.action_items)}`);
    if (summary.decisions.length)
      parts.push(`${t('chat:summary.sections.decisions')}\n${list(summary.decisions)}`);
    if (await copyText(parts.join('\n\n'))) {
      setCopied(true);
      toast.success(t('chat:summary.copied'));
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      toast.error(t('chat:summary.copyFailed'));
    }
  };

  const errorCode = isApiError(error) ? error.code : null;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      side={isDesktop ? 'right' : 'bottom'}
      title={
        <span className="flex items-center gap-2.5">
          <AiMark />
          {t('chat:summary.title')}
        </span>
      }
      description={t('chat:summary.description')}
      footer={
        hasResult ? (
          <>
            <Button variant="ghost" leftIcon={<RotateCw />} onClick={onGenerate}>
              {t('chat:summary.regenerate')}
            </Button>
            <Button
              variant="primary"
              leftIcon={copied ? <Check /> : <Copy />}
              onClick={() => void copy()}
            >
              {copied ? t('common:copied') : t('chat:summary.copy')}
            </Button>
          </>
        ) : undefined
      }
    >
      {isPending ? (
        <div role="status" aria-busy="true" className="pt-1">
          <p className="text-muted text-sm">{t('chat:summary.loading')}</p>
          <SkeletonText lines={4} className="mt-4" />
          <SkeletonText lines={3} className="mt-6" />
        </div>
      ) : error ? (
        <div className="flex flex-col items-start gap-3 pt-1">
          <Alert
            tone={errorCode === 'ai_limit_reached' ? 'warning' : 'danger'}
            title={
              errorCode === 'ai_limit_reached'
                ? t('chat:summary.errors.limitTitle')
                : errorCode === 'ai_unavailable'
                  ? t('chat:summary.errors.unavailableTitle')
                  : t('chat:summary.errors.genericTitle')
            }
          >
            {errorCode === 'ai_limit_reached'
              ? t('chat:summary.errors.limitText')
              : errorCode === 'ai_unavailable'
                ? t('chat:summary.errors.unavailableText')
                : t('chat:summary.errors.genericText')}
          </Alert>
          {errorCode !== 'ai_limit_reached' && (
            <Button leftIcon={<RotateCw />} onClick={onGenerate}>
              {t('common:retry')}
            </Button>
          )}
        </div>
      ) : isEmpty ? (
        <EmptyState
          size="compact"
          icon={<ScrollText />}
          title={t('chat:summary.empty.title')}
          description={t('chat:summary.empty.text')}
        />
      ) : summary ? (
        <div className="pt-1">
          <Section icon={<ScrollText />} title={t('chat:summary.sections.summary')}>
            <p className="text-ink text-sm leading-6 whitespace-pre-wrap">{summary.summary}</p>
          </Section>
          <Section icon={<ListChecks />} title={t('chat:summary.sections.actions')}>
            {summary.action_items.length ? (
              <ul className="flex flex-col gap-2">
                {summary.action_items.map((item, i) => (
                  <li key={i} className="text-ink flex gap-2.5 text-sm leading-5">
                    <span
                      aria-hidden
                      className="border-line-strong mt-0.5 size-4 shrink-0 rounded-[5px] border"
                    />
                    <span className="min-w-0">{item}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted text-sm">{t('chat:summary.noActions')}</p>
            )}
          </Section>
          <Section icon={<CircleCheckBig />} title={t('chat:summary.sections.decisions')}>
            {summary.decisions.length ? (
              <ul className="flex flex-col gap-2">
                {summary.decisions.map((item, i) => (
                  <li key={i} className="text-ink flex gap-2.5 text-sm leading-5">
                    <Check aria-hidden className="text-success-ink mt-0.5 size-4 shrink-0" />
                    <span className="min-w-0">{item}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted text-sm">{t('chat:summary.noDecisions')}</p>
            )}
          </Section>
          <p className="text-faint border-line mt-6 border-t pt-3 text-xs">
            {t('chat:summary.disclaimer')}
          </p>
        </div>
      ) : null}
    </Sheet>
  );
}
