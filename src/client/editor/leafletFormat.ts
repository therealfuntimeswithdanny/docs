// Parts of the stored document format that don't need the editor. They are kept
// apart from schema.ts and leaflet.ts, which load ProseMirror, so pages that only
// show a document (or a spreadsheet) don't download it.

export const LEAFLET_FACET = 'pub.leaflet.richtext.facet';

// Line spacing is a percentage of the font size (115 means 1.15 lines). It is
// a whole number because AT Protocol records can't hold decimals: a PDS
// rejects any record with one, so 1.15 or 1.5 would make every save fail.
export const LINE_HEIGHTS = [115, 150, 200] as const;
export type LineHeight = typeof LINE_HEIGHTS[number] | null;
// Reads a stored percentage, a multiplier (1.15, from documents saved before
// spacing became a percentage), or a CSS line-height ("1.5", "150%").
export const lineHeightFrom = (value: unknown): LineHeight => {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number.parseFloat(value) : Number.NaN;
  if (!Number.isFinite(number) || number <= 0) return null;
  const isPercent = typeof value === 'string' ? value.trim().endsWith('%') : number > 4;
  const percent = Math.round(isPercent ? number : number * 100);
  return (LINE_HEIGHTS as readonly number[]).includes(percent) ? percent as LineHeight : null;
};

export const positiveInt = (value: unknown) => (Number.isInteger(value) && (value as number) > 0 ? value as number : null);
// A picture's or video's shape. Anyone can write a record by hand, so it's
// only one if both sides are whole numbers.
export const aspectRatioFrom = (value: unknown) => {
  const record = value as { width?: unknown; height?: unknown } | null | undefined;
  const width = positiveInt(record?.width);
  const height = positiveInt(record?.height);
  return width && height ? { width, height } : null;
};
