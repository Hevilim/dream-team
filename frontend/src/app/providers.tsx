import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast, Toaster } from 'sonner';
import { onSessionExpired } from '@/api/client';
import { queryClient } from '@/api/queryClient';
import { ConfirmHost } from '@/components/ui/ConfirmDialog';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { useUiStore } from '@/stores/ui';

function SessionWatcher() {
  const { t } = useTranslation();
  useEffect(
    () =>
      onSessionExpired(() => {
        queryClient.clear();
        toast.info(t('nav:sessionExpired'));
      }),
    [t],
  );
  return null;
}

/** Global providers: data cache, tooltips, toasts, confirm dialog host. */
export function AppProviders({ children }: { children: ReactNode }) {
  const theme = useUiStore((s) => s.resolvedTheme);
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={350} skipDelayDuration={200}>
        {children}
        <ConfirmHost />
        <SessionWatcher />
        <Toaster
          theme={theme}
          position="bottom-right"
          closeButton
          duration={4500}
          offset={16}
          mobileOffset={{ bottom: 84, left: 12, right: 12 }}
          toastOptions={{
            classNames: {
              toast:
                '!rounded-xl !border-line !bg-surface !text-ink !shadow-lg !font-sans !text-[13px]',
              description: '!text-muted',
              actionButton: '!bg-brand !text-on-brand !rounded-md !font-medium',
              closeButton: '!bg-surface !border-line !text-muted',
            },
          }}
        />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
