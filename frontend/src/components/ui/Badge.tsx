import { ArrowDown, ArrowUp, Check, Circle, CircleDashed, Minus, Timer } from 'lucide-react';
import type { HTMLAttributes, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Health, Priority, Role, ScopedRole, TaskStatus } from '@/api/types';
import { cn } from '@/lib/cn';

export type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'accent';

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-neutral-soft text-neutral-ink',
  brand: 'bg-brand-soft text-brand-ink',
  success: 'bg-success-soft text-success-ink',
  warning: 'bg-warning-soft text-warning-ink',
  danger: 'bg-danger-soft text-danger-ink',
  info: 'bg-info-soft text-info-ink',
  accent: 'bg-accent text-on-accent',
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  icon?: ReactNode;
  /** Small coloured dot before the text. */
  dot?: boolean;
  size?: 'sm' | 'md';
}

export function Badge({
  tone = 'neutral',
  icon,
  dot,
  size = 'md',
  className,
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full shrink-0 items-center gap-1 rounded-full font-medium whitespace-nowrap',
        size === 'sm' ? 'text-2xs h-5 px-1.5' : 'h-[22px] px-2 text-xs',
        tones[tone],
        className,
      )}
      {...rest}
    >
      {dot && <span aria-hidden className="size-1.5 rounded-full bg-current opacity-80" />}
      {icon && <span className="inline-flex shrink-0 [&>svg]:size-3">{icon}</span>}
      <span className="truncate">{children}</span>
    </span>
  );
}

/* ---- domain badges: one place that defines how statuses look ------ */

export const STATUS_TONE: Record<TaskStatus, BadgeTone> = {
  not_done: 'neutral',
  in_progress: 'info',
  done: 'success',
};
const STATUS_ICON: Record<TaskStatus, ReactNode> = {
  not_done: <CircleDashed />,
  in_progress: <Timer />,
  done: <Check strokeWidth={3} />,
};

/** Task status: not done = neutral, in progress = blue, done = green. */
export function StatusBadge({
  status,
  ...rest
}: { status: TaskStatus } & Omit<BadgeProps, 'tone'>) {
  const { t } = useTranslation();
  return (
    <Badge tone={STATUS_TONE[status]} icon={STATUS_ICON[status]} {...rest}>
      {t(`common:status.${status}`)}
    </Badge>
  );
}

/** Small solid dot in the status colour (board column headers, legends). */
export function StatusDot({ status, className }: { status: TaskStatus; className?: string }) {
  const color = {
    not_done: 'bg-neutral-solid',
    in_progress: 'bg-info-solid',
    done: 'bg-success-solid',
  }[status];
  return (
    <span
      aria-hidden
      className={cn('inline-block size-2 shrink-0 rounded-full', color, className)}
    />
  );
}

export const PRIORITY_TONE: Record<Priority, BadgeTone> = {
  low: 'neutral',
  medium: 'warning',
  high: 'danger',
};
const PRIORITY_ICON: Record<Priority, ReactNode> = {
  low: <ArrowDown strokeWidth={2.5} />,
  medium: <Minus strokeWidth={2.5} />,
  high: <ArrowUp strokeWidth={2.5} />,
};

export function PriorityBadge({
  priority,
  ...rest
}: { priority: Priority } & Omit<BadgeProps, 'tone'>) {
  const { t } = useTranslation();
  return (
    <Badge tone={PRIORITY_TONE[priority]} icon={PRIORITY_ICON[priority]} {...rest}>
      {t(`common:priority.${priority}`)}
    </Badge>
  );
}

/** Roles stay off the accent: member = neutral, manager = outlined ink, admin = solid ink. */
export function RoleBadge({
  role,
  className,
  ...rest
}: { role: Role | ScopedRole } & Omit<BadgeProps, 'tone'>) {
  const { t } = useTranslation();
  const look =
    role === 'admin'
      ? 'bg-ink text-canvas'
      : role === 'manager'
        ? 'bg-surface text-ink ring-line-strong ring-1 ring-inset'
        : undefined;
  return (
    <Badge tone="neutral" className={cn(look, className)} {...rest}>
      {t(`common:role.${role}`)}
    </Badge>
  );
}

const HEALTH_TONE: Record<Health, BadgeTone> = {
  on_track: 'success',
  at_risk: 'warning',
  off_track: 'danger',
};

export function HealthBadge({ health, ...rest }: { health: Health } & Omit<BadgeProps, 'tone'>) {
  const { t } = useTranslation();
  return (
    <Badge
      tone={HEALTH_TONE[health]}
      icon={<Circle fill="currentColor" className="size-2!" />}
      {...rest}
    >
      {t(`common:health.${health}`)}
    </Badge>
  );
}
