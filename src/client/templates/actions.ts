import { alertDialog, choiceDialog, confirmDialog, detailsDialog, type DetailsOptions, linkDialog, toast } from '../dialog.ts';
import { signedInForLatest, signInOutdated } from '../access.ts';
import { signInAgain } from '../auth.ts';
import { copyBlobsFrom } from '../blobs.ts';
import { createTid, errorMessage, PermissionError, type DocsStore } from '../store.ts';
import {
  DESCRIPTION_MAX, fileFromTemplate, newTemplateRecord, publicTemplateRecord, renamedTemplateRecord, sharedTemplatePath,
  TEMPLATE_KINDS, type TemplateKind, templatePath, templateShareUri, TITLE_MAX, type SharedTemplate, type Template,
} from '../../shared/templates.ts';
import { TEMPLATE_FILES } from './view.ts';

// What can be done with a template, for the Templates rows, the template pages
// and the editors. See shared/templates.ts for the records.

type Rec = Record<string, unknown>;

const noun = (kind: TemplateKind) => TEMPLATE_KINDS[kind].noun;
const nouns = (kind: TemplateKind) => `${noun(kind)}s`;
const Nouns = (kind: TemplateKind) => nouns(kind).replace(/^./, (letter) => letter.toUpperCase());

export const templateLink = (kind: TemplateKind, did: string, rkey: string) => `${window.location.origin}${sharedTemplatePath(kind, did, rkey)}`;

// Unsaved edits to a template, kept by the editor in this browser.
export const templateBackupKey = (did: string, rkey: string) => `docs:template-backup:${did}:${rkey}`;
const forgetBackup = (did: string, rkey: string) => {
  try { localStorage.removeItem(templateBackupKey(did, rkey)); } catch { /* best effort */ }
};

export const askTemplateDetails = (value: { title: string; description: string }, options: { title: string; message: string; confirmLabel: string; choices?: DetailsOptions['choices'] }) =>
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
    ? 'Your PDS says AT Drive isn\'t allowed to do this, even though you\'ve approved its latest permissions. Signing in again may fix it. If it doesn\'t, try again later.'
    : 'AT Drive isn\'t allowed to do this yet. Sign in again to approve its new permissions. You\'ll come right back here.', title, save);
}

// "Save as template" in an editor: asks for a name and description, then saves
// a private template. The file stays as it is. `save` saves the file if it
// needs to, and `body` returns what goes in the template.
export async function saveAsTemplate(store: DocsStore, kind: TemplateKind, { title, note = '', choices, save, body, setStatus, saved }: {
  title: string;
  // Added to the dialog's text.
  note?: string;
  choices?: DetailsOptions['choices'];
  save: () => Promise<void>;
  body: (choice?: string) => Promise<Rec>;
  setStatus: (text: string) => void;
  // What the status line goes back to.
  saved: () => string;
}): Promise<void> {
  if (!await canSaveTemplates(store, kind, save)) return;
  const details = await askTemplateDetails({ title, description: '' }, {
    title: 'Save as template',
    message: `This makes a private template you can start new ${nouns(kind)} from. This ${noun(kind)} stays as it is, and later changes to it won't change the template.${note ? ` ${note}` : ''}`,
    confirmLabel: 'Save template',
    choices,
  });
  if (!details) return;
  try {
    await save();
    const contents = await body(details.choice);
    setStatus('Saving template…');
    const rkey = createTid();
    await store.putTemplate(kind, rkey, newTemplateRecord(kind, { ...details, body: contents }, store.did, new Date().toISOString()));
    setStatus(saved());
    toast('Saved as template', { label: 'View template', href: templatePath(kind, rkey) });
  } catch (error) {
    setStatus('Template not saved');
    // Said in a dialog, not only the status line: the Templates row can't show
    // that one is missing (a sign-in without the permission still reads it).
    await showFailure(store, error, 'Your template wasn\'t saved', save);
  }
}

// Makes a new file from one of your own templates, or a starter, and returns
// its address.
export async function useTemplate(store: DocsStore, kind: TemplateKind, template: Pick<Template, 'title' | 'body'>): Promise<string> {
  const rkey = createTid();
  await TEMPLATE_FILES[kind].put(store, rkey, fileFromTemplate(kind, template, store.did, new Date().toISOString()));
  return TEMPLATE_FILES[kind].path(rkey);
}

// The same from someone's public template: its images are copied to you first.
export const useSharedTemplate = async (store: DocsStore, kind: TemplateKind, shared: SharedTemplate) =>
  useTemplate(store, kind, { title: shared.title, body: await copyBlobsFrom(shared.body, shared, store) });

// Saves someone's public template as your own private one. Returns its key.
export async function saveSharedTemplate(store: DocsStore, kind: TemplateKind, shared: SharedTemplate): Promise<string> {
  const rkey = createTid();
  await store.putTemplate(kind, rkey, newTemplateRecord(kind, {
    title: shared.title,
    description: shared.description,
    body: await copyBlobsFrom(shared.body, shared, store),
    source: templateShareUri(kind, shared.did, shared.rkey),
  }, store.did, new Date().toISOString()));
  return rkey;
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
};
export const confirmPublish = (kind: TemplateKind, title: string) => confirmDialog(
  `Anyone will be able to see this template and make ${nouns(kind)} from it: ${PUBLIC_PARTS[kind]}. `
  + 'It is saved as a public record on your PDS, so other apps and search engines can find it too.\n\n'
  + 'You can unpublish it later, but copies people have made will remain. Changes you make to the template stay private until you update the public one.',
  { title: `Publish “${title}”?`, confirmLabel: 'Publish as template' },
);

// Publishes a template, or brings its public copy up to date. Returns the
// private record and the public one, as saved.
export async function publishTemplate(store: DocsStore, kind: TemplateKind, rkey: string): Promise<{ record: Rec; published: Rec }> {
  const [record, existing] = await Promise.all([latest(store, kind, rkey), store.getShare(rkey, TEMPLATE_KINDS[kind].share)]);
  const published = publicTemplateRecord(kind, record, store.did, new Date().toISOString(), existing);
  await store.putShare(rkey, published, TEMPLATE_KINDS[kind].share);
  return { record, published };
}

export const showPublicLink = (kind: TemplateKind, did: string, rkey: string) =>
  linkDialog('Anyone with this link can see the template and use it.', templateLink(kind, did, rkey), { title: 'Your template is public' });

export const confirmUnpublish = (kind: TemplateKind, title: string) => confirmDialog(
  `Its public link will stop working. Your private template stays, and so do the ${nouns(kind)} and copies people have already made.`,
  { title: `Unpublish “${title}”?`, confirmLabel: 'Unpublish', danger: true },
);

// Asks before deleting a template, and what to do about its public copy if it
// has one. Resolves with true once it's deleted.
export async function deleteTemplate(store: DocsStore, kind: TemplateKind, rkey: string, title: string, beforeDelete?: () => Promise<void>): Promise<boolean> {
  const { share } = TEMPLATE_KINDS[kind];
  const kept = `${Nouns(kind)} already made from it are kept. This cannot be undone.`;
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
  // The public copy goes first, so a failure never leaves it behind unnoticed.
  if (both) await store.deleteShare(rkey, share);
  await store.deleteTemplate(kind, rkey);
  forgetBackup(store.did, rkey);
  return true;
}

