import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { routes } from '@/app/navigation';
import { isTwoFactorChallenge, useLogin, useVerifyTwoFactor } from '@/api/auth';
import { CodeInput } from '@/components/auth/CodeInput';
import { applyFieldErrors, formErrorText } from '@/api/errors';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input, PasswordInput } from '@/components/ui/Input';
import { displayName } from '@/lib/user';
import { AuthHeading, OrDivider } from './AuthLayout';
import { DemoButton } from './DemoButton';
import { loginSchema, type LoginValues } from './schemas';

export default function LoginPage() {
  const { t } = useTranslation();
  const login = useLogin();
  const verify = useVerifyTwoFactor();
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: '', password: '' },
  });
  const { errors } = form.formState;

  // Redirect happens in <GuestOnly> as soon as the session is stored (AC-02), which unmounts
  // this page: per-call `mutate` callbacks would be dropped, so the promise is used instead.
  const onSubmit = form.handleSubmit((values) =>
    login.mutateAsync(values).then(
      (res) => {
        // v2: an account with 2FA answers with a challenge; the code step follows.
        if (isTwoFactorChallenge(res)) {
          setCode('');
          setChallenge(res.challenge_token);
          return;
        }
        toast.success(t('auth:login.success', { name: displayName(res.user) }));
      },
      (err: unknown) => {
        applyFieldErrors(err, form.setError, { known: ['identifier', 'password'] });
        form.setFocus('password');
      },
    ),
  );

  const formError = formErrorText(login.error);

  const submitCode = (value: string) => {
    if (!challenge || value.length < 6 || verify.isPending) return;
    verify.mutateAsync({ challenge_token: challenge, code: value }).then(
      ({ user }) => toast.success(t('auth:login.success', { name: displayName(user) })),
      () => setCode(''),
    );
  };

  if (challenge) {
    const codeError = formErrorText(verify.error);
    return (
      <>
        <AuthHeading title={t('auth:twoFactor.title')} subtitle={t('auth:twoFactor.subtitle')} />
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submitCode(code);
          }}
        >
          {codeError && <Alert>{codeError}</Alert>}
          <CodeInput
            value={code}
            onChange={setCode}
            onComplete={submitCode}
            label={t('auth:twoFactor.codeLabel')}
            invalid={Boolean(codeError)}
            disabled={verify.isPending}
            autoFocus
          />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={verify.isPending}
            disabled={code.length < 6}
          >
            {t('auth:twoFactor.submit')}
          </Button>
          <Button type="button" variant="ghost" fullWidth onClick={() => setChallenge(null)}>
            {t('auth:twoFactor.back')}
          </Button>
        </form>
      </>
    );
  }

  return (
    <>
      <AuthHeading title={t('auth:login.title')} subtitle={t('auth:login.subtitle')} />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && <Alert>{formError}</Alert>}
        <FormField
          label={t('auth:fields.identifier')}
          name="identifier"
          error={errors.identifier?.message}
        >
          <Input
            size="lg"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputMode="email"
            autoFocus
            {...form.register('identifier')}
          />
        </FormField>
        <FormField
          label={t('auth:fields.password')}
          name="password"
          error={errors.password?.message}
          labelAction={
            <Link to={routes.forgotPassword} className="link rounded-sm text-[13px]">
              {t('auth:forgotLink')}
            </Link>
          }
        >
          <PasswordInput size="lg" autoComplete="current-password" {...form.register('password')} />
        </FormField>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={login.isPending}
          className="mt-1"
        >
          {t('auth:login.submit')}
        </Button>
      </form>

      <OrDivider />
      <DemoButton size="lg" fullWidth />
      <p className="text-faint mt-2 text-center text-xs text-pretty">{t('auth:demo.hint')}</p>

      <p className="text-muted mt-8 text-center text-sm">
        {t('auth:login.noAccount')}{' '}
        <Link to={routes.register} className="link rounded-sm">
          {t('auth:login.createAccount')}
        </Link>
      </p>
    </>
  );
}
