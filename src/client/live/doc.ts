import { collab, receiveTransaction, sendableSteps } from 'prosemirror-collab';
import { Node as PMNode } from 'prosemirror-model';
import { type EditorState, Plugin, Selection, type Transaction } from 'prosemirror-state';
import { fixTables, isInTable, selectedRect, tableEditing } from 'prosemirror-tables';
import { Mapping, ReplaceStep, Step, type StepMap } from 'prosemirror-transform';
import { bound, type Entry, type Sealer } from '../../shared/live.ts';
import { schema } from '../editor/schema.ts';
import { type Kind, type Side, Turns } from './turns.ts';

// One person's side of a document edited together (see turns.ts). Changes are
// ProseMirror steps, and prosemirror-collab redoes what's unsent on top of
// someone else's.

// Set on a transaction that brings someone else's changes.
export const REMOTE = 'ccLiveRemote';
export const isRemote = (tr: Transaction) => Boolean(tr.getMeta(REMOTE));

// `mouse`: the block it's over, by where that begins, and how far across and
// down it. Null when it's somewhere else; missing, nothing is said about it.
export type Selected = { a: number; h: number; mouse?: { at: number; x: number; y: number } | null };
type Batch = { client: number; page?: string; steps: unknown[]; at?: Selected };
export type DocHost = {
  state: () => EditorState;
  dispatch: (tr: Transaction) => void;
  // Sends a batch, made after `after` others.
  send: (after: number, data: string) => void;
  // Where someone else's cursor is after their change.
  cursor?: (by: string, page: string, at: Selected) => void;
  // This page's name among those connected.
  page?: string;
  quiet?: () => boolean;
  mouse?: () => Selected['mouse'];
};

// Selected table cells can't always be followed through a change that leaves
// the table uneven, and the table library throws. A cursor there will do. For
// every transaction in a live document: undoing can do it too.
export function keepSelection(tr: Transaction, before: Selection) {
  try { void tr.selection; } catch {
    tr.setSelection(Selection.near(tr.doc.resolve(Math.min(tr.doc.content.size, tr.mapping.map(before.from)))));
  }
  return tr;
}

const MAX_STEPS = 400;
const KEEP_MAPS = 100;

export class LiveDoc extends Turns<Batch> implements Side<Selected> {
  private maps: Array<{ seq: number; maps: StepMap[] }> = [];
  private readonly host: DocHost;

  constructor(sealer: Sealer, me: string, host: DocHost, seq: number) {
    super(sealer, me, host.send, seq);
    this.host = host;
    // What's unsent stays before something added at the same spot, as the cursor
    // does. Otherwise two people typing there end up inside each other's words.
    ReplaceStep.MAP_BIAS = -1;
  }

  plugin() { return collab({ version: 0, clientID: this.client }); }
  get unsent() { return Boolean(sendableSteps(this.host.state())); }

  // The document at the end of a session's snapshot and changes since, and when
  // the saved copy it began with was saved (null: there was none).
  static async open(sealer: Sealer, snapshot: { seq: number; data: string }, entries: Entry[]): Promise<{ doc: PMNode; seq: number; at: number | null }> {
    const { doc: json, at } = await sealer.open<{ doc: unknown; at: number | null }>(bound.snapshot(snapshot.seq), snapshot.data);
    let doc = PMNode.fromJSON(schema, json);
    let { seq } = snapshot;
    for (const entry of entries) {
      if (entry.seq <= seq) continue;
      if (entry.seq !== seq + 1) throw new Error('A change is missing.');
      const { steps } = await sealer.open<Batch>(bound.steps(seq, entry.by), entry.data);
      for (const json of steps) {
        const result = Step.fromJSON(schema, json).apply(doc);
        if (!result.doc) throw new Error(result.failed || 'A change could not be applied.');
        doc = result.doc;
      }
      seq = entry.seq;
    }
    return { doc, seq, at };
  }

  protected take(batch: Batch, mine: boolean, by: string) {
    const steps = batch.steps.map((json) => Step.fromJSON(schema, json));
    const tr = receiveTransaction(this.host.state(), steps, steps.map(() => batch.client), { mapSelectionBackward: true });
    if (!mine) tr.setMeta(REMOTE, true);
    keepSelection(tr, this.host.state().selection);
    this.maps.push({ seq: this.seq, maps: steps.map((step) => step.getMap()) });
    if (this.maps.length > KEEP_MAPS) this.maps.shift();
    this.host.dispatch(tr);
    if (!mine && batch.at && batch.page) this.host.cursor?.(by, batch.page, this.here(this.seq, batch.at));
  }

  protected next(): Batch | undefined {
    const unsent = sendableSteps(this.host.state());
    if (!unsent) return undefined;
    const steps = unsent.steps.slice(0, MAX_STEPS);
    const { anchor, head } = this.host.state().selection;
    return { client: this.client, page: this.host.page, steps: steps.map((step) => step.toJSON()), ...(steps.length === unsent.steps.length && !this.host.quiet?.() ? { at: { a: anchor, h: head } } : {}) };
  }

  content() { return this.host.state().doc.toJSON() as unknown; }

  // This person's selection, if it's the same for everyone (nothing unsent).
  selected(): (Selected & { seq: number }) | undefined {
    if (this.unsent) return undefined;
    const { anchor, head } = this.host.state().selection;
    return { a: anchor, h: head, mouse: this.host.mouse?.() ?? null, seq: this.seq };
  }

  // Where a position in the document after change `seq` is in this one now.
  here(seq: number, { a, h, mouse }: Selected): Selected {
    const since = this.maps.filter((m) => m.seq > seq).flatMap((m) => m.maps);
    const mapping = new Mapping([...since, ...(sendableSteps(this.host.state())?.steps.map((step) => step.getMap()) ?? [])]);
    const size = this.host.state().doc.content.size;
    const move = (pos: number) => Math.max(0, Math.min(size, mapping.map(pos)));
    return { a: move(a), h: move(h), ...(mouse ? { mouse: { ...mouse, at: move(mouse.at) } } : mouse === null ? { mouse } : {}) };
  }
}

export type DocShape = { content: PMNode; view: Pick<DocHost, 'state' | 'dispatch' | 'mouse'>; at: Selected; side: LiveDoc };
export const documents: Kind<DocShape> = {
  // Often enough for a mouse to be followed.
  cursorMs: 125,
  open: (sealer, snapshot, entries) => LiveDoc.open(sealer, snapshot, entries),
  json: (doc) => doc.toJSON() as unknown,
  side: ({ sealer, me, joined, page, view, send, quiet, cursor }) =>
    new LiveDoc(sealer, me, { state: () => view().state(), dispatch: (tr) => view().dispatch(tr), mouse: () => view().mouse?.(), page, send, quiet, cursor }, joined.seq),
};

// Tables repair themselves after a change that leaves rows uneven. If everyone
// did that for the same change, the repairs would add up, so for changes that
// arrive only the one who saves does it.
export function liveTableEditing(repairs: () => boolean) {
  const { spec } = tableEditing();
  const paste = spec.props!.handlePaste!;
  return new Plugin({
    ...spec,
    props: {
      ...spec.props,
      handlePaste(view, event, slice) {
        repairFirst(view.state, view.dispatch);
        return paste.call(this, view, event, slice);
      },
    },
    appendTransaction(trs, before, after) {
      const tr = spec.appendTransaction!.call(this, trs, before, after);
      return tr?.docChanged && trs.some(isRemote) && !repairs() ? null : tr;
    },
  });
}

// Until that repair arrives, inserting or pasting rows and columns into the
// uneven table would put them in the wrong place, so it's repaired before that.
export function repairFirst(state: EditorState, dispatch: (tr: Transaction) => void) {
  if (!isInTable(state)) return;
  let uneven = true;
  try { uneven = Boolean(selectedRect(state).map.problems); } catch { /* so uneven that the selection isn't in it */ }
  const tr = uneven ? fixTables(state) : undefined;
  if (tr) dispatch(tr);
}

// Makes one document into another by changing only the part that differs.
export function changeTo(tr: Transaction, next: PMNode): Transaction {
  const from = tr.doc.content.findDiffStart(next.content);
  const ends = tr.doc.content.findDiffEnd(next.content);
  if (from === null || !ends) return tr;
  // The same text at both ends of the difference is only counted once.
  const shared = Math.max(0, from - Math.min(ends.a, ends.b));
  return tr.replace(from, ends.a + shared, next.slice(from, ends.b + shared));
}
