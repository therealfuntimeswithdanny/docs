import { deckFrom } from './model.ts';
import { openPresenter } from './presenter.ts';
import type { FileUrl } from './render.ts';
import { createShow } from './show.ts';

// The script of a presentation downloaded as a web page (exports.ts): its deck
// and files are in the page.

const { deck: raw, files, notes } = JSON.parse(document.getElementById('deck')!.textContent!) as { deck: unknown; files: Record<string, string>; notes: boolean };
const deck = deckFrom(raw);
// Videos play from a blob: address, which can be skipped through.
const made = new Map<string, Promise<string>>();
const url: FileUrl = (blob) => {
  const cid = blob.ref.$link;
  if (!Object.hasOwn(files, cid)) return Promise.resolve(undefined);
  if (!made.has(cid)) made.set(cid, fetch(files[cid]).then((r) => r.blob()).then((b) => URL.createObjectURL(b), () => files[cid]));
  return made.get(cid)!;
};
let root: HTMLElement | null = null;
// The page is nothing but the show, so every key is for it.
window.addEventListener('keydown', () => { if (!root?.contains(document.activeElement)) root?.focus({ preventScroll: true }); }, true);
createShow({ mount: document.body, deck, url, embedded: true, ...(notes ? { presenter: (show) => { openPresenter(show, url); } } : {}) });
root = document.querySelector('.deck-show');
root?.focus({ preventScroll: true });
