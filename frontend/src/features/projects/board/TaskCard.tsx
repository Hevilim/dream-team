import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowRight,
  CalendarDays,
  Ellipsis,
  Lock,
  PanelRightOpen,
  Trash2,
} from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { TASK_STATUSES, type Task, type TaskStatus } from '@/api/types';
import { Avatar } from '@/components/ui/Avatar';
import { PriorityBadge, StatusDot } from '@/components/ui/Badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { formatDay, useFormat } from '@/lib/format';
import { deadlineTone } from '../lib';
import { UnassignedIcon } from '../task/MemberPicker';
import { CardLabels, CardCounts } from './cardMeta';

export interface TaskCardProps {
  task: Task;
  /** Column the card is shown in (differs from `task.status` while a move is in flight). */
  status: TaskStatus;
  /** Assignee, project manager or admin: may drag the card / change its status. */
  movable: boolean;
  canManage: boolean;
  onOpen: (task: Task) => void;
  onMove: (task: Task, status: TaskStatus) => void;
  onDelete: (task: Task) => void;
}

/** Card face — also rendered inside the drag overlay. */
export function TaskCardBody({
  task,
  status,
  movable,
  menu,
}: {
  task: Task;
  status: TaskStatus;
  movable: boolean;
  menu?: React.ReactNode;
}) {
  const { t } = useTranslation();
  useFormat();
  const tone = deadlineTone(task.deadline, status === 'done');

  return (
    <>
      <CardLabels labels={task.labels ?? []} />
      <div className="flex items-start gap-1">
        <p className="text-ink line-clamp-3 min-w-0 flex-1 text-sm leading-5 font-medium break-words">
          {task.title}
        </p>
        {menu}
      </div>
      <div className="mt-2.5 flex min-h-6 items-center gap-2">
        <PriorityBadge priority={task.priority} size="sm" />
        {task.deadline && (
          <span
            className={cn(
              'text-2xs inline-flex h-5 min-w-0 items-center gap-1 rounded-full px-1.5 font-medium whitespace-nowrap',
              tone === 'overdue' && 'bg-danger-soft text-danger-ink',
              tone === 'soon' && 'bg-warning-soft text-warning-ink',
              (tone === 'normal' || tone === 'done') && 'text-muted',
            )}
          >
            <CalendarDays aria-hidden className="size-3 shrink-0" />
            <span className="truncate">
              {tone === 'overdue' && <span className="sr-only">{t('board:card.overdue')} </span>}
              {formatDay(task.deadline)}
            </span>
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          <CardCounts task={task} />
          {!movable && (
            <Tooltip content={t('board:card.locked')}>
              <span
                tabIndex={-1}
                aria-label={t('board:card.locked')}
                role="img"
                className="text-faint inline-flex"
              >
                <Lock aria-hidden className="size-3.5" />
              </span>
            </Tooltip>
          )}
          {task.assignee ? <Avatar user={task.assignee} size="sm" /> : <UnassignedIcon />}
        </span>
      </div>
    </>
  );
}

export const cardClass =
  'border-line bg-surface rounded-lg border p-3 shadow-xs select-none [-webkit-touch-callout:none]';

/** Sortable kanban card: drag with mouse / long-press / keyboard, click or Enter to open. */
export const TaskCard = memo(function TaskCard({
  task,
  status,
  movable,
  canManage,
  onOpen,
  onMove,
  onDelete,
}: TaskCardProps) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: { draggable: !movable, droppable: false },
    attributes: { roleDescription: t('board:dnd.roleDescription') },
  });

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-no-dnd
          aria-label={t('board:card.menu', { title: task.title })}
          onClick={(e) => e.stopPropagation()}
          className="text-faint hover:bg-hover hover:text-ink data-[state=open]:bg-hover -mt-1 -mr-1.5 flex size-7 shrink-0 items-center justify-center rounded-md transition-opacity duration-150 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:size-9 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-visible:opacity-100"
        >
          <Ellipsis aria-hidden className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-64"
        // React events bubble through portals: keep menu clicks / keys away from the card.
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <DropdownMenuItem icon={<PanelRightOpen />} onSelect={() => onOpen(task)}>
          {t('board:card.open')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t('board:card.moveTo')}</DropdownMenuLabel>
        {TASK_STATUSES.map((s) => (
          <DropdownMenuItem
            key={s}
            icon={s === status ? <StatusDot status={s} className="mx-1" /> : <ArrowRight />}
            disabled={!movable || s === status}
            trailing={s === status ? t('board:card.current') : undefined}
            onSelect={() => onMove(task, s)}
          >
            {t(`common:status.${s}`)}
          </DropdownMenuItem>
        ))}
        {!movable && (
          <p className="text-muted flex items-start gap-2 px-2 pt-1 pb-2 text-xs leading-4">
            <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {t('board:card.locked')}
          </p>
        )}
        {canManage && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem tone="danger" icon={<Trash2 />} onSelect={() => onDelete(task)}>
              {t('board:task.delete.action')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <li className="list-none">
      <div
        ref={setNodeRef}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        {...attributes}
        {...listeners}
        aria-disabled={undefined}
        data-task-id={task.id}
        data-movable={movable}
        onClick={() => onOpen(task)}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && e.key === 'Enter') {
            e.preventDefault();
            onOpen(task);
            return;
          }
          listeners?.onKeyDown?.(e);
        }}
        className={cn(
          cardClass,
          'group hover:border-line-strong relative transition-[border-color,box-shadow,opacity] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]',
          movable ? 'cursor-grab touch-manipulation active:cursor-grabbing' : 'cursor-pointer',
          isDragging && 'border-brand/50 bg-brand-soft/40 opacity-50 shadow-none',
        )}
      >
        <TaskCardBody task={task} status={status} movable={movable} menu={menu} />
      </div>
    </li>
  );
});
