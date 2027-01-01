// SVG images. An account's host works out what a file is from how it begins,
// and takes an SVG that begins with an XML declaration for any XML document.
// Browsers don't show that as an image.

const PARTS: Array<[begins: string, ends: string]> = [['<?', '?>'], ['<!--', '-->']];
// Where the drawing begins, past any declaration, comments and document type,
// or -1 if it isn't an SVG. `text` may be just the beginning of it.
function drawingAt(text: string): number {
  let at = 0;
  for (;;) {
    while (at < text.length && /\s|\uFEFF/.test(text[at])) at += 1;
    const part = PARTS.find(([begins]) => text.startsWith(begins, at));
    if (part) {
      const end = text.indexOf(part[1], at + part[0].length);
      if (end < 0) return -1;
      at = end + part[1].length;
    } else if (/^<!doctype/i.test(text.slice(at, at + 9))) {
      const close = text.indexOf('>', at), list = text.indexOf('[', at);
      // It can hold a list of its own, as Illustrator's do.
      const end = list >= 0 && list < close ? text.indexOf('>', text.indexOf(']', list)) : close;
      if (end < 0) return -1;
      at = end + 1;
    } else return /^<svg[\s/>]/.test(text.slice(at, at + 5)) ? at : -1;
  }
}

const HEAD = 64 * 1024;
export const isSvg = (bytes: Uint8Array) => drawingAt(new TextDecoder().decode(bytes.subarray(0, HEAD))) >= 0;

// Types that an SVG goes by, or that say nothing.
const MAYBE = /^(image\/svg\+xml|application\/(xml|octet-stream)|text\/(xml|plain))?(;|$)/i;

// An SVG without its XML declaration, so a host keeps it as an image. Any other
// file as it is.
export async function plainSvg(file: File): Promise<File> {
  if (!MAYBE.test(file.type)) return file;
  const start = new Uint8Array(await file.slice(0, HEAD).arrayBuffer());
  const head = new TextDecoder().decode(start);
  const declared = head.match(/^[\s\uFEFF]*<\?xml\s[^>]*\?>\s*/);
  // Only in UTF-8, which it's taken to be without one.
  if (!declared || drawingAt(head) < 0 || !/^(utf-?8|us-ascii)?$/i.test(declared[0].match(/encoding\s*=\s*["']([^"']*)/i)?.[1] ?? '')) return file;
  const text = new TextDecoder().decode(await file.arrayBuffer());
  return new File([text.replace(/^[\s\uFEFF]*<\?xml\s[^>]*\?>\s*/, '')], file.name, { type: 'image/svg+xml' });
}

// An address to show an image by. An SVG can hold a script, which would run as
// this site if its blob: address were opened in a tab of its own; browsers don't
// open data: addresses that way.
export async function showAddress(blob: Blob): Promise<string> {
  if (blob.type !== 'image/svg+xml') return URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// The same for a file as a host gave it, whatever type it says an SVG is.
export const fileAddress = (bytes: Uint8Array, type: string): Promise<string> =>
  showAddress(new Blob([bytes as BlobPart], { type: MAYBE.test(type) && isSvg(bytes) ? 'image/svg+xml' : type }));
