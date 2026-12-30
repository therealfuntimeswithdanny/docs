import { type FormItem, type FormSettings, isOpen, isQuestion, itemsFrom, settingsFrom, storedItems } from './model.ts';

// A form several people make reaches the people answering it when whoever made
// it says so. This is what would change for them, in words.

type Form = { title?: unknown; description?: unknown; items?: unknown; settings?: unknown };

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const sorted = (value: unknown): unknown => (Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, entry]) => [key, sorted(entry)])) : value);
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

const LOGIC = ['logic', 'endings', 'scores', 'linkValues'] as const;
// Told apart, or of no interest: when it closed is noted as it closes.
const APART = new Set<string>([...LOGIC, 'look', 'icon', 'accepting', 'closedAt', 'hadLog', 'hadAnonymous']);
const pick = (settings: FormSettings, keep: (key: string) => boolean) => Object.fromEntries(Object.entries(settings).filter(([key]) => keep(key)));

const read = (form: Form) => ({ title: text(form.title), description: text(form.description), items: itemsFrom(form.items), settings: settingsFrom(form.settings) });
// Editing a form together gives every option an id, which by itself is no change.
const sameItem = (a: FormItem, b: FormItem) => {
  const [x, y] = storedItems([a, b]);
  if (!x.optionIds || !y.optionIds) { delete x.optionIds; delete y.optionIds; }
  return same(x, y);
};

export function whatChanges(live: Form, draft: Form): string[] {
  const [was, now] = [read(live), read(draft)];
  const [before, after] = [was, now].map(({ items }) => new Map(items.map((item) => [item.id, item])));
  const added = now.items.filter(({ id }) => !before.has(id));
  const deleted = was.items.filter(({ id }) => !after.has(id));
  const changed = now.items.filter((item) => before.has(item.id) && !sameItem(before.get(item.id)!, item));
  const count = (items: FormItem[], what: string) => {
    const questions = items.filter(isQuestion).length;
    const others = items.length - questions;
    const say = (n: number, word: string) => (n ? [`${n} ${word}${n === 1 ? '' : 's'} ${what}`] : []);
    return [...say(questions, 'question'), ...say(others, 'other block')];
  };
  const order = (items: FormItem[], other: Map<string, FormItem>) => items.filter(({ id }) => other.has(id)).map(({ id }) => id).join();
  const out: string[] = [];
  if (was.title !== now.title || was.description !== now.description || !same(was.settings.icon, now.settings.icon)) out.push('The title or description');
  out.push(...count(added, 'added'), ...count(changed, 'changed'), ...count(deleted, 'deleted'));
  if (order(was.items, after) !== order(now.items, before)) out.push('The order');
  if (!same(was.settings.look, now.settings.look)) out.push('The design');
  if (!same(pick(was.settings, (key) => LOGIC.includes(key as never)), pick(now.settings, (key) => LOGIC.includes(key as never)))) out.push('Logic, endings or scores');
  if (was.settings.accepting !== now.settings.accepting) out.push(isOpen(now.settings) ? 'It takes responses again' : 'It stops taking responses');
  if (!same(pick(was.settings, (key) => !APART.has(key)), pick(now.settings, (key) => !APART.has(key)))) out.push('Other settings');
  return out;
}

// What people answering have, open, or closed at `now`, and otherwise as it was.
export function openedOrClosed(live: Record<string, unknown>, accepting: boolean, now: number): Record<string, unknown> {
  const settings = settingsFrom(live.settings);
  settings.accepting = accepting;
  if (accepting) {
    delete settings.closedAt;
    // Opening again after the closing time means taking that off.
    if (!isBefore(settings.closesAt)) delete settings.closesAt;
  } else settings.closedAt = new Date(now + 999).toISOString();
  return { ...live, settings, updatedAt: new Date().toISOString() };
}

const isBefore = (iso: string | undefined) => iso === undefined || !(Date.parse(iso) <= Date.now());
