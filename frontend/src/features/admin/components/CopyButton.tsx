import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, type ButtonProps } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { toast } from '@/components/ui';

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Insecure context or a denied permission: fall back to a hidden textarea.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok: boolean;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

export interface CopyButtonProps {
  /** Text put on the clipboard. */
  value: string;
  /** Visible label; omit for an icon-only button (then `label` names it). */
  children?: string;
  /** Accessible name / tooltip. */
  label?: string;
  /** Toast text after a successful copy. */
  copiedMessage?: string;
  variant?: ButtonProps['variant'];
  size?: 'sm' | 'md';
  className?: string;
}

/** Copies a value and confirms it (icon flips to a check + toast). */
export function CopyButton({
  value,
  children,
  label,
  copiedMessage,
  variant = 'secondary',
  size = 'sm',
  className,
}: CopyButtonProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(id);
  }, [copied]);

  const copy = async () => {
    if (await writeClipboard(value)) {
      setCopied(true);
      toast.success(copiedMessage ?? t('common:copied'));
    } else {
      toast.error(t('admin:copyFailed'));
    }
  };

  const icon = copied ? <Check /> : <Copy />;
  if (!children) {
    return (
      <IconButton
        label={label ?? t('common:copy')}
        icon={icon}
        size={size}
        variant={variant === 'ghost' ? 'ghost' : 'secondary'}
        onClick={(e) => {
          e.stopPropagation();
          void copy();
        }}
        className={className}
      />
    );
  }
  return (
    <Button
      variant={variant}
      size={size}
      leftIcon={icon}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        void copy();
      }}
      className={className}
    >
      {copied ? t('common:copied') : children}
    </Button>
  );
}
