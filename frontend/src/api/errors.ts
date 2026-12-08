import type { FieldPath, FieldValues, UseFormSetError } from 'react-hook-form';
import { toast } from 'sonner';
import i18n from '@/i18n';
import { isApiError } from './client';

/**
 * Localised, user-safe text for any thrown value (AC-44: never show raw technical details).
 * Looks up `errors:codes.<code>`; unknown codes fall back to a generic message.
 */
export function errorText(err: unknown): string {
  if (isApiError(err)) {
    const key = `errors:codes.${err.code}`;
    if (i18n.exists(key)) return i18n.t(key);
    if (err.status >= 500) return i18n.t('errors:codes.internal_error');
    return i18n.t('errors:codes.unknown');
  }
  return i18n.t('errors:codes.unknown');
}

/**
 * Localised text for a field code. A field-specific wording wins over the generic one:
 * `errors:fieldSpecific.password.too_short` → `errors:fields.too_short` → `errors:fields.invalid_value`.
 */
export function fieldErrorText(field: string, code: string | undefined): string | undefined {
  if (!code) return undefined;
  const specific = `errors:fieldSpecific.${field}.${code}`;
  if (i18n.exists(specific)) return i18n.t(specific);
  const generic = `errors:fields.${code}`;
  if (i18n.exists(generic)) return i18n.t(generic);
  // Already human text (e.g. produced by a custom validator) — show as is.
  if (/\s/.test(code)) return code;
  return i18n.t('errors:fields.invalid_value');
}

/** Top-level codes that really belong to one form field. */
const CODE_TO_FIELD: Record<string, string> = {
  email_taken: 'email',
  username_taken: 'username',
};

/**
 * Put server-side validation errors onto a react-hook-form form.
 * Returns `true` when at least one field error was set (so the caller can skip the toast).
 *
 *   onError: (err) => { if (!applyFieldErrors(err, form.setError)) toastError(err); }
 *
 * `rename` maps API field names to form field names, e.g. `{ new_password: 'password' }`.
 */
export function applyFieldErrors<T extends FieldValues>(
  err: unknown,
  setError: UseFormSetError<T>,
  options: { rename?: Record<string, string>; known?: readonly string[] } = {},
): boolean {
  if (!isApiError(err)) return false;
  const fields: Record<string, string> = { ...err.fields };
  const implied = CODE_TO_FIELD[err.code];
  if (implied && !fields[implied]) fields[implied] = err.code;

  let applied = false;
  let first = true;
  for (const [apiField, code] of Object.entries(fields)) {
    const name = options.rename?.[apiField] ?? apiField;
    if (options.known && !options.known.includes(name)) continue;
    setError(name as FieldPath<T>, { type: 'server', message: code }, { shouldFocus: first });
    first = false;
    applied = true;
  }
  return applied;
}

/** Error toast with the localised message. */
export function toastError(err: unknown): void {
  if (isApiError(err) && err.code === 'aborted') return;
  toast.error(errorText(err));
}

/** For a form-level alert: text only when the error could not be attached to fields. */
export function formErrorText(err: unknown): string | null {
  if (!err) return null;
  if (isApiError(err) && err.code === 'validation_error' && Object.keys(err.fields).length > 0)
    return null;
  return errorText(err);
}
