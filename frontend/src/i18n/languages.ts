import type { Locale } from 'date-fns';
import { enUS, kk, ru } from 'date-fns/locale';
import type { Lang } from '@/api/types';

/**
 * Registry of interface languages. To add a fourth language see README.md →
 * "Adding a language": add an entry here, copy `locales/en` and translate it.
 */
export interface LanguageInfo {
  code: Lang;
  /** Name in the language itself — shown in the switcher. */
  label: string;
  /** Short label for compact switchers. */
  short: string;
  /** BCP-47 tag for Intl (numbers, plural rules). */
  intl: string;
  dateLocale: Locale;
}

export const LANGUAGES: readonly LanguageInfo[] = [
  { code: 'en', label: 'English', short: 'EN', intl: 'en-GB', dateLocale: enUS },
  { code: 'ru', label: 'Русский', short: 'RU', intl: 'ru-RU', dateLocale: ru },
  { code: 'kk', label: 'Қазақша', short: 'ҚАЗ', intl: 'kk-KZ', dateLocale: kk },
];

export const DEFAULT_LANGUAGE: Lang = 'en';
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code);

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (LANGUAGE_CODES as string[]).includes(value);
}

export function languageInfo(code: string | undefined): LanguageInfo {
  return LANGUAGES.find((l) => l.code === code) ?? (LANGUAGES[0] as LanguageInfo);
}
