import { zodResolver } from '@hookform/resolvers/zod';
import { Link2Off } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { routes } from '@/app/navigation';
import { useResetPassword } from '@/api/auth';
import { isApiError } from '@/api/client';
import { applyFieldErrors, fieldErrorText, formErrorText } from '@/api/errors';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { PasswordInput } from '@/components/ui/Input';
import { useDocumentTitle } from '@/lib/hooks';
import { AuthHeading } from './AuthLayout';
import { resetSchema, type ResetValues } from './schemas';

function BrokenLink() {
  const { t } = useTranslation();
  useDocumentTitle(t('auth:reset.missingTokenTitle'));
  return (
    <div>
      <span className="bg-warning-soft text-warning-ink flex size-11 items-center justify-center rounded-full">
        <Link2Off className="size-5" />
      </span>
      <h1 className="text-ink mt-5 text-2xl leading-8 font-semibold">
        {t('auth:reset.missingTokenTitle')}
      </h1>
      <p className="text-muted mt-2 text-sm text-pretty">{t('auth:reset.missingTokenText')}</p>
      <Button asChild variant="primary" size="lg" className="mt-6">
        <Link to={routes.forgotPassword}>{t('auth:reset.requestNew')}</Link>
      </Button>
    </div>
  );
}

export default function ResetPasswordPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const reset = useResetPassword();
  const form = useForm<ResetValues>({
    resolver: zodResolver(resetSchema),
    mode: 'onTouched',
    defaultValues: { new_password: '', confirm: '' },
  });
  const { errors } = form.formState;

  if (!token) return <BrokenLink />;

  const onSubmit = form.handleSubmit(({ new_password }) =>
    reset.mutate(
      { token, new_password },
      {
        onSuccess: () => {
          toast.success(t('auth:reset.success'));
          navigate(routes.login, { replace: true });
        },
        onError: (err) => applyFieldErrors(err, form.setError, { known: ['new_password'] }),
      },
    ),
  );

  // An invalid / expired / used token (`invalid_token`, or a field error on `token`):
  // explain it and offer a new link.
  const err = reset.error;
  const tokenProblem =
    isApiError(err) &&
    (err.code === 'invalid_token' || Boolean(err.fields.token) || err.code === 'not_found');
  const formError = tokenProblem ? fieldErrorText('token', 'invalid_value') : formErrorText(err);

  return (
    <>
      <AuthHeading title={t('auth:reset.title')} subtitle={t('auth:reset.subtitle')} />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && (
          <Alert>
            {formError}
            {tokenProblem && (
              <>
                {' '}
                <Link
                  to={routes.forgotPassword}
                  className="font-semibold underline underline-offset-2"
                >
                  {t('auth:reset.requestNew')}
                </Link>
              </>
            )}
          </Alert>
        )}
        <FormField
          label={t('auth:fields.newPassword')}
          name="new_password"
          error={errors.new_password?.message}
          hint={t('auth:hints.password')}
        >
          <PasswordInput
            size="lg"
            autoComplete="new-password"
            autoFocus
            {...form.register('new_password')}
          />
        </FormField>
        <FormField
          label={t('auth:fields.confirmPassword')}
          name="confirm"
          error={errors.confirm?.message}
        >
          <PasswordInput size="lg" autoComplete="new-password" {...form.register('confirm')} />
        </FormField>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={reset.isPending}
          className="mt-1"
        >
          {t('auth:reset.submit')}
        </Button>
      </form>
    </>
  );
}
