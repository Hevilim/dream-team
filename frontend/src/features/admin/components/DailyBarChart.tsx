import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { DayCount } from '@/api/types';
import { useFormat } from '@/lib/format';

export interface DailyBarChartProps {
  data: DayCount[];
  /** Accessible name of the chart, e.g. “Sign-ups per day, last 14 days”. */
  label: string;
  /** Tooltip line for a value: `(count) => "3 sign-ups"`. */
  valueLabel: (count: number) => string;
  height?: number;
}

/** Smallest “round” step (1, 2, 2.5, 5 × 10ⁿ, whole numbers only) that is ≥ `raw`. */
function niceStep(raw: number): number {
  if (raw <= 1) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / pow;
  const nice = unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 && pow >= 10 ? 2.5 : unit <= 5 ? 5 : 10;
  return nice * pow;
}

interface TooltipPayload {
  active?: boolean;
  payload?: readonly { payload?: DayCount }[];
}

/**
 * One series of daily counts as thin columns. Chart style of the product: hairline
 * horizontal grid, no axis lines, muted tabular ticks, brand-coloured marks with a rounded
 * top, tooltip in text tokens. Colours are CSS variables, so both themes work unchanged.
 * A visually hidden table carries the same numbers for screen readers.
 */
export function DailyBarChart({ data, label, valueLabel, height = 200 }: DailyBarChartProps) {
  const f = useFormat();
  const max = Math.max(0, ...data.map((d) => d.count));
  const step = niceStep(max / 4);
  const ticks = [0, 1, 2, 3, 4].map((i) => i * step);
  const tick = { fill: 'var(--faint)', fontSize: 11 };

  const renderTooltip = ({ active, payload }: TooltipPayload) => {
    const point = payload?.[0]?.payload;
    if (!active || !point) return null;
    return (
      <div className="border-line bg-surface rounded-lg border px-2.5 py-1.5 shadow-md">
        <p className="text-muted text-xs">{f.date(point.date)}</p>
        <p className="tabular text-ink text-[13px] font-semibold">{valueLabel(point.count)}</p>
      </div>
    );
  };

  return (
    <figure className="m-0">
      <div role="img" aria-label={label} style={{ height }} className="tabular w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
            accessibilityLayer={false}
          >
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="date"
              tickFormatter={(value: string) => f.dayMonth(value)}
              tick={tick}
              tickLine={false}
              axisLine={{ stroke: 'var(--line-strong)' }}
              interval="preserveStartEnd"
              minTickGap={24}
              tickMargin={6}
            />
            <YAxis
              allowDecimals={false}
              domain={[0, step * 4]}
              ticks={ticks}
              tickFormatter={(value: number) => f.number(value)}
              tick={tick}
              tickLine={false}
              axisLine={false}
              width={36}
            />
            <Tooltip
              content={renderTooltip}
              cursor={{ fill: 'var(--hover)', opacity: 0.6 }}
              isAnimationActive={false}
            />
            <Bar
              dataKey="count"
              fill="var(--brand)"
              radius={[4, 4, 0, 0]}
              maxBarSize={24}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      {/* A table ignores the 1px box of `sr-only`, so the wrapper is what gets hidden. */}
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <tbody>
            {data.map((d) => (
              <tr key={d.date}>
                <th scope="row">{f.date(d.date)}</th>
                <td>{valueLabel(d.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
