import { detailsDialog } from '../dialog.ts';
import { createTid, type DocsStore, eachOf } from '../store.ts';
import { MAX_DESCRIPTION, MAX_PUBLICATION_NAME, type Publication, publicationAddress, publicationFrom, publicationUri } from '../../shared/publishing.ts';

// A person's publications, for the Publish window and Settings.

export async function myPublications(store: DocsStore): Promise<Publication[]> {
  return [...await store.listPublications()]
    .flatMap(([rkey, value]) => publicationFrom(store.did, rkey, value) ?? [])
    .sort((a, b) => a.name.localeCompare(b.name));
}

const LIMITS = { titleMax: MAX_PUBLICATION_NAME, descriptionMax: MAX_DESCRIPTION };

// Asks for a name and makes one on AT Drive. Undefined if cancelled.
export async function newPublication(store: DocsStore): Promise<Publication | undefined> {
  const details = await detailsDialog('It gets a public page on AT Drive that lists its posts.', { title: '', description: '' }, { ...LIMITS, title: 'New publication', confirmLabel: 'Create publication' });
  if (!details) return undefined;
  const rkey = createTid();
  const record = { url: publicationAddress(store.did, rkey), name: details.title, ...(details.description ? { description: details.description } : {}) };
  await store.putPublication(rkey, record);
  return publicationFrom(store.did, rkey, record);
}

export async function editPublication(store: DocsStore, publication: Publication): Promise<Publication | undefined> {
  const details = await detailsDialog('Its page changes as soon as you save.', { title: publication.name, description: publication.description }, { ...LIMITS, title: 'Edit publication' });
  if (!details) return undefined;
  // What another app keeps in it, such as an icon or colors, stays.
  const { description: _description, ...latest } = (await store.listPublications()).get(publication.rkey) ?? {};
  const record = { ...latest, url: publication.url, name: details.title, ...(details.description ? { description: details.description } : {}) };
  await store.putPublication(publication.rkey, record);
  return publicationFrom(store.did, publication.rkey, record);
}

export async function postsIn(store: DocsStore, publication: Publication): Promise<string[]> {
  const site = publicationUri(store.did, publication.rkey);
  return [...await store.listPosts()].filter(([, value]) => value.site === site).map(([rkey]) => rkey);
}

// Its posts first, so none is left without a publication if this is cut short.
export async function deletePublication(store: DocsStore, publication: Publication, posts: string[]): Promise<void> {
  await eachOf(posts, (rkey) => store.deletePost(rkey));
  await store.deletePublication(publication.rkey);
}
