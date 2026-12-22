// The logic of a form, as stored: its rules, where each page leads, and its
// endings. All of it is in the form's `settings`, so it goes wherever they go:
// the form, the questions people see, templates and copies.
//
// This only reads and writes the shapes. What a rule does is in walk.ts.
// Nothing here knows the form's questions, so a rule about a question that was
// deleted is kept, and walk.ts says what's wrong with it.

import { cleanLink } from './look.ts';

// Ids that aren't an item's. Those can't contain an @.
export const START = '@start'; // the first page, which has no section item
export const DEFAULT_ENDING = '@default';
export const OTHER = '@other'; // the "Other" option

export type Op =
  | 'answered' | 'blank'
  | 'any' | 'all' | 'none' // options
  | 'has' | 'lacks' | 'is' // text
  | 'eq' | 'gt' | 'lt' | 'gte' | 'lte' | 'between'; // numbers, dates and times
export type Condition = {
  question?: string;
  op: Op;
  // Option ids, for any, all and none.
  options?: string[];
  // Words and phrases, for has, lacks and is.
  text?: string[];
  // A number, YYYY-MM-DD, HH:MM, or a day counted from today: today, today+14
  // or today-7. `to` is the end of `between`.
  value?: string;
  to?: string;
};

// Where a page can lead: a later page or an ending. The default ending means
// "finish the form", with whichever ending the rules pick.
export type Target = { page?: string; ending?: string };
// go: where to go after the page of the last question it asks about.
// ending: the ending to show when they finish, wherever that is.
// show, hide, require: what happens to `items`.
export type Action = 'go' | 'ending' | 'show' | 'hide' | 'require';
export const ACTIONS: Action[] = ['go', 'ending', 'show', 'hide', 'require'];
export type Rule = Target & { id: string; match: 'all' | 'any'; when: Condition[]; then: Action; items?: string[] };
// Where a page leads when no rule sends people elsewhere.
export type After = Target & { from: string };
export type Logic = { rules: Rule[]; after: After[] };

// The default ending's heading, message and confetti are the form's
// thanksHeading, confirmation and celebrate settings; its entry has the rest.
export type Ending = {
  id: string;
  heading?: string;
  message?: string;
  confetti?: boolean;
  image?: unknown;
  alt?: string;
  button?: { label?: string; url: string };
  // Shows people what they answered.
  copy?: boolean;
  // Turns people away: nothing is sent.
  unsaved?: boolean;
};

export const LOGIC_MAX = { rules: 200, conditions: 20, phrases: 50, phrase: 500, options: 200, items: 300, endings: 30, heading: 200, message: 5000, label: 60 };

const OPS = new Set<string>(['answered', 'blank', 'any', 'all', 'none', 'has', 'lacks', 'is', 'eq', 'gt', 'lt', 'gte', 'lte', 'between']);
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const list = (value: unknown, max: number) => (Array.isArray(value) ? value.slice(0, max) : []);
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : undefined);
const id = (value: unknown) => (typeof value === 'string' && /^@?[a-zA-Z0-9_-]{1,64}$/.test(value) ? value : undefined);
const ids = (value: unknown, max: number) => [...new Set(list(value, max).flatMap((entry) => id(entry) ?? []))];
// Leaves out what's undefined, so what is stored is only what is set.
const tidy = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

// A number as people type it: "12", "1.5", "1,5" or "1,000". Undefined when it
// isn't one.
export const numberFrom = (value: unknown): number | undefined => {
  let typed = typeof value === 'string' ? value.trim() : '';
  // Commas between thousands, or one before the decimals.
  if (/^[-+]?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(typed)) typed = typed.replaceAll(',', '');
  else typed = typed.replace(',', '.');
  const n = /^[-+]?(\d+\.?\d*|\.\d+)$/.test(typed) ? Number(typed) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

const targetFrom = (raw: Record<string, unknown>): Target => {
  const page = id(raw.page);
  return page ? { page } : tidy({ ending: id(raw.ending) });
};

function conditionFrom(raw: unknown): Condition | undefined {
  if (!isObject(raw) || typeof raw.op !== 'string' || !OPS.has(raw.op)) return undefined;
  return tidy<Condition>({
    question: id(raw.question),
    op: raw.op as Op,
    options: Array.isArray(raw.options) ? ids(raw.options, LOGIC_MAX.options) : undefined,
    text: Array.isArray(raw.text) ? list(raw.text, LOGIC_MAX.phrases).flatMap((entry) => text(entry, LOGIC_MAX.phrase) ?? []) : undefined,
    value: text(raw.value, 40),
    to: text(raw.to, 40),
  });
}

// A condition that can't be read makes the whole rule unreadable: without it,
// the rule would apply to more people than its owner meant.
function ruleFrom(raw: unknown): Rule | undefined {
  if (!isObject(raw)) return undefined;
  const rule = id(raw.id);
  const then = ACTIONS.find((action) => action === raw.then);
  if (!rule || !then || !Array.isArray(raw.when) || raw.when.length > LOGIC_MAX.conditions) return undefined;
  const when = raw.when.map(conditionFrom);
  if (when.some((condition) => !condition)) return undefined;
  const base = { id: rule, match: raw.match === 'any' ? 'any' as const : 'all' as const, when: when as Condition[], then };
  if (then === 'go') return { ...base, ...targetFrom(raw) };
  if (then === 'ending') return tidy({ ...base, ending: id(raw.ending) });
  return { ...base, items: ids(raw.items, LOGIC_MAX.items) };
}

const unique = <T>(entries: Array<T | undefined>, key: (entry: T) => string) => {
  const seen = new Set<string>();
  return entries.filter((entry): entry is T => {
    if (!entry || seen.has(key(entry))) return false;
    seen.add(key(entry));
    return true;
  });
};

// Undefined for a form without any, which is stored without a `logic`.
export function logicFrom(value: unknown): Logic | undefined {
  if (!isObject(value)) return undefined;
  const rules = unique(list(value.rules, LOGIC_MAX.rules).map(ruleFrom), (rule) => rule.id);
  const after = unique(list(value.after, LOGIC_MAX.items).map((raw): After | undefined => {
    const from = isObject(raw) ? id(raw.from) : undefined;
    const target = isObject(raw) ? targetFrom(raw) : {};
    return from && (target.page || target.ending) ? { from, ...target } : undefined;
  }), (entry) => entry.from);
  return rules.length || after.length ? { rules, after } : undefined;
}

const webLink = (value: unknown) => {
  const url = cleanLink(value);
  return url && !url.startsWith('mailto:') ? url : undefined;
};

function endingFrom(raw: unknown): Ending | undefined {
  if (!isObject(raw)) return undefined;
  const ending = id(raw.id);
  if (!ending || (ending.startsWith('@') && ending !== DEFAULT_ENDING)) return undefined;
  const url = isObject(raw.button) ? webLink(raw.button.url) : undefined;
  const own = ending !== DEFAULT_ENDING;
  const next = tidy<Ending>({
    id: ending,
    heading: own ? text(raw.heading, LOGIC_MAX.heading) || undefined : undefined,
    message: own ? text(raw.message, LOGIC_MAX.message) || undefined : undefined,
    confetti: own && raw.confetti === true ? true : undefined,
    image: isObject(raw.image) ? raw.image : undefined,
    alt: text(raw.alt, 2000) || undefined,
    button: url ? tidy({ label: text((raw.button as { label?: unknown }).label, LOGIC_MAX.label)?.trim() || undefined, url }) : undefined,
    copy: raw.copy === true ? true : undefined,
    unsaved: own && raw.unsaved === true ? true : undefined,
  });
  // The default ending always exists, so an entry with nothing more isn't kept.
  return own || Object.keys(next).length > 1 ? next : undefined;
}

export function endingsFrom(value: unknown): Ending[] | undefined {
  const endings = unique(list(value, LOGIC_MAX.endings).map(endingFrom), (ending) => ending.id);
  return endings.length ? endings : undefined;
}

// Every ending of a form, the default one first.
export type EndingSettings = { thanksHeading?: string; confirmation: string; celebrate?: boolean; endings?: Ending[] };
export function endingsOf(settings: EndingSettings): Ending[] {
  const stored = settings.endings || [];
  return [
    tidy<Ending>({
      ...stored.find((ending) => ending.id === DEFAULT_ENDING),
      id: DEFAULT_ENDING,
      heading: settings.thanksHeading || undefined,
      message: settings.confirmation || undefined,
      confetti: settings.celebrate || undefined,
    }),
    ...stored.filter((ending) => ending.id !== DEFAULT_ENDING),
  ];
}

// --- What happened to a response ---
// Saved with it, so changing the form later doesn't change what it says.
export type Outcome = {
  ending: string;
  // The pages they went through, by id.
  path: string[];
  // The questions they were shown.
  seen: string[];
};
export function outcomeFrom(value: unknown): Outcome | undefined {
  if (!isObject(value)) return undefined;
  const ending = id(value.ending);
  return ending ? { ending, path: ids(value.path, LOGIC_MAX.items), seen: ids(value.seen, LOGIC_MAX.items) } : undefined;
}
