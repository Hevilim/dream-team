import { PanelLeftClose, PanelLeftOpen, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink } from 'react-router-dom';
import { canSee, MAIN_NAV, routes, type NavItem } from '@/app/navigation';
import { useProjects } from '@/api/projects';
import { useMyInvitations } from '@/api/teams';
import { Logo } from '@/components/brand/Logo';
import { IconButton } from '@/components/ui/IconButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { useCurrentUser } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { projectColor } from '@/lib/projectColor';
import { UnreadBadge } from './UnreadBadge';

const MAX_PROJECTS = 8;

const itemClass = (active: boolean, collapsed: boolean) =>
  cn(
    'group relative flex h-9 items-center gap-2.5 rounded-md text-[13px] font-medium transition-colors duration-150',
    collapsed ? 'w-9 justify-center' : 'px-2.5',
    active ? 'bg-brand-soft text-brand-ink' : 'text-muted hover:bg-hover hover:text-ink',
  );

function NavRow({ item, collapsed, badge }: { item: NavItem; collapsed: boolean; badge?: number }) {
  const { t } = useTranslation();
  const label = t(`nav:${item.labelKey}`);
  const link = (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) => itemClass(isActive, collapsed)}
    >
      <item.icon className="size-[18px] shrink-0" />
      {!collapsed && <span className="min-w-0 flex-1 truncate">{label}</span>}
      {collapsed && <span className="sr-only">{label}</span>}
      {badge ? (
        <span
          className={cn(
            'tabular bg-brand text-on-brand flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold',
            collapsed && 'absolute -top-0.5 -right-0.5 h-4 min-w-4',
          )}
        >
          {badge}
        </span>
      ) : null}
    </NavLink>
  );
  return (
    <li>
      {collapsed ? (
        // The span keeps NavLink's function `className` intact (Radix Slot would stringify it).
        <Tooltip content={label} side="right">
          <span className="block">{link}</span>
        </Tooltip>
      ) : (
        link
      )}
    </li>
  );
}

function ProjectList({ collapsed }: { collapsed: boolean }) {
  const { t } = useTranslation();
  const { data: projects, isPending } = useProjects('active');
  const shown = projects?.slice(0, MAX_PROJECTS) ?? [];

  return (
    <div className="mt-5 flex min-h-0 flex-1 flex-col">
      {!collapsed && (
        <div className="mb-1 flex h-7 items-center justify-between pr-0.5 pl-2.5">
          <span className="text-2xs text-faint font-medium tracking-wide uppercase">
            {t('nav:myProjects')}
          </span>
          <Tooltip content={t('nav:newProject')}>
            <Link
              to={`${routes.projects}?new=1`}
              aria-label={t('nav:newProject')}
              className="text-faint hover:bg-hover hover:text-ink flex size-6 items-center justify-center rounded-md"
            >
              <Plus className="size-4" />
            </Link>
          </Tooltip>
        </div>
      )}
      {collapsed && <div aria-hidden className="bg-line mx-auto mb-2 h-px w-6" />}
      <ul
        className="no-scrollbar -mr-1 flex min-h-0 flex-col gap-0.5 overflow-y-auto pr-1"
        aria-label={t('nav:myProjects')}
      >
        {isPending &&
          [0, 1, 2].map((i) => (
            <li
              key={i}
              className={cn('flex h-8 items-center', collapsed ? 'justify-center' : 'px-2.5')}
            >
              <Skeleton className={collapsed ? 'size-3' : 'h-3 w-3/4'} />
            </li>
          ))}
        {shown.map((p) => {
          const link = (
            <NavLink
              to={`/app/projects/${p.id}`}
              className={({ isActive }) =>
                cn(itemClass(isActive, collapsed), 'h-8 font-normal', isActive && 'font-medium')
              }
            >
              <span
                aria-hidden
                className="size-2.5 shrink-0 rounded-[3px]"
                style={{ backgroundColor: projectColor(p.color) }}
              />
              {collapsed ? (
                <span className="sr-only">{p.name}</span>
              ) : (
                <>
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  <UnreadBadge count={p.unread_messages} />
                </>
              )}
            </NavLink>
          );
          return (
            <li key={p.id}>
              {collapsed ? (
                <Tooltip content={p.name} side="right">
                  <span className="block">{link}</span>
                </Tooltip>
              ) : (
                link
              )}
            </li>
          );
        })}
        {!collapsed && projects && projects.length === 0 && (
          <li className="text-faint px-2.5 py-1.5 text-[13px]">{t('nav:noProjects')}</li>
        )}
        {!collapsed && projects && projects.length > MAX_PROJECTS && (
          <li>
            <Link
              to={routes.projects}
              className="text-muted hover:text-ink flex h-8 items-center px-2.5 text-[13px]"
            >
              {t('nav:allProjects')} ({projects.length})
            </Link>
          </li>
        )}
      </ul>
    </div>
  );
}

/** Desktop navigation rail. Collapses to icons; the state is persisted. */
export function Sidebar() {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggle = useUiStore((s) => s.toggleSidebar);
  const { data: invitations } = useMyInvitations();
  const pending = invitations?.length ?? 0;

  return (
    <aside
      className={cn(
        'border-line bg-canvas sticky top-0 hidden h-dvh shrink-0 flex-col border-r transition-[width] duration-200 md:flex',
        collapsed ? 'w-[60px] items-center px-0' : 'w-60 px-3',
      )}
    >
      <div
        className={cn(
          'flex h-14 shrink-0 items-center',
          collapsed ? 'justify-center' : 'justify-between pl-1.5',
        )}
      >
        {!collapsed && (
          <Link to={routes.app} aria-label="DreamTeam" className="rounded-md">
            <Logo size={26} />
          </Link>
        )}
        <IconButton
          size="sm"
          label={collapsed ? t('nav:expandSidebar') : t('nav:collapseSidebar')}
          icon={collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          tooltipSide="right"
          onClick={toggle}
          aria-expanded={!collapsed}
        />
      </div>

      <nav aria-label={t('nav:main')} className="mt-2 flex min-h-0 flex-1 flex-col pb-3">
        <ul className="flex flex-col gap-0.5">
          {MAIN_NAV.filter((item) => canSee(item, user?.role)).map((item) => (
            <NavRow
              key={item.to}
              item={item}
              collapsed={collapsed}
              badge={item.to === routes.teams ? pending : undefined}
            />
          ))}
        </ul>
        <ProjectList collapsed={collapsed} />
      </nav>
    </aside>
  );
}
