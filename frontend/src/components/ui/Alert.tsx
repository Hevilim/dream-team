import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type AlertTone = 'danger' | 'warning' | 'success' | 'info';

const tones: Record<AlertTone, { box: string; icon: ReactNode }> = {
  danger: { box: 'border-danger-solid/25 bg-danger-soft text-danger-ink', icon: <CircleAlert /> },
  warning: {
    box: 'border-warning-solid/30 bg-warning-soft text-warning-ink',
    icon: <TriangleAlert />,
  },
  success: {
    box: 'border-success-solid/25 bg-success-soft text-success-ink',
    icon: <CircleCheck />,
  },
  info: { box: 'border-info-solid/25 bg-info-soft text-info-ink', icon: <Info /> },
};

/** Inline message inside a form or panel (form-level errors, notices). */
export function Alert({
  tone = 'danger',
  title,
  children,
  className,
}: {
  tone?: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn(
        'flex gap-2.5 rounded-lg border px-3 py-2.5 text-[13px] leading-5',
        tones[tone].box,
        className,
      )}
    >
      <span aria-hidden className="mt-0.5 shrink-0 [&>svg]:size-4">
        {tones[tone].icon}
      </span>
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div>{children}</div>}
      </div>
    </div>
  );
}
