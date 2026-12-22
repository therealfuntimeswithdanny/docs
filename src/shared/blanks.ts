// Blanks to fill in: text in square brackets, like [Customer name], in a file
// made from a template. Not every bracket is one: "[ ]", "[x]", "[1]" and a
// Markdown link's "[text](address)" aren't, and neither is anything in a
// spreadsheet formula.

const BLANK = /\[(?!\s*[xX]\s*\])(?=[^[\]\n]*\p{L})[^[\]\n]{1,300}\](?!\()/gu;

export type Blank = { from: number; to: number };

export const findBlanks = (text: string): Blank[] =>
  [...text.matchAll(BLANK)].map((match) => ({ from: match.index, to: match.index + match[0].length }));

export const hasBlank = (text: string) => findBlanks(text).length > 0;

// The blank after a place in an ordered list (or before it, going back), going
// round at the ends. `compare` puts an entry before (< 0), at (0) or after the
// place.
export function nextBlank<T>(blanks: T[], compare: (blank: T) => number, back = false): T | undefined {
  return back
    ? blanks.filter((blank) => compare(blank) < 0).at(-1) ?? blanks.at(-1)
    : blanks.find((blank) => compare(blank) > 0) ?? blanks[0];
}
