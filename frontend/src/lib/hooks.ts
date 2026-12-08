import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Returns `value` after it has been stable for `delay` ms. */
export function useDebouncedValue<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

/** Subscribes to a CSS media query, e.g. `useMediaQuery('(min-width: 768px)')`. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** `true` from the `md` breakpoint (768px) up — sidebar layout instead of the bottom tab bar. */
export function useIsDesktop(): boolean {
  return useMediaQuery('(min-width: 768px)');
}

/** Global keyboard shortcut. `combo` examples: `mod+k`, `escape`, `/`. `mod` = Cmd on macOS, Ctrl elsewhere. */
export function useHotkey(
  combo: string,
  handler: (e: KeyboardEvent) => void,
  enabled = true,
): void {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    if (!enabled) return;
    const parts = combo.toLowerCase().split('+');
    const key = parts[parts.length - 1];
    const needMod = parts.includes('mod');
    const needShift = parts.includes('shift');
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== key) return;
      if (needMod !== (e.metaKey || e.ctrlKey)) return;
      if (needShift !== e.shiftKey) return;
      if (!needMod) {
        const el = e.target as HTMLElement | null;
        if (el && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName))) return;
      }
      ref.current(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [combo, enabled]);
}

export const isMac =
  typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform);

/** Sets `document.title` to `"<title> · DreamTeam"` while the component is mounted. */
export function useDocumentTitle(title: string | undefined | null): void {
  useEffect(() => {
    if (!title) return;
    const prev = document.title;
    document.title = `${title} · DreamTeam`;
    return () => {
      document.title = prev;
    };
  }, [title]);
}
