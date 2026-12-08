import { isApiError } from '@/api/client';
import { ErrorState } from '@/components/ui/EmptyState';
import { ForbiddenPage } from '@/features/errors/ErrorPages';

/**
 * Failed admin query: a 403 (the role was taken away while the page was open) shows the
 * forbidden page, everything else an inline error with a retry button.
 */
export function AdminQueryError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  if (isApiError(error) && error.status === 403) return <ForbiddenPage />;
  return (
    <div className="border-line bg-surface rounded-xl border">
      <ErrorState error={error} onRetry={onRetry} />
    </div>
  );
}
