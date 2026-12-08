import type { TFunction } from 'i18next';
import { errorText, isApiError } from '@/api';

/** Codes whose generic wording talks about teams — the members tab has more precise texts. */
const OWN_CODES = new Set(['already_member', 'already_assigned', 'last_manager', 'demo_restricted']);

/** Localised error text for member / team actions on a project. */
export function memberErrorText(err: unknown, t: TFunction): string {
  if (isApiError(err) && OWN_CODES.has(err.code)) return t(`members:errors.${err.code}`);
  return errorText(err);
}
