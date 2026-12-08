import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Skeleton } from './Skeleton';

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Column width / alignment classes for the desktop table (`w-40`, `text-right`). */
  className?: string;
  align?: 'left' | 'right';
  /**
   * Mobile card layout: `title` = first line of the card, `meta` = shown as a "label: value"
   * row (default), `hidden` = omitted on phones, `actions` = top-right corner of the card.
   */
  mobile?: 'title' | 'meta' | 'hidden' | 'actions';
}

export interface TableProps<T> {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  /** Makes rows focusable and clickable (Enter / Space). */
  onRowClick?: (row: T) => void;
  /** Show skeleton rows (first load). */
  loading?: boolean;
  skeletonRows?: number;
  /** Rendered instead of the table when `rows` is empty. */
  empty?: ReactNode;
  /** Accessible name of the table. */
  label: string;
  className?: string;
  /** Extra classes per row (desktop row and mobile card), e.g. to tint failed entries. */
  rowClassName?: (row: T) => string | undefined;
}

/**
 * Data table that turns into a list of cards below `md` (AC-43).
 * Sorting/filtering/pagination live outside (see Pagination).
 */
export function Table<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  loading,
  skeletonRows = 6,
  empty,
  label,
  className,
  rowClassName,
}: TableProps<T>) {
  if (!loading && rows && rows.length === 0 && empty) return <>{empty}</>;

  const clickable = (row: T) =>
    onRowClick
      ? {
          tabIndex: 0,
          role: 'button' as const,
          onClick: () => onRowClick(row),
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onRowClick(row);
            }
          },
        }
      : {};

  const title = columns.find((c) => c.mobile === 'title') ?? columns[0];
  const actions = columns.find((c) => c.mobile === 'actions');
  const meta = columns.filter(
    (c) => c !== title && c !== actions && c.mobile !== 'hidden' && c.mobile !== 'title',
  );

  return (
    <div className={className}>
      {/* Desktop */}
      {/* `relative`: keeps absolutely positioned bits of scrolled-away cells (sr-only labels)
          inside this scroller, otherwise they widen the whole page. */}
      <div className="border-line bg-surface relative hidden overflow-x-auto rounded-xl border md:block">
        <table aria-label={label} className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-line border-b">
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={cn(
                    'text-muted h-9 px-4 text-xs font-medium whitespace-nowrap',
                    col.align === 'right' && 'text-right',
                    col.className,
                  )}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: skeletonRows }, (_, i) => (
                  <tr key={i} className="border-line border-b last:border-0">
                    {columns.map((col, j) => (
                      <td key={col.key} className="h-12 px-4">
                        <Skeleton className={cn('h-3.5', j === 0 ? 'w-40' : 'w-20')} />
                      </td>
                    ))}
                  </tr>
                ))
              : rows?.map((row) => (
                  <tr
                    key={rowKey(row)}
                    {...clickable(row)}
                    className={cn(
                      'border-line border-b transition-colors duration-150 last:border-0',
                      onRowClick && 'hover:bg-subtle focus-visible:bg-subtle cursor-pointer',
                      rowClassName?.(row),
                    )}
                  >
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={cn(
                          'text-ink h-12 px-4 py-2 align-middle',
                          col.align === 'right' && 'text-right',
                          col.className,
                        )}
                      >
                        {col.cell(row)}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: one card per row */}
      <ul aria-label={label} className="flex flex-col gap-2 md:hidden">
        {loading
          ? Array.from({ length: Math.min(skeletonRows, 4) }, (_, i) => (
              <li key={i} className="border-line bg-surface rounded-xl border p-4">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="mt-3 h-3 w-4/5" />
                <Skeleton className="mt-2 h-3 w-2/5" />
              </li>
            ))
          : rows?.map((row) => (
              <li
                key={rowKey(row)}
                {...clickable(row)}
                className={cn(
                  'border-line bg-surface rounded-xl border p-4',
                  onRowClick && 'active:bg-subtle cursor-pointer',
                  rowClassName?.(row),
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="text-ink min-w-0 flex-1 font-medium">{title?.cell(row)}</div>
                  {actions && <div className="-mt-1.5 -mr-2 shrink-0">{actions.cell(row)}</div>}
                </div>
                {meta.length > 0 && (
                  <dl className="mt-3 flex flex-col gap-2 text-[13px]">
                    {meta.map((col) => (
                      <div key={col.key} className="flex items-center justify-between gap-4">
                        <dt className="text-muted shrink-0">{col.header}</dt>
                        <dd className="text-ink min-w-0 text-right">{col.cell(row)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            ))}
      </ul>
    </div>
  );
}
