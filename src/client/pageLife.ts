// What a page that can be left without a page load has going: what it listens
// for on the window and document, its timers and connections. They end with it
// (shell.ts), and anything it was still waiting for goes nowhere from then on.
//
// Leaving this way does what closing the tab does: the page's `beforeunload`
// listeners say whether something would be lost, and its `pagehide` ones let go
// of what it holds. They're written once, for both.
//
// A page that was loaded has a life too, so an editor needn't know which it is.

type Listener = (event: never) => unknown;
type Options = AddEventListenerOptions;

// How long saving may take before it's asked whether to leave without it.
const SAVE_MS = 10_000;

export class PageLife {
  over = false;
  // Everything the page starts with is there, so all of it can end.
  settled = false;
  private readonly gone = new AbortController();
  private readonly closing: Listener[] = [];
  private readonly hiding: Listener[] = [];
  private readonly savers: Array<() => Promise<unknown> | undefined> = [];
  private readonly enders: Array<() => void> = [];
  private readonly body = new Set<Element>(globalThis.document?.body?.children ?? []);

  get signal() { return this.gone.signal; }

  listen(target: EventTarget, type: string, listener: Listener, options?: Options | boolean) {
    if (this.over) return;
    if (target === window && type === 'beforeunload') this.closing.push(listener);
    if (target === window && type === 'pagehide') this.hiding.push(listener);
    target.addEventListener(type, listener as EventListener, { ...(typeof options === 'boolean' ? { capture: options } : options), signal: this.signal });
  }
  every(run: () => void, ms: number): number | undefined {
    if (this.over) return undefined;
    const timer = window.setInterval(run, ms);
    this.onEnd(() => window.clearInterval(timer));
    return timer;
  }
  // Saves what isn't yet, before the page is left. Throws if it can't.
  saveFirst(save: () => Promise<unknown> | undefined) { this.savers.push(save); }
  // As setTimeout, unless the page is left by then.
  later(run: () => void, ms = 0): number { return window.setTimeout(() => { if (!this.over) run(); }, ms); }
  onEnd(run: () => void) { if (this.over) run(); else this.enders.push(run); }

  // Whether nothing would be lost by leaving now. What can be saved is.
  async ready(): Promise<boolean> {
    let late: number | undefined;
    try {
      await Promise.race([
        Promise.all(this.savers.map((save) => save())),
        new Promise((_, reject) => { if (this.savers.length) late = window.setTimeout(() => reject(new Error('It took too long.')), SAVE_MS); }),
      ]);
    } catch { return false; } finally { window.clearTimeout(late); }
    return !this.unsaved();
  }
  private unsaved() {
    const event = new Event('beforeunload', { cancelable: true });
    for (const listener of this.closing) listener(event as never);
    return event.defaultPrevented;
  }

  end() {
    if (this.over) return;
    for (const listener of this.hiding) listener(new Event('pagehide') as never);
    this.over = true;
    this.gone.abort();
    for (const run of this.enders) { try { run(); } catch (error) { console.error(error); } }
    // Menus, cards and the like that it put beside itself. A message stays
    // until it's been read.
    for (const element of [...document.body.children]) if (!this.body.has(element) && element.id !== 'app' && !element.matches('.app-toast, template')) element.remove();
    document.documentElement.style.overflowAnchor = '';
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => { /* it's out of it already */ });
  }

  // Going somewhere, once something it was waiting for is done. Not if the
  // person went somewhere else meanwhile.
  // `asIs`: what's here was deleted, or is kept where it's going, so it isn't
  // saved first.
  go(path: string, asIs = false) {
    if (this.over) return;
    if (asIs) this.savers.length = 0;
    goTo(path);
  }
  replace(path: string) { if (!this.over) window.location.replace(path); }
  reload() { if (!this.over) window.location.reload(); }
}

let current = new PageLife();
// The life of the page that's shown. Something that goes on for a while keeps
// it from when it starts, as another page may be shown by the time it's done.
export const pageLife = () => current;
export const liveOn = (life: PageLife) => { current = life; };

// Shows a path of the app: here if it can (shell.ts), or by loading it.
let goTo = (path: string): void => { window.location.assign(path); };
export const goWith = (go: (path: string) => void) => { goTo = go; };

// As addEventListener, until the page is left.
export function onPage<K extends keyof WindowEventMap>(target: Window, type: K, listener: (event: WindowEventMap[K]) => unknown, options?: Options | boolean): void;
export function onPage<K extends keyof DocumentEventMap>(target: Document, type: K, listener: (event: DocumentEventMap[K]) => unknown, options?: Options | boolean): void;
export function onPage(target: EventTarget, type: string, listener: (event: Event) => unknown, options?: Options | boolean): void;
export function onPage(target: EventTarget, type: string, listener: (event: never) => unknown, options?: Options | boolean) { current.listen(target, type, listener, options); }
// As setInterval.
export const everyOnPage = (run: () => void, ms: number) => current.every(run, ms);
