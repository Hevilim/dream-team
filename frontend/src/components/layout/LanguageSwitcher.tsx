import { Check, Languages } from 'lucide-react';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { usersApi } from '@/api/users';
import type { Lang } from '@/api/types';
import {
  DropdownMenu,
  DropdownMenuCheckItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { Tooltip } from '@/components/ui/Tooltip';
import { changeLanguage, currentLanguage } from '@/i18n';
import { LANGUAGES, languageInfo } from '@/i18n/languages';
import { cn } from '@/lib/cn';
import { useAuthStore } from '@/stores/auth';

/**
 * Current language + setter. Switching is instant and persisted locally; for a logged-in
 * user the choice is also saved to the profile (AC-03 / AC-18).
 */
export function useLanguage(): { language: Lang; setLanguage: (lang: Lang) => Promise<void> } {
  const { i18n, t } = useTranslation();
  const setLanguage = useCallback(
    async (lang: Lang) => {
      if (lang === currentLanguage()) return;
      await changeLanguage(lang);
      const { accessToken, user } = useAuthStore.getState();
      if (accessToken && user && user.language !== lang) {
        // Optimistic: keep the store in sync so the detector does not switch back.
        useAuthStore.getState().setUser({ ...user, language: lang });
        try {
          const saved = await usersApi.updateMe({ language: lang });
          useAuthStore.getState().setUser(saved);
        } catch {
          toast.warning(t('common:language.saveFailed'));
        }
      }
    },
    [t],
  );
  return { language: languageInfo(i18n.language).code, setLanguage };
}

export interface LanguageSwitcherProps {
  /** `compact` = icon + short code (top bars), `full` = language name (settings, footers). */
  variant?: 'compact' | 'full';
  /** Styling for dark backgrounds (landing hero). */
  onDark?: boolean;
  align?: 'start' | 'end';
  className?: string;
}

export function LanguageSwitcher({
  variant = 'compact',
  onDark,
  align = 'end',
  className,
}: LanguageSwitcherProps) {
  const { t } = useTranslation();
  const { language, setLanguage } = useLanguage();
  const current = languageInfo(language);
  return (
    <DropdownMenu>
      <Tooltip content={t('common:language.change')}>
        <DropdownMenuTrigger
          // The accessible name has to contain the visible text ("EN"): WCAG 2.5.3.
          aria-label={`${t('common:language.change')}: ${current.label}${variant === 'full' ? '' : ` (${current.short})`}`}
          className={cn(
            'touch-target inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium transition-colors duration-150',
            onDark
              ? 'text-white/80 hover:bg-white/10 hover:text-white'
              : 'text-muted hover:bg-hover hover:text-ink',
            className,
          )}
        >
          <Languages className="size-[18px]" />
          <span>{variant === 'full' ? current.label : current.short}</span>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent align={align} className="min-w-40">
        {LANGUAGES.map((l) => (
          <DropdownMenuCheckItem
            key={l.code}
            checked={l.code === language}
            lang={l.code}
            onSelect={() => void setLanguage(l.code)}
          >
            {l.label}
          </DropdownMenuCheckItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Inline row of language buttons (landing "try it now", settings). */
export function LanguageButtons({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { language, setLanguage } = useLanguage();
  return (
    <div
      role="radiogroup"
      aria-label={t('common:language.label')}
      className={cn('flex flex-wrap gap-2', className)}
    >
      {LANGUAGES.map((l) => {
        const active = l.code === language;
        return (
          <button
            key={l.code}
            type="button"
            role="radio"
            aria-checked={active}
            lang={l.code}
            onClick={() => void setLanguage(l.code)}
            className={cn(
              'inline-flex h-11 items-center gap-2 rounded-lg border px-4 text-sm font-medium transition-colors duration-150',
              active
                ? 'border-brand bg-brand-soft text-brand-ink'
                : 'border-line-strong bg-surface text-ink hover:bg-subtle',
            )}
          >
            {active && <Check className="size-4" />}
            {l.label}
          </button>
        );
      })}
    </div>
  );
}
