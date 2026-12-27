import {
  embedUrl, postUrl, SERVICES, socialEmbedFrom, socialEmbedFromBlock, videoRatio,
} from '../../shared/embeds.ts';
import { Mark, type Node as PMNode } from 'prosemirror-model';
import { ICON_FEATURE, iconFeature, iconFrom, iconText, type IconAttrs } from '../../shared/icons.ts';
import { APP_ORIGIN } from '../config.ts';
import { LEAFLET_FACET, lineHeightFrom } from './leafletFormat.ts';
import { schema, type Alignment } from './schema.ts';

const APP_HOST = new URL(APP_ORIGIN).host;

// Conversion between the editor's ProseMirror document and the Leaflet
// document format stored in drafts and published records
// (pub.leaflet.pages.linearDocument + pub.leaflet.blocks.*). Pure functions —
// no DOM — so they run in the node test suite too.

// Uploaded videos have no Leaflet block, so AT Drive: Docs uses its own.
export const VIDEO_BLOCK = 'cc.coffeencode.docs.video';
export type FacetFeature = Record<string, unknown> & { $type: string };
export type Facet = { index: { byteStart: number; byteEnd: number }; features: FacetFeature[] };
export type LeafletBlock = Record<string, unknown> & { $type: string };
// Paragraph layout rides on the wrapper as extra keys, like alignment does.
// lineHeight is a whole-number percentage (150 = 1.5 lines); see schema.ts.
export type LeafletBlockWrapper = { block: LeafletBlock; alignment?: string; indent?: true; lineHeight?: number };

const DID_PATTERN = /^did:[a-z0-9]+:[a-zA-Z0-9._:%-]+$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const byteLength = (value: string) => encoder.encode(value).length;

const MARK_FEATURES: Record<string, string> = {
  strong: 'bold',
  em: 'italic',
  underline: 'underline',
  strike: 'strikethrough',
  code: 'code',
  highlight: 'highlight',
};
const FEATURE_MARKS: Record<string, string> = Object.fromEntries(
  Object.entries(MARK_FEATURES).map(([mark, feature]) => [feature, mark]),
);

const ALIGN_TO_LEAFLET: Record<string, string> = {
  left: '#textAlignLeft',
  center: '#textAlignCenter',
  right: '#textAlignRight',
  justify: '#textAlignJustify',
};
export const alignmentFromLeaflet = (value: unknown): Alignment => {
  if (typeof value !== 'string') return null;
  const match = value.match(/#textAlign(Left|Center|Right|Justify)$/);
  return match ? match[1].toLowerCase() as Alignment : null;
};

const featureForMark = (mark: Mark): FacetFeature | undefined => {
  if (mark.type.name === 'link') return { $type: `${LEAFLET_FACET}#link`, uri: String(mark.attrs.href) };
  const feature = MARK_FEATURES[mark.type.name];
  return feature ? { $type: `${LEAFLET_FACET}#${feature}` } : undefined;
};
const featureKey = (feature: FacetFeature) => `${feature.$type}|${String(feature.uri ?? feature.did ?? '')}`;

// Rich text: a textblock's inline content → plaintext + facets. Each feature
// gets one facet per contiguous run, so bold that spans an italic word is
// still a single bold facet.
export function richTextFromInline(node: PMNode): { plaintext: string; facets: Facet[] } {
  let plaintext = '';
  const open = new Map<string, { feature: FacetFeature; start: number }>();
  const facets: Facet[] = [];
  const close = (key: string, end: number) => {
    const run = open.get(key);
    if (!run) return;
    open.delete(key);
    if (end > run.start) facets.push({ index: { byteStart: run.start, byteEnd: end }, features: [run.feature] });
  };
  node.forEach((child) => {
    const start = byteLength(plaintext);
    let text = '';
    const features: FacetFeature[] = [];
    if (child.isText) {
      text = child.text || '';
      for (const mark of child.marks) {
        const feature = featureForMark(mark);
        if (feature) features.push(feature);
      }
    } else if (child.type.name === 'hard_break') {
      text = '\n';
    } else if (child.type.name === 'mention' || child.type.name === 'icon') {
      text = child.type.name === 'icon' ? iconText(child.attrs as IconAttrs) : `@${child.attrs.handle || child.attrs.did}`;
      for (const mark of child.marks) {
        const feature = featureForMark(mark);
        if (feature) features.push(feature);
      }
    }
    const keys = new Set(features.map(featureKey));
    for (const key of [...open.keys()]) if (!keys.has(key)) close(key, start);
    for (const feature of features) {
      const key = featureKey(feature);
      if (!open.has(key)) open.set(key, { feature, start });
    }
    plaintext += text;
    if (child.type.name === 'icon') {
      facets.push({ index: { byteStart: start, byteEnd: byteLength(plaintext) }, features: [iconFeature(child.attrs as IconAttrs)] });
    }
    if (child.type.name === 'mention' && DID_PATTERN.test(child.attrs.did)) {
      facets.push({
        index: { byteStart: start, byteEnd: byteLength(plaintext) },
        features: [{ $type: `${LEAFLET_FACET}#didMention`, did: child.attrs.did }],
      });
    }
  });
  const end = byteLength(plaintext);
  for (const key of [...open.keys()]) close(key, end);
  facets.sort((a, b) => a.index.byteStart - b.index.byteStart || a.index.byteEnd - b.index.byteEnd);
  return { plaintext, facets };
}

const isFacet = (value: unknown): value is Facet => {
  const facet = value as Facet;
  return Boolean(facet) && typeof facet === 'object'
    && Number.isInteger(facet.index?.byteStart) && Number.isInteger(facet.index?.byteEnd)
    && Array.isArray(facet.features);
};

// plaintext + facets → inline nodes. Newlines become hard breaks and
// didMention facets become mention chips.
export function inlineFromRichText(plaintext: unknown, rawFacets: unknown): PMNode[] {
  const text = typeof plaintext === 'string' ? plaintext : '';
  if (!text) return [];
  const bytes = encoder.encode(text);
  const facets = (Array.isArray(rawFacets) ? rawFacets : []).filter(isFacet)
    .filter((facet) => facet.index.byteStart >= 0 && facet.index.byteEnd > facet.index.byteStart && facet.index.byteEnd <= bytes.length);
  const boundaries = new Set<number>([0, bytes.length]);
  for (const facet of facets) {
    boundaries.add(facet.index.byteStart);
    boundaries.add(facet.index.byteEnd);
  }
  const order = [...boundaries].sort((a, b) => a - b);
  const out: PMNode[] = [];
  // Mentions and icons: one node each, however many runs their text is cut into.
  const emitted = new Set<Facet>();
  for (let index = 0; index + 1 < order.length; index += 1) {
    const start = order[index];
    const end = order[index + 1];
    const segment = decoder.decode(bytes.slice(start, end));
    const covering = facets.filter((facet) => facet.index.byteStart <= start && facet.index.byteEnd >= end);
    const marks: Mark[] = [];
    let mention: { facet: Facet; did: string } | undefined;
    let icon: { facet: Facet; attrs: IconAttrs } | undefined;
    for (const facet of covering) {
      for (const feature of facet.features) {
        if (!feature || typeof feature.$type !== 'string') continue;
        const name = feature.$type.split('#')[1] || '';
        if (feature.$type === ICON_FEATURE) {
          const attrs = iconFrom(feature);
          if (attrs) icon = { facet, attrs };
        } else if (name === 'link' && typeof feature.uri === 'string' && feature.uri) {
          marks.push(schema.marks.link.create({ href: feature.uri }));
        } else if (name === 'didMention' && typeof feature.did === 'string' && DID_PATTERN.test(feature.did)) {
          mention = { facet, did: feature.did };
        } else if (FEATURE_MARKS[name]) {
          marks.push(schema.marks[FEATURE_MARKS[name]].create());
        }
      }
    }
    if (icon) {
      if (!emitted.has(icon.facet)) out.push(schema.nodes.icon.create(icon.attrs, null, Mark.setFrom(marks)));
      emitted.add(icon.facet);
      continue;
    }
    if (mention) {
      if (emitted.has(mention.facet)) continue;
      emitted.add(mention.facet);
      const label = decoder.decode(bytes.slice(mention.facet.index.byteStart, mention.facet.index.byteEnd));
      out.push(schema.nodes.mention.create({ did: mention.did, handle: label.replace(/^@/, '') }, null, Mark.setFrom(marks)));
      continue;
    }
    const markSet = Mark.setFrom(marks);
    const lines = segment.split('\n');
    lines.forEach((line, lineIndex) => {
      if (lineIndex > 0) out.push(schema.nodes.hard_break.create());
      if (line) out.push(schema.text(line, markSet));
    });
  }
  return out;
}

const positiveInt = (value: unknown) => (Number.isInteger(value) && (value as number) > 0 ? value as number : null);
const ratio = (value: unknown) => {
  const record = value as { width?: unknown; height?: unknown } | undefined;
  const width = positiveInt(record?.width);
  const height = positiveInt(record?.height);
  return width && height ? { width, height } : null;
};

// Video blocks round-trip as pub.leaflet.blocks.iframe; those pointing at a
// /video/ path or a video file extension are uploaded videos, every other
// iframe is a website embed.
export function isVideoEmbedUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return false;
    return url.pathname.startsWith('/video/') || /\.(mp4|webm|mov|m4v|ogv|mpg|3gp|3g2)$/i.test(url.pathname);
  } catch { return false; }
}

const storyboardFrom = (value: unknown) => {
  const sb = value as Record<string, unknown> | undefined;
  if (!sb || typeof sb.sprite !== 'string') return null;
  if (![sb.interval, sb.width, sb.height, sb.cols, sb.rows, sb.frames].every((item) => typeof item === 'number' && item > 0)) return null;
  const out: Record<string, unknown> = {
    sprite: sb.sprite,
    interval: sb.interval,
    width: sb.width,
    height: sb.height,
    cols: sb.cols,
    rows: sb.rows,
    frames: sb.frames,
  };
  if (Number.isInteger(sb.displayWidth) && (sb.displayWidth as number) > 0 && (sb.displayWidth as number) <= (sb.width as number)) out.displayWidth = sb.displayWidth;
  if (Number.isInteger(sb.displayHeight) && (sb.displayHeight as number) > 0 && (sb.displayHeight as number) <= (sb.height as number)) out.displayHeight = sb.displayHeight;
  return out;
};

const listItemsFromLeaflet = (children: unknown, ordered: boolean): PMNode[] => {
  if (!Array.isArray(children)) return [];
  return children.flatMap((raw) => {
    const item = raw as {
      content?: Record<string, unknown>;
      children?: unknown;
      orderedListChildren?: { children?: unknown };
      unorderedListChildren?: { children?: unknown };
    };
    if (!item || typeof item !== 'object') return [];
    const content = item.content && typeof item.content === 'object' ? item.content : {};
    const paragraph = schema.nodes.paragraph.create(null, inlineFromRichText(content.plaintext, content.facets));
    const nested: PMNode[] = [];
    const sameType = listItemsFromLeaflet(item.children, ordered);
    if (sameType.length) nested.push((ordered ? schema.nodes.ordered_list : schema.nodes.bullet_list).create(null, sameType));
    const orderedChildren = listItemsFromLeaflet(item.orderedListChildren?.children, true);
    if (orderedChildren.length) nested.push(schema.nodes.ordered_list.create(null, orderedChildren));
    const bulletChildren = listItemsFromLeaflet(item.unorderedListChildren?.children, false);
    if (bulletChildren.length) nested.push(schema.nodes.bullet_list.create(null, bulletChildren));
    return [schema.nodes.list_item.create(null, [paragraph, ...nested])];
  });
};

// One Leaflet block (plus its wrapper alignment) → one editor node.
export function nodeFromLeafletBlock(raw: unknown, alignmentValue?: unknown): PMNode | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const block = raw as Record<string, unknown>;
  const $type = typeof block.$type === 'string' ? block.$type : '';
  const kind = $type.startsWith('pub.leaflet.blocks.') ? $type.slice('pub.leaflet.blocks.'.length) : '';
  const align = alignmentFromLeaflet(alignmentValue);
  const str = (value: unknown) => (typeof value === 'string' ? value : '');
  if ($type === VIDEO_BLOCK) {
    if (!block.video || typeof block.video !== 'object') return undefined;
    const dims = ratio(block.aspectRatio);
    return schema.nodes.video.create({
      blob: block.video, alt: str(block.alt), width: dims?.width ?? null, height: dims?.height ?? null, playback: 'controls', align,
    });
  }
  switch (kind) {
    case 'text':
      return schema.nodes.paragraph.create({ align }, inlineFromRichText(block.plaintext, block.facets));
    case 'header': {
      const level = Number.isInteger(block.level) ? Math.min(6, Math.max(1, block.level as number)) : 2;
      return schema.nodes.heading.create({ level, align }, inlineFromRichText(block.plaintext, block.facets));
    }
    case 'blockquote':
      return schema.nodes.blockquote.create({ align }, inlineFromRichText(block.plaintext, block.facets));
    case 'code': {
      const text = str(block.plaintext);
      return schema.nodes.code_block.create({ language: str(block.language), align }, text ? schema.text(text) : null);
    }
    case 'unorderedList': case 'orderedList': {
      const ordered = kind === 'orderedList';
      const items = listItemsFromLeaflet(block.children, ordered);
      if (!items.length) return undefined;
      return ordered
        ? schema.nodes.ordered_list.create({ start: positiveInt(block.startIndex) ?? 1, align }, items)
        : schema.nodes.bullet_list.create({ align }, items);
    }
    case 'horizontalRule':
      return schema.nodes.horizontal_rule.create({ align });
    case 'image': {
      const dims = ratio(block.aspectRatio);
      return schema.nodes.image.create({
        blob: block.image && typeof block.image === 'object' ? block.image : null,
        alt: str(block.alt),
        width: dims?.width ?? null,
        height: dims?.height ?? null,
        align,
      });
    }
    case 'iframe': {
      const url = str(block.url);
      const dims = ratio(block.aspectRatio);
      if (isVideoEmbedUrl(url)) {
        return schema.nodes.video.create({
          url,
          alt: block.title === 'Embedded video' ? '' : str(block.title),
          width: dims?.width ?? null,
          height: dims?.height ?? null,
          playback: block.playback === 'controls' ? 'controls' : 'autoplay',
          storyboard: storyboardFrom(block.storyboard),
          align,
        });
      }
      if (!url) return undefined;
      const social = socialEmbedFromBlock(block);
      const height = Number.isInteger(block.height) && (block.height as number) >= 16 && (block.height as number) <= 1600 ? block.height as number : null;
      if (social) return schema.nodes.embed.create({ service: social.service, url: postUrl(social), height, align });
      return schema.nodes.embed.create({
        url,
        title: block.title === 'Embedded website' ? '' : str(block.title),
        height,
        width: dims?.width ?? null,
        ratioHeight: dims?.height ?? null,
        align,
      });
    }
    case 'website':
      return schema.nodes.link_card.create({ url: str(block.src), title: str(block.title), description: str(block.description), align });
    case 'button':
      return schema.nodes.button.create({ label: str(block.text), url: str(block.url), align });
    case 'bskyPost': {
      const ref = block.postRef as { uri?: unknown; cid?: unknown } | undefined;
      const uri = str(ref?.uri);
      return schema.nodes.bsky_post.create({ url: uri, uri, cid: str(ref?.cid), align });
    }
    case 'math':
      return schema.nodes.math.create({ tex: str(block.tex), align });
    case 'table': {
      const rows = Array.isArray(block.rows) ? block.rows : [];
      const width = Math.max(1, ...rows.map((row) => (Array.isArray((row as { cells?: unknown })?.cells) ? ((row as { cells: unknown[] }).cells.length) : 0)));
      const rowNodes = rows.map((row) => {
        const cells = Array.isArray((row as { cells?: unknown })?.cells) ? (row as { cells: unknown[] }).cells : [];
        const cellNodes: PMNode[] = [];
        for (let column = 0; column < width; column += 1) {
          const cell = (cells[column] || {}) as { plaintext?: unknown; facets?: unknown };
          cellNodes.push(schema.nodes.table_cell.create(null, inlineFromRichText(cell.plaintext, cell.facets)));
        }
        return schema.nodes.table_row.create(null, cellNodes);
      });
      if (!rowNodes.length) return undefined;
      const alignments = Array.isArray(block.columnAlignments)
        ? block.columnAlignments.map((value) => (value === 'center' || value === 'right' ? value : 'left'))
        : [];
      return schema.nodes.table.create({
        borders: block.borders !== false,
        headerRow: block.headerRow === true,
        style: block.style === 'striped' ? 'striped' : 'default',
        columnAlignments: alignments,
        align,
      }, rowNodes);
    }
    default:
      return $type ? schema.nodes.unsupported.create({ block, align }) : undefined;
  }
}

// A whole Leaflet document → the editor document.
export function docFromLeaflet(document: unknown): PMNode {
  const doc = (document && typeof document === 'object' ? document : {}) as Record<string, unknown>;
  const title = typeof doc.title === 'string' && doc.title !== 'Untitled' ? doc.title : '';
  const pages = Array.isArray(doc.pages) ? doc.pages : [];
  const linear = pages.find((page) => Boolean(page) && typeof page === 'object'
    && (page as Record<string, unknown>).$type === 'pub.leaflet.pages.linearDocument'
    && Array.isArray((page as Record<string, unknown>).blocks)) as { blocks: unknown[] } | undefined;
  const blocks: PMNode[] = [];
  for (const wrapper of linear?.blocks || []) {
    const entry = wrapper as { block?: unknown; alignment?: unknown; indent?: unknown; lineHeight?: unknown } | undefined;
    let node = nodeFromLeafletBlock(entry?.block, entry?.alignment);
    if (node?.type === schema.nodes.paragraph) {
      node = node.type.create({ ...node.attrs, indent: entry?.indent === true, lineHeight: lineHeightFrom(entry?.lineHeight) }, node.content);
    }
    if (node) blocks.push(node);
  }
  if (!blocks.length) blocks.push(schema.nodes.paragraph.create());
  return schema.nodes.doc.create(null, [
    schema.nodes.title.create(null, title ? schema.text(title) : null),
    ...blocks,
  ]);
}

const withFacets = (out: Record<string, unknown>, facets: Facet[]) => {
  if (facets.length) out.facets = facets;
  return out as LeafletBlock;
};

const listItemsToLeaflet = (list: PMNode): Record<string, unknown>[] => {
  const items: Record<string, unknown>[] = [];
  list.forEach((item) => {
    let content: Record<string, unknown> | undefined;
    const children: Record<string, unknown>[] = [];
    item.forEach((child) => {
      if (child.type.name === 'paragraph' && !content) {
        const { plaintext, facets } = richTextFromInline(child);
        content = withFacets({ $type: 'pub.leaflet.blocks.text', plaintext }, facets);
      } else if (child.type.name === 'bullet_list' || child.type.name === 'ordered_list') {
        children.push(...listItemsToLeaflet(child));
      }
    });
    const plaintext = String(content?.plaintext ?? '');
    if (!plaintext.trim() && !children.length) return;
    items.push({ content: content || { $type: 'pub.leaflet.blocks.text', plaintext: '' }, ...(children.length ? { children } : {}) });
  });
  return items;
};

// One editor node → one Leaflet block, or undefined when the block is still
// empty or incomplete (an image that hasn't uploaded, a button with no link).
export function leafletBlockFromNode(node: PMNode): LeafletBlock | undefined {
  const attrs = node.attrs;
  switch (node.type.name) {
    case 'paragraph': {
      const { plaintext, facets } = richTextFromInline(node);
      return withFacets({ $type: 'pub.leaflet.blocks.text', plaintext }, facets);
    }
    case 'heading': {
      const { plaintext, facets } = richTextFromInline(node);
      return withFacets({ $type: 'pub.leaflet.blocks.header', level: attrs.level || 2, plaintext }, facets);
    }
    case 'blockquote': {
      const { plaintext, facets } = richTextFromInline(node);
      return withFacets({ $type: 'pub.leaflet.blocks.blockquote', plaintext }, facets);
    }
    case 'code_block': {
      const out: Record<string, unknown> = { $type: 'pub.leaflet.blocks.code', plaintext: node.textContent };
      const language = String(attrs.language || '').trim();
      if (language) out.language = language;
      return out as LeafletBlock;
    }
    case 'bullet_list': case 'ordered_list': {
      const children = listItemsToLeaflet(node);
      if (!children.length) return undefined;
      const ordered = node.type.name === 'ordered_list';
      const out: Record<string, unknown> = { $type: `pub.leaflet.blocks.${ordered ? 'orderedList' : 'unorderedList'}`, children };
      if (ordered && Number.isInteger(attrs.start) && attrs.start !== 1) out.startIndex = attrs.start;
      return out as LeafletBlock;
    }
    case 'horizontal_rule':
      return { $type: 'pub.leaflet.blocks.horizontalRule' };
    case 'image': {
      if (!attrs.blob || !attrs.width || !attrs.height) return undefined;
      const out: Record<string, unknown> = {
        $type: 'pub.leaflet.blocks.image',
        image: attrs.blob,
        aspectRatio: { width: attrs.width, height: attrs.height },
      };
      const alt = String(attrs.alt || '').trim();
      if (alt) out.alt = alt;
      return out as LeafletBlock;
    }
    case 'video': {
      if (attrs.blob) {
        const out: Record<string, unknown> = { $type: VIDEO_BLOCK, video: attrs.blob };
        if (attrs.width && attrs.height) out.aspectRatio = { width: attrs.width, height: attrs.height };
        const alt = String(attrs.alt || '').trim();
        if (alt) out.alt = alt;
        return out as LeafletBlock;
      }
      if (!attrs.url) return undefined;
      const out: Record<string, unknown> = { $type: 'pub.leaflet.blocks.iframe', url: attrs.url };
      if (attrs.width && attrs.height) out.aspectRatio = { width: attrs.width, height: attrs.height };
      out.title = String(attrs.alt || '').trim() || 'Embedded video';
      out.playback = attrs.playback === 'controls' ? 'controls' : 'autoplay';
      if (attrs.storyboard) {
        // Storyboards from before intervals moved to integer milliseconds
        // carry seconds; ATProto records cannot hold floats.
        const storyboard = { ...(attrs.storyboard as Record<string, unknown>) };
        const interval = Number(storyboard.interval);
        storyboard.interval = interval <= 30 ? Math.round(interval * 1000) : Math.round(interval);
        out.storyboard = storyboard;
      }
      return out as LeafletBlock;
    }
    case 'embed': {
      const url = String(attrs.url || '').trim();
      if (!url) return undefined;
      const hasHeight = Number.isInteger(attrs.height) && attrs.height >= 16 && attrs.height <= 1600;
      if (attrs.service) {
        const social = socialEmbedFrom(url, attrs.service);
        // A link that isn't a post can't be embedded; keep it as a link card.
        if (!social) return /^https?:\/\//i.test(url) ? { $type: 'pub.leaflet.blocks.website', src: url } : undefined;
        const ratio = videoRatio(social);
        return {
          $type: 'pub.leaflet.blocks.iframe',
          url: embedUrl(social),
          title: SERVICES[social.service].label,
          ...(hasHeight ? { height: attrs.height } : ratio ? { aspectRatio: ratio } : {}),
        };
      }
      const out: Record<string, unknown> = {
        $type: 'pub.leaflet.blocks.iframe',
        url,
        title: String(attrs.title || '').trim() || 'Embedded website',
      };
      if (hasHeight) out.height = attrs.height;
      else if (attrs.width && attrs.ratioHeight) out.aspectRatio = { width: attrs.width, height: attrs.ratioHeight };
      return out as LeafletBlock;
    }
    case 'link_card': {
      const url = String(attrs.url || '').trim();
      if (!url) return undefined;
      const out: Record<string, unknown> = { $type: 'pub.leaflet.blocks.website', src: url };
      const title = String(attrs.title || '').trim();
      const description = String(attrs.description || '').trim();
      if (title) out.title = title;
      if (description) out.description = description;
      return out as LeafletBlock;
    }
    case 'button': {
      const label = String(attrs.label || '').trim();
      const url = String(attrs.url || '').trim();
      if (!label || !url) return undefined;
      return { $type: 'pub.leaflet.blocks.button', text: label, url };
    }
    case 'bsky_post': {
      if (!attrs.uri || !attrs.cid) return undefined;
      return { $type: 'pub.leaflet.blocks.bskyPost', postRef: { uri: attrs.uri, cid: attrs.cid }, clientHost: APP_HOST };
    }
    case 'math': {
      const tex = String(attrs.tex || '').trim();
      return tex ? { $type: 'pub.leaflet.blocks.math', tex } : undefined;
    }
    case 'table': {
      const rows: Array<{ cells: Array<Record<string, unknown>> }> = [];
      node.forEach((row) => {
        const cells: Array<Record<string, unknown>> = [];
        row.forEach((cell) => {
          const { plaintext, facets } = richTextFromInline(cell);
          cells.push(withFacets({ plaintext }, facets));
        });
        rows.push({ cells });
      });
      const out: Record<string, unknown> = {
        $type: 'pub.leaflet.blocks.table',
        rows,
        headerRow: Boolean(attrs.headerRow),
        borders: Boolean(attrs.borders),
        style: attrs.style === 'striped' ? 'striped' : 'default',
      };
      const alignments = (attrs.columnAlignments as string[] | undefined) || [];
      const columns = rows[0]?.cells.length || 0;
      if (alignments.some((value) => value && value !== 'left')) {
        out.columnAlignments = Array.from({ length: columns }, (_, index) => alignments[index] || 'left');
      }
      return out as LeafletBlock;
    }
    case 'unsupported':
      return attrs.block && typeof attrs.block === 'object' ? attrs.block as LeafletBlock : undefined;
    default:
      return undefined;
  }
}

export function leafletBlocksFromDoc(doc: PMNode): LeafletBlockWrapper[] {
  const out: LeafletBlockWrapper[] = [];
  doc.forEach((node) => {
    if (node.type.name === 'title') return;
    const block = leafletBlockFromNode(node);
    if (!block) return;
    const align = node.attrs.align as Alignment;
    const layout = node.type === schema.nodes.paragraph
      ? { ...(node.attrs.indent ? { indent: true as const } : {}), ...(node.attrs.lineHeight ? { lineHeight: node.attrs.lineHeight as number } : {}) }
      : {};
    out.push({ block, ...(align && align !== 'left' ? { alignment: ALIGN_TO_LEAFLET[align] } : {}), ...layout });
  });
  return out;
}

export const docTitle = (doc: PMNode) => doc.firstChild?.type.name === 'title' ? doc.firstChild.textContent.trim() : '';

// The document as it's saved.
export const leafletDocument = (doc: PMNode, author: string): Record<string, unknown> => ({
  $type: 'pub.leaflet.document',
  author,
  title: docTitle(doc) || 'Untitled',
  pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: leafletBlocksFromDoc(doc) }],
});
