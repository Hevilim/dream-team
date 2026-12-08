import { useQuery } from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import type { Portfolio, SearchParams, SearchResults } from './types';

export const searchApi = {
  /** Max 10 projects / 30 tasks / 10 users; only what the caller may see. */
  search: (params: SearchParams, signal?: AbortSignal) =>
    api.get<SearchResults>('/search', { query: params, signal }),
};

export const SEARCH_MIN_LENGTH = 2;

const hasTaskFilters = (p: SearchParams) =>
  Boolean(p.status || p.priority || p.project_id || p.mine_only);

/**
 * Global search. Runs when `q` has 2+ characters, or when task filters are set
 * (filter-only browsing). Debounce `q` in the caller (`useDebouncedValue`).
 */
export function useSearch(params: SearchParams, options: { enabled?: boolean } = {}) {
  const q = params.q?.trim() ?? '';
  const normalized: SearchParams = { ...params, q: q || undefined };
  const runnable = q.length >= SEARCH_MIN_LENGTH || (q.length === 0 && hasTaskFilters(params));
  return useQuery({
    queryKey: qk.search(normalized),
    queryFn: ({ signal }) => searchApi.search(normalized, signal),
    enabled: runnable && (options.enabled ?? true),
    staleTime: 15_000,
    placeholderData: (prev) => prev,
  });
}

/* ---- portfolio (global manager / admin) --------------------------- */
export const portfolioApi = {
  get: () => api.get<Portfolio>('/portfolio'),
};

export function usePortfolio(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.portfolio,
    queryFn: portfolioApi.get,
    enabled: options.enabled ?? true,
  });
}
