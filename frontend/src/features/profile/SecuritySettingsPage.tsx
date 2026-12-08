import { useTranslation } from 'react-i18next';
import { FeaturePlaceholder } from '@/components/layout/Page';

/** Placeholder — replace the body with the real screen (see CONVENTIONS.md → "Adding a page"). */
export default function SecuritySettingsPage() {
  const { t } = useTranslation();
  return <FeaturePlaceholder title={t('nav:settingsTabs.security')} bare />;
}
