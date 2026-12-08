import { ArrowRight, FolderPlus, ListPlus, Sparkles, UserPlus } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { Button } from '@/components/ui/Button';

/** First-run state of the home page: a brand-new account with no projects and no tasks. */
export function Onboarding({ name }: { name: string }) {
  const { t } = useTranslation();
  const newProject = `${routes.projects}?new=1`;

  return (
    <div className="flex flex-col gap-4">
      <section className="border-line bg-surface overflow-hidden rounded-xl border">
        <div className="bg-brand-soft/60 border-line border-b px-5 py-6 sm:px-8 sm:py-8">
          <h2 className="font-display text-ink text-xl leading-7 font-semibold text-balance sm:text-2xl sm:leading-8">
            {t('dashboard:onboarding.title', { name })}
          </h2>
          <p className="text-muted mt-2 max-w-xl text-sm text-pretty">
            {t('dashboard:onboarding.text')}
          </p>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <Button asChild variant="primary" size="lg" leftIcon={<FolderPlus />}>
              <Link to={newProject}>{t('dashboard:onboarding.steps.project.action')}</Link>
            </Button>
            <Button asChild size="lg" leftIcon={<Sparkles className="text-accent-ink" />}>
              <Link to={newProject}>{t('dashboard:onboarding.ai.action')}</Link>
            </Button>
          </div>
          <p className="text-muted mt-3 max-w-xl text-[13px] text-pretty">
            {t('dashboard:onboarding.ai.text')}
          </p>
        </div>

        <ol className="divide-line grid divide-y md:grid-cols-3 md:divide-x md:divide-y-0">
          <Step
            n={1}
            icon={<FolderPlus />}
            title={t('dashboard:onboarding.steps.project.title')}
            text={t('dashboard:onboarding.steps.project.text')}
            action={
              <StepLink to={newProject}>{t('dashboard:onboarding.steps.project.action')}</StepLink>
            }
          />
          <Step
            n={2}
            icon={<ListPlus />}
            title={t('dashboard:onboarding.steps.tasks.title')}
            text={t('dashboard:onboarding.steps.tasks.text')}
          />
          <Step
            n={3}
            icon={<UserPlus />}
            title={t('dashboard:onboarding.steps.team.title')}
            text={t('dashboard:onboarding.steps.team.text')}
            action={
              <StepLink to={routes.teams}>{t('dashboard:onboarding.steps.team.action')}</StepLink>
            }
          />
        </ol>
      </section>
    </div>
  );
}

function Step({
  n,
  icon,
  title,
  text,
  action,
}: {
  n: number;
  icon: ReactNode;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-2 px-5 py-5 sm:px-6">
      <div className="flex items-center gap-2.5">
        <span className="tabular bg-brand text-on-brand flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold">
          {n}
        </span>
        <span aria-hidden className="text-muted [&>svg]:size-4">
          {icon}
        </span>
      </div>
      <h3 className="text-ink text-sm font-semibold">{title}</h3>
      <p className="text-muted text-[13px] text-pretty">{text}</p>
      {action && <div className="mt-auto pt-1">{action}</div>}
    </li>
  );
}

function StepLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="text-brand-ink inline-flex min-h-8 items-center gap-1 rounded-sm text-[13px] font-medium hover:underline"
    >
      {children}
      <ArrowRight aria-hidden className="size-3.5" />
    </Link>
  );
}
