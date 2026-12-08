import { useLayoutEffect, useRef, type RefObject } from 'react';

/** Sum of the bottom paddings between the element and `<body>` (page gutter, mobile tab bar). */
function paddingBelow(el: HTMLElement): number {
  let total = 0;
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    total += parseFloat(getComputedStyle(node).paddingBottom) || 0;
  }
  return total;
}

/**
 * Makes an element fill the rest of the viewport (messenger-style panes: the list scrolls
 * inside, the composer stays at the bottom). Follows the *visual* viewport, so on phones the
 * pane shrinks when the on-screen keyboard opens and the composer stays above it.
 * Give the element a `dvh`-based height class as the pre-JS fallback.
 */
export function useFillHeight<T extends HTMLElement>(minHeight = 300): RefObject<T | null> {
  const ref = useRef<T>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const vv = window.visualViewport;
    let frame = 0;
    let keyboardWasOpen = false;

    const update = () => {
      const visible = vv?.height ?? window.innerHeight;
      const keyboardOpen = window.innerHeight - visible > 120;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const height = keyboardOpen
        ? // The keyboard covers the tab bar: use everything that is still visible.
          Math.max(220, visible - 12)
        : Math.max(
            minHeight,
            // A negative bottom margin lets the pane bleed into the page gutter.
            window.innerHeight -
              top -
              paddingBelow(el) -
              (parseFloat(getComputedStyle(el).marginBottom) || 0),
          );
      const next = `${Math.round(height)}px`;
      if (el.style.height !== next) el.style.height = next;
      if (keyboardOpen && !keyboardWasOpen) el.scrollIntoView({ block: 'end' });
      keyboardWasOpen = keyboardOpen;
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };

    update();
    window.addEventListener('resize', schedule);
    vv?.addEventListener('resize', schedule);
    // Content above (header, demo banner) can change height after data loads.
    const observer = new ResizeObserver(schedule);
    const main = document.getElementById('main');
    if (main) observer.observe(main);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      vv?.removeEventListener('resize', schedule);
      observer.disconnect();
    };
  }, [minHeight]);

  return ref;
}
