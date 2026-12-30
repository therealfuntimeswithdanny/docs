import type { OAuthSession } from '@atproto/oauth-client-browser';
import { deckShareUri } from '../../shared/deckShare.ts';
import { authorName, deleteComment, listComments, type DocComment } from '../comments.ts';
import { confirmDialog } from '../dialog.ts';
import { commentTextHtml } from '../commentIcons.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { hydrateIcons } from '../icons/kit.ts';
import { errorMessage } from '../store.ts';
import { relativeTime } from '../time.ts';
import { commentable, type CommentPlace, isWithheld, placeOf } from './commentPlaces.ts';
import { type Box, boundsOf, type Deck, itemName, slideTitle } from './model.ts';

// Comments on the slides of a presentation shared by link: the list of them and
// the marks on the slide, in the owner's editor and on the shared page
// (sharedComments.ts, where they're written). A comment is a record like one on
// a document (../comments.ts), and is found by the ids of its slide and object
// (commentPlaces.ts).

export const deckCommentsMarkup = `
  <aside class="doc-side doc-comments" data-doc-comments hidden aria-labelledby="doc-comments-title">
      <div class="doc-side__header"><h2 id="doc-comments-title">Comments</h2>
        <span>
          <button type="button" class="doc-bar__icon" data-comments-reload title="Reload comments" aria-label="Reload comments"><i class="fa-solid fa-rotate" aria-hidden="true"></i></button>
          <button type="button" class="doc-bar__icon" data-comments-close title="Close" aria-label="Close comments"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </span>
      </div>
      <p class="doc-side__hint">People with the link can comment on the shared page. Comments are public records in each commenter's account; removing one hides it from your presentation.</p>
      <p class="doc-side__hint" data-comments-status role="status" aria-live="polite"></p>
      <div class="comments__list" data-comments-list></div>
    </aside>`;

export type DeckCommentsOptions = {
  // Holds the list and the status line.
  box: HTMLElement;
  did: string;
  rkey: string;
  session?: OAuthSession;
  // Whoever shared it can remove anyone's.
  isOwner: boolean;
  // Whether this is the shared page, which has only what's in the public copy.
  open: boolean;
  hidden: () => string[];
  hide: (uri: string) => Promise<void>;
  deck: () => Deck;
  // The slide on screen, if there's one.
  slide: () => string | undefined;
  goTo: (place: CommentPlace) => void;
  // Over the slide, for the marks, and how large the slide is drawn.
  layer: HTMLElement;
  scale: () => number;
  // One of the marks was pressed.
  onMark?: () => void;
  onCount?: (count: number) => void;
};

export function createDeckComments({ box, did, rkey, session, isOwner, open, hidden, hide, deck, slide, goTo, layer, scale, onMark, onCount }: DeckCommentsOptions) {
  const list = box.querySelector<HTMLElement>('[data-comments-list]')!;
  const status = box.querySelector<HTMLElement>('[data-comments-status]')!;
  const setStatus = (text: string) => { status.textContent = text; };
  let comments: DocComment[] = [];
  let active: string[] = [];
  // Which load is the latest, so an earlier one that's slow changes nothing.
  let turn = 0;
  // Written here, so they stay listed until the index hears of them.
  const written = new Set<string>();
  const marks = document.createElement('div');
  layer.append(marks);

  const isOwn = (comment: DocComment) => session?.did === comment.did;
  const place = (comment: DocComment) => (comment.slide ? placeOf(deck(), comment.slide) : undefined);
  // Those to show. On the shared page that's without any about a slide that
  // was left out, except to whoever wrote it, who may want to delete it.
  const shown = () => comments.filter((comment) => !open || isOwn(comment) || !isWithheld(deck(), comment.slide));
  const on = (slideId: string) => shown().filter((comment) => comment.slide?.id === slideId);

  // --- Marks on the slide ---
  let painted = '';
  const paint = () => {
    const now = deck();
    const here = slide();
    const at = comments.length && here !== undefined ? now.slides.find(({ id }) => id === here) : undefined;
    const boxes = new Map<string, { box: Box; uris: string[]; title: string }>();
    if (at) {
      const items = new Map(commentable(now, at).map((item) => [item.id, item]));
      for (const { uri, slide: anchor } of on(at.id)) {
        const item = anchor!.item === undefined ? undefined : items.get(anchor!.item);
        const key = item?.id ?? '';
        const known = boxes.get(key);
        if (known) known.uris.push(uri);
        else boxes.set(key, { box: item ? boundsOf(item) : { x: 0, y: 0, ...now.size }, uris: [uri], title: item ? itemName(item) : 'the slide' });
      }
    }
    const by = scale();
    // Drawn again only when something changed, so that one being pressed stays.
    const next = JSON.stringify([by, now.size, active, [...boxes]]);
    if (next === painted) return;
    painted = next;
    const taken: Array<[number, number]> = [];
    marks.replaceChildren(...[...boxes].flatMap(([key, { box: b, uris, title }]) => {
      const lit = uris.some((uri) => active.includes(uri));
      // Beside the top right corner, but on the slide, and not over another.
      let x = Math.max(0, Math.min((b.x + b.w) * by, now.size.w * by - 26));
      const y = Math.max(0, Math.min(b.y * by - 26, now.size.h * by - 26));
      while (x > 0 && taken.some(([tx, ty]) => Math.abs(tx - x) < 26 && Math.abs(ty - y) < 26)) x = Math.max(0, x - 28);
      taken.push([x, y]);
      const mark = document.createElement('button');
      mark.type = 'button';
      mark.className = `deck-mark${lit ? ' is-active' : ''}`;
      mark.dataset.commentMark = key;
      Object.assign(mark.style, { left: `${x}px`, top: `${y}px` });
      mark.title = `${uris.length === 1 ? '1 comment' : `${uris.length} comments`} on ${title}`;
      mark.setAttribute('aria-label', mark.title);
      mark.innerHTML = `<i class="fa-solid fa-comment" aria-hidden="true"></i>${uris.length > 1 ? `<b>${uris.length}</b>` : ''}`;
      mark.addEventListener('click', () => { onMark?.(); focus(uris); });
      if (!lit || !key) return [mark];
      const outline = document.createElement('div');
      outline.className = 'deck-mark__box';
      Object.assign(outline.style, { left: `${b.x * by}px`, top: `${b.y * by}px`, width: `${b.w * by}px`, height: `${b.h * by}px` });
      return [outline, mark];
    }));
  };
  // A press on a mark isn't one on what's under it.
  for (const type of ['pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu']) marks.addEventListener(type, (event) => event.stopPropagation());

  const focus = (uris: string[], scroll = true) => {
    active = uris;
    list.querySelectorAll<HTMLElement>('.comment-card').forEach((card) => card.classList.toggle('is-active', uris.includes(card.dataset.commentId!)));
    if (scroll) list.querySelector('.comment-card.is-active')?.scrollIntoView({ block: 'nearest' });
    paint();
  };

  // --- The list ---
  // Where a comment is, in words.
  const whereOf = (comment: DocComment): { where: string; about: string; there: boolean } => {
    const now = place(comment);
    if (!now || (open && now.slide.hidden)) return { where: '', about: comment.slide ? (open ? 'A slide that isn’t shared any more. Only you see this here.' : 'A slide that was deleted') : '', there: false };
    const about = now.gone ? 'something that isn’t on it any more' : now.item ? itemName(now.item) : slideTitle(now.slide);
    return { where: `Slide ${now.index + 1}${now.slide.hidden ? ' (skipped, so people with the link don’t see this comment)' : ''}`, about, there: true };
  };
  let drawnAs = '';
  const render = () => {
    const order = (comment: DocComment) => { const now = place(comment); return now ? now.index : Infinity; };
    const sorted = shown().map((comment) => ({ comment, at: order(comment), ...whereOf(comment) }))
      .sort((a, b) => (a.at === b.at ? a.comment.createdAt.localeCompare(b.comment.createdAt) : a.at - b.at));
    const next = JSON.stringify(sorted);
    if (next === drawnAs) return;
    drawnAs = next;
    list.innerHTML = sorted.length ? '' : '<p class="comments__empty">No comments yet.</p>';
    for (const { comment, where, about, there } of sorted) {
      const own = isOwn(comment);
      const card = document.createElement('article');
      card.className = `comment-card${active.includes(comment.uri) ? ' is-active' : ''}`;
      card.dataset.commentId = comment.uri;
      const avatar = comment.author.avatar ? `<img src="${esc(comment.author.avatar)}" alt="">` : '<i class="fa-solid fa-circle-user" aria-hidden="true"></i>';
      const [title, icon] = own ? ['Delete your comment', 'fa-trash'] : ['Remove this comment from your presentation', 'fa-xmark'];
      const words = `${where ? `<strong>${esc(where)}</strong> ` : ''}${esc(about)}`;
      card.innerHTML = `
        <header class="comment-card__header">
          <span class="comment-card__avatar">${avatar}</span>
          <span class="comment-card__who"><strong>${esc(authorName(comment.author))}</strong><time datetime="${esc(comment.createdAt)}">${esc(relativeTime(comment.createdAt))}</time></span>
          ${own || isOwner ? `<button type="button" class="comment-card__action" data-comment-remove title="${title}" aria-label="${title}"><i class="fa-solid ${icon}" aria-hidden="true"></i></button>` : ''}
        </header>
        ${there ? `<button type="button" class="comment-card__quote comment-card__cell" data-comment-go title="Go to this slide">${words}</button>` : about ? `<p class="comment-card__quote">${words}</p>` : ''}
        <p class="comment-card__text">${commentTextHtml(comment)}</p>`;
      card.addEventListener('click', (event) => {
        if ((event.target as HTMLElement).closest('[data-comment-remove]')) return;
        const to = place(comment);
        if (to && there) goTo(to);
        focus([comment.uri]);
      });
      card.querySelector('[data-comment-remove]')?.addEventListener('click', () => void remove(comment, own));
      list.append(card);
    }
    void hydrateIcons(list);
    onCount?.(sorted.length);
  };
  const show = () => { render(); paint(); };

  const remove = async (comment: DocComment, own: boolean) => {
    const question = own ? 'Delete your comment? This deletes the record from your account.'
      : `Remove ${authorName(comment.author)}'s comment from your presentation? It stays in their account, but AT Deck won't show it.`;
    if (!await confirmDialog(question, { title: own ? 'Delete comment?' : 'Remove comment?', confirmLabel: own ? 'Delete' : 'Remove', danger: true })) return;
    setStatus(own ? 'Deleting…' : 'Removing…');
    try {
      if (own) await deleteComment(session!, comment.rkey); else await hide(comment.uri);
      turn += 1;
      comments = comments.filter(({ uri }) => uri !== comment.uri);
      show();
      setStatus(own ? 'Comment deleted.' : 'Comment removed.');
    } catch (error) {
      setStatus(`Could not ${own ? 'delete' : 'remove'} the comment: ${errorMessage(error)}`);
    }
  };

  return {
    async load() {
      turn += 1;
      const mine = turn;
      setStatus('Loading comments…');
      try {
        const loaded = await listComments(deckShareUri(did, rkey), hidden());
        if (mine !== turn) return;
        const listed = new Set(loaded.map(({ uri }) => uri));
        comments = [...loaded, ...comments.filter(({ uri }) => written.has(uri) && !listed.has(uri))];
        show();
        setStatus('');
      } catch (error) {
        if (mine !== turn) return;
        show();
        setStatus(`Comments couldn't be loaded: ${errorMessage(error)}`);
      }
    },
    add(comment: DocComment) { turn += 1; written.add(comment.uri); comments = [...comments, comment]; show(); focus([comment.uri]); },
    clear() { turn += 1; comments = []; active = []; setStatus(''); show(); },
    // The slides changed, or another one is on screen.
    changed: () => { if (comments.length) show(); },
    paint,
    setStatus,
    // How many are on a slide.
    count: (slideId: string) => (comments.length ? on(slideId).length : 0),
    has: (slideId: string, item: string) => comments.some((comment) => comment.slide?.id === slideId && comment.slide.item === item),
    // The cards for what's selected stand out.
    selected(slideId: string | undefined, items: string[]) {
      if (comments.length) focus(on(slideId ?? '').filter(({ slide: anchor }) => anchor?.item !== undefined && items.includes(anchor.item)).map(({ uri }) => uri));
    },
  };
}
