import { X } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { Label } from '@/api/types';
import { cn } from '@/lib/cn';
import { projectColor } from '@/lib/projectColor';

/**
 * Label colours offered by the "Manage labels" dialog: the status solids of the design tokens
 * plus the project palette. No violet / indigo (the identity does not use them).
 */
export const LABEL_COLORS = [
  '#8d897d', // neutral
  '#2f6fde', // blue
  '#0e9aa7', // teal
  '#1f9d57', // green
  '#6f8f17', // olive
  '#b8860b', // ochre
  '#d9730f', // orange
  '#d4372a', // red
  '#d6457e', // rose
  '#8a5a3c', // brown
] as const;

/** Any stored hex → the colour we show (violet / purple / indigo hues fall back to the palette). */
export function labelColor(hex: string | null | undefined): string {
  const c = projectColor(hex);
  const m = /^#?([0-9a-f]{6})$/i.exec(c);
  if (!m?.[1]) return c;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 0.15) return c;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  // 235..300° is indigo / violet / purple: show it as blue (cooler) or rose (warmer).
  if (h >= 235 && h < 268) return '#2f6fde';
  if (h >= 268 && h <= 300) return '#d6457e';
  return c;
}

/** Tinted chip colours that stay readable in both themes (text stays ink). */
export function labelStyle(hex: string): CSSProperties {
  const c = labelColor(hex);
  return {
    backgroundColor: `color-mix(in srgb, ${c} 16%, transparent)`,
    borderColor: `color-mix(in srgb, ${c} 38%, transparent)`,
  };
}

export function LabelDot({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('size-2 shrink-0 rounded-full', className)}
      style={{ backgroundColor: labelColor(color) }}
    />
  );
}

export function LabelChip({
  label,
  size = 'md',
  onRemove,
  removeLabel,
  className,
}: {
  label: Pick<Label, 'name' | 'color'>;
  size?: 'sm' | 'md';
  onRemove?: () => void;
  removeLabel?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'text-ink inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border font-medium',
        size === 'sm' ? 'text-2xs h-5 px-1.5' : 'h-6 px-2 text-xs',
        onRemove && 'pr-0.5',
        className,
      )}
      style={labelStyle(label.color)}
    >
      <LabelDot color={label.color} className={size === 'sm' ? 'size-1.5' : undefined} />
      <span className="min-w-0 truncate">{label.name}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel}
          className="hover:bg-hover text-muted hover:text-ink flex size-5 shrink-0 items-center justify-center rounded-full"
        >
          <X aria-hidden className="size-3" />
        </button>
      )}
    </span>
  );
}
