import { useTranslation } from 'react-i18next';
import { FeaturePlaceholder } from '@/components/layout/Page';

/** Placeholder — replace the body with the real screen (see CONVENTIONS.md → "Adding a page"). */
export default function AdminPasswordResetsPage() {
  const { t } = useTranslation();
  return <FeaturePlaceholder title={t('nav:adminTabs.passwordResets')} bare />;
}
