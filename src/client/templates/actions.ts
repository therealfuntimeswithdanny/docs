import { alertDialog, choiceDialog, confirmDialog, detailsDialog, type DetailsOptions, linkDialog, listingDialog, toast } from '../dialog.ts';
import { signedInForLatest, signInOutdated } from '../access.ts';
import { signInAgain } from '../auth.ts';
import { copyBlobsFrom } from '../blobs.ts';
import { createTid, errorMessage, PermissionError, type DocsStore } from '../store.ts';
import {
  DESCRIPTION_MAX, fileFromTemplate, newTemplateRecord, publicTemplateRecord, renamedTemplateRecord, sharedTemplatePath,
  TEMPLATE_KINDS, type TemplateKind, templateEditPath, templatePath, templateShareUri, TITLE_MAX, type SharedTemplate, type Template,
} from '../../shared/templates.ts';
import { type Listing, listingFrom, withListing } from '../../shared/listing.ts';
import { countUse } from '../market/api.ts';
import { rememberFill } from './fill.ts';
import { addPendingDelete, dropPendingDelete, type PendingDelete, stampOf } from './pendingDelete.ts';
import { TEMPLATE_FILES } from './view.ts';
import { onPage, type PageLife } from '../pageLife.ts';

// What can be done with a template, for the Templates rows, the template pages
// and the editors. See shared/templates.ts for the records.

type Rec = Record<string, unknown>;

const noun = (kind: TemplateKind) => TEMPLATE_KINDS[kind].noun;
const nouns = (kind: TemplateKind) => `${noun(kind)}s`;
const Nouns = (kind: TemplateKind) => nouns(kind).replace(/^./, (letter) => letter.toUpperCase());

export const templateLink = (kind: TemplateKind, did: string, rkey: string) => `${window.location.origin}${sharedTemplatePath(kind, did, rkey)}`;

// Unsaved edits to a template, kept by the editor in this browser.
export const templateBackupKey = (did: string, rkey: string) => `docs:template-backup:${did}:${rkey}`;
export const forgetBackup = (did: string, rkey: string) => {
  try { localStorage.removeItem(templateBackupKey(did, rkey)); } catch { /* best effort */ }
};

export const askTemplateDetails = (value: { title: string; description: string }, options: { title: string; message: string; confirmLabel: string; choices?: DetailsOptions['choices']; check?: DetailsOptions['check'] }) =>
  detailsDialog(options.message, value, { ...options, titleMax: TITLE_MAX, descriptionMax: DESCRIPTION_MAX });

// --- Signing in again ---
async function offerSignIn(store: DocsStore, message: string, title: string, save?: () => Promise<void>) {
  if (!await confirmDialog(message, { title, confirmLabel: 'Sign in again', cancelLabel: 'Not now' })) return;
  try {
    await save?.();
    await signInAgain(store.did);
  } catch (error) {
    await alertDialog(errorMessage(error), { title: 'Couldn\'t sign in again' });
  }
}

// Whether this sign-in can save and publish templates of this kind. If it's
// from before they existed, this says so and offers to fix it. `save` runs
// before leaving the page.
export async function canSaveTemplates(store: DocsStore, kind: TemplateKind, save?: () => Promise<void>): Promise<boolean> {
  if (!await signInOutdated(store, kind)) return true;
  await offerSignIn(store, `You signed in before ${noun(kind)} templates were added, so AT Drive isn't allowed to save them yet. Sign in again to approve that. You'll come right back here.`, 'Sign in again to save templates', save);
  return false;
}

// Says in a dialog why something didn't work. When that's a missing
// permission, it offers to sign in again.
export async function showFailure(store: DocsStore, error: unknown, title: string, save?: () => Promise<void>) {
  if (!(error instanceof PermissionError)) { await alertDialog(errorMessage(error), { title }); return; }
  await offerSignIn(store, signedInForLatest(store.did)
    // They've just done that, so it may not be enough.
    ? 'Your account\'s host says AT Drive isn\'t allowed to do this, even though you\'ve approved its latest permissions. Signing in again may fix it. If it doesn\'t, try again later.'
    : 'AT Drive isn\'t allowed to do this yet. Sign in again to approve its new permissions. You\'ll come right back here.', title, save);
}

// "Save as template" in an editor: asks for a name and description, then saves
// a private template. The file stays as it is. `save` saves the file if it
// needs to, and `body` returns what goes in the template. `history` is offered
// as a checkbox, and copies the file's versions once the template is saved.
export async function saveAsTemplate(store: DocsStore, kind: TemplateKind, { title, note = '', choices, history, save, body, setStatus, saved }: {
  title: string;
  // Added to the dialog's text.
  note?: string;
  choices?: DetailsOptions['choices'];
  history?: NonNullable<DetailsOptions['check']> & { copy: (template: string, progress: (done: number, total: number) => void) => Promise<{ copied: number; total: number }> };
  save: () => Promise<void>;
  body: (choice?: string) => Promise<Rec>;
  setStatus: (text: string) => void;
  // What the status line goes back to.
  saved: () => string;
}): Promise<void> {
  if (!await canSaveTemplates(store, kind, save)) return;
  const details = await askTemplateDetails({ title, description: '' }, {
    title: 'Save as template',
    message: `This makes a private template you can start new ${nouns(kind)} from. This ${noun(kind)} stays as it is, and later changes to it won't change the template. Text in [square brackets] becomes a blank to fill in.${note ? ` ${note}` : ''}`,
    confirmLabel: 'Save template',
    choices,
    check: history && { label: history.label, hint: history.hint },
  });
  if (!details) return;
  try {
    await save();
    const contents = await body(details.choice);
    setStatus('Saving template…');
    const rkey = createTid();
    await store.putTemplate(kind, rkey, newTemplateRecord(kind, { ...details, body: contents }, store.did, new Date().toISOString()));
    const copied = history && details.checked ? await copyHistory(history.copy, rkey, setStatus) : '';
    setStatus(saved());
    toast(`Saved as template${copied}`, { label: 'View template', href: templatePath(kind, rkey) });
  } catch (error) {
    setStatus('Template not saved');
    // Said in a dialog, not only the status line: the Templates row can't show
    // that one is missing (a sign-in without the permission still reads it).
    await showFailure(store, error, 'Your template wasn\'t saved', save);
  }
}

// Returns how it went, to add to "Saved as template". The template is already
// saved by now, so a problem here never says otherwise.
async function copyHistory(copy: (template: string, progress: (done: number, total: number) => void) => Promise<{ copied: number; total: number }>, rkey: string, setStatus: (text: string) => void): Promise<string> {
  // Closing the page now would leave some behind.
  const stay = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
  window.addEventListener('beforeunload', stay);
  setStatus('Copying version history…');
  try {
    const { copied, total } = await copy(rkey, (done, all) => setStatus(`Copying version history (${done} of ${all})…`));
    if (copied < total) return `, but only ${copied} of ${total} versions were copied`;
    return total ? `, with ${total} ${total === 1 ? 'version' : 'versions'}` : '. There were no versions to copy yet';
  } catch (error) {
    return `, but its version history couldn't be copied: ${errorMessage(error)}`;
  } finally {
    window.removeEventListener('beforeunload', stay);
  }
}

// Makes a new file from one of your own templates, or a starter, and returns
// its address. Its editor starts at the first blank.
export async function useTemplate(store: DocsStore, kind: TemplateKind, template: Pick<Template, 'title' | 'body'>): Promise<string> {
  const rkey = createTid();
  await TEMPLATE_FILES[kind].put(store, rkey, fileFromTemplate(kind, template, store.did, new Date().toISOString()));
  rememberFill(rkey);
  return TEMPLATE_FILES[kind].path(rkey);
}

// The same from someone's public template: its images are copied to you first.
export async function useSharedTemplate(store: DocsStore, kind: TemplateKind, shared: SharedTemplate): Promise<string> {
  const path = await useTemplate(store, kind, { title: shared.title, body: await copyBlobsFrom(shared.body, shared, store) });
  await countUse(store.oauthSession, templateShareUri(kind, shared.did, shared.rkey));
  return path;
}

// Saves someone's public template as your own private one. Returns its key.
export async function saveSharedTemplate(store: DocsStore, kind: TemplateKind, shared: SharedTemplate): Promise<string> {
  const rkey = createTid();
  await store.putTemplate(kind, rkey, newTemplateRecord(kind, {
    title: shared.title,
    description: shared.description,
    body: await copyBlobsFrom(shared.body, shared, store),
    source: templateShareUri(kind, shared.did, shared.rkey),
  }, store.did, new Date().toISOString()));
  await countUse(store.oauthSession, templateShareUri(kind, shared.did, shared.rkey));
  return rkey;
}

// A version of one of your templates as another template. Returns where to edit it.
export async function saveTemplateCopy(store: DocsStore, kind: TemplateKind, record: Rec): Promise<string> {
  const rkey = createTid();
  const now = new Date().toISOString();
  const details = { title: `Copy of ${String(record.title || 'Untitled template')}`, description: String(record.description ?? '') };
  await store.putTemplate(kind, rkey, { ...renamedTemplateRecord(kind, record, details, now), createdAt: now });
  return templateEditPath(kind, rkey);
}

const latest = async (store: DocsStore, kind: TemplateKind, rkey: string): Promise<Rec> => {
  const record = await store.getTemplate(kind, rkey);
  if (!record) throw new Error('That template no longer exists.');
  return record;
};

export async function renameTemplate(store: DocsStore, kind: TemplateKind, rkey: string, details: { title: string; description: string }): Promise<Rec> {
  const record = renamedTemplateRecord(kind, await latest(store, kind, rkey), details, new Date().toISOString());
  await store.putTemplate(kind, rkey, record);
  forgetBackup(store.did, rkey);
  return record;
}

const PUBLIC_PARTS: Record<TemplateKind, string> = {
  document: 'its name, description, text and images',
  sheet: 'its name, description, and everything in its cells on every sheet',
  form: 'its name, description, questions, images and settings',
  deck: 'its name, description, and everything on its slides. Speaker notes and skipped slides are left out',
};
// Says what becomes public, and asks how it's listed. Null if they'd rather not.
export const confirmPublish = (kind: TemplateKind, title: string) => listingDialog(
  `Anyone will be able to see this template and make ${nouns(kind)} from it: ${PUBLIC_PARTS[kind]}. `
  + 'It is saved as a public record on your account, so other apps and search engines can find it too.\n\n'
  + 'You can unpublish it later, but copies people have made will remain. Changes you make to the template stay private until you update the public one.',
  { listed: true, category: '', tags: [] },
  { title: `Publish “${title}”?`, confirmLabel: 'Publish as template' },
);

// Publishes a template, or brings its public copy up to date. Returns the
// private record and the public one, as saved. Without `listing` it stays listed
// as it was.
export async function publishTemplate(store: DocsStore, kind: TemplateKind, rkey: string, listing?: Listing): Promise<{ record: Rec; published: Rec }> {
  const [record, existing] = await Promise.all([latest(store, kind, rkey), store.getShare(rkey, TEMPLATE_KINDS[kind].share)]);
  const published = publicTemplateRecord(kind, record, store.did, new Date().toISOString(), existing, listing);
  await store.putShare(rkey, published, TEMPLATE_KINDS[kind].share);
  return { record, published };
}

// How a public one is listed. Only that changes: later edits to the private one
// stay private. Returns the public record if it did.
export async function changeListing(store: DocsStore, kind: TemplateKind, rkey: string): Promise<Rec | undefined> {
  const { share } = TEMPLATE_KINDS[kind];
  const before = await store.getShare(rkey, share);
  if (!before) throw new Error('This template isn\'t public any more.');
  const listing = await listingDialog('This is how people find your public template. Changes show in a moment.', listingFrom(before), { title: 'Marketplace listing' });
  if (!listing) return undefined;
  const published = withListing(before, listing);
  await store.putShare(rkey, published, share);
  return published;
}

export const showPublicLink = (kind: TemplateKind, did: string, rkey: string) =>
  linkDialog('Anyone with this link can see the template and use it.', templateLink(kind, did, rkey), { title: 'Your template is public' });

export const confirmUnpublish = (kind: TemplateKind, title: string) => confirmDialog(
  `Its public link will stop working. Your private template stays, and so do the ${nouns(kind)} and copies people have already made.`,
  { title: `Unpublish “${title}”?`, confirmLabel: 'Unpublish', danger: true },
);

// Asks before deleting a template, and what to do about its public copy if it
// has one. Resolves with false if they changed their mind. Otherwise it's on
// its way out, and the Templates row offers to undo that and finishes it (see
// pendingDelete.ts): with the entry for that, or true if it's already gone.
export async function deleteTemplate(store: DocsStore, kind: TemplateKind, rkey: string, title: string, beforeDelete?: () => Promise<void>): Promise<PendingDelete | boolean> {
  const { share } = TEMPLATE_KINDS[kind];
  const kept = `${Nouns(kind)} already made from it are kept. You can undo this for a few seconds.`;
  // If this can't be checked it throws, so a public copy is never forgotten.
  // Without permission to publish there can't be one.
  const published = await store.getShare(rkey, share).catch((error) => {
    if (error instanceof PermissionError) return undefined;
    throw error;
  });
  const heading = { title: `Delete “${title}”?` };
  let both = false;
  if (published) {
    const choice = await choiceDialog(
      `This template is also public. You can delete only your private template and leave the public link working, or delete both. ${kept}`,
      [{ value: 'private', label: 'Delete private only' }, { value: 'both', label: 'Delete both', danger: true }],
      heading,
    );
    if (!choice) return false;
    both = choice === 'both';
  } else if (!await confirmDialog(kept, { ...heading, confirmLabel: 'Delete', danger: true })) {
    return false;
  }
  await beforeDelete?.();
  const record = await store.getTemplate(kind, rkey);
  const entry: PendingDelete = { kind, rkey, title, stamp: stampOf(record), ...(both ? { published } : {}) };
  const undoable = Boolean(record) && addPendingDelete(store.did, entry);
  try {
    // The public copy goes first, so a failure never leaves it behind unnoticed.
    if (both) await store.deleteShare(rkey, share);
  } catch (error) {
    dropPendingDelete(store.did, entry);
    throw error;
  }
  if (undoable) return entry;
  await store.deleteTemplate(kind, rkey);
  forgetBackup(store.did, rkey);
  return true;
}

// To the list, after deleting a template from its own page. If it's undone and
// they come Back, the page starts again: this one has stopped saving.
export function leaveDeleted(home: string, life: PageLife) {
  onPage(window, 'pageshow', (event) => { if (event.persisted) window.location.reload(); });
  life.go(home);
}

