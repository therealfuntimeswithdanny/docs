import { DEFAULT_ENDING, endingsFrom, linkNamesFrom, LOGIC_MAX, logicFrom } from './logic.ts';
import { BRAND_MAX, cleanLink, lookFrom } from './look.ts';
import {
  type FormItem, type FormSettings, hasOptions, itemsFrom, MAX_ITEMS, MAX_OPTIONS, MAX_SUBMIT_LABEL, MAX_THANKS_HEADING, optionIdsOf, settingsFrom,
} from './model.ts';

// A form edited together is a tree: things with ids in an order (questions,
// their options, rules, endings, scores), text that several people can type in,
// and everything else, which is replaced whole. This is what changes to it are,
// how they're applied, and how what's unsent here is redone on top of someone
// else's. See live.ts for who does it when.
//
// Everyone applies the same changes in the same order, so whatever is refused
// here has to be refused the same way everywhere: a change that doesn't fit is
// left out, by its shape alone.

// --- The shape of a form ---
// Read from whatever is there: nothing if it can't be one.
type Atom = { t: 'atom'; read: (value: unknown) => unknown };
type Text = { t: 'text'; max: number };
type Fields = { t: 'map'; of: Record<string, Shape>; needs?: string; only?: 'maker' };
type Named = { t: 'dict'; name: RegExp; of: Atom };
type List = { t: 'list'; key: string; max: number; name?: RegExp; of: Fields | Atom };
type Shape = Atom | Text | Fields | Named | List;

export type Tree = Record<string, unknown>;
type Entry = Record<string, unknown>;

const ID = /^[a-zA-Z0-9_-]{1,64}$/;
const isObject = (value: unknown): value is Tree => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
export function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().flatMap((key) => (value[key] === undefined ? [] : [[key, sorted(value[key])]])));
}

const atom = (read: Atom['read']): Atom => ({ t: 'atom', read });
const when = (ok: (value: unknown) => boolean) => atom((value) => (ok(value) ? value : undefined));
const text = (max: number): Text => ({ t: 'text', max });
const fields = (of: Fields['of'], more: Partial<Fields> = {}): Fields => ({ t: 'map', of, ...more });
const list = (key: string, max: number, of: List['of'], name = ID): List => ({ t: 'list', key, max, of, name });

const ANY_ID = /^@?[a-zA-Z0-9_-]{1,64}$/;
const isId = (value: unknown) => typeof value === 'string' && ANY_ID.test(value);
const flag = when((value) => typeof value === 'boolean');
const id = when(isId);
const time = when((value) => typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value)));
const amount = when((value) => typeof value === 'string' && value.length <= 20);
const blob = when((value) => isObject(value) && value.$type === 'blob');
const look = (key: string) => atom((value) => (lookFrom({ [key]: value }) as Tree | undefined)?.[key]);
const itemField = (type: string, key: string) => atom((value) => (itemsFrom([{ id: 'a', type, title: '', [key]: value }])[0] as Tree | undefined)?.[key]);

const ITEM = fields({
  id,
  type: atom((value) => itemsFrom([{ id: 'a', type: value }])[0]?.type),
  title: text(5000), description: text(20_000), alt: text(2000),
  required: flag, other: flag,
  options: list('id', MAX_OPTIONS, fields({ id, text: text(1000) })),
  validation: itemField('short', 'validation'), files: itemField('file', 'files'),
  image: blob, score: id,
}, { needs: 'type' });

const SETTINGS = fields({
  accepting: flag, limitOne: flag, allowEdit: flag, progressBar: flag, numbers: flag, celebrate: flag, hideScores: flag, hadLog: flag, emailCopy: flag,
  requireSignIn: when((value) => value === false), hadAnonymous: flag,
  closesAt: time, closedAt: time,
  closedMessage: text(5000), confirmation: text(5000), submitLabel: text(MAX_SUBMIT_LABEL), thanksHeading: text(MAX_THANKS_HEADING),
  look: fields({
    ...Object.fromEntries([
      'accent', 'background', 'headingFont', 'bodyFont', 'pattern', 'mode', 'textSize', 'align', 'corners', 'cards', 'buttons', 'width', 'strip', 'cover', 'logo', 'backdrop',
    ].map((key) => [key, look(key)])),
    brand: fields({
      name: text(BRAND_MAX.name), tagline: text(BRAND_MAX.tagline), footer: text(BRAND_MAX.footer),
      url: atom(cleanLink), links: atom((value) => lookFrom({ brand: { links: value } })?.brand?.links),
    }),
  }),
  logic: fields({
    // A rule only makes sense as a whole, and so does where a page leads.
    rules: list('id', LOGIC_MAX.rules, atom((value) => logicFrom({ rules: [value] })?.rules[0]), ANY_ID),
    after: list('from', LOGIC_MAX.items, atom((value) => logicFrom({ after: [value] })?.after[0]), ANY_ID),
  }),
  endings: list('id', LOGIC_MAX.endings, fields({
    id, heading: text(LOGIC_MAX.heading), message: text(LOGIC_MAX.message), alt: text(2000),
    confetti: flag, copy: flag, unsaved: flag, image: blob,
    scores: when((value) => Array.isArray(value) && value.length <= LOGIC_MAX.scores && value.every(isId)),
    button: atom((value) => endingsFrom([{ id: 'a', button: value }])?.[0].button),
  }), new RegExp(`^(${DEFAULT_ENDING}|[a-zA-Z0-9_-]{1,64})$`)),
  scores: list('id', LOGIC_MAX.scores, fields({
    id, name: text(LOGIC_MAX.name), before: text(LOGIC_MAX.around), after: text(LOGIC_MAX.around), outOf: flag,
    parts: list('question', LOGIC_MAX.parts, fields({ question: id, each: amount, times: id, points: { t: 'dict', name: ANY_ID, of: amount } })),
  })),
  linkValues: atom(linkNamesFrom),
});

const FORM = fields({
  title: text(1000), description: text(20_000),
  items: list('id', MAX_ITEMS, ITEM),
  settings: SETTINGS,
  brandKit: when((value) => typeof value === 'string' && value.length <= 600),
  // Only whoever made the form changes these.
  own: fields({ published: flag }, { only: 'maker' }),
});

// --- Reading one ---
// A copy with only what belongs in it, so nothing odd from someone else's page
// gets further, and a form that says the same thing always looks the same:
// empty text, lists and parts are left out.
const NOT_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
const copy = (value: unknown): unknown => (value === undefined ? undefined : JSON.parse(JSON.stringify(value), (key, entry: unknown) => (NOT_NAMES.has(key) ? undefined : entry)));
const cut = (value: string, max: number) => {
  if (value.length <= max) return value;
  const last = value.charCodeAt(max - 1);
  return value.slice(0, last >= 0xd800 && last < 0xdc00 ? max - 1 : max);
};
const none = (value: unknown) => value === undefined || value === '' || (Array.isArray(value) && !value.length) || (isObject(value) && !Object.keys(value).length);

function clean(shape: Shape, value: unknown, mine: boolean): unknown {
  switch (shape.t) {
    case 'atom': return value === undefined || value === null ? undefined : copy(shape.read(value)) ?? undefined;
    case 'text': return typeof value === 'string' && value ? cut(value, shape.max) : undefined;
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
      return Object.fromEntries(Object.entries(value).slice(0, MAX_OPTIONS + 1).flatMap(([key, entry]) => {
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
  }
}
const keyOf = (shape: List, entry: unknown) => {
  const name = isObject(entry) ? entry[shape.key] : undefined;
  return typeof name === 'string' && (shape.name ?? ID).test(name) && !NOT_NAMES.has(name) ? name : undefined;
};
export const treeFrom = (value: unknown, mine = true): Tree => clean(FORM, value, mine) as Tree;

// --- Changes ---
// `p` leads from the form to a part of it: the names of fields, and the ids of
// things in a list.
export type Op =
  // A field is this now, or is gone.
  | { t: 'set'; p: string[]; v?: unknown }
  // In some text, `del` characters from `at` are replaced.
  | { t: 'text'; p: string[]; at: number; del: number; ins: string }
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
      case 'add': return [{ t: 'add', p, ...after, v: raw.v }];
      case 'move': return [{ t: 'move', p, ...after }];
      case 'del': return [{ t: 'del', p }];
      default: return [];
    }
  });
}

// What's at the end of a path, with what holds it. Parts on the way that aren't
// there yet are made, if asked to.
type Spot = { shape: Shape; holder: Tree | Entry[]; key: string; list?: List };
function spot(form: Tree, path: string[], mine: boolean, make: boolean): Spot | undefined {
  let shape: Shape = FORM;
  let node: unknown = form;
  for (let i = 0; i < path.length; i += 1) {
    const key = path[i];
    const last = i === path.length - 1;
    let next: Shape;
    if (shape.t === 'list') {
      const within: List = shape;
      const entries = node as Entry[];
      if (last) return { shape: within.of, holder: entries, key, list: within };
      const entry = entries.find((candidate) => candidate[within.key] === key);
      if (!entry) return undefined;
      node = entry;
      shape = within.of;
      continue;
    }
    if (shape.t === 'map') {
      if ((shape.only && !mine) || !Object.hasOwn(shape.of, key)) return undefined;
      next = shape.of[key];
    } else if (shape.t === 'dict' && shape.name.test(key)) next = shape.of;
    else return undefined;
    const holder = node as Tree;
    if (last) return { shape: next, holder, key };
    if (holder[key] === undefined) {
      if (!make || next.t === 'atom' || next.t === 'text') return undefined;
      holder[key] = next.t === 'list' ? [] : {};
    }
    node = holder[key];
    shape = next;
  }
  return undefined;
}

// Applies changes to a form, in place, and gives those that did something.
export function applyOps(form: Tree, ops: Op[], mine: boolean): Op[] {
  return ops.filter((op) => applyOne(form, op, mine));
}

function applyOne(form: Tree, op: Op, mine: boolean): boolean {
  if (op.t === 'add') {
    const at = spot(form, [...op.p, ''], mine, true);
    const within = at?.list;
    if (!within) return tidied(form, op.p, false);
    const entries = at.holder as Entry[];
    const name = keyOf(within, op.v);
    const value = clean(within.of, op.v, mine);
    if (!name || !isObject(value) || value[within.key] !== name || entries.length >= within.max || entries.some((entry) => entry[within.key] === name)) return tidied(form, op.p, false);
    entries.splice(placeAfter(entries, within, op.after), 0, value);
    return true;
  }
  const at = spot(form, op.p, mine, op.t === 'set' || op.t === 'text');
  if (!at) return tidied(form, op.p.slice(0, -1), false);
  if (at.list) {
    const entries = at.holder as Entry[];
    const { key } = at.list;
    const index = entries.findIndex((entry) => entry[key] === at.key);
    if (index < 0) return false;
    if (op.t === 'del') { entries.splice(index, 1); return tidied(form, op.p.slice(0, -1), true); }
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
    if (op.at + op.del > was.length) return tidied(form, op.p.slice(0, -1), false);
    const value = cut(was.slice(0, op.at) + op.ins + was.slice(op.at + op.del), at.shape.max);
    if (value) holder[at.key] = value; else delete holder[at.key];
    return tidied(form, op.p.slice(0, -1), value !== was);
  }
  if (op.t !== 'set' || at.shape.t !== 'atom') return tidied(form, op.p.slice(0, -1), false);
  // What something is, or which one, stays.
  const parent = spot(form, op.p.slice(0, -1), mine, false);
  const value = clean(at.shape, op.v, mine);
  const fixed = (parent?.list && at.key === parent.list.key) || (value === undefined && (op.v !== undefined || (parent?.shape.t === 'map' && parent.shape.needs === at.key)));
  if (fixed || same(before, value)) return tidied(form, op.p.slice(0, -1), false);
  if (value === undefined) delete holder[at.key]; else holder[at.key] = value;
  return tidied(form, op.p.slice(0, -1), true);
}

const placeAfter = (entries: Entry[], within: List, after: string | undefined) => (after === undefined ? 0 : entries.findIndex((entry) => entry[within.key] === after) + 1 || entries.length);

// Parts left empty along a path go.
function tidied<T>(form: Tree, path: string[], result: T): T {
  for (let length = path.length; length > 0; length -= 1) {
    const at = spot(form, path.slice(0, length), true, false);
    if (!at || at.list) break;
    const holder = at.holder as Tree;
    if (holder[at.key] === undefined || !none(holder[at.key])) break;
    delete holder[at.key];
  }
  return result;
}

// --- From one form to another ---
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

export function changesBetween(from: Tree, to: Tree): Op[] {
  const ops: Op[] = [];
  between(FORM, from, to, [], ops);
  return ops;
}

function between(shape: Shape, from: unknown, to: unknown, p: string[], ops: Op[]) {
  switch (shape.t) {
    case 'atom':
      if (!same(from, to)) ops.push({ t: 'set', p, ...(to === undefined ? {} : { v: to }) });
      return;
    case 'text': {
      const splice = spliceOf((from as string | undefined) ?? '', (to as string | undefined) ?? '');
      if (splice) ops.push({ t: 'text', p, ...splice });
      return;
    }
    case 'map':
      for (const key of Object.keys(shape.of)) between(shape.of[key], (from as Tree | undefined)?.[key], (to as Tree | undefined)?.[key], [...p, key], ops);
      return;
    case 'dict':
      for (const key of new Set([...Object.keys((from as Tree | undefined) ?? {}), ...Object.keys((to as Tree | undefined) ?? {})])) between(shape.of, (from as Tree | undefined)?.[key], (to as Tree | undefined)?.[key], [...p, key], ops);
      return;
    case 'list': {
      const [was, now] = [from, to].map((entries) => (entries as Entry[] | undefined) ?? []);
      if (was === now) return;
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

// --- What's unsent here, on top of someone else's changes ---
// `base` is what both began with. Where both changed the same, mine stands, as
// it will arrive after theirs; text keeps both. What they deleted is gone.
export const merge = (base: Tree, mine: Tree, theirs: Tree): Tree => clean(FORM, merged(FORM, base, mine, theirs), true) as Tree;

function merged(shape: Shape, base: unknown, mine: unknown, theirs: unknown): unknown {
  if (base === mine) return theirs;
  if (base === theirs) return mine;
  switch (shape.t) {
    case 'atom': return same(base, mine) ? theirs : mine;
    case 'text': {
      const [was, here, there] = [base, mine, theirs].map((value) => (value as string | undefined) ?? '');
      const [done, seen] = [spliceOf(was, here), spliceOf(was, there)];
      if (!done) return there;
      if (!seen) return here;
      const at = carry(done.at, seen, 'after');
      const end = done.del ? Math.max(at, carry(done.at + done.del, seen, 'before')) : at;
      return there.slice(0, at) + done.ins + there.slice(end);
    }
    case 'map': case 'dict': {
      const all = [base, mine, theirs].map((value) => (value as Tree | undefined) ?? {});
      const keys = shape.t === 'map' ? Object.keys(shape.of) : [...new Set(all.flatMap(Object.keys))];
      return Object.fromEntries(keys.flatMap((key) => {
        const value = merged(shape.t === 'map' ? shape.of[key] : shape.of, all[0][key], all[1][key], all[2][key]);
        return value === undefined ? [] : [[key, value]];
      }));
    }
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

// Says whether two pages have the same form.
export function sumOf(form: Tree): string {
  const all = JSON.stringify(sorted(form));
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < all.length; i += 1) {
    const code = all.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b) + i | 0;
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

// --- As the editor has it ---
export type LiveContents = { title: string; description: string; items: FormItem[]; settings: FormSettings; brandKit?: string; published?: boolean };

// Options have ids here, so two people can change them at once: they're given
// out for good the first time.
export function treeOf({ title, description, items, settings, brandKit, published }: LiveContents): Tree {
  return treeFrom({
    title, description, settings, brandKit, own: { published: published || undefined },
    items: items.map((item) => {
      if (!item.options?.length) return { ...item, options: undefined };
      if (item.optionIds?.length !== item.options.length) delete item.optionIds;
      const names = optionIdsOf(item);
      return { ...item, options: item.options.map((option, index) => ({ id: names[index], text: option })) };
    }),
  });
}

export function contentsOf(tree: Tree): LiveContents {
  const { title, description, items, settings, brandKit, own } = copy(tree) as Tree;
  return {
    title: (title as string | undefined) ?? '',
    description: (description as string | undefined) ?? '',
    items: ((items as Array<Entry & { options?: Entry[] }> | undefined) ?? []).map(({ options, ...item }) => ({
      ...item, title: item.title ?? '',
      ...(options || hasOptions(item.type as FormItem['type']) ? { options: (options ?? []).map((option) => option.text ?? ''), optionIds: (options ?? []).map((option) => option.id) } : {}),
    }) as unknown as FormItem),
    settings: settingsOf(settings as Tree | undefined),
    ...(brandKit ? { brandKit: brandKit as string } : {}),
    ...((own as Tree | undefined)?.published === true ? { published: true } : {}),
  };
}
// Text as it's being typed, not as it's stored: a space at the end stays.
function settingsOf(raw: Tree = {}): FormSettings {
  const endings = raw.endings as FormSettings['endings'];
  const scores = (raw.scores as Array<Entry> | undefined)?.map((score) => ({ ...score, name: score.name ?? '', parts: score.parts ?? [] })) as FormSettings['scores'];
  const logic = raw.logic as Partial<NonNullable<FormSettings['logic']>> | undefined;
  return {
    ...settingsFrom({}), closedMessage: '', confirmation: '', ...raw,
    ...(endings ? { endings } : {}),
    ...(scores ? { scores } : {}),
    ...(logic ? { logic: { rules: logic.rules ?? [], after: logic.after ?? [] } } : {}),
  } as FormSettings;
}
