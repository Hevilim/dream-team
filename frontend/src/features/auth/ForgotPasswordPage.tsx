import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { routes } from '@/app/navigation';
import { useForgotPassword } from '@/api/auth';
import { applyFieldErrors, formErrorText } from '@/api/errors';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { AuthHeading, AuthSuccess } from './AuthLayout';
import { forgotSchema, type ForgotValues } from './schemas';

export default function ForgotPasswordPage() {
  const { t } = useTranslation();
  const forgot = useForgotPassword();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm<ForgotValues>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = form.handleSubmit(({ email }) =>
    forgot.mutate(email, {
      onSuccess: () => setSentTo(email),
      onError: (err) => applyFieldErrors(err, form.setError, { known: ['email'] }),
    }),
  );

  const backLink = (
    <Link
      to={routes.login}
      className="text-brand-ink inline-flex min-h-9 items-center gap-1.5 rounded-sm text-sm font-medium hover:underline"
    >
      <ArrowLeft className="size-4" />
      {t('auth:forgot.backToLogin')}
    </Link>
  );

  if (sentTo) {
    return (
      <AuthSuccess title={t('auth:forgot.sentTitle')}>
        <p>{t('auth:forgot.sentText', { email: sentTo })}</p>
        <p>{t('auth:forgot.sentHint')}</p>
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
          {backLink}
          <button
            type="button"
            onClick={() => {
              setSentTo(null);
              forgot.reset();
            }}
            className="text-muted hover:text-ink min-h-9 rounded-sm text-sm font-medium hover:underline"
          >
            {t('auth:forgot.tryAnother')}
          </button>
        </div>
      </AuthSuccess>
    );
  }

  const formError = formErrorText(forgot.error);

  return (
    <>
      <AuthHeading title={t('auth:forgot.title')} subtitle={t('auth:forgot.subtitle')} />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && <Alert>{formError}</Alert>}
        <FormField
          label={t('auth:fields.email')}
          name="email"
          error={form.formState.errors.email?.message}
        >
          <Input
            size="lg"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            placeholder={t('auth:placeholders.email')}
            autoFocus
            {...form.register('email')}
          />
        </FormField>
        <Button type="submit" variant="primary" size="lg" fullWidth loading={forgot.isPending}>
          {t('auth:forgot.submit')}
        </Button>
      </form>
      <div className="mt-6">{backLink}</div>
    </>
  );
}
