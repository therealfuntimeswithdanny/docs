import { featureOn, loadSettings, turnOn } from '../features.ts';
import type { OAuthSession } from '@atproto/oauth-client-browser';
import { loadProfile } from '../auth.ts';
import { copyBlobsFrom } from '../blobs.ts';
import { pictureUrl } from '../proxied.ts';
import { fillAvatars, pageText, showPart } from '../pageText.ts';
import { deckPath, loginPath } from '../routes.ts';
import { createTid, DocsStore, errorMessage } from '../store.ts';
import { fetchSharedDeck, sharedDeckPath, type SharedDeck } from '../../shared/deckShare.ts';
import { publicBlobUrl } from '../../shared/share.ts';
import { loadDeckFonts } from './fonts.ts';
import { type Deck, deckFrom, storedDeck } from './model.ts';
import { type FileUrl, fitText, forgetFits, renderSlide, scaleTo } from './render.ts';
import type { mountSharedDeckComments } from './sharedComments.ts';
import { createShow, type Show } from './show.ts';

// The page anyone with a share link sees, at /app/decks/{did}/{rkey}: the
// presentation, to play right there or over the whole screen, with Download
// and Make a copy, and comments if its owner allows them. No sign-in is needed
// to see it. With ?view=og it's the first slide
// as a 1200×630 link preview card, which the Worker screenshots.

export type SharedDeckOptions = { root: HTMLElement; did: string; rkey: string; session?: OAuthSession; og?: boolean };

// The Worker inlines the record into the page; read it from there.
async function sharedDeck(did: string, rkey: string): Promise<SharedDeck | undefined> {
  const inline = document.getElementById('docs-shared');
  if (inline) {
    try {
      const data = JSON.parse(inline.textContent || 'null') as SharedDeck | null;
      if (data && data.did === did && data.rkey === rkey && data.deck) return data;
      if (data === null) return undefined;
    } catch { /* fall back to the PDS */ }
  }
  return fetchSharedDeck(did, rkey).catch(() => undefined);
}

export async function mountSharedDeck({ root, did, rkey, session, og = false }: SharedDeckOptions) {
  document.body.classList.add('is-shared', 'is-shared-deck');
  if (og) document.body.classList.add('is-og');
  const shared = await sharedDeck(did, rkey);
  if (!shared) {
    showPart(root, 'missing');
    document.title = root.querySelector<HTMLElement>('[data-part="missing"]')!.dataset.title ?? document.title;
    root.setAttribute('data-shared-ready', '');
    return;
  }
  const deck = deckFrom(shared.deck);
  // Downloads and the link preview use the pictures as they were uploaded.
  const original: FileUrl = (blob) => Promise.resolve(publicBlobUrl(shared.pds, did, blob.ref.$link));
  const url: FileUrl = async (blob, kind) => {
    const address = publicBlobUrl(shared.pds, did, blob.ref.$link);
    return kind === 'image' ? pictureUrl(address) : address;
  };
  document.title = pageText('page-title', { title: shared.title });
  showPart(root, 'viewer');
  const stage = root.querySelector<HTMLElement>('[data-shared-stage]')!;
  const fonts = loadDeckFonts(deck);

  if (og) {
    root.querySelector('.shared-deck')!.classList.add('is-og');
    await fonts;
    const first = deck.slides.find((slide) => !slide.hidden) ?? deck.slides[0];
    if (first) {
      const scale = Math.min(1200 / deck.size.w, 630 / deck.size.h);
      stage.append(scaleTo(renderSlide({ deck, url: original, mode: 'still', number: deck.slides.indexOf(first) + 1 }, first), deck.size.w * scale, deck.size));
      fitText(stage);
    }
    // Pictures on it load after it's drawn.
    await Promise.race([Promise.all([...stage.querySelectorAll('img')].map((image) => image.complete || new Promise((resolve) => { image.onload = image.onerror = resolve; }))), new Promise((resolve) => window.setTimeout(resolve, 5000))]);
    root.setAttribute('data-shared-ready', '');
    return;
  }

  const profile = await loadProfile(did);
  const byline = profile.handle ? `@${profile.handle}` : did;
  const isOwner = session?.did === did;
  fillAvatars(root, profile.avatar);
  root.querySelector('[data-shared-author]')!.textContent = profile.displayName || byline;
  root.querySelector('[data-shared-title]')!.textContent = shared.title;
  const time = Date.parse(shared.updatedAt || '');
  if (Number.isFinite(time)) {
    root.querySelector('[data-shared-updated]')!.textContent = new Date(time).toLocaleDateString(undefined, { dateStyle: 'medium' });
    root.querySelector<HTMLElement>('[data-shared-updated-wrap]')!.hidden = false;
  }
  root.querySelector<HTMLElement>('[data-shared-access="comment"]')!.hidden = !shared.allowComments;
  root.querySelector<HTMLElement>('[data-shared-access="view"]')!.hidden = Boolean(shared.allowComments);
  const action = isOwner ? 'owner' : session ? 'copy' : 'signin';
  root.querySelectorAll<HTMLElement>('[data-shared-action]').forEach((element) => { element.hidden = element.dataset.sharedAction !== action; });
  root.querySelector<HTMLAnchorElement>('[data-shared-action="owner"]')!.href = deckPath(rkey);
  root.querySelector<HTMLAnchorElement>('[data-shared-action="signin"]')!.href = loginPath(sharedDeckPath(did, rkey));

  await fonts;
  const notes = root.querySelector<HTMLElement>('[data-shared-notes]')!;
  const showNotes = (index: number) => {
    const text = deck.slides[index]?.notes ?? '';
    notes.hidden = !text;
    root.querySelector('[data-shared-notes-text]')!.textContent = text;
  };
  let current = 0;
  let embedded: Show | undefined;
  let comments: ReturnType<typeof mountSharedDeckComments> | undefined;
  const play = root.querySelector<HTMLButtonElement>('[data-shared-play]')!;
  if (!deck.slides.length) { play.hidden = true; stage.append(pageText('empty')); } else {
    const first = Math.max(0, deck.slides.findIndex((slide) => !slide.hidden));
    const show = createShow({ mount: stage, deck, url, embedded: true, at: first, onPlace: ({ slide }) => { current = slide; showNotes(slide); comments?.moved(); } });
    embedded = show;
    play.addEventListener('click', () => {
      createShow({ mount: document.body, deck, url, at: current, onPlace: ({ slide }) => { current = slide; }, onClose: () => { document.body.classList.remove('is-presenting'); show.player.show(current, { still: true }); play.focus(); } });
      document.body.classList.add('is-presenting');
      const full = document.querySelector<HTMLElement>('.deck-show--full');
      void full?.requestFullscreen?.().catch(() => { /* shown over the page instead */ });
    });
  }

  if (shared.allowComments) {
    const column = root.querySelector<HTMLElement>('[data-comments]')!;
    column.hidden = false;
    const { mountSharedDeckComments: mount } = await import('./sharedComments.ts');
    comments = mount({ shared, deck, show: embedded, column, session });
  }

  const statusEl = root.querySelector<HTMLElement>('[data-shared-status]')!;
  const setStatus = (text: string) => { statusEl.textContent = text; statusEl.hidden = !text; };
  const downloadButton = root.querySelector<HTMLButtonElement>('[data-shared-download]')!;
  const menu = document.querySelector<HTMLElement>('[data-shared-menu]')!;
  const closeMenu = () => { menu.hidden = true; downloadButton.setAttribute('aria-expanded', 'false'); };
  downloadButton.addEventListener('click', () => {
    if (!menu.hidden) { closeMenu(); return; }
    menu.hidden = false;
    const rect = downloadButton.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(rect.left, window.innerWidth - 260))}px`;
    menu.style.top = `${rect.bottom + 4}px`;
    downloadButton.setAttribute('aria-expanded', 'true');
    menu.querySelector<HTMLElement>('button')?.focus();
  });
  menu.querySelectorAll<HTMLElement>('[data-download]').forEach((item) => item.addEventListener('click', () => {
    closeMenu();
    setStatus(pageText('preparing'));
    void import('./exports.ts').then(({ downloadDeck }) => downloadDeck({ kind: item.dataset.download as 'pptx' | 'pdf' | 'html', notes: true, hidden: false, layout: 'slides' }, { deck, title: shared.title, url: original, slide: current })).then(() => setStatus(''), (error) => setStatus(pageText('download-failed', { error: errorMessage(error) })));
  }));
  document.addEventListener('mousedown', (event) => { if (!menu.hidden && !menu.contains(event.target as Node) && !downloadButton.contains(event.target as Node)) closeMenu(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeMenu(); });

  const copyButton = root.querySelector<HTMLButtonElement>('[data-shared-copy]');
  if (copyButton && session) {
    copyButton.disabled = false;
    copyButton.addEventListener('click', async () => {
      copyButton.disabled = true;
      try {
        setStatus(pageText('copying-files'));
        const store = new DocsStore(session);
        const mine = deckFrom(JSON.parse(JSON.stringify(await copyBlobsFrom(deck as unknown as Record<string, unknown>, shared, store))));
        setStatus(pageText('copying'));
        // Whoever hasn't turned AT Deck on couldn't open their copy.
        await loadSettings(store);
        if (!featureOn('decks')) await turnOn(store, 'decks');
        const key = createTid();
        const now = new Date().toISOString();
        await store.putDeck(key, { createdAt: now, updatedAt: now, title: pageText('copy-title', { title: shared.title }), deck: storedDeck(mine) });
        window.location.assign(deckPath(key));
      } catch (error) { copyButton.disabled = false; setStatus(pageText('copy-failed', { error: errorMessage(error) })); }
    });
  }
  root.setAttribute('data-shared-ready', '');
}
