import type { Deck } from './model.ts';

// Undo and redo for a presentation. Every change makes a new deck that shares
// what didn't change with the last, so keeping a hundred of them costs little.

const LIMIT = 100;
// Changes of the same kind close together (typing in a field, nudging) are one step.
const MERGE_MS = 900;

export type Where = { slide: string; items: string[] };
type Step = { deck: Deck; where: Where };

export function createHistory(first: Deck, where: () => Where, changed: () => void) {
  let deck = first;
  let undos: Step[] = [];
  let redos: Step[] = [];
  // A drag or some typing: what it was before, until it ends.
  let open: Step | undefined;
  let last = { key: '', at: 0 };

  const push = (step: Step) => { undos.push(step); if (undos.length > LIMIT) undos.shift(); redos = []; };
  const end = () => {
    if (!open) return;
    if (open.deck !== deck) push(open);
    open = undefined;
    last = { key: '', at: 0 };
  };
  const step = (from: Step[], to: Step[]): Where | undefined => {
    end();
    const found = from.pop();
    if (!found) return undefined;
    to.push({ deck, where: where() });
    deck = found.deck;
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
        if (!key || key !== last.key || now - last.at > MERGE_MS) push({ deck, where: where() });
        last = { key, at: now };
      }
      deck = next;
      changed();
    },
    begin() { end(); open = { deck, where: where() }; },
    end,
    cancel() { if (!open) return; const was = open.deck !== deck; deck = open.deck; open = undefined; if (was) changed(); },
    // Something worked out from what's there, like a row's height: not a step.
    settle(next: Deck) { deck = next; },
    undo: () => step(undos, redos),
    redo: () => step(redos, undos),
    can: () => ({ undo: undos.length > 0 || Boolean(open && open.deck !== deck), redo: redos.length > 0 }),
    // Another deck altogether.
    reset(next: Deck) { deck = next; undos = []; redos = []; open = undefined; },
  };
}
export type History = ReturnType<typeof createHistory>;
