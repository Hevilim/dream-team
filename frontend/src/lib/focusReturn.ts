import { useEffect, useMemo, useRef } from 'react';

/**
 * Radix restores focus to `<Dialog.Trigger>` only, and our dialogs are opened by state
 * (a button's onClick, a menu item, a keyboard shortcut, the URL). Without a trigger the focus
 * falls back to <body> when the dialog closes and keyboard users start again from the top of
 * the page (NFR-18). This hook remembers what was focused when the dialog opened and puts the
 * focus back there on close.
 *
 *   const focusReturn = useFocusReturn(open);
 *   <RD.Content onOpenAutoFocus={focusReturn.onOpen} onCloseAutoFocus={focusReturn.onClose}>
 */

/**
 * What lost the focus last. Needed because by the time Radix announces "opening" the opener is
 * often no longer the active element: an `autoFocus` input inside the dialog has already taken
 * the focus, or the menu item that opened the dialog has been unmounted.
 */
let lastBlurred: { el: HTMLElement; at: number } | null = null;
const RECENT_MS = 1500;

if (typeof document !== 'undefined') {
  document.addEventListener(
    'focusout',
    (e) => {
      const el = e.target;
      if (!(el instanceof HTMLElement)) return;
      // A menu item is about to disappear with its menu: remember the menu's trigger instead.
      lastBlurred = { el: menuTriggerOf(el) ?? el, at: Date.now() };
    },
    true,
  );
}

/** For an element inside a Radix menu: the button that opened the menu. */
function menuTriggerOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const menu = target.closest('[role="menu"]');
  const id = menu?.getAttribute('aria-labelledby');
  return id ? document.getElementById(id) : null;
}

function currentOpener(content: Element | null): HTMLElement | null {
  const active = document.activeElement;
  const usable = (el: Element | null): el is HTMLElement =>
    el instanceof HTMLElement && el !== document.body && !content?.contains(el);
  const fromMenu = menuTriggerOf(active);
  if (usable(fromMenu)) return fromMenu;
  if (usable(active)) return active;
  if (lastBlurred && Date.now() - lastBlurred.at < RECENT_MS && usable(lastBlurred.el))
    return lastBlurred.el;
  return null;
}

export function useFocusReturn(open: boolean) {
  const opener = useRef<HTMLElement | null>(null);

  // Radix does not announce the opening when the focus is already inside the dialog (an
  // `autoFocus` field): pick the opener up here, from what was blurred a moment ago.
  useEffect(() => {
    if (!open) return;
    if (opener.current?.isConnected) return;
    const own = document.activeElement?.closest('[role="dialog"], [role="alertdialog"]') ?? null;
    opener.current = currentOpener(own);
  }, [open]);

  return useMemo(
    () => ({
      /** Pass to `onOpenAutoFocus` (call it first when the dialog has its own handler). */
      onOpen: (event: Event) => {
        const content = event.currentTarget instanceof Element ? event.currentTarget : null;
        opener.current = currentOpener(content);
      },
      /** Pass to `onCloseAutoFocus`. */
      onClose: (event: Event) => {
        const el = opener.current;
        opener.current = null;
        if (!el || !el.isConnected) return;
        event.preventDefault();
        el.focus({ preventScroll: true });
      },
    }),
    [],
  );
}
