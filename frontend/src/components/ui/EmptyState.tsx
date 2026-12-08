import { RotateCw, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { errorText } from '@/api/errors';
import { cn } from '@/lib/cn';
import { Button } from './Button';

export interface EmptyStateProps {
  /** A lucide icon element, e.g. `<FolderKanban />`. */
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Primary call to action (usually a Button). */
  action?: ReactNode;
  /** `compact` for cards and panels, `page` for a whole page. */
  size?: 'compact' | 'page';
  className?: string;
}

/** What to show when there is nothing yet: say what belongs here and offer the next step. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  size = 'page',
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        size === 'page' ? 'px-6 py-16' : 'px-4 py-8',
        className,
      )}
    >
      {icon && (
        <div
          aria-hidden
          className={cn(
            'border-line bg-subtle text-muted mb-4 flex items-center justify-center rounded-xl border',
            size === 'page' ? 'size-12 [&>svg]:size-6' : 'size-10 [&>svg]:size-5',
          )}
        >
          {icon}
        </div>
      )}
      <h3
        className={cn(
          'text-ink font-semibold',
          size === 'page' ? 'font-display text-[15px] leading-6' : 'text-sm',
        )}
      >
        {title}
      </h3>
      {description && <p className="text-muted mt-1 max-w-sm text-sm text-pretty">{description}</p>}
      {action && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div>
      )}
    </div>
  );
}

export interface ErrorStateProps {
  /** The thrown value from a query — translated with `errorText`. */
  error?: unknown;
  title?: ReactNode;
  onRetry?: () => void;
  size?: 'compact' | 'page';
  className?: string;
}

/** Failed-to-load state for a page or panel, with a retry button. */
export function ErrorState({ error, title, onRetry, size = 'page', className }: ErrorStateProps) {
  const { t } = useTranslation();
  return (
    <EmptyState
      size={size}
      className={className}
      icon={<TriangleAlert />}
      title={title ?? t('common:loadFailed')}
      description={error ? errorText(error) : undefined}
      action={
        onRetry && (
          <Button onClick={onRetry} leftIcon={<RotateCw />}>
            {t('common:retry')}
          </Button>
        )
      }
    />
  );
}
