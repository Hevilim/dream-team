import * as RT from '@radix-ui/react-tooltip';
import type { ReactNode } from 'react';

export const TooltipProvider = RT.Provider;

export interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  /** Optional keyboard hint rendered after the text. */
  shortcut?: ReactNode;
  disabled?: boolean;
}

/** Hover/focus hint. The trigger must be a focusable element (button, link). */
export function Tooltip({
  content,
  children,
  side = 'top',
  align,
  shortcut,
  disabled,
}: TooltipProps) {
  if (disabled || !content) return <>{children}</>;
  return (
    <RT.Root>
      <RT.Trigger asChild>{children}</RT.Trigger>
      <RT.Portal>
        <RT.Content
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          className="animate-fade-in bg-ink text-canvas z-[70] flex max-w-64 items-center gap-2 rounded-md px-2 py-1 text-xs font-medium shadow-md select-none"
        >
          {content}
          {shortcut && <span className="opacity-70">{shortcut}</span>}
        </RT.Content>
      </RT.Portal>
    </RT.Root>
  );
}
