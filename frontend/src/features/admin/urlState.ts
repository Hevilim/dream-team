import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDebouncedValue } from '@/lib/hooks';

type Patch = Record<string, string | null | undefined>;

/**
 * List filters live in the URL (shareable, survive reload, Back works).
 * `set` replaces the given keys (empty value removes one) and, unless the patch itself
 * names `page`, goes back to the first page.
 */
export function useUrlFilters() {
  const [params, setParams] = useSearchParams();

  const set = useCallback(
    (patch: Patch) => {
      // Start from the address bar, not from the hook's snapshot: two changes in the same tick
      // (a date and its clamped counterpart, a debounced search and a select) must both land.
      const next = new URLSearchParams(window.location.search);
      for (const [key, value] of Object.entries(patch)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      if (!('page' in patch)) next.delete('page');
      setParams(next, { replace: true });
    },
    [setParams],
  );

  const get = (key: string) => params.get(key) ?? undefined;
  const pageRaw = Number(params.get('page'));
  const page = Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const setPage = (next: number) => set({ page: next > 1 ? String(next) : null });

  return { params, get, set, page, setPage };
}

/**
 * A page past the end (`?page=9999` typed by hand, or the last row of the last page was just
 * deleted) answers with no rows although the list is not empty: go to the real last page.
 */
export function usePageInRange(
  data: { total: number; page: number; page_size: number; items: readonly unknown[] } | undefined,
  setPage: (page: number) => void,
) {
  const lastPage = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : null;
  const outOfRange =
    data !== undefined && lastPage !== null && data.items.length === 0 && data.page > lastPage;
  useEffect(() => {
    if (outOfRange && lastPage !== null) setPage(lastPage);
    // `setPage` is recreated on every render; the flag alone decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outOfRange, lastPage]);
}

/** Text input bound to a URL parameter with a debounce (typing does not spam the history). */
export function useUrlSearch(key: string, set: (patch: Patch) => void, current: string) {
  const [text, setText] = useState(current);
  const debounced = useDebouncedValue(text.trim(), 300);

  useEffect(() => {
    if (debounced !== current) set({ [key]: debounced || null });
    // Only the debounced text drives the URL; `current` is read, not watched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  return [text, setText] as const;
}

/** One of the allowed values, or `undefined` for anything else typed into the URL. */
export function oneOf<T extends string>(value: string | undefined, allowed: readonly T[]) {
  return allowed.includes(value as T) ? (value as T) : undefined;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function isoDateParam(value: string | undefined): string | undefined {
  return value && DATE_RE.test(value) ? value : undefined;
}
