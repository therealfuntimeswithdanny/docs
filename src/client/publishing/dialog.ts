import { signInAgain } from '../auth.ts';
import { button, el, icon } from '../groups/ui.ts';
import { createTid, errorMessage, PermissionError, type DocsStore, RECORD_BYTE_BUDGET } from '../store.ts';
import {
  cleanPostTags, MAX_DESCRIPTION, type Post, postAddress, postFrom, postPath, postRecord, type Publication, publicationUri, sameAsPost,
} from '../../shared/publishing.ts';
import { shareDescription } from '../../shared/share.ts';
import { publishingNeedsSignIn } from './access.ts';
import { myPublications, newPublication } from './publications.ts';

// The Publish window of a document (File, Publish): puts it in a publication as
// a post, brings the post up to date, and takes it down. Unlike a shared copy,
// a post doesn't follow each save: it changes when its author says so.

export type PublishOptions = {
  store: DocsStore;
  rkey: string;
  currentDocument: () => Record<string, unknown>;
  // Saves the private document first.
  flush: () => Promise<void>;
  // Before a public record is written with this document.
  beforePublish?: (document: Record<string, unknown>) => Promise<void>;
};

const day = (iso: string) => (Number.isNaN(Date.parse(iso)) ? '' : new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' }));
const HOST_NOTES = {
  drive: '',
  leaflet: 'The post shows on its Leaflet site, usually within a minute. Edit it here rather than in Leaflet.',
  other: 'This publication belongs to another app or site. The post is added to your account, but that site may not show it.',
};

let opened = false;
export async function openPublish(options: PublishOptions): Promise<void> {
  if (opened) return;
  opened = true;
  try { await show(options); } finally { opened = false; }
}

async function show({ store, rkey, currentDocument, flush, beforePublish }: PublishOptions): Promise<void> {
  const id = `publish-${createTid()}`;
  const heading = el('h1', { id }, 'Publish this document');
  const lede = el('p', { class: 'publish__lede' });
  const where = el('select', { class: 'app-dialog__input', 'aria-label': 'Publication' }) as HTMLSelectElement;
  const add = button('New publication', () => void addPublication());
  const hostNote = el('p', { class: 'publish__note' });
  const summary = el('textarea', { class: 'app-dialog__input', rows: '2', maxlength: String(MAX_DESCRIPTION) }) as HTMLTextAreaElement;
  const tags = el('input', { class: 'app-dialog__input', type: 'text', autocomplete: 'off', maxlength: '400', placeholder: 'travel, photos' }) as HTMLInputElement;
  const fields = el('div', { class: 'publish__fields' },
    el('div', { class: 'app-dialog__field' }, el('span', {}, 'Publication'), el('div', { class: 'publish__where' }, where, add)), hostNote,
    el('label', { class: 'app-dialog__field' }, el('span', {}, 'Summary (optional)'), summary),
    el('label', { class: 'app-dialog__field' }, el('span', {}, 'Tags (optional, with commas between)'), tags));
  const warning = el('p', { class: 'publish__note' }, 'A post is a public record on your account. Anyone can read it, and apps can find and copy it. Later edits stay private until you update the post.');
  const status = el('p', { class: 'share-dialog__status', role: 'status', 'aria-live': 'polite' });
  const view = el('a', { class: 'button', target: '_blank', rel: 'noopener' }, icon('fa-arrow-up-right-from-square'), ' View post') as HTMLAnchorElement;
  const again = button('Sign in again', () => void signAgain());
  const remove = button('Unpublish', () => void unpublish());
  remove.classList.add('button--danger');
  const close = button('Close', () => dialog.close());
  const go = button('Publish', () => void publish());
  go.classList.add('button--primary');
  const dialog = el('dialog', { class: 'doc-dialog app-dialog publish', 'aria-labelledby': id },
    el('div', { class: 'doc-dialog__card' }, heading, lede, fields, warning, status, el('div', { class: 'doc-dialog__actions publish__actions' }, remove, again, view, close, go))) as HTMLDialogElement;

  let publications: Publication[] = [];
  let record: Record<string, unknown> | undefined;
  let post: Post | undefined;
  let ready = false, busy = false, outdated = false;

  const say = (text: string, isError = false) => { status.textContent = text; status.classList.toggle('is-error', isError); };
  const current = () => publications.find((one) => one.rkey === where.value);
  const address = (publication: Publication) => (publication.host === 'drive' ? postPath(store.did, publication.rkey, rkey) : postAddress(publication, post!.path));
  const render = () => {
    const publication = current();
    heading.textContent = post ? 'This document is published' : 'Publish this document';
    const changed = record && !sameAsPost(record, currentDocument());
    const when = post && day(post.updatedAt || post.publishedAt);
    lede.textContent = !ready ? 'Loading…' : post
      ? `${when ? `The post is from ${when}. ` : ''}${changed ? 'You\'ve changed the document since.' : 'It matches your document.'}`
      : publications.length ? 'It becomes a post that anyone can read.' : 'Posts go in a publication, such as a blog or a newsletter. Make one to start.';
    fields.hidden = !ready;
    where.hidden = !publications.length && !post;
    // Moving a post would break its links.
    where.disabled = busy || Boolean(post);
    add.hidden = Boolean(post);
    hostNote.textContent = publication ? HOST_NOTES[publication.host] : post ? 'Its publication was deleted or changed in another app.' : '';
    hostNote.hidden = !hostNote.textContent;
    warning.hidden = Boolean(post) || !ready;
    view.hidden = !post || !publication;
    if (post && publication) view.href = address(publication);
    remove.hidden = !post;
    again.hidden = !outdated;
    go.textContent = post ? 'Update post' : 'Publish';
    go.hidden = outdated;
    for (const control of [add, summary, tags, remove, again, close]) control.toggleAttribute('disabled', busy);
    for (const control of [add, remove]) control.toggleAttribute('disabled', busy || outdated);
    go.toggleAttribute('disabled', busy || !ready || (!post && !publication));
  };
  const listPublications = (picked?: string) => {
    where.replaceChildren(...publications.map((one) => el('option', { value: one.rkey }, one.host === 'drive' ? one.name : `${one.name} (${new URL(one.url).host})`)));
    if (picked) where.value = picked;
    else if (post) where.selectedIndex = -1;
  };

  // One thing at a time, with what went wrong said in the window.
  const work = async (doing: string, run: () => Promise<string>) => {
    if (busy) return;
    busy = true;
    say(doing);
    render();
    try { say(await run()); } catch (error) {
      outdated ||= error instanceof PermissionError;
      say(error instanceof PermissionError ? 'Publishing needs a permission you haven\'t given yet. Sign in again to approve it.' : errorMessage(error), true);
    } finally { busy = false; render(); }
  };
  const addPublication = () => work('', async () => {
    const made = await newPublication(store);
    if (!made) return '';
    publications.push(made);
    listPublications(made.rkey);
    return `“${made.name}” is ready.`;
  });
  const publish = () => work(post ? 'Updating the post…' : 'Publishing…', async () => {
    const updating = Boolean(post);
    const site = post?.site ?? publicationUri(store.did, current()!.rkey);
    await flush();
    const body = currentDocument();
    await beforePublish?.(body);
    // What another app added to it since this opened stays.
    const latest = updating ? await store.getPost(rkey) : undefined;
    const next = postRecord(rkey, body, { site, description: summary.value, tags: cleanPostTags(tags.value) }, new Date().toISOString(), latest);
    // The plain text is a second copy, for search. Without it a long post still fits.
    if (new TextEncoder().encode(JSON.stringify(next)).length > RECORD_BYTE_BUDGET) delete next.textContent;
    await store.putPost(rkey, next);
    record = next;
    post = postFrom(rkey, next);
    tags.value = post.tags.join(', ');
    return updating ? 'The post is up to date.' : 'Published.';
  });
  const unpublish = () => work('Taking the post down…', async () => {
    await store.deletePost(rkey);
    record = post = undefined;
    if (where.selectedIndex < 0 && publications.length) where.selectedIndex = 0;
    return 'The post is down. Copies others already made may remain.';
  });
  const signAgain = () => work('', async () => { await flush(); await signInAgain(store.did); return ''; });

  where.addEventListener('change', render);
  dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });
  const closed = new Promise<void>((resolve) => { dialog.addEventListener('close', () => { dialog.remove(); resolve(); }); });
  document.body.append(dialog);
  render();
  dialog.showModal();
  try {
    [publications, record, outdated] = await Promise.all([myPublications(store), store.getPost(rkey), publishingNeedsSignIn(store)]);
    post = record && postFrom(rkey, record);
    const automatic = shareDescription(currentDocument(), MAX_DESCRIPTION);
    summary.placeholder = automatic || 'The start of the post is used if you leave this empty.';
    // One that was filled in from the text isn't kept as if it had been typed.
    const before = record && shareDescription({ pages: post?.pages ?? [] }, MAX_DESCRIPTION);
    summary.value = post && post.description !== before ? post.description : '';
    tags.value = post?.tags.join(', ') ?? '';
    listPublications(post && publications.find((one) => publicationUri(store.did, one.rkey) === post!.site)?.rkey);
    ready = true;
    if (outdated) say('Publishing needs a permission you haven\'t given yet. Sign in again to approve it.');
  } catch (error) { say(`Couldn't load your publications: ${errorMessage(error)}`, true); }
  render();
  await closed;
}
