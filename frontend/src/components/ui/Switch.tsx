import * as RSw from '@radix-ui/react-switch';
import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
  disabled,
  id,
  className,
  ...aria
}: SwitchProps) {
  const auto = useId();
  const switchId = id ?? auto;
  const control = (
    <RSw.Root
      id={switchId}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      aria-label={aria['aria-label']}
      className={cn(
        'bg-line-strong relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150',
        'data-[state=checked]:bg-brand disabled:opacity-50',
        !label && className,
      )}
    >
      <RSw.Thumb className="block size-4 translate-x-0.5 data-[state=checked]:bg-on-brand rounded-full bg-white shadow-sm transition-transform duration-150 data-[state=checked]:translate-x-[18px]" />
    </RSw.Root>
  );
  if (!label) return control;
  return (
    <div
      className={cn(
        'flex min-h-6 items-start justify-between gap-4 pointer-coarse:min-h-11 pointer-coarse:items-center',
        className,
      )}
    >
      <label
        htmlFor={switchId}
        className={cn('text-ink text-sm leading-5', disabled && 'opacity-60')}
      >
        {label}
        {description && <span className="text-muted block text-[13px]">{description}</span>}
      </label>
      {control}
    </div>
  );
}
