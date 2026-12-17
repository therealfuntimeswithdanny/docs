// Text-quote anchors for comments: a comment remembers the text it was left
// on (quote) and a little text either side (prefix, suffix). To find it
// again, every occurrence of the quote is scored by how much of the prefix
// and suffix still match, so edits elsewhere don't move it.

export type TextAnchor = { quote: string; prefix?: string; suffix?: string };

export const ANCHOR_CONTEXT = 32;
export const MAX_QUOTE = 1000;

export function anchorAt(text: string, start: number, end: number): TextAnchor | undefined {
  const quote = text.slice(start, end);
  if (!quote.trim() || quote.length > MAX_QUOTE) return undefined;
  return {
    quote,
    prefix: text.slice(Math.max(0, start - ANCHOR_CONTEXT), start),
    suffix: text.slice(end, end + ANCHOR_CONTEXT),
  };
}

// How many characters of `a` and `b` agree, reading from the end (or the start).
const commonSuffix = (a: string, b: string) => {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n += 1;
  return n;
};
const commonPrefix = (a: string, b: string) => {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n += 1;
  return n;
};

// The start of the best match for the anchor in `text`, or -1 when the quoted
// text is gone.
export function findAnchor(text: string, anchor: TextAnchor): number {
  if (!anchor.quote) return -1;
  let best = -1;
  let bestScore = -1;
  for (let at = text.indexOf(anchor.quote); at >= 0; at = text.indexOf(anchor.quote, at + 1)) {
    const before = text.slice(Math.max(0, at - ANCHOR_CONTEXT), at);
    const after = text.slice(at + anchor.quote.length, at + anchor.quote.length + ANCHOR_CONTEXT);
    const score = commonSuffix(before, anchor.prefix || '') + commonPrefix(after, anchor.suffix || '');
    if (score > bestScore) { best = at; bestScore = score; }
  }
  return best;
}
