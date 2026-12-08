import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, X } from 'lucide-react';
import { useEffect } from 'react';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import {
  applyFieldErrors,
  POLL_MAX_OPTIONS,
  POLL_MIN_OPTIONS,
  POLL_OPTION_MAX,
  POLL_QUESTION_MAX,
  toastError,
  useCreatePoll,
} from '@/api';
import { Button, Dialog, FormField, IconButton, Input, Switch, toast } from '@/components/ui';

const schema = z
  .object({
    question: z.string().trim().min(1, 'required').max(POLL_QUESTION_MAX, 'too_long'),
    options: z.array(z.object({ text: z.string().trim().max(POLL_OPTION_MAX, 'too_long') })),
    multiple: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const filled = v.options.map((o) => o.text.trim()).filter(Boolean);
    if (filled.length < POLL_MIN_OPTIONS)
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'poll_too_few' });
    const seen = new Set<string>();
    v.options.forEach((o, i) => {
      const key = o.text.trim().toLowerCase();
      if (!key) return;
      if (seen.has(key))
        ctx.addIssue({ code: 'custom', path: ['options', i, 'text'], message: 'poll_duplicate' });
      seen.add(key);
    });
  });
type Values = z.infer<typeof schema>;

const empty = (): Values => ({
  question: '',
  options: [{ text: '' }, { text: '' }],
  multiple: false,
});

/** "Create poll" from the composer's attach menu. */
export function PollDialog({
  projectId,
  open,
  onOpenChange,
  onCreated,
}: {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const { t } = useTranslation();
  const create = useCreatePoll(projectId);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: empty() });
  const options = useFieldArray({ control: form.control, name: 'options' });
  const errors = form.formState.errors;

  useEffect(() => {
    if (open) form.reset(empty());
  }, [open, form]);

  const onSubmit = form.handleSubmit((v) =>
    create.mutate(
      {
        question: v.question.trim(),
        options: v.options.map((o) => o.text.trim()).filter(Boolean),
        multiple: v.multiple,
      },
      {
        onSuccess: () => {
          toast.success(t('chat:poll.created'));
          onOpenChange(false);
          onCreated();
        },
        onError: (err) => {
          if (!applyFieldErrors(err, form.setError, { known: ['question', 'options'] })) toastError(err);
        },
      },
    ),
  );

  const localError = (code: string | undefined) =>
    code === 'poll_too_few'
      ? t('chat:poll.form.tooFew')
      : code === 'poll_duplicate'
        ? t('chat:poll.form.duplicate')
        : code;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('chat:poll.form.title')}
      description={t('chat:poll.form.description')}
      dismissible={!create.isPending}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)} disabled={create.isPending}>
            {t('common:cancel')}
          </Button>
          <Button variant="primary" type="submit" form="chat-poll-form" loading={create.isPending}>
            {t('chat:poll.form.submit')}
          </Button>
        </>
      }
    >
      <form id="chat-poll-form" onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <FormField label={t('chat:poll.form.question')} name="question" error={errors.question?.message}>
          <Input
            {...form.register('question')}
            placeholder={t('chat:poll.form.questionPlaceholder')}
            autoComplete="off"
            maxLength={POLL_QUESTION_MAX + 20}
          />
        </FormField>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-ink mb-1.5 text-sm font-medium">{t('chat:poll.form.options')}</legend>
          {options.fields.map((field, i) => {
            const err = errors.options?.[i]?.text?.message;
            return (
              <div key={field.id}>
                <div className="flex items-center gap-1.5">
                  <Input
                    {...form.register(`options.${i}.text` as const)}
                    aria-label={t('chat:poll.form.option', { n: i + 1 })}
                    placeholder={t('chat:poll.form.option', { n: i + 1 })}
                    aria-invalid={Boolean(err) || undefined}
                    autoComplete="off"
                    className="flex-1"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && i === options.fields.length - 1 && options.fields.length < POLL_MAX_OPTIONS) {
                        e.preventDefault();
                        options.append({ text: '' });
                      }
                    }}
                  />
                  {options.fields.length > POLL_MIN_OPTIONS && (
                    <IconButton
                      label={t('chat:poll.form.removeOption', { n: i + 1 })}
                      icon={<X />}
                      variant="ghost"
                      onClick={() => options.remove(i)}
                    />
                  )}
                </div>
                {err && (
                  <p role="alert" className="text-danger-ink mt-1 text-xs">
                    {err === 'too_long' ? t('errors:fields.too_long') : localError(err)}
                  </p>
                )}
              </div>
            );
          })}
          {errors.options?.message && (
            <p role="alert" className="text-danger-ink text-xs">
              {localError(errors.options.message)}
            </p>
          )}
          {errors.options?.root?.message && (
            <p role="alert" className="text-danger-ink text-xs">
              {localError(errors.options.root.message)}
            </p>
          )}
          {options.fields.length < POLL_MAX_OPTIONS ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Plus />}
              className="self-start"
              onClick={() => options.append({ text: '' }, { shouldFocus: true })}
            >
              {t('chat:poll.form.addOption')}
            </Button>
          ) : (
            <p className="text-muted text-xs">{t('chat:poll.form.maxOptions', { count: POLL_MAX_OPTIONS })}</p>
          )}
        </fieldset>

        <Controller
          control={form.control}
          name="multiple"
          render={({ field }) => (
            <Switch
              checked={field.value}
              onCheckedChange={field.onChange}
              label={t('chat:poll.form.multiple')}
              description={t('chat:poll.form.multipleHint')}
            />
          )}
        />
      </form>
    </Dialog>
  );
}
