import type { DocsStore } from '../store.ts';
import { serverNow } from './formLogClient.ts';
import { type FormItem, type FormSettings, questionsRecord, settingsFrom } from './model.ts';
import { leftOf, logSettings, type Place, placeOf } from './place.ts';
import { FormNotFoundError } from './spaces.ts';
import { whatChanges } from './updates.ts';

// A form that's shared with people: in a group, or one by one. Everyone it's
// shared with has its questions, in the space they share. Its link and its
// answers are its maker's, on their account, as if it were only theirs. So the
// maker sends it, says when changes reach the people answering, and picks who
// else reads the answers: the reviewers.

type Form = { title: string; description: string; items: FormItem[]; settings: FormSettings };
type Stored = Record<string, unknown>;
const list = (value: unknown) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []);

export class SharedForm {
  // What people answering it have now, once it's sent.
  live: Stored | undefined;
  // For someone who isn't its maker: what a reviewer is given.
  private review: { hidden: string[] } | undefined;

  private constructor(
    readonly personal: DocsStore, readonly rkey: string, readonly place: Place,
    // Whoever made it, and whether that's you.
    readonly maker: string, readonly mine: boolean,
    // What only its maker has: see place.ts.
    private own: Stored | undefined,
  ) {}

  // `record` is the form in the space, or nothing for one that's new.
  static async open(personal: DocsStore, rkey: string, place: Place, record: Stored | undefined): Promise<SharedForm> {
    const maker = place.shared ? place.owner : record ? String(record.owner ?? '') : personal.did;
    if (maker !== personal.did) return new SharedForm(personal, rkey, place, maker, false, undefined);
    // Anyone who can change the form could name you as its maker. It's only
    // yours if what you have under this key is what's left of it. Otherwise
    // sending it would write over another form of yours, and its link.
    const own = await personal.getOwnForm(rkey);
    const at = placeOf(own);
    const mine = !own || (at?.owner === place.owner && at.key === place.key);
    return new SharedForm(personal, rkey, place, maker, mine, mine ? own : undefined);
  }

  // What's live, and whether you review its answers. Not knowing either never
  // stops anyone changing the form: most editors are refused the second, in
  // whatever words their host has for that, and both are asked for again.
  async load(published: boolean): Promise<void> {
    const spaces = this.personal.formSpaces();
    const [live, review] = await Promise.allSettled([
      published ? spaces.getQuestions(this.maker, this.rkey).catch((error) => { if (error instanceof FormNotFoundError) return undefined; throw error; }) : undefined,
      this.mine || !this.maker ? undefined : spaces.getReview(this.maker, this.rkey),
    ]);
    if (live.status === 'fulfilled') this.live = live.value;
    if (review.status === 'fulfilled') this.review = review.value;
  }

  get canRead() { return this.mine || Boolean(this.review); }
  // It's been sent, whatever the copy everyone has says.
  get sent() { return this.own?.published === true; }
  get reviewers() { return list(this.own?.reviewers); }
  get hidden() { return this.mine ? list(this.own?.hiddenResponses) : this.review?.hidden ?? []; }
  get sheet() { return this.own?.sheet; }
  // What the people answering don't have yet, in words. Nothing before it's sent.
  waiting(form: Form): string[] { return this.live ? whatChanges(this.live, form) : []; }
  // The form as its answers were given to it, for the Responses tab.
  answered(): Stored { return { ...this.live, ...(this.live ? { published: true } : {}), ...(this.hidden.length ? { hiddenResponses: this.hidden } : {}), ...(this.sheet ? { sheet: this.sheet } : {}) }; }

  // --- For its maker ---
  // One after the other, each on the latest copy: another tab may have it open.
  private writing: Promise<unknown> = Promise.resolve();
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.writing.catch(() => {}).then(work);
    this.writing = next;
    return next;
  }
  private async keep(patch: Stored) {
    if (!this.mine) throw new Error('Only whoever made this form can do that.');
    const now = new Date().toISOString();
    const latest = await this.personal.getOwnForm(this.rkey) ?? leftOf({ createdAt: now, updatedAt: now, title: '' }, this.place);
    const next: Stored = { ...latest, ...patch, updatedAt: now };
    for (const [field, value] of Object.entries(patch)) if (value === undefined || (Array.isArray(value) && !value.length)) delete next[field];
    await this.personal.putForm(this.rkey, next);
    this.own = next;
  }
  // Everything asked for so far is done, or this throws why not.
  async settled() { await this.writing; }
  // The latest of what's yours, when another tab may have changed it.
  refresh() { return this.inTurn(async () => { if (this.mine) this.own = await this.personal.getOwnForm(this.rkey) ?? this.own; }); }

  private questions(form: Form, now: string): Stored {
    const { length } = this.reviewers;
    return { ...questionsRecord(form, now), ...(length ? { readers: length } : {}) };
  }

  // The first time it's sent: makes its link.
  send(form: Form) {
    return this.inTurn(async () => {
      await this.latest();
      const now = new Date().toISOString();
      const questions = this.questions(form, now);
      await this.personal.formSpaces().publish(this.rkey, questions);
      await this.keep({ published: true, title: form.title, settings: logSettings(form.settings) });
      if (this.reviewers.length) await this.personal.formSpaces().putReview(this.rkey, this.hidden);
      this.live = questions;
    });
  }
  // Gives the people answering it the form as it is now.
  update(form: Form) {
    return this.inTurn(async () => {
      await this.latest();
      const settings = settingsFrom(form.settings);
      const was = settingsFrom(this.live?.settings);
      // It closes now, whenever that was decided, by the server's clock: what
      // responses are checked against. It gives the second, so its end.
      if (was.accepting && !settings.accepting) settings.closedAt = new Date((await serverNow() ?? Date.now()) + 999).toISOString();
      else if (settings.accepting) delete settings.closedAt;
      else if (was.closedAt) settings.closedAt = was.closedAt;
      const questions = this.questions({ ...form, settings }, new Date().toISOString());
      // First, so that copies the server keeps are never forgotten.
      await this.keep({ title: form.title, settings: { ...logSettings(this.own?.settings), ...logSettings(settings) } });
      await this.personal.formSpaces().putQuestions(this.rkey, questions);
      this.live = questions;
    });
  }
  // Opening and closing it doesn't wait for the rest.
  setAccepting(accepting: boolean) {
    return this.inTurn(async () => {
      await this.latest();
      if (!this.live) return;
      const settings = settingsFrom(this.live.settings);
      settings.accepting = accepting;
      if (accepting) {
        delete settings.closedAt;
        // Opening again after the closing time means taking that off.
        if (!isBefore(settings.closesAt)) delete settings.closesAt;
      } else settings.closedAt = new Date((await serverNow() ?? Date.now()) + 999).toISOString();
      const questions = { ...this.live, settings, updatedAt: new Date().toISOString() };
      await this.personal.formSpaces().putQuestions(this.rkey, questions);
      this.live = questions;
    });
  }

  setHidden(hidden: string[]) {
    this.own = { ...this.own, hiddenResponses: hidden };
    return this.inTurn(async () => {
      await this.keep({ hiddenResponses: hidden });
      if (this.reviewers.length) await this.personal.formSpaces().putReview(this.rkey, hidden);
    });
  }
  setSheet(sheet: unknown) {
    this.own = { ...this.own, sheet };
    return this.inTurn(() => this.keep({ sheet }));
  }

  // --- Reviewers ---
  // People answering are told how many can read their answers before anyone
  // new can, and go on being told until that has stopped.
  addReviewer(did: string) {
    return this.inTurn(async () => {
      const spaces = this.personal.formSpaces();
      if (did === this.maker) return;
      await this.latest();
      await spaces.openResponses(this.rkey);
      await this.keep({ reviewers: [...new Set([...this.reviewers, did])] });
      try {
        await this.tellReaders();
        await spaces.putReview(this.rkey, this.hidden);
        await spaces.addReader(this.rkey, did);
      } catch (error) {
        await this.drop(did).catch(() => { /* still in the list, to take off */ });
        throw error;
      }
    });
  }
  removeReviewer(did: string) { return this.inTurn(() => this.drop(did)); }
  private async drop(did: string) {
    await this.latest();
    if (!this.reviewers.includes(did)) return;
    await this.personal.formSpaces().removeReader(this.rkey, did);
    await this.keep({ reviewers: this.reviewers.filter((other) => other !== did) });
    await this.tellReaders();
  }
  // First in everything its maker does: another tab or device of theirs can have
  // sent or updated it since, or changed who reviews it. What people answering
  // are told has to be true whichever one it comes from.
  private async latest() {
    this.own = await this.personal.getOwnForm(this.rkey) ?? this.own;
    if (this.live || this.own?.published === true) this.live = await this.personal.formSpaces().getQuestions(this.maker, this.rkey);
  }
  private async tellReaders() {
    if (!this.live) return;
    const { readers: _readers, ...rest } = this.live;
    const { length } = this.reviewers;
    const questions = { ...rest, ...(length ? { readers: length } : {}) };
    await this.personal.formSpaces().putQuestions(this.rkey, questions);
    this.live = questions;
  }

  // Its link stops working, and its answers can't be read any more. What's left
  // of the form here stays until it's gone from the space too.
  async erase() {
    if (!this.mine) throw new Error('Only whoever made this form can delete it.');
    await this.inTurn(async () => {
      this.own = await this.personal.getOwnForm(this.rkey) ?? this.own;
      await this.personal.eraseForm(this.rkey, this.own ?? { published: Boolean(this.live), group: this.place });
    });
  }
}

// For its maker, when the group it's in is gone or they can't change files there
// any more. The form is theirs again as the people answering have it, with its
// link and answers. Reviewers lose access. Nothing, if it was never sent.
export async function takeBack(personal: DocsStore, rkey: string, { owner, key }: Place): Promise<boolean> {
  const own = await personal.getOwnForm(rkey);
  const place = placeOf(own);
  if (!own?.published || place?.owner !== owner || place.key !== key) return false;
  const spaces = personal.formSpaces();
  const { readers: _readers, ...live } = await spaces.getQuestions(personal.did, rkey);
  for (const did of list(own.reviewers)) await spaces.removeReader(rkey, did);
  await spaces.putQuestions(rkey, live);
  const { group: _group, reviewers: _reviewers, ...kept } = own;
  const { title, description, items, settings } = live;
  await personal.putForm(rkey, { ...kept, title, description, items, settings: { ...logSettings(kept.settings), ...(settings as Stored) }, updatedAt: new Date().toISOString() });
  return true;
}

const isBefore = (iso: string | undefined) => iso === undefined || !(Date.parse(iso) <= Date.now());
