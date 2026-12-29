import { bound, type Entry, MAX_DATA, type Sealer } from '../../shared/live.ts';

// One person's side of something edited together. The server only puts changes
// in order: each is made after a certain number of others, and is taken if that
// is still the latest. If someone else got there first, theirs is applied here,
// what's unsent is redone on top of it, and it's sent again.
//
// What a change is depends on what's edited: a document's are in doc.ts, a
// spreadsheet's in sheets/live.ts.

export abstract class Turns<Batch extends { client: number }> {
  readonly client = crypto.getRandomValues(new Uint32Array(1))[0];
  // A batch is on its way, and hasn't come back yet.
  private waiting = false;
  private sending = false;
  protected readonly sealer: Sealer;
  protected readonly me: string;
  private readonly send: (after: number, data: string) => void;
  // How many changes are in what's here so far.
  seq: number;

  constructor(sealer: Sealer, me: string, send: (after: number, data: string) => void, seq: number) {
    this.sealer = sealer;
    this.me = me;
    this.send = send;
    this.seq = seq;
  }

  // Something changed here that the others don't have yet.
  abstract get unsent(): boolean;
  // The next of that to send.
  protected abstract next(): Batch | undefined;
  // Applies one that has its place: someone else's, or this one's own.
  protected abstract take(batch: Batch, mine: boolean, by: string): void;

  // One change from the server. Call for each in turn.
  async receive(entry: Entry): Promise<void> {
    if (entry.seq <= this.seq) return;
    if (entry.seq !== this.seq + 1) throw new Error('A change is missing.');
    const batch = await this.sealer.open<Batch>(bound.steps(this.seq, entry.by), entry.data);
    const mine = batch.client === this.client;
    this.seq = entry.seq;
    if (mine) this.waiting = false;
    this.take(batch, mine, entry.by);
  }

  // Sends what's new here, one batch at a time.
  async push(): Promise<void> {
    if (this.waiting || this.sending) return;
    const batch = this.next();
    if (!batch) return;
    const after = this.seq;
    this.sending = true;
    let data: string;
    try { data = await this.sealer.seal(bound.steps(after, this.me), batch); } finally { this.sending = false; }
    if (data.length > MAX_DATA) throw new Error('That change is too large to send. Undo it, or add it in smaller parts.');
    // Something arrived while encrypting, so these are made after the wrong one.
    if (after !== this.seq) return this.push();
    this.waiting = true;
    this.send(after, data);
  }

  // The last batch wasn't taken, or the connection dropped: it's sent again
  // once everything before it has arrived.
  refused() { this.waiting = false; }
}

// What the connection (session.ts) needs to know about what's being edited.
// `at` is where someone is in it: a cursor, or selected cells.
export type Shape = { content: unknown; view: object; at: object; side: Side<object> };
export interface Side<At> {
  seq: number;
  readonly unsent: boolean;
  receive(entry: Entry): Promise<void>;
  push(): Promise<void>;
  refused(): void;
  // Everything in it, as a snapshot has it.
  content(): unknown;
  // This person's place, if it's the same for everyone (nothing unsent).
  selected(): (At & { seq: number }) | undefined;
  // Where a place after change `seq` is now, if it's still there.
  here(seq: number, at: At): At | undefined;
}
export type Kind<T extends Shape> = {
  // The least time between two places sent, if it's not the usual.
  cursorMs?: number;
  // A place viewers are told about even when they aren't shown where people point.
  forAll?: (at: T['at']) => boolean;
  // What a session's snapshot and the changes since add up to, and when the
  // saved copy it began with was saved (null: there was none).
  open: (sealer: Sealer, snapshot: { seq: number; data: string }, entries: Entry[], owner: string) => Promise<{ doc: T['content']; seq: number; at: number | null }>;
  json: (content: T['content']) => unknown;
  side: (parts: {
    sealer: Sealer; me: string; owner: string; joined: { doc: T['content']; seq: number }; page: string;
    // The page it's on, once it's there.
    view: () => T['view'];
    send: (after: number, data: string) => void;
    // Changes go to viewers too, so where you are then isn't sent with them.
    quiet: () => boolean;
    cursor: (by: string, page: string, at: T['at']) => void;
  }) => T['side'];
};
