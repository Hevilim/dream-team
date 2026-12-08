import { forwardRef, type InputHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { controlClass } from './Input';

export interface DatePickerProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'onChange' | 'min' | 'max'
> {
  /** `YYYY-MM-DD` or empty string. */
  value?: string;
  onChange?: (value: string) => void;
  min?: string;
  max?: string;
  invalid?: boolean;
}

/**
 * Native date input with kit styling: the OS picker is the most usable one on phones
 * and is keyboard accessible. Value is the API date format (`YYYY-MM-DD`).
 * With react-hook-form use `<Controller>` or `register()` on a plain `<Input type="date">`.
 */
export const DatePicker = forwardRef<HTMLInputElement, DatePickerProps>(function DatePicker(
  { className, value, onChange, invalid, ...rest },
  ref,
) {
  return (
    <input
      ref={ref}
      type="date"
      value={value ?? ''}
      onChange={(e) => onChange?.(e.target.value)}
      aria-invalid={invalid || undefined}
      className={cn(
        controlClass,
        'tabular h-9 px-3 pointer-coarse:h-11 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-60 dark:[&::-webkit-calendar-picker-indicator]:invert',
        !value && 'text-faint',
        className,
      )}
      {...rest}
    />
  );
});
