import * as RD from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { useFocusReturn } from '@/lib/focusReturn';

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** `right` = side drawer (task details…), `bottom` = mobile sheet, `left` = navigation. */
  side?: 'right' | 'bottom' | 'left';
  /** Width of side drawers. */
  size?: 'md' | 'lg';
  /** Visually hide the header (the title stays for screen readers). */
  hideHeader?: boolean;
  className?: string;
}

const sides = {
  right: 'animate-slide-in-right inset-y-0 right-0 h-full w-full border-l',
  left: 'animate-slide-in-left inset-y-0 left-0 h-full w-[86vw] max-w-xs border-r',
  bottom: 'animate-slide-up inset-x-0 bottom-0 max-h-[88dvh] w-full rounded-t-2xl border-t',
};

/** Drawer / bottom sheet built on Radix Dialog (focus trap, Esc, overlay). */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  side = 'right',
  size = 'md',
  hideHeader,
  className,
}: SheetProps) {
  const { t } = useTranslation();
  const focusReturn = useFocusReturn(open);
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="animate-fade-in bg-overlay fixed inset-0 z-50" />
        <RD.Content
          onOpenAutoFocus={focusReturn.onOpen}
          onCloseAutoFocus={focusReturn.onClose}
          className={cn(
            'border-line bg-surface fixed z-50 flex flex-col shadow-lg outline-none',
            sides[side],
            side === 'right' && (size === 'lg' ? 'sm:max-w-2xl' : 'sm:max-w-md'),
            className,
          )}
        >
          {side === 'bottom' && (
            <div
              aria-hidden
              className="bg-line-strong mx-auto mt-2 h-1 w-9 shrink-0 rounded-full"
            />
          )}
          <div className={cn('flex items-start gap-3 px-5 pt-4 pb-3', hideHeader && 'sr-only')}>
            <div className="min-w-0 flex-1">
              <RD.Title className="font-display text-ink text-[15px] leading-6 font-semibold">
                {title}
              </RD.Title>
              <RD.Description
                className={cn('text-muted mt-0.5 text-sm', !description && 'sr-only')}
              >
                {description ?? title}
              </RD.Description>
            </div>
            <RD.Close
              aria-label={t('common:close')}
              className="touch-target text-faint hover:bg-hover hover:text-ink -mr-2 flex size-8 shrink-0 items-center justify-center rounded-md transition-colors"
            >
              <X className="size-4" />
            </RD.Close>
          </div>
          <div
            className={cn(
              'min-h-0 flex-1 overflow-y-auto px-5 pb-5',
              side === 'bottom' && !footer && 'safe-bottom',
            )}
          >
            {children}
          </div>
          {footer && (
            <div className="border-line flex flex-col-reverse gap-2 border-t px-5 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
              {footer}
            </div>
          )}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
