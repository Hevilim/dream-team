import { Fragment, memo, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';
import { ExternalLink, plainDashes, safeHref } from '../collab/text';

/**
 * Minimal, safe Markdown renderer for AI answers.
 *
 * Supported subset: paragraphs, headings, bullet / numbered lists (nested), bold, italic,
 * inline code, fenced code blocks, tables, block quotes, rules and http(s) links.
 * Everything is rendered through React elements — the model's text never becomes HTML,
 * so there is nothing to sanitise. Unfinished syntax (while streaming) falls back to text.
 */

/* ------------------------------------------------------------------ */
/* Inline                                                              */
/* ------------------------------------------------------------------ */

const INLINE_RE = new RegExp(
  [
    '(`+)([^`\\n]+?)\\1', // 1,2 code
    '\\*\\*(?=\\S)([^\\n]+?)(?<=\\S)\\*\\*', // 3 bold
    '__(?=\\S)([^\\n]+?)(?<=\\S)__', // 4 bold
    '(?<![\\w*])\\*(?=[^\\s*])([^*\\n]+?)(?<=[^\\s*])\\*(?![\\w*])', // 5 italic
    '(?<![\\w_])_(?=[^\\s_])([^_\\n]+?)(?<=[^\\s_])_(?![\\w_])', // 6 italic
    '\\[([^\\]\\n]+)\\]\\(([^)\\s]+)\\)', // 7,8 link
    '(https?:\\/\\/[^\\s<>"\'`]*[^\\s<>"\'`.,;:!?)\\]}])', // 9 bare url
  ].join('|'),
  'g',
);

function renderInline(text: string, keyPrefix = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE_RE)) {
    const start = m.index;
    if (start > last) out.push(text.slice(last, start));
    const key = `${keyPrefix}${n++}`;
    if (m[2] !== undefined) {
      out.push(
        <code key={key} className="bg-subtle border-line rounded-[5px] border px-1 py-px font-mono text-[0.85em]">
          {m[2]}
        </code>,
      );
    } else if (m[3] !== undefined || m[4] !== undefined) {
      out.push(
        <strong key={key} className="font-semibold">
          {renderInline(m[3] ?? m[4] ?? '', `${key}-`)}
        </strong>,
      );
    } else if (m[5] !== undefined || m[6] !== undefined) {
      out.push(<em key={key}>{renderInline(m[5] ?? m[6] ?? '', `${key}-`)}</em>);
    } else if (m[7] !== undefined && m[8] !== undefined) {
      const href = safeHref(m[8]);
      out.push(
        href ? (
          <ExternalLink key={key} href={href} className="text-brand-ink underline underline-offset-2 hover:no-underline">
            {renderInline(m[7], `${key}-`)}
          </ExternalLink>
        ) : (
          <Fragment key={key}>{m[7]}</Fragment>
        ),
      );
    } else if (m[9] !== undefined) {
      const href = safeHref(m[9]);
      out.push(
        href ? (
          <ExternalLink key={key} href={href} className="text-brand-ink underline underline-offset-2 hover:no-underline">
            {m[9]}
          </ExternalLink>
        ) : (
          m[9]
        ),
      );
    }
    last = start + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Inline text with hard line breaks kept. */
function renderText(text: string, keyPrefix: string): ReactNode[] {
  const lines = text.split('\n');
  return lines.flatMap((line, i) => {
    const nodes = renderInline(line.replace(/ {2,}$/, ''), `${keyPrefix}l${i}-`);
    return i < lines.length - 1 ? [...nodes, <br key={`${keyPrefix}br${i}`} />] : nodes;
  });
}

/* ------------------------------------------------------------------ */
/* Blocks                                                              */
/* ------------------------------------------------------------------ */

type Align = 'left' | 'center' | 'right';
type Block =
  | { type: 'p'; text: string }
  | { type: 'h'; level: number; text: string }
  | { type: 'code'; text: string }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'hr' }
  | { type: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { type: 'table'; head: string[]; align: Align[]; rows: string[][] };

const FENCE_RE = /^\s{0,3}(```+|~~~+)/;
const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
const HR_RE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const ITEM_RE = /^(\s*)([-*+•]|\d{1,3}[.)])\s+(.*)$/;
const QUOTE_RE = /^\s{0,3}>\s?(.*)$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

const splitRow = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'));

function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  const blocks: Block[] = [];
  let i = 0;

  const isBlockStart = (line: string, next: string | undefined) =>
    FENCE_RE.test(line) ||
    HEADING_RE.test(line) ||
    HR_RE.test(line) ||
    ITEM_RE.test(line) ||
    QUOTE_RE.test(line) ||
    (line.includes('|') && next !== undefined && TABLE_SEP_RE.test(next) && next.includes('-'));

  while (i < lines.length) {
    const line = lines[i] as string;
    if (!line.trim()) {
      i++;
      continue;
    }

    const fence = FENCE_RE.exec(line);
    if (fence) {
      const marker = fence[1] as string;
      const body: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] as string).trim().startsWith(marker.slice(0, 3))) {
        body.push(lines[i] as string);
        i++;
      }
      i++; // closing fence (or end of text while streaming)
      blocks.push({ type: 'code', text: body.join('\n') });
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      blocks.push({ type: 'h', level: (heading[1] as string).length, text: heading[2] as string });
      i++;
      continue;
    }

    if (HR_RE.test(line)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    if (QUOTE_RE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && QUOTE_RE.test(lines[i] as string)) {
        body.push((QUOTE_RE.exec(lines[i] as string) as RegExpExecArray)[1] as string);
        i++;
      }
      blocks.push({ type: 'quote', blocks: parseBlocks(body.join('\n')) });
      continue;
    }

    const nextLine = lines[i + 1];
    if (line.includes('|') && nextLine !== undefined && TABLE_SEP_RE.test(nextLine) && nextLine.includes('-')) {
      const head = splitRow(line);
      const align = splitRow(nextLine).map<Align>((cell) =>
        cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'right' : 'left',
      );
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] as string).includes('|') && (lines[i] as string).trim()) {
        rows.push(splitRow(lines[i] as string));
        i++;
      }
      blocks.push({ type: 'table', head, align, rows });
      continue;
    }

    const item = ITEM_RE.exec(line);
    if (item) {
      const baseIndent = (item[1] as string).length;
      const ordered = /\d/.test(item[2] as string);
      const start = ordered ? parseInt(item[2] as string, 10) : 1;
      const items: string[][] = [];
      // Column where the current item's text starts: nested lines are de-indented by it.
      let contentOffset = baseIndent + 2;
      while (i < lines.length) {
        const current = lines[i] as string;
        const m = ITEM_RE.exec(current);
        const indent = current.length - current.trimStart().length;
        if (m && indent <= baseIndent + 1) {
          if (/\d/.test(m[2] as string) !== ordered) break;
          contentOffset = indent + (m[2] as string).length + 1;
          items.push([m[3] as string]);
          i++;
        } else if (!current.trim()) {
          // A blank line ends the list unless the next line continues it.
          const after = lines[i + 1];
          if (after === undefined || !(ITEM_RE.test(after) || /^\s{2,}\S/.test(after))) break;
          (items[items.length - 1] as string[]).push('');
          i++;
        } else if (indent >= 2) {
          // Nested block (sub-list, continuation paragraph).
          (items[items.length - 1] as string[]).push(current.slice(Math.min(indent, contentOffset)));
          i++;
        } else if (!isBlockStart(current, lines[i + 1])) {
          // Lazy continuation of the item's paragraph.
          (items[items.length - 1] as string[]).push(current.trim());
          i++;
        } else break;
      }
      blocks.push({ type: 'list', ordered, start, items: items.map((l) => parseBlocks(l.join('\n'))) });
      continue;
    }

    const para: string[] = [line.trim()];
    i++;
    while (i < lines.length && (lines[i] as string).trim() && !isBlockStart(lines[i] as string, lines[i + 1])) {
      para.push((lines[i] as string).trim());
      i++;
    }
    blocks.push({ type: 'p', text: para.join('\n') });
  }
  return blocks;
}

const HEADING_CLASS: Record<number, string> = {
  1: 'text-lg font-semibold',
  2: 'text-base font-semibold',
  3: 'text-[15px] font-semibold',
};

const TASK_RE = /^\[([ xX])\]\s+/;

/** `[ ] text` / `[x] text` at the start of a list item → checklist item. */
function taskItem(item: Block[]): { done: boolean; blocks: Block[] } | null {
  const first = item[0];
  if (!first || first.type !== 'p') return null;
  const m = TASK_RE.exec(first.text);
  if (!m) return null;
  return {
    done: m[1] !== ' ',
    blocks: [{ type: 'p', text: first.text.slice(m[0].length) }, ...item.slice(1)],
  };
}

function renderBlocks(blocks: Block[], keyPrefix: string, tight = false): ReactNode[] {
  return blocks.map((block, index) => {
    const key = `${keyPrefix}${index}`;
    switch (block.type) {
      case 'p':
        return (
          <p key={key} className={tight ? undefined : 'my-2.5 first:mt-0 last:mb-0'}>
            {renderText(block.text, key)}
          </p>
        );
      case 'h': {
        const Tag = `h${Math.min(block.level + 2, 6)}` as 'h3' | 'h4' | 'h5' | 'h6';
        return (
          <Tag
            key={key}
            className={cn('text-ink mt-5 mb-2 first:mt-0', HEADING_CLASS[block.level] ?? 'text-sm font-semibold')}
          >
            {renderInline(block.text, key)}
          </Tag>
        );
      }
      case 'code':
        return (
          <pre
            key={key}
            className="border-line bg-subtle my-3 overflow-x-auto rounded-lg border p-3 font-mono text-[13px] leading-5 first:mt-0 last:mb-0"
          >
            <code>{block.text}</code>
          </pre>
        );
      case 'quote':
        return (
          <blockquote key={key} className="border-line-strong text-muted my-3 border-l-2 pl-3 first:mt-0 last:mb-0">
            {renderBlocks(block.blocks, `${key}-`)}
          </blockquote>
        );
      case 'hr':
        return <hr key={key} className="border-line my-4" />;
      case 'list': {
        const Tag = block.ordered ? 'ol' : 'ul';
        return (
          <Tag
            key={key}
            start={block.ordered && block.start !== 1 ? block.start : undefined}
            className={cn(
              'my-2.5 flex flex-col gap-1 pl-5 first:mt-0 last:mb-0',
              block.ordered ? 'marker:text-muted list-decimal marker:tabular-nums' : 'marker:text-faint list-disc',
            )}
          >
            {block.items.map((item, i) => {
              const task = taskItem(item);
              if (task) {
                // GitHub-style checklist item (`- [ ] todo`, `- [x] done`): read-only box.
                return (
                  <li key={i} className="-ml-5 list-none [&>ol]:my-1 [&>ul]:my-1">
                    <label className="flex items-start gap-2">
                      <input type="checkbox" checked={task.done} readOnly disabled className="sr-only" />
                      <span
                        aria-hidden
                        className={cn(
                          'mt-[3px] inline-flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border',
                          task.done ? 'border-ink bg-accent text-on-accent' : 'border-line-strong bg-surface',
                        )}
                      >
                        {task.done && <Check className="size-3" strokeWidth={3} />}
                      </span>
                      <span className={cn('min-w-0', task.done && 'text-muted line-through decoration-1')}>
                        {renderBlocks(task.blocks, `${key}-${i}-`, true)}
                      </span>
                    </label>
                  </li>
                );
              }
              return (
                <li key={i} className="pl-0.5 [&>ol]:my-1 [&>ul]:my-1">
                  {renderBlocks(item, `${key}-${i}-`, true)}
                </li>
              );
            })}
          </Tag>
        );
      }
      case 'table':
        return (
          <div key={key} className="border-line my-3 overflow-x-auto rounded-lg border first:mt-0 last:mb-0">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="bg-subtle">
                  {block.head.map((cell, c) => (
                    <th
                      key={c}
                      scope="col"
                      className="border-line text-ink border-b px-3 py-2 font-semibold whitespace-nowrap"
                      style={{ textAlign: block.align[c] ?? 'left' }}
                    >
                      {renderInline(cell, `${key}h${c}-`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r} className="border-line border-b last:border-0">
                    {block.head.map((_, c) => (
                      <td key={c} className="px-3 py-2 align-top" style={{ textAlign: block.align[c] ?? 'left' }}>
                        {renderInline(row[c] ?? '', `${key}r${r}c${c}-`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });
}

export const Markdown = memo(function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn('text-ink text-sm leading-6 [overflow-wrap:anywhere]', className)}>
      {renderBlocks(parseBlocks(plainDashes(children)), 'b')}
    </div>
  );
});
