import { Eye, EyeOff } from 'lucide-react';
import { forwardRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

/** Shared look for text-like controls (Input, Textarea, Select trigger, DatePicker). */
export const controlClass =
  'w-full rounded-md border border-line-strong bg-surface text-sm text-ink shadow-xs placeholder:text-faint ' +
  'transition-[border-color,box-shadow] duration-150 ' +
  'hover:border-faint/70 focus:border-brand focus:outline-none focus:ring-3 focus:ring-halo ' +
  'disabled:cursor-not-allowed disabled:bg-subtle disabled:opacity-70 ' +
  'aria-invalid:border-danger-solid aria-invalid:focus:ring-danger-solid/20';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** Icon or text inside the field, before the value. */
  leading?: ReactNode;
  /** Element inside the field, after the value. */
  trailing?: ReactNode;
  size?: 'md' | 'lg';
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, leading, trailing, size = 'md', invalid, ...rest },
  ref,
) {
  const height = size === 'lg' ? 'h-11' : 'h-9 pointer-coarse:h-11';
  const field = (
    <input
      ref={ref}
      aria-invalid={invalid || rest['aria-invalid'] || undefined}
      className={cn(
        controlClass,
        height,
        'px-3',
        leading && 'pl-9',
        trailing && 'pr-10 pointer-coarse:pr-11',
        !leading && !trailing && className,
      )}
      {...rest}
    />
  );
  if (!leading && !trailing) return field;
  return (
    <div className={cn('relative', className)}>
      {leading && (
        <span className="text-faint pointer-events-none absolute inset-y-0 left-0 flex w-9 items-center justify-center [&>svg]:size-4">
          {leading}
        </span>
      )}
      {field}
      {trailing && (
        <span className="absolute inset-y-0 right-0 flex items-center pr-1">{trailing}</span>
      )}
    </div>
  );
});

/** Password field with a show/hide toggle. */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputProps, 'type' | 'trailing'>>(
  function PasswordInput(props, ref) {
    const { t } = useTranslation();
    const [visible, setVisible] = useState(false);
    return (
      <Input
        ref={ref}
        type={visible ? 'text' : 'password'}
        trailing={
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? t('common:hidePassword') : t('common:showPassword')}
            aria-pressed={visible}
            className="text-faint hover:text-ink flex size-8 items-center justify-center rounded-sm pointer-coarse:size-10"
          >
            {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        }
        {...props}
      />
    );
  },
);
