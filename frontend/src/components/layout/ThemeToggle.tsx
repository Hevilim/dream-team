import { Monitor, Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  DropdownMenu,
  DropdownMenuCheckItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { useUiStore, type ThemePreference } from '@/stores/ui';

const ICONS = { light: Sun, dark: Moon, system: Monitor } as const;
export const THEME_OPTIONS: readonly ThemePreference[] = ['light', 'dark', 'system'];

/** Light / dark / system menu. The choice is persisted in localStorage. */
export function ThemeToggle({ onDark, className }: { onDark?: boolean; className?: string }) {
  const { t } = useTranslation();
  const theme = useUiStore((s) => s.theme);
  const resolved = useUiStore((s) => s.resolvedTheme);
  const setTheme = useUiStore((s) => s.setTheme);
  const Icon = resolved === 'dark' ? Moon : Sun;
  return (
    <DropdownMenu>
      <Tooltip content={t('common:theme.toggle')}>
        <DropdownMenuTrigger
          aria-label={t('common:theme.toggle')}
          className={cn(
            'touch-target inline-flex size-9 shrink-0 items-center justify-center rounded-md transition-colors duration-150',
            onDark
              ? 'text-white/80 hover:bg-white/10 hover:text-white'
              : 'text-muted hover:bg-hover hover:text-ink',
            className,
          )}
        >
          <Icon className="size-[18px]" />
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent align="end" className="min-w-40">
        {THEME_OPTIONS.map((option) => {
          const OptionIcon = ICONS[option];
          return (
            <DropdownMenuCheckItem
              key={option}
              checked={theme === option}
              icon={<OptionIcon />}
              onSelect={() => setTheme(option)}
            >
              {t(`common:theme.${option}`)}
            </DropdownMenuCheckItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
