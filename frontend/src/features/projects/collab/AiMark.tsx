import { Sparkles } from 'lucide-react';
import { cn } from '@/lib/cn';

/** The brand's "AI" signifier: a star-yellow sparkle tile. Use it wherever content is AI-made. */
export function AiMark({
  size = 'md',
  className,
}: {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'bg-accent-soft text-accent-ink inline-flex shrink-0 items-center justify-center',
        size === 'sm' && 'size-5 rounded-md [&>svg]:size-3',
        size === 'md' && 'size-7 rounded-lg [&>svg]:size-4',
        size === 'lg' && 'size-10 rounded-xl [&>svg]:size-5',
        className,
      )}
    >
      <Sparkles />
    </span>
  );
}
