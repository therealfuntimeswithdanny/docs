import { bound, type Entry, type Sealer } from '../../shared/live.ts';
import { flatOf, type Para as FlatPara } from '../live/styled.ts';
import { carry, spliceOf, type Tree } from '../live/tree.ts';
import { LiveTree, replay, type TreeHost } from '../live/treeSide.ts';
import type { Kind } from '../live/turns.ts';
import { type Contents, contentsOf, rules, treeFrom, treeOf } from './changes.ts';
import { packed, unpack } from './model.ts';

// One person's side of a presentation edited together (see live/treeSide.ts).

// Where someone is: the slide they have open, what's selected on it, and their
// mouse, in slide units. `text`: what they're writing in, and where, counted as
// styled.ts lays it out.
export type Place = {
  slide: string; items: string[];
  mouse?: { x: number; y: number };
  text?: { item: string; cell?: [number, number]; from: number; to: number };
};

export type DeckView = {
  // Someone else changed it: `side.contents` is what it is now. `by` is nobody
  // when something done here turned out not to fit.
  show: (by: string | undefined) => void;
  selected: () => Place | undefined;
};
export type LiveDeckDoc = { tree: Tree };
export const liveDoc = (contents: Contents): LiveDeckDoc => ({ tree: treeOf(contents) });
// A presentation can be a lot longer than what's sent at once may be.
const stored = ({ tree }: LiveDeckDoc) => ({ packed: packed(tree) });

const parasAt = (tree: Tree, slide: string, { item, cell }: NonNullable<Place['text']>): FlatPara[] | undefined => {
  const find = (list: unknown, id: string) => (list as Tree[] | undefined)?.find((entry) => entry.id === id);
  const found = find(find(tree.slides, slide)?.items, item);
  const holder = cell ? (found?.grid as { cells: Tree[][] } | undefined)?.cells[cell[0]]?.[cell[1]] : found;
  return (holder?.text as Tree | undefined)?.paras as FlatPara[] | undefined;
};

export class LiveDeck extends LiveTree<Place> {
  constructor(sealer: Sealer, me: string, host: TreeHost<Place>, { tree }: LiveDeckDoc, seq: number) {
    super(sealer, me, host, tree, seq, rules);
  }

  static async open(sealer: Sealer, snapshot: { seq: number; data: string }, entries: Entry[]) {
    const { doc, at } = await sealer.open<{ doc: { packed?: unknown }; at: number | null }>(bound.snapshot(snapshot.seq), snapshot.data);
    const now = await replay(sealer, treeFrom(typeof doc.packed === 'string' ? unpack(doc.packed) : undefined), snapshot.seq, entries, rules);
    return { doc: { tree: now.tree }, seq: now.seq, at };
  }

  content() { return stored({ tree: this.base }); }
  get tree() { return this.shown; }
  get contents(): Contents { return contentsOf(this.shown); }
  // The presentation on screen is this now.
  edit(contents: Contents) { this.shown = treeOf(contents); }

  protected override carried(at: Place, from: Tree, to: Tree): Place {
    if (!at.text || from === to) return at;
    const [was, now] = [from, to].map((tree) => parasAt(tree, at.slide, at.text!));
    if (was === now) return at;
    const { text, ...rest } = at;
    if (!was || !now) return rest;
    const splice = spliceOf(flatOf(was).text, flatOf(now).text);
    return splice ? { ...rest, text: { ...text, from: carry(text.from, splice, 'before'), to: carry(text.to, splice, 'before') } } : at;
  }
}

export type DeckShape = { content: LiveDeckDoc; view: DeckView; at: Place; side: LiveDeck };
export const decks: Kind<DeckShape> = {
  // Often enough for a mouse to be followed.
  cursorMs: 125,
  open: (sealer, snapshot, entries) => LiveDeck.open(sealer, snapshot, entries),
  json: stored,
  side: ({ sealer, me, joined, page, view, send, cursor }) => new LiveDeck(sealer, me, {
    show: (by) => view().show(by), selected: () => view().selected(), page, send, cursor,
  }, joined.doc, joined.seq),
};
