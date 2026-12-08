import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router-dom';
import { ADMIN_TABS } from '@/app/navigation';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/ui/PageHeader';
import { LoadingRegion, SkeletonCards } from '@/components/ui/Skeleton';
import { NavTab, NavTabs } from '@/components/ui/Tabs';

const TAB_LABEL = {
  overview: 'overview',
  users: 'users',
  projects: 'projects',
  logs: 'logs',
  'password-resets': 'passwordResets',
} as const;

/** Frame for `/app/admin/*` (global admins only — guarded in the router). */
export default function AdminLayout() {
  const { t } = useTranslation();
  return (
    <Page width="full">
      <PageHeader title={t('nav:admin')}>
        <NavTabs label={t('nav:adminTabs.label')} className="-mx-4 px-4 sm:mx-0 sm:px-0">
          {ADMIN_TABS.map((tab) => (
            <NavTab key={tab} to={tab}>
              {t(`nav:adminTabs.${TAB_LABEL[tab]}`)}
            </NavTab>
          ))}
        </NavTabs>
      </PageHeader>
      <Suspense
        fallback={
          <LoadingRegion>
            <SkeletonCards />
          </LoadingRegion>
        }
      >
        <Outlet />
      </Suspense>
    </Page>
  );
}
