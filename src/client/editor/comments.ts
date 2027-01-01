import { confirmDialog } from '../dialog.ts';
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { findAnchor } from '../../shared/anchors.ts';
import { shareUri } from '../../shared/share.ts';
import { authorName, deleteComment, listComments, type DocComment } from '../comments.ts';
import { commentTextHtml } from '../commentIcons.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { hydrateIcons } from '../icons/kit.ts';
import { errorMessage, type DocsStore } from '../store.ts';

// Comments in the editor, for the owner: the text people commented on is
// highlighted, and the Comments panel lists them with Remove. Comments come
// from the shared page (see src/client/sharedComments.ts); highlights follow
// edits until the list is reloaded.

export const commentsKey = new PluginKey<DecorationSet>('comments');

export const commentsPlugin = () => new Plugin<DecorationSet>({
  key: commentsKey,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, set) {
      const next = tr.getMeta(commentsKey) as DecorationSet | undefined;
      return next || set.map(tr.mapping, tr.doc);
    },
  },
  props: { decorations: (state) => commentsKey.getState(state) },
});

// The document's text in reading order (as the shared page's textContent
// reads it), with where each text node starts.
function docText(doc: PMNode) {
  let text = '';
  const segments: Array<{ offset: number; pos: number; length: number }> = [];
  doc.descendants((node, pos) => {
    if (node.isText && node.text) {
      segments.push({ offset: text.length, pos, length: node.text.length });
      text += node.text;
    }
    return true;
  });
  const toPos = (offset: number, end = false) => {
    for (const segment of segments) {
      const inside = end ? offset > segment.offset && offset <= segment.offset + segment.length
        : offset >= segment.offset && offset < segment.offset + segment.length;
      if (inside) return segment.pos + (offset - segment.offset);
    }
    return undefined;
  };
  return { text, toPos };
}

export function placeComments(state: EditorState, comments: DocComment[]) {
  const { text, toPos } = docText(state.doc);
  const ranges = new Map<string, { from: number; to: number }>();
  const decorations: Decoration[] = [];
  for (const comment of comments) {
    if (!comment.anchor) continue;
    const start = findAnchor(text, comment.anchor);
    if (start < 0) continue;
    const from = toPos(start);
    const to = toPos(start + comment.anchor.quote.length, true);
    if (from === undefined || to === undefined || to <= from) continue;
    ranges.set(comment.uri, { from, to });
    decorations.push(Decoration.inline(from, to, { class: 'comment-anchor', 'data-comment-id': comment.uri }));
  }
  return { set: DecorationSet.create(state.doc, decorations), ranges };
}

export const commentsPanelMarkup = `
  <aside class="doc-side doc-comments" data-doc-comments hidden aria-labelledby="doc-comments-title">
    <div class="doc-side__header"><h2 id="doc-comments-title">Comments</h2>
      <span>
        <button type="button" class="doc-bar__icon" data-comments-reload title="Reload comments" aria-label="Reload comments"><i class="fa-solid fa-rotate" aria-hidden="true"></i></button>
        <button type="button" class="doc-bar__icon" data-comments-close title="Close" aria-label="Close comments"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
      </span>
    </div>
    <p class="doc-side__hint">People with the link can comment on the shared page. Comments are public records in each commenter's account; removing one hides it from your document.</p>
    <p class="doc-side__hint" data-comments-status role="status" aria-live="polite"></p>
    <div class="comments__list" data-comments-list></div>
  </aside>`;

export type CommentsPanelOptions = {
  store: DocsStore;
  rkey: string;
  page: HTMLElement;
  view: () => EditorView;
  hidden: () => string[];
  hide: (uri: string) => Promise<void>;
  onCount: (count: number) => void;
};

export function createCommentsPanel({ store, rkey, page, view, hidden, hide, onCount }: CommentsPanelOptions) {
  const panel = page.querySelector<HTMLElement>('[data-doc-comments]')!;
  const list = panel.querySelector<HTMLElement>('[data-comments-list]')!;
  const status = panel.querySelector<HTMLElement>('[data-comments-status]')!;
  let comments: DocComment[] = [];
  let ranges = new Map<string, { from: number; to: number }>();

  const place = () => {
    const placed = placeComments(view().state, comments);
    ranges = placed.ranges;
    view().dispatch(view().state.tr.setMeta(commentsKey, placed.set).setMeta('addToHistory', false));
  };

  const render = () => {
    list.innerHTML = comments.length ? '' : '<p class="comments__empty">No comments yet.</p>';
    const ordered = [...comments].sort((a, b) => (ranges.get(a.uri)?.from ?? Infinity) - (ranges.get(b.uri)?.from ?? Infinity));
    for (const comment of ordered) {
      const card = document.createElement('article');
      card.className = 'comment-card';
      card.dataset.commentId = comment.uri;
      const placed = ranges.has(comment.uri);
      const avatar = comment.author.avatar ? `<img src="${esc(comment.author.avatar)}" alt="">` : '<i class="fa-solid fa-circle-user" aria-hidden="true"></i>';
      const own = comment.did === store.did;
      card.innerHTML = `
        <header class="comment-card__header">
          <span class="comment-card__avatar">${avatar}</span>
          <span class="comment-card__who"><strong>${esc(authorName(comment.author))}</strong><time>${esc(new Date(comment.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))}</time></span>
          <button type="button" class="comment-card__action" data-comment-remove title="${own ? 'Delete your comment' : 'Remove this comment'}" aria-label="Remove comment"><i class="fa-solid ${own ? 'fa-trash' : 'fa-xmark'}" aria-hidden="true"></i></button>
        </header>
        ${comment.anchor ? `<blockquote class="comment-card__quote${placed ? '' : ' is-orphaned'}"${placed ? '' : ' title="This text has since changed or been removed."'}>${esc(comment.anchor.quote)}</blockquote>` : ''}
        <p class="comment-card__text">${commentTextHtml(comment)}</p>`;
      card.addEventListener('click', (event) => {
        if ((event.target as HTMLElement).closest('button')) return;
        const range = ranges.get(comment.uri);
        if (!range) return;
        const editor = view();
        editor.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, range.from, range.to)).scrollIntoView());
        editor.focus();
      });
      card.querySelector('[data-comment-remove]')!.addEventListener('click', () => void remove(comment, own));
      list.append(card);
    }
    void hydrateIcons(list);
  };

  const remove = async (comment: DocComment, own: boolean) => {
    const question = own ? 'Delete your comment?' : `Remove ${authorName(comment.author)}'s comment? It stays in their account, but AT Drive: Docs won't show it.`;
    if (!await confirmDialog(question, { title: own ? 'Delete comment?' : 'Remove comment?', confirmLabel: own ? 'Delete' : 'Remove', danger: true })) return;
    status.textContent = 'Removing…';
    try {
      if (own && store.oauthSession) await deleteComment(store.oauthSession, comment.rkey);
      else await hide(comment.uri);
      comments = comments.filter((item) => item.uri !== comment.uri);
      place();
      render();
      onCount(comments.length);
      status.textContent = '';
    } catch (error) {
      status.textContent = `Could not remove the comment: ${errorMessage(error)}`;
    }
  };

  const load = async () => {
    status.textContent = 'Loading comments…';
    try {
      comments = await listComments(shareUri(store.did, rkey), hidden());
      place();
      render();
      onCount(comments.length);
      status.textContent = '';
    } catch (error) {
      status.textContent = `Comments couldn't be loaded: ${errorMessage(error)}`;
    }
  };

  // Clicking highlighted text in the editor opens its comment.
  view().dom.addEventListener('click', (event) => {
    const mark = (event.target as HTMLElement).closest<HTMLElement>('.comment-anchor');
    const id = mark?.dataset.commentId;
    if (!id) return;
    open(true);
    panel.querySelectorAll('.comment-card.is-active').forEach((card) => card.classList.remove('is-active'));
    const card = panel.querySelector<HTMLElement>(`[data-comment-id="${CSS.escape(id)}"]`);
    card?.classList.add('is-active');
    card?.scrollIntoView({ block: 'nearest' });
  });

  const open = (show: boolean) => {
    panel.hidden = !show;
    page.querySelector('[data-action="comments"]')?.setAttribute('aria-pressed', String(show));
  };
  panel.querySelector('[data-comments-close]')!.addEventListener('click', () => open(false));
  panel.querySelector('[data-comments-reload]')!.addEventListener('click', () => void load());

  return {
    load,
    open,
    get isOpen() { return !panel.hidden; },
    clear() {
      comments = [];
      ranges = new Map();
      view().dispatch(view().state.tr.setMeta(commentsKey, DecorationSet.empty).setMeta('addToHistory', false));
      render();
      onCount(0);
      open(false);
    },
  };
}
