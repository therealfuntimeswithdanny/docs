import { confirmDialog } from './dialog.ts';
import { cdnAvatar } from '../shared/cdn.ts';
import type { OAuthSession } from '@atproto/oauth-client-browser';
import { anchorAt, findAnchor, type TextAnchor } from '../shared/anchors.ts';
import { hiddenCommentsOf, shareUri, sharedPath, type SharedDocument } from '../shared/share.ts';
import {
  authorName, deleteComment, listComments, MAX_COMMENT_LENGTH, postComment, type DocComment,
} from './comments.ts';
import { draftEscapeHtml as esc } from './html.ts';
import { loginPath } from './routes.ts';
import { DocsStore, errorMessage } from './store.ts';

// Comments beside a shared document, like Google Docs: select text, click
// Comment, write. Comments are highlighted in the text and listed in the
// margin in reading order. Commenters can delete their own; the owner can
// remove anyone's (hidden for everyone, via the share record).

export type SharedCommentsOptions = {
  shared: SharedDocument;
  article: HTMLElement;
  column: HTMLElement;
  session?: OAuthSession;
  isOwner: boolean;
};

const relativeTime = (iso: string) => {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '';
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`;
  return new Date(time).toLocaleDateString(undefined, { dateStyle: 'medium' });
};

// Offsets in an element's textContent ↔ DOM ranges.
function textOffset(root: HTMLElement, node: Node, offset: number) {
  const range = document.createRange();
  range.setStart(root, 0);
  range.setEnd(node, offset);
  return range.toString().length;
}

function highlight(root: HTMLElement, start: number, end: number, id: string): HTMLElement[] {
  const marks: HTMLElement[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  let position = 0;
  for (const node of nodes) {
    const length = node.data.length;
    const from = Math.max(start, position);
    const to = Math.min(end, position + length);
    if (from < to) {
      let target = node;
      if (from > position) target = target.splitText(from - position);
      if (to < position + length) target.splitText(to - from);
      const mark = document.createElement('mark');
      mark.className = 'comment-anchor';
      mark.dataset.commentId = id;
      target.replaceWith(mark);
      mark.append(target);
      marks.push(mark);
    }
    position += length;
    if (position >= end) break;
  }
  return marks;
}

function unhighlight(root: HTMLElement) {
  root.querySelectorAll('mark.comment-anchor').forEach((mark) => mark.replaceWith(...mark.childNodes));
  root.normalize();
}

export function mountSharedComments({ shared, article, column, session, isOwner }: SharedCommentsOptions) {
  let comments: DocComment[] = [];
  let hidden = hiddenCommentsOf(shared.hiddenComments);
  let draft: TextAnchor | undefined;
  const here = sharedPath(shared.did, shared.rkey);

  column.innerHTML = `
    <div class="comments__header">
      <h2>Comments</h2>
      <span class="comments__count" data-comments-count></span>
    </div>
    <p class="comments__hint">${session
      ? 'Select text in the document to comment on it.'
      : `<a href="${esc(loginPath(here))}">Sign in</a> to comment.`} Comments are public records in each commenter's account.</p>
    <form class="comment-card comment-composer" data-comment-composer hidden>
      <blockquote class="comment-card__quote" data-composer-quote></blockquote>
      <textarea data-composer-text rows="3" maxlength="${MAX_COMMENT_LENGTH}" placeholder="Add a comment" aria-label="Comment"></textarea>
      <div class="comment-composer__actions">
        <button type="button" class="button" data-composer-cancel>Cancel</button>
        <button type="submit" class="button button--primary" data-composer-submit>Comment</button>
      </div>
    </form>
    <p class="comments__status" data-comments-status role="status" aria-live="polite"></p>
    <div class="comments__list" data-comments-list></div>`;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => column.querySelector<T>(selector)!;
  const list = $('[data-comments-list]');
  const composer = $<HTMLFormElement>('[data-comment-composer]');
  const composerText = $<HTMLTextAreaElement>('[data-composer-text]');
  const statusEl = $('[data-comments-status]');
  const setStatus = (text: string) => { statusEl.textContent = text; };

  // The floating "Comment" button by a selection.
  const addButton = document.createElement(session ? 'button' : 'a');
  addButton.className = 'comment-add';
  addButton.hidden = true;
  addButton.innerHTML = `<i class="fa-regular fa-comment" aria-hidden="true"></i> ${session ? 'Comment' : 'Sign in to comment'}`;
  if (addButton instanceof HTMLAnchorElement) addButton.href = loginPath(here);
  else addButton.type = 'button';
  document.body.append(addButton);

  const focusComment = (id: string) => {
    column.querySelectorAll('.comment-card.is-active').forEach((card) => card.classList.remove('is-active'));
    article.querySelectorAll('mark.is-active').forEach((mark) => mark.classList.remove('is-active'));
    const card = column.querySelector<HTMLElement>(`[data-comment-id="${CSS.escape(id)}"]`);
    card?.classList.add('is-active');
    card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    article.querySelectorAll(`mark[data-comment-id="${CSS.escape(id)}"]`).forEach((mark) => mark.classList.add('is-active'));
  };

  const render = () => {
    unhighlight(article);
    const text = article.textContent || '';
    const placed = comments.map((comment) => {
      const start = comment.anchor ? findAnchor(text, comment.anchor) : -1;
      return { comment, start };
    });
    // Highlight from the end, so earlier offsets stay valid.
    for (const { comment, start } of [...placed].sort((a, b) => b.start - a.start)) {
      if (start >= 0 && comment.anchor) highlight(article, start, start + comment.anchor.quote.length, comment.uri);
    }
    placed.sort((a, b) => (a.start < 0 ? 1 : 0) - (b.start < 0 ? 1 : 0) || a.start - b.start || a.comment.createdAt.localeCompare(b.comment.createdAt));
    $('[data-comments-count]').textContent = comments.length ? String(comments.length) : '';
    list.innerHTML = placed.length ? '' : '<p class="comments__empty">No comments yet.</p>';
    for (const { comment, start } of placed) {
      const card = document.createElement('article');
      card.className = 'comment-card';
      card.dataset.commentId = comment.uri;
      const own = session?.did === comment.did;
      const avatar = comment.author.avatar ? `<img src="${esc(comment.author.avatar)}" alt="">` : '<i class="fa-solid fa-circle-user" aria-hidden="true"></i>';
      card.innerHTML = `
        <header class="comment-card__header">
          <span class="comment-card__avatar">${avatar}</span>
          <span class="comment-card__who"><strong>${esc(authorName(comment.author))}</strong><time datetime="${esc(comment.createdAt)}">${esc(relativeTime(comment.createdAt))}</time></span>
          ${own ? '<button type="button" class="comment-card__action" data-comment-delete title="Delete your comment" aria-label="Delete your comment"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>'
            : isOwner ? '<button type="button" class="comment-card__action" data-comment-hide title="Remove this comment from your document" aria-label="Remove comment"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>' : ''}
        </header>
        ${comment.anchor ? `<blockquote class="comment-card__quote${start < 0 ? ' is-orphaned' : ''}"${start < 0 ? ' title="This text has since changed or been removed."' : ''}>${esc(comment.anchor.quote)}</blockquote>` : ''}
        <p class="comment-card__text">${esc(comment.text)}</p>`;
      card.addEventListener('click', (event) => {
        if ((event.target as HTMLElement).closest('button')) return;
        focusComment(comment.uri);
        article.querySelector(`mark[data-comment-id="${CSS.escape(comment.uri)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
      card.querySelector('[data-comment-delete]')?.addEventListener('click', () => void remove(comment, 'delete'));
      card.querySelector('[data-comment-hide]')?.addEventListener('click', () => void remove(comment, 'hide'));
      list.append(card);
    }
  };

  const remove = async (comment: DocComment, how: 'delete' | 'hide') => {
    const question = how === 'delete'
      ? 'Delete your comment? This deletes the record from your account.'
      : `Remove ${authorName(comment.author)}'s comment from your document? It stays in their account, but AT Drive: Docs won't show it.`;
    if (!await confirmDialog(question, { title: how === 'delete' ? 'Delete comment?' : 'Remove comment?', confirmLabel: how === 'delete' ? 'Delete' : 'Remove', danger: true }) || !session) return;
    setStatus(how === 'delete' ? 'Deleting…' : 'Removing…');
    try {
      if (how === 'delete') {
        await deleteComment(session, comment.rkey);
      } else {
        const store = new DocsStore(session);
        const existing = await store.getShare(shared.rkey);
        if (!existing) throw new Error('This document is no longer shared.');
        hidden = [...new Set([...hiddenCommentsOf(existing.hiddenComments), comment.uri])];
        await store.putShare(shared.rkey, { ...existing, hiddenComments: hidden });
      }
      comments = comments.filter((item) => item.uri !== comment.uri);
      render();
      setStatus(how === 'delete' ? 'Comment deleted.' : 'Comment removed.');
    } catch (error) {
      setStatus(`Could not ${how === 'delete' ? 'delete' : 'remove'} the comment: ${errorMessage(error)}`);
    }
  };

  // Selection → the Comment button.
  const currentSelection = (): { anchor: TextAnchor; rect: DOMRect } | undefined => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return undefined;
    const range = selection.getRangeAt(0);
    if (!article.contains(range.commonAncestorContainer)) return undefined;
    const start = textOffset(article, range.startContainer, range.startOffset);
    const end = textOffset(article, range.endContainer, range.endOffset);
    const anchor = anchorAt(article.textContent || '', start, end);
    return anchor ? { anchor, rect: range.getBoundingClientRect() } : undefined;
  };
  const placeButton = () => {
    const found = currentSelection();
    if (!found) { addButton.hidden = true; return; }
    const articleRect = article.getBoundingClientRect();
    addButton.hidden = false;
    // Touch screens show their own copy/paste bar above a selection, so the
    // button goes below it there.
    const touch = window.matchMedia('(pointer: coarse)').matches;
    addButton.classList.toggle('is-below', touch);
    addButton.style.top = `${window.scrollY + (touch ? found.rect.bottom + 12 : found.rect.top - 4)}px`;
    addButton.style.left = `${Math.min(window.scrollX + articleRect.right - addButton.offsetWidth / 2, window.innerWidth - addButton.offsetWidth - 8)}px`;
  };
  document.addEventListener('selectionchange', () => window.requestAnimationFrame(placeButton));
  addButton.addEventListener('mousedown', (event) => event.preventDefault());
  addButton.addEventListener('click', (event) => {
    if (!session) return; // the link signs in
    event.preventDefault();
    const found = currentSelection();
    if (!found) return;
    draft = found.anchor;
    $('[data-composer-quote]').textContent = draft.quote;
    composer.hidden = false;
    addButton.hidden = true;
    composerText.focus();
    composer.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });

  const closeComposer = () => { composer.hidden = true; composerText.value = ''; draft = undefined; };
  $('[data-composer-cancel]').addEventListener('click', closeComposer);
  composerText.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); composer.requestSubmit(); }
    if (event.key === 'Escape') closeComposer();
  });
  composer.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!session || !shared.cid) return;
    const submit = $<HTMLButtonElement>('[data-composer-submit]');
    submit.disabled = true;
    setStatus('Posting…');
    try {
      const comment = await postComment(session, { uri: shareUri(shared.did, shared.rkey), cid: shared.cid }, composerText.value, draft);
      const [me] = await listAuthor(comment);
      comments.push(me);
      closeComposer();
      render();
      focusComment(comment.uri);
      setStatus('');
    } catch (error) {
      setStatus(`Could not post the comment: ${errorMessage(error)}`);
    } finally {
      submit.disabled = false;
    }
  });

  // Clicking highlighted text opens its comment.
  article.addEventListener('click', (event) => {
    const mark = (event.target as HTMLElement).closest<HTMLElement>('mark.comment-anchor');
    if (mark?.dataset.commentId) focusComment(mark.dataset.commentId);
  });

  setStatus('Loading comments…');
  listComments(shared.did, shared.rkey, hidden).then(
    (loaded) => { comments = loaded; render(); setStatus(''); },
    (error) => { render(); setStatus(`Comments couldn't be loaded: ${errorMessage(error)}`); },
  );
}

// The signed-in commenter's own name and avatar for a comment just posted.
async function listAuthor(comment: DocComment): Promise<DocComment[]> {
  try {
    const response = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(comment.did)}`);
    if (!response.ok) return [comment];
    const profile = await response.json() as { handle?: string; displayName?: string; avatar?: string };
    return [{ ...comment, author: { did: comment.did, handle: profile.handle, displayName: profile.displayName?.trim() || undefined, avatar: cdnAvatar(profile.avatar) } }];
  } catch { return [comment]; }
}
