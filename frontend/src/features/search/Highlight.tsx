import { Fragment } from 'react';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Renders `text` with every case-insensitive occurrence of `query` marked. */
export function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (q.length < 2) return <>{text}</>;
  const parts = text.split(new RegExp(`(${escapeRe(q)})`, 'gi'));
  const lower = q.toLocaleLowerCase();
  return (
    <>
      {parts.map((part, i) =>
        part.toLocaleLowerCase() === lower ? (
          <mark key={i} className="bg-brand-soft text-brand-ink rounded-[3px] font-medium">
            {part}
          </mark>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

/**
 * A one-line excerpt of a long text, centred on the first match of `query`
 * (or the beginning when there is no match).
 */
export function excerpt(text: string, query: string, radius = 70): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const q = query.trim().toLocaleLowerCase();
  const at = q.length >= 2 ? flat.toLocaleLowerCase().indexOf(q) : -1;
  if (at < 0 || at < radius) return flat.slice(0, radius * 2 + 20);
  const start = Math.max(0, at - radius);
  return `…${flat.slice(start, at + q.length + radius)}`;
}
