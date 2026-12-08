import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { PROJECT_COLORS } from '../lib';

export interface ColorPickerProps {
  value: string;
  onChange: (color: string) => void;
  id?: string;
  'aria-describedby'?: string;
}

/** Swatch radio group for the project colour. Arrow keys move, like native radios. */
export function ColorPicker({ value, onChange, id, ...aria }: ColorPickerProps) {
  const { t } = useTranslation();
  // A colour set elsewhere (API, older palette) is still shown as selected.
  const colors: readonly string[] = PROJECT_COLORS.includes(
    value as (typeof PROJECT_COLORS)[number],
  )
    ? PROJECT_COLORS
    : [value, ...PROJECT_COLORS];

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const dir =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0;
    if (!dir) return;
    e.preventDefault();
    const index = colors.indexOf(value);
    const next = colors[(index + dir + colors.length) % colors.length];
    if (!next) return;
    onChange(next);
    const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('button');
    buttons[colors.indexOf(next)]?.focus();
  };

  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={t('projects:form.color')}
      aria-describedby={aria['aria-describedby']}
      onKeyDown={onKeyDown}
      className="flex flex-wrap gap-2"
    >
      {colors.map((color, i) => {
        const selected = color === value;
        return (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={t('projects:form.colorOption', { n: i + 1 })}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(color)}
            className={cn(
              'ring-offset-surface flex size-8 items-center justify-center rounded-full text-white transition-transform duration-150 pointer-coarse:size-10',
              selected ? 'ring-ink/70 ring-2 ring-offset-2' : 'hover:scale-110',
            )}
            style={{ backgroundColor: color }}
          >
            {selected && <Check aria-hidden className="size-4" strokeWidth={3} />}
          </button>
        );
      })}
    </div>
  );
}
