import {
  FolderOpen,
  LayoutDashboard,
  MessageSquare,
  Sparkles,
  SquareKanban,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { Suspense, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { routes, WORKSPACE_TABS, type WorkspaceTab } from '@/app/navigation';
import { useProject } from '@/api/projects';
import type { Project } from '@/api/types';
import { Page } from '@/components/layout/Page';
import { Badge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/PageHeader';
import { LoadingRegion, Skeleton, SkeletonCards } from '@/components/ui/Skeleton';
import { NavTab, NavTabs } from '@/components/ui/Tabs';
import { QueryErrorPage } from '@/features/errors/ErrorPages';
import { cn } from '@/lib/cn';
import { useMediaQuery } from '@/lib/hooks';
import { useRealtimeEvent } from '@/realtime';
import { hasRole, useCurrentUser } from '@/stores/auth';
import { ProjectActionsMenu } from './components/ProjectActionsMenu';
import { locallyDeletedProjects } from './lib';
import { projectColor } from '@/lib/projectColor';

const TAB_ICONS: Record<WorkspaceTab, LucideIcon> = {
  overview: LayoutDashboard,
  board: SquareKanban,
  chat: MessageSquare,
  files: FolderOpen,
  members: UsersRound,
  ai: Sparkles,
};

const TAB_LABEL_KEYS: Record<WorkspaceTab, string> = {
  overview: 'nav:project.overview',
  board: 'nav:project.board',
  chat: 'nav:project.chat',
  files: 'nav:project.files',
  members: 'nav:project.members',
  ai: 'nav:project.ai',
};

/** Small counter after a tab name (e.g. unread chat messages). Hidden when 0. */
export function TabCount({ value, label }: { value: number; label: string }) {
  if (value <= 0) return null;
  return (
    <span
      aria-label={label}
      className="bg-brand text-on-brand tabular ml-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[11px] leading-none font-semibold"
    >
      {value > 99 ? '99+' : value}
    </span>
  );
}

export interface ProjectOutletContext {
  project: Project;
  /** Project manager or global admin: may edit the project, manage members and tasks. */
  canManage: boolean;
}

/**
 * Inside any project tab page:
 *   const { project, canManage } = useProjectContext();
 */
export function useProjectContext(): ProjectOutletContext {
  return useOutletContext<ProjectOutletContext>();
}

/** Workspace frame for `/app/projects/:projectId/*`: header, tabs, loading / 404 handling. */
export default function ProjectLayout() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { projectId } = useParams<{ projectId: string }>();
  const { pathname } = useLocation();
  const query = useProject(projectId);
  const user = useCurrentUser();
  const wide = useMediaQuery('(min-width: 640px)');

  // Someone deleted the project while it is open → leave the workspace.
  useRealtimeEvent('project.deleted', ({ project_id }) => {
    if (project_id !== projectId) return;
    // Deleted from this tab: the delete dialog already said so and navigates away itself.
    if (locallyDeletedProjects.has(project_id)) return;
    toast.info(t('nav:project.deleted'));
    navigate(routes.projects, { replace: true });
  });

  if (query.isError)
    return <QueryErrorPage error={query.error} onRetry={() => void query.refetch()} />;

  const project = query.data;
  if (!project) {
    return (
      <Page width="full">
        <LoadingRegion>
          <Skeleton className="h-7 w-64 max-w-full" />
          <Skeleton className="mt-6 h-9 w-full max-w-lg" />
          <SkeletonCards className="mt-6" />
        </LoadingRegion>
      </Page>
    );
  }

  // Global admins pass every project permission check (contract §1 Roles).
  const context: ProjectOutletContext = {
    project,
    canManage: project.my_role === 'manager' || hasRole(user, 'admin'),
  };

  // Optional badge per tab, rendered after the label: e.g. `chat: <TabCount value={n} label={…} />`.
  const badges: Partial<Record<WorkspaceTab, ReactNode>> = {};
  // Unread chat messages; not shown while the chat itself is open.
  const unread = pathname.endsWith('/chat') ? 0 : (project.unread_messages ?? 0);
  badges.chat = <TabCount value={unread} label={t('chat:unreadBadge', { count: unread })} />;

  // On phones PageHeader stacks actions under the title; a lone "⋯" row wastes space there,
  // so the menu is pinned next to the title instead.
  const menu = context.canManage && (
    <ProjectActionsMenu
      project={project}
      size="md"
      variant={wide ? 'secondary' : 'ghost'}
      onDeleted={() => navigate(routes.projects, { replace: true })}
    />
  );

  return (
    <Page width="full" className="relative">
      {!wide && menu && <div className="absolute top-12 right-3 z-10">{menu}</div>}
      <PageHeader
        className="mb-4 sm:mb-5"
        title={
          // Phones: leave room for the actions button pinned to the top-right corner.
          <span className={cn('block break-words', context.canManage && 'max-sm:pr-11')}>
            {project.name}
          </span>
        }
        documentTitle={project.name}
        back={{ to: routes.projects, label: t('nav:projects') }}
        leading={
          <span
            aria-hidden
            className="mt-1 block size-3.5 rounded-[4px]"
            style={{ backgroundColor: projectColor(project.color) }}
          />
        }
        actions={
          (project.status === 'archived' || (context.canManage && wide)) && (
            <>
              {project.status === 'archived' && <Badge>{t('nav:project.archived')}</Badge>}
              {wide && menu}
            </>
          )
        }
      >
        <NavTabs label={t('nav:project.tabs')} className="-mx-4 px-4 sm:mx-0 sm:px-0">
          {WORKSPACE_TABS.map((tab) => {
            const Icon = TAB_ICONS[tab];
            return (
              <NavTab key={tab} to={tab}>
                <Icon />
                {t(TAB_LABEL_KEYS[tab])}
                {badges[tab]}
              </NavTab>
            );
          })}
        </NavTabs>
      </PageHeader>
      <Suspense
        fallback={
          <LoadingRegion>
            <SkeletonCards />
          </LoadingRegion>
        }
      >
        <Outlet context={context} />
      </Suspense>
    </Page>
  );
}
