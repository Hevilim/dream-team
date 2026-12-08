import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import { toastError } from '@/api/errors';
import { Button } from './Button';
import { Dialog } from './Dialog';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** `danger` (default) for destructive actions, `primary` for neutral confirmations. */
  tone?: 'danger' | 'primary';
  /** May be async: the dialog shows a spinner and closes when it resolves. Errors are toasted. */
  onConfirm: () => void | Promise<unknown>;
}

/** Confirmation for destructive actions (AC-20 / AC-26). Prefer `useConfirm()` for one-liners. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  onConfirm,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    try {
      setBusy(true);
      await onConfirm();
      onOpenChange(false);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !busy && onOpenChange(next)}
      title={title}
      description={description}
      size="sm"
      hideClose
      dismissible={!busy}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)} disabled={busy}>
            {cancelLabel ?? t('common:cancel')}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={confirm}
            loading={busy}
          >
            {confirmLabel ?? (tone === 'danger' ? t('common:delete') : t('common:confirm'))}
          </Button>
        </>
      }
    />
  );
}

/* ------------------------------------------------------------------ */
/* Imperative API                                                      */
/* ------------------------------------------------------------------ */

export interface ConfirmOptions {
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  /** Runs while the dialog shows a spinner; the dialog closes when it resolves. */
  onConfirm?: () => void | Promise<unknown>;
}

interface ConfirmState {
  current: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null;
  open: boolean;
}
const useConfirmStore = create<ConfirmState>(() => ({ current: null, open: false }));

/**
 * Ask for confirmation from an event handler:
 *
 *   const confirm = useConfirm();
 *   const ok = await confirm({
 *     title: t('projects:delete.title'),
 *     description: t('projects:delete.description', { name }),
 *     onConfirm: () => deleteProject.mutateAsync(id),   // optional: keeps the dialog open while saving
 *   });
 *   if (ok) toast.success(t('projects:delete.done'));
 */
export function useConfirm(): (options: ConfirmOptions) => Promise<boolean> {
  return confirmAction;
}

export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    useConfirmStore.getState().current?.resolve(false);
    useConfirmStore.setState({ current: { ...options, resolve }, open: true });
  });
}

/** Mounted once in the app providers. */
export function ConfirmHost() {
  const { current, open } = useConfirmStore();
  if (!current) return null;
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        useConfirmStore.setState({ open: false });
        // No-op when the promise was already resolved with `true`.
        current.resolve(false);
      }}
      title={current.title}
      description={current.description}
      confirmLabel={current.confirmLabel}
      cancelLabel={current.cancelLabel}
      tone={current.tone}
      onConfirm={async () => {
        await current.onConfirm?.();
        current.resolve(true);
      }}
    />
  );
}
