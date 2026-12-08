import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toastError } from '@/api/errors';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';

export interface TypedConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** What is about to happen and what it takes with it. */
  children: ReactNode;
  /** The exact text the user has to type (a username, a project name). */
  expected: string;
  /** Label of the input, e.g. “Type admin to confirm”. */
  inputLabel: ReactNode;
  confirmLabel: string;
  onConfirm: () => Promise<unknown>;
}

/** Forgiving comparison: case, repeated spaces and typographic dashes / quotes do not matter. */
function normalise(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2018\u2019\u201c\u201d\u00ab\u00bb"]/g, "'");
}

/** Destructive confirmation that cannot be clicked through: the name must be typed. */
export function TypedConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  expected,
  inputLabel,
  confirmLabel,
  onConfirm,
}: TypedConfirmDialogProps) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const matches = expected.trim() !== '' && normalise(typed) === normalise(expected);

  const close = (next: boolean) => {
    if (busy) return;
    if (!next) setTyped('');
    onOpenChange(next);
  };

  const submit = async () => {
    if (!matches || busy) return;
    try {
      setBusy(true);
      await onConfirm();
      setTyped('');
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
      onOpenChange={close}
      title={title}
      size="md"
      dismissible={!busy}
      footer={
        <>
          <Button onClick={() => close(false)} disabled={busy}>
            {t('common:cancel')}
          </Button>
          <Button
            variant="danger"
            type="submit"
            form="typed-confirm-form"
            disabled={!matches}
            loading={busy}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form
        id="typed-confirm-form"
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="text-muted flex flex-col gap-3 text-sm">{children}</div>
        <FormField label={inputLabel}>
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder={expected}
          />
        </FormField>
      </form>
    </Dialog>
  );
}
