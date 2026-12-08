import { CalendarClock, ChartColumnStacked, UsersRound, type LucideIcon } from 'lucide-react';
import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router-dom';
import { TEAM_SECTIONS, type TeamSection } from '@/app/navigation';
import { LoadingRegion, SkeletonCards } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import { useProjectContext } from './ProjectLayout';

const ICONS: Record<TeamSection, LucideIcon> = {
  members: UsersRound,
  meetings: CalendarClock,
  contribution: ChartColumnStacked,
};

/** `/app/projects/:id/team/*`: members, meeting time finder and contribution in one tab. */
export default function ProjectTeamLayout() {
  const { t } = useTranslation();
  const context = useProjectContext();

  return (
    <div className="flex flex-col gap-4">
      <nav
        aria-label={t('team:sections')}
        className="no-scrollbar bg-subtle -mx-1 flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-lg p-1 sm:mx-0"
      >
        {TEAM_SECTIONS.map((section) => {
          const Icon = ICONS[section];
          return (
            <NavLink
              key={section}
              to={section}
              className={({ isActive }) =>
                cn(
                  'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium whitespace-nowrap transition-colors duration-150 pointer-coarse:h-10 [&>svg]:size-4',
                  isActive
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-muted hover:text-ink',
                )
              }
            >
              <Icon aria-hidden />
              {t(`team:section.${section}`)}
            </NavLink>
          );
        })}
      </nav>
      <Suspense
        fallback={
          <LoadingRegion>
            <SkeletonCards />
          </LoadingRegion>
        }
      >
        <Outlet context={context} />
      </Suspense>
    </div>
  );
}
