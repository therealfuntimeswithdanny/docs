// The logic of a form, as stored: its rules, where each page leads, its
// endings, its scores and the values its link can carry. All of it is in the form's `settings`, so it goes wherever they go:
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
  | 'eq' | 'gt' | 'lt' | 'gte' | 'lte' | 'between' // numbers, dates and times
  | 'top'; // scores
export type Condition = {
  // What it's about: a question, a score or a value from the link.
  question?: string;
  score?: string;
  link?: string;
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
  // The scores it shows, by id.
  scores?: string[];
  // Turns people away: nothing is sent.
  unsaved?: boolean;
};

// Points or money that answers add up to. Every number is kept as text, since
// records on a PDS can't hold one with decimals.
export type Score = {
  id: string;
  name: string;
  // Written around the number, such as "$" and " points".
  before?: string;
  after?: string;
  // Also says the highest score there was to get.
  outOf?: boolean;
  parts: ScorePart[];
};
export type ScorePart = {
  question: string;
  // For a choice: what each option is worth, by its id.
  points?: Record<string, string>;
  // For a number: what each 1 is worth.
  each?: string;
  // A number question to multiply it by.
  times?: string;
};

export const LOGIC_MAX = { rules: 200, conditions: 20, phrases: 50, phrase: 500, options: 200, items: 300, endings: 30, heading: 200, message: 5000, label: 60, scores: 20, parts: 100, name: 60, around: 20, links: 20, link: 500 };

const OPS = new Set<string>(['answered', 'blank', 'any', 'all', 'none', 'has', 'lacks', 'is', 'eq', 'gt', 'lt', 'gte', 'lte', 'between', 'top']);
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
// One small enough to store.
const numberText = (value: unknown) => (numberFrom(value) === undefined || (value as string).trim().length > 20 ? undefined : (value as string).trim());

// --- Values the form's link can carry (?source=newsletter) ---
// Signing in and the app itself use these in addresses.
const TAKEN = new Set(['code', 'state', 'iss', 'error', 'error_description', 'error_uri', 'response', 'view', 'tab', 'next', 'redirecturl', 'authtype', '__proto__', 'constructor']);
export const linkName = (value: unknown) =>
  (typeof value === 'string' && /^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,39}$/.test(value) && !TAKEN.has(value.toLowerCase()) ? value : undefined);
// Undefined for a form whose link carries nothing.
export function linkNamesFrom(value: unknown): string[] | undefined {
  const names = [...new Set(list(value, LOGIC_MAX.links).flatMap((name) => linkName(name) ?? []))];
  return names.length ? names : undefined;
}
export type LinkValue = { name: string; value: string };
export const linkValuesFrom = (value: unknown): LinkValue[] => unique(list(value, LOGIC_MAX.links).map((raw) => {
  const name = isObject(raw) ? linkName(raw.name) : undefined;
  const carried = isObject(raw) ? text(raw.value, LOGIC_MAX.link)?.trim() : undefined;
  return name && carried ? { name, value: carried } : undefined;
}), ({ name }) => name);
// What an address carries for a form: only the names it asks for.
export function linkValuesIn(names: string[] | undefined, search: string): LinkValue[] {
  const params = new URLSearchParams(search);
  return linkValuesFrom((names || []).map((name) => ({ name, value: params.get(name) })));
}

// --- Scores ---
function partFrom(raw: unknown): ScorePart | undefined {
  const question = isObject(raw) ? id(raw.question) : undefined;
  if (!question) return undefined;
  const { points, each, times } = raw as Record<string, unknown>;
  const worth = isObject(points) ? Object.entries(points).slice(0, LOGIC_MAX.options + 1).flatMap(([option, value]) => {
    const amount = numberText(value);
    return id(option) && amount !== undefined ? [[option, amount] as const] : [];
  }) : undefined;
  return tidy<ScorePart>({ question, points: worth && Object.fromEntries(worth), each: numberText(each), times: id(times) });
}
export function scoresFrom(value: unknown): Score[] | undefined {
  const scores = unique(list(value, LOGIC_MAX.scores).map((raw): Score | undefined => {
    const score = isObject(raw) ? id(raw.id) : undefined;
    if (!score || score.startsWith('@')) return undefined;
    const { name, before, after, outOf, parts } = raw as Record<string, unknown>;
    return tidy<Score>({
      id: score,
      name: text(name, LOGIC_MAX.name) ?? '',
      before: text(before, LOGIC_MAX.around) || undefined,
      after: text(after, LOGIC_MAX.around) || undefined,
      outOf: outOf === true ? true : undefined,
      parts: unique(list(parts, LOGIC_MAX.parts).map(partFrom), (part) => part.question),
    });
  }), (score) => score.id);
  return scores.length ? scores : undefined;
}

const targetFrom = (raw: Record<string, unknown>): Target => {
  const page = id(raw.page);
  return page ? { page } : tidy({ ending: id(raw.ending) });
};

function conditionFrom(raw: unknown): Condition | undefined {
  if (!isObject(raw) || typeof raw.op !== 'string' || !OPS.has(raw.op)) return undefined;
  return tidy<Condition>({
    question: id(raw.question),
    score: id(raw.score),
    link: linkName(raw.link),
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
    scores: ids(raw.scores, LOGIC_MAX.scores).length ? ids(raw.scores, LOGIC_MAX.scores) : undefined,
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
  // What they scored, and the most there was to get when that can be said.
  scores?: Array<{ id: string; value: string; max?: string }>;
  // The date where they were, for a form with rules about today.
  today?: string;
};
export function outcomeFrom(value: unknown): Outcome | undefined {
  if (!isObject(value)) return undefined;
  const ending = id(value.ending);
  const scores = unique(list(value.scores, LOGIC_MAX.scores).map((raw) => {
    const score = isObject(raw) ? id(raw.id) : undefined;
    const got = isObject(raw) ? numberText(raw.value) : undefined;
    return score && got !== undefined ? tidy({ id: score, value: got, max: numberText((raw as { max?: unknown }).max) }) : undefined;
  }), (score) => score.id);
  return ending ? {
    ending, path: ids(value.path, LOGIC_MAX.items), seen: ids(value.seen, LOGIC_MAX.items), ...(scores.length ? { scores } : {}),
    ...(typeof value.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.today) ? { today: value.today } : {}),
  } : undefined;
}
