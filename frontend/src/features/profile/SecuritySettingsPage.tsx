import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Circle, Globe, LogOut, Monitor, Smartphone, Tablet } from 'lucide-react';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { useRevokeSession, useSessions } from '@/api/auth';
import { applyFieldErrors, toastError } from '@/api/errors';
import type { Session } from '@/api/types';
import { useChangePassword } from '@/api/users';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { ErrorState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { PasswordInput } from '@/components/ui/Input';
import { LoadingRegion, SkeletonList } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import { formatDate, formatRelative } from '@/lib/format';
import { useCurrentUser } from '@/stores/auth';
import { parseUserAgent, type DeviceKind } from './userAgent';

/** Contract rules: 8–128 characters, at least one letter and one digit. */
const RULES = {
  length: (v: string) => v.length >= 8 && v.length <= 128,
  letter: (v: string) => /\p{L}/u.test(v),
  digit: (v: string) => /\d/.test(v),
} as const;
type Rule = keyof typeof RULES;
const RULE_KEYS = Object.keys(RULES) as Rule[];

const schema = z
  .object({
    current_password: z.string().min(1, 'required'),
    new_password: z
      .string()
      .min(1, 'required')
      .min(8, 'too_short')
      .max(128, 'too_long')
      .refine((v) => RULES.letter(v) && RULES.digit(v), 'weak_password'),
    confirm: z.string().min(1, 'required'),
  })
  .refine((v) => v.new_password === v.confirm, {
    path: ['confirm'],
    message: 'passwords_mismatch',
  });
type Values = z.infer<typeof schema>;

/** 0 = rules not met … 3 = strong. Beyond the required rules: length, mixed case, symbols. */
function strength(v: string): 0 | 1 | 2 | 3 {
  if (!RULE_KEYS.every((r) => RULES[r](v))) return 0;
  let extra = 0;
  if (v.length >= 12) extra++;
  if (/\p{Ll}/u.test(v) && /\p{Lu}/u.test(v)) extra++;
  if (/[^\p{L}\d]/u.test(v)) extra++;
  return extra >= 2 ? 3 : extra === 1 ? 2 : 1;
}

/** FR-04: password and signed-in devices. */
export default function SecuritySettingsPage() {
  const user = useCurrentUser();
  return (
    <div className="flex flex-col gap-4">
      {user?.is_demo ? <DemoPasswordCard /> : <PasswordCard />}
      <SessionsCard />
    </div>
  );
}

function DemoPasswordCard() {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader title={t('settings:password.title')} />
      <Alert tone="info" title={t('settings:password.demo.title')}>
        {t('settings:password.demo.text')}
      </Alert>
    </Card>
  );
}

function PasswordCard() {
  const { t } = useTranslation();
  const change = useChangePassword();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { current_password: '', new_password: '', confirm: '' },
  });
  const { errors } = form.formState;
  const next = form.watch('new_password');
  const level = strength(next);

  const onSubmit = form.handleSubmit(({ current_password, new_password }) =>
    change.mutate(
      { current_password, new_password },
      {
        onSuccess: () => {
          form.reset();
          toast.success(t('settings:password.changed'));
        },
        onError: (err) => {
          const applied = applyFieldErrors(err, form.setError, {
            known: ['current_password', 'new_password'],
          });
          if (!applied) toastError(err);
        },
      },
    ),
  );

  return (
    <Card>
      <CardHeader title={t('settings:password.title')} description={t('settings:password.text')} />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <FormField
          label={t('settings:fields.current_password')}
          name="current_password"
          error={errors.current_password?.message}
          className="sm:max-w-sm"
        >
          <PasswordInput autoComplete="current-password" {...form.register('current_password')} />
        </FormField>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <FormField
            label={t('settings:fields.new_password')}
            name="new_password"
            error={errors.new_password?.message}
          >
            <PasswordInput autoComplete="new-password" {...form.register('new_password')} />
          </FormField>
          <FormField
            label={t('settings:fields.confirm')}
            name="confirm"
            error={errors.confirm?.message}
          >
            <PasswordInput autoComplete="new-password" {...form.register('confirm')} />
          </FormField>
        </div>

        <div className="bg-subtle rounded-lg px-3.5 py-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-ink text-[13px] font-medium">{t('settings:password.rules.title')}</p>
            {next && (
              <p className="text-muted text-xs" aria-live="polite">
                {t('settings:password.strength.label')}{' '}
                <span
                  className={cn(
                    'font-semibold',
                    level === 0
                      ? 'text-danger-ink'
                      : level === 1
                        ? 'text-warning-ink'
                        : 'text-success-ink',
                  )}
                >
                  {t(`settings:password.strength.${level}`)}
                </span>
              </p>
            )}
          </div>
          <div aria-hidden className="mt-2 flex gap-1">
            {[1, 2, 3].map((i) => (
              <span
                key={i}
                className={cn(
                  'h-1 flex-1 rounded-full transition-colors duration-200',
                  !next || level < i
                    ? 'bg-hover'
                    : level === 1
                      ? 'bg-warning-solid'
                      : 'bg-success-solid',
                )}
              />
            ))}
          </div>
          <ul className="mt-2.5 flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:gap-x-5">
            {RULE_KEYS.map((rule) => {
              const ok = RULES[rule](next);
              return (
                <li
                  key={rule}
                  className={cn(
                    'flex items-center gap-1.5 text-[13px]',
                    ok ? 'text-success-ink' : 'text-muted',
                  )}
                >
                  {ok ? (
                    <Check aria-hidden strokeWidth={3} className="size-3.5 shrink-0" />
                  ) : (
                    <Circle aria-hidden className="size-3.5 shrink-0 opacity-60" />
                  )}
                  {t(`settings:password.rules.${rule}`)}
                  <span className="sr-only">
                    {ok ? t('settings:password.rules.met') : t('settings:password.rules.unmet')}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            loading={change.isPending}
            className="max-sm:w-full"
          >
            {t('settings:password.submit')}
          </Button>
        </div>
      </form>
    </Card>
  );
}

const DEVICE_ICON: Record<DeviceKind, ReactNode> = {
  desktop: <Monitor />,
  mobile: <Smartphone />,
  tablet: <Tablet />,
  unknown: <Globe />,
};

function SessionsCard() {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const sessions = useSessions();
  const revoke = useRevokeSession();

  const list = [...(sessions.data ?? [])].sort(
    (a, b) => Number(b.current) - Number(a.current) || (a.last_used_at < b.last_used_at ? 1 : -1),
  );
  const others = list.filter((s) => !s.current);

  const deviceName = (session: Session) => {
    const ua = parseUserAgent(session.user_agent);
    if (ua.browser && ua.os) {
      return t('settings:sessions.device', { browser: ua.browser, os: ua.os });
    }
    return ua.browser ?? ua.os ?? t('settings:sessions.unknownDevice');
  };

  const onRevoke = async (session: Session) => {
    const ok = await confirm({
      title: t('settings:sessions.revokeConfirm.title'),
      description: t('settings:sessions.revokeConfirm.text', { device: deviceName(session) }),
      confirmLabel: t('settings:sessions.revoke'),
      onConfirm: () => revoke.mutateAsync(session.id),
    });
    if (ok) toast.success(t('settings:sessions.revoked'));
  };

  const onRevokeOthers = async () => {
    const ok = await confirm({
      title: t('settings:sessions.revokeAllConfirm.title'),
      description: t('settings:sessions.revokeAllConfirm.text', { count: others.length }),
      confirmLabel: t('settings:sessions.revokeAllConfirm.confirm'),
      onConfirm: async () => {
        for (const s of others) await revoke.mutateAsync(s.id);
      },
    });
    if (ok) toast.success(t('settings:sessions.revokedAll'));
    else void sessions.refetch();
  };

  return (
    <Card>
      <CardHeader title={t('settings:sessions.title')} description={t('settings:sessions.text')} />
      {sessions.isError && !sessions.data ? (
        <ErrorState
          size="compact"
          error={sessions.error}
          onRetry={() => void sessions.refetch()}
        />
      ) : !sessions.data ? (
        <LoadingRegion>
          <SkeletonList rows={2} />
        </LoadingRegion>
      ) : (
        <>
          <ul className="divide-line -my-1 flex flex-col divide-y">
            {list.map((session) => {
              const ua = parseUserAgent(session.user_agent);
              return (
                <li key={session.id} className="flex items-center gap-3 py-3">
                  <span
                    aria-hidden
                    className={cn(
                      'flex size-10 shrink-0 items-center justify-center rounded-lg [&>svg]:size-5',
                      session.current
                        ? 'bg-brand-soft text-brand-ink'
                        : 'bg-subtle text-muted',
                    )}
                  >
                    {DEVICE_ICON[ua.kind]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-ink min-w-0 truncate text-sm font-medium">
                        {deviceName(session)}
                      </span>
                      {session.current && (
                        <Badge tone="success" size="sm" dot>
                          {t('settings:sessions.current')}
                        </Badge>
                      )}
                    </p>
                    <p className="text-muted text-[13px] text-pretty">
                      {session.ip && (
                        <>
                          <span className="tabular">{session.ip}</span>
                          <span aria-hidden> · </span>
                        </>
                      )}
                      {session.current
                        ? t('settings:sessions.activeNow')
                        : t('settings:sessions.lastUsed', {
                            time: formatRelative(session.last_used_at),
                          })}
                      <span aria-hidden> · </span>
                      {t('settings:sessions.signedIn', { date: formatDate(session.created_at) })}
                    </p>
                  </div>
                  {!session.current && (
                    <Button
                      size="sm"
                      leftIcon={<LogOut />}
                      onClick={() => void onRevoke(session)}
                      className="shrink-0"
                    >
                      <span className="max-sm:sr-only">{t('settings:sessions.revoke')}</span>
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="border-line mt-4 flex flex-col gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-muted text-[13px] text-pretty">
              {others.length === 0
                ? t('settings:sessions.onlyThis')
                : t('settings:sessions.othersCount', { count: others.length })}
            </p>
            <Button
              variant="secondary"
              leftIcon={<LogOut />}
              disabled={others.length === 0}
              onClick={() => void onRevokeOthers()}
              className="shrink-0"
            >
              {t('settings:sessions.revokeAll')}
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}
