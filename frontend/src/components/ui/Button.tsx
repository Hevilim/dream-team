import { Slot, Slottable } from '@radix-ui/react-slot';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger' | 'link';
export type ButtonSize = 'sm' | 'md' | 'lg';

const base =
  'relative inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap select-none ' +
  'transition-[background-color,border-color,color,box-shadow,transform] duration-150 ' +
  'active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50';

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-brand text-on-brand shadow-xs hover:bg-brand-hover',
  secondary:
    'border border-line-strong bg-surface text-ink shadow-xs hover:bg-subtle hover:border-line-strong',
  soft: 'bg-brand-soft text-brand-ink hover:bg-brand-soft/70',
  ghost: 'text-muted hover:bg-hover hover:text-ink',
  danger: 'bg-danger-solid text-white shadow-xs hover:bg-danger-hover',
  link: 'h-auto! min-h-0! rounded-sm px-0! text-brand-ink underline-offset-4 hover:underline active:scale-100',
};

const sizes: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[13px] touch-target',
  md: 'h-9 px-3.5 text-sm touch-target',
  lg: 'h-11 px-5 text-[15px]',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner and disables the button. */
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  fullWidth?: boolean;
  /** Render the child element (e.g. a router `<Link>`) with button styles. */
  asChild?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    loading = false,
    leftIcon,
    rightIcon,
    fullWidth,
    asChild,
    className,
    children,
    disabled,
    type,
    ...rest
  },
  ref,
) {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      ref={ref}
      type={asChild ? undefined : (type ?? 'button')}
      disabled={asChild ? undefined : disabled || loading}
      aria-disabled={asChild && (disabled || loading) ? true : undefined}
      aria-busy={loading || undefined}
      className={cn(base, variants[variant], sizes[size], fullWidth && 'w-full', className)}
      {...rest}
    >
      {loading ? (
        <Spinner size={size === 'lg' ? 18 : 16} label={null} />
      ) : (
        leftIcon && <span className="inline-flex shrink-0 [&>svg]:size-4">{leftIcon}</span>
      )}
      <Slottable>{children}</Slottable>
      {rightIcon && <span className="inline-flex shrink-0 [&>svg]:size-4">{rightIcon}</span>}
    </Comp>
  );
});
