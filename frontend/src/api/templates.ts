import { useQuery } from '@tanstack/react-query';
import { api } from './client';
import type { Lang } from './types';

/** Built-in project template (contract v2 D4), localized by the user's language. */
export interface ProjectTemplate {
  /** Equals `key`. */
  id: string;
  key: string;
  name: string;
  description: string;
  /** A lucide icon name, e.g. `book-open`. */
  icon: string;
  tasks_count: number;
  duration_days: number;
}

export const templatesApi = {
  list: () => api.get<ProjectTemplate[]>('/templates'),
};

export const templatesKeys = {
  list: (lang: Lang | string) => ['templates', lang] as const,
};

/** `lang` is part of the key: the server localizes by `user.language`. */
export function useTemplates(lang: Lang | string, enabled = true) {
  return useQuery({
    queryKey: templatesKeys.list(lang),
    queryFn: templatesApi.list,
    enabled,
    staleTime: 60 * 60_000,
  });
}
