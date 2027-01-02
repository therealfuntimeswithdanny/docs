import { LOCK_MS, LOCK_RENEW_MS } from '../../shared/groups.ts';
import { GroupError, type GroupSpace } from './spaces.ts';
import { everyOnPage, onPage, pageLife } from '../pageLife.ts';

// Holding a group file while you edit it, so others open it read-only. The
// lock is renewed while the page is open and let go when it closes; if that
// can't happen (a crash, a lost connection), it lapses by itself.

// Long enough for someone else who started at the same moment to have written
// their lock too, so the one who was first can be told apart.
const SETTLE_MS = 1500;
// Files let go of by a page that was left without a page load (pageLife.ts).
// One of them opened again waits for that, or its new lock would go with it.
let lettingGo: Promise<unknown> = Promise.resolve();
export const letGo = () => lettingGo;

export class EditLock {
  private since = '';
  private renewedAt = 0;
  private lostTo: string | undefined;
  private timer: number | undefined;
  // Saves what's in the editor, before the file is let go.
  save: (() => Promise<void>) | undefined;

  constructor(private readonly space: GroupSpace, private readonly rkey: string, private readonly onLost: (holder: string) => void) {}

  // Takes the lock, or says who has it.
  async acquire(): Promise<string | undefined> {
    // With nobody else who can edit, there's nobody to wait for. Someone added
    // later finds this lock.
    await letGo();
    const group = await this.space.group();
    const others = this.space.owner !== this.space.me || group.members.some(({ role }) => role === 'editor');
    const held = others ? await this.space.holder(this.rkey) : undefined;
    if (held && held !== this.space.me) return held;
    await this.take();
    if (others) {
      await new Promise((resolve) => { window.setTimeout(resolve, SETTLE_MS); });
      const now = await this.space.holder(this.rkey);
      if (now && now !== this.space.me) {
        await this.space.releaseLock(this.rkey);
        return now;
      }
    }
    this.timer = everyOnPage(() => { void this.renew().catch(() => { /* the next save checks again */ }); }, LOCK_RENEW_MS);
    // The timer keeps going, so if the page stays after all (a link that opened
    // nothing, a "leave site?" answered no) the lock is taken again.
    letGoOnLeaving(() => this.save?.(), () => this.release());
    return undefined;
  }

  private async take() {
    this.since = new Date().toISOString();
    await this.space.writeLock(this.rkey, this.since);
    this.renewedAt = Date.now();
  }

  private async renew() {
    if (this.lostTo) return;
    const holder = await this.space.holder(this.rkey);
    if (holder && holder !== this.space.me) {
      this.lostTo = holder;
      window.clearInterval(this.timer);
      this.onLost(holder);
      return;
    }
    // Lapsed (the computer slept): this is a new turn, not the old one.
    if (!holder) { await this.take(); return; }
    await this.space.writeLock(this.rkey, this.since);
    this.renewedAt = Date.now();
  }

  // Before a save: still ours to write?
  async check() {
    if (!this.lostTo && Date.now() - this.renewedAt > LOCK_MS - LOCK_RENEW_MS) await this.renew();
    if (this.lostTo) throw new GroupError('Someone else started editing this while you were away, so your latest changes weren\'t saved. Copy them, then reload.');
  }

  private async release() {
    if (!this.lostTo) await this.space.releaseLock(this.rkey).catch(() => { /* it lapses */ });
  }
}

// Saves, then lets go of the file, when the page is left. Following a link
// leaves time for both.
export function letGoOnLeaving(save: () => Promise<void> | undefined, release: () => Promise<void>) {
  const life = pageLife();
  const leave = async (href: string) => {
    try {
      await save();
    } catch {
      if (!window.confirm('Your latest changes aren\'t saved. Leave anyway?')) return;
    }
    await Promise.race([release(), new Promise((resolve) => { window.setTimeout(resolve, 3000); })]);
    life.go(href);
  };
  life.saveFirst(save);
  onPage(window, 'pagehide', () => { lettingGo = release(); });
  // Back from the browser's page cache: start over, as others may have edited.
  onPage(window, 'pageshow', (event) => { if (event.persisted) window.location.reload(); });
  onPage(document, 'click', (event) => {
    const link = (event.target as Element).closest?.<HTMLAnchorElement>('a[href]');
    // Links in the text being written are edited, not followed, and a download
    // doesn't leave the page.
    if (!link || link.closest('.ProseMirror') || link.hasAttribute('download') || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || link.target || link.origin !== window.location.origin || link.pathname === window.location.pathname) return;
    event.preventDefault();
    void leave(link.href);
  });
}
