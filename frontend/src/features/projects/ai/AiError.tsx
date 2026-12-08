import { RotateCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { isApiError } from '@/api';
import { Alert, Button } from '@/components/ui';

type Kind = 'limit' | 'unavailable' | 'network' | 'forbidden' | 'generic';

function kindOf(error: unknown): Kind {
  if (!isApiError(error)) return 'generic';
  if (error.code === 'ai_limit_reached') return 'limit';
  if (error.code === 'ai_unavailable') return 'unavailable';
  if (error.code === 'network_error') return 'network';
  if (error.status === 403 || error.status === 404) return 'forbidden';
  return 'generic';
}

/**
 * One wording for AI failures everywhere in the tab: says what happened, whose fault it is
 * and what to do next (`ai_limit_reached`, `ai_unavailable`, offline, no permission, other).
 */
export function AiError({
  error,
  onRetry,
  className,
}: {
  error: unknown;
  onRetry?: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const kind = kindOf(error);
  return (
    <Alert
      tone={kind === 'limit' ? 'warning' : 'danger'}
      title={t(`ai:errors.${kind}.title`)}
      className={className}
    >
      <p>{t(`ai:errors.${kind}.text`)}</p>
      {onRetry && kind !== 'limit' && kind !== 'forbidden' && (
        <Button size="sm" className="mt-2" leftIcon={<RotateCw />} onClick={onRetry}>
          {t('common:retry')}
        </Button>
      )}
    </Alert>
  );
}
