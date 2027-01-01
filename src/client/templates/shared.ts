import type { OAuthSession } from '@atproto/oauth-client-browser';
import { hasDriveAccess, loadProfile } from '../auth.ts';
import { featureOn, loadSettings, STAGES, turnOn } from '../features.ts';
import { fillAvatars, pageText, showPart } from '../pageText.ts';
import { loginPath } from '../routes.ts';
import { DocsStore, errorMessage, PermissionError } from '../store.ts';
import { cdnBlobUrl } from '../../shared/cdn.ts';
import { publicBlobUrl } from '../../shared/share.ts';
import { fetchSharedTemplate, sharedTemplatePath, TEMPLATE_KINDS, type TemplateKind, templatePath, templateShareUri, type SharedTemplate } from '../../shared/templates.ts';
import { templateNumbers } from '../market/api.ts';
import { type LikeState, showLike, toggleLike } from '../market/likes.ts';
import { canSaveTemplates, confirmUnpublish, saveSharedTemplate, showFailure, useSharedTemplate } from './actions.ts';
import { rememberUse, takeUse } from './resume.ts';
import { type BlobUrl, TEMPLATE_FILES } from './view.ts';

// A published template, at /app/document/template/{did}/{rkey} (and the
// same for sheet, form and deck). Anyone can see it; making a file from it or saving it to
// your own templates needs you to be signed in. Someone who signs in from here
// to use it comes back to it being made. With ?view=og it lays out as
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

// How many like it and have used it, and the button to like it. Without the
// marketplace's server the page does without them.
async function showNumbers({ root, kind, shared, store, signIn }: { root: HTMLElement; kind: TemplateKind; shared: SharedTemplate; store?: DocsStore; signIn: string }) {
  const uri = templateShareUri(kind, shared.did, shared.rkey);
  const [numbers, liked] = await Promise.all([templateNumbers(uri).catch(() => undefined), store?.likes(uri).catch(() => false)]);
  if (!numbers) return;
  const uses = root.querySelector<HTMLElement>('[data-template-uses]')!;
  uses.textContent = `· ${pageText(numbers.uses === 1 ? 'used-once' : 'uses', { count: numbers.uses.toLocaleString() })}`;
  uses.hidden = !numbers.uses;
  const like = root.querySelector<HTMLButtonElement>('[data-template-like]')!;
  const state: LikeState = { uri, likes: liked ? Math.max(1, numbers.likes) : numbers.likes, liked: Boolean(liked) };
  showLike(like, state);
  like.hidden = false;
  if (!store) like.addEventListener('click', () => window.location.assign(signIn));
  else if (store.did === shared.did) { like.disabled = true; like.title = pageText('own-like'); }
  else like.addEventListener('click', () => void toggleLike(store, like, state, async () => shared.cid));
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
  const path = sharedTemplatePath(kind, did, rkey);
  const signIn = $<HTMLAnchorElement>('[data-shared-signin]');
  signIn.href = loginPath(path);
  signIn.hidden = Boolean(store);
  void showNumbers({ root, kind, shared, store, signIn: signIn.href });
  // Before anything else, so it can only ever count once.
  const carryOn = takeUse(path);
  signIn.addEventListener('click', (event) => {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) rememberUse(path);
  });
  // Using a spreadsheet or form template turns on AT Sheets or AT Forms for
  // someone who hasn't, so this says so first, before they sign in too.
  const { feature } = TEMPLATE_FILES[kind];
  const showAppNote = (show: boolean) => root.querySelectorAll<HTMLElement>('[data-template-app-note]').forEach((note) => {
    note.hidden = !(show && feature && note.dataset.templateAppNote === STAGES[feature]);
  });
  showAppNote(!store);
  root.setAttribute('data-shared-ready', '');
  if (!store) return;

  await loadSettings(store);
  const isOwner = store.did === did;
  const showButtons = () => {
    const appOn = !feature || featureOn(feature);
    const appOff = !appOn && STAGES[feature] !== 'off';
    $('[data-template-use]').hidden = !appOn;
    const needsApp = root.querySelector<HTMLElement>('[data-template-needs-app]');
    if (needsApp) needsApp.hidden = !appOff;
    showAppNote(appOff);
    // Saved ones show up in the Templates row, so that has to be on.
    $('[data-template-save]').hidden = isOwner || !appOn || !featureOn('templates');
    $('[data-template-turn-on]').hidden = isOwner || !appOn || featureOn('templates') || STAGES.templates === 'off';
    return appOn || appOff;
  };

  // Coming back with the Back button finds the buttons still off: start again.
  window.addEventListener('pageshow', (event) => { if (event.persisted) window.location.reload(); });

  const buttons = [...root.querySelectorAll<HTMLButtonElement>('.shared-bar__actions button')];
  const attempt = async (working: string, failed: string, work: () => Promise<void>) => {
    buttons.forEach((button) => { button.disabled = true; });
    setStatus(pageText(working));
    try {
      await work();
    } catch (error) {
      const refused = error instanceof PermissionError;
      setStatus(refused ? '' : pageText(failed, { error: errorMessage(error) }));
      buttons.forEach((button) => { button.disabled = false; });
      // Something may have been turned on before it went wrong.
      showButtons();
      if (refused) await showFailure(store, error, pageText('not-allowed'));
    }
  };
  const use = () => attempt('creating', 'create-failed', async () => {
    if (feature && !featureOn(feature)) await turnOn(store, feature);
    window.location.assign(await useSharedTemplate(store, kind, shared));
  });
  const save = async () => {
    if (!await canSaveTemplates(store, kind)) return;
    await attempt('saving', 'save-failed', async () => {
      if (!featureOn('templates')) await turnOn(store, 'templates');
      window.location.assign(templatePath(kind, await saveSharedTemplate(store, kind, shared)));
    });
  };
  root.querySelectorAll('[data-template-use], [data-template-needs-app]').forEach((button) => button.addEventListener('click', () => void use()));
  root.querySelectorAll('[data-template-save], [data-template-turn-on]').forEach((button) => button.addEventListener('click', () => void save()));
  const usable = showButtons();
  if (carryOn && usable) void use();

  if (!isOwner) return;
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
}
