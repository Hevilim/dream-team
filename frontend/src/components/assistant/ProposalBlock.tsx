import { Check, ChevronDown, CircleAlert, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { isApiError, queryClient, toastError } from '@/api';
import { assistantGlobalApi, type GlobalProposal, type GlobalProposalResult } from '@/api/assistantGlobal';
import { routes } from '@/app/navigation';
import { Button, Checkbox } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatRelative } from '@/lib/format';
import { plainDashes } from '@/features/projects/collab/text';
import { globalAssistant } from './assistantStore';

/** Payload fields worth showing on expand, in this order. */
const DETAIL_KEYS = ['project_name', 'team_name', 'description', 'start_date', 'deadline', 'priority'] as const;

function details(payload: Record<string, unknown>): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = [];
  for (const key of DETAIL_KEYS) {
    const v = payload[key];
    if (typeof v === 'string' && v.trim()) out.push({ key, value: plainDashes(v) });
  }
  const fields = payload.fields;
  if (fields && typeof fields === 'object') {
    const changes = Object.entries(fields as Record<string, unknown>)
      .filter(([k, v]) => !k.endsWith('_id') && (typeof v === 'string' || typeof v === 'number'))
      .map(([k, v]) => `${k}: ${String(v)}`);
    if (changes.length) out.push({ key: 'changes', value: plainDashes(changes.join(', ')) });
  }
  return out;
}

function resultLink(r: GlobalProposalResult): string | null {
  if (!r.ok) return null;
  if (r.task?.id && r.task.project_id) return routes.task(r.task);
  if (r.type === 'create_project' && r.project_id) return routes.project(r.project_id);
  if (r.type === 'accept_invitation' && r.team_id) return routes.team(r.team_id);
  if (r.project_id) return routes.project(r.project_id);
  return null;
}

const ROOTS = ['projects', 'tasks', 'invitations', 'teams', 'portfolio', 'dashboard', 'calendar', 'notifications'];
const refreshPages = () =>
  ROOTS.forEach((root) => void queryClient.invalidateQueries({ queryKey: [root] }));

export function ProposalBlock({ proposal }: { proposal: GlobalProposal }) {
  const { t } = useTranslation();
  const [picked, setPicked] = useState<boolean[]>(() => proposal.actions.map(() => true));
  const [openRow, setOpenRow] = useState<number | null>(null);
  const [busy, setBusy] = useState<'apply' | 'dismiss' | null>(null);

  const expired =
    proposal.status === 'expired' ||
    (proposal.status === 'pending' && proposal.expires_at !== '' && Date.parse(proposal.expires_at) < Date.now());
  const pending = proposal.status === 'pending' && !expired;
  const count = picked.filter(Boolean).length;
  const partial = count > 0 && count < proposal.actions.length;
  const results = proposal.results ?? [];

  const apply = async () => {
    setBusy('apply');
    try {
      const indexes = picked.flatMap((p, i) => (p ? [i] : []));
      const res = await assistantGlobalApi.apply(proposal.id, partial ? indexes : undefined);
      globalAssistant.patchProposal(proposal.id, { status: 'applied', results: res.applied });
      refreshPages();
    } catch (e) {
      if (isApiError(e) && e.code === 'proposal_expired') globalAssistant.patchProposal(proposal.id, { status: 'expired' });
      else if (isApiError(e) && (e.code === 'conflict' || e.status === 409))
        globalAssistant.patchProposal(proposal.id, { status: 'applied', results: [] });
      else toastError(e);
    } finally {
      setBusy(null);
    }
  };
  const dismiss = async () => {
    setBusy('dismiss');
    try {
      await assistantGlobalApi.dismiss(proposal.id);
    } catch {
      /* already used or expired: dismissing locally is enough */
    }
    globalAssistant.patchProposal(proposal.id, { status: 'dismissed' });
    setBusy(null);
  };

  return (
    <section
      aria-label={t('assistant:proposal.title')}
      className="border-line bg-canvas mt-3 rounded-xl border p-3"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-ink text-[13px] font-semibold">{t('assistant:proposal.title')}</h3>
        {pending && proposal.expires_at && (
          <p className="text-faint shrink-0 text-xs">
            {t('assistant:proposal.expires', { when: formatRelative(proposal.expires_at) })}
          </p>
        )}
      </div>
      <ul className="mt-2 flex flex-col gap-1.5">
        {proposal.actions.map((action, i) => {
          const result = results.find((r) => r.index === i);
          const link = result ? resultLink(result) : null;
          const info = details(action.payload);
          const expanded = openRow === i;
          return (
            <li key={i} className="text-sm">
              <div className="flex items-start gap-2">
                {pending ? (
                  <Checkbox
                    checked={picked[i] ?? false}
                    onCheckedChange={(v) => setPicked((p) => p.map((x, j) => (j === i ? v : x)))}
                    aria-label={action.summary}
                  />
                ) : result ? (
                  result.ok ? (
                    <Check aria-hidden className="text-success-ink mt-0.5 size-4 shrink-0" />
                  ) : (
                    <CircleAlert aria-hidden className="text-danger-ink mt-0.5 size-4 shrink-0" />
                  )
                ) : (
                  <span aria-hidden className="bg-line-strong mt-2 size-1.5 shrink-0 rounded-full" />
                )}
                <div className="min-w-0 flex-1">
                  <p className={cn('text-ink leading-5', !pending && !result?.ok && 'text-muted')}>
                    {link ? (
                      <Link to={link} className="link">
                        {action.summary}
                      </Link>
                    ) : (
                      action.summary
                    )}
                  </p>
                  {result && !result.ok && (
                    <p className="text-danger-ink text-xs">{t('assistant:proposal.failed')}</p>
                  )}
                  {expanded && info.length > 0 && (
                    <dl className="text-muted mt-1 grid grid-cols-[auto_1fr] gap-x-2 text-xs leading-5">
                      {info.map(({ key, value }) => (
                        <div key={key} className="contents">
                          <dt className="text-faint">{t(`assistant:proposal.fields.${key}`)}</dt>
                          <dd className="min-w-0 [overflow-wrap:anywhere]">
                            {key === 'priority' ? t(`common:priority.${value}`, { defaultValue: value }) : value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
                {info.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setOpenRow(expanded ? null : i)}
                    aria-expanded={expanded}
                    aria-label={t('assistant:proposal.details')}
                    className="text-faint hover:text-ink touch-target -m-1 rounded-sm p-1"
                  >
                    <ChevronDown aria-hidden className={cn('size-4 transition-transform', expanded && 'rotate-180')} />
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {pending ? (
        <>
          {partial && <p className="text-muted mt-2 text-xs">{t('assistant:proposal.partial')}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="primary" loading={busy === 'apply'} disabled={count === 0 || busy !== null} onClick={() => void apply()}>
              {partial ? t('assistant:proposal.applySome', { count }) : t('assistant:proposal.apply')}
            </Button>
            <Button size="sm" variant="ghost" leftIcon={<X />} loading={busy === 'dismiss'} disabled={busy !== null} onClick={() => void dismiss()}>
              {t('assistant:proposal.dismiss')}
            </Button>
          </div>
        </>
      ) : (
        <p className="text-muted mt-2 text-xs">
          {expired
            ? t('assistant:proposal.expired')
            : proposal.status === 'dismissed'
              ? t('assistant:proposal.dismissed')
              : results.length
                ? t('assistant:proposal.applied', { ok: results.filter((r) => r.ok).length, total: results.length })
                : t('assistant:proposal.used')}
        </p>
      )}
    </section>
  );
}
