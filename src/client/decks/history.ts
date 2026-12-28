import { mergeDecks } from './changes.ts';
import type { Deck } from './model.ts';

// Undo and redo for a presentation. Every change makes a new deck that shares
// what didn't change with the last, so keeping a hundred of them costs little.
//
// A step is what the deck was before it and after it. Undoing takes back the
// difference between the two, and leaves what other people did in between.

const LIMIT = 100;
// Changes of the same kind close together (typing in a field, nudging) are one step.
const MERGE_MS = 900;

export type Where = { slide: string; items: string[] };
type Step = { before: Deck; after: Deck; where: Where };

export function createHistory(first: Deck, where: () => Where, changed: () => void) {
  let deck = first;
  let undos: Step[] = [];
  let redos: Step[] = [];
  // A drag or some typing: what it was before, until it ends.
  let open: { before: Deck; where: Where } | undefined;
  let last = { key: '', at: 0 };

  const push = (step: Step) => { undos.push(step); if (undos.length > LIMIT) undos.shift(); redos = []; };
  const end = () => {
    if (!open) return;
    if (open.before !== deck) push({ ...open, after: deck });
    open = undefined;
    last = { key: '', at: 0 };
  };
  const step = (from: Step[], to: Step[], back: boolean): Where | undefined => {
    end();
    const found = from.pop();
    if (!found) return undefined;
    const was = deck;
    const next = back ? mergeDecks(found.after, found.before, deck) : mergeDecks(found.before, found.after, deck);
    // Doing it the other way again leads back to where this began.
    to.push({ ...(back ? { before: next, after: was } : { before: was, after: next }), where: where() });
    deck = next;
    last = { key: '', at: 0 };
    changed();
    return found.where;
  };
  return {
    get deck() { return deck; },
    get open() { return Boolean(open); },
    // `key`: changes with the same one, one after another, are undone together.
    set(next: Deck, key = '') {
      if (next === deck) return;
      if (!open) {
        const now = Date.now();
        const top = undos.at(-1);
        if (top && key && key === last.key && now - last.at <= MERGE_MS) undos[undos.length - 1] = { ...top, after: next };
        else push({ before: deck, after: next, where: where() });
        last = { key, at: now };
      }
      deck = next;
      changed();
    },
    begin() { end(); open = { before: deck, where: where() }; },
    end,
    cancel() { if (!open) return; const was = open.before !== deck; deck = open.before; open = undefined; if (was) changed(); },
    // Something worked out from what's there, like a row's height: not a step.
    settle(next: Deck) { const top = undos.at(-1); if (!open && top?.after === deck) undos[undos.length - 1] = { ...top, after: next }; deck = next; },
    // Someone else changed it. What's being done here right now stays a step of
    // its own, without theirs.
    receive(next: Deck) {
      const was = deck;
      if (open) open = { ...open, before: mergeDecks(was, open.before, next) };
      else if (last.key && undos.length) { const top = undos[undos.length - 1]; if (top.after === was) undos[undos.length - 1] = { ...top, before: mergeDecks(was, top.before, next), after: next }; }
      deck = next;
    },
    undo: () => step(undos, redos, true),
    redo: () => step(redos, undos, false),
    can: () => ({ undo: undos.length > 0 || Boolean(open && open.before !== deck), redo: redos.length > 0 }),
    // Another deck altogether.
    reset(next: Deck) { deck = next; undos = []; redos = []; open = undefined; },
  };
}
export type History = ReturnType<typeof createHistory>;
