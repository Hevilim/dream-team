import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PRIORITIES, TASK_STATUSES, type Priority, type TaskStatus } from '@/api/types';
import { StatusDot } from '@/components/ui/Badge';
import type { SelectOption } from '@/components/ui/Select';

const PRIORITY_ICON: Record<Priority, ReactNode> = {
  low: <ArrowDown className="text-neutral-ink" strokeWidth={2.5} />,
  medium: <Minus className="text-warning-ink" strokeWidth={2.5} />,
  high: <ArrowUp className="text-danger-ink" strokeWidth={2.5} />,
};

/** Options for the status `<Select>` in the column order of the board. */
export function useStatusOptions(): SelectOption<TaskStatus>[] {
  const { t } = useTranslation();
  return TASK_STATUSES.map((status) => ({
    value: status,
    label: t(`common:status.${status}`),
    icon: <StatusDot status={status} />,
  }));
}

/** Options for the priority `<Select>`, most urgent first. */
export function usePriorityOptions(): SelectOption<Priority>[] {
  const { t } = useTranslation();
  return [...PRIORITIES].reverse().map((priority) => ({
    value: priority,
    label: t(`common:priority.${priority}`),
    icon: PRIORITY_ICON[priority],
  }));
}
