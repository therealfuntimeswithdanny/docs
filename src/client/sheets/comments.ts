import type { OAuthSession } from '@atproto/oauth-client-browser';
import type { CellAnchor } from '../../shared/cellAnchor.ts';
import { sheetShareUri } from '../../shared/sheetShare.ts';
import { authorName, deleteComment, listComments, type DocComment } from '../comments.ts';
import { confirmDialog } from '../dialog.ts';
import { commentTextHtml } from '../commentIcons.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { hydrateIcons } from '../icons/kit.ts';
import { errorMessage } from '../store.ts';
import { relativeTime } from '../time.ts';
import { findCells, type CellPlace } from './findCells.ts';
import type { CellMark } from './grid.ts';
import { addr, type Workbook } from './model.ts';

// Comments on the cells of a spreadsheet shared by link: the list of them and
// the marks on their cells, in the owner's editor and on the shared page
// (sharedComments.ts, where they're written). A comment is a record like one on
// a document (../comments.ts). Which cell it's on is worked out again whenever
// the cells change (findCells.ts).

export const sheetCommentsMarkup = `
    <aside class="doc-side doc-comments" data-doc-comments hidden aria-labelledby="doc-comments-title">
      <div class="doc-side__header"><h2 id="doc-comments-title">Comments</h2>
        <span>
          <button type="button" class="doc-bar__icon" data-comments-reload title="Reload comments" aria-label="Reload comments"><i class="fa-solid fa-rotate" aria-hidden="true"></i></button>
          <button type="button" class="doc-bar__icon" data-comments-close title="Close" aria-label="Close comments"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </span>
      </div>
      <p class="doc-side__hint">People with the link can comment on the shared page. Comments are public records in each commenter's account; removing one hides it from your spreadsheet.</p>
      <p class="doc-side__hint" data-comments-status role="status" aria-live="polite"></p>
      <div class="comments__list" data-comments-list></div>
    </aside>`;

const PLACE_MS = 150;

export type SheetCommentsOptions = {
  // Holds the list and the status line.
  box: HTMLElement;
  did: string;
  rkey: string;
  session?: OAuthSession;
  // Whoever shared it can remove anyone's.
  isOwner: boolean;
  hidden: () => string[];
  hide: (uri: string) => Promise<void>;
  workbook: () => Workbook;
  activeTab: () => number;
  // Draws the cells again, and goes to one.
  draw: () => void;
  goTo: (place: CellPlace) => void;
  onCount?: (count: number) => void;
};

export function createSheetComments({ box, did, rkey, session, isOwner, hidden, hide, workbook, activeTab, draw, goTo, onCount }: SheetCommentsOptions) {
  const list = box.querySelector<HTMLElement>('[data-comments-list]')!;
  const status = box.querySelector<HTMLElement>('[data-comments-status]')!;
  const setStatus = (text: string) => { status.textContent = text; };
  let comments: DocComment[] = [];
  let places = new Map<string, CellPlace>();
  // Which load is the latest, so an earlier one that's slow changes nothing.
  let turn = 0;
  let timer: number | undefined;
  // Written here, so they stay listed until the index hears of them.
  const written = new Set<string>();

  let drawnAs = '';
  const place = () => {
    const found = findCells(workbook(), comments.map((comment) => comment.cell));
    places = new Map(comments.flatMap((comment, i) => (found[i] ? [[comment.uri, found[i]] as const] : [])));
  };
  const at = (r1: number, c1: number, r2 = r1, c2 = c1) => {
    const tab = activeTab();
    return comments.filter(({ uri }) => {
      const p = places.get(uri);
      return p && p.tab === tab && p.row >= r1 && p.row <= r2 && p.col >= c1 && p.col <= c2;
    });
  };

  // The cards for the selected cells stand out.
  const focus = (uris: string[], scroll = true) => {
    list.querySelectorAll<HTMLElement>('.comment-card').forEach((card) => card.classList.toggle('is-active', uris.includes(card.dataset.commentId!)));
    if (scroll) list.querySelector('.comment-card.is-active')?.scrollIntoView({ block: 'nearest' });
  };

  const label = (cell: CellAnchor, now: CellPlace | undefined) => {
    const { tabs } = workbook();
    if (!now) return cell.cell;
    const address = addr(now.row, now.col);
    return tabs.length > 1 ? `${tabs[now.tab].name}, ${address}` : address;
  };
  const render = () => {
    const active = new Set([...list.querySelectorAll<HTMLElement>('.comment-card.is-active')].map((card) => card.dataset.commentId!));
    const order = (comment: DocComment) => { const p = places.get(comment.uri); return p ? [p.tab, p.row, p.col] : [Infinity, 0, 0]; };
    const sorted = [...comments].sort((a, b) => {
      const [x, y] = [order(a), order(b)];
      const i = x.findIndex((n, k) => n !== y[k]);
      return i < 0 ? a.createdAt.localeCompare(b.createdAt) : x[i] - y[i];
    });
    list.innerHTML = sorted.length ? '' : '<p class="comments__empty">No comments yet.</p>';
    for (const comment of sorted) {
      const now = places.get(comment.uri);
      const own = session?.did === comment.did;
      const { cell } = comment;
      const card = document.createElement('article');
      card.className = `comment-card${active.has(comment.uri) ? ' is-active' : ''}`;
      card.dataset.commentId = comment.uri;
      const avatar = comment.author.avatar ? `<img src="${esc(comment.author.avatar)}" alt="">` : '<i class="fa-solid fa-circle-user" aria-hidden="true"></i>';
      const [title, icon] = own ? ['Delete your comment', 'fa-trash'] : ['Remove this comment from your spreadsheet', 'fa-xmark'];
      const where = cell ? `<strong>${esc(label(cell, now))}</strong>${cell.shown ? ` ${esc(cell.shown)}` : ''}` : '';
      card.innerHTML = `
        <header class="comment-card__header">
          <span class="comment-card__avatar">${avatar}</span>
          <span class="comment-card__who"><strong>${esc(authorName(comment.author))}</strong><time datetime="${esc(comment.createdAt)}">${esc(relativeTime(comment.createdAt))}</time></span>
          ${own || isOwner ? `<button type="button" class="comment-card__action" data-comment-remove title="${title}" aria-label="${title}"><i class="fa-solid ${icon}" aria-hidden="true"></i></button>` : ''}
        </header>
        ${!cell ? '' : now ? `<button type="button" class="comment-card__quote comment-card__cell" data-comment-go title="Go to this cell">${where}</button>`
    : `<blockquote class="comment-card__quote is-orphaned" title="This cell has since changed or been deleted.">${where}</blockquote>`}
        <p class="comment-card__text">${commentTextHtml(comment)}</p>`;
      card.addEventListener('click', (event) => {
        if ((event.target as HTMLElement).closest('[data-comment-remove]')) return;
        const to = places.get(comment.uri);
        if (to) goTo(to);
        focus([comment.uri]);
      });
      card.querySelector('[data-comment-remove]')?.addEventListener('click', () => void remove(comment, own));
      list.append(card);
    }
    void hydrateIcons(list);
  };

  const show = () => { place(); render(); draw(); onCount?.(comments.length); };

  const remove = async (comment: DocComment, own: boolean) => {
    const question = own ? 'Delete your comment? This deletes the record from your account.'
      : `Remove ${authorName(comment.author)}'s comment from your spreadsheet? It stays in their account, but AT Drive: Sheets won't show it.`;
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
        const loaded = await listComments(sheetShareUri(did, rkey), hidden());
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
    clear() { turn += 1; comments = []; setStatus(''); show(); },
    // The cells changed.
    changed() {
      if (!comments.length || timer) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        const all = () => JSON.stringify([[...places], workbook().tabs.map(({ name }) => name)]);
        const before = drawnAs;
        place();
        drawnAs = all();
        if (before === drawnAs) return;
        render();
        draw();
      }, PLACE_MS);
    },
    setStatus,
    selected(row: number, col: number) { if (comments.length) focus(at(row, col).map(({ uri }) => uri)); },
    has: (row: number, col: number) => at(row, col).length > 0,
    // How a cell with comments shows, with whatever else is said about it.
    mark(r1: number, c1: number, r2: number, c2: number, other?: CellMark): CellMark | undefined {
      const count = comments.length ? at(r1, c1, r2, c2).length : 0;
      if (!count) return other;
      const title = count === 1 ? '1 comment' : `${count} comments`;
      return { css: other?.css ?? '', className: `has-comment ${other?.className ?? ''}`, title: other?.title ? `${other.title}. ${title}` : title };
    },
  };
}
