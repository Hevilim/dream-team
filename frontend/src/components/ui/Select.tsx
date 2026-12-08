import * as RS from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { controlClass } from './Input';

export interface SelectOption<T extends string = string> {
  value: T;
  label: ReactNode;
  /** Plain text used for the trigger when `label` is a rich node. */
  icon?: ReactNode;
  disabled?: boolean;
}

export interface SelectProps<T extends string = string> {
  value: T | undefined;
  onValueChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  name?: string;
  className?: string;
  size?: 'sm' | 'md';
  'aria-label'?: string;
  'aria-describedby'?: string;
}

/**
 * Accessible listbox (Radix Select). Options are `{ value, label }`; values must be
 * non-empty strings — model "no value" as `undefined` + `placeholder`, or add an explicit
 * option such as `{ value: 'all', label: t('common:all') }`.
 */
export function Select<T extends string = string>({
  value,
  onValueChange,
  options,
  placeholder,
  disabled,
  invalid,
  id,
  name,
  className,
  size = 'md',
  ...aria
}: SelectProps<T>) {
  return (
    <RS.Root
      value={value ?? ''}
      onValueChange={(v) => onValueChange(v as T)}
      disabled={disabled}
      name={name}
    >
      <RS.Trigger
        id={id}
        aria-invalid={invalid || undefined}
        aria-label={aria['aria-label']}
        aria-describedby={aria['aria-describedby']}
        className={cn(
          controlClass,
          'data-placeholder:text-faint inline-flex items-center justify-between gap-2 px-3 text-left',
          size === 'sm' ? 'h-8 text-[13px] pointer-coarse:h-11' : 'h-9 pointer-coarse:h-11',
          className,
        )}
      >
        <span className="min-w-0 truncate">
          <RS.Value placeholder={placeholder} />
        </span>
        <RS.Icon>
          <ChevronDown className="text-faint size-4" />
        </RS.Icon>
      </RS.Trigger>
      <RS.Portal>
        <RS.Content
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          className="animate-pop-in border-line bg-surface z-[60] max-h-[min(var(--radix-select-content-available-height),20rem)] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-lg border shadow-lg"
        >
          <RS.Viewport className="p-1">
            {options.map((opt) => (
              <RS.Item
                key={opt.value}
                value={opt.value}
                disabled={opt.disabled}
                className="text-ink data-highlighted:bg-hover relative flex min-h-8 cursor-pointer items-center gap-2 rounded-md py-1.5 pr-8 pl-2 text-sm outline-none select-none data-disabled:opacity-50 pointer-coarse:min-h-11"
              >
                {opt.icon && (
                  <span className="inline-flex shrink-0 [&>svg]:size-4">{opt.icon}</span>
                )}
                <RS.ItemText>{opt.label}</RS.ItemText>
                <RS.ItemIndicator className="absolute right-2 inline-flex">
                  <Check className="text-brand-ink size-4" />
                </RS.ItemIndicator>
              </RS.Item>
            ))}
          </RS.Viewport>
        </RS.Content>
      </RS.Portal>
    </RS.Root>
  );
}
