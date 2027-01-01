import type { OAuthSession } from '@atproto/oauth-client-browser';
import { type SharedDeck, deckShareUri, sharedDeckPath } from '../../shared/deckShare.ts';
import { hiddenCommentsOf } from '../../shared/share.ts';
import type { SlideAnchor } from '../../shared/slideAnchor.ts';
import { wireCommentIcons } from '../commentIcons.ts';
import { MAX_COMMENT_LENGTH, postComment, withMyName } from '../comments.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { loginPath } from '../routes.ts';
import { DocsStore, errorMessage } from '../store.ts';
import { commentable, itemAt } from './commentPlaces.ts';
import { createDeckComments } from './comments.ts';
import { boundsOf, type Deck, itemName } from './model.ts';
import type { Show } from './show.ts';

// Comments beside a shared presentation, for anyone with the link when its owner
// allows them: press Comment, choose the slide or something on it, write.

export type SharedDeckCommentsOptions = {
  shared: SharedDeck;
  deck: Deck;
  // Missing when there are no slides.
  show?: Show;
  // Where they're listed.
  column: HTMLElement;
  session?: OAuthSession;
};

export function mountSharedDeckComments({ shared, deck, show, column, session }: SharedDeckCommentsOptions) {
  const here = loginPath(sharedDeckPath(shared.did, shared.rkey));
  column.innerHTML = `
    <div class="comments__header"><h2>Comments</h2><span class="comments__count" data-comments-count></span></div>
    <p class="comments__hint">${session ? '' : `<a href="${esc(here)}">Sign in</a> to comment. `}Comments are public records in each commenter's account. Each one says which slide or object it's on, and copies nothing else from it.</p>
    ${session && show ? '<button type="button" class="button shared-deck__comment" data-shared-comment title="Comment on this slide or something on it"><i class="fa-regular fa-comment" aria-hidden="true"></i> Comment</button>' : ''}
    <form class="comment-card comment-composer" data-comment-composer hidden>
      <label class="shared-deck__on"><span data-composer-slide></span> <select data-composer-on aria-label="What to comment on"></select></label>
      <p class="comments__hint">Or press something on the slide.</p>
      <textarea data-composer-text rows="3" maxlength="${MAX_COMMENT_LENGTH}" placeholder="Add a comment" aria-label="Comment"></textarea>
      <div class="comment-composer__actions">
        <button type="button" class="button" data-composer-cancel>Cancel</button>
        <button type="submit" class="button button--primary" data-composer-submit>Comment</button>
      </div>
    </form>
    <p class="comments__status" data-comments-status role="status" aria-live="polite"></p>
    <div class="comments__list" data-comments-list></div>`;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => column.querySelector<T>(selector)!;
  const button = column.querySelector<HTMLButtonElement>('[data-shared-comment]');
  const composer = $<HTMLFormElement>('[data-comment-composer]');
  const text = $<HTMLTextAreaElement>('[data-composer-text]');
  const what = $<HTMLSelectElement>('[data-composer-on]');
  const icons = wireCommentIcons(composer, text);
  let hidden = shared.hiddenComments ?? [];
  let draft: SlideAnchor | undefined;

  // --- Over the slide ---
  const layer = document.createElement('div');
  layer.className = 'deck-marks';
  const outline = document.createElement('div');
  outline.className = 'deck-mark__box';
  outline.hidden = true;
  layer.append(outline);
  const scale = () => show?.player.scale ?? 1;
  const onScreen = () => (show ? deck.slides[show.player.slide] : undefined);

  const comments = createDeckComments({
    box: column, did: shared.did, rkey: shared.rkey, session, isOwner: session?.did === shared.did, open: true,
    hidden: () => hidden,
    hide: async (uri) => {
      const store = new DocsStore(session!);
      const existing = await store.getShare(shared.rkey, 'deck');
      if (!existing) throw new Error('This presentation is no longer shared.');
      hidden = [...new Set([...hiddenCommentsOf(existing.hiddenComments), uri])];
      await store.putShare(shared.rkey, { ...existing, hiddenComments: hidden }, 'deck');
    },
    deck: () => deck, slide: () => onScreen()?.id, layer, scale,
    goTo: ({ index }) => {
      if (!show) return;
      const { player } = show;
      // With everything on it there, as the comment may be on what comes in last.
      if (player.slide !== index || player.step < player.steps) player.show(index, { at: Infinity, still: true });
    },
    onCount: (count) => { $('[data-comments-count]').textContent = count ? String(count) : ''; },
  });

  // Outlines what's under the pointer, or else what the comment will be on.
  const drawOutline = (over?: string) => {
    const now = onScreen();
    const id = over ?? (draft && now && draft.id === now.id ? draft.item : undefined);
    const item = now && draft && id ? commentable(deck, now).find((one) => one.id === id) : undefined;
    outline.hidden = !item;
    if (!item) return;
    const [{ x, y, w, h }, by] = [boundsOf(item), scale()];
    Object.assign(outline.style, { left: `${x * by}px`, top: `${y * by}px`, width: `${w * by}px`, height: `${h * by}px` });
  };
  const choose = (next: SlideAnchor) => {
    const index = deck.slides.findIndex(({ id }) => id === next.id);
    if (draft?.id !== next.id) {
      $('[data-composer-slide]').textContent = `Slide ${index + 1}`;
      what.replaceChildren(new Option('The whole slide', ''), ...commentable(deck, deck.slides[index]).map((item) => new Option(itemName(item), item.id)));
    }
    draft = next;
    what.value = next.item ?? '';
    drawOutline();
  };
  what.addEventListener('change', () => { if (draft) choose({ id: draft.id, ...(what.value ? { item: what.value } : {}) }); });

  if (show) {
    const { stage } = show.player;
    stage.parentElement!.append(layer);
    // It's as large as the slide is drawn, wherever that is in the page.
    const lay = () => {
      show.player.resize();
      const by = scale();
      Object.assign(layer.style, { left: stage.style.left, top: stage.style.top, width: `${deck.size.w * by}px`, height: `${deck.size.h * by}px` });
      comments.paint();
      drawOutline();
    };
    new ResizeObserver(lay).observe(stage.parentElement!);
    lay();
    const under = (event: MouseEvent) => { const now = onScreen(); const [x, y] = show.toUnits(event); return now && itemAt(commentable(deck, now), x, y, 10 / scale())?.id; };
    layer.addEventListener('pointermove', (event) => { if (draft) drawOutline(under(event)); });
    layer.addEventListener('pointerleave', () => drawOutline());
    // While one is being written, a press picks something instead of going on.
    for (const type of ['pointerdown', 'pointerup']) layer.addEventListener(type, (event) => event.stopPropagation());
    layer.addEventListener('click', (event) => {
      event.stopPropagation();
      const now = onScreen();
      if (!draft || !now) return;
      const item = under(event);
      choose({ id: now.id, ...(item ? { item } : {}) });
      text.focus();
    });
  }

  const open = () => {
    if (!session) { window.location.assign(here); return; }
    const now = onScreen();
    if (!now || !show) return;
    // It would go on to the next slide by itself otherwise.
    show.player.pause();
    if (!draft) choose({ id: now.id });
    layer.classList.add('is-picking');
    composer.hidden = false;
    text.focus();
    composer.scrollIntoView({ block: 'nearest' });
  };
  const close = () => {
    composer.hidden = true;
    text.value = '';
    icons.clear();
    draft = undefined;
    layer.classList.remove('is-picking');
    drawOutline();
    button?.focus({ preventScroll: true });
  };
  button?.addEventListener('click', open);
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.altKey && !event.shiftKey && event.code === 'KeyM') { event.preventDefault(); open(); }
  });
  $('[data-composer-cancel]').addEventListener('click', close);
  text.addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); composer.requestSubmit(); } });
  composer.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
  composer.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = $<HTMLButtonElement>('[data-composer-submit]');
    if (!session || !draft || submit.disabled) return;
    if (!shared.cid) { comments.setStatus('Could not post the comment. Reload the page and try again.'); return; }
    submit.disabled = true;
    comments.setStatus('Posting…');
    try {
      const comment = await postComment(session, { uri: deckShareUri(shared.did, shared.rkey), cid: shared.cid }, text.value, { slide: draft }, icons.find);
      comments.add(await withMyName(comment));
      close();
      comments.setStatus('');
    } catch (error) {
      comments.setStatus(`Could not post the comment: ${errorMessage(error)}`);
    } finally {
      submit.disabled = false;
    }
  });
  void comments.load();
  return { moved: () => { comments.changed(); drawOutline(); } };
}
