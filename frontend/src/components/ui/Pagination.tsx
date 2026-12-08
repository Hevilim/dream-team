import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { IconButton } from './IconButton';

export interface PaginationProps {
  /** 1-based. */
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  className?: string;
}

/** Pager for the paginated admin lists (`{ items, total, page, page_size }`). */
export function Pagination({ page, pageSize, total, onPageChange, className }: PaginationProps) {
  const { t } = useTranslation();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  // The pager sits under the list: after switching, show the new page from its first row
  // instead of leaving the reader at the bottom (long card lists on phones).
  const go = (next: number) => {
    onPageChange(next);
    window.scrollTo({ top: 0 });
  };
  return (
    <nav
      aria-label={t('common:pagination.label')}
      className={cn('text-muted flex items-center justify-between gap-3 text-[13px]', className)}
    >
      <span className="tabular">
        {t('common:pagination.range', {
          from: formatNumber(from),
          to: formatNumber(to),
          total: formatNumber(total),
        })}
      </span>
      <div className="flex items-center gap-1">
        <IconButton
          variant="secondary"
          size="sm"
          label={t('common:pagination.previous')}
          icon={<ChevronLeft />}
          disabled={page <= 1}
          onClick={() => go(page - 1)}
        />
        <span className="tabular min-w-14 text-center" aria-current="page">
          {t('common:pagination.page', { page, pages })}
        </span>
        <IconButton
          variant="secondary"
          size="sm"
          label={t('common:pagination.next')}
          icon={<ChevronRight />}
          disabled={page >= pages}
          onClick={() => go(page + 1)}
        />
      </div>
    </nav>
  );
}
