// Undo for a spreadsheet that's edited alone: how it was before each change, as
// text. A large one is several megabytes, so only what's different from how it
// was after the change is kept, and the oldest go once that's a lot together.

type Step<Where> = { from: number; end: number; text: Uint8Array; where: Where };

const low = (text: string, at: number) => { const code = text.charCodeAt(at); return code >= 0xdc00 && code <= 0xdfff; };

// `was`, given `now`: what's between the start and the end that they share. As
// bytes, since a piece of a string keeps all of it in memory.
function step<Where>(now: string, was: string, where: Where): Step<Where> {
  const most = Math.min(now.length, was.length);
  let from = 0;
  while (from < most && now.charCodeAt(from) === was.charCodeAt(from)) from += 1;
  let end = 0;
  while (end < most - from && now.charCodeAt(now.length - 1 - end) === was.charCodeAt(was.length - 1 - end)) end += 1;
  // Never between the two halves of a character.
  if (from && low(was, from)) from -= 1;
  if (end && low(was, was.length - end)) end -= 1;
  return { from, end, text: new TextEncoder().encode(was.slice(from, was.length - end)), where };
}
const before = <Where>(now: string, { from, end, text }: Step<Where>) => now.slice(0, from) + new TextDecoder('utf-8', { ignoreBOM: true }).decode(text) + now.slice(now.length - end);

export class UndoHistory<Where> {
  private past: Step<Where>[] = [];
  private future: Step<Where>[] = [];
  // What the next step on both sides is told from.
  private now = '';
  private readonly most: number;
  private readonly bytes: number;

  constructor(most = 100, bytes = 48 * 1024 * 1024) { this.most = most; this.bytes = bytes; }

  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  clear() { this.past = []; this.future = []; this.now = ''; }

  // The text isn't always what was left here: read back in, its parts can be in
  // another order.
  private settle(now: string) {
    if (now === this.now) return;
    for (const steps of [this.past, this.future]) {
      const next = steps.pop();
      if (next) steps.push(step(now, before(this.now, next), next.where));
    }
    this.now = now;
  }

  // Something changed. `where`: what was selected before.
  add(was: string, now: string, where: Where) {
    this.future = [];
    this.settle(was);
    this.past.push(step(now, was, where));
    this.now = now;
    let size = this.past.reduce((sum, { text }) => sum + text.length, 0);
    while (this.past.length > this.most || (size > this.bytes && this.past.length > 1)) size -= this.past.shift()!.text.length;
  }

  // How it was before or after, given how it is now.
  undo(now: string, where: Where) { return this.go(this.past, this.future, now, where); }
  redo(now: string, where: Where) { return this.go(this.future, this.past, now, where); }
  private go(from: Step<Where>[], to: Step<Where>[], now: string, where: Where): { text: string; where: Where } | undefined {
    if (!from.length) return undefined;
    this.settle(now);
    const next = from.pop()!;
    const text = before(now, next);
    to.push(step(text, now, where));
    this.now = text;
    return { text, where: next.where };
  }
}
