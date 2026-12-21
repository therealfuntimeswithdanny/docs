import { lexToJson } from '@atproto/lex';

// Records read through the space client hold CID objects where the JSON has
// { $link: "…" }. The rest of the app reads and writes the JSON form (an
// image's blob.ref.$link, say), and JSON.stringify turns a CID object into
// { "/": "…" }, which no PDS accepts as a blob. So every record read from
// the space is put back into plain JSON here.
export const plainRecord = (value: object): Record<string, unknown> =>
  lexToJson(value as Parameters<typeof lexToJson>[0]) as Record<string, unknown>;
