import { bound, type Sealer } from '../../shared/live.ts';
import { packedWorkbook } from '../../shared/packedSheet.ts';
import { type Kind, type Side, Turns } from '../live/turns.ts';
import { applyOps, type CellPatch, carryNear, changesBetween, cloneSheet, inverse, type Op, opsFrom, over, type Place, type Sheet, sheetFrom, type StylePatch, sumOf, written } from './changes.ts';

// One person's side of a spreadsheet edited together (see live/turns.ts): what
// everyone agrees on so far, and on top of it what was changed here since. What
// they agree on is the same changes applied in the same order (changes.ts), and
// each batch says what that came to, so pages that differ find out.
//
// Undo takes back your own changes only, so it can't go back to how the whole
// spreadsheet was. It keeps what would undo each, brought up to date as others
// change things around it.

// Someone's selection: the cell they're in, and the opposite corner.
// `mouse`: the cell it's over, and how far across and down that. Null when it's
// somewhere else; missing, nothing is said about it.
export type Selected = { tab: string; a: [number, number]; h: [number, number]; mouse?: { row: number; col: number; x: number; y: number } | null };
type Batch = { client: number; page?: string; ops: unknown[]; at?: Selected; sum: string };

export type SheetView = {
  // Someone else changed it: `ops` lead from what was here to what is now.
  show: (ops: Op[], by: string) => void;
  selected: () => Selected | undefined;
  // Something done here was left out in the end: its cells are protected now.
  dropped: () => void;
};
type Host = SheetView & { send: (after: number, data: string) => void; quiet?: () => boolean; cursor?: (by: string, page: string, at: Selected) => void; page?: string };

// What undoes a change. `made` is what it wrote, if it only wrote cells.
type Step = { back: Op[]; made?: Op[] };
type Unsent = { op: Op; step?: Step };

const UNDO_LIMIT = 100;
const MAX_OPS = 200;
// A batch stays under what the server takes (MAX_DATA), encrypted.
const MAX_BYTES = 1_000_000;
const KEEP_OPS = 100;
const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

// A change that's too much for one batch, such as a file that was imported, as
// several that come to the same: a new tab first, and then its cells.
function inParts(op: Op): Op[] {
  const cells = op.t === 'set' ? op.cells : op.t === 'add' ? op.tab.cells : undefined;
  if (!cells || bytesOf(cells) <= MAX_BYTES / 2) return [op];
  const parts: Op[] = op.t === 'add' ? [{ ...op, tab: { ...op.tab, cells: {} } }] : [];
  const tab = op.t === 'add' ? op.tab.id : (op as Op & { t: 'set' }).tab;
  let part: Record<string, CellPatch> = {};
  let size = 0;
  for (const [key, cell] of Object.entries(cells)) {
    const more = bytesOf(cell) + key.length + 4;
    if (size && size + more > MAX_BYTES / 2) { parts.push({ t: 'set', tab, cells: part }); part = {}; size = 0; }
    part[key] = cell;
    size += more;
  }
  if (size) parts.push({ t: 'set', tab, cells: part });
  return parts;
}

// What's kept of it on the server, or sent whole.
const stored = ({ title, tabs }: Sheet) => ({ title, ...packedWorkbook({ tabs }) });

// `same`: nothing changed. `denied`: it's protected. `large`: too much at once.
export type Edited = Op[] | 'same' | 'denied' | 'large';

const holds = (sheet: Sheet, tab: string, key: string, patch: { v?: string; s?: StylePatch }) => {
  const cell = sheet.tabs.find((t) => t.id === tab)?.cells[key];
  return (patch.v === undefined || patch.v === (cell?.v ?? ''))
    && Object.entries(patch.s ?? {}).every(([name, value]) => ((cell?.s as Record<string, unknown> | undefined)?.[name] ?? null) === value);
};

export class LiveSheet extends Turns<Batch> implements Side<Selected> {
  private base: Sheet;
  private pending: Unsent[] = [];
  // What's on screen. The page may change it, and then says so with edit().
  sheet: Sheet;
  private undos: Step[] = [];
  private redos: Step[] = [];
  private log: Array<{ seq: number; ops: Op[] }> = [];
  private readonly owner: string;
  private readonly host: Host;

  constructor(sealer: Sealer, me: string, owner: string, host: Host, sheet: Sheet, seq: number) {
    super(sealer, me, host.send, seq);
    this.owner = owner;
    this.host = host;
    this.base = cloneSheet(sheet);
    this.sheet = cloneSheet(sheet);
  }

  static async open(sealer: Sealer, snapshot: { seq: number; data: string }, entries: Array<{ seq: number; by: string; data: string }>, owner: string) {
    const { doc, at } = await sealer.open<{ doc: unknown; at: number | null }>(bound.snapshot(snapshot.seq), snapshot.data);
    const sheet = sheetFrom(doc);
    let { seq } = snapshot;
    for (const entry of entries) {
      if (entry.seq <= seq) continue;
      if (entry.seq !== seq + 1) throw new Error('A change is missing.');
      const batch = await sealer.open<Batch>(bound.steps(seq, entry.by), entry.data);
      if (batch.sum !== sumOf(sheet)) throw new Error('This spreadsheet isn\'t the one that was changed.');
      applyOps(sheet, opsFrom(batch.ops), entry.by === owner);
      seq = entry.seq;
    }
    return { doc: sheet, seq, at };
  }

  get unsent() { return this.pending.length > 0; }
  content() { return stored(this.base) as unknown; }
  // Worked out once for each change: it reads every cell.
  private sum: string | undefined;
  private baseSum() { return (this.sum ??= sumOf(this.base)); }
  private get mine() { return this.me === this.owner; }

  // --- Changing it here ---
  // The spreadsheet as it should be now. `known`: rows or columns that were
  // inserted, deleted or sorted to get there. Unless it says how it went,
  // nothing has changed.
  edit(next: Sheet, known: Op[] = [], undoable = true): Edited {
    const before = this.sheet;
    const made = this.make(changesBetween(before, next, known));
    if (typeof made === 'string') return made;
    if (undoable) {
      const step: Step = { back: inverse(made, before, this.sheet), ...(made.every((op) => op.t === 'set') ? { made } : {}) };
      this.undos.push(step);
      if (this.undos.length > UNDO_LIMIT) this.undos.shift();
      this.redos = [];
      for (const unsent of this.pending.slice(-made.length)) unsent.step = step;
    } else this.restack(made);
    return made;
  }

  private make(ops: Op[]): Edited {
    const next = cloneSheet(this.sheet);
    const { ops: made, denied } = applyOps(next, ops.flatMap(inParts), this.mine);
    if (denied) return 'denied';
    if (!made.length) return 'same';
    if (made.some((op) => bytesOf(op) > MAX_BYTES)) return 'large';
    this.sheet = next;
    this.pending.push(...made.map((op) => ({ op })));
    return made;
  }

  get canUndo() { return this.undos.length > 0; }
  get canRedo() { return this.redos.length > 0; }
  // Both give the cells it wrote, or nothing if there was nothing to do.
  undo(): { ops: Op[]; cells: Place[] } | 'denied' | undefined { return this.step(this.undos, this.redos); }
  redo(): { ops: Op[]; cells: Place[] } | 'denied' | undefined { return this.step(this.redos, this.undos); }

  private step(from: Step[], to: Step[]): { ops: Op[]; cells: Place[] } | 'denied' | undefined {
    while (from.length) {
      const step = from.pop()!;
      const { ops, again } = this.wanted(step);
      const before = this.sheet;
      const made = this.make(ops);
      if (made === 'denied' || made === 'large') return 'denied';
      if (made === 'same') continue;
      if (again) from.push(step);
      to.push({ back: inverse(made, before, this.sheet), ...(made.every((op) => op.t === 'set') ? { made } : {}) });
      return { ops: made, cells: written(made, 500) };
    }
    return undefined;
  }

  // Taking a change back leaves the cells someone wrote in since as they are.
  // If that's all of them, yours comes back first.
  private wanted({ back, made }: Step): { ops: Op[]; again?: boolean } {
    if (!made) return { ops: back };
    const mine = new Set<string>();
    let all = 0;
    for (const op of made) if (op.t === 'set') for (const [key, patch] of Object.entries(op.cells)) { all += 1; if (holds(this.sheet, op.tab, key, patch)) mine.add(`${op.tab} ${key}`); }
    if (all && !mine.size) return { ops: made, again: true };
    return { ops: back.map((op) => (op.t === 'set' ? { ...op, cells: Object.fromEntries(Object.entries(op.cells).filter(([key]) => mine.has(`${op.tab} ${key}`))) } : op)) };
  }

  // Something was done that isn't on the stacks, so they're carried over it. The
  // last step undoes from here; the one before it, from there.
  private restack(by: Op[]) {
    for (const name of ['undos', 'redos'] as const) {
      let carried = by;
      const kept: Step[] = [];
      for (const step of [...this[name]].reverse()) {
        const made = step.made && over(step.made, carried)[0];
        const [back, next] = over(step.back, carried);
        carried = next;
        step.back = back;
        step.made = made;
        if (back.length) kept.unshift(step);
      }
      this[name] = kept;
    }
  }

  // --- Others' changes ---
  protected take({ ops, at, page, sum }: Batch, mine: boolean, by: string) {
    if (sum !== this.baseSum()) throw new Error('This page doesn\'t have the same spreadsheet as the others.');
    const theirs = applyOps(this.base, opsFrom(ops), by === this.owner).ops;
    this.sum = undefined;
    this.log.push({ seq: this.seq, ops: theirs });
    if (this.log.length > KEEP_OPS) this.log.shift();
    // Back in its place, with nothing in between: what's on screen is the same.
    if (mine) { this.pending.splice(0, ops.length); return; }

    let carried = theirs;
    const redone: Unsent[] = [];
    let dropped = false;
    const next = cloneSheet(this.base);
    for (const { op, step } of this.pending) {
      const [again, rest] = over([op], carried);
      carried = rest;
      for (const one of again) {
        const { ops: [made], denied } = applyOps(next, [one], this.mine);
        if (made) redone.push({ op: made, step });
        dropped ||= denied;
      }
    }
    this.pending = redone;
    this.sheet = next;
    this.restack(carried);
    this.freshen(theirs);
    this.host.show(carried, by);
    if (dropped) this.host.dropped();
    const here = at && page && this.here(this.seq, at);
    if (here) this.host.cursor?.(by, page!, here);
  }

  // Written here before theirs arrived, yours is on top. Undoing it brings back
  // theirs, not what was there before both.
  private freshen(theirs: Op[]) {
    const still = (op: Op) => op.t === 'set' || op.t === 'title';
    if (!theirs.every(still) || !this.pending.every(({ op }) => still(op))) return;
    const seen = new Set<string>();
    for (const { op, step } of this.pending) {
      if (op.t !== 'set') continue;
      for (const key of Object.keys(op.cells)) {
        if (seen.has(`${op.tab} ${key}`)) continue;
        seen.add(`${op.tab} ${key}`);
        const wrote = theirs.flatMap((t) => (t.t === 'set' && t.tab === op.tab && t.cells[key] ? [t.cells[key]] : [])).pop();
        if (!wrote || !step) continue;
        step.back = step.back.map((back) => {
          const cell = back.t === 'set' && back.tab === op.tab ? back.cells[key] : undefined;
          if (back.t !== 'set' || !cell) return back;
          const s = cell.s && { ...cell.s, ...Object.fromEntries(Object.entries(wrote.s ?? {}).filter(([name]) => name in cell.s!)) };
          return { ...back, cells: { ...back.cells, [key]: { ...cell, ...(cell.v !== undefined && wrote.v !== undefined ? { v: wrote.v } : {}), ...(s ? { s } : {}) } } };
        });
      }
    }
  }

  protected next(): Batch | undefined {
    if (!this.pending.length) return undefined;
    const ops: Op[] = [];
    let size = 0;
    for (const { op } of this.pending.slice(0, MAX_OPS)) {
      size += bytesOf(op);
      if (ops.length && size > MAX_BYTES) break;
      ops.push(op);
    }
    const at = ops.length === this.pending.length && !this.host.quiet?.() ? this.host.selected() : undefined;
    return { client: this.client, page: this.host.page, ops, ...(at ? { at } : {}), sum: this.baseSum() };
  }

  // --- Where people are ---
  selected() {
    const at = this.unsent ? undefined : this.host.selected();
    return at && { ...at, seq: this.seq };
  }
  here(seq: number, at: Selected) { return carrySelected([...this.log.filter((l) => l.seq > seq).flatMap((l) => l.ops), ...this.pending.map(({ op }) => op)], at); }
}

export function carrySelected(ops: Op[], { tab, a, h, mouse }: Selected): Selected | undefined {
  const [from, to] = [a, h].map(([row, col]) => carryNear(ops, { tab, row, col }));
  const over = mouse && carryNear(ops, { tab, row: mouse.row, col: mouse.col });
  return from && to && { tab, a: [from.row, from.col], h: [to.row, to.col], ...(mouse === undefined ? {} : { mouse: over ? { ...mouse!, row: over.row, col: over.col } : null }) };
}

export type SheetShape = { content: Sheet; view: SheetView; at: Selected; side: LiveSheet };
export const spreadsheets: Kind<SheetShape> = {
  // Often enough for a mouse to be followed.
  cursorMs: 125,
  open: (sealer, snapshot, entries, owner) => LiveSheet.open(sealer, snapshot, entries, owner),
  json: stored,
  side: ({ sealer, me, owner, joined, page, view, send, quiet, cursor }) => new LiveSheet(sealer, me, owner, {
    show: (ops, by) => view().show(ops, by), selected: () => view().selected(), dropped: () => view().dropped(), page, send, quiet, cursor,
  }, joined.doc, joined.seq),
};
