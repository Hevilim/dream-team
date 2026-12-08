import { AlarmClock, ChevronDown, Tag, UserRound, UserRoundX, UsersRound, X } from 'lucide-react';
import { forwardRef, useMemo, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Label, ProjectMember } from '@/api/types';
import {
  DropdownMenu,
  DropdownMenuCheckItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/Popover';
import { SearchInput } from '@/components/ui/SearchInput';
import { cn } from '@/lib/cn';
import { UNASSIGNED } from '../lib';
import { LabelList } from '../task/labels';
import { MemberList } from '../task/MemberPicker';
import { usePriorityOptions } from '../task/options';
import type { BoardFilterState } from './useBoardFilters';

interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  active: boolean;
  icon?: ReactNode;
  /** Number of selected values (multi-select chips). */
  count?: number;
  caret?: boolean;
}

const Chip = forwardRef<HTMLButtonElement, ChipProps>(function Chip(
  { active, icon, count, caret, children, className, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors duration-150 pointer-coarse:h-10 [&>svg]:size-4',
        active
          ? 'bg-brand-soft text-brand-ink border-transparent'
          : 'border-line-strong bg-surface text-muted hover:bg-subtle hover:text-ink',
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
      {count ? (
        <span className="tabular bg-brand text-on-brand text-2xs inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-semibold">
          {count}
        </span>
      ) : null}
      {caret && <ChevronDown aria-hidden className="opacity-60" />}
    </button>
  );
});

export interface BoardFiltersProps {
  state: BoardFilterState;
  members: ProjectMember[] | undefined;
  /** Project labels (label filter). */
  labels?: Label[];
  currentUserId?: string;
  /** "12 of 30" summary when filters hide something. */
  shown: number;
  total: number;
}

/** Filter bar shared by the board and the list view (FR-19). */
export function BoardFilters({
  state,
  members,
  labels,
  currentUserId,
  shown,
  total,
}: BoardFiltersProps) {
  const { t } = useTranslation();
  const { filters } = state;
  const priorityOptions = usePriorityOptions();
  const selectedAssignees = useMemo(() => new Set(filters.assignees), [filters.assignees]);
  const selectedLabels = useMemo(() => new Set(filters.labels), [filters.labels]);
  const noAssignee = filters.assignees.includes(UNASSIGNED);

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2 lg:flex-row lg:items-center">
      <SearchInput
        value={state.text}
        onChange={state.setText}
        placeholder={t('board:filters.search')}
        aria-label={t('board:filters.search')}
        className="lg:w-60"
      />
      <div
        role="group"
        aria-label={t('board:filters.label')}
        className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 py-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
      >
        <Popover>
          <PopoverTrigger asChild>
            <Chip
              active={filters.assignees.length > 0}
              count={filters.assignees.length}
              icon={<UsersRound aria-hidden />}
              caret
            >
              {t('board:filters.assignee')}
            </Chip>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72">
            <MemberList
              members={members}
              selected={selectedAssignees}
              currentUserId={currentUserId}
              label={t('board:filters.assignee')}
              onToggle={(key) => state.toggleAssignee(key)}
            />
          </PopoverContent>
        </Popover>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Chip active={filters.priorities.length > 0} count={filters.priorities.length} caret>
              {t('common:priority.label')}
            </Chip>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {priorityOptions.map((opt) => (
              <DropdownMenuCheckItem
                key={opt.value}
                icon={opt.icon}
                checked={filters.priorities.includes(opt.value)}
                // Keep the menu open: priorities are a multi-select.
                onSelect={(e) => {
                  e.preventDefault();
                  state.togglePriority(opt.value);
                }}
              >
                {opt.label}
              </DropdownMenuCheckItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {(labels?.length ?? 0) > 0 && (
          <Popover>
            <PopoverTrigger asChild>
              <Chip
                active={filters.labels.length > 0}
                count={filters.labels.length}
                icon={<Tag aria-hidden />}
                caret
              >
                {t('board:labels.title')}
              </Chip>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72">
              <LabelList
                labels={labels}
                selected={selectedLabels}
                label={t('board:labels.title')}
                onToggle={(l) => state.toggleLabel(l.id)}
              />
            </PopoverContent>
          </Popover>
        )}

        <Chip
          active={noAssignee}
          aria-pressed={noAssignee}
          icon={<UserRoundX aria-hidden />}
          onClick={state.toggleUnassigned}
        >
          {t('board:filters.noAssignee')}
        </Chip>
        <Chip
          active={filters.mine}
          aria-pressed={filters.mine}
          icon={<UserRound aria-hidden />}
          onClick={state.toggleMine}
        >
          {t('board:filters.mine')}
        </Chip>
        <Chip
          active={filters.overdue}
          aria-pressed={filters.overdue}
          icon={<AlarmClock aria-hidden />}
          onClick={state.toggleOverdue}
        >
          {t('board:filters.overdue')}
        </Chip>

        {state.activeCount > 0 && (
          <>
            <button
              type="button"
              onClick={state.clear}
              className="text-muted hover:text-ink inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-1.5 text-[13px] font-medium pointer-coarse:h-10"
            >
              <X aria-hidden className="size-4" />
              {t('board:filters.clear')}
            </button>
            <span role="status" className="text-faint tabular shrink-0 pr-1 text-[13px]">
              {t('board:filters.result', { shown, total })}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
