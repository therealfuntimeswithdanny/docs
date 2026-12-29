// Something that breaks out of an attribute, a style or a tag, wherever it ends
// up in a page. For checking that a record someone else wrote can't.
export const HOSTILE = '1;x:1"\'></style></title></textarea></svg><b data-hostile></b>';
export const brokeOut = (html: string) => /<b data-hostile/i.test(html);

// The record once for each value in it, with that value turned hostile: as it
// is, and as the end of what was there, which gets past a check of how it starts.
export function* poisoned(value: unknown): Generator<{ at: string; record: unknown }> {
  function* walk(node: unknown, path: Array<string | number>): Generator<Array<string | number>> {
    if (node && typeof node === 'object') for (const [key, child] of Object.entries(node)) yield* walk(child, [...path, Array.isArray(node) ? Number(key) : key]);
    if (path.length) yield path;
  }
  for (const path of walk(value, [])) {
    for (const ending of [false, true]) {
      const record = structuredClone(value) as Record<string | number, unknown>;
      let holder = record;
      for (const key of path.slice(0, -1)) holder = holder[key] as Record<string | number, unknown>;
      const last = path.at(-1)!;
      if (ending && typeof holder[last] === 'object') continue;
      holder[last] = ending ? `${String(holder[last])}${HOSTILE}` : HOSTILE;
      yield { at: `${path.join('.')}${ending ? ' (ending)' : ''}`, record };
    }
  }
}
