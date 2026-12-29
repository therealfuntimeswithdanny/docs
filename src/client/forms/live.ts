import { bound, type Sealer } from '../../shared/live.ts';
import { LiveTree, replay, type TreeHost, type TreeRules } from '../live/treeSide.ts';
import type { Kind } from '../live/turns.ts';
import { applyOps, changesBetween, contentsOf, type LiveContents, merge, sumOf, type Tree, treeFrom, treeOf } from './changes.ts';

// One person's side of a form edited together (see live/treeSide.ts).

// Where someone's mouse is: over which part of the page (a block, by its id),
// and where on that, from 0 to 1. `field` is what they're typing in and `drag`
// the block they're moving. `gone` when it's nowhere to be seen.
export type Pointer = { tab: string; block?: string; x: number; y: number; field?: string; drag?: string; gone?: true };

export type FormView = {
  // Someone else changed it: `side.form` is what it is now. `by` is nobody when
  // something done here turned out not to fit.
  show: (by: string | undefined) => void;
  selected: () => Pointer | undefined;
};

// A form as a session has it: whoever made it, and what's in it. The maker is
// decided when it begins, and stays.
export type LiveFormDoc = { maker: string; tree: Tree };
const docFrom = (value: unknown): LiveFormDoc => {
  const { maker, tree } = (value ?? {}) as { maker?: unknown; tree?: unknown };
  return { maker: typeof maker === 'string' ? maker : '', tree: treeFrom(tree) };
};
export const liveDoc = (maker: string, contents: LiveContents): LiveFormDoc => ({ maker, tree: treeOf(contents) });
const rules = (maker: string): TreeRules => ({ applyOps, changesBetween, merge, sumOf, noun: 'form', isMaker: (did) => did === maker });

export class LiveForm extends LiveTree<Pointer> {
  readonly maker: string;

  constructor(sealer: Sealer, me: string, host: TreeHost<Pointer>, { maker, tree }: LiveFormDoc, seq: number) {
    super(sealer, me, host, treeFrom(tree), seq, rules(maker));
    this.maker = maker;
  }

  static async open(sealer: Sealer, snapshot: { seq: number; data: string }, entries: Array<{ seq: number; by: string; data: string }>) {
    const { doc, at } = await sealer.open<{ doc: unknown; at: number | null }>(bound.snapshot(snapshot.seq), snapshot.data);
    const { maker, tree } = docFrom(doc);
    const now = await replay(sealer, tree, snapshot.seq, entries, rules(maker));
    return { doc: { maker, tree: now.tree }, seq: now.seq, at };
  }

  // What's on screen.
  get form() { return this.shown; }
  content() { return { maker: this.maker, tree: this.base } satisfies LiveFormDoc; }
  get contents(): LiveContents { return contentsOf(this.shown); }

  // The form on screen is this now.
  edit(contents: LiveContents) {
    const form = treeOf(contents);
    // What only its maker changes.
    if (this.me !== this.maker) { if (this.base.own) form.own = this.base.own; else delete form.own; }
    this.shown = form;
  }
}

export type FormShape = { content: LiveFormDoc; view: FormView; at: Pointer; side: LiveForm };
export const forms: Kind<FormShape> = {
  // Often enough for a mouse to be followed.
  cursorMs: 125,
  open: (sealer, snapshot, entries) => LiveForm.open(sealer, snapshot, entries),
  json: (doc) => doc,
  side: ({ sealer, me, joined, page, view, send, quiet, cursor }) => new LiveForm(sealer, me, {
    show: (by) => view().show(by), selected: () => view().selected(), page, send, quiet, cursor,
  }, joined.doc, joined.seq),
};
