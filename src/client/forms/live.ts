import { bound, type Sealer } from '../../shared/live.ts';
import { type Kind, type Side, Turns } from '../live/turns.ts';
import { applyOps, changesBetween, contentsOf, type LiveContents, merge, type Op, opsFrom, sumOf, type Tree, treeFrom, treeOf } from './changes.ts';

// One person's side of a form edited together (see live/turns.ts): what
// everyone agrees on so far, and the form on screen. What's unsent is the
// difference between the two, so there's nothing to keep in order: when someone
// else's change arrives, both sides' changes to the form are put together.

// Where someone's mouse is: over which part of the page (a block, by its id),
// and where on that, from 0 to 1. `field` is what they're typing in and `drag`
// the block they're moving. `gone` when it's nowhere to be seen.
export type Pointer = { tab: string; block?: string; x: number; y: number; field?: string; drag?: string; gone?: true };
type Batch = { client: number; page?: string; ops: unknown[]; at?: Pointer; sum: string };

export type FormView = {
  // Someone else changed it: `side.form` is what it is now. `by` is nobody when
  // something done here turned out not to fit.
  show: (by: string | undefined) => void;
  selected: () => Pointer | undefined;
};
type Host = FormView & { send: (after: number, data: string) => void; cursor?: (by: string, page: string, at: Pointer) => void; page?: string };

// A form as a session has it: whoever made it, and what's in it. The maker is
// decided when it begins, and stays.
export type LiveFormDoc = { maker: string; tree: Tree };
const docFrom = (value: unknown): LiveFormDoc => {
  const { maker, tree } = (value ?? {}) as { maker?: unknown; tree?: unknown };
  return { maker: typeof maker === 'string' ? maker : '', tree: treeFrom(tree) };
};
export const liveDoc = (maker: string, contents: LiveContents): LiveFormDoc => ({ maker, tree: treeOf(contents) });

// A batch stays under what the server takes (MAX_DATA), encrypted.
const MAX_BYTES = 700_000;
const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

export class LiveForm extends Turns<Batch> implements Side<Pointer> {
  readonly maker: string;
  private base: Tree;
  // What's on screen.
  form: Tree;
  private readonly host: Host;

  constructor(sealer: Sealer, me: string, host: Host, { maker, tree }: LiveFormDoc, seq: number) {
    super(sealer, me, host.send, seq);
    this.maker = maker;
    this.host = host;
    this.base = treeFrom(tree);
    this.form = this.base;
  }

  static async open(sealer: Sealer, snapshot: { seq: number; data: string }, entries: Array<{ seq: number; by: string; data: string }>) {
    const { doc, at } = await sealer.open<{ doc: unknown; at: number | null }>(bound.snapshot(snapshot.seq), snapshot.data);
    const form = docFrom(doc);
    let { seq } = snapshot;
    for (const entry of entries) {
      if (entry.seq <= seq) continue;
      if (entry.seq !== seq + 1) throw new Error('A change is missing.');
      const batch = await sealer.open<Batch>(bound.steps(seq, entry.by), entry.data);
      if (batch.sum !== sumOf(form.tree)) throw new Error('This form isn\'t the one that was changed.');
      applyOps(form.tree, opsFrom(batch.ops), entry.by === form.maker);
      seq = entry.seq;
    }
    return { doc: form, seq, at };
  }

  get unsent() { return this.form !== this.base && changesBetween(this.base, this.form).length > 0; }
  content() { return { maker: this.maker, tree: this.base } satisfies LiveFormDoc; }
  get contents(): LiveContents { return contentsOf(this.form); }
  private get mine() { return this.me === this.maker; }

  // The form on screen is this now.
  edit(contents: LiveContents) {
    const form = treeOf(contents);
    // What only its maker changes.
    if (!this.mine) { if (this.base.own) form.own = this.base.own; else delete form.own; }
    this.form = form;
  }

  protected take({ ops, at, page, sum }: Batch, mine: boolean, by: string) {
    if (sum !== sumOf(this.base)) throw new Error('This page doesn\'t have the same form as the others.');
    const before = this.base;
    this.base = structuredClone(before);
    const changed = applyOps(this.base, opsFrom(ops), by === this.maker).length > 0;
    // One from here changes nothing on screen.
    if (mine) return;
    if (changed) {
      this.form = merge(before, this.form, this.base);
      this.host.show(by);
    }
    if (at && page) this.host.cursor?.(by, page, at);
  }

  protected next(): Batch | undefined {
    if (this.form === this.base) return undefined;
    let all = changesBetween(this.base, this.form);
    if (!all.length) return undefined;
    // Everyone leaves out what doesn't fit, such as a question too many, so it
    // goes here as well. It would be sent again and again otherwise.
    const after = structuredClone(this.base);
    applyOps(after, all, this.mine);
    if (sumOf(after) !== sumOf(this.form)) {
      this.form = after;
      this.host.show(undefined);
      all = changesBetween(this.base, after);
      if (!all.length) return undefined;
    }
    const ops: Op[] = [];
    let size = 0;
    for (const op of all) {
      size += bytesOf(op);
      if (ops.length && size > MAX_BYTES) break;
      ops.push(op);
    }
    const at = ops.length === all.length ? this.host.selected() : undefined;
    return { client: this.client, page: this.host.page, ops, ...(at ? { at } : {}), sum: sumOf(this.base) };
  }

  // --- Where people are ---
  // Blocks keep their ids, so a place on one is the same for everyone.
  selected() {
    const at = this.host.selected();
    return at && { ...at, seq: this.seq };
  }
  here(_seq: number, at: Pointer) { return at; }
}

export type FormShape = { content: LiveFormDoc; view: FormView; at: Pointer; side: LiveForm };
export const forms: Kind<FormShape> = {
  // Often enough for a mouse to be followed.
  cursorMs: 125,
  open: (sealer, snapshot, entries) => LiveForm.open(sealer, snapshot, entries),
  json: (doc) => doc,
  side: ({ sealer, me, joined, page, view, send, cursor }) => new LiveForm(sealer, me, {
    show: (by) => view().show(by), selected: () => view().selected(), page, send, cursor,
  }, joined.doc, joined.seq),
};
