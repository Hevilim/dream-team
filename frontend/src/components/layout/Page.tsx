import { Hammer } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { cn } from '@/lib/cn';

export interface PageProps {
  children: ReactNode;
  /** `default` = readable column (dashboards, lists), `narrow` = forms/settings, `full` = boards and wide tables. */
  width?: 'default' | 'narrow' | 'full';
  className?: string;
}

const widths = { default: 'max-w-6xl', narrow: 'max-w-3xl', full: 'max-w-none' };

/** Page container: consistent gutters and max width. Every routed page starts with it. */
export function Page({ children, width = 'default', className }: PageProps) {
  return (
    <div
      className={cn('mx-auto w-full px-4 py-5 sm:px-6 sm:py-6 lg:px-8', widths[width], className)}
    >
      {children}
    </div>
  );
}

/**
 * Temporary body for routes that are not built yet. Feature developers replace the page
 * component's content and delete this usage.
 */
export function FeaturePlaceholder({ title, bare }: { title: string; bare?: boolean }) {
  const { t } = useTranslation();
  const body = (
    <div className="border-line-strong bg-surface rounded-xl border border-dashed">
      <EmptyState
        icon={<Hammer />}
        title={t('common:comingSoon.title')}
        description={t('common:comingSoon.description', { section: title })}
      />
    </div>
  );
  if (bare) return body;
  return (
    <Page>
      <PageHeader title={title} />
      {body}
    </Page>
  );
}
