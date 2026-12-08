import {
  CircleCheck,
  ClipboardList,
  ListChecks,
  Printer,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Star,
} from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  useAiReport,
  useAiUsage,
  useGenerateAiReport,
  type AiReport,
  type AiRisk,
  type Project,
} from '@/api';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  HealthBadge,
  LoadingRegion,
  Skeleton,
  SkeletonText,
  toast,
  type BadgeTone,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime, formatPercent, formatRelative } from '@/lib/format';
import { AiMark } from '../collab/AiMark';
import { plainDashes } from '../collab/text';
import { AiError } from './AiError';

const SEVERITY_TONE: Record<AiRisk['severity'], BadgeTone> = {
  high: 'danger',
  medium: 'warning',
  low: 'info',
};
const SEVERITY_ORDER: Record<AiRisk['severity'], number> = { high: 0, medium: 1, low: 2 };
const STALE_AFTER_MS = 24 * 60 * 60_000;

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="print-avoid-break mt-7">
      <h3 className="text-ink flex items-center gap-2 text-sm font-semibold">
        <span aria-hidden className="text-muted [&>svg]:size-4">
          {icon}
        </span>
        {title}
      </h3>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** The report as a document — used on screen and, unchanged, for the print copy. */
function ReportDocument({ report: raw, project }: { report: AiReport; project: Project }) {
  const { t } = useTranslation();
  const report: AiReport = {
    ...raw,
    summary: plainDashes(raw.summary),
    risks: raw.risks.map((risk) => ({
      ...risk,
      title: plainDashes(risk.title),
      reason: plainDashes(risk.reason),
      recommendation: plainDashes(risk.recommendation),
    })),
    highlights: raw.highlights.map(plainDashes),
    next_steps: raw.next_steps.map(plainDashes),
  };
  const risks = [...report.risks].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const { progress } = project;

  return (
    <article>
      <header className="border-line border-b pb-5">
        <p className="text-muted flex items-center gap-2 text-xs font-medium tracking-wide uppercase">
          <AiMark size="sm" />
          {t('ai:report.kicker')}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="text-ink text-xl leading-7 font-semibold">{project.name}</h2>
          <HealthBadge health={report.health} />
        </div>
        <p className="text-muted mt-1 text-[13px]">
          {t('ai:report.generatedAt', { date: formatDateTime(report.generated_at) })}
        </p>
        <dl className="tabular mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-[13px] sm:grid-cols-4">
          {[
            [t('ai:report.facts.progress'), formatPercent(progress.progress_percent)],
            [t('ai:report.facts.tasks'), t('ai:report.facts.tasksValue', { done: progress.done, total: progress.total })],
            [t('ai:report.facts.overdue'), String(progress.overdue)],
            [t('ai:report.facts.deadline'), formatDate(project.deadline)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted text-xs">{label}</dt>
              <dd className="text-ink mt-0.5 text-sm font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      </header>

      <Section icon={<ClipboardList />} title={t('ai:report.sections.summary')}>
        <p className="text-ink max-w-3xl text-sm leading-6 whitespace-pre-wrap">{report.summary}</p>
      </Section>

      <Section icon={<ShieldAlert />} title={t('ai:report.sections.risks')}>
        {risks.length === 0 ? (
          <p className="text-muted text-sm">{t('ai:report.noRisks')}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {risks.map((risk, i) => (
              <li key={i} className="border-line print-avoid-break rounded-xl border p-4">
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
                  <h4 className="text-ink min-w-0 text-sm font-semibold">{risk.title}</h4>
                  <Badge tone={SEVERITY_TONE[risk.severity]} dot>
                    {t(`ai:report.severity.${risk.severity}`)}
                  </Badge>
                </div>
                <dl className="mt-2 grid gap-x-6 gap-y-2 text-sm leading-6 md:grid-cols-2">
                  <div>
                    <dt className="text-muted text-xs font-medium">{t('ai:report.risk.reason')}</dt>
                    <dd className="text-ink">{risk.reason}</dd>
                  </div>
                  <div>
                    <dt className="text-muted text-xs font-medium">{t('ai:report.risk.recommendation')}</dt>
                    <dd className="text-ink">{risk.recommendation}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <div className="grid gap-x-8 md:grid-cols-2">
        <Section icon={<Star />} title={t('ai:report.sections.highlights')}>
          {report.highlights.length === 0 ? (
            <p className="text-muted text-sm">{t('ai:report.noHighlights')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {report.highlights.map((item, i) => (
                <li key={i} className="text-ink flex gap-2.5 text-sm leading-6">
                  <CircleCheck aria-hidden className="text-success-ink mt-1 size-4 shrink-0" />
                  <span className="min-w-0">{item}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section icon={<ListChecks />} title={t('ai:report.sections.nextSteps')}>
          {report.next_steps.length === 0 ? (
            <p className="text-muted text-sm">{t('ai:report.noNextSteps')}</p>
          ) : (
            <ol className="flex flex-col gap-2">
              {report.next_steps.map((item, i) => (
                <li key={i} className="text-ink flex gap-2.5 text-sm leading-6">
                  <span className="tabular bg-subtle text-muted mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold">
                    {i + 1}
                  </span>
                  <span className="min-w-0">{item}</span>
                </li>
              ))}
            </ol>
          )}
        </Section>
      </div>

      <footer className="border-line text-faint mt-8 border-t pt-3 text-xs text-pretty">
        {t('ai:report.disclaimer')}
      </footer>
    </article>
  );
}

function ReportSkeleton() {
  return (
    <LoadingRegion>
      <Card>
        <Skeleton className="h-3 w-28" />
        <Skeleton className="mt-3 h-6 w-64 max-w-full" />
        <Skeleton className="mt-2 h-3 w-44" />
        <SkeletonText lines={4} className="mt-8" />
        <Skeleton className="mt-8 h-24 w-full rounded-xl" />
        <Skeleton className="mt-3 h-24 w-full rounded-xl" />
      </Card>
    </LoadingRegion>
  );
}

export function ReportTab({ project }: { project: Project }) {
  const { t } = useTranslation();
  const query = useAiReport(project.id);
  const generate = useGenerateAiReport(project.id);
  const usage = useAiUsage();
  const report = query.data ?? null;
  const disabled = usage.data?.enabled === false;

  // Paper is light: print with the light palette even when the app is in dark mode
  // (covers the button and Ctrl/Cmd+P alike).
  useEffect(() => {
    const root = document.documentElement;
    let previous: string | undefined;
    const before = () => {
      previous = root.dataset.theme;
      root.dataset.theme = 'light';
    };
    const after = () => {
      if (previous) root.dataset.theme = previous;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  const run = () =>
    generate.mutate(undefined, {
      onSuccess: () => toast.success(t('ai:report.generated')),
    });

  if (query.isPending) return <ReportSkeleton />;
  if (query.isError) {
    return (
      <div className="border-line bg-surface rounded-xl border">
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const generatingNote = (
    <div role="status" aria-live="polite" className="flex items-start gap-3">
      <AiMark />
      <div className="min-w-0 flex-1">
        <p className="text-ink text-sm font-semibold">{t('ai:report.generating.title')}</p>
        <p className="text-muted mt-0.5 text-[13px] text-pretty">{t('ai:report.generating.text')}</p>
        <div aria-hidden className="skeleton mt-3 h-1 w-full rounded-full" />
      </div>
    </div>
  );

  if (!report) {
    return (
      <div className="border-line bg-surface rounded-xl border">
        {generate.isPending ? (
          <div className="mx-auto max-w-xl px-5 py-12">{generatingNote}</div>
        ) : (
          <EmptyState
            icon={<ClipboardList />}
            title={t('ai:report.empty.title')}
            description={t('ai:report.empty.text')}
            action={
              <Button variant="primary" leftIcon={<Sparkles />} onClick={run} disabled={disabled}>
                {t('ai:report.generate')}
              </Button>
            }
          />
        )}
        {generate.isError && (
          <div className="mx-auto max-w-xl px-5 pb-8">
            <AiError error={generate.error} onRetry={run} />
          </div>
        )}
      </div>
    );
  }

  const stale = Date.now() - Date.parse(report.generated_at) > STALE_AFTER_MS;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className={cn('text-[13px] text-pretty', stale ? 'text-warning-ink' : 'text-muted')}>
          {stale
            ? t('ai:report.stale', { when: formatRelative(report.generated_at) })
            : t('ai:report.fresh', { when: formatRelative(report.generated_at) })}
        </p>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button leftIcon={<Printer />} onClick={() => window.print()}>
            {t('ai:report.print')}
          </Button>
          <Button
            variant="primary"
            leftIcon={<RefreshCw />}
            onClick={run}
            loading={generate.isPending}
            disabled={disabled}
          >
            {t('ai:report.regenerate')}
          </Button>
        </div>
      </div>

      {generate.isPending && <Card>{generatingNote}</Card>}
      {generate.isError && <AiError error={generate.error} onRetry={run} />}

      <Card className={cn('sm:p-7', generate.isPending && 'opacity-60')}>
        <ReportDocument report={report} project={project} />
      </Card>

      {createPortal(
        <div className="ai-print-root">
          <ReportDocument report={report} project={project} />
        </div>,
        document.body,
      )}
    </div>
  );
}
