import { useTranslation } from 'react-i18next';
import { LanguageButtons } from '@/components/layout/LanguageSwitcher';
import { THEME_OPTIONS } from '@/components/layout/ThemeToggle';
import { Card, CardHeader } from '@/components/ui/Card';
import { Segmented } from '@/components/ui/Tabs';
import { useUiStore } from '@/stores/ui';

/** Interface language and theme. (Built with the foundation — profile/security are placeholders.) */
export default function PreferencesSettingsPage() {
  const { t } = useTranslation();
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader title={t('common:language.label')} />
        <LanguageButtons />
      </Card>
      <Card>
        <CardHeader title={t('common:theme.label')} />
        <Segmented
          label={t('common:theme.label')}
          value={theme}
          onValueChange={setTheme}
          options={THEME_OPTIONS.map((o) => ({ value: o, label: t(`common:theme.${o}`) }))}
        />
      </Card>
    </div>
  );
}
