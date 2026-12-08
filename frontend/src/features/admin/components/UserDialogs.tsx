import { zodResolver } from '@hookform/resolvers/zod';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useAdminCreateUser, useAdminUpdateUser } from '@/api/admin';
import { applyFieldErrors, toastError } from '@/api/errors';
import { ROLES, type Role, type User } from '@/api/types';
import { toast } from '@/components/ui';
import { Alert } from '@/components/ui/Alert';
import { RoleBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { cn } from '@/lib/cn';
import { displayName } from '@/lib/user';
import {
  generatePassword,
  userCreateSchema,
  userEditSchema,
  type UserCreateValues,
  type UserEditValues,
} from '../schemas';
import { CopyButton } from './CopyButton';

const CREATE_FIELDS = ['full_name', 'username', 'email', 'password', 'role'] as const;
const EDIT_FIELDS = ['full_name', 'username', 'email'] as const;

/* ------------------------------------------------------------------ */
/* Create                                                              */
/* ------------------------------------------------------------------ */

export function CreateUserDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const create = useAdminCreateUser();
  const roleOptions = ROLES.map((role) => ({ value: role, label: t(`common:role.${role}`) }));
  const form = useForm<UserCreateValues>({
    resolver: zodResolver(userCreateSchema),
    mode: 'onTouched',
    defaultValues: { full_name: '', username: '', email: '', password: '', role: 'member' },
  });
  const { errors } = form.formState;
  const role = useWatch({ control: form.control, name: 'role' });

  useEffect(() => {
    if (open) form.reset();
  }, [open, form]);

  const onSubmit = form.handleSubmit((values) =>
    create.mutate(
      {
        email: values.email,
        username: values.username,
        password: values.password,
        full_name: values.full_name || undefined,
        role: values.role,
      },
      {
        onSuccess: (user) => {
          toast.success(t('admin:users.create.done', { name: displayName(user) }));
          onOpenChange(false);
        },
        onError: (err) => {
          if (!applyFieldErrors(err, form.setError, { known: CREATE_FIELDS })) toastError(err);
        },
      },
    ),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !create.isPending && onOpenChange(next)}
      title={t('admin:users.create.title')}
      description={t('admin:users.create.text')}
      dismissible={!create.isPending}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)} disabled={create.isPending}>
            {t('common:cancel')}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="admin-user-create"
            loading={create.isPending}
          >
            {t('admin:users.create.submit')}
          </Button>
        </>
      }
    >
      <form id="admin-user-create" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <FormField
          label={t('admin:users.fields.fullName')}
          name="full_name"
          optional
          error={errors.full_name?.message}
        >
          <Input autoComplete="off" {...form.register('full_name')} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label={t('admin:users.fields.username')}
            name="username"
            error={errors.username?.message}
          >
            <Input
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              {...form.register('username')}
            />
          </FormField>
          <FormField
            label={t('admin:users.fields.email')}
            name="email"
            error={errors.email?.message}
          >
            <Input
              type="email"
              inputMode="email"
              autoComplete="off"
              autoCapitalize="none"
              {...form.register('email')}
            />
          </FormField>
        </div>
        <FormField
          label={t('admin:users.fields.password')}
          name="password"
          error={errors.password?.message}
          hint={t('admin:users.create.passwordHint')}
        >
          <Input
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            trailing={
              <IconButton
                type="button"
                size="sm"
                label={t('admin:users.create.generate')}
                icon={<RefreshCw />}
                onClick={() =>
                  form.setValue('password', generatePassword(), {
                    shouldValidate: true,
                    shouldDirty: true,
                  })
                }
              />
            }
            {...form.register('password')}
          />
        </FormField>
        <FormField
          label={t('common:role.label')}
          name="role"
          error={errors.role?.message}
          hint={t(`admin:users.roleEffect.${role}`)}
        >
          <Controller
            control={form.control}
            name="role"
            render={({ field }) => (
              <Select<Role>
                value={field.value}
                onValueChange={field.onChange}
                options={roleOptions}
              />
            )}
          />
        </FormField>
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Edit                                                                */
/* ------------------------------------------------------------------ */

export function EditUserDialog({
  user,
  onOpenChange,
}: {
  /** The dialog is open while a user is given. */
  user: User | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const update = useAdminUpdateUser();
  const form = useForm<UserEditValues>({
    resolver: zodResolver(userEditSchema),
    mode: 'onTouched',
    defaultValues: { full_name: '', username: '', email: '' },
  });
  const { errors, isDirty } = form.formState;

  useEffect(() => {
    if (user)
      form.reset({
        full_name: user.full_name ?? '',
        username: user.username,
        email: user.email,
      });
  }, [user, form]);

  const onSubmit = form.handleSubmit((values) => {
    if (!user) return;
    update.mutate(
      {
        id: user.id,
        input: {
          email: values.email,
          username: values.username,
          full_name: values.full_name || null,
        },
      },
      {
        onSuccess: () => {
          toast.success(t('admin:users.edit.done'));
          onOpenChange(false);
        },
        onError: (err) => {
          if (!applyFieldErrors(err, form.setError, { known: EDIT_FIELDS })) toastError(err);
        },
      },
    );
  });

  return (
    <Dialog
      open={user !== null}
      onOpenChange={(next) => !update.isPending && onOpenChange(next)}
      title={t('admin:users.edit.title')}
      description={user ? `@${user.username}` : undefined}
      dismissible={!update.isPending}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)} disabled={update.isPending}>
            {t('common:cancel')}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="admin-user-edit"
            loading={update.isPending}
            disabled={!isDirty}
          >
            {t('common:saveChanges')}
          </Button>
        </>
      }
    >
      <form id="admin-user-edit" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <FormField
          label={t('admin:users.fields.fullName')}
          name="full_name"
          optional
          error={errors.full_name?.message}
        >
          <Input autoComplete="off" {...form.register('full_name')} />
        </FormField>
        <FormField
          label={t('admin:users.fields.username')}
          name="username"
          error={errors.username?.message}
        >
          <Input
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            {...form.register('username')}
          />
        </FormField>
        <FormField label={t('admin:users.fields.email')} name="email" error={errors.email?.message}>
          <Input
            type="email"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            {...form.register('email')}
          />
        </FormField>
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Change role                                                         */
/* ------------------------------------------------------------------ */

export function ChangeRoleDialog({
  user,
  onOpenChange,
}: {
  user: User | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const update = useAdminUpdateUser();
  // `null` = nothing picked yet → the user's current role is shown as selected.
  const [picked, setPicked] = useState<{ userId: string; role: Role } | null>(null);
  const role = user && picked?.userId === user.id ? picked.role : (user?.role ?? 'member');
  const changed = user !== null && role !== user.role;

  const submit = () => {
    if (!user || !changed) return;
    update.mutate(
      { id: user.id, input: { role } },
      {
        onSuccess: (saved) => {
          toast.success(
            t('admin:users.role.done', {
              name: displayName(saved),
              role: t(`common:role.${saved.role}`),
            }),
          );
          setPicked(null);
          onOpenChange(false);
        },
        onError: toastError,
      },
    );
  };

  return (
    <Dialog
      open={user !== null}
      onOpenChange={(next) => {
        if (update.isPending) return;
        if (!next) setPicked(null);
        onOpenChange(next);
      }}
      title={t('admin:users.role.title', { name: user ? displayName(user) : '' })}
      description={t('admin:users.role.text')}
      dismissible={!update.isPending}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)} disabled={update.isPending}>
            {t('common:cancel')}
          </Button>
          <Button variant="primary" onClick={submit} loading={update.isPending} disabled={!changed}>
            {t('admin:users.role.submit')}
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label={t('common:role.label')} className="flex flex-col gap-2">
        {ROLES.map((option) => {
          const selected = option === role;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={selected}
              data-role={option}
              onClick={() => user && setPicked({ userId: user.id, role: option })}
              className={cn(
                'rounded-lg border px-3.5 py-3 text-left transition-colors duration-150',
                selected
                  ? 'border-brand bg-brand-soft/60 ring-brand/20 ring-3'
                  : 'border-line-strong hover:bg-subtle',
              )}
            >
              <span className="flex items-center gap-2">
                <RoleBadge role={option} />
                {user?.role === option && (
                  <span className="text-faint text-xs">{t('admin:users.role.current')}</span>
                )}
              </span>
              <span className="text-muted mt-1.5 block text-[13px] leading-5">
                {t(`admin:users.roleEffect.${option}`)}
              </span>
            </button>
          );
        })}
      </div>
      {changed && role === 'admin' && (
        <Alert tone="warning" className="mt-4">
          {t('admin:users.role.adminWarning')}
        </Alert>
      )}
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Temporary password (shown once)                                     */
/* ------------------------------------------------------------------ */

export function TempPasswordDialog({
  result,
  onClose,
}: {
  result: { user: User; password: string } | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={result !== null}
      onOpenChange={(next) => !next && onClose()}
      title={t('admin:users.reset.resultTitle')}
      description={
        result ? t('admin:users.reset.resultText', { name: displayName(result.user) }) : undefined
      }
      dismissible={false}
      hideClose
      footer={
        <Button variant="primary" onClick={onClose}>
          {t('admin:users.reset.close')}
        </Button>
      }
    >
      {result && (
        <div className="flex flex-col gap-4">
          <div className="border-line-strong bg-subtle flex items-center gap-3 rounded-lg border py-2 pr-2 pl-3.5">
            <code
              data-testid="temp-password"
              className="text-ink min-w-0 flex-1 font-mono text-base font-semibold tracking-wide break-all select-all"
            >
              {result.password}
            </code>
            <CopyButton value={result.password} copiedMessage={t('admin:users.reset.copied')}>
              {t('common:copy')}
            </CopyButton>
          </div>
          <div className="border-warning-solid/30 bg-warning-soft text-warning-ink flex gap-2.5 rounded-lg border px-3 py-2.5 text-[13px] leading-5">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>{t('admin:users.reset.warning')}</p>
          </div>
        </div>
      )}
    </Dialog>
  );
}
