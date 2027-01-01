import { iconFeatures, iconFrom, iconIn, iconText, isMoji, MOJI_NAME, mojiName, type IconAttrs, type PlainIcon } from './icons.ts';

// Icons in a comment. The text says ":name:", and a facet on those bytes says
// it's an icon, as in a document, so anything else that shows the comment still
// says which icon was meant.

// Where in the text, in JavaScript's own units.
export type PlacedIcon = { start: number; end: number; icon: PlainIcon & Pick<IconAttrs, 'alt' | 'formats'> };

const MAX_ICONS = 1000;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: false, ignoreBOM: true });

export const iconFacets = (text: string, icons: PlacedIcon[]) => icons.slice(0, MAX_ICONS).map(({ start, end, icon }) => {
  const byteStart = encoder.encode(text.slice(0, start)).length;
  return { index: { byteStart, byteEnd: byteStart + encoder.encode(text.slice(start, end)).length }, features: iconFeatures(iconFrom(icon)!) };
});

// The icons in someone's record. `shown` is what's shown of its text: without
// the spaces around it, and cut if it's too long. An icon only ever stands for
// its own name, so it can't hide anything else that was written.
export function placedIcons(text: string, facets: unknown, shown = text): PlacedIcon[] {
  if (!Array.isArray(facets) || !facets.length) return [];
  const bytes = encoder.encode(text);
  const skipped = text.indexOf(shown);
  const found: PlacedIcon[] = [];
  for (const facet of facets.slice(0, MAX_ICONS)) {
    const { index, features } = (facet && typeof facet === 'object' ? facet : {}) as { index?: { byteStart?: unknown; byteEnd?: unknown }; features?: unknown };
    const [from, to] = [index?.byteStart, index?.byteEnd];
    if (!Number.isInteger(from) || !Number.isInteger(to) || !Array.isArray(features)) continue;
    const icon = iconIn(features);
    if (!icon || (from as number) < 0 || decoder.decode(bytes.subarray(from as number, to as number)) !== iconText(icon)) continue;
    const start = decoder.decode(bytes.subarray(0, from as number)).length - skipped;
    const end = start + iconText(icon).length;
    if (start >= 0 && end <= shown.length) found.push({ start, end, icon: { name: icon.name, style: icon.style, ...(isMoji(icon) ? { did: icon.did, ...(icon.alt ? { alt: icon.alt } : {}) } : {}) } });
  }
  found.sort((a, b) => a.start - b.start);
  return found.filter((one, i) => !i || one.start >= found[i - 1].end);
}

// Every ":name:" written on its own, not the middle of 10:30:45 or a:b:c.
const NAMED = new RegExp(`(?<![A-Za-z0-9]):(${MOJI_NAME}):`, 'gu');
export const namedIn = (text: string) => [...text.matchAll(NAMED)]
  .filter(([, name]) => mojiName(name))
  .map((match) => ({ start: match.index, end: match.index + match[0].length, name: match[1] }));
