// Something edited together that's a tree: things with ids in an order (a
// form's questions, a presentation's slides and what's on them), text that
// several people can type in, and everything else, which is replaced whole.
// This is what changes to one are, how they're applied, and how what's unsent
// here is redone on top of someone else's. What it's made of is said by its
// shape: a form's is in forms/changes.ts, a presentation's in decks/changes.ts.
//
// Everyone applies the same changes in the same order, so whatever is refused
// here has to be refused the same way everywhere: a change that doesn't fit is
// left out, by its shape alone.
//
// Applying a change makes new copies of what it's in, all the way up, and
// leaves the rest as it was. So a copy of the whole costs nothing (`{ ...tree }`),
// and what's the same object hasn't changed.

import { flatOf, mergeStyled, type Para, parasOfFlat, piecesFrom, type Piece, splicePieces, styledSplice } from './styled.ts';

// --- The shape of it ---
// Read from whatever is there: nothing if it can't be one.
type Atom = { t: 'atom'; read: (value: unknown) => unknown };
type Text = { t: 'text'; max: number };
// Paragraphs of styled text (see styled.ts), read by `read`.
type Styled = { t: 'styled'; read: (value: unknown) => Para[] | undefined };
type Fields = { t: 'map'; of: Record<string, Shape>; needs?: string; only?: 'maker' };
type Named = { t: 'dict'; name: RegExp; of: Atom };
type List = { t: 'list'; key: string; max: number; name?: RegExp; of: Fields | Atom };
// A table: { cols, rows, cells }, the first two being sizes.
type Grid = { t: 'grid'; max: number; size: Atom; of: Fields; empty: () => Tree };
// Where a cell or a size is in a table.
type Row = { t: 'row'; of: Shape };
export type Shape = Atom | Text | Styled | Fields | Named | List | Grid | Row;

export type Tree = Record<string, unknown>;
type Entry = Record<string, unknown>;
type Table = { cols: number[]; rows: number[]; cells: Tree[][] };

export const ID = /^[a-zA-Z0-9_-]{1,64}$/;
export const isObject = (value: unknown): value is Tree => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
export function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (value[key] === undefined ? [] : [[key, sorted(value[key])]])));
}

export const atom = (read: Atom['read']): Atom => ({ t: 'atom', read });
export const when = (ok: (value: unknown) => boolean) => atom((value) => (ok(value) ? value : undefined));
export const text = (max: number): Text => ({ t: 'text', max });
export const styled = (read: Styled['read']): Styled => ({ t: 'styled', read });
export const fields = (of: Fields['of'], more: Partial<Fields> = {}): Fields => ({ t: 'map', of, ...more });
export const dict = (name: RegExp, of: Atom): Named => ({ t: 'dict', name, of });
export const list = (key: string, max: number, of: List['of'], name = ID): List => ({ t: 'list', key, max, of, name });
export const grid = (max: number, size: Atom, of: Fields, empty: () => Tree): Grid => ({ t: 'grid', max, size, of, empty });

// --- Reading one ---
// A copy with only what belongs in it, so nothing odd from someone else's page
// gets further, and one that says the same thing always looks the same: empty
// text, lists and parts are left out.
const NOT_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
export const copy = (value: unknown): unknown => (value === undefined ? undefined : JSON.parse(JSON.stringify(value), (key, entry: unknown) => (NOT_NAMES.has(key) ? undefined : entry)));
const cut = (value: string, max: number) => {
  if (value.length <= max) return value;
  const last = value.charCodeAt(max - 1);
  return value.slice(0, last >= 0xd800 && last < 0xdc00 ? max - 1 : max);
};
const none = (value: unknown) => value === undefined || value === '' || (Array.isArray(value) && !value.length) || (isObject(value) && !Object.keys(value).length);

// The same for a part of one.
export const readShape = (shape: Shape, value: unknown) => clean(shape, value, true);
function clean(shape: Shape, value: unknown, mine: boolean): unknown {
  switch (shape.t) {
    case 'atom': return value === undefined || value === null ? undefined : copy(shape.read(value)) ?? undefined;
    case 'text': return typeof value === 'string' && value ? cut(value, shape.max) : undefined;
    case 'styled': {
      const paras = Array.isArray(value) ? shape.read(copy(value)) : undefined;
      return paras && parasOfFlat(flatOf(paras));
    }
    case 'map': {
      if (!isObject(value) || (shape.only && !mine)) return undefined;
      const out: Tree = {};
      for (const key of Object.keys(shape.of)) {
        const entry = Object.hasOwn(value, key) ? clean(shape.of[key], value[key], mine) : undefined;
        if (!(shape.of[key].t === 'atom' ? entry === undefined : none(entry))) out[key] = entry;
      }
      return shape.needs && out[shape.needs] === undefined ? undefined : out;
    }
    case 'dict': {
      if (!isObject(value)) return undefined;
      return Object.fromEntries(Object.entries(value).slice(0, MAX_NAMED).flatMap(([key, entry]) => {
        const read = shape.name.test(key) && !NOT_NAMES.has(key) ? clean(shape.of, entry, mine) : undefined;
        return read === undefined ? [] : [[key, read]];
      }));
    }
    case 'list': {
      const seen = new Set<string>();
      return (Array.isArray(value) ? value : []).flatMap((entry) => {
        const name = keyOf(shape, entry);
        if (!name || seen.has(name) || seen.size >= shape.max) return [];
        const read = clean(shape.of, entry, mine);
        if (!isObject(read) || read[shape.key] !== name) return [];
        seen.add(name);
        return [read];
      });
    }
    case 'grid': {
      if (!isObject(value)) return undefined;
      const sizes = (all: unknown) => (Array.isArray(all) ? all.slice(0, shape.max) : []).flatMap((size) => clean(shape.size, size, mine) as number | undefined ?? []);
      const [cols, rows] = [sizes(value.cols), sizes(value.rows)];
      if (!cols.length || !rows.length) return undefined;
      const given = Array.isArray(value.cells) ? value.cells as unknown[] : [];
      const at = (row: number, col: number) => (Array.isArray(given[row]) ? (given[row] as unknown[])[col] : undefined);
      return { cols, rows, cells: rows.map((_, row) => cols.map((_col, col) => ({ ...shape.empty(), ...clean(shape.of, at(row, col), mine) as Tree | undefined }))) } satisfies Table;
    }
    case 'row': return undefined;
  }
}
const MAX_NAMED = 201;
const keyOf = (shape: List, entry: unknown) => {
  const name = isObject(entry) ? entry[shape.key] : undefined;
  return typeof name === 'string' && (shape.name ?? ID).test(name) && !NOT_NAMES.has(name) ? name : undefined;
};

// --- Changes ---
// `p` leads from the whole to a part of it: the names of fields, the ids of
// things in a list, and numbers of rows and columns in a table.
export type Op =
  // A field is this now, or is gone.
  | { t: 'set'; p: string[]; v?: unknown }
  // In some text, `del` characters from `at` are replaced.
  | { t: 'text'; p: string[]; at: number; del: number; ins: string }
  // The same in styled text.
  | { t: 'styled'; p: string[]; at: number; del: number; ins: Piece[] }
  // In a list, something new or moved comes after another, or first.
  | { t: 'add'; p: string[]; after?: string; v: unknown }
  | { t: 'move'; p: string[]; after?: string }
  | { t: 'del'; p: string[] };

export function opsFrom(value: unknown): Op[] {
  return (Array.isArray(value) ? value : []).flatMap((raw: unknown): Op[] => {
    if (!isObject(raw) || !Array.isArray(raw.p) || !raw.p.length || raw.p.length > 12 || !raw.p.every((part) => typeof part === 'string' && !NOT_NAMES.has(part))) return [];
    const p = raw.p as string[];
    const after = typeof raw.after === 'string' ? { after: raw.after } : {};
    const count = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0;
    switch (raw.t) {
      case 'set': return [{ t: 'set', p, ...(raw.v === undefined ? {} : { v: raw.v }) }];
      case 'text': return count(raw.at) && count(raw.del) && typeof raw.ins === 'string' ? [{ t: 'text', p, at: raw.at as number, del: raw.del as number, ins: raw.ins }] : [];
      case 'styled': return count(raw.at) && count(raw.del) ? [{ t: 'styled', p, at: raw.at as number, del: raw.del as number, ins: piecesFrom(raw.ins) }] : [];
      case 'add': return [{ t: 'add', p, ...after, v: raw.v }];
      case 'move': return [{ t: 'move', p, ...after }];
      case 'del': return [{ t: 'del', p }];
      default: return [];
    }
  });
}

// Says whether two pages have the same. What hasn't changed since the last time
// isn't gone through again.
const sums = new WeakMap<object, string>();
export function quickSum(value: unknown): string {
  if (typeof value !== 'object' || value === null) return hash(JSON.stringify(value) ?? '');
  const known = sums.get(value);
  if (known) return known;
  const sum = hash(Array.isArray(value) ? `[${value.map(quickSum).join()}]`
    : `{${Object.keys(value).sort().flatMap((key) => ((value as Tree)[key] === undefined ? [] : [`${JSON.stringify(key)}:${quickSum((value as Tree)[key])}`])).join()}}`);
  sums.set(value, sum);
  return sum;
}
export function hash(all: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < all.length; i += 1) {
    const code = all.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b) + i | 0;
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

// --- One replacement in a text ---
export type Splice = { at: number; del: number; ins: string };
// The one replacement that leads from one text to another.
export function spliceOf(from: string, to: string): Splice | undefined {
  if (from === to) return undefined;
  const least = Math.min(from.length, to.length);
  let start = 0;
  while (start < least && from[start] === to[start]) start += 1;
  let end = 0;
  while (end < least - start && from[from.length - 1 - end] === to[to.length - 1 - end]) end += 1;
  // Never between the two halves of an emoji.
  const high = (code: number) => code >= 0xd800 && code < 0xdc00;
  const low = (code: number) => code >= 0xdc00 && code < 0xe000;
  if (start && high(from.charCodeAt(start - 1))) start -= 1;
  if (end && low(from.charCodeAt(from.length - end))) end -= 1;
  return { at: start, del: from.length - end - start, ins: to.slice(start, to.length - end) };
}
// Where a place in a text is after a replacement. One right where something was
// written comes before or after that.
export function carry(place: number, { at, del, ins }: Splice, side: 'before' | 'after'): number {
  if (place < at || (place === at && side === 'before')) return place;
  if (place > at + del || (place === at + del && (del > 0 || side === 'after'))) return place + ins.length - del;
  return side === 'before' ? at : at + ins.length;
}

// Both people's typing. Something added here stays before what was added at the
// same spot, as the cursor does. Otherwise two people typing there end up inside
// each other's words.
export function mergeText(base: string, mine: string, theirs: string): string {
  const [done, seen] = [spliceOf(base, mine), spliceOf(base, theirs)];
  if (!done) return theirs;
  if (!seen) return mine;
  const at = carry(done.at, seen, done.del ? 'after' : 'before');
  const end = done.del ? Math.max(at, carry(done.at + done.del, seen, 'before')) : at;
  return theirs.slice(0, at) + done.ins + theirs.slice(end);
}

const placeAfter = (entries: Entry[], within: List, after: string | undefined) => (after === undefined ? 0 : entries.findIndex((entry) => entry[within.key] === after) + 1 || entries.length);

// The most things that can stay where they are while the others move around
// them: the longest part of the new order that's in the old one's order.
function staying(was: string[], now: string[]): Set<string> {
  const place = new Map(was.map((name, index) => [name, index]));
  const places = now.map((name) => place.get(name)!);
  const ends: number[] = [];
  const before: number[] = [];
  places.forEach((value, index) => {
    let low = 0;
    let high = ends.length;
    while (low < high) { const middle = (low + high) >> 1; if (places[ends[middle]] < value) low = middle + 1; else high = middle; }
    before[index] = low ? ends[low - 1] : -1;
    ends[low] = index;
  });
  const out = new Set<string>();
  for (let index = ends.at(-1) ?? -1; index >= 0; index = before[index]) out.add(now[index]);
  return out;
}

export function treeKind(ROOT: Fields) {
  // What's at the end of a path, with what holds it. Parts on the way that
  // aren't there yet are made, if asked to; with `own`, what's on the way is
  // copied first, so it can be changed.
  type Spot = { shape: Shape; holder: Tree | Entry[] | unknown[]; key: string; list?: List };
  function spot(tree: Tree, path: string[], mine: boolean, make: boolean, own = false): Spot | undefined {
    let shape: Shape = ROOT;
    let node: unknown = tree;
    const down = (holder: Tree, key: string) => {
      const value = holder[key];
      if (own) holder[key] = Array.isArray(value) ? [...value] : { ...value as Tree };
      return holder[key];
    };
    for (let i = 0; i < path.length; i += 1) {
      const key = path[i];
      const last = i === path.length - 1;
      let next: Shape;
      if (shape.t === 'list') {
        const within: List = shape;
        const entries = node as Entry[];
        if (last) return { shape: within.of, holder: entries, key, list: within };
        const index = entries.findIndex((candidate) => candidate[within.key] === key);
        if (index < 0) return undefined;
        node = down(entries as unknown as Tree, String(index));
        shape = within.of;
        continue;
      }
      if (shape.t === 'map') {
        if ((shape.only && !mine) || !Object.hasOwn(shape.of, key)) return undefined;
        next = shape.of[key];
      } else if (shape.t === 'dict' && shape.name.test(key)) next = shape.of;
      else if (shape.t === 'grid' && (key === 'cols' || key === 'rows')) next = { t: 'row', of: shape.size };
      else if (shape.t === 'grid' && key === 'cells') next = { t: 'row', of: { t: 'row', of: shape.of } };
      else if (shape.t === 'row' && /^\d{1,3}$/.test(key) && Number(key) < (node as unknown[]).length) next = shape.of;
      else return undefined;
      const holder = node as Tree;
      if (last) return { shape: next, holder, key };
      if (holder[key] === undefined) {
        if (!make || (next.t !== 'list' && next.t !== 'map' && next.t !== 'dict')) return undefined;
        holder[key] = next.t === 'list' ? [] : {};
      }
      node = down(holder, key);
      shape = next;
    }
    return undefined;
  }

  // Applies changes to a tree, whose top is changed in place, and gives those
  // that did something.
  function applyOps(tree: Tree, ops: Op[], mine: boolean): Op[] {
    return ops.filter((op) => applyOne(tree, op, mine));
  }

  function applyOne(tree: Tree, op: Op, mine: boolean): boolean {
    if (op.t === 'add') {
      const at = spot(tree, [...op.p, ''], mine, true, true);
      const within = at?.list;
      if (!within) return tidied(tree, op.p, false);
      const entries = at.holder as Entry[];
      const name = keyOf(within, op.v);
      const value = clean(within.of, op.v, mine);
      if (!name || !isObject(value) || value[within.key] !== name || entries.length >= within.max || entries.some((entry) => entry[within.key] === name)) return tidied(tree, op.p, false);
      entries.splice(placeAfter(entries, within, op.after), 0, value);
      return true;
    }
    const at = spot(tree, op.p, mine, op.t === 'set' || op.t === 'text', true);
    const above = op.p.slice(0, -1);
    if (!at) return tidied(tree, above, false);
    if (at.list) {
      const entries = at.holder as Entry[];
      const { key } = at.list;
      const index = entries.findIndex((entry) => entry[key] === at.key);
      if (index < 0) return false;
      if (op.t === 'del') { entries.splice(index, 1); return tidied(tree, above, true); }
      if (op.t === 'move') {
        if (op.after === at.key) return false;
        const [entry] = entries.splice(index, 1);
        const to = placeAfter(entries, at.list, op.after);
        entries.splice(to, 0, entry);
        return to !== index;
      }
      // Something in a list that's replaced whole, such as a rule.
      if (op.t !== 'set' || at.shape.t !== 'atom') return false;
      const value = clean(at.shape, op.v, mine);
      if (!isObject(value) || value[key] !== at.key || same(entries[index], value)) return false;
      entries[index] = value;
      return true;
    }
    const holder = at.holder as Tree;
    const before = holder[at.key];
    if (op.t === 'text' && at.shape.t === 'text') {
      const was = (before as string | undefined) ?? '';
      if (op.at + op.del > was.length) return tidied(tree, above, false);
      const value = cut(was.slice(0, op.at) + op.ins + was.slice(op.at + op.del), at.shape.max);
      if (value) holder[at.key] = value; else delete holder[at.key];
      return tidied(tree, above, value !== was);
    }
    if (op.t === 'styled' && at.shape.t === 'styled') {
      const spliced = before ? splicePieces(before as Para[], op) : undefined;
      const value = spliced && clean(at.shape, spliced, mine);
      if (!value || same(before, value)) return false;
      holder[at.key] = value;
      return true;
    }
    if (op.t !== 'set' || !(at.shape.t === 'atom' || at.shape.t === 'styled' || at.shape.t === 'grid')) return tidied(tree, above, false);
    // What something is, or which one, stays.
    const parent = spot(tree, above, mine, false);
    const value = clean(at.shape, op.v, mine);
    const fixed = (parent?.list && at.key === parent.list.key) || (value === undefined && (op.v !== undefined || Array.isArray(holder) || (parent?.shape.t === 'map' && parent.shape.needs === at.key)));
    if (fixed || same(before, value)) return tidied(tree, above, false);
    if (value === undefined) delete holder[at.key]; else holder[at.key] = value;
    return tidied(tree, above, true);
  }

  // Parts left empty along a path go.
  function tidied<T>(tree: Tree, path: string[], result: T): T {
    for (let length = path.length; length > 0; length -= 1) {
      const at = spot(tree, path.slice(0, length), true, false);
      if (!at || at.list || Array.isArray(at.holder)) break;
      const holder = at.holder as Tree;
      if (holder[at.key] === undefined || !none(holder[at.key])) break;
      // Everything above was copied when the change was made.
      delete holder[at.key];
    }
    return result;
  }

  // --- From one to another ---
  function changesBetween(from: Tree, to: Tree): Op[] {
    const ops: Op[] = [];
    between(ROOT, from, to, [], ops);
    return ops;
  }

  const replaced = (from: unknown, to: unknown, p: string[], ops: Op[]) => { if (!same(from, to)) ops.push({ t: 'set', p, ...(to === undefined ? {} : { v: to }) }); };
  function between(shape: Shape, from: unknown, to: unknown, p: string[], ops: Op[]) {
    if (from === to) return;
    switch (shape.t) {
      case 'atom': replaced(from, to, p, ops); return;
      case 'text': {
        const splice = spliceOf((from as string | undefined) ?? '', (to as string | undefined) ?? '');
        if (splice) ops.push({ t: 'text', p, ...splice });
        return;
      }
      case 'styled': {
        if (!from || !to) { replaced(from, to, p, ops); return; }
        const splice = styledSplice(from as Para[], to as Para[]);
        if (splice) ops.push({ t: 'styled', p, ...splice });
        return;
      }
      case 'map':
        for (const key of Object.keys(shape.of)) between(shape.of[key], (from as Tree | undefined)?.[key], (to as Tree | undefined)?.[key], [...p, key], ops);
        return;
      case 'dict':
        for (const key of new Set([...Object.keys((from as Tree | undefined) ?? {}), ...Object.keys((to as Tree | undefined) ?? {})])) between(shape.of, (from as Tree | undefined)?.[key], (to as Tree | undefined)?.[key], [...p, key], ops);
        return;
      case 'grid': {
        const [was, now] = [from, to] as Array<Table | undefined>;
        if (!was || !now || was.cols.length !== now.cols.length || was.rows.length !== now.rows.length) { replaced(from, to, p, ops); return; }
        for (const key of ['cols', 'rows'] as const) now[key].forEach((size, index) => between(shape.size, was[key][index], size, [...p, key, String(index)], ops));
        now.cells.forEach((row, r) => row.forEach((cell, c) => between(shape.of, was.cells[r][c], cell, [...p, 'cells', String(r), String(c)], ops)));
        return;
      }
      case 'row': return;
      case 'list': {
        const [was, now] = [from, to].map((entries) => (entries as Entry[] | undefined) ?? []);
        const before = new Map(was.map((entry) => [entry[shape.key] as string, entry]));
        const after = new Set(now.map((entry) => entry[shape.key] as string));
        for (const name of before.keys()) if (!after.has(name)) ops.push({ t: 'del', p: [...p, name] });
        const still = staying(was.map((entry) => entry[shape.key] as string).filter((name) => after.has(name)), [...after].filter((name) => before.has(name)));
        let last: string | undefined;
        for (const entry of now) {
          const name = entry[shape.key] as string;
          const place = last === undefined ? {} : { after: last };
          if (!before.has(name)) ops.push({ t: 'add', p, ...place, v: entry });
          else if (!still.has(name)) ops.push({ t: 'move', p: [...p, name], ...place });
          last = name;
        }
        for (const entry of now) { const name = entry[shape.key] as string; if (before.has(name)) between(shape.of, before.get(name), entry, [...p, name], ops); }
      }
    }
  }

  // --- What's unsent here, on top of someone else's changes ---
  // `base` is what both began with. Where both changed the same, mine stands, as
  // it will arrive after theirs; text keeps both. What they deleted is gone.
  const merge = (base: Tree, mine: Tree, theirs: Tree): Tree => (base === mine ? theirs : base === theirs ? mine : trimmed(ROOT, merged(ROOT, base, mine, theirs), [base, mine, theirs]) as Tree);

  // Putting two together can go over a limit, and leave something empty. What
  // came from one side whole is as it should be already.
  function trimmed(shape: Shape, value: unknown, from: unknown[]): unknown {
    if (value === undefined || from.includes(value)) return value;
    const inside = (key: string | number) => from.map((side) => (side as Tree | undefined)?.[key]);
    if (shape.t === 'map' && isObject(value)) {
      const out: Tree = {};
      for (const key of Object.keys(shape.of)) {
        const entry = trimmed(shape.of[key], value[key], inside(key));
        if (!(shape.of[key].t === 'atom' ? entry === undefined : none(entry))) out[key] = entry;
      }
      return shape.needs && out[shape.needs] === undefined ? undefined : out;
    }
    if (shape.t === 'list' && Array.isArray(value)) {
      const sides = from.map((side) => new Map(((side as Entry[] | undefined) ?? []).map((entry) => [entry[shape.key], entry])));
      return value.slice(0, shape.max).flatMap((entry: Entry) => trimmed(shape.of, entry, sides.map((side) => side.get(entry[shape.key]))) ?? []);
    }
    return clean(shape, value, true);
  }

  function merged(shape: Shape, base: unknown, mine: unknown, theirs: unknown): unknown {
    if (base === mine) return theirs;
    if (base === theirs || mine === theirs) return mine;
    switch (shape.t) {
      case 'atom': return same(base, mine) ? theirs : mine;
      case 'text': return mergeText((base as string | undefined) ?? '', (mine as string | undefined) ?? '', (theirs as string | undefined) ?? '');
      case 'styled': return mine === undefined ? mine : theirs === undefined && base !== undefined ? theirs : mergeStyled(base as Para[] | undefined, mine as Para[], theirs as Para[] | undefined);
      case 'map': case 'dict': {
        const all = [base, mine, theirs].map((value) => (value as Tree | undefined) ?? {});
        const keys = shape.t === 'map' ? Object.keys(shape.of) : [...new Set(all.flatMap(Object.keys))];
        return Object.fromEntries(keys.flatMap((key) => {
          const value = merged(shape.t === 'map' ? shape.of[key] : shape.of, all[0][key], all[1][key], all[2][key]);
          return value === undefined ? [] : [[key, value]];
        }));
      }
      case 'grid': return base && mine && theirs ? mergedGrid(shape, base as Table, mine as Table, theirs as Table) : mine;
      case 'row': return mine;
      case 'list': {
        const [was, here, there] = [base, mine, theirs].map((value) => (value as Entry[] | undefined) ?? []);
        const name = (entry: Entry) => entry[shape.key] as string;
        const [old, own] = [new Map(was.map((entry) => [name(entry), entry])), new Map(here.map((entry) => [name(entry), entry]))];
        // Theirs, without what I deleted, and with what I changed.
        const out = there.filter((entry) => own.has(name(entry)) || !old.has(name(entry)))
          .map((entry) => (own.has(name(entry)) ? merged(shape.of, old.get(name(entry)), own.get(name(entry)), entry) as Entry : entry));
        // What I moved or added goes after what it was after, or what's left of it.
        const still = staying(was.map(name).filter((one) => own.has(one)), here.map(name).filter((one) => old.has(one)));
        const left: string[] = [];
        for (const entry of here) {
          const one = name(entry);
          const at = out.findIndex((candidate) => name(candidate) === one);
          const added = !old.has(one);
          // Deleted by them.
          if (at < 0 && !added) continue;
          if (added ? at < 0 : !still.has(one)) {
            const value = at < 0 ? entry : out.splice(at, 1)[0];
            const last = left.at(-1);
            out.splice(last === undefined ? 0 : out.findIndex((candidate) => name(candidate) === last) + 1, 0, value);
          }
          left.push(one);
        }
        return out;
      }
    }
  }

  // Rows and columns have no ids. Which ones someone added or took out is worked
  // out from what's in them; each cell that's left is put together on its own.
  function mergedGrid(shape: Grid, base: Table, mine: Table, theirs: Table): Table | undefined {
    const [mineRows, theirRows] = [mine, theirs].map((to) => lines(base.rows.length, to.rows.length, (b, t) => alike(base.cells[b], to.cells[t])));
    const column = (table: Table, col: number) => table.cells.map((row) => row[col]);
    const [mineCols, theirCols] = [[mine, mineRows], [theirs, theirRows]].map(([to, rows]) => lines(base.cols.length, (to as Table).cols.length, (b, t) => {
      const [was, now] = [column(base, b), column(to as Table, t)];
      return was.reduce((sum, cell, r) => { const at = (rows as Lines).to[r]; return sum + (at >= 0 && same(cell, now[at]) ? 1 : 0); }, 0);
    }));
    const [rows, cols] = [weave(mineRows, theirRows), weave(mineCols, theirCols)];
    const size = (key: 'rows' | 'cols', { b, m, t }: Line) => (b === undefined ? (m === undefined ? theirs[key][t!] : mine[key][m]) : merged(shape.size, base[key][b], mine[key][m!], theirs[key][t!]) as number);
    if (!rows.length || !cols.length) return undefined;
    return {
      cols: cols.map((line) => size('cols', line)), rows: rows.map((line) => size('rows', line)),
      cells: rows.map((row) => cols.map((col) => {
        const cell = (table: Table, r: number | undefined, c: number | undefined) => (r === undefined || c === undefined ? undefined : table.cells[r][c]);
        const [was, here, there] = [cell(base, row.b, col.b), cell(mine, row.m, col.m), cell(theirs, row.t, col.t)];
        if (was && here && there) return merged(shape.of, was, here, there) as Tree;
        // One in a new row of theirs and a new column of mine.
        return here ?? there ?? shape.empty();
      })),
    };
  }

  return {
    from: (value: unknown, mine = true): Tree => (clean(ROOT, value, mine) ?? {}) as Tree,
    applyOps, changesBetween, merge,
  };
}

// --- Rows and columns ---
// Which line of one table is which of another: `to[b]` for those there before,
// or -1.
type Lines = { to: number[]; count: number };
type Line = { b?: number; m?: number; t?: number };
const alike = (a: Tree[], b: Tree[]) => a.reduce((sum, cell, i) => sum + (b[i] !== undefined && same(cell, b[i]) ? 1 : 0), 0);
// Lines are added or taken out in one place, where the rest matches best.
function lines(was: number, now: number, match: (b: number, t: number) => number): Lines {
  const gap = now - was;
  const least = Math.min(was, now);
  let best = 0;
  let score = 0;
  let top = 0;
  // From everything after the place that changed, one at a time to before it.
  for (let at = 0; gap && at < least; at += 1) {
    score += match(at, at) - (gap > 0 ? match(at, at + gap) : match(at - gap, at));
    if (score >= top) { top = score; best = at + 1; }
  }
  return { count: now, to: Array.from({ length: was }, (_, b) => (b < best ? b : gap < 0 && b < best - gap ? -1 : b + gap)) };
}
// Those left by both, with what each added where they did.
function weave(mine: Lines, theirs: Lines): Line[] {
  const out: Line[] = [];
  const added = ({ to, count }: Lines) => { const kept = new Set(to); return Array.from({ length: count }, (_, i) => i).filter((i) => !kept.has(i)); };
  const [m, t] = [added(mine), added(theirs)];
  const until = (all: number[], end: number, key: 'm' | 't') => { while (all.length && all[0] < end) out.push({ [key]: all.shift() }); };
  mine.to.forEach((at, b) => {
    const there = theirs.to[b];
    if (there >= 0) until(t, there, 't');
    if (at >= 0) until(m, at, 'm');
    if (at >= 0 && there >= 0) out.push({ b, m: at, t: there });
  });
  until(t, Infinity, 't');
  until(m, Infinity, 'm');
  return out;
}
