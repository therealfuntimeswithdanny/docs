import { downloadBlob, safeFileName } from '../sheets/files.ts';
import { fontCssUrl, googleFonts, loadFont } from '../sheets/webFonts.ts';
import type { DownloadPick } from './dialogs.ts';
import { type Blob as FileBlob, type Deck, deckBlobs, deckFonts, type Slide } from './model.ts';
import type { FileBytes } from './pptxOut.ts';
import { type FileUrl, fitText, renderSlide, scaleTo } from './render.ts';

// Downloads: PowerPoint, PDF (the browser's print window), a picture of one
// slide, and a web page that plays by itself.

type Source = { deck: Deck; title: string; url: FileUrl; slide: number };

export async function downloadDeck(pick: DownloadPick, source: Source): Promise<void> {
  const { deck, url } = source;
  const title = source.title || 'Untitled presentation';
  await Promise.all(deckFonts(deck).map(loadFont));
  await document.fonts.ready;
  switch (pick.kind) {
    case 'pptx': {
      const { deckToPptx } = await import('./pptxOut.ts');
      const file = await deckToPptx(pick.notes ? deck : withoutNotes(deck), { title, file: (blob) => officeFile(blob, url), fit: await fits(deck, url) });
      downloadBlob(new Blob([file as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), safeFileName(title, 'pptx'));
      return;
    }
    case 'pdf': await print(deck, url, pick); return;
    case 'html': downloadBlob(new Blob([await webPage(deck, title, url, pick.notes)], { type: 'text/html;charset=utf-8' }), safeFileName(title, 'html')); return;
    default: {
      const markup = await slideSvg(deck, source.slide, url);
      const name = safeFileName(`${title} ${source.slide + 1}`, pick.kind);
      downloadBlob(pick.kind === 'svg' ? new Blob([markup], { type: 'image/svg+xml' }) : await svgToPng(markup, deck.size), name);
    }
  }
}

const withoutNotes = (deck: Deck): Deck => ({ ...deck, slides: deck.slides.map(({ notes: _notes, ...slide }) => slide) });

// --- Drawing slides out of sight ---
// They have to be on the page for text to have a size.
function offstage(): { host: HTMLElement; remove: () => void } {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-30000px;top:0;visibility:hidden;pointer-events:none';
  document.body.append(host);
  return { host, remove: () => host.remove() };
}
async function drawn(deck: Deck, slide: Slide, number: number, url: FileUrl, host: HTMLElement): Promise<HTMLElement> {
  const waits: Array<Promise<unknown>> = [];
  const element = renderSlide({ deck, url, mode: 'still', number, wait: (loading) => waits.push(loading) }, slide);
  host.append(element);
  // A picture's own loading starts once its address is known.
  for (let i = 0; i < waits.length; i += 1) await waits[i];
  fitText(element);
  return element;
}

async function fits(deck: Deck, url: FileUrl): Promise<(slide: string, item: string) => number | undefined> {
  const { host, remove } = offstage();
  const found = new Map<string, number>();
  try {
    deck.slides.forEach((slide, i) => {
      const element = renderSlide({ deck, url: async () => undefined, mode: 'still', number: i + 1 }, slide);
      host.append(element);
      fitText(element);
      for (const item of element.querySelectorAll<HTMLElement>('.ds-item[data-id]')) {
        const fit = Number(item.querySelector<HTMLElement>(':scope > .ds-text > .ds-flow')?.style.getPropertyValue('--fit')) || 1;
        if (fit < 1) found.set(`${slide.id}:${item.dataset.id}`, fit);
      }
      element.remove();
    });
  } finally { remove(); }
  void url;
  return (slide, item) => found.get(`${slide}:${item}`);
}

// --- Files ---
const asDataUrl = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.onerror = () => reject(reader.error ?? new Error('A file could not be read.'));
  reader.readAsDataURL(blob);
});
async function fetched(address: string): Promise<Blob> {
  const response = await fetch(address);
  if (!response.ok) throw new Error(`A picture or video could not be loaded (${response.status}).`);
  return response.blob();
}
const isPicture = (blob: FileBlob) => blob.mimeType.startsWith('image/');
const typed = async (blob: FileBlob, url: FileUrl): Promise<Blob | undefined> => {
  const address = await url(blob, isPicture(blob) ? 'image' : 'file');
  if (!address) return undefined;
  const found = await fetched(address);
  // Its real type, when the address says nothing better.
  return found.type && found.type !== 'application/octet-stream' ? found : new Blob([found], { type: blob.mimeType });
};

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/ogg': 'ogv', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/ogg': 'ogg', 'audio/webm': 'weba', 'audio/aac': 'aac', 'audio/flac': 'flac',
};
async function officeFile(blob: FileBlob, url: FileUrl): Promise<FileBytes | undefined> {
  const found = await typed(blob, url);
  if (!found) return undefined;
  const type = found.type.split(';')[0];
  const ext = EXTENSIONS[type];
  if (ext) return { bytes: new Uint8Array(await found.arrayBuffer()), ext, type };
  // Newer kinds of picture (WebP, AVIF) and SVG don't open in every PowerPoint.
  if (type.startsWith('image/')) return { bytes: new Uint8Array(await (await toPng(found)).arrayBuffer()), ext: 'png', type: 'image/png' };
  return undefined;
}
async function toPng(blob: Blob): Promise<Blob> {
  const image = new Image();
  image.src = await asDataUrl(blob);
  await image.decode();
  const scale = image.naturalWidth ? Math.min(1, 4000 / Math.max(image.naturalWidth, image.naturalHeight)) : 1;
  return canvasPng(image, Math.round((image.naturalWidth || 1000) * scale), Math.round((image.naturalHeight || 1000) * scale));
}
function canvasPng(image: HTMLImageElement, width: number, height: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(image, 0, 0, width, height);
  return new Promise((resolve, reject) => canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('The picture could not be made.'))), 'image/png'));
}

// --- Fonts, inside the file ---
// Only the parts of each font that have the letters the slides use.
async function fontCss(deck: Deck, words: string): Promise<string> {
  const used = new Set([...`${words}0123456789.,%$€£¥−•◦▪KMB`].map((c) => c.codePointAt(0)!));
  const list = await googleFonts().catch(() => []);
  const parts = await Promise.all(deckFonts(deck).map(async (name) => {
    const font = list.find((f) => f.family === name);
    if (!font) return '';
    try {
      const css = await (await fetched(fontCssUrl(font))).text();
      const faces = (css.match(/@font-face\s*{[^}]*}/g) ?? []).filter((face) => {
        const ranges = /unicode-range:\s*([^;}]+)/.exec(face)?.[1];
        return !ranges || ranges.split(',').some((range) => {
          const [from, to = from] = range.trim().replace(/^U\+/i, '').split('-');
          const [low, high] = [parseInt(from.replace(/\?/g, '0'), 16), parseInt(to.replace(/\?/g, 'F'), 16)];
          return [...used].some((code) => code >= low && code <= high);
        });
      });
      // Regular and bold, plain and italic: the slides use no others.
      const kept = faces.filter((face) => /font-weight:\s*(400|700|\d+ \d+)/.test(face));
      return (await Promise.all((kept.length ? kept : faces).map(async (face) => {
        const address = /url\((https:[^)]+)\)/.exec(face)?.[1];
        return address ? face.replace(address, await asDataUrl(await fetched(address))) : '';
      }))).join('\n');
    } catch { return ''; } // The file says which font it is, and shows a similar one.
  }));
  return parts.join('\n');
}

// --- One slide as a picture ---
export async function slideSvg(deck: Deck, index: number, url: FileUrl): Promise<string> {
  const { host, remove } = offstage();
  try {
    const element = await drawn(deck, deck.slides[index], index + 1, url, host);
    const seen = new Map<string, Promise<string>>();
    const inline = (address: string) => { if (!seen.has(address)) seen.set(address, address.startsWith('data:') ? Promise.resolve(address) : fetched(address).then(asDataUrl)); return seen.get(address)!; };
    await Promise.all([
      ...[...element.querySelectorAll('img')].map(async (img) => { if (img.src) img.setAttribute('src', await inline(img.src).catch(() => '')); }),
      ...[...element.querySelectorAll('image')].map(async (image) => { const address = image.getAttribute('href'); if (address) image.setAttribute('href', await inline(address).catch(() => '')); }),
    ]);
    const css = await fontCss(deck, element.textContent ?? '');
    const { w, h } = deck.size;
    const style = document.createElement('style');
    style.textContent = css;
    element.prepend(style);
    // The paragraphs' own margins are set on each; nothing else comes from the page.
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><foreignObject x="0" y="0" width="${w}" height="${h}">${new XMLSerializer().serializeToString(element)}</foreignObject></svg>`;
  } finally { remove(); }
}
export async function svgToPng(markup: string, size: { w: number; h: number }, scale = 2): Promise<Blob> {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  await image.decode();
  // Safari draws the pictures and fonts inside only the second time.
  await new Promise((resolve) => { window.setTimeout(resolve, 120); });
  const k = Math.min(scale, 8000 / Math.max(size.w, size.h));
  await canvasPng(image, 16, 16);
  return canvasPng(image, Math.round(size.w * k), Math.round(size.h * k));
}

// --- Printing ---
async function print(deck: Deck, url: FileUrl, { layout, hidden }: DownloadPick): Promise<void> {
  const { w, h } = deck.size;
  const list = deck.slides.map((slide, i) => ({ slide, number: i + 1 })).filter(({ slide }) => hidden || !slide.hidden);
  if (!list.length) throw new Error('every slide is skipped.');
  const root = document.createElement('div');
  root.id = 'deck-print';
  root.className = `deck-print deck-print--${layout}`;
  const waits: Array<Promise<unknown>> = [];
  const frame = (slide: Slide, number: number, width: number) => scaleTo(renderSlide({ deck, url, mode: 'still', number, wait: (loading) => waits.push(loading) }, slide), width, deck.size);
  // A page as wide as PowerPoint's: 13⅓ inches for a widescreen slide.
  const wide = Math.round((w * 2) / 3);
  const sheet = (parts: Array<Node | string>) => { const element = document.createElement('section'); element.append(...parts); root.append(element); };
  if (layout === 'slides') for (const { slide, number } of list) sheet([frame(slide, number, wide)]);
  else if (layout === 'notes') {
    for (const { slide, number } of list) {
      const notes = document.createElement('div');
      notes.className = 'deck-print__notes';
      notes.textContent = slide.notes ?? '';
      const name = document.createElement('p');
      name.className = 'deck-print__number';
      name.textContent = String(number);
      sheet([frame(slide, number, Math.min(660, Math.round((430 * w) / h))), notes, name]);
    }
  } else {
    for (let i = 0; i < list.length; i += 6) {
      sheet(list.slice(i, i + 6).map(({ slide, number }) => {
        const box = document.createElement('figure');
        const name = document.createElement('figcaption');
        name.textContent = String(number);
        box.append(frame(slide, number, Math.min(320, Math.round((270 * w) / h))), name);
        return box;
      }));
    }
  }
  const page = layout === 'slides' ? `size:${wide}px ${Math.round((wide * h) / w)}px;margin:0` : 'size:portrait;margin:1.4cm';
  const style = document.createElement('style');
  style.textContent = `
    #deck-print{position:absolute;left:-30000px;top:0;visibility:hidden;color:#000}
    #deck-print *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    @page{${page}}
    @media print{
      html,body{margin:0!important;padding:0!important;background:#fff!important;height:auto!important;min-height:0!important;overflow:visible!important}
      body.app-shell > *:not(#deck-print),body > *:not(#deck-print){display:none!important}
      body.app-shell > #deck-print.deck-print{display:block!important;position:static;visibility:visible}
      #deck-print section{break-after:page;break-inside:avoid;overflow:hidden}
      #deck-print section:last-child{break-after:auto}
    }
    /* Without this, Chrome makes every page smaller to fit what a slide hides past its edges. */
    #deck-print .ds-frame{contain:strict}
    .deck-print--notes section{height:24.5cm;position:relative}
    .deck-print--notes .ds-frame,.deck-print--handout .ds-frame{outline:1px solid #999}
    .deck-print--notes .ds-frame{margin:0 auto}
    .deck-print__notes{font:12pt/1.5 system-ui,sans-serif;margin-top:.8cm;white-space:pre-wrap}
    .deck-print__number{bottom:0;font:10pt system-ui,sans-serif;margin:0;position:absolute;right:0}
    .deck-print--handout section{align-content:start;display:grid;gap:.9cm .8cm;grid-template-columns:1fr 1fr;height:24.5cm;justify-items:center}
    .deck-print--handout figure{margin:0}
    .deck-print--handout figcaption{font:9pt system-ui,sans-serif;margin-top:4px;text-align:right}`;
  document.head.append(style);
  document.body.append(root);
  try {
    for (let i = 0; i < waits.length; i += 1) await waits[i];
    fitText(root);
    await new Promise((resolve) => { requestAnimationFrame(() => resolve(undefined)); });
    // In some browsers print() is done when its window opens, not when it closes.
    const done = new Promise((resolve) => { window.addEventListener('afterprint', resolve, { once: true }); });
    window.print();
    await Promise.race([done, new Promise((resolve) => { window.setTimeout(resolve, 120_000); })]);
  } finally { root.remove(); style.remove(); }
}

// --- A web page of its own ---
const MAX_PAGE_BYTES = 250 * 1024 * 1024;
async function webPage(deck: Deck, title: string, url: FileUrl, notes: boolean): Promise<string> {
  const shown = { ...(notes ? deck : withoutNotes(deck)), slides: (notes ? deck : withoutNotes(deck)).slides.filter((slide) => !slide.hidden) };
  if (!shown.slides.length) throw new Error('every slide is skipped.');
  const response = await fetch('/assets/deck-player.js');
  if (!response.ok) throw new Error('the player could not be loaded. Try again.');
  const script = await response.text();
  let total = 0;
  const files: Record<string, string> = {};
  for (const blob of deckBlobs(shown).values()) {
    const found = await typed(blob, url).catch(() => undefined);
    if (!found) continue;
    total += found.size;
    if (total > MAX_PAGE_BYTES) throw new Error('its pictures and videos are too large for one page (250 MB at most).');
    files[blob.ref.$link] = await asDataUrl(found);
  }
  const words = JSON.stringify(shown);
  const css = await fontCss(shown, words);
  const safe = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const name = title.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${name}</title>
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}</style>
<style data-fonts>${css.replace(/<\//g, '<\\/')}</style>
</head>
<body>
<noscript style="color:#fff;font:18px sans-serif">This presentation needs JavaScript to play.</noscript>
<script type="application/json" id="deck">${safe({ deck: shown, files, notes })}</script>
<script>${script.replace(/<\/script/gi, '<\\/script').replace(/\n\/\/# sourceMappingURL=.*$/m, '')}</script>
</body>
</html>
`;
}
