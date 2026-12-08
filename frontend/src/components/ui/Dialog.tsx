import * as RD from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { useFocusReturn } from '@/lib/focusReturn';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Sticky action row (usually Cancel + primary button). */
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Hide the × button (the dialog still closes with Esc / overlay click). */
  hideClose?: boolean;
  /** Keep the dialog open on overlay click / Esc (e.g. while a form is dirty or saving). */
  dismissible?: boolean;
  className?: string;
}

const widths = { sm: 'sm:max-w-sm', md: 'sm:max-w-md', lg: 'sm:max-w-xl', xl: 'sm:max-w-3xl' };

/**
 * Modal dialog. On phones it is a bottom sheet (full width, slides up); from `sm` up a
 * centred panel. Focus is trapped and restored, Esc closes (Radix Dialog).
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = 'md',
  hideClose,
  dismissible = true,
  className,
}: DialogProps) {
  const { t } = useTranslation();
  const focusReturn = useFocusReturn(open);
  const block = (e: Event) => {
    if (!dismissible) e.preventDefault();
  };
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="animate-fade-in bg-overlay fixed inset-0 z-50" />
        <RD.Content
          onPointerDownOutside={block}
          onEscapeKeyDown={block}
          onOpenAutoFocus={focusReturn.onOpen}
          onCloseAutoFocus={focusReturn.onClose}
          aria-describedby={description ? undefined : undefined}
          className={cn(
            'border-line bg-surface fixed z-50 flex max-h-[92dvh] w-full flex-col border shadow-lg outline-none',
            'animate-slide-up inset-x-0 bottom-0 rounded-t-2xl',
            'sm:animate-pop-in sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-h-[min(86dvh,720px)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl',
            widths[size],
            className,
          )}
        >
          <div className="flex items-start gap-3 px-5 pt-5 pb-1">
            <div className="min-w-0 flex-1">
              <RD.Title className="font-display text-ink text-[15px] leading-6 font-semibold">
                {title}
              </RD.Title>
              {description ? (
                <RD.Description className="text-muted mt-1 text-sm">{description}</RD.Description>
              ) : (
                <RD.Description className="sr-only">{title}</RD.Description>
              )}
            </div>
            {!hideClose && (
              <RD.Close
                aria-label={t('common:close')}
                className="touch-target text-faint hover:bg-hover hover:text-ink -mt-1 -mr-2 flex size-8 shrink-0 items-center justify-center rounded-md transition-colors"
              >
                <X className="size-4" />
              </RD.Close>
            )}
          </div>
          {children !== undefined && (
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          )}
          {footer && (
            <div className="border-line flex flex-col-reverse gap-2 border-t px-5 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end [&>*]:max-sm:w-full">
              {footer}
            </div>
          )}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}

/** Use inside dialog content to render a button that closes the dialog. */
export const DialogClose = RD.Close;
