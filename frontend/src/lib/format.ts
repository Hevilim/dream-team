import {
  differenceInCalendarDays,
  format as formatFn,
  formatDistanceToNowStrict,
  isToday,
  isTomorrow,
  isYesterday,
  parseISO,
} from 'date-fns';
import { useTranslation } from 'react-i18next';
import i18n from '@/i18n';
import { languageInfo } from '@/i18n/languages';

/**
 * Locale-aware formatting. All functions read the current interface language, so call
 * them during render (components re-render on language change through `useTranslation`)
 * or use the `useFormat()` hook, which subscribes for you.
 */

type DateInput = string | number | Date | null | undefined;

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const d = typeof value === 'string' ? parseISO(value) : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

const info = () => languageInfo(i18n.language);

/** `9 Dec 2026` / `9 дек. 2026 г.` / `9 жел. 2026 ж.` */
export function formatDate(value: DateInput, pattern = 'PP'): string {
  const d = toDate(value);
  return d ? formatFn(d, pattern, { locale: info().dateLocale }) : '';
}

/** `9 Dec` — without the year, for compact lists. */
export function formatDayMonth(value: DateInput): string {
  const d = toDate(value);
  return d ? formatFn(d, 'd MMM', { locale: info().dateLocale }) : '';
}

/** `9 Dec 2026, 15:40` */
export function formatDateTime(value: DateInput): string {
  const d = toDate(value);
  return d ? formatFn(d, 'PP, HH:mm', { locale: info().dateLocale }) : '';
}

/** `15:40` */
export function formatTime(value: DateInput): string {
  const d = toDate(value);
  return d ? formatFn(d, 'HH:mm') : '';
}

/** `5 minutes ago` / `5 минут назад` / `5 минут бұрын`. */
export function formatRelative(value: DateInput): string {
  const d = toDate(value);
  if (!d) return '';
  if (Math.abs(Date.now() - d.getTime()) < 45_000) return i18n.t('common:time.justNow');
  return formatDistanceToNowStrict(d, { addSuffix: true, locale: info().dateLocale });
}

/** Deadline-style label: Today / Tomorrow / Yesterday, otherwise a short date. */
export function formatDay(value: DateInput): string {
  const d = toDate(value);
  if (!d) return '';
  if (isToday(d)) return i18n.t('common:time.today');
  if (isTomorrow(d)) return i18n.t('common:time.tomorrow');
  if (isYesterday(d)) return i18n.t('common:time.yesterday');
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return formatFn(d, sameYear ? 'd MMM' : 'd MMM yyyy', { locale: info().dateLocale });
}

/** Whole calendar days from today until `value` (negative = in the past). */
export function daysUntil(value: DateInput): number | null {
  const d = toDate(value);
  return d ? differenceInCalendarDays(d, new Date()) : null;
}

/** True when a `YYYY-MM-DD` deadline is before today. */
export function isOverdue(deadline: string | null | undefined): boolean {
  const days = daysUntil(deadline);
  return days !== null && days < 0;
}

/** `Date` → `YYYY-MM-DD` in local time (for API date fields and <input type="date">). */
export function toISODate(date: Date): string {
  return formatFn(date, 'yyyy-MM-dd');
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(info().intl, options).format(value);
}

/** `42%` (value is 0..100). */
export function formatPercent(value: number): string {
  return new Intl.NumberFormat(info().intl, { style: 'percent', maximumFractionDigits: 0 }).format(
    value / 100,
  );
}

export function formatCurrencyUsd(value: number): string {
  return new Intl.NumberFormat(info().intl, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(value);
}

/** `1.4 MB` / `1,4 МБ` */
export function formatBytes(bytes: number): string {
  const units = ['b', 'kb', 'mb', 'gb'] as const;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const num = formatNumber(value, { maximumFractionDigits: unit === 0 || value >= 100 ? 0 : 1 });
  return `${num} ${i18n.t(`common:units.${units[unit]}`)}`;
}

const formatters = {
  date: formatDate,
  dayMonth: formatDayMonth,
  dateTime: formatDateTime,
  time: formatTime,
  relative: formatRelative,
  day: formatDay,
  number: formatNumber,
  percent: formatPercent,
  bytes: formatBytes,
  usd: formatCurrencyUsd,
};

/** Formatting helpers bound to the current language; re-renders the caller on language change. */
export function useFormat(): typeof formatters {
  useTranslation();
  return formatters;
}
