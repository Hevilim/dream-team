import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Adds hover feedback for clickable cards (wrap content in a link/button for semantics). */
  interactive?: boolean;
  padding?: 'none' | 'sm' | 'md';
}

/** Surface with a hairline border. Compose with CardHeader / CardBody when needed. */
export const Card = forwardRef<HTMLDivElement, CardProps>(function Card(
  { className, interactive, padding = 'md', ...rest },
  ref,
) {
  return (
    <div
      ref={ref}
      className={cn(
        'border-line bg-surface rounded-xl border',
        padding === 'md' && 'p-4 sm:p-5',
        padding === 'sm' && 'p-3',
        interactive &&
          'hover:border-line-strong transition-[border-color,box-shadow] duration-150 hover:shadow-sm',
        className,
      )}
      {...rest}
    />
  );
});

export interface CardHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Right-aligned controls. */
  actions?: ReactNode;
  className?: string;
}

export function CardHeader({ title, description, actions, className }: CardHeaderProps) {
  return (
    <div className={cn('mb-4 flex items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h3 className="text-ink text-sm leading-5 font-semibold">{title}</h3>
        {description && <p className="text-muted mt-0.5 text-[13px]">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </div>
  );
}

export interface StatCardProps {
  label: ReactNode;
  value: ReactNode;
  /** Secondary line under the value. */
  hint?: ReactNode;
  icon?: ReactNode;
  className?: string;
}

/** Single number with a label — dashboard stats. The value uses tabular figures. */
export function StatCard({ label, value, hint, icon, className }: StatCardProps) {
  return (
    <Card className={cn('flex flex-col gap-1', className)}>
      <div className="text-muted flex items-center justify-between gap-2 text-[13px]">
        <span className="truncate">{label}</span>
        {icon && <span className="text-faint shrink-0 [&>svg]:size-4">{icon}</span>}
      </div>
      <div className="tabular font-display text-ink text-2xl leading-8 font-semibold">{value}</div>
      {hint && <div className="text-muted text-xs">{hint}</div>}
    </Card>
  );
}
