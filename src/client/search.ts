import { draftEscapeHtml as esc } from './html.ts';

// Searching documents on the home page. A document matches when every word of
// the search is in its title or its text, in any case. A match in the text
// comes with a snippet around it, so you can see why it matched.

type Block = Record<string, unknown>;

// The text of a block: paragraphs, headings, quotes and code; list items,
// nested ones too; and table cells.
const blockText = (block: Block): string[] => {
  if (typeof block.plaintext === 'string') return [block.plaintext];
  if (Array.isArray(block.children)) {
    return block.children.flatMap((item) => {
      const entry = item as { content?: Block; children?: unknown } | null;
      return [
        ...(entry?.content ? blockText(entry.content) : []),
        ...(Array.isArray(entry?.children) ? blockText({ children: entry.children }) : []),
      ];
    });
  }
  if (Array.isArray(block.rows)) {
    return block.rows.flatMap((row) => {
      const cells = (row as { cells?: unknown } | null)?.cells;
      return Array.isArray(cells) ? cells.map((cell) => {
        const text = (cell as { plaintext?: unknown } | null)?.plaintext;
        return typeof text === 'string' ? text : '';
      }) : [];
    });
  }
  return [];
};

// A Leaflet document's text, one block per line.
export const documentText = (document: unknown): string => {
  const pages = (document as { pages?: unknown } | null)?.pages;
  const blocks = Array.isArray(pages) ? (pages[0] as { blocks?: unknown } | undefined)?.blocks : undefined;
  if (!Array.isArray(blocks)) return '';
  return blocks.flatMap((wrapper) => {
    const block = (wrapper as { block?: unknown } | null)?.block;
    return block && typeof block === 'object' ? blockText(block as Block) : [];
  }).filter(Boolean).join('\n');
};

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export type SearchQuery = { terms: string[]; patterns: RegExp[]; any?: RegExp };

export const parseQuery = (query: string): SearchQuery => {
  const terms = [...new Set(query.trim().toLowerCase().split(/\s+/).filter(Boolean))];
  return {
    terms,
    patterns: terms.map((term) => new RegExp(escapeRegExp(term), 'iu')),
    any: terms.length ? new RegExp(terms.map(escapeRegExp).join('|'), 'giu') : undefined,
  };
};

// Whether a document matches, and if its text does, a snippet of about
// `length` characters around the first match. An empty search matches all.
export function searchDocument(title: string, text: string, query: SearchQuery, length = 140): { snippet: string } | undefined {
  if (!query.terms.length) return { snippet: '' };
  if (!query.patterns.every((pattern) => pattern.test(title) || pattern.test(text))) return undefined;
  let first = -1;
  let matchLength = 0;
  for (const pattern of query.patterns) {
    const match = pattern.exec(text);
    if (match && (first < 0 || match.index < first)) { first = match.index; matchLength = match[0].length; }
  }
  if (first < 0) return { snippet: '' };
  // Some context before the match, more after; cut at spaces, not mid-word.
  let start = Math.max(0, first - Math.floor(length / 3));
  let end = Math.min(text.length, Math.max(first + matchLength, start + length));
  if (start > 0) {
    const space = text.slice(start, first).search(/\s/);
    start = space >= 0 ? start + space + 1 : start;
  }
  if (end < text.length) {
    const space = text.slice(first + matchLength, end).search(/\s\S*$/);
    end = space >= 0 ? first + matchLength + space : end;
  }
  const body = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return { snippet: `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}` };
}

// Text as HTML, with the search's words marked.
export function highlightHtml(text: string, query: SearchQuery): string {
  if (!query.any) return esc(text);
  let html = '';
  let last = 0;
  for (const match of text.matchAll(query.any)) {
    if (!match[0]) continue;
    html += `${esc(text.slice(last, match.index))}<mark>${esc(match[0])}</mark>`;
    last = match.index + match[0].length;
  }
  return html + esc(text.slice(last));
}
