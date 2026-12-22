// Font names, shared by spreadsheets and the look of forms. No DOM, and small:
// the page people answer a form on loads it.

// The fonts on offer without searching. A file can bring others; they're kept
// by name.
export const FONTS = [
  'Arial', 'Arial Black', 'Calibri', 'Cambria', 'Comic Sans MS', 'Courier New', 'Georgia', 'Impact', 'Lato',
  'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana',
];

// A font name ends up in a style attribute, and can come from someone else's
// file, form or shared spreadsheet, so only letters, digits, spaces and _ . - pass.
export function cleanFont(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const name = value.trim();
  return /^[\p{L}\p{M}\p{N} _.-]{1,64}$/u.test(name) ? name : undefined;
}

// What to show when the font isn't installed: a metric-compatible twin for
// the Office fonts, then a generic family of the same kind.
export function fontStack(name: string): string {
  const lower = name.toLowerCase();
  const twin = lower === 'calibri' ? 'Carlito, ' : lower === 'cambria' ? 'Caladea, ' : '';
  const generic = /mono|courier|consol|menlo/.test(lower) ? 'monospace'
    : /comic|caveat|pacifico|lobster/.test(lower) ? 'cursive'
      : !/sans/.test(lower) && /times|georgia|cambria|garamond|palatino|roman|serif|slab|book antiqua|baskerville|playfair|merriweather|^lora$/.test(lower) ? 'serif' : 'sans-serif';
  return `'${name}', ${twin}${generic}`;
}
