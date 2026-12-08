import { Fragment, type ReactNode } from 'react';

const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+/gi;
/** Punctuation that usually ends the sentence, not the link. */
const TRAILING_RE = /[.,;:!?)\]}»”’]$/;

/** Only http(s) links are ever turned into anchors. */
export function safeHref(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:'
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function ExternalLink({
  href,
  children,
  className,
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={className ?? 'underline underline-offset-2 hover:no-underline'}
    >
      {children}
    </a>
  );
}

/**
 * Plain text with URLs turned into links. Everything goes through React text nodes, so user
 * content can never inject markup.
 */
export function linkify(text: string, linkClassName?: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(URL_RE)) {
    const start = match.index;
    let raw = match[0];
    // Drop sentence punctuation after the link, but keep a bracket the URL itself opened
    // (…/Foo_(bar)).
    while (TRAILING_RE.test(raw)) {
      const lastChar = raw[raw.length - 1];
      if (lastChar === ')' && raw.split('(').length > raw.split(')').length - 1) break;
      raw = raw.slice(0, -1);
    }
    const href = safeHref(raw);
    if (!href) continue;
    if (start > last) out.push(<Fragment key={key++}>{text.slice(last, start)}</Fragment>);
    out.push(
      <ExternalLink key={key++} href={href} className={linkClassName}>
        {raw}
      </ExternalLink>,
    );
    last = start + raw.length;
  }
  if (last < text.length) out.push(<Fragment key={key}>{text.slice(last)}</Fragment>);
  return out;
}

/**
 * House style: no em / en dashes in visible text. AI output is normalised with this before
 * it is shown, copied or put into editable fields.
 */
export function plainDashes(text: string): string {
  return text.replace(/[\u2012-\u2015]/g, '-');
}

/** Clipboard write that also works without the async Clipboard API (http LAN demo). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
