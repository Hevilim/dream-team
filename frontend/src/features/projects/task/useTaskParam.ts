import { useCallback } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

const PARAM = 'task';

/**
 * The open task lives in the URL (`?task=<id>`) so notifications, search and shared links can
 * deep-link to it. Opening pushes a history entry — the phone's Back gesture closes the drawer.
 */
export function useTaskParam() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const taskId = params.get(PARAM);
  const openedHere = Boolean((location.state as { taskOpened?: boolean } | null)?.taskOpened);

  const openTask = useCallback(
    (id: string) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set(PARAM, id);
          return next;
        },
        { state: { taskOpened: true } },
      ),
    [setParams],
  );

  const closeTask = useCallback(() => {
    if (openedHere) {
      navigate(-1);
      return;
    }
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete(PARAM);
        next.delete('tab');
        return next;
      },
      { replace: true },
    );
  }, [navigate, openedHere, setParams]);

  return { taskId, openTask, closeTask };
}
