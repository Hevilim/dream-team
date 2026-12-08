import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { fieldErrorText } from '@/api/errors';
import { cn } from '@/lib/cn';

export interface FormFieldProps {
  label: ReactNode;
  /**
   * Field name — used to pick a field-specific error wording
   * (`errors:fieldSpecific.<name>.<code>`).
   */
  name?: string;
  /**
   * Error to show: a contract field code (`too_short`, `invalid_email`, …) — translated
   * automatically — or `fieldState.error?.message` from react-hook-form (which holds the code).
   */
  error?: string;
  hint?: ReactNode;
  /** Renders "(optional)" after the label. */
  optional?: boolean;
  /** Extra element on the label row, e.g. a "Forgot password?" link. */
  labelAction?: ReactNode;
  className?: string;
  /** One form control. `id`, `aria-invalid` and `aria-describedby` are injected. */
  children: ReactElement;
}

/**
 * Label + control + hint + localised error text, wired for accessibility.
 *
 *   <FormField label={t('auth:email')} name="email" error={errors.email?.message}>
 *     <Input type="email" {...register('email')} />
 *   </FormField>
 */
export function FormField({
  label,
  name,
  error,
  hint,
  optional,
  labelAction,
  className,
  children,
}: FormFieldProps) {
  const { t } = useTranslation();
  const auto = useId();
  const childProps = isValidElement(children) ? (children.props as Record<string, unknown>) : {};
  const id = (childProps.id as string | undefined) ?? auto;
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const errorMessage = error ? fieldErrorText(name ?? '', error) : undefined;
  const describedBy =
    [errorMessage && errorId, hint && hintId].filter(Boolean).join(' ') || undefined;

  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        id,
        'aria-invalid': errorMessage ? true : undefined,
        'aria-describedby': describedBy,
        ...(errorMessage ? { invalid: true } : {}),
      })
    : children;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-ink text-[13px] font-medium">
          {label}
          {optional && (
            <span className="text-faint ml-1.5 font-normal">{t('common:optional')}</span>
          )}
        </label>
        {labelAction}
      </div>
      {control}
      {errorMessage ? (
        <p id={errorId} role="alert" className="text-danger-ink text-[13px] leading-4">
          {errorMessage}
        </p>
      ) : (
        hint && (
          <p id={hintId} className="text-muted text-[13px] leading-4">
            {hint}
          </p>
        )
      )}
    </div>
  );
}
