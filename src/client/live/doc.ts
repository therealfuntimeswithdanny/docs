import { collab, receiveTransaction, sendableSteps } from 'prosemirror-collab';
import { Node as PMNode } from 'prosemirror-model';
import { type EditorState, Plugin, Selection, type Transaction } from 'prosemirror-state';
import { fixTables, isInTable, selectedRect, tableEditing } from 'prosemirror-tables';
import { Mapping, ReplaceStep, Step, type StepMap } from 'prosemirror-transform';
import { bound, type Entry, MAX_DATA, type Sealer } from '../../shared/live.ts';
import { schema } from '../editor/schema.ts';

// One person's side of a document edited together. The server only puts changes
// in order: each is made after a certain number of others, and is taken if that
// is still the latest. If someone else got there first, theirs is applied here,
// what's unsent is redone on top of it (prosemirror-collab), and it's sent again.

// Set on a transaction that brings someone else's changes.
export const REMOTE = 'ccLiveRemote';
export const isRemote = (tr: Transaction) => Boolean(tr.getMeta(REMOTE));

export type Selected = { a: number; h: number };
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

export class LiveDoc {
  readonly client = crypto.getRandomValues(new Uint32Array(1))[0];
  // A batch is on its way, and hasn't come back yet.
  private waiting = false;
  private sending = false;
  private maps: Array<{ seq: number; maps: StepMap[] }> = [];

  private readonly sealer: Sealer;
  private readonly me: string;
  private readonly host: DocHost;
  // How many changes are in the document so far.
  seq: number;

  constructor(sealer: Sealer, me: string, host: DocHost, seq: number) {
    this.sealer = sealer;
    this.me = me;
    this.host = host;
    this.seq = seq;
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

  // Applies one change from the server: someone else's, or this one's own,
  // coming back in its place. Call for each in turn.
  async receive(entry: Entry): Promise<void> {
    if (entry.seq <= this.seq) return;
    if (entry.seq !== this.seq + 1) throw new Error('A change is missing.');
    const batch = await this.sealer.open<Batch>(bound.steps(this.seq, entry.by), entry.data);
    const steps = batch.steps.map((json) => Step.fromJSON(schema, json));
    const mine = batch.client === this.client;
    const tr = receiveTransaction(this.host.state(), steps, steps.map(() => batch.client), { mapSelectionBackward: true });
    if (!mine) tr.setMeta(REMOTE, true);
    keepSelection(tr, this.host.state().selection);
    this.seq = entry.seq;
    if (mine) this.waiting = false;
    this.maps.push({ seq: entry.seq, maps: steps.map((step) => step.getMap()) });
    if (this.maps.length > KEEP_MAPS) this.maps.shift();
    this.host.dispatch(tr);
    if (!mine && batch.at && batch.page) this.host.cursor?.(entry.by, batch.page, this.here(this.seq, batch.at));
  }

  // Sends what's new here, one batch at a time.
  async push(): Promise<void> {
    if (this.waiting || this.sending) return;
    const unsent = sendableSteps(this.host.state());
    if (!unsent) return;
    const steps = unsent.steps.slice(0, MAX_STEPS);
    const after = this.seq;
    const { anchor, head } = this.host.state().selection;
    const batch: Batch = { client: this.client, page: this.host.page, steps: steps.map((step) => step.toJSON()), ...(steps.length === unsent.steps.length ? { at: { a: anchor, h: head } } : {}) };
    this.sending = true;
    let data: string;
    try { data = await this.sealer.seal(bound.steps(after, this.me), batch); } finally { this.sending = false; }
    if (data.length > MAX_DATA) throw new Error('That change is too large to send. Undo it, or add it in smaller parts.');
    // Something arrived while encrypting, so these are made after the wrong one.
    if (after !== this.seq) return this.push();
    this.waiting = true;
    this.host.send(after, data);
  }

  // The last batch wasn't taken, or the connection dropped: it's sent again
  // once everything before it has arrived.
  refused() { this.waiting = false; }

  // This person's selection, if it's the same for everyone (nothing unsent).
  selected(): (Selected & { seq: number }) | undefined {
    if (this.unsent) return undefined;
    const { anchor, head } = this.host.state().selection;
    return { a: anchor, h: head, seq: this.seq };
  }

  // Where a position in the document after change `seq` is in this one now.
  here(seq: number, { a, h }: Selected): Selected {
    const since = this.maps.filter((m) => m.seq > seq).flatMap((m) => m.maps);
    const mapping = new Mapping([...since, ...(sendableSteps(this.host.state())?.steps.map((step) => step.getMap()) ?? [])]);
    const size = this.host.state().doc.content.size;
    const move = (pos: number) => Math.max(0, Math.min(size, mapping.map(pos)));
    return { a: move(a), h: move(h) };
  }
}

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
