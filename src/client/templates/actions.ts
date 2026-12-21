import { choiceDialog, confirmDialog, detailsDialog, linkDialog } from '../dialog.ts';
import { copyBlobsFrom } from '../blobs.ts';
import { documentPath } from '../routes.ts';
import { createTid, PermissionError, type DocsStore } from '../store.ts';
import {
  DESCRIPTION_MAX, documentFromTemplate, newTemplateRecord, publicTemplateRecord, renamedTemplateRecord,
  sharedTemplatePath, templateShareUri, TITLE_MAX, type SharedTemplate, type Template,
} from '../../shared/templates.ts';

// What can be done with a template, for the Templates row, the template pages
// and the editor. See shared/templates.ts for the records.

type Rec = Record<string, unknown>;

export const templateLink = (did: string, rkey: string) => `${window.location.origin}${sharedTemplatePath(did, rkey)}`;

// Unsaved edits to a template, kept by the editor in this browser.
export const templateBackupKey = (did: string, rkey: string) => `docs:template-backup:${did}:${rkey}`;
const forgetBackup = (did: string, rkey: string) => {
  try { localStorage.removeItem(templateBackupKey(did, rkey)); } catch { /* best effort */ }
};

export const askTemplateDetails = (value: { title: string; description: string }, options: { title: string; message: string; confirmLabel: string }) =>
  detailsDialog(options.message, value, { title: options.title, confirmLabel: options.confirmLabel, titleMax: TITLE_MAX, descriptionMax: DESCRIPTION_MAX });

// Makes a new document from one of your own templates, or a starter, and
// returns its address.
export async function useTemplate(store: DocsStore, template: Pick<Template, 'title' | 'document'>): Promise<string> {
  const rkey = createTid();
  await store.putDocument(rkey, documentFromTemplate(template, store.did, new Date().toISOString()));
  return documentPath(rkey);
}

// The same from someone's public template: its images are copied to you first.
export const useSharedTemplate = async (store: DocsStore, shared: SharedTemplate) =>
  useTemplate(store, { title: shared.title, document: await copyBlobsFrom(shared.document, shared, store) });

// Saves someone's public template as your own private one. Returns its key.
export async function saveSharedTemplate(store: DocsStore, shared: SharedTemplate): Promise<string> {
  const rkey = createTid();
  await store.putTemplate(rkey, newTemplateRecord({
    title: shared.title,
    description: shared.description,
    document: await copyBlobsFrom(shared.document, shared, store),
    source: templateShareUri(shared.did, shared.rkey),
  }, store.did, new Date().toISOString()));
  return rkey;
}

const latest = async (store: DocsStore, rkey: string): Promise<Rec> => {
  const record = await store.getTemplate(rkey);
  if (!record) throw new Error('That template no longer exists.');
  return record;
};

export async function renameTemplate(store: DocsStore, rkey: string, details: { title: string; description: string }): Promise<Rec> {
  const record = renamedTemplateRecord(await latest(store, rkey), details, new Date().toISOString());
  await store.putTemplate(rkey, record);
  forgetBackup(store.did, rkey);
  return record;
}

export const confirmPublish = (title: string) => confirmDialog(
  'Anyone will be able to see this template and make documents from it: its name, description, text and images. '
  + 'It is saved as a public record on your PDS, so other apps and search engines can find it too.\n\n'
  + 'You can unpublish it later, but copies people have made will remain. Changes you make to the template stay private until you update the public one.',
  { title: `Publish “${title}”?`, confirmLabel: 'Publish as template' },
);

// Publishes a template, or brings its public copy up to date. Returns the
// private record and the public one, as saved.
export async function publishTemplate(store: DocsStore, rkey: string): Promise<{ record: Rec; published: Rec }> {
  const [record, existing] = await Promise.all([latest(store, rkey), store.getShare(rkey, 'template')]);
  const published = publicTemplateRecord(record, store.did, new Date().toISOString(), existing);
  await store.putShare(rkey, published, 'template');
  return { record, published };
}

export const showPublicLink = (did: string, rkey: string) =>
  linkDialog('Anyone with this link can see the template and use it.', templateLink(did, rkey), { title: 'Your template is public' });

export const confirmUnpublish = (title: string) => confirmDialog(
  'Its public link will stop working. Your private template stays, and so do the documents and copies people have already made.',
  { title: `Unpublish “${title}”?`, confirmLabel: 'Unpublish', danger: true },
);

// Asks before deleting a template, and what to do about its public copy if it
// has one. Resolves with true once it's deleted.
export async function deleteTemplate(store: DocsStore, rkey: string, title: string, beforeDelete?: () => Promise<void>): Promise<boolean> {
  // If this can't be checked it throws, so a public copy is never forgotten.
  // Without permission to publish there can't be one.
  const published = await store.getShare(rkey, 'template').catch((error) => {
    if (error instanceof PermissionError) return undefined;
    throw error;
  });
  const heading = { title: `Delete “${title}”?` };
  let both = false;
  if (published) {
    const choice = await choiceDialog(
      'This template is also public. You can delete only your private template and leave the public link working, or delete both. '
      + 'Documents already made from it are kept. This cannot be undone.',
      [{ value: 'private', label: 'Delete private only' }, { value: 'both', label: 'Delete both', danger: true }],
      heading,
    );
    if (!choice) return false;
    both = choice === 'both';
  } else if (!await confirmDialog('Documents already made from it are kept. This cannot be undone.', { ...heading, confirmLabel: 'Delete', danger: true })) {
    return false;
  }
  await beforeDelete?.();
  // The public copy goes first, so a failure never leaves it behind unnoticed.
  if (both) await store.deleteShare(rkey, 'template');
  await store.deleteTemplate(rkey);
  forgetBackup(store.did, rkey);
  return true;
}

