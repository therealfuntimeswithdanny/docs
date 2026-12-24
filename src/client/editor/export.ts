import { postUrl, SERVICES, socialEmbedFromBlock } from '../../shared/embeds.ts';
import type { ILevelsOptions, INumberingOptions } from 'docx';
import { draftEscapeHtml as esc } from '../html.ts';
import { ICON_FEATURE, iconFrom, iconFromElement, iconLabel, type IconAttrs } from '../../shared/icons.ts';
import type { IconImage } from '../icons/kit.ts';
import type { Facet } from './leaflet.ts';
import { LEAFLET_FACET, lineHeightFrom, type LineHeight } from './leafletFormat.ts';
import { blockToHtml } from './preview.ts';

// Downloads: Markdown, a standalone web page and Word (.docx), all built from
// the Leaflet-shaped document the editor saves. PDF goes through the
// browser's print dialog (see the print styles in app.css).

type Block = Record<string, unknown>;
type LeafletDoc = { title?: unknown; pages?: unknown };
const str = (value: unknown) => (typeof value === 'string' ? value : '');

export type Segment = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  highlight?: boolean;
  link?: string;
  icon?: IconAttrs;
};

// Draws an icon for a download (see icons/kit.ts). Without one, or if the icon
// can't be drawn, downloads show its ":name:".
export type DrawIcon = (icon: IconAttrs) => Promise<IconImage | undefined>;

// Splits Leaflet rich text into runs that share the same formatting.
export function richTextSegments(plaintext: string, facets?: unknown): Segment[] {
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
  const segments: Segment[] = [];
  const emitted = new Set<Facet>();
  for (let index = 0; index + 1 < order.length; index += 1) {
    const start = order[index];
    const end = order[index + 1];
    const segment: Segment = { text: decoder.decode(bytes.slice(start, end)) };
    let iconFacet: Facet | undefined;
    for (const facet of valid) {
      if (facet.index.byteStart > start || facet.index.byteEnd < end) continue;
      for (const feature of facet.features) {
        switch (feature.$type) {
          case `${LEAFLET_FACET}#bold`: segment.bold = true; break;
          case `${LEAFLET_FACET}#italic`: segment.italic = true; break;
          case `${LEAFLET_FACET}#underline`: segment.underline = true; break;
          case `${LEAFLET_FACET}#strikethrough`: segment.strike = true; break;
          case `${LEAFLET_FACET}#code`: segment.code = true; break;
          case `${LEAFLET_FACET}#highlight`: segment.highlight = true; break;
          case `${LEAFLET_FACET}#link`: if (typeof feature.uri === 'string') segment.link = feature.uri; break;
          case `${LEAFLET_FACET}#didMention`: if (typeof feature.did === 'string') segment.link = `https://bsky.app/profile/${feature.did}`; break;
          case ICON_FEATURE: segment.icon = iconFrom(feature); if (segment.icon) iconFacet = facet; break;
          default: break;
        }
      }
    }
    if (iconFacet) {
      if (emitted.has(iconFacet)) continue;
      emitted.add(iconFacet);
    }
    if (segment.text) segments.push(segment);
  }
  return segments;
}

// Each block with its wrapper's layout: alignment, and for paragraphs a
// first-line indent and line spacing (a percentage, as in schema.ts).
export type BlockEntry = { block: Block; alignment?: string; indent: boolean; lineHeight: LineHeight };

export const blocksOf = (document: LeafletDoc): BlockEntry[] => {
  const pages = Array.isArray(document.pages) ? document.pages as Array<{ blocks?: unknown }> : [];
  const blocks = Array.isArray(pages[0]?.blocks) ? pages[0].blocks as Array<{ block?: Block; alignment?: string; indent?: unknown; lineHeight?: unknown }> : [];
  return blocks.flatMap((wrapper) => (wrapper?.block ? [{
    block: wrapper.block,
    alignment: wrapper.alignment,
    indent: wrapper.indent === true,
    lineHeight: lineHeightFrom(wrapper.lineHeight),
  }] : []));
};

export const fileName = (title: string, extension: string) => {
  const base = title.trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled document';
  return `${base}.${extension}`;
};

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// --- Markdown ---

const escapeMarkdown = (text: string) => text.replace(/([\\`*_[\]#<>|~])/g, '\\$1');

// Each icon in a document that could be drawn, by its attributes.
export type IconImages = Map<string, IconImage>;
const iconKey = (icon: IconAttrs) => JSON.stringify(icon);
export async function drawIcons(document: unknown, draw?: DrawIcon): Promise<IconImages> {
  const found = new Map<string, IconAttrs>();
  const walk = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    const icon = (value as Block).$type === ICON_FEATURE ? iconFrom(value) : undefined;
    if (icon) found.set(iconKey(icon), icon);
    for (const child of Object.values(value)) walk(child);
  };
  if (draw) walk(document);
  const images: IconImages = new Map();
  await Promise.all([...found].map(async ([key, icon]) => {
    const image = await draw!(icon);
    if (image) images.set(key, image);
  }));
  return images;
}

export function richTextToMarkdown(plaintext: string, facets?: unknown, icons?: IconImages): string {
  return richTextSegments(plaintext, facets).map((segment) => {
    const image = segment.icon && icons?.get(iconKey(segment.icon));
    if (image) {
      const picture = `![${iconLabel(segment.icon!)}](${image.dataUrl})`;
      return segment.link && /^(https?:|mailto:)/i.test(segment.link) ? `[${picture}](${segment.link.replace(/\)/g, '%29')})` : picture;
    }
    if (segment.code) return `\`${segment.text.replace(/`/g, '​`')}\``;
    // Markdown emphasis can't start or end with whitespace: keep it outside.
    const lead = segment.text.match(/^\s*/)?.[0] || '';
    const trail = segment.text.slice(lead.length).match(/\s*$/)?.[0] || '';
    const core = segment.text.slice(lead.length, segment.text.length - trail.length);
    if (!core) return segment.text;
    let out = escapeMarkdown(core).replace(/\n/g, '  \n');
    if (segment.strike) out = `~~${out}~~`;
    if (segment.italic) out = `*${out}*`;
    if (segment.bold) out = `**${out}**`;
    if (segment.highlight) out = `<mark>${out}</mark>`;
    if (segment.underline) out = `<u>${out}</u>`;
    if (segment.link && /^(https?:|mailto:)/i.test(segment.link)) out = `[${out}](${segment.link.replace(/\)/g, '%29')})`;
    return `${lead}${out}${trail}`;
  }).join('');
}

const listToMarkdown = (items: unknown, ordered: boolean, depth: number, start = 1, icons?: IconImages): string[] => {
  const lines: string[] = [];
  (Array.isArray(items) ? items : []).forEach((raw, index) => {
    const item = raw as { content?: Block; children?: unknown };
    const content = item?.content || {};
    const marker = ordered ? `${start + index}.` : '-';
    lines.push(`${'   '.repeat(depth)}${marker} ${richTextToMarkdown(str(content.plaintext), content.facets, icons)}`);
    if (Array.isArray(item?.children) && item.children.length) lines.push(...listToMarkdown(item.children, ordered, depth + 1, 1, icons));
  });
  return lines;
};

export function blockToMarkdown(block: Block, icons?: IconImages): string {
  const type = str(block.$type).replace('pub.leaflet.blocks.', '');
  switch (type) {
    case 'text': return richTextToMarkdown(str(block.plaintext), block.facets, icons);
    case 'header': {
      const level = Math.min(6, Math.max(1, Number(block.level) || 2));
      return `${'#'.repeat(level)} ${richTextToMarkdown(str(block.plaintext), block.facets, icons)}`;
    }
    case 'blockquote': return richTextToMarkdown(str(block.plaintext), block.facets, icons).split('\n').map((line) => `> ${line}`).join('\n');
    case 'code': {
      const code = str(block.plaintext);
      const fence = code.includes('```') ? '~~~' : '```';
      return `${fence}${str(block.language)}\n${code}\n${fence}`;
    }
    case 'unorderedList': return listToMarkdown(block.children, false, 0, 1, icons).join('\n');
    case 'orderedList': return listToMarkdown(block.children, true, 0, Number.isInteger(block.startIndex) ? Number(block.startIndex) : 1, icons).join('\n');
    case 'horizontalRule': return '---';
    case 'image': return `![${escapeMarkdown(str(block.alt))}](image)`;
    // Videos live on the author's PDS; Markdown can only note one was here.
    case 'cc.coffeencode.docs.video': return `*(Video${str(block.alt) ? `: ${escapeMarkdown(str(block.alt))}` : ''})*`;
    case 'iframe': {
      const social = socialEmbedFromBlock(block);
      const url = social ? postUrl(social) : str(block.url);
      return url ? `<${url}>` : '';
    }
    case 'website': return str(block.src) ? `[${escapeMarkdown(str(block.title) || str(block.src))}](${str(block.src)})` : '';
    case 'button': return str(block.url) ? `[${escapeMarkdown(str(block.text) || 'Button')}](${str(block.url)})` : '';
    case 'bskyPost': {
      const match = str((block.postRef as { uri?: unknown } | undefined)?.uri).match(/^at:\/\/(did:[^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/);
      return match ? `<https://bsky.app/profile/${match[1]}/post/${match[2]}>` : '';
    }
    case 'math': return `$$\n${str(block.tex)}\n$$`;
    case 'table': {
      const rows = Array.isArray(block.rows) ? block.rows as Array<{ cells?: Array<{ plaintext?: unknown; facets?: unknown }> }> : [];
      if (!rows.length) return '';
      const width = Math.max(...rows.map((row) => row.cells?.length || 0), 1);
      const alignments = Array.isArray(block.columnAlignments) ? block.columnAlignments as string[] : [];
      const cell = (value?: { plaintext?: unknown; facets?: unknown }) => richTextToMarkdown(str(value?.plaintext), value?.facets, icons).replace(/\n/g, '<br>').replace(/\|/g, '\\|');
      const line = (row: { cells?: Array<{ plaintext?: unknown; facets?: unknown }> } | undefined) => `| ${Array.from({ length: width }, (_, i) => cell(row?.cells?.[i])).join(' | ')} |`;
      const rule = `| ${Array.from({ length: width }, (_, i) => (alignments[i] === 'center' ? ':---:' : alignments[i] === 'right' ? '---:' : '---')).join(' | ')} |`;
      const header = block.headerRow ? rows[0] : undefined;
      const body = block.headerRow ? rows.slice(1) : rows;
      return [line(header), rule, ...body.map(line)].join('\n');
    }
    default: return '';
  }
}

export function documentToMarkdown(document: LeafletDoc, icons?: IconImages): string {
  const title = str(document.title);
  const parts = title ? [`# ${escapeMarkdown(title)}`] : [];
  for (const { block } of blocksOf(document)) {
    const markdown = blockToMarkdown(block, icons);
    if (markdown) parts.push(markdown);
  }
  return `${parts.join('\n\n')}\n`;
}

// --- Web page ---

const blobToDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

const imageBytes = async (cid: string, blobUrl: (cid: string) => Promise<string | undefined>) => {
  const url = await blobUrl(cid);
  if (!url) return undefined;
  try { return await (await fetch(url)).blob(); } catch { return undefined; }
};

export async function documentToHtmlPage(document: LeafletDoc, blobUrl: (cid: string) => Promise<string | undefined>, draw?: DrawIcon): Promise<string> {
  const title = str(document.title) || 'Untitled document';
  const container = window.document.createElement('div');
  container.innerHTML = blocksOf(document).map(({ block, alignment, indent, lineHeight }) => blockToHtml(block, alignment, { indent, lineHeight })).join('');
  // Videos stay on the PDS (too large to inline): leave a note in their place.
  for (const video of container.querySelectorAll<HTMLVideoElement>('video[data-blob-cid]')) {
    const note = window.document.createElement('p');
    note.innerHTML = '<em></em>';
    note.firstElementChild!.textContent = `(Video${video.getAttribute('aria-label') ? `: ${video.getAttribute('aria-label')}` : ''})`;
    (video.closest('figure') || video).replaceWith(note);
  }
  // Social posts need the app's script to load; the page links to them.
  for (const figure of container.querySelectorAll<HTMLElement>('[data-social-embed]')) {
    const line = window.document.createElement('p');
    line.append(figure.querySelector('strong')!.textContent || '', ': ', figure.querySelector('a')!);
    figure.replaceWith(line);
  }
  for (const link of container.querySelectorAll('.social-embed__print')) link.remove();
  // The page can't run the icon kit, so icons go in as pictures.
  const icons = await drawIcons(document, draw);
  for (const element of container.querySelectorAll<HTMLElement>('.doc-icon')) {
    const icon = iconFromElement(element);
    const image = icon && icons.get(iconKey(icon));
    if (!image) { element.replaceWith(`:${icon?.name ?? 'icon'}:`); continue; }
    const img = window.document.createElement('img');
    img.src = image.dataUrl;
    img.alt = iconLabel(icon);
    img.className = 'doc-icon';
    if (element.getAttribute('style')) img.setAttribute('style', `font-size:${icon.size}%`);
    element.replaceWith(img);
  }
  // Images are inlined so the page works offline and stays private.
  for (const img of container.querySelectorAll<HTMLImageElement>('img[data-blob-cid]')) {
    const blob = await imageBytes(img.dataset.blobCid || '', blobUrl);
    if (blob) img.src = await blobToDataUrl(blob);
    img.removeAttribute('data-blob-cid');
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
body { color: #1f1f1f; font: 17px/1.65 Georgia, 'Times New Roman', serif; margin: 48px auto; max-width: 760px; padding: 0 24px; }
h1, h2, h3 { line-height: 1.25; }
img, video, iframe { max-width: 100%; }
.draft-preview__embed-frame { aspect-ratio: 16 / 9; width: 100%; }
.prose-bsky-embed__frame { border: 0; display: block; height: 220px; width: 100%; }
figure { margin: 1em 0; }
figcaption { color: #666; font-size: 14px; }
blockquote { border-left: 3px solid #ccc; color: #555; margin-left: 0; padding-left: 16px; }
pre { background: #f4f4f4; overflow-x: auto; padding: 12px; }
code { font-family: ui-monospace, Menlo, monospace; font-size: .9em; }
table { border-collapse: collapse; width: 100%; }
td, th { border: 1px solid #ccc; padding: 6px 10px; text-align: left; vertical-align: top; }
.prose-table--borderless td, .prose-table--borderless th { border-color: transparent; }
.prose-table--striped tr:nth-child(even) td { background: #f6f6f6; }
mark { background: #fff2a8; }
img.doc-icon { height: 1em; vertical-align: -0.125em; }
</style>
</head>
<body>
<h1>${esc(title)}</h1>
${container.innerHTML}
</body>
</html>
`;
}

// --- Word (.docx) ---

export async function documentToDocx(document: LeafletDoc, blobUrl: (cid: string) => Promise<string | undefined>, draw?: DrawIcon): Promise<Blob> {
  const icons = await drawIcons(document, draw);
  const docx = await import('docx');
  const {
    AlignmentType, BorderStyle, Document, ExternalHyperlink, HeadingLevel, ImageRun, LevelFormat, Packer,
    Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
  } = docx;

  type Child = InstanceType<typeof TextRun> | InstanceType<typeof ExternalHyperlink> | InstanceType<typeof ImageRun>;
  // `textPx` is the size of the text around an icon, so it matches.
  const runs = (plaintext: string, facets?: unknown, base: { bold?: boolean; textPx?: number } = {}): Child[] => richTextSegments(plaintext, facets).flatMap((segment): Child[] => {
    const image = segment.icon && icons.get(iconKey(segment.icon));
    if (image) {
      const height = Math.round((base.textPx ?? 15) * segment.icon!.size / 100);
      const picture = new ImageRun({ type: 'png', data: image.data, transformation: { width: Math.round(height * image.width / image.height), height } });
      return segment.link && /^(https?:|mailto:)/i.test(segment.link) ? [new ExternalHyperlink({ link: segment.link, children: [picture] })] : [picture];
    }
    const lines = segment.text.split('\n');
    const make = (text: string, index: number) => new TextRun({
      text,
      break: index > 0 ? 1 : undefined,
      bold: segment.bold || base.bold,
      italics: segment.italic,
      underline: segment.underline || segment.link ? {} : undefined,
      strike: segment.strike,
      highlight: segment.highlight ? 'yellow' : undefined,
      font: segment.code ? 'Courier New' : undefined,
      color: segment.link ? '1155CC' : undefined,
    });
    const textRuns = lines.map(make);
    if (segment.link && /^(https?:|mailto:)/i.test(segment.link)) return [new ExternalHyperlink({ link: segment.link, children: textRuns })];
    return textRuns;
  });

  const alignmentOf = (value?: string) => {
    if (!value) return undefined;
    if (/Center$/.test(value)) return AlignmentType.CENTER;
    if (/Right$/.test(value)) return AlignmentType.RIGHT;
    if (/Justify$/.test(value)) return AlignmentType.JUSTIFIED;
    return undefined;
  };

  const headingFor = (level: number) => [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4][Math.min(3, Math.max(0, level - 1))];

  const imageType = (mime: string): 'png' | 'jpg' | 'gif' | 'bmp' | undefined => {
    if (/png/.test(mime)) return 'png';
    if (/jpe?g/.test(mime)) return 'jpg';
    if (/gif/.test(mime)) return 'gif';
    if (/bmp/.test(mime)) return 'bmp';
    return undefined;
  };

  const linkParagraph = (label: string, url: string) => new Paragraph({
    children: [new ExternalHyperlink({ link: url, children: [new TextRun({ text: label, underline: {}, color: '1155CC' })] })],
  });

  const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [];
  const title = str(document.title);
  if (title) children.push(new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(title)] }));

  // Word numbers every paragraph that shares a numbering definition as one
  // list, so each numbered list gets its own: it counts from its own start
  // instead of carrying on from the list before it.
  const numbering: Array<{ reference: string; levels: ILevelsOptions[] }> = [];
  const newNumbering = (start: number) => {
    const reference = `docs-numbered-${numbering.length + 1}`;
    numbering.push({
      reference,
      levels: Array.from({ length: 9 }, (_, level) => ({
        level,
        format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][level % 3],
        text: `%${level + 1}.`,
        alignment: AlignmentType.START,
        start: level === 0 ? start : 1,
        style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
      })),
    });
    return reference;
  };

  const pushList = (items: unknown, level: number, reference?: string) => {
    for (const raw of Array.isArray(items) ? items : []) {
      const item = raw as { content?: Block; children?: unknown };
      const content = item?.content || {};
      children.push(new Paragraph({
        children: runs(str(content.plaintext), content.facets),
        ...(reference ? { numbering: { reference, level: Math.min(level, 8) } } : { bullet: { level: Math.min(level, 8) } }),
      }));
      if (Array.isArray(item?.children)) pushList(item.children, level + 1, reference);
    }
  };

  for (const { block, alignment, indent, lineHeight } of blocksOf(document)) {
    const type = str(block.$type).replace('pub.leaflet.blocks.', '');
    const align = alignmentOf(alignment);
    switch (type) {
      case 'text':
        children.push(new Paragraph({
          alignment: align,
          // Half an inch, as Word indents a first line; spacing in 240ths of a line.
          indent: indent ? { firstLine: 720 } : undefined,
          spacing: lineHeight ? { line: Math.round(lineHeight * 2.4) } : undefined,
          children: runs(str(block.plaintext), block.facets),
        }));
        break;
      case 'header':
        children.push(new Paragraph({ alignment: align, heading: headingFor(Number(block.level) || 2), children: runs(str(block.plaintext), block.facets, { textPx: [27, 21, 19][Math.min(2, Math.max(0, (Number(block.level) || 2) - 1))] }) }));
        break;
      case 'blockquote':
        children.push(new Paragraph({
          alignment: align,
          indent: { left: 480 },
          border: { left: { style: BorderStyle.SINGLE, size: 12, color: 'AAAAAA', space: 12 } },
          children: runs(str(block.plaintext), block.facets),
        }));
        break;
      case 'code':
        for (const line of str(block.plaintext).split('\n')) {
          children.push(new Paragraph({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F3F3' },
            spacing: { after: 0 },
            children: [new TextRun({ text: line || ' ', font: 'Courier New', size: 20 })],
          }));
        }
        break;
      case 'unorderedList': pushList(block.children, 0); break;
      case 'orderedList': {
        const start = Number.isInteger(block.startIndex) && (block.startIndex as number) > 0 ? block.startIndex as number : 1;
        pushList(block.children, 0, newNumbering(start));
        break;
      }
      case 'horizontalRule':
        children.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'BBBBBB', space: 1 } }, children: [] }));
        break;
      case 'image': {
        const cid = str((block.image as { ref?: { $link?: unknown } } | undefined)?.ref?.$link);
        const blob = cid ? await imageBytes(cid, blobUrl) : undefined;
        const kind = blob ? imageType(blob.type) : undefined;
        const ratio = block.aspectRatio as { width?: number; height?: number } | undefined;
        if (blob && kind) {
          const width = Math.min(600, ratio?.width || 600);
          const height = ratio?.width && ratio.height ? Math.round(width * ratio.height / ratio.width) : Math.round(width * 0.6);
          children.push(new Paragraph({
            alignment: align,
            children: [new ImageRun({ type: kind, data: new Uint8Array(await blob.arrayBuffer()), transformation: { width, height } })],
          }));
        }
        if (str(block.alt)) children.push(new Paragraph({ alignment: align, children: [new TextRun({ text: str(block.alt), italics: true, color: '666666' })] }));
        break;
      }
      case 'cc.coffeencode.docs.video':
        children.push(new Paragraph({ alignment: align, children: [new TextRun({ text: `(Video${str(block.alt) ? `: ${str(block.alt)}` : ''})`, italics: true, color: '666666' })] }));
        break;
      case 'iframe': {
        const social = socialEmbedFromBlock(block);
        if (social) children.push(linkParagraph(SERVICES[social.service].label, postUrl(social)));
        else if (str(block.url)) children.push(linkParagraph(str(block.title) || str(block.url), str(block.url)));
        break;
      }
      case 'website': if (str(block.src)) children.push(linkParagraph(str(block.title) || str(block.src), str(block.src))); break;
      case 'button': if (str(block.url)) children.push(linkParagraph(str(block.text) || str(block.url), str(block.url))); break;
      case 'bskyPost': {
        const match = str((block.postRef as { uri?: unknown } | undefined)?.uri).match(/^at:\/\/(did:[^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/);
        if (match) children.push(linkParagraph('Bluesky post', `https://bsky.app/profile/${match[1]}/post/${match[2]}`));
        break;
      }
      case 'math':
        children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: str(block.tex), font: 'Cambria Math' })] }));
        break;
      case 'table': {
        const rows = Array.isArray(block.rows) ? block.rows as Array<{ cells?: Array<{ plaintext?: unknown; facets?: unknown }> }> : [];
        if (!rows.length) break;
        const width = Math.max(...rows.map((row) => row.cells?.length || 0), 1);
        const alignments = Array.isArray(block.columnAlignments) ? block.columnAlignments as string[] : [];
        const borderless = block.borders === false;
        const border = borderless
          ? { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
          : { style: BorderStyle.SINGLE, size: 4, color: 'BBBBBB' };
        children.push(new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: rows.map((row, rowIndex) => new TableRow({
            tableHeader: rowIndex === 0 && Boolean(block.headerRow),
            children: Array.from({ length: width }, (_, column) => {
              const cell = row.cells?.[column];
              const header = rowIndex === 0 && Boolean(block.headerRow);
              const cellAlign = alignments[column] === 'center' ? AlignmentType.CENTER : alignments[column] === 'right' ? AlignmentType.RIGHT : undefined;
              const striped = block.style === 'striped' && rowIndex % 2 === 0 && rowIndex > 0;
              return new TableCell({
                borders: { top: border, bottom: border, left: border, right: border },
                shading: striped ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F4F4F4' } : undefined,
                children: [new Paragraph({
                  alignment: cellAlign,
                  children: runs(str(cell?.plaintext), cell?.facets, { bold: header }),
                })],
              });
            }),
          })),
        }));
        children.push(new Paragraph({ children: [] }));
        break;
      }
      default: break;
    }
  }

  const file = new Document({
    title: title || 'Untitled document',
    creator: 'AT Drive: Docs',
    numbering: { config: numbering } satisfies INumberingOptions,
    sections: [{ children }],
  });
  return Packer.toBlob(file);
}
