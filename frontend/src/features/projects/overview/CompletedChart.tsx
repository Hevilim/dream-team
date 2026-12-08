import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { DayCount } from '@/api/types';
import { formatDate, formatDayMonth, useFormat } from '@/lib/format';

/**
 * Tasks completed per day (last 14 days). One series → one hue (brand), no legend; the card
 * title names it. Colours are design tokens, so the chart follows the theme. Screen readers get
 * a summary and a data table instead of the SVG.
 */
export function CompletedChart({ data }: { data: DayCount[] }) {
  const { t } = useTranslation();
  useFormat();
  const total = useMemo(() => data.reduce((sum, d) => sum + d.count, 0), [data]);
  const best = useMemo(
    () => data.reduce<DayCount | null>((top, d) => (d.count > (top?.count ?? 0) ? d : top), null),
    [data],
  );

  const summary =
    total === 0
      ? t('projects:overview.chart.summaryEmpty')
      : t('projects:overview.chart.summary', {
          count: total,
          date: best ? formatDate(best.date) : '',
          max: best?.count ?? 0,
        });

  return (
    <div>
      <div role="img" aria-label={summary} className="relative h-44 w-full sm:h-52">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
            accessibilityLayer={false}
          >
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="date"
              tickFormatter={(value: string) => formatDayMonth(value)}
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--line-strong)' }}
              interval="preserveStartEnd"
              minTickGap={24}
            />
            <YAxis
              allowDecimals={false}
              domain={[0, (max: number) => Math.max(4, max)]}
              tick={{ fill: 'var(--muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={28}
            />
            <Tooltip
              cursor={{ fill: 'var(--hover)', opacity: 0.6 }}
              isAnimationActive={false}
              content={({ active, payload }) => {
                const point = payload?.[0]?.payload as DayCount | undefined;
                if (!active || !point) return null;
                return (
                  <div className="border-line bg-surface rounded-lg border px-2.5 py-1.5 text-xs shadow-md">
                    <p className="text-muted">{formatDate(point.date)}</p>
                    <p className="text-ink tabular mt-0.5 font-semibold">
                      {t('projects:overview.chart.tooltip', { count: point.count })}
                    </p>
                  </div>
                );
              }}
            />
            <Bar
              dataKey="count"
              fill="var(--brand)"
              radius={[4, 4, 0, 0]}
              maxBarSize={22}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
        {total === 0 && (
          <p className="text-muted pointer-events-none absolute inset-x-0 top-1/3 px-6 text-center text-[13px]">
            {t('projects:overview.chart.empty')}
          </p>
        )}
      </div>
      <table className="sr-only">
        <caption>{t('projects:overview.chart.title')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('projects:overview.chart.date')}</th>
            <th scope="col">{t('projects:overview.chart.completed')}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.date}>
              <th scope="row">{formatDate(d.date)}</th>
              <td>{d.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
