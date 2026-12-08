import * as RP from '@radix-ui/react-popover';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/cn';

export const Popover = RP.Root;
export const PopoverTrigger = RP.Trigger;
export const PopoverClose = RP.Close;
export const PopoverAnchor = RP.Anchor;

export function PopoverContent({
  className,
  sideOffset = 6,
  align = 'end',
  ...rest
}: ComponentPropsWithoutRef<typeof RP.Content>) {
  return (
    <RP.Portal>
      <RP.Content
        sideOffset={sideOffset}
        align={align}
        collisionPadding={8}
        className={cn(
          'animate-pop-in border-line bg-surface z-[60] max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-16px)] overflow-hidden rounded-xl border shadow-lg outline-none',
          className,
        )}
        {...rest}
      />
    </RP.Portal>
  );
}
