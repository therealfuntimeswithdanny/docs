import { type PageId } from '../shared/pages.ts';

// The HTML file of another of the app's pages, fetched once and kept. What's
// taken from it has to be copied.
const kept = new Map<PageId, Promise<Document>>();

// Any path the page answers will do.
const pathOf = (id: PageId) => (id === 'all' ? '/app' : id === 'group' ? '/app/groups/did:web:any/any' : `/app/${id}`);

export function pageHtml(id: PageId): Promise<Document> {
  let found = kept.get(id);
  if (!found) {
    found = fetch(pathOf(id)).then(async (response) => {
      if (!response.ok) throw new Error(`${response.status}`);
      return new DOMParser().parseFromString(await response.text(), 'text/html');
    });
    kept.set(id, found);
    // Asked for again next time.
    found.catch(() => kept.delete(id));
  }
  return found;
}
