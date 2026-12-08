import { forwardRef, useState, type ChangeEvent } from 'react';
import { cn } from '@/lib/cn';

export const CODE_LENGTH = 6;

export interface CodeInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Called once all six digits are in (typed, pasted or filled in by the phone). */
  onComplete?: (value: string) => void;
  /** Accessible name, e.g. "Verification code". */
  label: string;
  invalid?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  id?: string;
  'aria-describedby'?: string;
}

/**
 * Six-digit one-time code. One real `<input>` (so paste, SMS / password-manager autofill,
 * screen readers and the numeric keyboard on phones all just work) drawn as six boxes;
 * the highlighted box follows the caret, which makes "auto-advance" free.
 */
export const CodeInput = forwardRef<HTMLInputElement, CodeInputProps>(function CodeInput(
  { value, onChange, onComplete, label, invalid, disabled, autoFocus, id, ...aria },
  ref,
) {
  const [focused, setFocused] = useState(false);
  const digits = value.replace(/\D/g, '').slice(0, CODE_LENGTH);
  const active = Math.min(digits.length, CODE_LENGTH - 1);

  const handle = (e: ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH);
    onChange(next);
    if (next.length === CODE_LENGTH && next !== digits) onComplete?.(next);
  };

  return (
    <div className="relative w-full max-w-[22rem]">
      <input
        ref={ref}
        id={id}
        value={digits}
        onChange={handle}
        onFocus={(e) => {
          setFocused(true);
          // Keep the caret at the end: editing happens from the right like a PIN pad.
          const el = e.currentTarget;
          requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length));
        }}
        onBlur={() => setFocused(false)}
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={aria['aria-describedby']}
        disabled={disabled}
        autoFocus={autoFocus}
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="one-time-code"
        enterKeyHint="done"
        maxLength={CODE_LENGTH}
        spellCheck={false}
        className="absolute inset-0 z-10 h-full w-full cursor-text rounded-md bg-transparent text-transparent caret-transparent opacity-[0.01] outline-none selection:bg-transparent"
      />
      <div aria-hidden className="grid grid-cols-6 gap-2">
        {Array.from({ length: CODE_LENGTH }, (_, i) => {
          const char = digits[i];
          const current = focused && i === active && !(digits.length === CODE_LENGTH);
          return (
            <span
              key={i}
              className={cn(
                'bg-surface text-ink tabular flex h-12 items-center justify-center rounded-md border text-xl font-semibold shadow-xs transition-[border-color,box-shadow] duration-150 sm:h-14',
                invalid ? 'border-danger-solid' : 'border-line-strong',
                current && 'border-brand ring-halo ring-3',
                focused && digits.length === CODE_LENGTH && !invalid && 'border-brand',
                disabled && 'bg-subtle opacity-70',
              )}
            >
              {char ?? (current ? <span className="bg-ink h-6 w-px animate-pulse" /> : null)}
            </span>
          );
        })}
      </div>
    </div>
  );
});
