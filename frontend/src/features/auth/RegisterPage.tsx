import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { routes } from '@/app/navigation';
import { useRegister } from '@/api/auth';
import { applyFieldErrors, formErrorText } from '@/api/errors';
import { isApiError } from '@/api/client';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input, PasswordInput } from '@/components/ui/Input';
import { currentLanguage } from '@/i18n';
import { displayName } from '@/lib/user';
import { AuthHeading, OrDivider } from './AuthLayout';
import { DemoButton } from './DemoButton';
import { registerSchema, type RegisterValues } from './schemas';

const FIELDS = ['full_name', 'username', 'email', 'password'] as const;

export default function RegisterPage() {
  const { t } = useTranslation();
  const signUp = useRegister();
  const form = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    mode: 'onTouched',
    defaultValues: { full_name: '', username: '', email: '', password: '' },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) =>
    // AC-01: success message. <GuestOnly> redirects into the app as soon as the session is
    // stored and unmounts this page, so per-call `mutate` callbacks would never run.
    signUp
      .mutateAsync({
        email: values.email,
        username: values.username,
        password: values.password,
        full_name: values.full_name || undefined,
        language: currentLanguage(),
      })
      .then(
        ({ user }) => {
          toast.success(t('auth:register.success', { name: displayName(user) }));
        },
        (err: unknown) => {
          applyFieldErrors(err, form.setError, { known: FIELDS });
        },
      ),
  );

  // Errors that were attached to a field are not repeated above the form.
  const err = signUp.error;
  const attached =
    isApiError(err) && (Object.keys(err.fields).length > 0 || /_taken$/.test(err.code));
  const formError = attached ? null : formErrorText(err);

  return (
    <>
      <AuthHeading title={t('auth:register.title')} subtitle={t('auth:register.subtitle')} />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && <Alert>{formError}</Alert>}
        <FormField
          label={t('auth:fields.fullName')}
          name="full_name"
          optional
          error={errors.full_name?.message}
        >
          <Input
            size="lg"
            autoComplete="name"
            placeholder={t('auth:placeholders.fullName')}
            autoFocus
            {...form.register('full_name')}
          />
        </FormField>
        <FormField
          label={t('auth:fields.username')}
          name="username"
          error={errors.username?.message}
          hint={t('auth:hints.username')}
        >
          <Input
            size="lg"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder={t('auth:placeholders.username')}
            {...form.register('username')}
          />
        </FormField>
        <FormField label={t('auth:fields.email')} name="email" error={errors.email?.message}>
          <Input
            size="lg"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            placeholder={t('auth:placeholders.email')}
            {...form.register('email')}
          />
        </FormField>
        <FormField
          label={t('auth:fields.password')}
          name="password"
          error={errors.password?.message}
          hint={t('auth:hints.password')}
        >
          <PasswordInput size="lg" autoComplete="new-password" {...form.register('password')} />
        </FormField>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={signUp.isPending}
          className="mt-1"
        >
          {t('auth:register.submit')}
        </Button>
      </form>

      <OrDivider />
      <DemoButton size="lg" fullWidth />

      <p className="text-muted mt-8 text-center text-sm">
        {t('auth:register.haveAccount')}{' '}
        <Link to={routes.login} className="link rounded-sm">
          {t('auth:login.submit')}
        </Link>
      </p>
    </>
  );
}
