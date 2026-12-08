import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Spinner } from './Spinner';
import { Tooltip } from './Tooltip';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Required: icon-only buttons need an accessible name. Also shown as the tooltip. */
  label: string;
  icon: ReactNode;
  variant?: 'ghost' | 'secondary' | 'soft' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  /** Hide the tooltip (the aria-label stays). */
  noTooltip?: boolean;
  tooltipSide?: 'top' | 'right' | 'bottom' | 'left';
}

const variants = {
  ghost: 'text-muted hover:bg-hover hover:text-ink',
  secondary: 'border border-line-strong bg-surface text-ink shadow-xs hover:bg-subtle',
  soft: 'bg-brand-soft text-brand-ink hover:bg-brand-soft/70',
  danger: 'text-muted hover:bg-danger-soft hover:text-danger-ink',
};
const sizes = {
  sm: 'size-8 [&_svg]:size-4',
  md: 'size-9 [&_svg]:size-[18px]',
  lg: 'size-11 [&_svg]:size-5',
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    label,
    icon,
    variant = 'ghost',
    size = 'md',
    loading,
    noTooltip,
    tooltipSide,
    className,
    disabled,
    type,
    ...rest
  },
  ref,
) {
  const button = (
    <button
      ref={ref}
      type={type ?? 'button'}
      aria-label={label}
      disabled={disabled || loading}
      className={cn(
        'touch-target relative inline-flex shrink-0 items-center justify-center rounded-md transition-colors duration-150',
        'disabled:pointer-events-none disabled:opacity-50',
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner label={null} /> : icon}
    </button>
  );
  if (noTooltip) return button;
  return (
    <Tooltip content={label} side={tooltipSide}>
      {button}
    </Tooltip>
  );
});
