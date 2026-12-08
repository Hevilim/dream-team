import { Check, Pencil, Plus, Search, Settings2, Tag, Trash2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { isApiError } from '@/api/client';
import { toastError } from '@/api/errors';
import {
  LABEL_NAME_MAX,
  MAX_TASK_LABELS,
  useCreateLabel,
  useDeleteLabel,
  useProjectLabels,
  useUpdateLabel,
} from '@/api/taskExtras';
import type { Label } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { Dialog } from '@/components/ui/Dialog';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/Popover';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';

export { LABEL_COLORS, labelColor, labelStyle, LabelDot, LabelChip } from '@/components/tasks/labels';
import { LABEL_COLORS, labelColor, LabelChip, LabelDot } from '@/components/tasks/labels';

/* ------------------------------------------------------------------ */
/* Searchable list (picker, board filter)                              */
/* ------------------------------------------------------------------ */

export interface LabelListProps {
  labels: Label[] | undefined;
  selected: ReadonlySet<string>;
  onToggle: (label: Label) => void;
  /** Managers: offer "Create “text”" when the search has no exact match. */
  onCreate?: (name: string) => void;
  creating?: boolean;
  label: string;
  /** Rows that can't be ticked any more (label limit reached). */
  limitReached?: boolean;
}

export function LabelList({
  labels,
  selected,
  onToggle,
  onCreate,
  creating,
  label,
  limitReached,
}: LabelListProps) {
  const { t } = useTranslation();
  const listId = useId();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const needle = q.trim().toLocaleLowerCase();

  const rows = useMemo(
    () => (labels ?? []).filter((l) => !needle || l.name.toLocaleLowerCase().includes(needle)),
    [labels, needle],
  );
  const exact = (labels ?? []).some((l) => l.name.toLocaleLowerCase() === needle);
  const canCreate = Boolean(onCreate && needle && !exact && q.trim().length <= LABEL_NAME_MAX);
  const count = rows.length + Number(canCreate);
  const activeIndex = Math.min(active, Math.max(0, count - 1));

  const choose = (i: number) => {
    const row = rows[i];
    if (row) {
      if (limitReached && !selected.has(row.id)) return;
      onToggle(row);
    } else if (canCreate && onCreate) {
      onCreate(q.trim());
      setQ('');
    }
  };

  return (
    <div className="flex max-h-[inherit] min-h-0 flex-col">
      <div className="border-line relative border-b">
        <Search
          aria-hidden
          className="text-faint pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
        />
        <input
          type="text"
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={count ? `${listId}-${activeIndex}` : undefined}
          aria-label={label}
          autoComplete="off"
          autoFocus
          value={q}
          maxLength={LABEL_NAME_MAX + 5}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (!count) return;
              const next = (activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + count) % count;
              setActive(next);
              document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: 'nearest' });
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(activeIndex);
            }
          }}
          placeholder={onCreate ? t('board:labels.searchOrCreate') : t('board:labels.search')}
          className="text-ink placeholder:text-faint h-10 w-full bg-transparent pr-3 pl-9 text-sm outline-none pointer-coarse:h-12"
        />
      </div>
      <ul id={listId} role="listbox" aria-label={label} className="max-h-64 overflow-y-auto p-1">
        {!labels &&
          [0, 1, 2].map((i) => (
            <li key={i} aria-hidden className="flex h-9 items-center gap-2.5 px-2">
              <Skeleton className="size-2.5 rounded-full" />
              <Skeleton className="h-3 w-28" />
            </li>
          ))}
        {labels && count === 0 && (
          <li className="text-muted px-3 py-4 text-center text-[13px]">
            {labels.length === 0 ? t('board:labels.none') : t('board:labels.noMatch')}
          </li>
        )}
        {rows.map((row, i) => {
          const isSelected = selected.has(row.id);
          const blocked = Boolean(limitReached && !isSelected);
          return (
            <li
              key={row.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={isSelected}
              aria-disabled={blocked || undefined}
              onMouseMove={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
              className={cn(
                'text-ink flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1 text-sm select-none pointer-coarse:min-h-11',
                i === activeIndex && 'bg-hover',
                blocked && 'cursor-not-allowed opacity-50',
              )}
            >
              <LabelDot color={row.color} className="size-2.5" />
              <span className="min-w-0 flex-1 truncate">{row.name}</span>
              {isSelected && <Check aria-hidden className="text-brand-ink size-4 shrink-0" />}
            </li>
          );
        })}
        {canCreate && (
          <li
            id={`${listId}-${rows.length}`}
            role="option"
            aria-selected={false}
            onMouseMove={() => setActive(rows.length)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(rows.length)}
            className={cn(
              'text-ink flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1 text-sm select-none pointer-coarse:min-h-11',
              activeIndex === rows.length && 'bg-hover',
            )}
          >
            <Plus aria-hidden className="text-muted size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {creating ? t('board:labels.creating') : t('board:labels.create', { name: q.trim() })}
            </span>
          </li>
        )}
      </ul>
      {limitReached && (
        <p className="text-muted border-line border-t px-3 py-2 text-xs">
          {t('board:labels.limit', { count: MAX_TASK_LABELS })}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Field in the drawer / create dialog                                 */
/* ------------------------------------------------------------------ */

/** Picks the next unused palette colour for a label created from the search box. */
export function nextLabelColor(existing: Label[] | undefined): string {
  const used = new Set((existing ?? []).map((l) => labelColor(l.color)));
  return LABEL_COLORS.find((c) => !used.has(c)) ?? LABEL_COLORS[(existing?.length ?? 0) % LABEL_COLORS.length] ?? '#8d897d';
}

export interface LabelFieldProps {
  projectId: string;
  value: Label[];
  onChange: (labels: Label[]) => void;
  canManage: boolean;
  /** Read-only display (members). */
  readOnly?: boolean;
  id?: string;
}

/** Chips of the task's labels + an "add" button opening the searchable picker. */
export function LabelField({ projectId, value, onChange, canManage, readOnly, id }: LabelFieldProps) {
  const { t } = useTranslation();
  const labels = useProjectLabels(projectId);
  const create = useCreateLabel(projectId);
  const [open, setOpen] = useState(false);
  const [manage, setManage] = useState(false);
  const selected = useMemo(() => new Set(value.map((l) => l.id)), [value]);

  if (readOnly) {
    return value.length ? (
      <ul className="flex flex-wrap gap-1.5" aria-label={t('board:labels.title')}>
        {value.map((l) => (
          <li key={l.id} className="max-w-full min-w-0">
            <LabelChip label={l} />
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-muted flex min-h-9 items-center text-sm">{t('board:labels.empty')}</p>
    );
  }

  const toggle = (label: Label) =>
    onChange(
      selected.has(label.id) ? value.filter((l) => l.id !== label.id) : [...value, label],
    );

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((l) => (
        <LabelChip
          key={l.id}
          label={l}
          onRemove={() => toggle(l)}
          removeLabel={t('board:labels.remove', { name: l.name })}
        />
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            aria-haspopup="listbox"
            className="border-line-strong text-muted hover:bg-subtle hover:text-ink inline-flex h-6 items-center gap-1 rounded-full border border-dashed px-2 text-xs font-medium pointer-coarse:h-9"
          >
            {value.length ? <Plus aria-hidden className="size-3.5" /> : <Tag aria-hidden className="size-3.5" />}
            {value.length ? t('board:labels.add') : t('board:labels.addFirst')}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72">
          <LabelList
            labels={labels.data}
            selected={selected}
            label={t('board:labels.title')}
            limitReached={value.length >= MAX_TASK_LABELS}
            onToggle={toggle}
            creating={create.isPending}
            onCreate={
              canManage
                ? (name) =>
                    create.mutate(
                      { name, color: nextLabelColor(labels.data) },
                      {
                        onSuccess: (label) => {
                          if (value.length < MAX_TASK_LABELS) onChange([...value, label]);
                          toast.success(t('board:labels.created'));
                        },
                        onError: toastError,
                      },
                    )
                : undefined
            }
          />
          {canManage && (
            <div className="border-line border-t p-1">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setManage(true);
                }}
                className="text-muted hover:bg-hover hover:text-ink flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm"
              >
                <Settings2 aria-hidden className="size-4" />
                {t('board:labels.manage')}
              </button>
            </div>
          )}
        </PopoverContent>
      </Popover>
      {canManage && <ManageLabelsDialog projectId={projectId} open={manage} onOpenChange={setManage} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Manage labels (managers)                                            */
/* ------------------------------------------------------------------ */

function ColorSwatches({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (c: string) => void;
  label: string;
}) {
  const { t } = useTranslation();
  const current = labelColor(value);
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {LABEL_COLORS.map((c, i) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={current === c}
          aria-label={t('board:labels.colorN', { n: i + 1 })}
          onClick={() => onChange(c)}
          className={cn(
            'flex size-7 items-center justify-center rounded-full ring-offset-2 ring-offset-[var(--surface)] pointer-coarse:size-9',
            current === c && 'ring-ink ring-2',
          )}
          style={{ backgroundColor: c }}
        >
          {current === c && <Check aria-hidden className="size-3.5 text-white" strokeWidth={3} />}
        </button>
      ))}
    </div>
  );
}

function nameError(name: string, labels: Label[] | undefined, selfId?: string): string | null {
  const n = name.trim();
  if (!n) return 'required';
  if (n.length > LABEL_NAME_MAX) return 'too_long';
  if (labels?.some((l) => l.id !== selfId && l.name.toLocaleLowerCase() === n.toLocaleLowerCase()))
    return 'taken';
  return null;
}

export function ManageLabelsDialog({
  projectId,
  open,
  onOpenChange,
}: {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const labels = useProjectLabels(open ? projectId : undefined);
  const create = useCreateLabel(projectId);
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(LABEL_COLORS[1]);
  const [touched, setTouched] = useState(false);
  const error = touched ? nameError(name, labels.data) : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (nameError(name, labels.data)) return;
    create.mutate(
      { name: name.trim(), color },
      {
        onSuccess: () => {
          toast.success(t('board:labels.created'));
          setName('');
          setTouched(false);
          setColor(nextLabelColor([...(labels.data ?? []), { id: '', project_id: '', name, color }]));
        },
        onError: (err) => {
          if (isApiError(err) && err.code === 'conflict') toast.error(t('board:labels.errors.taken'));
          else toastError(err);
        },
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('board:labels.manageTitle')}
      description={t('board:labels.manageText')}
      size="md"
    >
      <form onSubmit={submit} noValidate className="border-line flex flex-col gap-3 border-b pb-4">
        <div className="flex gap-2">
          <Input
            value={name}
            maxLength={LABEL_NAME_MAX + 5}
            invalid={Boolean(error)}
            aria-label={t('board:labels.newName')}
            placeholder={t('board:labels.newName')}
            onChange={(e) => setName(e.target.value)}
            className="min-w-0 flex-1"
          />
          <Button type="submit" variant="primary" leftIcon={<Plus />} loading={create.isPending}>
            {t('board:labels.add')}
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-danger-ink -mt-1 text-[13px]">
            {t(`board:labels.errors.${error}`, { max: LABEL_NAME_MAX })}
          </p>
        )}
        <ColorSwatches value={color} onChange={setColor} label={t('board:labels.color')} />
      </form>
      <ul className="mt-2 flex flex-col" aria-label={t('board:labels.title')}>
        {labels.isPending &&
          [0, 1, 2].map((i) => (
            <li key={i} className="flex h-11 items-center gap-3 px-1">
              <Skeleton className="h-5 w-24 rounded-full" />
            </li>
          ))}
        {labels.data?.length === 0 && (
          <li className="text-muted py-6 text-center text-sm">{t('board:labels.none')}</li>
        )}
        {labels.data?.map((l) => (
          <ManageRow key={l.id} label={l} projectId={projectId} all={labels.data} />
        ))}
      </ul>
    </Dialog>
  );
}

function ManageRow({ label, projectId, all }: { label: Label; projectId: string; all: Label[] }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const update = useUpdateLabel(projectId);
  const remove = useDeleteLabel(projectId);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(label.name);
  const [color, setColor] = useState(label.color);
  const error = editing ? nameError(name, all, label.id) : null;

  const save = () => {
    if (error) return;
    const input = {
      ...(name.trim() !== label.name ? { name: name.trim() } : {}),
      ...(color !== label.color ? { color } : {}),
    };
    if (!Object.keys(input).length) {
      setEditing(false);
      return;
    }
    update.mutate(
      { id: label.id, ...input },
      {
        onSuccess: () => {
          toast.success(t('board:labels.saved'));
          setEditing(false);
        },
        onError: toastError,
      },
    );
  };

  const del = async () => {
    const ok = await confirm({
      title: t('board:labels.delete.title', { name: label.name }),
      description: t('board:labels.delete.text'),
      confirmLabel: t('board:labels.delete.confirm'),
      onConfirm: () => remove.mutateAsync(label.id),
    });
    if (ok) toast.success(t('board:labels.deleted'));
  };

  if (editing) {
    return (
      <li className="bg-subtle my-1 flex flex-col gap-2.5 rounded-lg p-3">
        <Input
          autoFocus
          value={name}
          maxLength={LABEL_NAME_MAX + 5}
          invalid={Boolean(error)}
          aria-label={t('board:labels.name')}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              save();
            }
            if (e.key === 'Escape') {
              e.stopPropagation();
              setEditing(false);
            }
          }}
        />
        {error && (
          <p role="alert" className="text-danger-ink text-[13px]">
            {t(`board:labels.errors.${error}`, { max: LABEL_NAME_MAX })}
          </p>
        )}
        <ColorSwatches value={color} onChange={setColor} label={t('board:labels.color')} />
        <div className="flex gap-2">
          <Button size="sm" variant="primary" onClick={save} loading={update.isPending}>
            {t('common:save')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setEditing(false);
              setName(label.name);
              setColor(label.color);
            }}
          >
            {t('common:cancel')}
          </Button>
        </div>
      </li>
    );
  }

  return (
    <li className="border-line flex min-h-11 items-center gap-2 border-b px-1 last:border-b-0">
      <span className="min-w-0 flex-1">
        <LabelChip label={label} />
      </span>
      <IconButton
        size="sm"
        icon={<Pencil />}
        label={t('board:labels.edit', { name: label.name })}
        onClick={() => setEditing(true)}
      />
      <IconButton
        size="sm"
        variant="danger"
        icon={<Trash2 />}
        label={t('board:labels.delete.action', { name: label.name })}
        onClick={() => void del()}
      />
    </li>
  );
}
