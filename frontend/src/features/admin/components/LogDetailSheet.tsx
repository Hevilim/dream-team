import { CircleCheck, CircleX, Filter } from 'lucide-react';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ActivityLog } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { useFormat } from '@/lib/format';
import { actionGroup, actionLabel, groupLabel } from '../actionLabels';
import { CopyButton } from './CopyButton';

export function ResultBadge({ result }: { result: ActivityLog['result'] }) {
  const { t } = useTranslation();
  return result === 'success' ? (
    <Badge tone="success" icon={<CircleCheck />}>
      {t('admin:logs.result.success')}
    </Badge>
  ) : (
    <Badge tone="danger" icon={<CircleX />}>
      {t('admin:logs.result.failure')}
    </Badge>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-line grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 border-b py-3 text-sm last:border-0 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
      <dt className="text-muted">{label}</dt>
      <dd className="text-ink min-w-0 break-words">{children}</dd>
    </div>
  );
}

function Mono({ value, copyLabel }: { value: string; copyLabel: string }) {
  return (
    <span className="flex items-start gap-1">
      <code className="min-w-0 flex-1 pt-1.5 font-mono text-[13px] break-all">{value}</code>
      <CopyButton value={value} label={copyLabel} variant="ghost" />
    </span>
  );
}

/** Every field of one log entry. Read-only by nature: the log is append-only. */
export function LogDetailSheet({
  entry,
  onClose,
  onFilterUser,
  onFilterAction,
}: {
  entry: ActivityLog | null;
  onClose: () => void;
  onFilterUser: (userId: string) => void;
  onFilterAction: (action: string) => void;
}) {
  const { t } = useTranslation();
  const f = useFormat();
  const none = <span className="text-faint">{t('admin:logs.none')}</span>;

  return (
    <Sheet
      open={entry !== null}
      onOpenChange={(open) => !open && onClose()}
      title={entry ? actionLabel(t, entry.action) : ''}
      description={entry ? f.date(entry.timestamp, 'PPPP, HH:mm:ss') : undefined}
    >
      {entry && (
        <>
          {entry.result === 'failure' && (
            <div className="border-danger-solid/25 bg-danger-soft text-danger-ink mb-2 flex gap-2.5 rounded-lg border px-3 py-2.5 text-[13px] leading-5">
              <CircleX className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p>{t('admin:logs.detail.failureNote')}</p>
            </div>
          )}
          <dl>
            <Row label={t('admin:logs.columns.timestamp')}>
              <time dateTime={entry.timestamp} className="tabular">
                {f.date(entry.timestamp, 'PP, HH:mm:ss')}
              </time>
              <span className="text-muted block text-[13px]">{f.relative(entry.timestamp)}</span>
            </Row>
            <Row label={t('admin:logs.columns.user')}>
              {entry.username ? (
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium">@{entry.username}</span>
                  {entry.user_id && (
                    <Button
                      variant="link"
                      className="h-auto min-h-6 px-0 text-left whitespace-normal"
                      size="sm"
                      leftIcon={<Filter />}
                      onClick={() => entry.user_id && onFilterUser(entry.user_id)}
                    >
                      {t('admin:logs.detail.filterUser')}
                    </Button>
                  )}
                </span>
              ) : (
                <span className="text-muted">{t('admin:logs.noUser')}</span>
              )}
            </Row>
            <Row label={t('admin:logs.columns.action')}>
              <span className="font-medium">{actionLabel(t, entry.action)}</span>
              <span className="text-muted block text-[13px]">
                {groupLabel(t, actionGroup(entry.action))}
                {' · '}
                <code className="font-mono text-xs">{entry.action}</code>
              </span>
              <Button
                variant="link"
                className="h-auto min-h-6 px-0 text-left whitespace-normal"
                size="sm"
                leftIcon={<Filter />}
                onClick={() => onFilterAction(entry.action)}
              >
                {t('admin:logs.detail.filterAction')}
              </Button>
            </Row>
            <Row label={t('admin:logs.columns.details')}>
              {entry.description ? entry.description : none}
            </Row>
            <Row label={t('admin:logs.columns.result')}>
              <ResultBadge result={entry.result} />
            </Row>
            <Row label={t('admin:logs.columns.ip')}>
              {entry.ip ? (
                <Mono value={entry.ip} copyLabel={t('admin:logs.detail.copyIp')} />
              ) : (
                none
              )}
            </Row>
            <Row label={t('admin:logs.columns.entity')}>
              {entry.entity_type ? (
                <>
                  <span>{entityLabel(t, entry.entity_type)}</span>
                  {entry.entity_id && (
                    <Mono value={entry.entity_id} copyLabel={t('admin:logs.detail.copyId')} />
                  )}
                </>
              ) : (
                none
              )}
            </Row>
            <Row label={t('admin:logs.detail.userId')}>
              {entry.user_id ? (
                <Mono value={entry.user_id} copyLabel={t('admin:logs.detail.copyId')} />
              ) : (
                none
              )}
            </Row>
            <Row label={t('admin:logs.detail.entryId')}>
              <Mono value={entry.id} copyLabel={t('admin:logs.detail.copyId')} />
            </Row>
          </dl>
          <p className="text-faint mt-4 text-xs leading-4">{t('admin:logs.appendOnly')}</p>
        </>
      )}
    </Sheet>
  );
}

const ENTITY_TYPES = ['user', 'project', 'team', 'task', 'file', 'invitation', 'session'];

/** Localised entity type; unknown types are shown as the server sent them. */
export function entityLabel(t: TFunction, type: string): string {
  return ENTITY_TYPES.includes(type) ? t(`admin:logs.entity.${type}`) : type;
}
