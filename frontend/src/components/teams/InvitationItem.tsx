import { Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { routes } from '@/app/navigation';
import { isApiError } from '@/api/client';
import { toastError } from '@/api/errors';
import { useAcceptInvitation, useRejectInvitation } from '@/api/teams';
import type { Invitation } from '@/api/types';
import { useQueryClient } from '@tanstack/react-query';
import { qk } from '@/api/keys';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { cn } from '@/lib/cn';
import { formatRelative } from '@/lib/format';
import { displayName } from '@/lib/user';

/**
 * One pending team invitation addressed to the current user, with Accept / Decline.
 * Used on the invitations page and on the home dashboard.
 */
export function InvitationItem({
  invitation,
  isNew,
  compact,
  className,
}: {
  invitation: Invitation;
  /** Arrived while the page was open — gets a "New" badge. */
  isNew?: boolean;
  /** Tighter layout for dashboard cards. */
  compact?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const accept = useAcceptInvitation();
  const reject = useRejectInvitation();
  const teamName = invitation.team.name;

  /** The invitation was cancelled / already answered elsewhere: drop it from the list. */
  const onGone = (err: unknown) => {
    if (isApiError(err) && (err.status === 404 || err.status === 409)) {
      toast.error(t('teams:invitations.gone'));
      void qc.invalidateQueries({ queryKey: qk.invitations.mine });
    } else toastError(err);
  };

  const onAccept = () =>
    accept.mutate(invitation.id, {
      onSuccess: () =>
        toast.success(t('teams:invitations.accepted', { team: teamName }), {
          action: {
            label: t('teams:invitations.openTeam'),
            onClick: () => navigate(routes.team(invitation.team.id)),
          },
        }),
      onError: onGone,
    });

  const onReject = async () => {
    let failed = false;
    const ok = await confirm({
      title: t('teams:invitations.declineConfirm.title', { team: teamName }),
      description: t('teams:invitations.declineConfirm.text'),
      confirmLabel: t('teams:invitations.decline'),
      onConfirm: () =>
        reject.mutateAsync(invitation.id).catch((err: unknown) => {
          failed = true;
          onGone(err);
        }),
    });
    if (ok && !failed) toast.success(t('teams:invitations.declined', { team: teamName }));
  };

  const busy = accept.isPending || reject.isPending;

  return (
    <div
      className={cn(
        'flex flex-col gap-3',
        !compact && 'sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <Avatar user={invitation.inviter} size={compact ? 'md' : 'lg'} />
        <div className="min-w-0 flex-1">
          <p className="text-ink flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
            <span className="min-w-0 break-words">{teamName}</span>
            {isNew && (
              <Badge tone="brand" size="sm">
                {t('teams:invitations.new')}
              </Badge>
            )}
          </p>
          <p className="text-muted mt-0.5 text-[13px] text-pretty">
            {t('teams:invitations.from', { name: displayName(invitation.inviter) })}
            <span aria-hidden> · </span>
            <span className="whitespace-nowrap">{formatRelative(invitation.created_at)}</span>
          </p>
        </div>
      </div>
      <div className={cn('flex shrink-0 gap-2', compact ? 'pl-11' : 'max-sm:pl-[52px]')}>
        <Button
          variant="primary"
          size="sm"
          leftIcon={<Check />}
          loading={accept.isPending}
          disabled={busy}
          onClick={onAccept}
        >
          {t('teams:invitations.accept')}
        </Button>
        <Button size="sm" leftIcon={<X />} disabled={busy} onClick={() => void onReject()}>
          {t('teams:invitations.decline')}
        </Button>
      </div>
    </div>
  );
}
