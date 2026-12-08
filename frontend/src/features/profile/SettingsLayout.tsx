import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router-dom';
import { SETTINGS_TABS } from '@/app/navigation';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/ui/PageHeader';
import { LoadingRegion, SkeletonText } from '@/components/ui/Skeleton';
import { NavTab, NavTabs } from '@/components/ui/Tabs';

/** Frame for `/app/settings/*` (profile, security, preferences). */
export default function SettingsLayout() {
  const { t } = useTranslation();
  return (
    <Page width="narrow">
      <PageHeader title={t('nav:settings')}>
        <NavTabs label={t('nav:settingsTabs.label')} className="-mx-4 px-4 sm:mx-0 sm:px-0">
          {SETTINGS_TABS.map((tab) => (
            <NavTab key={tab} to={tab}>
              {t(`nav:settingsTabs.${tab}`)}
            </NavTab>
          ))}
        </NavTabs>
      </PageHeader>
      <Suspense
        fallback={
          <LoadingRegion>
            <SkeletonText lines={5} />
          </LoadingRegion>
        }
      >
        <Outlet />
      </Suspense>
    </Page>
  );
}
