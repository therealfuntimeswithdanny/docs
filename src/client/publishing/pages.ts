import { loadProfile } from '../auth.ts';
import { documentToHtml, hydratePreviewImages } from '../editor/preview.ts';
import { hydrateEmbeds } from '../editor/socialEmbed.ts';
import { el } from '../groups/ui.ts';
import { fillAvatars, pageText, showPart } from '../pageText.ts';
import { cdnBlobUrl } from '../../shared/cdn.ts';
import {
  fetchPost, fetchPublicationPage, POST_ROUTE, type PostPage, postPath, PUBLICATION_ROUTE, type PublicationPage, publicationPath,
} from '../../shared/publishing.ts';
import { publicBlobUrl } from '../../shared/share.ts';

// The public pages of a publication and its posts, at /p/{did}/{key} and
// /p/{did}/{key}/{post}. Nobody signs in to read them. Their layout and words are in
// public/app/publication.html and post.html, and the Worker puts the records in
// the page (worker/publishing.ts).

// undefined: it isn't there. Without the Worker's copy (in development), the
// records are read from the author's host.
async function inlined<T>(read: () => Promise<T | undefined>): Promise<T | undefined> {
  const inline = document.getElementById('docs-shared');
  if (!inline) return read();
  return (JSON.parse(inline.textContent || 'null') as T | null) ?? undefined;
}

const showDate = (time: HTMLTimeElement, iso: string) => {
  const at = Date.parse(iso);
  time.hidden = Number.isNaN(at);
  if (time.hidden) return;
  time.dateTime = new Date(at).toISOString();
  time.textContent = new Date(at).toLocaleDateString(undefined, { dateStyle: 'long' });
};

function missing(root: HTMLElement) {
  showPart(root, 'missing');
  document.title = pageText('missing-title');
}

async function showAuthor(root: HTMLElement, did: string) {
  const profile = await loadProfile(did);
  fillAvatars(root, profile.avatar);
  const name = profile.displayName || (profile.handle ? `@${profile.handle}` : did);
  root.querySelectorAll<HTMLAnchorElement>('[data-author]').forEach((link) => {
    link.textContent = name;
    link.href = `https://bsky.app/profile/${did}`;
  });
}

export async function mountPublication(root: HTMLElement) {
  const match = window.location.pathname.match(PUBLICATION_ROUTE);
  const page = match && await inlined<PublicationPage>(() => fetchPublicationPage(match[1], decodeURIComponent(match[2])));
  if (!page) { missing(root); return; }
  const { did, publication, posts } = page;
  document.title = publication.name;
  root.querySelector('[data-publication-name]')!.textContent = publication.name;
  const description = root.querySelector<HTMLElement>('[data-publication-description]')!;
  description.textContent = publication.description;
  description.hidden = !publication.description;
  root.querySelector<HTMLElement>('[data-publication-empty]')!.hidden = posts.length > 0;
  root.querySelector('[data-publication-posts]')!.replaceChildren(...posts.map((post) => {
    const time = el('time');
    showDate(time, post.publishedAt);
    return el('li', { class: 'publication__post' },
      el('h2', {}, el('a', { href: postPath(did, publication.rkey, post.rkey) }, post.title)),
      ...(post.description ? [el('p', {}, post.description)] : []), time);
  }));
  showPart(root, 'viewer');
  void showAuthor(root, did);
}

export async function mountPost(root: HTMLElement) {
  const match = window.location.pathname.match(POST_ROUTE);
  const page = match && await inlined<PostPage>(() => fetchPost(match[1], decodeURIComponent(match[2]), decodeURIComponent(match[3])));
  if (!page) { missing(root); return; }
  const { did, pds, publication, post } = page;
  document.title = `${post.title} – ${publication.name}`;
  const home = root.querySelector<HTMLAnchorElement>('[data-publication-link]')!;
  home.textContent = publication.name;
  home.href = publicationPath(did, publication.rkey);
  const article = root.querySelector<HTMLElement>('[data-post-body]')!;
  article.innerHTML = documentToHtml({ title: post.title, pages: post.pages });
  article.setAttribute('aria-label', post.title);
  const byline = root.querySelector<HTMLElement>('[data-post-byline]')!;
  article.querySelector('.draft-preview__title')!.after(byline);
  showDate(byline.querySelector('[data-post-published]')!, post.publishedAt);
  const updated = byline.querySelector<HTMLElement>('[data-post-updated]')!;
  updated.hidden = !post.updatedAt;
  showDate(updated.querySelector('time')!, post.updatedAt);
  const tags = root.querySelector<HTMLElement>('[data-post-tags]')!;
  tags.hidden = !post.tags.length;
  tags.replaceChildren(...post.tags.map((tag) => el('li', {}, `#${tag}`)));
  showPart(root, 'viewer');
  hydrateEmbeds(article);
  // As on a shared document's page: pictures through atCDN, videos from the host.
  hydratePreviewImages(article, async (cid, element) => (element.tagName === 'IMG' ? cdnBlobUrl(did, cid) : publicBlobUrl(pds, did, cid)));
  void showAuthor(root, did);
}
