import { useCallback, useEffect, useRef } from 'react';
import { useLocation, useNavigate, type To } from 'react-router-dom';

interface OverlayState {
  overlay?: string;
}

/**
 * Open state of a shell overlay (menu sheet, search, notifications) kept as a history entry,
 * so the phone's Back button / swipe closes the overlay instead of leaving the page.
 *
 * - `show()` pushes an entry for the same URL, `hide()` pops it;
 * - `go(to)` navigates away from inside the overlay, replacing the overlay's entry
 *   (Back from the new page then returns to the page the overlay was opened on).
 */
export function useHistoryOverlay(name: string) {
  const location = useLocation();
  const navigate = useNavigate();
  const open = (location.state as OverlayState | null)?.overlay === name;
  // Guards against a second `hide()` before the first one's history pop has landed.
  const closing = useRef(false);
  useEffect(() => {
    closing.current = false;
  }, [location.key]);

  const show = useCallback(() => {
    if (open) return;
    navigate(
      { pathname: location.pathname, search: location.search, hash: location.hash },
      { state: { ...(location.state as object | null), overlay: name } },
    );
  }, [open, navigate, location, name]);

  const hide = useCallback(() => {
    if (!open || closing.current) return;
    closing.current = true;
    navigate(-1);
  }, [open, navigate]);

  const go = useCallback((to: To) => navigate(to, { replace: open }), [navigate, open]);

  return { open, show, hide, go };
}

/**
 * Like `useState<string | null>`, but the value lives in a history entry (`location.state[key]`):
 * setting a value pushes an entry (changing it replaces), `null` pops it. Use for full-screen
 * viewers that the phone's Back button must close (e.g. the file preview).
 */
export function useHistoryValue(key: string): [string | null, (value: string | null) => void] {
  const location = useLocation();
  const navigate = useNavigate();
  const raw = (location.state as Record<string, unknown> | null)?.[key];
  const value = typeof raw === 'string' ? raw : null;
  const closing = useRef(false);
  useEffect(() => {
    closing.current = false;
  }, [location.key]);

  const set = useCallback(
    (next: string | null) => {
      if (next === value) return;
      if (next === null) {
        if (closing.current) return;
        closing.current = true;
        navigate(-1);
        return;
      }
      navigate(
        { pathname: location.pathname, search: location.search, hash: location.hash },
        { state: { ...(location.state as object | null), [key]: next }, replace: value !== null },
      );
    },
    [value, navigate, location, key],
  );
  return [value, set];
}
