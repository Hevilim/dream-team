import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

const clamp = (v: number) => Math.max(0, Math.min(100, Number.isFinite(v) ? v : 0));

export type ProgressTone = 'brand' | 'success' | 'warning' | 'danger' | 'neutral';
const bar: Record<ProgressTone, string> = {
  brand: 'bg-brand',
  success: 'bg-success-solid',
  warning: 'bg-warning-solid',
  danger: 'bg-danger-solid',
  neutral: 'bg-neutral-solid',
};
const stroke: Record<ProgressTone, string> = {
  brand: 'stroke-brand',
  success: 'stroke-success-solid',
  warning: 'stroke-warning-solid',
  danger: 'stroke-danger-solid',
  neutral: 'stroke-neutral-solid',
};

export interface ProgressBarProps {
  /** 0..100 */
  value: number;
  tone?: ProgressTone;
  size?: 'sm' | 'md';
  /** Accessible name, e.g. "Project progress". */
  label: string;
  /** Marker for the expected position (0..100), e.g. share of the timeline elapsed. */
  marker?: number;
  className?: string;
}

export function ProgressBar({
  value,
  tone = 'brand',
  size = 'md',
  label,
  marker,
  className,
}: ProgressBarProps) {
  const v = clamp(value);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(v)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn(
        'bg-hover relative w-full rounded-full',
        size === 'sm' ? 'h-1' : 'h-1.5',
        className,
      )}
    >
      <div
        className={cn('h-full rounded-full transition-[width] duration-300 ease-out', bar[tone])}
        style={{ width: `${v}%` }}
      />
      {marker !== undefined && (
        <span
          aria-hidden
          className="bg-ink/60 absolute -top-1 -bottom-1 w-0.5 rounded-full"
          style={{ left: `${clamp(marker)}%` }}
        />
      )}
    </div>
  );
}

export interface SegmentedProgressProps {
  done: number;
  inProgress: number;
  notDone: number;
  label: string;
  className?: string;
}

/** Stacked bar: done (green) / in progress (amber) / not done (track). */
export function SegmentedProgress({
  done,
  inProgress,
  notDone,
  label,
  className,
}: SegmentedProgressProps) {
  const total = done + inProgress + notDone;
  const pct = (n: number) => (total ? (n / total) * 100 : 0);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(pct(done))}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn('bg-hover flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full', className)}
    >
      {done > 0 && (
        <div
          className="bg-success-solid h-full transition-[width] duration-300"
          style={{ width: `${pct(done)}%` }}
        />
      )}
      {inProgress > 0 && (
        <div
          className="bg-warning-solid h-full transition-[width] duration-300"
          style={{ width: `${pct(inProgress)}%` }}
        />
      )}
    </div>
  );
}

export interface ProgressRingProps {
  /** 0..100 */
  value: number;
  size?: number;
  thickness?: number;
  tone?: ProgressTone;
  label: string;
  /** Centre content; defaults to the rounded percentage. Pass `null` to leave it empty. */
  children?: ReactNode;
  className?: string;
}

export function ProgressRing({
  value,
  size = 56,
  thickness = 5,
  tone = 'brand',
  label,
  children,
  className,
}: ProgressRingProps) {
  const v = clamp(value);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(v)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={thickness}
          className="stroke-hover"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={thickness}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
          className={cn('transition-[stroke-dashoffset] duration-500 ease-out', stroke[tone])}
        />
      </svg>
      {children !== null && (
        <span
          className="tabular text-ink absolute inset-0 flex items-center justify-center font-semibold"
          style={{ fontSize: Math.max(10, Math.round(size * 0.24)) }}
        >
          {children ?? `${Math.round(v)}%`}
        </span>
      )}
    </div>
  );
}
