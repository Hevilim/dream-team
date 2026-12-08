import {
  FileText,
  FolderOpen,
  Gauge,
  ListTodo,
  LoaderCircle,
  PencilLine,
  Search,
  UsersRound,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import type { AssistantStep } from './aiStore';

const READ_TOOLS: Record<string, LucideIcon> = {
  list_tasks: ListTodo,
  get_task: FileText,
  get_dashboard: Gauge,
  list_members: UsersRound,
  search_messages: Search,
  list_files: FolderOpen,
};
const WRITE_TOOLS = ['create_tasks', 'update_task', 'delete_task', 'add_subtasks', 'post_chat_message'];

interface Group {
  name: string;
  label: string;
  count: number;
  running: boolean;
}

/** Consecutive calls of the same tool read as one line ("Looked at the task list ×2"). */
function group(steps: AssistantStep[], contentLength: number, live: boolean): Group[] {
  const out: Group[] = [];
  steps.forEach((step, i) => {
    const isLast = i === steps.length - 1;
    const kind = WRITE_TOOLS.includes(step.name) ? 'write' : step.name;
    const prev = out[out.length - 1];
    const running = live && isLast && contentLength <= step.at;
    if (prev && (prev.name === kind || prev.name === step.name)) {
      prev.count += 1;
      prev.running = running;
      prev.label = step.label || prev.label;
    } else {
      out.push({ name: kind, label: step.label, count: 1, running });
    }
  });
  return out;
}

/**
 * What the answer is based on: one quiet line per tool the assistant used. While a tool runs,
 * the server's own progress hint is shown; afterwards a past-tense label.
 */
export function AssistantSteps({
  steps,
  contentLength,
  live,
  className,
}: {
  steps: AssistantStep[];
  contentLength: number;
  live: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!steps.length) return null;
  const groups = group(steps, contentLength, live);
  return (
    <ul aria-label={t('ai:assistant.steps.label')} className={cn('mb-2 flex flex-col gap-1', className)}>
      {groups.map((g, i) => {
        const Icon = g.name === 'write' ? PencilLine : (READ_TOOLS[g.name] ?? Wrench);
        const known = g.name === 'write' || g.name in READ_TOOLS;
        const done = known ? t(`ai:assistant.steps.${g.name}`) : t('ai:assistant.steps.other');
        return (
          <li key={i} className="text-muted flex min-w-0 items-center gap-2 text-xs leading-5">
            {g.running ? (
              <LoaderCircle aria-hidden className="size-3.5 shrink-0 animate-spin" />
            ) : (
              <Icon aria-hidden className="text-faint size-3.5 shrink-0" />
            )}
            <span className="min-w-0 truncate">{g.running && g.label ? g.label : done}</span>
            {g.count > 1 && !g.running && (
              <span className="tabular text-faint shrink-0">
                {t('ai:assistant.steps.times', { count: g.count })}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
