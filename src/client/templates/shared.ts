import type { OAuthSession } from '@atproto/oauth-client-browser';
import { hasDriveAccess, loadProfile } from '../auth.ts';
import { documentToHtml, hydratePreviewImages } from '../editor/preview.ts';
import { hydrateEmbeds } from '../editor/socialEmbed.ts';
import { featureOn, loadSettings, STAGES } from '../features.ts';
import { fillAvatars, pageText, showPart } from '../pageText.ts';
import { loginPath } from '../routes.ts';
import { whenReady } from '../shared.ts';
import { DocsStore, errorMessage } from '../store.ts';
import { cdnBlobUrl } from '../../shared/cdn.ts';
import { publicBlobUrl } from '../../shared/share.ts';
import { fetchSharedTemplate, sharedTemplatePath, templatePath, type SharedTemplate } from '../../shared/templates.ts';
import { confirmUnpublish, saveSharedTemplate, useSharedTemplate } from './actions.ts';

// A published template, at /app/templates/{did}/{rkey}. Anyone can see it;
// making a document from it or saving it to your own templates needs you to be
// signed in. With ?view=og it lays out as the link preview card, which the
// Worker screenshots. The text is in public/app/shared-template.html.

// The Worker inlines the record into the page; read it from there.
async function sharedTemplate(did: string, rkey: string): Promise<SharedTemplate | undefined> {
  const inline = document.getElementById('docs-shared');
  if (inline) {
    try {
      const data = JSON.parse(inline.textContent || 'null') as SharedTemplate | null;
      if (data === null) return undefined;
      if (data.did === did && data.rkey === rkey) return data;
    } catch { /* fall back to the PDS */ }
  }
  return fetchSharedTemplate(did, rkey).catch(() => undefined);
}

export async function mountSharedTemplate({ root, did, rkey, session, og = false }: { root: HTMLElement; did: string; rkey: string; session?: OAuthSession; og?: boolean }) {
  if (og) document.body.classList.add('is-og');
  const shared = await sharedTemplate(did, rkey);
  if (!shared) {
    showPart(root, 'missing');
    document.title = root.querySelector<HTMLElement>('[data-part="missing"]')!.dataset.title ?? document.title;
    root.setAttribute('data-shared-ready', '');
    return;
  }

  const profile = await loadProfile(did);
  const byline = profile.handle ? `@${profile.handle}` : did;
  const body = documentToHtml({ ...shared.document, title: shared.title });
  // As on shared documents: images on the page load through atCDN, videos from the PDS.
  const displayUrl = (cid: string, element: Element) =>
    Promise.resolve(element.tagName === 'IMG' ? cdnBlobUrl(did, cid) : publicBlobUrl(shared.pds, did, cid));
  fillAvatars(root, profile.avatar);
  root.querySelectorAll('[data-shared-author]').forEach((element) => { element.textContent = profile.displayName || byline; });

  if (og) {
    showPart(root, 'og');
    root.querySelector('[data-shared-og-body]')!.innerHTML = body;
    hydratePreviewImages(root, displayUrl);
    await whenReady(root);
    root.setAttribute('data-shared-ready', '');
    return;
  }

  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  showPart(root, 'viewer');
  $('[data-template-title]').textContent = shared.title;
  const description = $('[data-template-description]');
  description.textContent = shared.description;
  description.hidden = !shared.description;
  $('[data-shared-byline]').textContent = byline;
  $<HTMLAnchorElement>('[data-shared-profile]').href = `https://bsky.app/profile/${did}`;
  const article = $('[data-template-article]');
  article.setAttribute('aria-label', shared.title);
  article.innerHTML = body;
  hydrateEmbeds(article);
  hydratePreviewImages(article, displayUrl);

  const statusEl = $('[data-template-status]');
  const setStatus = (text: string) => { statusEl.textContent = text; statusEl.hidden = !text; };

  // Someone signed in only to answer a form can't store documents yet, so
  // they get the same Sign in button as a visitor.
  const store = session && await hasDriveAccess(session) ? new DocsStore(session) : undefined;
  $<HTMLAnchorElement>('[data-shared-signin]').href = loginPath(sharedTemplatePath(did, rkey));
  $('[data-shared-signin]').hidden = Boolean(store);
  $('[data-template-use]').hidden = !store;
  root.setAttribute('data-shared-ready', '');
  if (!store) return;

  // Coming back with the Back button finds the buttons still off: start again.
  window.addEventListener('pageshow', (event) => { if (event.persisted) window.location.reload(); });

  const isOwner = store.did === did;
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-template-use], [data-template-save], [data-template-unpublish]')];
  const attempt = async (working: string, failed: string, work: () => Promise<void>) => {
    buttons.forEach((button) => { button.disabled = true; });
    setStatus(pageText(working));
    try {
      await work();
    } catch (error) {
      setStatus(pageText(failed, { error: errorMessage(error) }));
      buttons.forEach((button) => { button.disabled = false; });
    }
  };
  $('[data-template-use]').addEventListener('click', () => void attempt('creating', 'create-failed', async () => {
    window.location.assign(await useSharedTemplate(store, shared));
  }));

  if (isOwner) {
    // The private one may be gone: its owner can delete that and keep this.
    // This page can always unpublish.
    const unpublish = $<HTMLButtonElement>('[data-template-unpublish]');
    unpublish.hidden = false;
    unpublish.addEventListener('click', async () => {
      if (!await confirmUnpublish(shared.title)) return;
      await attempt('unpublishing', 'unpublish-failed', async () => {
        await store.deleteShare(rkey, 'template');
        showPart(root, 'unpublished');
      });
    });
    const open = $<HTMLAnchorElement>('[data-template-open]');
    open.href = templatePath(rkey);
    if (await store.getTemplate(rkey).catch(() => undefined)) open.hidden = false;
    return;
  }

  // Saved templates show up in the Templates row, so the row has to be on.
  await loadSettings(store);
  if (featureOn('templates')) {
    const save = $<HTMLButtonElement>('[data-template-save]');
    save.hidden = false;
    save.addEventListener('click', () => void attempt('saving', 'save-failed', async () => {
      window.location.assign(templatePath(await saveSharedTemplate(store, shared)));
    }));
  } else if (STAGES.templates !== 'off') {
    $('[data-template-turn-on]').hidden = false;
  }
}
