import * as RT from '@radix-ui/react-tabs';
import { useEffect, useRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { NavLink, useLocation, type NavLinkProps } from 'react-router-dom';
import { cn } from '@/lib/cn';

/**
 * In-page tabs (state in the component):
 *   <Tabs value={tab} onValueChange={setTab}>
 *     <TabsList><TabsTrigger value="a">A</TabsTrigger>…</TabsList>
 *     <TabsContent value="a">…</TabsContent>
 *   </Tabs>
 * For tabs that are routes use <NavTabs> / <NavTab> below.
 */
export const Tabs = RT.Root;

const listClass = 'no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-line';
const triggerClass =
  'relative -mb-px inline-flex h-10 shrink-0 items-center gap-2 border-b-2 border-transparent px-2.5 text-sm font-medium text-muted whitespace-nowrap ' +
  'transition-colors duration-150 hover:text-ink pointer-coarse:h-11 [&>svg]:size-4';
const activeClass = 'border-brand text-ink';

export function TabsList({ className, ...rest }: ComponentPropsWithoutRef<typeof RT.List>) {
  return <RT.List className={cn(listClass, className)} {...rest} />;
}

export function TabsTrigger({ className, ...rest }: ComponentPropsWithoutRef<typeof RT.Trigger>) {
  return (
    <RT.Trigger
      className={cn(
        triggerClass,
        'data-[state=active]:border-brand data-[state=active]:text-ink',
        className,
      )}
      {...rest}
    />
  );
}

export function TabsContent({ className, ...rest }: ComponentPropsWithoutRef<typeof RT.Content>) {
  return <RT.Content className={cn('pt-4 outline-none', className)} {...rest} />;
}

/** Route-driven tab bar (project workspace, settings, admin). */
export function NavTabs({
  children,
  className,
  label,
}: {
  children: ReactNode;
  className?: string;
  label: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  // On phones the bar scrolls sideways: keep the active tab in view (deep links, last tabs).
  useEffect(() => {
    const nav = ref.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    const navBox = nav.getBoundingClientRect();
    const box = active.getBoundingClientRect();
    if (box.left >= navBox.left && box.right <= navBox.right) return;
    nav.scrollLeft += box.left - navBox.left - (navBox.width - box.width) / 2;
  }, [pathname]);
  return (
    <nav ref={ref} aria-label={label} className={cn(listClass, className)}>
      {children}
    </nav>
  );
}

export function NavTab({
  className,
  children,
  ...rest
}: Omit<NavLinkProps, 'className' | 'children'> & { className?: string; children: ReactNode }) {
  return (
    <NavLink
      className={({ isActive }) => cn(triggerClass, isActive && activeClass, className)}
      {...rest}
    >
      {children}
    </NavLink>
  );
}

/** Compact segmented control for 2–4 exclusive options (view switchers, filters). */
export function Segmented<T extends string>({
  value,
  onValueChange,
  options,
  className,
  label,
}: {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly { value: T; label: ReactNode }[];
  className?: string;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('bg-subtle inline-flex w-fit max-w-full rounded-md p-0.5', className)}
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={opt.value === value}
          onClick={() => onValueChange(opt.value)}
          className={cn(
            'text-muted inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors duration-150 pointer-coarse:h-10 [&>svg]:size-4',
            opt.value === value ? 'bg-surface text-ink shadow-xs' : 'hover:text-ink',
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
