// Which cell of a shared spreadsheet a comment is on. Its address alone would
// be wrong once a row is added above it, so the comment also remembers what was
// in the cell and beside it. sheets/findCells.ts finds the cell again from those.

export type CellAnchor = {
  // The id of its tab, and its address there, like "B7".
  tab: string;
  cell: string;
  // What the cell showed, for reading beside the comment.
  shown?: string;
  // What was typed in it: a formula, not its result.
  value?: string;
  // The first thing in its column, when that's above it.
  head?: string;
  // Other things in its row. No formulas, as those change when they move.
  row?: string[];
  // Whether another row had all of those too.
  twin?: boolean;
  // What's in the four cells around it.
  left?: string;
  right?: string;
  above?: string;
  below?: string;
};

export const MAX_CELL_TEXT = 200;
export const MAX_ROW_TEXTS = 6;
const TEXTS = ['shown', 'value', 'head', 'left', 'right', 'above', 'below'] as const;

export const cellText = (text: string) => text.slice(0, MAX_CELL_TEXT);

// Read from someone else's record, so only what fits is kept.
export function cellAnchorFrom(value: unknown): CellAnchor | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  if (typeof raw.tab !== 'string' || !raw.tab || raw.tab.length > 32) return undefined;
  if (typeof raw.cell !== 'string' || !/^[A-Z]{1,3}[1-9]\d{0,5}$/.test(raw.cell)) return undefined;
  const anchor: CellAnchor = { tab: raw.tab, cell: raw.cell };
  for (const key of TEXTS) {
    const text = raw[key];
    if (typeof text === 'string' && text) anchor[key] = cellText(text);
  }
  if (Array.isArray(raw.row)) {
    const row = raw.row.filter((text): text is string => typeof text === 'string' && Boolean(text)).slice(0, MAX_ROW_TEXTS).map(cellText);
    if (row.length) anchor.row = row;
    if (row.length && raw.twin === true) anchor.twin = true;
  }
  return anchor;
}
