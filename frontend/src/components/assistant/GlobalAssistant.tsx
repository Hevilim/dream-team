import { Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { AssistantPanel } from './AssistantPanel';
import { globalAssistant, useGlobalAssistant } from './assistantStore';

const PHONE = '(max-width: 767px)';

/** Height of the visual viewport on phones, so the composer stays above the keyboard. */
function useViewportBox(active: boolean) {
  const [box, setBox] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || !vv) return setBox(null);
    const update = () =>
      setBox(window.matchMedia(PHONE).matches ? { top: vv.offsetTop, height: vv.height } : null);
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, [active]);
  return box;
}

/** On phones a focused text field elsewhere (e.g. the project chat composer) hides the launcher. */
function useTypingElsewhere() {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const check = () => {
      const el = document.activeElement;
      const field =
        el instanceof HTMLTextAreaElement ||
        (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(el.type)) ||
        (el instanceof HTMLElement && el.isContentEditable);
      setTyping(field && window.matchMedia(PHONE).matches && !el.closest('[data-assistant-panel]'));
    };
    const later = () => window.setTimeout(check, 0);
    document.addEventListener('focusin', check);
    document.addEventListener('focusout', later);
    return () => {
      document.removeEventListener('focusin', check);
      document.removeEventListener('focusout', later);
    };
  }, []);
  return typing;
}

/** Site-wide AI assistant: launcher button, Cmd/Ctrl+J, docked panel / phone sheet. */
export function GlobalAssistant() {
  const { t } = useTranslation();
  const open = useGlobalAssistant((s) => s.open);
  const location = useLocation();
  const launcherRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const box = useViewportBox(open);
  const typing = useTypingElsewhere();

  const projectId = /^\/app\/projects\/([^/]+)/.exec(location.pathname)?.[1];
  const page = { path: location.pathname.slice(0, 300), ...(projectId ? { project_id: projectId } : {}) };

  const close = () => {
    globalAssistant.setOpen(false);
    window.setTimeout(() => launcherRef.current?.focus(), 0);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        const next = !useGlobalAssistant.getState().open;
        globalAssistant.setOpen(next);
        if (!next) window.setTimeout(() => launcherRef.current?.focus(), 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Focus the composer on open (again a moment later if the page took focus while loading).
  useEffect(() => {
    if (!open) return;
    const focus = () => {
      if (!panelRef.current?.contains(document.activeElement)) inputRef.current?.focus({ preventScroll: true });
    };
    const timers = [window.setTimeout(focus, 30), window.setTimeout(focus, 350)];
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [open]);

  // Escape closes the panel unless another overlay (dialog, menu) is open on top of it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const overlay = document.querySelector(
        '[role="alertdialog"], [role="dialog"]:not([data-assistant-panel]), [role="menu"], [role="listbox"]',
      );
      if (overlay) return;
      close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Phones: the sheet covers the page, so keep the page from scrolling under it.
  useEffect(() => {
    if (!open || !window.matchMedia(PHONE).matches) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <>
      {!open && (
        <button
          ref={launcherRef}
          type="button"
          onClick={() => globalAssistant.setOpen(true)}
          aria-label={t('assistant:open')}
          aria-keyshortcuts="Meta+J Control+J"
          title={t('assistant:openHint')}
          className={cn(
            'bg-brand text-on-brand hover:bg-brand-hover fixed right-4 z-30 flex size-12 items-center justify-center rounded-full shadow-lg transition-[transform,opacity] duration-150 hover:scale-105',
            'bottom-[calc(4.5rem+env(safe-area-inset-bottom)+0.75rem)] md:right-5 md:bottom-5',
            typing && 'pointer-events-none opacity-0',
          )}
        >
          <Sparkles aria-hidden className="fill-accent size-5" />
        </button>
      )}
      {open && (
        <div
          ref={panelRef}
          data-assistant-panel
          role="dialog"
          aria-labelledby="assistant-title"
          style={box ?? undefined}
          className={cn(
            'bg-surface border-line animate-fade-in fixed z-[60] flex flex-col overflow-hidden border shadow-xl',
            'inset-x-0 top-0 h-dvh',
            'md:inset-x-auto md:top-auto md:right-5 md:bottom-5 md:h-[min(640px,calc(100dvh-2.5rem))] md:w-[400px] md:rounded-xl',
          )}
        >
          <AssistantPanel page={page} onClose={close} inputRef={inputRef} />
        </div>
      )}
    </>
  );
}
