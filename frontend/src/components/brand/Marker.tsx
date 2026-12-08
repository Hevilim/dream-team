import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * The highlighter stroke behind a key word or phrase (see `marker` in styles/index.css).
 * Brand detail, used sparingly: one phrase per heading, never in body text or controls.
 * In translations use it through <Trans components={{ hl: <Marker /> }} />.
 */
export function Marker({ children, className }: { children?: ReactNode; className?: string }) {
  return <span className={cn('marker', className)}>{children}</span>;
}
