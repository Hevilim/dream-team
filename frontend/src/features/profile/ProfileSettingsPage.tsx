import { zodResolver } from '@hookform/resolvers/zod';
import { Camera, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { applyFieldErrors, toastError } from '@/api/errors';
import type { UpdateMeInput, User } from '@/api/types';
import { useDeleteAvatar, useMe, useUpdateMe, useUploadAvatar } from '@/api/users';
import { Avatar } from '@/components/ui/Avatar';
import { RoleBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { LoadingRegion, SkeletonText } from '@/components/ui/Skeleton';
import { Textarea } from '@/components/ui/Textarea';
import { formatDate } from '@/lib/format';
import { displayName } from '@/lib/user';
import { AvatarCropDialog } from './AvatarCropDialog';

const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const BIO_MAX = 1000;

/** Mirrors `PATCH /users/me` validation (contract + backend limits). */
const schema = z.object({
  full_name: z.string().trim().max(120, 'too_long'),
  username: z
    .string()
    .trim()
    .min(1, 'required')
    .min(3, 'too_short')
    .max(30, 'too_long')
    .regex(/^[a-zA-Z0-9_.]+$/, 'invalid_format'),
  email: z.string().trim().min(1, 'required').max(254, 'too_long').email('invalid_email'),
  phone: z
    .string()
    .trim()
    .max(32, 'too_long')
    .refine((v) => v === '' || /^\+?[0-9 ()-]{5,31}$/.test(v), 'invalid_format'),
  bio: z.string().trim().max(BIO_MAX, 'too_long'),
});
type Values = z.infer<typeof schema>;
const FIELDS = ['full_name', 'username', 'email', 'phone', 'bio'] as const;

const toValues = (user: User): Values => ({
  full_name: user.full_name ?? '',
  username: user.username,
  email: user.email,
  phone: user.phone ?? '',
  bio: user.bio ?? '',
});

/** FR-03: photo and personal details. */
export default function ProfileSettingsPage() {
  const me = useMe();
  if (!me.data) {
    return (
      <LoadingRegion>
        <SkeletonText lines={6} />
      </LoadingRegion>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <AvatarCard user={me.data} />
      <DetailsCard user={me.data} />
    </div>
  );
}

function AvatarCard({ user }: { user: User }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const upload = useUploadAvatar();
  const remove = useDeleteAvatar();
  const inputRef = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<File | null>(null);

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // picking the same file again must fire `change`
    if (!file) return;
    if (!AVATAR_TYPES.includes(file.type)) {
      toast.error(t('settings:avatar.badType'));
      return;
    }
    setPicked(file);
  };

  const onRemove = async () => {
    const ok = await confirm({
      title: t('settings:avatar.removeConfirm.title'),
      description: t('settings:avatar.removeConfirm.text'),
      confirmLabel: t('common:remove'),
      onConfirm: () => remove.mutateAsync(),
    });
    if (ok) toast.success(t('settings:avatar.removed'));
  };

  return (
    <Card>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <Avatar user={user} size="xl" className="size-20 text-2xl" />
          <div className="min-w-0">
            <p className="font-display text-ink truncate text-lg leading-6 font-semibold">
              {displayName(user)}
            </p>
            <p className="text-muted truncate text-sm">@{user.username}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <RoleBadge role={user.role} />
              <span className="text-faint text-xs">
                {t('settings:profile.since', { date: formatDate(user.created_at) })}
              </span>
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <input
            ref={inputRef}
            type="file"
            accept={AVATAR_TYPES.join(',')}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={onPick}
          />
          <Button leftIcon={<Camera />} onClick={() => inputRef.current?.click()}>
            {user.avatar_url ? t('settings:avatar.change') : t('settings:avatar.upload')}
          </Button>
          {user.avatar_url && (
            <Button
              variant="ghost"
              leftIcon={<Trash2 />}
              loading={remove.isPending}
              onClick={() => void onRemove()}
            >
              {t('settings:avatar.remove')}
            </Button>
          )}
        </div>
      </div>
      <p className="text-muted mt-3 text-[13px]">{t('settings:avatar.hint')}</p>

      <AvatarCropDialog
        file={picked}
        saving={upload.isPending}
        onClose={() => setPicked(null)}
        onUnreadable={() => {
          setPicked(null);
          toast.error(t('settings:avatar.unreadable'));
        }}
        onCropped={(file) =>
          upload.mutate(
            { file },
            {
              onSuccess: () => {
                setPicked(null);
                toast.success(t('settings:avatar.updated'));
              },
              onError: toastError,
            },
          )
        }
      />
    </Card>
  );
}

function DetailsCard({ user }: { user: User }) {
  const { t } = useTranslation();
  const update = useUpdateMe();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(user) });
  const { errors, dirtyFields, isDirty } = form.formState;
  const bioLength = form.watch('bio').length;

  const onSubmit = form.handleSubmit((values) => {
    // Send only what changed (a demo account may not touch its email at all).
    const input: UpdateMeInput = {};
    if (dirtyFields.full_name) input.full_name = values.full_name || null;
    if (dirtyFields.username) input.username = values.username;
    if (dirtyFields.email) input.email = values.email;
    if (dirtyFields.phone) input.phone = values.phone || null;
    if (dirtyFields.bio) input.bio = values.bio || null;
    if (Object.keys(input).length === 0) return form.reset(values);

    update.mutate(input, {
      onSuccess: (saved) => {
        form.reset(toValues(saved));
        toast.success(t('settings:profile.saved'));
      },
      onError: (err) => {
        if (!applyFieldErrors(err, form.setError, { known: FIELDS })) toastError(err);
      },
    });
  });

  const phoneError =
    errors.phone?.message === 'invalid_format'
      ? t('settings:profile.phoneInvalid')
      : errors.phone?.message;

  return (
    <Card>
      <CardHeader title={t('settings:profile.title')} description={t('settings:profile.text')} />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label={t('settings:fields.full_name')}
            name="full_name"
            error={errors.full_name?.message}
          >
            <Input autoComplete="name" maxLength={120} {...form.register('full_name')} />
          </FormField>
          <FormField
            label={t('settings:fields.username')}
            name="username"
            error={errors.username?.message}
            hint={t('settings:profile.usernameHint')}
          >
            <Input
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              leading="@"
              {...form.register('username')}
            />
          </FormField>
          <FormField
            label={t('settings:fields.email')}
            name="email"
            error={errors.email?.message}
            hint={user.is_demo ? t('settings:profile.demoEmail') : undefined}
          >
            <Input
              type="email"
              inputMode="email"
              autoComplete="email"
              disabled={user.is_demo}
              {...form.register('email')}
            />
          </FormField>
          <FormField
            label={t('settings:fields.phone')}
            name="phone"
            optional
            error={phoneError}
            hint={t('settings:profile.phoneHint')}
          >
            <Input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="+7 700 000 00 00"
              maxLength={32}
              {...form.register('phone')}
            />
          </FormField>
        </div>
        <FormField
          label={t('settings:fields.bio')}
          name="bio"
          optional
          error={errors.bio?.message}
          hint={
            <span className="flex justify-between gap-3">
              <span>{t('settings:profile.bioHint')}</span>
              <span className="tabular shrink-0">
                {bioLength}/{BIO_MAX}
              </span>
            </span>
          }
        >
          <Textarea rows={4} maxLength={BIO_MAX} {...form.register('bio')} />
        </FormField>
        <div className="border-line -mx-4 -mb-4 flex flex-col-reverse gap-2 border-t px-4 py-3.5 sm:-mx-5 sm:-mb-5 sm:flex-row sm:justify-end sm:px-5">
          <Button
            disabled={!isDirty || update.isPending}
            onClick={() => form.reset(toValues(user))}
          >
            {t('settings:profile.discard')}
          </Button>
          <Button type="submit" variant="primary" disabled={!isDirty} loading={update.isPending}>
            {t('common:saveChanges')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
