import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { isMac } from '@/lib/hooks';

/** Keyboard key hint. `<Kbd>mod</Kbd>` renders ⌘ on macOS and Ctrl elsewhere. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  const content = children === 'mod' ? (isMac ? '⌘' : 'Ctrl') : children;
  return (
    <kbd
      className={cn(
        'border-line bg-subtle text-2xs text-muted inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border px-1 font-sans font-medium',
        className,
      )}
    >
      {content}
    </kbd>
  );
}
