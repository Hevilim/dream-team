import { Play } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useDemoLogin } from '@/api/auth';
import { toastError } from '@/api/errors';
import { Button, type ButtonProps } from '@/components/ui/Button';
import { currentLanguage } from '@/i18n';

export interface DemoButtonProps extends Omit<ButtonProps, 'onClick' | 'loading' | 'children'> {
  /** Use the long label "Try the demo — no sign-up". */
  long?: boolean;
}

/**
 * "Try the demo": creates a sandbox account (`POST /auth/demo`) in the current interface
 * language and enters the app. Redirecting is done by the route guards once the session exists.
 */
export function DemoButton({ long, variant = 'secondary', leftIcon, ...rest }: DemoButtonProps) {
  const { t } = useTranslation();
  const demo = useDemoLogin();
  return (
    <Button
      variant={variant}
      leftIcon={leftIcon ?? <Play fill="currentColor" className="size-3.5!" />}
      loading={demo.isPending}
      onClick={() =>
        // The route guard redirects (and unmounts this button) once the session is stored,
        // so the promise is used: per-call `mutate` callbacks would be dropped.
        void demo.mutateAsync(currentLanguage()).then(
          () => void toast.success(t('auth:demo.success')),
          toastError,
        )
      }
      {...rest}
    >
      {demo.isPending
        ? t('auth:demo.starting')
        : long
          ? t('auth:demo.buttonLong')
          : t('auth:demo.button')}
    </Button>
  );
}
