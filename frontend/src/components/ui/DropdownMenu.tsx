import * as RM from '@radix-ui/react-dropdown-menu';
import { Check } from 'lucide-react';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 *   <DropdownMenu>
 *     <DropdownMenuTrigger asChild><IconButton … /></DropdownMenuTrigger>
 *     <DropdownMenuContent align="end">
 *       <DropdownMenuItem icon={<Pencil />} onSelect={edit}>{t('common:edit')}</DropdownMenuItem>
 *       <DropdownMenuSeparator />
 *       <DropdownMenuItem tone="danger" icon={<Trash2 />} onSelect={remove}>…</DropdownMenuItem>
 *     </DropdownMenuContent>
 *   </DropdownMenu>
 */
export const DropdownMenu = RM.Root;
export const DropdownMenuTrigger = RM.Trigger;
export const DropdownMenuGroup = RM.Group;

export function DropdownMenuContent({
  className,
  sideOffset = 6,
  align = 'end',
  ...rest
}: ComponentPropsWithoutRef<typeof RM.Content>) {
  return (
    <RM.Portal>
      <RM.Content
        sideOffset={sideOffset}
        align={align}
        collisionPadding={8}
        className={cn(
          'animate-pop-in border-line bg-surface z-[60] max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-48 overflow-y-auto rounded-lg border p-1 shadow-lg outline-none',
          className,
        )}
        {...rest}
      />
    </RM.Portal>
  );
}

const itemClass =
  'relative flex min-h-8 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-ink outline-none select-none ' +
  'data-highlighted:bg-hover data-disabled:pointer-events-none data-disabled:opacity-50 pointer-coarse:min-h-11';

export interface DropdownMenuItemProps extends ComponentPropsWithoutRef<typeof RM.Item> {
  icon?: ReactNode;
  tone?: 'default' | 'danger';
  /** Right-aligned hint (shortcut, current value). */
  trailing?: ReactNode;
}

export function DropdownMenuItem({
  className,
  icon,
  tone = 'default',
  trailing,
  children,
  ...rest
}: DropdownMenuItemProps) {
  return (
    <RM.Item
      className={cn(
        itemClass,
        tone === 'danger' && 'text-danger-ink data-highlighted:bg-danger-soft',
        className,
      )}
      {...rest}
    >
      {icon && (
        <span
          className={cn('inline-flex shrink-0 [&>svg]:size-4', tone !== 'danger' && 'text-muted')}
        >
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">{children}</span>
      {trailing && <span className="text-faint ml-4 shrink-0 text-xs">{trailing}</span>}
    </RM.Item>
  );
}

export function DropdownMenuCheckItem({
  checked,
  children,
  icon,
  className,
  ...rest
}: ComponentPropsWithoutRef<typeof RM.Item> & { checked: boolean; icon?: ReactNode }) {
  return (
    <RM.Item
      role="menuitemradio"
      aria-checked={checked}
      className={cn(itemClass, className)}
      {...rest}
    >
      {icon && <span className="text-muted inline-flex shrink-0 [&>svg]:size-4">{icon}</span>}
      <span className="min-w-0 flex-1">{children}</span>
      {checked && <Check className="text-brand-ink size-4 shrink-0" />}
    </RM.Item>
  );
}

export function DropdownMenuLabel({
  className,
  ...rest
}: ComponentPropsWithoutRef<typeof RM.Label>) {
  return (
    <RM.Label
      className={cn(
        'text-2xs text-faint px-2 pt-2 pb-1 font-medium tracking-wide uppercase',
        className,
      )}
      {...rest}
    />
  );
}

export function DropdownMenuSeparator({
  className,
  ...rest
}: ComponentPropsWithoutRef<typeof RM.Separator>) {
  return <RM.Separator className={cn('bg-line -mx-1 my-1 h-px', className)} {...rest} />;
}
