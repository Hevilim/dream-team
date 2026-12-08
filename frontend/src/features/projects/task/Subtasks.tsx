import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toastError } from '@/api/errors';
import {
  SUBTASK_TITLE_MAX,
  useAddSubtask,
  useDeleteSubtask,
  useUpdateSubtask,
  type Subtask,
} from '@/api/taskExtras';
import type { Task } from '@/api/types';
import { Checkbox } from '@/components/ui/Checkbox';
import { IconButton } from '@/components/ui/IconButton';
import { ProgressBar } from '@/components/ui/Progress';
import { cn } from '@/lib/cn';

const restrictToVerticalAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 });

export interface SubtasksProps {
  task: Pick<Task, 'id' | 'project_id'>;
  subtasks: Subtask[];
  /** Manager or assignee. */
  canEdit: boolean;
}

/** Checklist of the task: add (Enter keeps adding), tick, rename inline, drag to reorder, delete. */
export function Subtasks({ task, subtasks, canEdit }: SubtasksProps) {
  const { t } = useTranslation();
  const add = useAddSubtask(task);
  const update = useUpdateSubtask(task);
  const remove = useDeleteSubtask(task);
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const done = subtasks.filter((s) => s.is_done).length;
  const total = subtasks.length;
  const tooLong = draft.trim().length > SUBTASK_TITLE_MAX;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const to = subtasks.findIndex((s) => s.id === over.id);
    if (to === -1) return;
    update.mutate({ id: String(active.id), position: to }, { onError: toastError });
  };

  const submit = () => {
    const title = draft.trim();
    if (!title || tooLong) return;
    add.mutate(title, { onError: toastError });
    setDraft('');
    inputRef.current?.focus();
  };

  return (
    <section aria-labelledby="task-subtasks-heading">
      <div className="mb-2 flex min-h-8 items-center gap-3">
        <h3 id="task-subtasks-heading" className="text-ink text-[13px] font-semibold">
          {t('board:subtasks.title')}
        </h3>
        {total > 0 && (
          <>
            <span className="tabular text-muted text-xs font-medium">
              {t('board:subtasks.progress', { done, total })}
            </span>
            <ProgressBar
              size="sm"
              tone={done === total ? 'success' : 'brand'}
              value={(done / total) * 100}
              label={t('board:subtasks.progressLabel', { done, total })}
              className="max-w-40 flex-1"
            />
          </>
        )}
      </div>

      {total === 0 && !canEdit && (
        <p className="text-faint text-sm">{t('board:subtasks.empty')}</p>
      )}

      {total > 0 && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={[restrictToVerticalAxis]}
          onDragEnd={onDragEnd}
          accessibility={{
            screenReaderInstructions: { draggable: t('board:subtasks.dndInstructions') },
          }}
        >
          <SortableContext items={subtasks.map((s) => s.id)} strategy={verticalListSortingStrategy}>
            <ul className="flex flex-col">
              {subtasks.map((s) => (
                <SubtaskRow
                  key={s.id}
                  subtask={s}
                  canEdit={canEdit}
                  onToggle={(is_done) =>
                    update.mutate({ id: s.id, is_done }, { onError: toastError })
                  }
                  onRename={(title) => update.mutate({ id: s.id, title }, { onError: toastError })}
                  onDelete={() => remove.mutate(s.id, { onError: toastError })}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      {canEdit &&
        (adding || total === 0 ? (
          <div className="mt-1">
            <div className="flex items-center gap-2 pl-7">
              <input
                ref={inputRef}
                autoFocus={adding}
                value={draft}
                enterKeyHint="enter"
                aria-label={t('board:subtasks.addLabel')}
                aria-invalid={tooLong || undefined}
                placeholder={t('board:subtasks.placeholder')}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submit();
                  }
                  if (e.key === 'Escape' && adding) {
                    e.stopPropagation();
                    setDraft('');
                    setAdding(false);
                  }
                }}
                onBlur={() => {
                  if (!draft.trim()) setAdding(false);
                }}
                className="border-line-strong text-ink placeholder:text-faint focus:border-brand focus:ring-halo h-9 min-w-0 flex-1 rounded-md border border-dashed bg-transparent px-2.5 text-sm outline-none focus:border-solid focus:ring-3 pointer-coarse:h-11"
              />
            </div>
            <p className={cn('mt-1 pl-7 text-xs', tooLong ? 'text-danger-ink' : 'text-faint')}>
              {tooLong
                ? t('board:subtasks.tooLong', { max: SUBTASK_TITLE_MAX })
                : t('board:subtasks.hint')}
            </p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="text-muted hover:bg-subtle hover:text-ink mt-1 inline-flex min-h-8 items-center gap-2 rounded-md px-2 text-sm pointer-coarse:min-h-11"
          >
            <Plus aria-hidden className="size-4" />
            {t('board:subtasks.add')}
          </button>
        ))}
    </section>
  );
}

function SubtaskRow({
  subtask,
  canEdit,
  onToggle,
  onRename,
  onDelete,
}: {
  subtask: Subtask;
  canEdit: boolean;
  onToggle: (done: boolean) => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const temp = subtask.id.startsWith('temp-');
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: subtask.id, disabled: !canEdit || temp });

  const commit = () => {
    if (draft === null) return;
    const title = draft.trim();
    setDraft(null);
    if (title && title !== subtask.title && title.length <= SUBTASK_TITLE_MAX) onRename(title);
  };

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'group hover:bg-subtle relative flex min-h-9 items-center gap-2 rounded-md pr-1 pointer-coarse:min-h-11',
        isDragging && 'bg-surface z-10 shadow-md',
      )}
    >
      {canEdit ? (
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={t('board:subtasks.reorder', { title: subtask.title })}
          className="text-faint hover:text-ink flex h-8 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded active:cursor-grabbing pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100"
        >
          <GripVertical aria-hidden className="size-4" />
        </button>
      ) : (
        <span className="w-5 shrink-0" />
      )}
      <Checkbox
        checked={subtask.is_done}
        disabled={!canEdit || temp}
        onCheckedChange={onToggle}
        aria-label={t('board:subtasks.toggle', { title: subtask.title })}
      />
      {draft !== null ? (
        <input
          autoFocus
          value={draft}
          aria-label={t('board:subtasks.rename')}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            }
            if (e.key === 'Escape') {
              e.stopPropagation();
              setDraft(null);
            }
          }}
          className="border-brand text-ink focus:ring-halo h-8 min-w-0 flex-1 rounded-md border bg-transparent px-2 text-sm outline-none focus:ring-3"
        />
      ) : canEdit ? (
        <button
          type="button"
          onClick={() => !temp && setDraft(subtask.title)}
          aria-label={t('board:subtasks.renameItem', { title: subtask.title })}
          className={cn(
            'min-w-0 flex-1 cursor-text py-1.5 text-left text-sm break-words',
            subtask.is_done ? 'text-muted line-through decoration-1' : 'text-ink',
            temp && 'opacity-60',
          )}
        >
          {subtask.title}
        </button>
      ) : (
        <span
          className={cn(
            'min-w-0 flex-1 py-1.5 text-sm break-words',
            subtask.is_done ? 'text-muted line-through decoration-1' : 'text-ink',
          )}
        >
          {subtask.title}
        </span>
      )}
      {canEdit && draft === null && !temp && (
        <IconButton
          size="sm"
          variant="danger"
          icon={<Trash2 />}
          label={t('board:subtasks.delete', { title: subtask.title })}
          onClick={onDelete}
          className="pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100"
        />
      )}
    </li>
  );
}
