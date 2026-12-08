import { useQuery } from '@tanstack/react-query';
import { api } from './client';
import { qk } from './keys';
import type { HealthResponse } from './types';

export const healthApi = {
  get: () => api.get<HealthResponse>('/health', { auth: false }),
};

export function useHealth(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.health,
    queryFn: healthApi.get,
    enabled: options.enabled ?? true,
    retry: false,
  });
}
