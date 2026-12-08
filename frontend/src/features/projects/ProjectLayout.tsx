import {
  FolderOpen,
  LayoutDashboard,
  MessageSquare,
  Sparkles,
  SquareKanban,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { PROJECT_TABS, routes, type ProjectTab } from '@/app/navigation';
import { useProject } from '@/api/projects';
import type { Project } from '@/api/types';
import { Page } from '@/components/layout/Page';
import { Badge } from '@/components/ui/Badge';
import { PageHeader } from '@/components/ui/PageHeader';
import { LoadingRegion, Skeleton, SkeletonCards } from '@/components/ui/Skeleton';
import { NavTab, NavTabs } from '@/components/ui/Tabs';
import { QueryErrorPage } from '@/features/errors/ErrorPages';
import { useRealtimeEvent } from '@/realtime';
import { hasRole, useCurrentUser } from '@/stores/auth';

const TAB_ICONS: Record<ProjectTab, LucideIcon> = {
  overview: LayoutDashboard,
  board: SquareKanban,
  files: FolderOpen,
  chat: MessageSquare,
  members: UsersRound,
  ai: Sparkles,
};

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
  const query = useProject(projectId);
  const user = useCurrentUser();

  // Someone deleted the project while it is open → leave the workspace.
  useRealtimeEvent('project.deleted', ({ project_id }) => {
    if (project_id !== projectId) return;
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

  return (
    <Page width="full">
      <PageHeader
        className="mb-4 sm:mb-5"
        title={project.name}
        documentTitle={project.name}
        back={{ to: routes.projects, label: t('nav:projects') }}
        leading={
          <span
            aria-hidden
            className="mt-1 block size-3.5 rounded-[4px]"
            style={{ backgroundColor: project.color }}
          />
        }
        actions={project.status === 'archived' && <Badge>{t('nav:project.archived')}</Badge>}
      >
        <NavTabs label={t('nav:project.tabs')} className="-mx-4 px-4 sm:mx-0 sm:px-0">
          {PROJECT_TABS.map((tab) => {
            const Icon = TAB_ICONS[tab];
            return (
              <NavTab key={tab} to={tab}>
                <Icon />
                {t(`nav:project.${tab}`)}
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
