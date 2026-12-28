import { bound, type Entry, type Sealer } from '../../shared/live.ts';
import { type Op, opsFrom, type Tree, type treeKind } from './tree.ts';
import { type Side, Turns } from './turns.ts';

// One person's side of a tree edited together, such as a form or a presentation
// (see turns.ts and tree.ts): what everyone agrees on so far, and what's on
// screen. What's unsent is the difference between the two, so there's nothing to
// keep in order: when someone else's change arrives, both sides' changes are put
// together.

type Batch<At> = { client: number; page?: string; ops: unknown[]; at?: At; sum: string };
export type TreeHost<At> = {
  // Someone else changed it. `by` is nobody when something done here turned out
  // not to fit.
  show: (by: string | undefined) => void;
  selected: () => At | undefined;
  send: (after: number, data: string) => void;
  quiet?: () => boolean;
  cursor?: (by: string, page: string, at: At) => void;
  page?: string;
};
export type TreeRules = Pick<ReturnType<typeof treeKind>, 'applyOps' | 'changesBetween' | 'merge'> & {
  // Says whether two pages have the same.
  sumOf: (tree: Tree) => string;
  // Whose changes to what only its maker changes are taken.
  isMaker?: (did: string) => boolean;
  // "form", for what's said when something goes wrong.
  noun: string;
};

// A batch stays under what the server takes (MAX_DATA), encrypted.
const MAX_BYTES = 700_000;
const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

// What a session's changes since its snapshot add up to.
export async function replay(sealer: Sealer, tree: Tree, seq: number, entries: Entry[], rules: TreeRules): Promise<{ tree: Tree; seq: number }> {
  const now = { ...tree };
  let at = seq;
  for (const entry of entries) {
    if (entry.seq <= at) continue;
    if (entry.seq !== at + 1) throw new Error('A change is missing.');
    const batch = await sealer.open<Batch<unknown>>(bound.steps(at, entry.by), entry.data);
    if (batch.sum !== rules.sumOf(now)) throw new Error(`This ${rules.noun} isn't the one that was changed.`);
    rules.applyOps(now, opsFrom(batch.ops), rules.isMaker?.(entry.by) ?? true);
    at = entry.seq;
  }
  return { tree: now, seq: at };
}

export abstract class LiveTree<At extends object> extends Turns<Batch<At>> implements Side<At> {
  // What everyone agrees on, and what's on screen.
  protected base: Tree;
  protected shown: Tree;
  private readonly host: TreeHost<At>;
  private readonly rules: TreeRules;

  constructor(sealer: Sealer, me: string, host: TreeHost<At>, tree: Tree, seq: number, rules: TreeRules) {
    super(sealer, me, host.send, seq);
    this.host = host;
    this.rules = rules;
    this.base = tree;
    this.shown = tree;
    this.remember();
  }

  abstract content(): unknown;
  private get mine() { return this.rules.isMaker?.(this.me) ?? true; }
  private compared: { base: Tree; shown: Tree; ops: Op[] } | undefined;
  // What changed here. Asked for several times for each change.
  private changes(): Op[] {
    if (this.shown === this.base) return [];
    if (this.compared?.base !== this.base || this.compared.shown !== this.shown) this.compared = { base: this.base, shown: this.shown, ops: this.rules.changesBetween(this.base, this.shown) };
    return this.compared.ops;
  }
  get unsent() { return this.changes().length > 0; }

  protected take({ ops, at, page, sum }: Batch<At>, mine: boolean, by: string) {
    if (sum !== this.rules.sumOf(this.base)) throw new Error(`This page doesn't have the same ${this.rules.noun} as the others.`);
    const before = this.base;
    const base = { ...before };
    const changed = this.rules.applyOps(base, opsFrom(ops), this.rules.isMaker?.(by) ?? true).length > 0;
    this.base = base;
    this.remember();
    // One from here changes nothing on screen.
    if (mine) return;
    if (changed) {
      this.shown = this.rules.merge(before, this.shown, base);
      this.host.show(by);
    }
    if (at && page) this.host.cursor?.(by, page, this.carried(at, base, this.shown));
  }

  protected next(): Batch<At> | undefined {
    let all = this.changes();
    if (!all.length) return undefined;
    // Everyone leaves out what doesn't fit, such as a question too many, so it
    // goes here as well. It would be sent again and again otherwise.
    const after = { ...this.base };
    this.rules.applyOps(after, all, this.mine);
    if (this.rules.sumOf(after) !== this.rules.sumOf(this.shown)) {
      this.shown = after;
      this.host.show(undefined);
      all = this.changes();
      if (!all.length) return undefined;
    }
    const ops: Op[] = [];
    let size = 0;
    for (const op of all) {
      size += bytesOf(op);
      if (ops.length && size > MAX_BYTES) break;
      ops.push(op);
    }
    const at = ops.length === all.length && !this.host.quiet?.() ? this.host.selected() : undefined;
    return { client: this.client, page: this.host.page, ops, ...(at ? { at } : {}), sum: this.rules.sumOf(this.base) };
  }

  // --- Where people are ---
  // Things keep their ids, so a place on one is the same for everyone. A place
  // in text is carried from one version to another.
  protected carried(at: At, _from: Tree, _to: Tree): At { return at; }
  private readonly lately = new Map<number, Tree>();
  private remember() { this.lately.set(this.seq, this.base); this.lately.delete(this.seq - 50); }
  selected() {
    const at = this.host.selected();
    return at && { ...this.carried(at, this.shown, this.base), seq: this.seq };
  }
  here(seq: number, at: At): At | undefined { return this.carried(at, this.lately.get(seq) ?? this.base, this.shown); }
}
