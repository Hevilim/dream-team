import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { toastError } from '@/api/errors';
import { useUpdateTask } from '@/api/tasks';
import { TASK_STATUSES, type Task, type TaskStatus } from '@/api/types';
import { STATUS_TONE, StatusBadge, StatusDot } from '@/components/ui/Badge';
import {
  DropdownMenu,
  DropdownMenuCheckItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { cn } from '@/lib/cn';

const TRIGGER_TONE: Record<string, string> = {
  neutral: 'bg-neutral-soft text-neutral-ink',
  warning: 'bg-warning-soft text-warning-ink',
  success: 'bg-success-soft text-success-ink',
};

/**
 * Inline status switcher for a task row (optimistic through `useUpdateTask`).
 * Pass `readOnly` when the viewer may not change the status — a plain badge is shown.
 */
export function TaskStatusMenu({
  task,
  readOnly,
  onChanged,
  className,
}: {
  task: Task;
  readOnly?: boolean;
  onChanged?: (status: TaskStatus) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const update = useUpdateTask();
  if (readOnly) return <StatusBadge status={task.status} className={className} />;

  const change = (status: TaskStatus) => {
    if (status === task.status) return;
    // Promise handlers (not per-call callbacks): the row often unmounts when the task
    // moves to another group, and callbacks of an unmounted observer are dropped.
    update.mutateAsync({ id: task.id, projectId: task.project_id, input: { status } }).then(
      () => {
        toast.success(t(`tasks:statusToast.${status}`), { id: `task-status-${task.id}` });
        onChanged?.(status);
      },
      toastError,
    );
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t('common:status.label') + ': ' + t(`common:status.${task.status}`)}
        className={cn(
          // 22 px pill with an invisible 46 px tall hit area (touch target without changing density).
          "relative inline-flex h-[22px] before:absolute before:-inset-x-1 before:-inset-y-3 before:content-['']",
          'max-w-full shrink-0 items-center gap-1 rounded-full pr-1.5 pl-2 text-xs font-medium whitespace-nowrap',
          'hover:ring-line-strong transition-shadow duration-150 hover:ring-2 data-[state=open]:ring-2',
          TRIGGER_TONE[STATUS_TONE[task.status]],
          className,
        )}
      >
        <StatusDot status={task.status} className="size-1.5" />
        <span className="truncate">{t(`common:status.${task.status}`)}</span>
        <ChevronDown aria-hidden className="size-3 shrink-0 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {TASK_STATUSES.map((status) => (
          <DropdownMenuCheckItem
            key={status}
            checked={status === task.status}
            icon={<StatusDot status={status} />}
            onSelect={() => change(status)}
          >
            {t(`common:status.${status}`)}
          </DropdownMenuCheckItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
