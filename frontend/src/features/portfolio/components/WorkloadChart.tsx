import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Portfolio } from '@/api/types';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Tooltip } from '@/components/ui/Tooltip';
import { useFormat } from '@/lib/format';
import { displayName } from '@/lib/user';

const COLLAPSED = 8;

/**
 * Open tasks per person as horizontal bars; the overdue share of each bar is drawn in the
 * danger colour (a 2 px gap separates the two segments). One scale for every row, the total
 * is written at the tip of the bar; the breakdown is each row's tooltip and accessible name.
 */
export function WorkloadChart({ workload }: { workload: Portfolio['workload'] }) {
  const { t } = useTranslation();
  const f = useFormat();
  const [expanded, setExpanded] = useState(false);

  const rows = [...workload].sort((a, b) => b.open_tasks - a.open_tasks || b.overdue - a.overdue);
  const visible = expanded ? rows : rows.slice(0, COLLAPSED);
  const max = Math.max(1, ...rows.map((r) => r.open_tasks));

  return (
    <div>
      <ul className="text-muted mb-4 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-hidden>
        <li className="flex items-center gap-1.5">
          <span className="bg-brand size-2.5 rounded-[3px]" />
          {t('portfolio:workload.onSchedule')}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="bg-danger-solid size-2.5 rounded-[3px]" />
          {t('portfolio:workload.overdue')}
        </li>
      </ul>

      <ul className="flex flex-col gap-1" aria-label={t('portfolio:workload.title')}>
        {visible.map((row) => {
          const overdue = Math.min(row.overdue, row.open_tasks);
          const onTime = row.open_tasks - overdue;
          const summary = t('portfolio:workload.summary', {
            name: displayName(row.user),
            open: t('portfolio:workload.openCount', { count: row.open_tasks }),
            overdue: t('portfolio:workload.overdueCount', { count: overdue }),
          });
          return (
            <li key={row.user.id}>
              <Tooltip content={summary} side="top" align="start">
                <button
                  type="button"
                  aria-label={summary}
                  className="hover:bg-subtle focus-visible:bg-subtle -mx-2 flex w-[calc(100%+1rem)] cursor-default items-center gap-3 rounded-md px-2 py-1.5 text-left"
                >
                  <span className="flex w-28 shrink-0 items-center gap-2 sm:w-44">
                    <Avatar user={row.user} size="sm" />
                    <span className="text-ink min-w-0 truncate text-[13px]">
                      {displayName(row.user)}
                    </span>
                  </span>
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span
                      className="flex h-3 min-w-0 gap-0.5"
                      style={{ width: `${(row.open_tasks / max) * 100}%` }}
                    >
                      {onTime > 0 && (
                        <span
                          className="bg-brand h-full min-w-0.5 last:rounded-r-[4px]"
                          style={{ flexGrow: onTime, flexBasis: 0 }}
                        />
                      )}
                      {overdue > 0 && (
                        <span
                          className="bg-danger-solid h-full min-w-0.5 rounded-r-[4px]"
                          style={{ flexGrow: overdue, flexBasis: 0 }}
                        />
                      )}
                    </span>
                    <span className="tabular text-ink shrink-0 text-[13px] font-medium">
                      {f.number(row.open_tasks)}
                    </span>
                  </span>
                </button>
              </Tooltip>
            </li>
          );
        })}
      </ul>

      {rows.length > COLLAPSED && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2 -ml-2"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded
            ? t('portfolio:showLess')
            : t('portfolio:workload.showAll', { count: rows.length })}
        </Button>
      )}
    </div>
  );
}
