import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/auth';
import { api } from './client';
import { qk } from './keys';
import type { User } from './types';

/* Two-factor authentication with an authenticator app (contract v2 E1). */

export interface TwoFactorSetup {
  /** Base32 secret for manual entry. */
  secret: string;
  /** `otpauth://totp/...` — rendered as a QR code on the client. */
  otpauth_url: string;
}

export const twoFactorApi = {
  /** Starts (or restarts) a pending setup. 409 when 2FA is already on; 403 for demo users. */
  setup: () => api.post<TwoFactorSetup>('/auth/2fa/setup'),
  /** Confirms the pending setup with a code; returns 10 single-use recovery codes, shown once. */
  enable: (code: string) => api.post<{ recovery_codes: string[] }>('/auth/2fa/enable', { code }),
  /** 422 `fields.password` / `fields.code` when wrong. */
  disable: (input: { password: string; code: string }) =>
    api.post<void>('/auth/2fa/disable', input),
};

/** Flip `two_factor_enabled` on the cached user without waiting for `/users/me`. */
function useSetTwoFactorFlag() {
  const qc = useQueryClient();
  return (enabled: boolean) => {
    const user = useAuthStore.getState().user;
    if (user) {
      const next: User = { ...user, two_factor_enabled: enabled };
      useAuthStore.getState().setUser(next);
      qc.setQueryData(qk.me, next);
    }
    void qc.invalidateQueries({ queryKey: qk.me, exact: true });
  };
}

export function useTwoFactorSetup() {
  return useMutation({ mutationFn: twoFactorApi.setup });
}

export function useEnableTwoFactor() {
  const setFlag = useSetTwoFactorFlag();
  return useMutation({ mutationFn: twoFactorApi.enable, onSuccess: () => setFlag(true) });
}

export function useDisableTwoFactor() {
  const setFlag = useSetTwoFactorFlag();
  return useMutation({ mutationFn: twoFactorApi.disable, onSuccess: () => setFlag(false) });
}
