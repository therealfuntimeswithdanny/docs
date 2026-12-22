import { FONTS } from '../../shared/fonts.ts';
import type { Workbook } from './model.ts';

// Google Fonts: the list to search, and loading the ones a spreadsheet or a
// form uses. The list is its own chunk, fetched only when a font isn't a
// standard one. Only names on it are ever requested from Google, so other font
// names in a private or imported file aren't sent anywhere.

export type GoogleFont = { family: string; styles: string[] };

let catalog: Promise<GoogleFont[]> | undefined;
export function googleFonts(): Promise<GoogleFont[]> {
  catalog ??= import('./googleFontList.ts').then(
    ({ GOOGLE_FONT_LIST }) => GOOGLE_FONT_LIST.split('|').map((entry) => {
      const [family, styles] = entry.split(':');
      return { family, styles: styles ? styles.split(',') : ['400'] };
    }),
    (error: unknown) => { catalog = undefined; throw error; },
  );
  return catalog;
}

// The stylesheet for one family, asking only for styles it has.
export function fontCssUrl({ family, styles }: GoogleFont): string {
  const tuples = styles.map((style) => `${style.endsWith('i') ? 1 : 0},${parseInt(style, 10)}`).sort();
  return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}:ital,wght@${tuples.join(';')}&display=swap`;
}

// Fonts whose name has the search in it: an exact name first, then names that
// start with it, then the rest, each most popular first.
export function searchFonts(fonts: GoogleFont[], query: string, limit = 50): GoogleFont[] {
  const q = query.trim().toLowerCase();
  if (!q) return fonts.slice(0, limit);
  const starts: GoogleFont[] = [];
  const contains: GoogleFont[] = [];
  for (const font of fonts) {
    const at = font.family.toLowerCase().indexOf(q);
    if (at === 0 && font.family.length === q.length) starts.unshift(font);
    else if (at === 0) starts.push(font);
    else if (at > 0) contains.push(font);
  }
  return [...starts, ...contains].slice(0, limit);
}

const loading = new Map<string, Promise<void>>();

function addStylesheet(font: GoogleFont): Promise<void> {
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = fontCssUrl(font);
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); reject(new Error(`Couldn't load ${font.family}`)); };
    document.head.append(link);
  });
}

// Declares a font if it's a Google Font, so the browser can fetch what it
// shows. Fonts of the device, and names Google doesn't have, settle at once.
export function loadFont(name: string): Promise<void> {
  let known = loading.get(name);
  if (!known) {
    known = googleFonts().then(async (fonts) => {
      const font = fonts.find((f) => f.family === name);
      if (!font) return;
      await addStylesheet(font);
    }).catch(() => { loading.delete(name); });
    loading.set(name, known);
  }
  return known;
}

// The fonts a workbook uses beyond the standard ones.
export function workbookFonts(workbook: Workbook): string[] {
  const names = new Set<string>();
  for (const tab of workbook.tabs) {
    if (tab.font) names.add(tab.font);
    for (const cell of Object.values(tab.cells)) if (cell.s?.font) names.add(cell.s.font);
  }
  return [...names].filter((name) => !FONTS.includes(name));
}

// Loads everything a workbook needs. Cells show a similar font until then.
export function ensureFonts(workbook: Workbook): Promise<void> {
  return Promise.all(workbookFonts(workbook).map(async (name) => {
    await loadFont(name);
    // Fetch every style now: the link preview image is taken as soon as this settles.
    const faces = [...document.fonts].filter((face) => face.family.replace(/["']/g, '') === name);
    await Promise.all(faces.map((face) => face.load().catch(() => {})));
  })).then(() => {});
}
