import { ArrowRight, CalendarDays, Check, FileText, Presentation } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router-dom';
import { routes } from '@/app/navigation';
import type { Priority, TaskStatus, UserPublic } from '@/api/types';
import { Logo } from '@/components/brand/Logo';
import { Marker } from '@/components/brand/Marker';
import { LanguageButtons, LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { Avatar, AvatarStack } from '@/components/ui/Avatar';
import { PriorityBadge, StatusBadge, StatusDot } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ProgressBar, ProgressRing } from '@/components/ui/Progress';
import { DemoButton } from '@/features/auth/DemoButton';
import { AiMark } from '@/features/projects/collab/AiMark';
import { cn } from '@/lib/cn';
import { useIsAuthenticated } from '@/stores/auth';

/* ------------------------------------------------------------------ */
/* Sample data for the product visuals (illustrative, not real users)  */
/* ------------------------------------------------------------------ */

type PersonKey = 'p1' | 'p2' | 'p3' | 'p4';
type TaskKey = 't1' | 't2' | 't3' | 't4' | 't5' | 't6';

function usePeople(): Record<PersonKey, UserPublic> {
  const { t } = useTranslation();
  const make = (key: PersonKey): UserPublic => ({
    id: `landing-${key}`,
    username: key,
    full_name: t(`landing:visual.people.${key}`),
    avatar_url: null,
  });
  return { p1: make('p1'), p2: make('p2'), p3: make('p3'), p4: make('p4') };
}

interface SampleTask {
  key: TaskKey;
  status: TaskStatus;
  priority: Priority;
  person: PersonKey;
  due?: 'd1' | 'd2' | 'd3';
}

const SAMPLE_TASKS: SampleTask[] = [
  { key: 't5', status: 'not_done', priority: 'medium', person: 'p3', due: 'd3' },
  { key: 't4', status: 'not_done', priority: 'high', person: 'p2', due: 'd2' },
  { key: 't2', status: 'in_progress', priority: 'high', person: 'p1', due: 'd1' },
  { key: 't3', status: 'in_progress', priority: 'medium', person: 'p4', due: 'd2' },
  { key: 't1', status: 'done', priority: 'medium', person: 'p3' },
  { key: 't6', status: 'done', priority: 'low', person: 'p2' },
];

const MEMBER_PROGRESS: { person: PersonKey; percent: number }[] = [
  { person: 'p1', percent: 75 },
  { person: 'p2', percent: 60 },
  { person: 'p3', percent: 50 },
  { person: 'p4', percent: 40 },
];

/* ------------------------------------------------------------------ */
/* Product visuals built from the real UI kit                          */
/* ------------------------------------------------------------------ */

function TaskCard({ task, showStatus }: { task: SampleTask; showStatus?: boolean }) {
  const { t } = useTranslation();
  const people = usePeople();
  return (
    <div className="border-line bg-surface rounded-lg border p-2.5 shadow-xs">
      <p
        className={cn(
          'text-ink text-[13px] leading-[18px] font-medium',
          task.status === 'done' && 'text-muted decoration-line-strong line-through',
        )}
      >
        {t(`landing:visual.tasks.${task.key}`)}
      </p>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {showStatus ? (
          <StatusBadge status={task.status} size="sm" />
        ) : (
          <PriorityBadge priority={task.priority} size="sm" />
        )}
        {task.due && (
          <span className="tabular text-2xs text-muted inline-flex items-center gap-1 whitespace-nowrap">
            <CalendarDays className="size-3" />
            {t(`landing:visual.due.${task.due}`)}
          </span>
        )}
        <Avatar user={people[task.person]} size="xs" className="ml-auto" />
      </div>
    </div>
  );
}

function WindowFrame({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  const people = usePeople();
  return (
    <div
      className={cn('border-ink bg-canvas overflow-hidden rounded-xl border-[1.5px]', className)}
    >
      <div className="border-line bg-surface flex h-10 items-center gap-2.5 border-b px-3.5">
        <span aria-hidden className="bg-brand size-2.5 shrink-0 rounded-[3px]" />
        <span className="text-ink min-w-0 flex-1 truncate text-[13px] font-semibold">{title}</span>
        <AvatarStack users={Object.values(people)} size="xs" />
      </div>
      {children}
    </div>
  );
}

/** Hero visual: a three-column board (a compact list on phones) + the team progress card. */
function HeroVisual() {
  const { t } = useTranslation();
  const people = usePeople();
  const statuses: TaskStatus[] = ['not_done', 'in_progress', 'done'];
  const done = 9;
  const total = 16;
  return (
    <div role="img" aria-label={t('landing:visual.alt')} className="relative isolate">
      {/* The highlighter slab behind the product, and the key number as a sticker. */}
      <span
        aria-hidden
        className="bg-accent absolute inset-0 -z-10 translate-x-2 translate-y-2 rounded-xl sm:translate-x-3 sm:translate-y-3"
      />
      <span
        aria-hidden
        className="sticker tabular absolute -top-9 right-5 z-10 rotate-3 px-3 py-1.5 text-lg sm:-top-10 sm:right-10 sm:text-2xl"
      >
        {Math.round((done / total) * 100)}%
      </span>
      <WindowFrame title={t('landing:visual.project')}>
        {/* Board — columns from sm up */}
        <div className="hidden grid-cols-3 gap-2.5 p-3 sm:grid" aria-hidden>
          {statuses.map((status) => {
            const tasks = SAMPLE_TASKS.filter((x) => x.status === status);
            return (
              <div key={status} className="bg-subtle min-w-0 rounded-lg p-2">
                <div className="text-ink mb-2 flex items-center gap-1.5 px-0.5 text-xs font-semibold">
                  <StatusDot status={status} />
                  <span className="truncate">{t(`common:status.${status}`)}</span>
                  <span className="tabular text-faint ml-auto font-medium">{tasks.length}</span>
                </div>
                <div className="flex flex-col gap-2">
                  {tasks.map((task) => (
                    <TaskCard key={task.key} task={task} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        {/* Phones: the same tasks as a list with status badges */}
        <div className="flex flex-col gap-2 p-3 sm:hidden" aria-hidden>
          {[SAMPLE_TASKS[2], SAMPLE_TASKS[1], SAMPLE_TASKS[4]].map(
            (task) => task && <TaskCard key={task.key} task={task} showStatus />,
          )}
        </div>
        {/* Progress strip */}
        <div className="border-line bg-surface flex items-center gap-4 border-t p-3.5" aria-hidden>
          <ProgressRing value={(done / total) * 100} size={52} tone="success" label="" />
          <div className="min-w-0 flex-1">
            <p className="text-ink text-[13px] font-semibold">
              {t('landing:visual.progressTitle')}
            </p>
            <p className="tabular text-muted text-xs">
              {t('landing:visual.tasksDone', { done, total })} · {t('landing:visual.daysLeft')}
            </p>
          </div>
          <div className="hidden w-36 flex-col gap-1.5 md:flex">
            {MEMBER_PROGRESS.slice(0, 3).map((m) => (
              <div key={m.person} className="flex items-center gap-2">
                <Avatar user={people[m.person]} size="xs" />
                <ProgressBar value={m.percent} size="sm" label="" tone="success" />
              </div>
            ))}
          </div>
        </div>
      </WindowFrame>
    </div>
  );
}

function BoardVisual() {
  const { t } = useTranslation();
  const flow: TaskStatus[] = ['not_done', 'in_progress', 'done'];
  const task = SAMPLE_TASKS[2] as SampleTask;
  return (
    <VisualPanel>
      <div className="flex flex-wrap items-center gap-2">
        {flow.map((status, i) => (
          <span key={status} className="inline-flex items-center gap-2">
            <StatusBadge status={status} />
            {i < flow.length - 1 && <ArrowRight className="text-faint size-3.5" />}
          </span>
        ))}
      </div>
      <div className="mt-4 flex flex-col gap-2">
        <TaskCard task={task} showStatus />
        <TaskCard task={SAMPLE_TASKS[1] as SampleTask} showStatus />
        <div className="border-line-strong text-faint rounded-lg border border-dashed px-2.5 py-3 text-center text-xs">
          + {t('landing:visual.tasks.t5')}
        </div>
      </div>
    </VisualPanel>
  );
}

function ProgressVisual() {
  const { t } = useTranslation();
  const people = usePeople();
  return (
    <VisualPanel>
      <div className="flex items-center gap-4">
        <ProgressRing value={56} size={72} thickness={7} tone="success" label="" />
        <div className="min-w-0">
          <p className="text-ink text-sm font-semibold">{t('landing:visual.progressTitle')}</p>
          <p className="tabular text-muted mt-0.5 text-[13px]">
            {t('landing:visual.tasksDone', { done: 9, total: 16 })}
          </p>
        </div>
      </div>
      <ul className="mt-5 flex flex-col gap-3.5">
        {MEMBER_PROGRESS.map((m) => (
          <li key={m.person} className="flex items-center gap-3">
            <Avatar user={people[m.person]} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px]">
                <span className="text-ink truncate font-medium">{people[m.person].full_name}</span>
                <span className="tabular text-muted">{m.percent}%</span>
              </div>
              <ProgressBar
                value={m.percent}
                marker={62}
                label=""
                tone={m.percent >= 62 ? 'success' : 'warning'}
              />
            </div>
          </li>
        ))}
      </ul>
      <p className="text-faint mt-4 flex items-center gap-2 text-xs">
        <span aria-hidden className="bg-ink/60 h-3 w-0.5 rounded-full" />
        {t('landing:features.progress.legendExpected')}
      </p>
    </VisualPanel>
  );
}

function TogetherVisual() {
  const { t } = useTranslation();
  const people = usePeople();
  const files = [
    {
      icon: FileText,
      name: t('landing:features.together.sampleFile1'),
      size: '1.2',
      tone: 'bg-info-soft text-info-ink',
    },
    {
      icon: Presentation,
      name: t('landing:features.together.sampleFile2'),
      size: '4.8',
      tone: 'bg-warning-soft text-warning-ink',
    },
  ];
  return (
    <VisualPanel>
      <ul className="flex flex-col gap-2">
        {files.map((f) => (
          <li
            key={f.name}
            className="border-line bg-surface flex items-center gap-3 rounded-lg border p-2.5"
          >
            <span
              className={cn('flex size-8 shrink-0 items-center justify-center rounded-md', f.tone)}
            >
              <f.icon className="size-4" />
            </span>
            <span className="text-ink min-w-0 flex-1 truncate text-[13px] font-medium">
              {f.name}
            </span>
            <span className="tabular text-faint shrink-0 text-xs">
              {f.size} {t('common:units.mb')}
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-col gap-2.5">
        <div className="flex items-end gap-2">
          <Avatar user={people.p1} size="sm" />
          <p className="bg-subtle text-ink max-w-[85%] rounded-xl rounded-bl-sm px-3 py-2 text-[13px] leading-[18px]">
            {t('landing:features.together.sampleMsg1')}
          </p>
        </div>
        <div className="flex items-end justify-end gap-2">
          <p className="bg-brand text-on-brand max-w-[85%] rounded-xl rounded-br-sm px-3 py-2 text-[13px] leading-[18px]">
            {t('landing:features.together.sampleMsg2')}
          </p>
        </div>
      </div>
    </VisualPanel>
  );
}

function AiVisual() {
  const { t } = useTranslation();
  const people = usePeople();
  const rows: { key: TaskKey; person: PersonKey }[] = [
    { key: 't1', person: 'p3' },
    { key: 't2', person: 'p1' },
    { key: 't3', person: 'p4' },
    { key: 't4', person: 'p2' },
  ];
  return (
    <VisualPanel>
      <p className="bg-subtle text-ink ml-auto max-w-[90%] rounded-xl rounded-br-sm px-3 py-2 text-[13px] leading-[18px]">
        {t('landing:features.ai.sampleBrief')}
      </p>
      <div className="border-line bg-surface mt-3 rounded-xl border p-3">
        <p className="text-ink flex items-center gap-2 text-[13px] font-semibold">
          <AiMark size="sm" />
          {t('landing:features.ai.samplePlan')}
        </p>
        <ul className="mt-2.5 flex flex-col">
          {rows.map((r) => (
            <li
              key={r.key}
              className="border-line text-ink flex items-center gap-2.5 border-t py-2 text-[13px] first:border-0"
            >
              <span
                aria-hidden
                className="border-line-strong size-3.5 shrink-0 rounded-[4px] border"
              />
              <span className="min-w-0 flex-1 truncate">{t(`landing:visual.tasks.${r.key}`)}</span>
              <Avatar user={people[r.person]} size="xs" />
            </li>
          ))}
        </ul>
      </div>
      <p className="text-faint mt-3 text-xs">{t('landing:features.ai.sampleNote')}</p>
    </VisualPanel>
  );
}

function LanguagesVisual() {
  const { t } = useTranslation();
  return (
    <VisualPanel interactive>
      <p className="text-muted mb-3 text-[13px] font-medium">
        {t('landing:features.languages.try')}
      </p>
      <LanguageButtons />
      <div className="mt-5 flex flex-wrap gap-1.5">
        <StatusBadge status="not_done" />
        <StatusBadge status="in_progress" />
        <StatusBadge status="done" />
        <PriorityBadge priority="high" />
      </div>
    </VisualPanel>
  );
}

function VisualPanel({
  children,
  className,
  interactive,
}: {
  children: ReactNode;
  className?: string;
  /** The panel holds real controls (language buttons): keep it in the accessibility tree. */
  interactive?: boolean;
}) {
  return (
    <div
      className={cn('border-line bg-canvas rounded-xl border p-4 sm:p-5', className)}
      aria-hidden={interactive ? undefined : true}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page sections                                                       */
/* ------------------------------------------------------------------ */

type FeatureId = 'board' | 'progress' | 'together' | 'ai' | 'languages';

/** Numbered text block of a feature: "01 Board", title in the display face, copy, ticked points. */
function FeatureText({
  id,
  index,
  points,
  children,
}: {
  id: FeatureId;
  index: number;
  points?: boolean;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const base = `landing:features.${id}`;
  return (
    <div className="min-w-0">
      <p className="text-ink flex items-center gap-2.5 text-[13px] font-semibold">
        <span className="sticker tabular px-1.5 py-0.5 text-[11px]">
          {String(index).padStart(2, '0')}
        </span>
        {t(`${base}.label`)}
      </p>
      <h3 className="font-display text-ink mt-4 text-[21px] leading-[1.2] font-semibold sm:text-[26px]">
        {t(`${base}.title`)}
      </h3>
      <p className="text-muted mt-3 max-w-xl text-[15px] leading-6 text-pretty">
        {t(`${base}.text`)}
      </p>
      {points && (
        <ul className="mt-5 flex flex-col gap-2.5">
          {(['a', 'b', 'c'] as const).map((k) => (
            <li key={k} className="text-ink flex items-start gap-2.5 text-sm leading-5">
              <span className="bg-accent text-on-accent mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[4px]">
                <Check className="size-3" strokeWidth={3} />
              </span>
              {t(`${base}.points.${k}`)}
            </li>
          ))}
        </ul>
      )}
      {children}
    </div>
  );
}

/** Public home page: what people see after scanning the QR code. */
export default function LandingPage() {
  const { t } = useTranslation();
  const authed = useIsAuthenticated();

  useEffect(() => {
    document.title = t('landing:meta.title');
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute('content', t('landing:meta.description'));
  }, [t]);

  // Logged-in users go straight to the app (also right after "Try the demo").
  if (authed) return <Navigate to={routes.app} replace />;

  const shell = 'mx-auto max-w-6xl px-4 sm:px-6 lg:px-8';

  return (
    <div className="bg-canvas min-h-dvh overflow-x-clip">
      {/* ---------------- Hero: marker on dotted paper ---------------- */}
      <div className="relative isolate">
        <div
          aria-hidden
          className="paper-dots absolute inset-x-0 top-0 -z-10 h-[620px] [mask-image:linear-gradient(to_bottom,black_55%,transparent)]"
        />

        <header className={cn(shell, 'flex h-16 items-center justify-between gap-2')}>
          <Link to={routes.landing} aria-label="DreamTeam" className="rounded-md">
            <Logo size={28} />
          </Link>
          <nav className="flex items-center gap-0.5 sm:gap-1.5" aria-label={t('nav:main')}>
            <a
              href="#features"
              className="text-muted hover:bg-hover hover:text-ink hidden h-9 items-center rounded-md px-3 text-[13px] font-medium transition-colors md:inline-flex"
            >
              {t('landing:nav.features')}
            </a>
            <LanguageSwitcher />
            <ThemeToggle className="max-sm:hidden" />
            <Link
              to={routes.login}
              className="touch-target text-ink hover:bg-hover inline-flex h-9 items-center rounded-md px-3 text-[13px] font-medium transition-colors"
            >
              {t('landing:nav.login')}
            </Link>
            <Button asChild variant="primary" className="max-sm:hidden">
              <Link to={routes.register}>{t('landing:nav.signup')}</Link>
            </Button>
          </nav>
        </header>

        <div className={cn(shell, 'pt-10 pb-16 sm:pt-16 sm:pb-24 lg:pt-20')}>
          <div className="grid items-end gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <div className="min-w-0">
              <p className="sticker -rotate-1 px-2.5 py-1.5 text-[11px] leading-4 font-medium whitespace-normal">
                {t('landing:hero.eyebrow')}
              </p>
              <h1 className="text-ink mt-6 text-[clamp(2rem,1.1rem+4.6vw,4.25rem)] leading-[1.06] font-semibold tracking-[-0.045em]">
                <Trans i18nKey="landing:hero.title" components={{ hl: <Marker /> }} />
              </h1>
            </div>
            <div className="min-w-0 lg:pb-2">
              <p className="text-ink/80 max-w-xl text-base leading-7 text-pretty sm:text-[17px]">
                {t('landing:hero.subtitle')}
              </p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap lg:max-w-sm lg:flex-col">
                <DemoButton
                  long
                  size="lg"
                  variant="primary"
                  className="h-12 px-5 max-sm:w-full lg:w-full"
                />
                <Button asChild size="lg" className="h-12 px-5 max-sm:w-full lg:w-full">
                  <Link to={routes.register}>{t('landing:hero.signup')}</Link>
                </Button>
              </div>
              <p className="text-muted mt-4 max-w-md text-[13px] leading-5 text-pretty">
                {t('landing:hero.note')}
              </p>
            </div>
          </div>

          <div className="mt-16 sm:mt-20">
            <HeroVisual />
          </div>
        </div>
      </div>

      {/* ---------------- Features ---------------- */}
      <main id="features" className={cn(shell, 'scroll-mt-6 pt-6 sm:pt-10')}>
        <h2 className="font-display text-ink max-w-3xl text-[clamp(1.5rem,1rem+2.4vw,2.5rem)] leading-[1.12] font-semibold">
          {t('landing:features.title')}
        </h2>

        {/* 01: text beside a wide visual */}
        <section className="mt-10 grid items-center gap-8 sm:mt-14 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-5">
            <FeatureText id="board" index={1} points />
          </div>
          <div className="min-w-0 lg:col-span-7">
            <BoardVisual />
          </div>
        </section>

        {/* 02 + 03: a pair of cards */}
        <div className="mt-12 grid gap-4 sm:mt-20 md:grid-cols-2 md:gap-5">
          <section className="border-line bg-surface flex flex-col gap-7 rounded-2xl border p-5 sm:p-8">
            <FeatureText id="progress" index={2} points />
            <div className="mt-auto min-w-0">
              <ProgressVisual />
            </div>
          </section>
          <section className="border-line bg-surface flex flex-col gap-7 rounded-2xl border p-5 sm:p-8">
            <FeatureText id="together" index={3} points />
            <div className="mt-auto min-w-0">
              <TogetherVisual />
            </div>
          </section>
        </div>

        {/* 04: the AI planner on an ink panel (always the dark palette) */}
        <section
          data-theme="dark"
          className="bg-surface border-line mt-4 grid items-center gap-8 rounded-2xl border p-5 sm:p-8 md:mt-5 lg:grid-cols-2 lg:gap-12 lg:p-12"
        >
          <FeatureText id="ai" index={4} points />
          <div className="min-w-0">
            <AiVisual />
          </div>
        </section>

        {/* 05: languages, with the live switcher */}
        <section className="mt-12 grid items-center gap-8 sm:mt-20 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-6">
            <FeatureText id="languages" index={5} />
          </div>
          <div className="min-w-0 lg:col-span-6">
            <LanguagesVisual />
          </div>
        </section>
      </main>

      {/* ---------------- Closing call to action ---------------- */}
      <section className={cn(shell, 'mt-14 sm:mt-24')}>
        <div className="border-ink relative isolate overflow-hidden rounded-2xl border-[1.5px] px-5 py-10 sm:px-12 sm:py-16">
          <div aria-hidden className="paper-dots absolute inset-0 -z-10" />
          <h2 className="font-display text-ink max-w-3xl text-[clamp(1.6rem,1rem+3vw,3rem)] leading-[1.1] font-semibold">
            <Trans i18nKey="landing:cta.title" components={{ hl: <Marker /> }} />
          </h2>
          <p className="text-ink/80 mt-4 max-w-xl text-[15px] leading-6 text-pretty">
            {t('landing:cta.text')}
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <DemoButton size="lg" variant="primary" className="h-12 px-6" />
            <Button asChild size="lg" className="h-12 px-5">
              <Link to={routes.register}>{t('landing:cta.signup')}</Link>
            </Button>
          </div>
        </div>
      </section>

      {/* ---------------- Footer ---------------- */}
      <footer className="border-line mx-auto mt-14 max-w-6xl border-t px-4 py-10 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-8 sm:flex-row sm:justify-between">
          <div className="max-w-xs">
            <Logo size={26} />
            <p className="text-muted mt-3 text-[13px] leading-5">{t('landing:footer.tagline')}</p>
            <p className="text-faint text-[13px] leading-5">{t('landing:footer.project')}</p>
          </div>
          <div className="flex gap-12 text-[13px]">
            <div>
              <p className="text-ink mb-2 font-semibold">{t('landing:footer.product')}</p>
              <ul className="flex flex-col">
                <li>
                  <a
                    href="#features"
                    className="text-muted hover:text-ink inline-flex min-h-8 items-center"
                  >
                    {t('landing:nav.features')}
                  </a>
                </li>
              </ul>
            </div>
            <div>
              <p className="text-ink mb-2 font-semibold">{t('landing:footer.account')}</p>
              <ul className="flex flex-col">
                <li>
                  <Link
                    to={routes.login}
                    className="text-muted hover:text-ink inline-flex min-h-8 items-center"
                  >
                    {t('landing:nav.login')}
                  </Link>
                </li>
                <li>
                  <Link
                    to={routes.register}
                    className="text-muted hover:text-ink inline-flex min-h-8 items-center"
                  >
                    {t('landing:nav.signup')}
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
          <p className="text-faint text-xs">
            {t('landing:footer.rights', { year: new Date().getFullYear() })}
          </p>
          <div className="flex items-center gap-1">
            <LanguageSwitcher variant="full" align="end" />
            <ThemeToggle />
          </div>
        </div>
      </footer>
    </div>
  );
}
