import type { OAuthSession } from '@atproto/oauth-client-browser';
import { hasDriveAccess, loadProfile } from '../auth.ts';
import { featureOn, loadSettings, STAGES } from '../features.ts';
import { fillAvatars, pageText, showPart } from '../pageText.ts';
import { loginPath } from '../routes.ts';
import { DocsStore, errorMessage } from '../store.ts';
import { cdnBlobUrl } from '../../shared/cdn.ts';
import { publicBlobUrl } from '../../shared/share.ts';
import { fetchSharedTemplate, sharedTemplatePath, TEMPLATE_KINDS, type TemplateKind, templatePath, type SharedTemplate } from '../../shared/templates.ts';
import { confirmUnpublish, saveSharedTemplate, useSharedTemplate } from './actions.ts';
import { type BlobUrl, TEMPLATE_FILES } from './view.ts';

// A published template, at /app/templates/{did}/{rkey} (and sheet-templates and
// form-templates). Anyone can see it; making a file from it or saving it to
// your own templates needs you to be signed in. With ?view=og it lays out as
// the link preview card, which the Worker screenshots. Each kind has its own
// page, which holds the text: public/app/shared-template.html,
// shared-sheet-template.html and shared-form-template.html.

// The Worker inlines the record into the page; read it from there.
async function sharedTemplate(kind: TemplateKind, did: string, rkey: string): Promise<SharedTemplate | undefined> {
  const inline = document.getElementById('docs-shared');
  if (inline) {
    try {
      const data = JSON.parse(inline.textContent || 'null') as SharedTemplate | null;
      if (data === null) return undefined;
      if (data.did === did && data.rkey === rkey) return data;
    } catch { /* fall back to the PDS */ }
  }
  return fetchSharedTemplate(kind, did, rkey).catch(() => undefined);
}

export async function mountSharedTemplate({ root, kind, did, rkey, session, og = false }: { root: HTMLElement; kind: TemplateKind; did: string; rkey: string; session?: OAuthSession; og?: boolean }) {
  if (og) document.body.classList.add('is-og');
  const [shared, view] = await Promise.all([sharedTemplate(kind, did, rkey), TEMPLATE_FILES[kind].view()]);
  if (!shared) {
    showPart(root, 'missing');
    document.title = root.querySelector<HTMLElement>('[data-part="missing"]')!.dataset.title ?? document.title;
    root.setAttribute('data-shared-ready', '');
    return;
  }

  const profile = await loadProfile(did);
  const byline = profile.handle ? `@${profile.handle}` : did;
  // As on shared documents: images on the page load through atCDN, videos from the PDS.
  const displayUrl: BlobUrl = (cid, type) =>
    Promise.resolve(type === 'image' ? cdnBlobUrl(did, cid) : publicBlobUrl(shared.pds, did, cid));
  fillAvatars(root, profile.avatar);
  root.querySelectorAll('[data-shared-author]').forEach((element) => { element.textContent = profile.displayName || byline; });

  if (og) {
    showPart(root, 'og');
    await view.show(root.querySelector<HTMLElement>('[data-shared-og-body]')!, shared, displayUrl);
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
  void view.show(article, shared, displayUrl);

  const statusEl = $('[data-template-status]');
  const setStatus = (text: string) => { statusEl.textContent = text; statusEl.hidden = !text; };

  // Someone signed in only to answer a form can't store documents yet, so
  // they get the same Sign in button as a visitor.
  const store = session && await hasDriveAccess(session) ? new DocsStore(session) : undefined;
  $<HTMLAnchorElement>('[data-shared-signin]').href = loginPath(sharedTemplatePath(kind, did, rkey));
  $('[data-shared-signin]').hidden = Boolean(store);
  root.setAttribute('data-shared-ready', '');
  if (!store) return;

  // A new spreadsheet or form only opens with AT Sheets or AT Forms turned
  // on, so without it this says where to do that. Saved templates show up in
  // the Templates row, so that has to be on too.
  await loadSettings(store);
  const { feature } = TEMPLATE_FILES[kind];
  const canOpen = !feature || featureOn(feature);
  $('[data-template-use]').hidden = !canOpen;
  if (!canOpen && STAGES[feature] !== 'off') $('[data-template-needs-app]').hidden = false;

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
    window.location.assign(await useSharedTemplate(store, kind, shared));
  }));

  if (isOwner) {
    // The private one may be gone: its owner can delete that and keep this.
    // This page can always unpublish.
    const unpublish = $<HTMLButtonElement>('[data-template-unpublish]');
    unpublish.hidden = false;
    unpublish.addEventListener('click', async () => {
      if (!await confirmUnpublish(kind, shared.title)) return;
      await attempt('unpublishing', 'unpublish-failed', async () => {
        await store.deleteShare(rkey, TEMPLATE_KINDS[kind].share);
        showPart(root, 'unpublished');
      });
    });
    const open = $<HTMLAnchorElement>('[data-template-open]');
    open.href = templatePath(kind, rkey);
    if (await store.getTemplate(kind, rkey).catch(() => undefined)) open.hidden = false;
    return;
  }

  if (!canOpen) return;
  if (featureOn('templates')) {
    const save = $<HTMLButtonElement>('[data-template-save]');
    save.hidden = false;
    save.addEventListener('click', () => void attempt('saving', 'save-failed', async () => {
      window.location.assign(templatePath(kind, await saveSharedTemplate(store, kind, shared)));
    }));
  } else if (STAGES.templates !== 'off') {
    $('[data-template-turn-on]').hidden = false;
  }
}
