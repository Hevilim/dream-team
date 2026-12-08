import { RotateCw, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAiTaskDraft, useAiUsage } from '@/api/ai';
import { isApiError } from '@/api/client';
import { errorText } from '@/api/errors';
import type { AiTaskDraft, Priority } from '@/api/types';
import { Alert } from '@/components/ui/Alert';
import { PriorityBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Tooltip } from '@/components/ui/Tooltip';

/** State of one "Draft with AI" request (`POST /ai/task-draft`, project managers only). */
export function useAiDraft(projectId: string) {
  const mutation = useAiTaskDraft(projectId);
  const usage = useAiUsage();
  return {
    request: (title: string) => mutation.mutate(title.trim()),
    draft: mutation.data,
    error: mutation.error,
    isPending: mutation.isPending,
    clear: mutation.reset,
    /** `false` when the server has no AI configured. */
    enabled: usage.data?.enabled !== false,
    lastTitle: mutation.variables,
  };
}
export type AiDraftState = ReturnType<typeof useAiDraft>;

export function AiDraftButton({ ai, title }: { ai: AiDraftState; title: string }) {
  const { t } = useTranslation();
  const hasTitle = title.trim().length > 0;
  const reason = !ai.enabled
    ? t('board:ai.disabled')
    : !hasTitle
      ? t('board:ai.needsTitle')
      : t('board:ai.hint');
  return (
    <Tooltip content={reason}>
      {/* aria-disabled keeps the button focusable so the reason is reachable by keyboard */}
      <Button
        variant="ghost"
        size="sm"
        leftIcon={<Sparkles className="ai-icon" />}
        loading={ai.isPending}
        aria-disabled={!ai.enabled || !hasTitle || undefined}
        className="-mr-2 aria-disabled:pointer-events-auto"
        onClick={() => {
          if (ai.enabled && hasTitle) ai.request(title);
        }}
      >
        {ai.isPending ? t('board:ai.drafting') : t('board:ai.button')}
      </Button>
    </Tooltip>
  );
}

/** "Description + checklist" as plain text the user can keep editing. */
function compose(draft: AiTaskDraft, withChecklist: boolean, heading: string): string {
  if (!withChecklist || draft.checklist.length === 0) return draft.description;
  return `${draft.description}\n\n${heading}\n${draft.checklist.map((item) => `- ${item}`).join('\n')}`;
}

export interface AiDraftPanelProps {
  ai: AiDraftState;
  onApply: (result: { description: string; priority: Priority; checklist: string[] }) => void;
  applyLabel?: string;
  /** v2: the kept checklist is returned as subtasks instead of being appended to the text. */
  checklistAsSubtasks?: boolean;
}

/** Result (or failure) of the AI draft: preview, keep / discard the checklist, apply or discard. */
export function AiDraftPanel({ ai, onApply, applyLabel, checklistAsSubtasks }: AiDraftPanelProps) {
  const { t } = useTranslation();
  const [keepChecklist, setKeepChecklist] = useState(true);

  if (ai.error) {
    const code = isApiError(ai.error) ? ai.error.code : 'unknown';
    const limit = code === 'ai_limit_reached';
    return (
      <Alert tone="warning" title={limit ? t('board:ai.limitTitle') : t('board:ai.failedTitle')}>
        <p>{errorText(ai.error)}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {!limit && ai.lastTitle && (
            <Button size="sm" leftIcon={<RotateCw />} onClick={() => ai.request(ai.lastTitle!)}>
              {t('common:retry')}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={ai.clear}>
            {t('common:close')}
          </Button>
        </div>
      </Alert>
    );
  }

  const draft = ai.draft;
  if (!draft) return null;

  return (
    <section
      aria-label={t('board:ai.resultTitle')}
      className="border-line bg-subtle animate-fade-in rounded-lg border p-3"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="text-ink inline-flex items-center gap-1.5 text-[13px] font-semibold">
          <Sparkles aria-hidden className="ai-icon size-4" />
          {t('board:ai.resultTitle')}
        </h4>
        <PriorityBadge priority={draft.priority} size="sm" />
      </div>
      <p className="text-ink text-[13px] leading-5 whitespace-pre-wrap">{draft.description}</p>
      {draft.checklist.length > 0 && (
        <div className="border-line mt-3 border-t pt-3">
          <p className="text-muted mb-1.5 text-xs font-medium">{t('board:ai.checklist')}</p>
          <ul className="text-ink list-disc space-y-1 pl-5 text-[13px] leading-5">
            {draft.checklist.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
          <Checkbox
            className="mt-3"
            checked={keepChecklist}
            onCheckedChange={setKeepChecklist}
            label={
              checklistAsSubtasks ? t('board:ai.checklistToSubtasks') : t('board:ai.keepChecklist')
            }
          />
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            onApply({
              description: checklistAsSubtasks
                ? draft.description
                : compose(draft, keepChecklist, t('board:ai.checklistHeading')),
              priority: draft.priority,
              checklist: checklistAsSubtasks && keepChecklist ? draft.checklist : [],
            });
            ai.clear();
          }}
        >
          {applyLabel ?? t('board:ai.apply')}
        </Button>
        <Button size="sm" variant="ghost" onClick={ai.clear}>
          {t('board:ai.discard')}
        </Button>
      </div>
    </section>
  );
}
