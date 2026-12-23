import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { safeExternalHref } from '../lib/api';

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="my-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] overflow-hidden">
      <div className="px-3 py-1.5 bg-[var(--surface-subtle)] border-b border-[var(--border)] flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
        <span className="font-mono uppercase tracking-wider">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 hover:text-[var(--ink)] cursor-pointer transition-colors"
        >
          {copied ? <Check className="w-3 h-3 text-[var(--teal)]" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-[12.5px] leading-relaxed font-mono text-[var(--ink)]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const k = `${keyPrefix}-${idx++}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={k}
          className="px-1.5 py-0.5 rounded bg-[var(--bg)] border border-[var(--border)] font-mono text-[12px] text-[var(--accent-1)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={k} className="font-semibold text-[var(--ink)]">
          {renderInline(token.slice(2, -2), k)}
        </strong>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push(
        <del key={k} className="opacity-70">
          {renderInline(token.slice(2, -2), k)}
        </del>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(<em key={k}>{renderInline(token.slice(1, -1), k)}</em>);
    } else if (token.startsWith('[')) {
      const m = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (m) {
        const href = safeExternalHref(m[2].trim());
        if (href) {
          nodes.push(
            <a
              key={k}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--teal)] underline underline-offset-2 hover:opacity-80"
            >
              {m[1]}
            </a>
          );
        } else {
          nodes.push(m[1]);
        }
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(token);
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function renderBlocks(markdown: string, prefix: string): ReactNode[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const elements: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      elements.push(<hr key={`${prefix}-hr-${i}`} className="my-3 border-[var(--border)]" />);
      i++;
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = renderInline(headingMatch[2], `${prefix}-h-${i}`);
      const cls =
        level === 1
          ? 'font-display text-lg font-bold mt-3 mb-1.5'
          : level === 2
          ? 'font-display text-base font-bold mt-3 mb-1'
          : 'font-semibold text-sm mt-2.5 mb-1';
      elements.push(
        <div key={`${prefix}-h-${i}`} className={cls}>
          {content}
        </div>
      );
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      elements.push(
        <blockquote
          key={`${prefix}-bq-${i}`}
          className="my-2 pl-3 border-l-2 border-[var(--accent-1)] text-[var(--ink-muted)] italic space-y-1"
        >
          {quoteLines.map((ql, qi) => (
            <p key={qi}>{renderInline(ql, `${prefix}-bq-${i}-${qi}`)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]+\|?\s*$/.test(lines[i + 1])
    ) {
      const parseRow = (row: string) =>
        row
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      elements.push(
        <div key={`${prefix}-tbl-${i}`} className="my-2.5 overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-[var(--surface-subtle)] border-b border-[var(--border)]">
              <tr>
                {headers.map((h, hi) => (
                  <th key={hi} className="px-3 py-2 font-semibold text-[var(--ink)]">
                    {renderInline(h, `${prefix}-th-${i}-${hi}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {r.map((cell, ci) => (
                    <td key={ci} className="px-3 py-2 text-[var(--ink-muted)]">
                      {renderInline(cell, `${prefix}-td-${i}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i++;
      }
      elements.push(
        <ul key={`${prefix}-ul-${i}`} className="my-2 pl-5 list-disc space-y-1">
          {items.map((it, ii) => (
            <li key={ii}>{renderInline(it, `${prefix}-ul-${i}-${ii}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i++;
      }
      elements.push(
        <ol key={`${prefix}-ol-${i}`} className="my-2 pl-5 list-decimal space-y-1">
          {items.map((it, ii) => (
            <li key={ii}>{renderInline(it, `${prefix}-ol-${i}-${ii}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4}\s|>|\s*[-*•]\s+|\s*\d+[.)]\s+|(-{3,}|\*{3,}))/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    elements.push(
      <p key={`${prefix}-p-${i}`} className="leading-relaxed">
        {paraLines.map((pl, pi) => (
          <span key={pi}>
            {pi > 0 && <br />}
            {renderInline(pl, `${prefix}-p-${i}-${pi}`)}
          </span>
        ))}
      </p>
    );
  }

  return elements;
}

export function MarkdownMessage({ content }: { content: string }) {
  const parts = content.split(/(```[\w-]*\n[\s\S]*?```)/g);
  return (
    <div className="space-y-1.5 text-sm break-words">
      {parts.map((part, idx) => {
        const fence = part.match(/^```([\w-]*)\n([\s\S]*?)```$/);
        if (fence) {
          return <CodeBlock key={`code-${idx}`} language={fence[1]} code={fence[2].replace(/\n$/, '')} />;
        }
        return <div key={`txt-${idx}`} className="space-y-1.5">{renderBlocks(part, `b-${idx}`)}</div>;
      })}
    </div>
  );
}
