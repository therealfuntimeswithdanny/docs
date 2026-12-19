import { draftEscapeHtml as esc } from '../html.ts';
import { LEAFLET_FACET, type Facet } from './leaflet.ts';
import { lineHeightFrom } from './schema.ts';

// Renders a Leaflet document to preview HTML — used by the side-by-side
// preview and the version history viewer. Images are emitted with a
// data-blob-cid placeholder and filled in by hydratePreviewImages.

export function richTextToHtml(plaintext: string, facets?: unknown): string {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const bytes = encoder.encode(plaintext);
  const boundaries = new Set<number>([0, bytes.length]);
  const valid: Facet[] = [];
  for (const facet of Array.isArray(facets) ? facets as Facet[] : []) {
    const { byteStart, byteEnd } = facet?.index || {};
    if (!Number.isInteger(byteStart) || !Number.isInteger(byteEnd)
      || byteStart < 0 || byteEnd <= byteStart || byteEnd > bytes.length
      || !Array.isArray(facet.features)) continue;
    valid.push(facet);
    boundaries.add(byteStart);
    boundaries.add(byteEnd);
  }
  const order = [...boundaries].sort((a, b) => a - b);
  let html = '';
  for (let index = 0; index + 1 < order.length; index += 1) {
    const start = order[index];
    const end = order[index + 1];
    let segment = esc(decoder.decode(bytes.slice(start, end))).replace(/\n/g, '<br>');
    const active = new Set<string>();
    let link: string | undefined;
    let mentionDid: string | undefined;
    for (const facet of valid) {
      if (facet.index.byteStart <= start && facet.index.byteEnd >= end) {
        for (const feature of facet.features) {
          active.add(feature.$type);
          if (feature.$type === `${LEAFLET_FACET}#link` && typeof feature.uri === 'string') link = feature.uri;
          if (feature.$type === `${LEAFLET_FACET}#didMention` && typeof feature.did === 'string') mentionDid = feature.did;
        }
      }
    }
    if (active.has(`${LEAFLET_FACET}#bold`)) segment = `<strong>${segment}</strong>`;
    if (active.has(`${LEAFLET_FACET}#italic`)) segment = `<em>${segment}</em>`;
    if (active.has(`${LEAFLET_FACET}#underline`)) segment = `<u>${segment}</u>`;
    if (active.has(`${LEAFLET_FACET}#strikethrough`)) segment = `<s>${segment}</s>`;
    if (active.has(`${LEAFLET_FACET}#highlight`)) segment = `<mark>${segment}</mark>`;
    if (active.has(`${LEAFLET_FACET}#code`)) segment = `<code>${segment}</code>`;
    if (mentionDid) segment = `<a class="prose-mention" href="https://bsky.app/profile/${esc(mentionDid)}" target="_blank" rel="noopener">${segment}</a>`;
    else if (link && /^(https?:|mailto:)/i.test(link)) segment = `<a href="${esc(link)}" target="_blank" rel="noopener">${segment}</a>`;
    html += segment;
  }
  return html;
}

type Block = Record<string, unknown>;
const str = (value: unknown) => (typeof value === 'string' ? value : '');

const listHtml = (block: Block, ordered: boolean): string => {
  const tag = ordered ? 'ol' : 'ul';
  const items = (Array.isArray(block.children) ? block.children : []).map((raw) => {
    const item = raw as { content?: Block; children?: unknown };
    const content = item?.content || {};
    const nested = Array.isArray(item?.children) && item.children.length ? listHtml({ children: item.children }, ordered) : '';
    return `<li>${richTextToHtml(str(content.plaintext), content.facets)}${nested}</li>`;
  }).join('');
  const start = ordered && Number.isInteger(block.startIndex) ? ` start="${block.startIndex}"` : '';
  return `<${tag}${start}>${items}</${tag}>`;
};

// A paragraph's layout from its block wrapper: first-line indent and line
// spacing (a percentage; see schema.ts), as the editor shows them.
export type ParagraphLayout = { indent?: unknown; lineHeight?: unknown };

export const paragraphCss = (alignment: string | undefined, layout: ParagraphLayout = {}) => {
  const styles: string[] = [];
  const alignMatch = (alignment || '').match(/#textAlign(Center|Right|Justify)$/);
  if (alignMatch) styles.push(`text-align:${alignMatch[1].toLowerCase()}`);
  if (layout.indent === true) styles.push('text-indent:2em');
  const lineHeight = lineHeightFrom(layout.lineHeight);
  if (lineHeight) styles.push(`line-height:${lineHeight / 100}`);
  return styles.join(';');
};

export function blockToHtml(block: Block, alignment?: string, layout?: ParagraphLayout): string {
  const type = str(block.$type).replace('pub.leaflet.blocks.', '');
  const alignMatch = (alignment || '').match(/#textAlign(Center|Right|Justify)$/);
  const align = alignMatch ? ` style="text-align:${alignMatch[1].toLowerCase()}"` : '';
  switch (type) {
    case 'text': {
      const style = paragraphCss(alignment, layout);
      return `<p${style ? ` style="${style}"` : ''}>${richTextToHtml(str(block.plaintext), block.facets)}</p>`;
    }
    case 'header': {
      const level = Math.min(3, Math.max(1, Number(block.level) || 2));
      return `<h${level}${align}>${richTextToHtml(str(block.plaintext), block.facets)}</h${level}>`;
    }
    case 'blockquote': return `<blockquote${align}>${richTextToHtml(str(block.plaintext), block.facets)}</blockquote>`;
    case 'code': return `<pre><code>${esc(str(block.plaintext))}</code></pre>`;
    case 'unorderedList': return listHtml(block, false);
    case 'orderedList': return listHtml(block, true);
    case 'horizontalRule': return '<hr>';
    case 'image': {
      const cid = str((block.image as { ref?: { $link?: unknown } } | undefined)?.ref?.$link);
      const ratio = block.aspectRatio as { width?: number; height?: number } | undefined;
      const style = ratio?.width && ratio.height ? ` style="aspect-ratio:${ratio.width}/${ratio.height}"` : '';
      const alt = str(block.alt);
      return `<figure${align}><img data-blob-cid="${esc(cid)}" alt="${esc(alt)}"${style}>${alt ? `<figcaption>${esc(alt)}</figcaption>` : ''}</figure>`;
    }
    case 'cc.coffeencode.docs.video': {
      const cid = str((block.video as { ref?: { $link?: unknown } } | undefined)?.ref?.$link);
      const ratio = block.aspectRatio as { width?: number; height?: number } | undefined;
      const style = ratio?.width && ratio.height ? ` style="aspect-ratio:${ratio.width}/${ratio.height}"` : '';
      const alt = str(block.alt);
      return `<figure${align}><video data-blob-cid="${esc(cid)}" controls preload="metadata" playsinline${alt ? ` aria-label="${esc(alt)}"` : ''}${style}></video>${alt ? `<figcaption>${esc(alt)}</figcaption>` : ''}</figure>`;
    }
    case 'iframe': {
      const url = str(block.url);
      if (!/^https:\/\//i.test(url)) return '';
      if (/\/video\/|\.(mp4|webm|mov|m4v|ogv)$/i.test(url)) {
        const title = str(block.title);
        return `<figure><video src="${esc(url)}" controls preload="metadata" playsinline></video>${title && title !== 'Embedded video' ? `<figcaption>${esc(title)}</figcaption>` : ''}</figure>`;
      }
      const height = Number.isInteger(block.height) ? `height:${block.height}px;` : 'aspect-ratio:16/9;height:auto;';
      return `<iframe class="draft-preview__embed-frame" title="${esc(str(block.title) || 'Embedded website')}" src="${esc(url)}" sandbox="allow-scripts allow-forms allow-presentation" referrerpolicy="no-referrer" loading="lazy" style="width:100%;${height}"></iframe>`;
    }
    case 'website': {
      const url = str(block.src);
      return `<a class="draft-preview__card" href="${esc(/^https?:/i.test(url) ? url : '#')}" target="_blank" rel="noopener"><strong>${esc(str(block.title) || url)}</strong>${block.description ? `<span>${esc(str(block.description))}</span>` : ''}<span>${esc(url)}</span></a>`;
    }
    case 'button': {
      const url = str(block.url);
      return `<p${align}><a class="draft-preview__button" href="${esc(/^https?:/i.test(url) ? url : '#')}" target="_blank" rel="noopener">${esc(str(block.text) || 'Button')}</a></p>`;
    }
    case 'bskyPost': {
      const uri = str((block.postRef as { uri?: unknown } | undefined)?.uri);
      const match = uri.match(/^at:\/\/(did:[^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/);
      if (!match) return '<div class="draft-preview__embed"><i class="fa-brands fa-bluesky" aria-hidden="true"></i> Bluesky post</div>';
      const embedId = `ccbsky${Math.random().toString(36).slice(2, 10)}`;
      const src = `https://embed.bsky.app/embed/${match[1]}/app.bsky.feed.post/${match[2]}?colorMode=system&id=${embedId}`;
      return `<figure class="prose-bsky-embed"><iframe data-bluesky-id="${embedId}" src="${esc(src)}" scrolling="no" loading="lazy" title="Embedded Bluesky post" style="border:0;display:block;width:100%;height:220px;overflow:hidden"></iframe></figure>`;
    }
    case 'math': return `<div class="draft-preview__math">${esc(str(block.tex))}</div>`;
    case 'table': {
      const rows = Array.isArray(block.rows) ? block.rows as Array<{ cells?: Array<{ plaintext?: unknown; facets?: unknown }> }> : [];
      const alignments = Array.isArray(block.columnAlignments) ? block.columnAlignments as string[] : [];
      const classes = ['prose-table', block.borders === false ? 'prose-table--borderless' : '', block.style === 'striped' ? 'prose-table--striped' : ''].filter(Boolean).join(' ');
      const body = rows.map((row, rowIndex) => {
        const tag = rowIndex === 0 && block.headerRow ? 'th' : 'td';
        const cells = (row.cells || []).map((cell, column) => {
          const cellAlign = alignments[column] === 'center' || alignments[column] === 'right' ? ` style="text-align:${alignments[column]}"` : '';
          return `<${tag}${cellAlign}>${richTextToHtml(str(cell.plaintext), cell.facets)}</${tag}>`;
        }).join('');
        return `<tr>${cells}</tr>`;
      }).join('');
      return `<div class="prose-table-wrap"><table class="${classes}"><tbody>${body}</tbody></table></div>`;
    }
    default: return '';
  }
}

export function documentToHtml(document: Record<string, unknown>, extras: { coverUrl?: string; sourcesHtml?: string } = {}): string {
  const parts: string[] = [];
  if (extras.coverUrl) parts.push(`<img class="draft-preview__cover" src="${esc(extras.coverUrl)}" alt="">`);
  parts.push(`<h1 class="draft-preview__title">${esc(str(document.title) || 'Untitled')}</h1>`);
  const pages = Array.isArray(document.pages) ? document.pages as Array<{ blocks?: Array<{ block?: Block; alignment?: string } & ParagraphLayout> }> : [];
  const body = (pages[0]?.blocks || []).map((wrapper) => (wrapper?.block ? blockToHtml(wrapper.block, wrapper.alignment, wrapper) : '')).join('');
  parts.push(body || '<p class="draft-preview__empty">Start writing to see a preview.</p>');
  if (extras.sourcesHtml) parts.push(extras.sourcesHtml);
  return parts.join('');
}

export function hydratePreviewImages(root: HTMLElement, blobUrl: (cid: string, element: HTMLImageElement | HTMLVideoElement) => Promise<string | undefined>) {
  root.querySelectorAll<HTMLImageElement | HTMLVideoElement>('img[data-blob-cid], video[data-blob-cid]').forEach((img) => {
    const cid = img.dataset.blobCid || '';
    if (!cid) return;
    void blobUrl(cid, img).then((url) => { if (url) img.src = url; });
  });
}
