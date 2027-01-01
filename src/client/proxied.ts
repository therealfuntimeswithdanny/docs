import { proxied } from '../shared/cdn.ts';

const TIMEOUT_MS = 8000;
const known = new Map<string, Promise<string>>();

// Where to show a picture from: our image proxy, or the picture's own address
// when the proxy can't send it, or sends something that doesn't draw (an SVG,
// say). Found out by loading it, so the page then has it already.
export function pictureUrl(url: string): Promise<string> {
  const through = proxied(url);
  if (through === url) return Promise.resolve(url);
  let found = known.get(url);
  if (!found) {
    found = new Promise((resolve) => {
      const image = new Image();
      const timer = window.setTimeout(() => resolve(url), TIMEOUT_MS);
      image.onload = () => { window.clearTimeout(timer); resolve(through); };
      image.onerror = () => { window.clearTimeout(timer); resolve(url); };
      image.src = through;
    });
    known.set(url, found);
  }
  return found;
}
