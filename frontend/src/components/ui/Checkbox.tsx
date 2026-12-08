import * as RC from '@radix-ui/react-checkbox';
import { Check, Minus } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface CheckboxProps {
  checked: boolean | 'indeterminate';
  onCheckedChange: (checked: boolean) => void;
  label?: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
}

export function Checkbox({
  checked,
  onCheckedChange,
  label,
  description,
  disabled,
  id,
  className,
  ...aria
}: CheckboxProps) {
  const auto = useId();
  const boxId = id ?? auto;
  const box = (
    <RC.Root
      id={boxId}
      checked={checked}
      onCheckedChange={(v) => onCheckedChange(v === true)}
      disabled={disabled}
      aria-label={aria['aria-label']}
      className={cn(
        'border-line-strong bg-surface flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border shadow-xs transition-colors duration-150',
        'hover:border-faint data-[state=checked]:border-brand data-[state=checked]:bg-brand data-[state=indeterminate]:border-brand data-[state=indeterminate]:bg-brand',
        'disabled:opacity-50',
        !label && className,
      )}
    >
      <RC.Indicator className="text-on-brand">
        {checked === 'indeterminate' ? (
          <Minus className="size-3.5" strokeWidth={3} />
        ) : (
          <Check className="size-3.5" strokeWidth={3} />
        )}
      </RC.Indicator>
    </RC.Root>
  );
  if (!label) return box;
  return (
    <div
      className={cn(
        'flex min-h-6 items-start gap-2.5 pointer-coarse:min-h-11 pointer-coarse:items-center',
        className,
      )}
    >
      <span className="flex h-5 items-center">{box}</span>
      <label htmlFor={boxId} className={cn('text-ink text-sm leading-5', disabled && 'opacity-60')}>
        {label}
        {description && <span className="text-muted block text-[13px]">{description}</span>}
      </label>
    </div>
  );
}
