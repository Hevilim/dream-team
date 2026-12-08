import { ChevronLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { useDocumentTitle } from '@/lib/hooks';

export interface PageHeaderProps {
  title: ReactNode;
  /** Sets the browser tab title; defaults to `title` when it is a string. */
  documentTitle?: string;
  description?: ReactNode;
  /** Buttons on the right (stack under the title on phones). */
  actions?: ReactNode;
  /** Small element before the title (project colour dot, avatar). */
  leading?: ReactNode;
  /** Back link shown above the title: `{ to: '/app/teams', label: t('nav:teams') }`. */
  back?: { to: string; label: string };
  /** Content under the header row, e.g. NavTabs. */
  children?: ReactNode;
  className?: string;
}

/** Title block at the top of every page. Also sets `document.title`. */
export function PageHeader({
  title,
  documentTitle,
  description,
  actions,
  leading,
  back,
  children,
  className,
}: PageHeaderProps) {
  useDocumentTitle(documentTitle ?? (typeof title === 'string' ? title : undefined));
  return (
    <header className={cn('mb-5 sm:mb-6', className)}>
      {back && (
        <Link
          to={back.to}
          className="touch-hit text-muted hover:text-ink relative mb-2 -ml-1 inline-flex min-h-6 items-center gap-0.5 rounded-sm text-[13px]"
        >
          <ChevronLeft className="size-4" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          {leading && <div className="mt-1 shrink-0">{leading}</div>}
          <div className="min-w-0">
            <h1 className="text-ink text-[17px] leading-6 font-semibold sm:text-xl sm:leading-7">{title}</h1>
            {description && (
              <p className="text-muted mt-1 max-w-2xl text-sm text-pretty">{description}</p>
            )}
          </div>
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </header>
  );
}
