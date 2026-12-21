import { Schema, type DOMOutputSpec, type NodeSpec, type MarkSpec, type Node as PMNode } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';

// The document model. One ProseMirror document holds the title and every
// body block, so a single history covers
// all of it. Each body node maps to one pub.leaflet.blocks.* block; see
// leaflet.ts for the conversion in both directions.

export const ALIGNMENTS = ['left', 'center', 'right', 'justify'] as const;
export type Alignment = typeof ALIGNMENTS[number] | null;

const alignAttr = { align: { default: null as Alignment } };
const alignStyle = (node: PMNode) => (node.attrs.align && node.attrs.align !== 'left'
  ? { style: `text-align:${node.attrs.align}` }
  : {});
const parseAlign = (dom: HTMLElement): Alignment => {
  const value = dom.style?.textAlign;
  return (ALIGNMENTS as readonly string[]).includes(value) ? value as Alignment : null;
};

// Paragraph layout for prose: a first-line indent, and line spacing where null
// keeps the editor's default. Only paragraphs carry these.
// Line spacing is a percentage of the font size (115 means 1.15 lines). It is
// a whole number because AT Protocol records can't hold decimals: a PDS
// rejects any record with one, so 1.15 or 1.5 would make every save fail.
export const LINE_HEIGHTS = [115, 150, 200] as const;
export type LineHeight = typeof LINE_HEIGHTS[number] | null;
// Reads a stored percentage, a multiplier (1.15, from documents saved before
// spacing became a percentage), or a CSS line-height ("1.5", "150%").
export const lineHeightFrom = (value: unknown): LineHeight => {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number.parseFloat(value) : Number.NaN;
  if (!Number.isFinite(number) || number <= 0) return null;
  const isPercent = typeof value === 'string' ? value.trim().endsWith('%') : number > 4;
  const percent = Math.round(isPercent ? number : number * 100);
  return (LINE_HEIGHTS as readonly number[]).includes(percent) ? percent as LineHeight : null;
};
const paragraphStyle = (node: PMNode) => {
  const styles: string[] = [];
  if (node.attrs.align && node.attrs.align !== 'left') styles.push(`text-align:${node.attrs.align}`);
  if (node.attrs.indent) styles.push('text-indent:2em');
  if (node.attrs.lineHeight) styles.push(`line-height:${node.attrs.lineHeight / 100}`);
  return styles.length ? { style: styles.join(';') } : {};
};

// Media and embed blocks are atoms edited through node views; their data
// lives entirely in attrs so every change goes through a transaction (and so
// through undo). toDOM is only used for copy/paste and the plain renderer.
const atom = (name: string, attrs: Record<string, { default: unknown }>, toDOM: (node: PMNode) => DOMOutputSpec): NodeSpec => ({
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  attrs: { ...attrs, ...alignAttr },
  toDOM,
  parseDOM: [{
    tag: `div[data-pm-node="${name}"]`,
    getAttrs: (dom) => {
      try {
        const raw = (dom as HTMLElement).getAttribute('data-attrs');
        return raw ? JSON.parse(raw) as Record<string, unknown> : {};
      } catch { return {}; }
    },
  }],
});
const atomDOM = (name: string) => (node: PMNode): DOMOutputSpec => ['div', {
  'data-pm-node': name,
  // Transient upload state never travels through the clipboard.
  'data-attrs': JSON.stringify({ ...node.attrs, uploadId: null }),
}];

const tables = tableNodes({
  tableGroup: 'block',
  cellContent: 'inline*',
  cellAttributes: {},
});

const nodes: Record<string, NodeSpec> = {
  doc: { content: 'title block+' },
  title: {
    content: 'text*',
    marks: '',
    defining: true,
    isolating: true,
    toDOM: () => ['h1', { class: 'editor-title' }, 0],
    parseDOM: [{ tag: 'h1.editor-title' }],
  },
  paragraph: {
    group: 'block',
    content: 'inline*',
    attrs: { ...alignAttr, indent: { default: false }, lineHeight: { default: null as LineHeight } },
    toDOM: (node) => ['p', paragraphStyle(node), 0],
    parseDOM: [{
      tag: 'p',
      getAttrs: (dom) => {
        const el = dom as HTMLElement;
        return { align: parseAlign(el), indent: el.style?.textIndent === '2em', lineHeight: lineHeightFrom(el.style?.lineHeight) };
      },
    }],
  },
  heading: {
    group: 'block',
    content: 'inline*',
    defining: true,
    attrs: { level: { default: 2 }, ...alignAttr },
    toDOM: (node) => [`h${Math.min(6, Math.max(1, node.attrs.level))}`, alignStyle(node), 0],
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
      tag: `h${level}`,
      getAttrs: (dom: HTMLElement | string) => ({ level, align: typeof dom === 'string' ? null : parseAlign(dom) }),
    })),
  },
  // Leaflet quotes are a single run of rich text, so the quote is a textblock
  // rather than a wrapper around paragraphs.
  blockquote: {
    group: 'block',
    content: 'inline*',
    defining: true,
    attrs: { ...alignAttr },
    toDOM: (node) => ['blockquote', alignStyle(node), 0],
    parseDOM: [{ tag: 'blockquote', getAttrs: (dom) => ({ align: parseAlign(dom as HTMLElement) }) }],
  },
  code_block: {
    group: 'block',
    content: 'text*',
    marks: '',
    code: true,
    defining: true,
    attrs: { language: { default: '' }, ...alignAttr },
    toDOM: (node) => ['pre', { 'data-language': node.attrs.language || '' }, ['code', 0]],
    parseDOM: [{
      tag: 'pre',
      preserveWhitespace: 'full',
      getAttrs: (dom) => {
        const element = dom as HTMLElement;
        const fromClass = (element.querySelector('code')?.getAttribute('class') || '').match(/language-([a-zA-Z0-9#+_-]{1,40})/)?.[1];
        return { language: element.getAttribute('data-language') || fromClass || '' };
      },
    }],
  },
  bullet_list: {
    group: 'block',
    content: 'list_item+',
    attrs: { ...alignAttr },
    toDOM: (node) => ['ul', alignStyle(node), 0],
    parseDOM: [{ tag: 'ul' }],
  },
  ordered_list: {
    group: 'block',
    content: 'list_item+',
    attrs: { start: { default: 1 }, ...alignAttr },
    toDOM: (node) => ['ol', { ...(node.attrs.start !== 1 ? { start: node.attrs.start } : {}), ...alignStyle(node) }, 0],
    parseDOM: [{ tag: 'ol', getAttrs: (dom) => ({ start: Number((dom as HTMLElement).getAttribute('start')) || 1 }) }],
  },
  list_item: {
    content: 'paragraph (bullet_list | ordered_list)*',
    defining: true,
    toDOM: () => ['li', 0],
    parseDOM: [{ tag: 'li' }],
  },
  horizontal_rule: {
    group: 'block',
    attrs: { ...alignAttr },
    toDOM: () => ['hr'],
    parseDOM: [{ tag: 'hr' }],
  },
  image: atom('image', {
    // The PDS blob ref ({ $type: 'blob', ref, mimeType, size }) once uploaded.
    blob: { default: null },
    alt: { default: '' },
    width: { default: null },
    height: { default: null },
    // Set while a pasted, dropped or picked file is still uploading; the node
    // view shows a placeholder and swaps in the blob when it lands.
    uploadId: { default: null },
    // An image pasted from a web page, waiting to be copied into the PDS.
    remoteSrc: { default: null },
  }, atomDOM('image')),
  video: atom('video', {
    // An uploaded video: a blob on the author's PDS (cc.coffeencode.docs.video).
    blob: { default: null },
    // An older video, embedded by URL (pub.leaflet.blocks.iframe).
    url: { default: '' },
    alt: { default: '' },
    width: { default: null },
    height: { default: null },
    playback: { default: 'autoplay' },
    storyboard: { default: null },
    uploadId: { default: null },
  }, atomDOM('video')),
  embed: atom('embed', {
    // A website, or a social post when `service` is set (an EmbedService);
    // `url` is then the post's own address, not its embed page.
    service: { default: '' },
    url: { default: '' },
    title: { default: '' },
    height: { default: null },
    width: { default: null },
    ratioHeight: { default: null },
  }, atomDOM('embed')),
  link_card: atom('link_card', {
    url: { default: '' },
    title: { default: '' },
    description: { default: '' },
  }, atomDOM('link_card')),
  button: atom('button', {
    label: { default: '' },
    url: { default: '' },
  }, atomDOM('button')),
  bsky_post: atom('bsky_post', {
    url: { default: '' },
    uri: { default: '' },
    cid: { default: '' },
  }, atomDOM('bsky_post')),
  math: atom('math', { tex: { default: '' } }, atomDOM('math')),
  // Leaflet blocks this editor has no UI for (galleries, polls, raw HTML…)
  // are carried through untouched so editing a draft never drops them.
  unsupported: atom('unsupported', { block: { default: null } }, atomDOM('unsupported')),
  table: {
    ...tables.table,
    attrs: {
      borders: { default: true },
      headerRow: { default: true },
      style: { default: 'default' },
      columnAlignments: { default: [] as string[] },
      ...alignAttr,
    },
    toDOM: (node) => ['table', {
      class: `editor-table${node.attrs.headerRow ? ' editor-table--header' : ''}${node.attrs.borders ? ' editor-table--borders' : ''}${node.attrs.style === 'striped' ? ' editor-table--striped' : ''}`,
    }, ['tbody', 0]],
    parseDOM: [{ tag: 'table' }],
  },
  table_row: tables.table_row,
  table_cell: tables.table_cell,
  table_header: tables.table_header,
  text: { group: 'inline' },
  hard_break: {
    inline: true,
    group: 'inline',
    selectable: false,
    toDOM: () => ['br'],
    parseDOM: [{ tag: 'br' }],
  },
  mention: {
    inline: true,
    group: 'inline',
    atom: true,
    selectable: true,
    attrs: { did: { default: '' }, handle: { default: '' } },
    toDOM: (node) => ['a', {
      class: 'prose-mention draft-mention',
      href: `/user/${node.attrs.did}`,
      'data-mention-did': node.attrs.did,
      'data-mention-handle': node.attrs.handle,
      contenteditable: 'false',
    }, mentionLabel(node.attrs.handle)],
    parseDOM: [{
      tag: 'a[data-mention-did]',
      getAttrs: (dom) => {
        const element = dom as HTMLElement;
        const did = element.getAttribute('data-mention-did') || '';
        if (!/^did:[a-z0-9]+:[a-zA-Z0-9._:%-]+$/.test(did)) return false;
        const handle = element.getAttribute('data-mention-handle') || (element.textContent || '').replace(/^@/, '');
        return { did, handle };
      },
    }],
  },
};

export const mentionLabel = (handle: string) => `@${handle || 'someone'}`;

const marks: Record<string, MarkSpec> = {
  link: {
    attrs: { href: {} },
    inclusive: false,
    toDOM: (mark) => ['a', { href: mark.attrs.href, rel: 'noopener', target: '_blank' }, 0],
    parseDOM: [{
      tag: 'a[href]',
      getAttrs: (dom) => {
        const href = (dom as HTMLElement).getAttribute('href') || '';
        return /^(https?:|mailto:)/i.test(href) ? { href } : false;
      },
    }],
  },
  strong: {
    toDOM: () => ['strong', 0],
    parseDOM: [
      { tag: 'strong' },
      { tag: 'b', getAttrs: (dom) => (dom as HTMLElement).style.fontWeight !== 'normal' && null },
      { style: 'font-weight', getAttrs: (value) => /^(bold(er)?|[6-9]\d{2,})$/.test(value as string) && null },
    ],
  },
  em: {
    toDOM: () => ['em', 0],
    parseDOM: [{ tag: 'i' }, { tag: 'em' }, { style: 'font-style=italic' }],
  },
  underline: {
    toDOM: () => ['u', 0],
    parseDOM: [{ tag: 'u' }, { tag: 'ins' }, { style: 'text-decoration-line=underline' }, { style: 'text-decoration=underline' }],
  },
  strike: {
    toDOM: () => ['s', 0],
    parseDOM: [{ tag: 's' }, { tag: 'strike' }, { tag: 'del' }, { style: 'text-decoration-line=line-through' }, { style: 'text-decoration=line-through' }],
  },
  highlight: {
    toDOM: () => ['mark', 0],
    parseDOM: [{ tag: 'mark' }],
  },
  code: {
    toDOM: () => ['code', 0],
    parseDOM: [{ tag: 'code' }],
  },
};

export const schema = new Schema({ nodes, marks });

export const MEDIA_NODES = ['image', 'video', 'embed', 'link_card', 'button', 'bsky_post', 'math', 'unsupported'] as const;
