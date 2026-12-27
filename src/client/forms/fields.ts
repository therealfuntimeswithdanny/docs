import { carry, spliceOf } from './changes.ts';

// Fields of a form's editor, while other people change the same form: finding
// the same one again after it's drawn anew, here or on someone else's page, and
// changing what's in it without moving the cursor.

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement;
type TextField = HTMLInputElement | HTMLTextAreaElement;
const FIELDS = 'input, select, textarea, button';
// What a field can be part of, by the id in its data attribute.
const PARTS = ['item', 'option', 'ending', 'page-end', 'rule', 'condition', 'score'];
const PART = PARTS.map((name) => `[data-${name}]`).join();

// By the attribute it's wired up with, which comes first.
const nameOf = (field: Element) => {
  const named = [...field.attributes].find(({ name }) => name.startsWith('data-'));
  return named ? `${named.name.slice(5)}=${named.value}` : field.localName;
};
const partOf = (element: Element | null | undefined, root: Element) => {
  const part = element?.closest(PART);
  return part && part !== root && root.contains(part) ? part : undefined;
};
const alike = (scope: Element, root: Element, name: string) => [...scope.querySelectorAll<Field>(FIELDS)]
  .filter((field) => nameOf(field) === name && (partOf(field, root) ?? root) === scope);

export function fieldKey(field: Element | null, root: Element): string | undefined {
  if (!field?.matches(FIELDS) || !root.contains(field)) return undefined;
  const inner = partOf(field, root);
  const path: string[] = [];
  for (let part = inner; part; part = partOf(part.parentElement, root)) {
    const kind = PARTS.find((name) => part!.hasAttribute(`data-${name}`))!;
    path.unshift(`${kind}:${part.getAttribute(`data-${kind}`)}`);
  }
  const name = nameOf(field);
  return [...path, `${name}:${alike(inner ?? root, root, name).indexOf(field as Field)}`].join('/');
}

// The key can come from someone else's page, so nothing in it is trusted.
export function fieldAt(root: Element, key: string): Field | undefined {
  const path = key.split('/');
  const last = path.pop()!;
  let scope = root;
  for (const step of path) {
    const [kind, id] = [step.slice(0, step.indexOf(':')), step.slice(step.indexOf(':') + 1)];
    const next = PARTS.includes(kind) ? [...scope.querySelectorAll(`[data-${kind}]`)].find((part) => part.getAttribute(`data-${kind}`) === id) : undefined;
    if (!next) return undefined;
    scope = next;
  }
  const end = last.lastIndexOf(':');
  return alike(scope, root, last.slice(0, end))[Number(last.slice(end + 1))];
}

const isText = (field: Element | undefined): field is TextField => field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement;
// Where the cursor or selection is, in a field that has one.
const selectionIn = (field: TextField) => (field.selectionStart === null || field.selectionEnd === null ? undefined
  : { from: field.selectionStart, to: field.selectionEnd, way: field.selectionDirection ?? undefined });
// What's written right at the cursor goes after it, so two people typing in the
// same place each keep their words whole.
function select(field: TextField, was: string, at: NonNullable<ReturnType<typeof selectionIn>>) {
  const splice = spliceOf(was, field.value);
  const from = splice ? carry(at.from, splice, at.from === at.to ? 'before' : 'after') : at.from;
  field.setSelectionRange(from, Math.max(from, splice ? carry(at.to, splice, 'before') : at.to), at.way);
}

export function setText(field: TextField, value: string) {
  const was = field.value;
  if (was === value) return;
  const at = document.activeElement === field ? selectionIn(field) : undefined;
  field.value = value;
  if (at) select(field, was, at);
}

// Fields where not everything typed is part of the form yet, such as half a web
// address: what's in one stays as it was typed while someone is in it.
const LOOSE = '[data-ending-url], [data-ending-button], [data-links] input, [data-logic-value], [data-logic-to], [data-logic-days], [data-logic-phrase], [data-link-new], .logic-worth input, [data-max]';

// Draws a part of the page again. Whoever is in a field of it stays there.
export function keepFocus(root: Element, redraw: () => void) {
  const field = document.activeElement;
  const key = fieldKey(field, root);
  if (!key) { redraw(); return; }
  const typed = isText(field!) ? field.value : '';
  const at = isText(field!) ? selectionIn(field) : undefined;
  redraw();
  if (document.activeElement === field && field!.isConnected) return;
  const next = fieldAt(root, key);
  if (!next) return;
  next.focus({ preventScroll: true });
  if (!isText(next)) return;
  if (next.matches(LOOSE)) next.value = typed;
  if (at && selectionIn(next)) select(next, typed, at);
}
