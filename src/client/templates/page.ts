import { loadProfile } from '../auth.ts';
import { pageText, showPart } from '../pageText.ts';
import { errorMessage, PermissionError, type DocsStore } from '../store.ts';
import {
  changedSincePublished, parseTemplateUri, sharedTemplatePath, TEMPLATE_KINDS, type TemplateKind, templateEditPath, templateFrom, type Template,
} from '../../shared/templates.ts';
import {
  askTemplateDetails, canSaveTemplates, changeListing, confirmPublish, confirmUnpublish, deleteTemplate, leaveDeleted, publishTemplate, renameTemplate, showFailure, showPublicLink, useTemplate,
} from './actions.ts';
import type { Listing } from '../../shared/listing.ts';
import { TEMPLATE_FILES } from './view.ts';
import { pageLife } from '../pageLife.ts';

// One of your own templates, read-only, at /app/document/template/{rkey} (and
// the same for sheet, form and deck): make a file from it, edit it, publish
// it, or delete it. A starter (its id in place of the key) can only be used.
// Each kind has its own page, which holds the text: public/app/template.html,
// sheet-template.html and form-template.html.

type Rec = Record<string, unknown>;

const formatDate = (iso: string) => {
  const time = Date.parse(iso);
  return Number.isFinite(time) ? new Date(time).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '';
};

// Never resolves: keeps the buttons off while the next page loads.
const leaving = () => new Promise<never>(() => {});

// Wires a "more" menu that hangs from its button.
export function wireMenu(button: HTMLButtonElement, menu: HTMLElement) {
  const close = () => { menu.hidden = true; button.setAttribute('aria-expanded', 'false'); };
  button.addEventListener('click', () => {
    if (!menu.hidden) { close(); return; }
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    menu.querySelector<HTMLElement>('button:not([hidden] button)')?.focus();
  });
  menu.addEventListener('click', close);
  document.addEventListener('mousedown', (event) => {
    if (!menu.hidden && !menu.contains(event.target as Node) && !button.contains(event.target as Node)) close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden) { close(); button.focus(); }
  });
}

export async function mountTemplate({ root, store, kind, rkey }: { root: HTMLElement; store: DocsStore; kind: TemplateKind; rkey: string }) {
  const view = await TEMPLATE_FILES[kind].view();
  const { share } = TEMPLATE_KINDS[kind];
  const starter = view.starters.find(({ id }) => id === rkey);
  let record: Rec | undefined;
  if (!starter) {
    try {
      record = await store.getTemplate(kind, rkey);
    } catch (error) {
      showPart(root, 'error');
      root.querySelector('[data-template-error]')!.textContent = errorMessage(error);
      return;
    }
  }
  if (!starter && !record) { showPart(root, 'missing'); return; }

  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const statusEl = $('[data-template-status]');
  const setStatus = (text: string) => { statusEl.textContent = text; statusEl.hidden = !text; };
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('button[data-template-action]')];
  const article = $('[data-template-article]');
  let template: Template;
  // The public copy; null when there isn't one, undefined until that's known.
  let published: Rec | null | undefined;

  const showDetails = () => {
    template = starter ? { ...starter, createdAt: '', updatedAt: '' } : templateFrom(kind, record!);
    document.title = `${template.title} – ${pageText('page-title')}`;
    $('[data-template-title]').textContent = template.title;
    const description = $('[data-template-description]');
    description.textContent = template.description;
    description.hidden = !template.description;
    const updated = formatDate(template.updatedAt);
    $('[data-template-updated]').textContent = updated;
    $('[data-template-updated-wrap]').hidden = !updated;
  };
  let shown = '';
  const showBody = () => {
    // Left alone when nothing in it changed, so a form keeps what was typed.
    const next = JSON.stringify([template.title, template.body]);
    if (next === shown) return;
    shown = next;
    article.setAttribute('aria-label', template.title);
    void view.show(article, template, (cid, type) => (type === 'image' ? store.imageUrl(cid) : store.blobUrl(cid)));
  };
  const showState = () => {
    const state = starter ? 'starter' : published ? 'public' : published === null ? 'private' : 'unknown';
    root.querySelectorAll<HTMLElement>('[data-template-state]').forEach((element) => { element.hidden = element.dataset.templateState !== state; });
    const outdated = Boolean(published && record && changedSincePublished(record, published));
    const visible: Record<string, boolean> = {
      publish: !starter && !published,
      update: outdated,
      link: Boolean(published) && !outdated,
      'menu-link': outdated,
      listing: Boolean(published),
      unpublish: Boolean(published),
    };
    root.querySelectorAll<HTMLElement>('[data-template-show]').forEach((element) => { element.hidden = !visible[element.dataset.templateShow!]; });
    root.querySelectorAll<HTMLElement>('[data-template-own]').forEach((element) => { element.hidden = Boolean(starter); });
    $('[data-template-outdated]').hidden = !outdated;
  };

  // Runs one action at a time, saying what's happening and what went wrong.
  const attempt = async (working: string, failed: string, work: () => Promise<string | void>) => {
    buttons.forEach((button) => { button.disabled = true; });
    setStatus(working ? pageText(working) : '');
    try {
      const done = await work();
      setStatus(done ? pageText(done) : '');
    } catch (error) {
      if (error instanceof PermissionError) {
        setStatus('');
        void showFailure(store, error, pageText('not-allowed'));
      } else setStatus(pageText(failed, { error: errorMessage(error) }));
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
    }
  };

  const publish = async (listing?: Listing) => {
    ({ record, published } = await publishTemplate(store, kind, rkey, listing));
    showDetails();
    showBody();
    showState();
  };
  const actions: Record<string, () => Promise<void> | void> = {
    use: () => attempt('creating', 'create-failed', async () => { window.location.assign(await useTemplate(store, kind, template)); await leaving(); }),
    publish: async () => {
      const listing = await canSaveTemplates(store, kind) && await confirmPublish(kind, template.title);
      if (!listing) return;
      await attempt('publishing', 'publish-failed', () => publish(listing));
      if (published) await showPublicLink(kind, store.did, rkey);
    },
    update: () => attempt('updating', 'publish-failed', async () => { await publish(); return 'updated'; }),
    link: () => showPublicLink(kind, store.did, rkey),
    details: async () => {
      const details = await askTemplateDetails(template, { title: pageText('details-title'), message: pageText('details-message'), confirmLabel: pageText('details-save') });
      if (!details) return;
      await attempt('saving', 'save-failed', async () => {
        record = await renameTemplate(store, kind, rkey, details);
        showDetails();
        showBody();
        showState();
        return 'saved';
      });
    },
    listing: () => attempt('', 'publish-failed', async () => {
      const changed = await changeListing(store, kind, rkey);
      if (!changed) return;
      published = changed;
      return 'saved';
    }),
    unpublish: async () => {
      if (!await confirmUnpublish(kind, template.title)) return;
      await attempt('unpublishing', 'unpublish-failed', async () => {
        await store.deleteShare(rkey, share);
        published = null;
        showState();
        return 'unpublished';
      });
    },
    delete: () => attempt('', 'delete-failed', async () => {
      if (await deleteTemplate(store, kind, rkey, template.title, async () => setStatus(pageText('deleting')))) { leaveDeleted(TEMPLATE_FILES[kind].home, pageLife()); await leaving(); }
    }),
  };
  buttons.forEach((button) => {
    button.addEventListener('click', () => void actions[button.dataset.templateAction!]());
  });
  wireMenu($<HTMLButtonElement>('[data-template-more]'), $('[data-template-menu]'));
  $<HTMLAnchorElement>('[data-template-edit]').href = templateEditPath(kind, rkey);

  if (starter) published = null;
  showDetails();
  showState();
  // Shown first: a spreadsheet's grid measures the room it has.
  showPart(root, 'viewer');
  showBody();

  // Who made it, if it was saved from someone's public template.
  const source = parseTemplateUri(kind, record?.source);
  if (source) {
    const link = $<HTMLAnchorElement>('[data-template-source]');
    link.href = sharedTemplatePath(kind, source.did, source.rkey);
    link.textContent = source.did;
    $('[data-template-source-wrap]').hidden = false;
    void loadProfile(source.did).then((profile) => { if (profile.handle) link.textContent = `@${profile.handle}`; });
  }
  if (!starter) {
    try {
      published = await store.getShare(rkey, share) ?? null;
    } catch (error) {
      setStatus(pageText('check-failed', { error: errorMessage(error) }));
    }
    showState();
  }
  // Back from the editor (the Back button can restore this page as it was).
  window.addEventListener('pageshow', (event) => { if (event.persisted) window.location.reload(); });
}
