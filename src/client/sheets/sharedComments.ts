import type { OAuthSession } from '@atproto/oauth-client-browser';
import { hiddenCommentsOf } from '../../shared/share.ts';
import { sharedSheetPath, sheetShareUri, type SharedSheet } from '../../shared/sheetShare.ts';
import type { CellAnchor } from '../../shared/cellAnchor.ts';
import { wireCommentIcons } from '../commentIcons.ts';
import { MAX_COMMENT_LENGTH, postComment, withMyName } from '../comments.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { loginPath } from '../routes.ts';
import { DocsStore, errorMessage } from '../store.ts';
import { createSheetComments } from './comments.ts';
import { cellAnchorAt } from './findCells.ts';
import { displayOf } from './format.ts';
import { addr, type Workbook } from './model.ts';
import type { mountReadOnlyWorkbook } from './viewer.ts';

// Comments beside a shared spreadsheet, for anyone with the link when its owner
// allows them: select a cell, press Comment, write.

export type SharedSheetCommentsOptions = {
  shared: SharedSheet;
  workbook: Workbook;
  view: ReturnType<typeof mountReadOnlyWorkbook>;
  // Where they're listed, and the button beside what's in the selected cell.
  column: HTMLElement;
  button: HTMLElement;
  session?: OAuthSession;
};

export function mountSharedSheetComments({ shared, workbook, view, column, button, session }: SharedSheetCommentsOptions) {
  const { grid, engine } = view;
  const here = loginPath(sharedSheetPath(shared.did, shared.rkey));
  column.innerHTML = `
    <div class="comments__header"><h2>Comments</h2><span class="comments__count" data-comments-count></span></div>
    <p class="comments__hint">${session ? 'Select a cell, then press Comment.' : `<a href="${esc(here)}">Sign in</a> to comment.`} Comments are public records in each commenter's account. Each one keeps a copy of what's in its cell and in a few beside it.</p>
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
  const composer = $<HTMLFormElement>('[data-comment-composer]');
  const text = $<HTMLTextAreaElement>('[data-composer-text]');
  const icons = wireCommentIcons(composer, text);
  let hidden = shared.hiddenComments ?? [];
  let draft: CellAnchor | undefined;

  const comments = createSheetComments({
    box: column, did: shared.did, rkey: shared.rkey, session, isOwner: session?.did === shared.did,
    hidden: () => hidden,
    hide: async (uri) => {
      const store = new DocsStore(session!);
      const existing = await store.getShare(shared.rkey, 'sheet');
      if (!existing) throw new Error('This spreadsheet is no longer shared.');
      hidden = [...new Set([...hiddenCommentsOf(existing.hiddenComments), uri])];
      await store.putShare(shared.rkey, { ...existing, hiddenComments: hidden }, 'sheet');
    },
    workbook: () => workbook,
    activeTab: view.activeTab,
    draw: () => grid.render(),
    goTo: view.goTo,
    onCount: (count) => { $('[data-comments-count]').textContent = count ? String(count) : ''; },
  });

  const open = () => {
    if (!session) { window.location.assign(here); return; }
    const { row, col } = grid.active;
    const index = view.activeTab();
    const tab = workbook.tabs[index];
    draft = cellAnchorAt(tab, row, col, displayOf(engine.result(index, row, col), tab.cells[addr(row, col)]?.s).text);
    $('[data-composer-quote]').innerHTML = `<strong>${esc(draft.cell)}</strong>${draft.shown ? ` ${esc(draft.shown)}` : ''}`;
    composer.hidden = false;
    text.focus();
    composer.scrollIntoView({ block: 'nearest' });
  };
  const close = () => {
    composer.hidden = true;
    text.value = '';
    icons.clear();
    draft = undefined;
    grid.container.focus({ preventScroll: true });
  };
  button.hidden = false;
  button.querySelector('[data-comment-label]')!.textContent = session ? 'Comment' : 'Sign in to comment';
  button.addEventListener('click', open);
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.altKey && !event.shiftKey && event.code === 'KeyM') { event.preventDefault(); open(); }
  });
  $('[data-composer-cancel]').addEventListener('click', close);
  text.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); composer.requestSubmit(); }
    if (event.key === 'Escape') close();
  });
  composer.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = $<HTMLButtonElement>('[data-composer-submit]');
    if (!session || !draft || submit.disabled) return;
    if (!shared.cid) { comments.setStatus('Could not post the comment. Reload the page and try again.'); return; }
    submit.disabled = true;
    comments.setStatus('Posting…');
    try {
      const comment = await postComment(session, { uri: sheetShareUri(shared.did, shared.rkey), cid: shared.cid }, text.value, { cell: draft }, icons.find);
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
  return comments;
}
