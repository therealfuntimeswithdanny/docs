import { signInOutdated } from '../access.ts';
import { signInAgain } from '../auth.ts';
import { toast } from '../dialog.ts';
import { changeSettings, currentSettings, featureOn } from '../features.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { errorMessage, type DocsStore } from '../store.ts';
import {
  changedSincePublished, TEMPLATE_KINDS, type TemplateKind, templateEditPath, templateFrom, templatePath, type Template,
} from '../../shared/templates.ts';
import {
  askTemplateDetails, canSaveTemplates, changeListing, confirmPublish, confirmUnpublish, deleteTemplate, forgetBackup, publishTemplate, renameTemplate, showFailure, showPublicLink, useTemplate,
} from './actions.ts';
import type { Listing } from '../../shared/listing.ts';
import { wireCardMenu } from './cardMenu.ts';
import { finishDelete, type PendingDelete, pendingDeletes, undoDelete } from './pendingDelete.ts';
import { emptyThumb, TEMPLATE_FILES } from './view.ts';

// The Templates row above the list of documents, spreadsheets or forms (its
// data-templates in the HTML says which): the person's own templates, newest
// first, then the starters. Each card draws its picture here in the browser,
// from the template itself; nothing about a private one is sent anywhere. It
// loads apart from the files, so a problem here leaves the list alone.
//
// A closed row loads nothing until it's opened. An open one shows the starters
// at once, since they come with the app, with empty cards in front holding the
// places of the person's own.

type Rec = Record<string, unknown>;
type Card = Pick<Template, 'title' | 'description' | 'body'> & { key: string };
// `published` is the public copy: null when there isn't one, undefined until
// that's known.
type Own = { rkey: string; record: Rec; published?: Rec | null };

const PLACES_MAX = 12;
const shortTitle = (title: string) => ([...title].length > 40 ? `${[...title].slice(0, 39).join('').trim()}…` : title);

// Returns what lists the person's own again, for when the row is come back to.
export function mountTemplateRow(section: HTMLElement, store: DocsStore): () => void {
  const kind = section.dataset.templates as TemplateKind;
  const { noun, share } = TEMPLATE_KINDS[kind];
  const { hide } = TEMPLATE_FILES[kind];
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => section.querySelector<T>(selector)!;
  const toggle = $<HTMLButtonElement>('[data-templates-toggle]');
  const body = $('[data-templates-body]');
  const row = $('[data-templates-row]');
  const status = $('[data-templates-status]');
  const hint = $('[data-templates-hint]');
  const outdated = $('[data-templates-outdated]');
  const menuEl = $('[data-templates-menu]');
  const menu = wireCardMenu(menuEl);
  const say = (text: string) => { status.textContent = text; status.hidden = !text; };

  // How many templates they had last time, to hold their places: without
  // that the starters would jump aside just as someone presses one.
  const countKey = `docs:template-count:${store.did}:${kind}`;
  const lastCount = () => {
    try { return Math.min(Math.max(Number(localStorage.getItem(countKey)) || 0, 0), PLACES_MAX); } catch { return 0; }
  };
  const countOwn = () => {
    const count = row.querySelectorAll('[data-template-key]').length;
    hint.hidden = count > 0;
    try { localStorage.setItem(countKey, String(count)); } catch { /* best effort */ }
  };

  // --- Cards ---
  const loadView = TEMPLATE_FILES[kind].view;
  // A picture is drawn once its card is nearly in view.
  const pictures = new WeakMap<Element, () => void>();
  const watcher = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      watcher.unobserve(target);
      pictures.get(target)?.();
    }
  }, { root: row, rootMargin: '0px 360px' });

  const cardFor = ({ key, title, description, body: contents }: Card, view: Awaited<ReturnType<typeof loadView>>) => {
    const item = document.createElement('li');
    item.className = 'template-card';
    item.innerHTML = `
      <a class="template-card__link" href="${esc(templatePath(kind, key))}">
        <span class="template-card__text">
          <span class="template-card__name"></span>
          <span class="template-card__description"></span>
        </span>
      </a>
      <span class="template-card__foot">
        <button type="button" class="template-card__use"><i class="fa-solid fa-plus" aria-hidden="true"></i> Use template</button>
      </span>`;
    const place = emptyThumb(kind);
    item.querySelector('.template-card__link')!.prepend(place);
    pictures.set(item, () => place.replaceWith(view.thumb({ title, body: contents }, (cid) => store.imageUrl(cid))));
    watcher.observe(item);
    const name = item.querySelector<HTMLElement>('.template-card__name')!;
    name.textContent = title;
    name.title = title;
    const about = item.querySelector<HTMLElement>('.template-card__description')!;
    about.textContent = description;
    about.title = description;
    const use = item.querySelector<HTMLButtonElement>('.template-card__use')!;
    use.setAttribute('aria-label', `Create a ${noun} using ${title}`);
    use.addEventListener('click', () => {
      use.disabled = true;
      say(`Creating your ${noun}…`);
      useTemplate(store, kind, { title, body: contents }).then(
        (path) => window.location.assign(path),
        (error) => { use.disabled = false; say(`Couldn't create the ${noun}: ${errorMessage(error)}`); },
      );
    });
    return item;
  };

  const placeholder = () => {
    const item = document.createElement('li');
    item.className = 'template-card template-card--loading';
    item.setAttribute('aria-hidden', 'true');
    item.append(emptyThumb(kind));
    return item;
  };

  // --- Deleting ---
  // Hidden from the row from the moment they're deleted (see pendingDelete.ts).
  const deleted = new Set(pendingDeletes(store.did, kind).map(({ rkey }) => rkey));
  const bringBack = async ({ rkey }: PendingDelete) => {
    deleted.delete(rkey);
    if (run) await load();
  };
  const finish = async (entry: PendingDelete) => {
    try {
      const result = await finishDelete(store, entry, () => forgetBackup(store.did, entry.rkey));
      if (result === 'deleted') return;
      await bringBack(entry);
      if (result === 'changed') toast(`“${shortTitle(entry.title)}” was kept, because it was changed after you deleted it.`);
    } catch (error) {
      await bringBack(entry);
      await showFailure(store, error, `“${shortTitle(entry.title)}” wasn't deleted`);
    }
  };
  const offerUndo = (entry: PendingDelete) => {
    deleted.add(entry.rkey);
    toast(`“${shortTitle(entry.title)}” was deleted.`, {
      label: 'Undo',
      run: () => void (async () => {
        const { restored, problem } = await undoDelete(store, entry);
        if (!restored) { toast(`“${shortTitle(entry.title)}” has already been deleted.`); return; }
        await bringBack(entry);
        (row.querySelector<HTMLElement>(`[data-template-key="${CSS.escape(entry.rkey)}"] .template-card__more`) ?? toggle).focus();
        if (problem) toast(`Your template is back, but its public link isn't. Publish it again to bring that back. (${errorMessage(problem)})`);
      })(),
    }, () => void finish(entry));
  };

  // --- The person's own ---
  const isChanged = (own: Own) => Boolean(own.published && changedSincePublished(own.record, own.published));

  const ownCard = (own: Own, view: Awaited<ReturnType<typeof loadView>>): HTMLElement => {
    const template = templateFrom(kind, own.record);
    const item = cardFor({ ...template, key: own.rkey }, view);
    item.dataset.templateKey = own.rkey;
    const badge = document.createElement('span');
    badge.className = 'template-card__badge';
    item.querySelector('.template-card__text')!.before(badge);
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'template-card__more';
    more.title = 'More';
    more.setAttribute('aria-label', `More for ${template.title}`);
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-expanded', 'false');
    more.innerHTML = '<i class="fa-solid fa-ellipsis" aria-hidden="true"></i>';
    item.querySelector('.template-card__foot')!.append(more);

    const showState = () => {
      badge.hidden = !own.published;
      badge.classList.toggle('is-changed', isChanged(own));
      badge.title = isChanged(own) ? 'You\'ve changed this since you published it. The public one stays as it was until you update it.' : 'Anyone with the link can see the public copy of this template and use it.';
      badge.innerHTML = `<i class="fa-solid fa-earth-americas" aria-hidden="true"></i> ${isChanged(own) ? 'Unpublished changes' : 'Public'}`;
      if (menu.isFor(more)) showItems();
    };
    const showItems = () => {
      const visible: Record<string, boolean> = {
        publish: !own.published, update: isChanged(own), link: Boolean(own.published), listing: Boolean(own.published), unpublish: Boolean(own.published),
      };
      menuEl.querySelectorAll<HTMLElement>('[data-card-show]').forEach((element) => { element.hidden = !visible[element.dataset.cardShow!]; });
      menuEl.querySelector<HTMLAnchorElement>('[data-card-action="edit"]')!.href = templateEditPath(kind, own.rkey);
    };

    // Draws the card again after a change, leaving focus where it was.
    const redraw = () => {
      const focused = item.contains(document.activeElement);
      const next = ownCard(own, view);
      item.replaceWith(next);
      if (focused || document.activeElement === document.body) next.querySelector<HTMLElement>('.template-card__more')!.focus({ preventScroll: true });
    };

    // One thing at a time. The card is dimmed while something is happening.
    let busy = false;
    const attempt = async (failed: string, work: () => Promise<void>) => {
      busy = true;
      try {
        await work();
      } catch (error) {
        item.classList.remove('is-busy');
        await showFailure(store, error, failed);
      } finally {
        busy = false;
        item.classList.remove('is-busy');
      }
    };
    const working = () => { item.classList.add('is-busy'); };
    const publish = async (listing?: Listing) => {
      working();
      Object.assign(own, await publishTemplate(store, kind, own.rkey, listing));
      redraw();
    };
    const actions: Record<string, () => Promise<void> | void> = {
      details: () => attempt('Your changes weren\'t saved', async () => {
        const details = await askTemplateDetails(template, { title: 'Name and description', message: `New ${noun}s made from this template start with its name.`, confirmLabel: 'Save' });
        if (!details) return;
        working();
        own.record = await renameTemplate(store, kind, own.rkey, details);
        redraw();
      }),
      publish: () => attempt('Your template wasn\'t published', async () => {
        const listing = await canSaveTemplates(store, kind) && await confirmPublish(kind, template.title);
        if (!listing) return;
        await publish(listing);
        await showPublicLink(kind, store.did, own.rkey);
      }),
      update: () => attempt('The public template wasn\'t updated', async () => {
        await publish();
        toast('The public template is up to date.');
      }),
      link: () => showPublicLink(kind, store.did, own.rkey),
      listing: () => attempt('The listing wasn\'t changed', async () => {
        const published = await changeListing(store, kind, own.rkey);
        if (!published) return;
        own.published = published;
        toast('Listing saved.');
      }),
      unpublish: () => attempt('Your template is still public', async () => {
        if (!await confirmUnpublish(kind, template.title)) return;
        working();
        await store.deleteShare(own.rkey, share);
        own.published = null;
        showState();
        toast('Unpublished. The public record was deleted.');
      }),
      delete: () => attempt('Your template wasn\'t deleted', async () => {
        const entry = await deleteTemplate(store, kind, own.rkey, template.title, async () => working());
        if (!entry) return;
        const beside = item.nextElementSibling ?? item.previousElementSibling;
        item.remove();
        countOwn();
        (beside?.querySelector<HTMLElement>('.template-card__link') ?? toggle).focus({ preventScroll: true });
        if (entry === true) toast('Template deleted.'); else offerUndo(entry);
      }),
    };
    more.addEventListener('click', () => {
      if (menu.isFor(more)) { menu.close(); return; }
      if (busy) return;
      showItems();
      menu.open(more, (action) => void actions[action]?.());
      // The list of public ones didn't load: ask about just this one.
      if (own.published === undefined) {
        store.getShare(own.rkey, share).then((found) => { own.published = found ?? null; showState(); }, () => { /* still not known */ });
      }
    });
    showState();
    states.set(own, showState);
    return item;
  };
  const states = new WeakMap<Own, () => void>();

  // --- Loading ---
  let run = 0;
  const load = async () => {
    run += 1;
    const current = run;
    const first = current === 1;
    say('');
    // Asked for before the pictures' code arrives, so neither waits for the other.
    const listing = store.listTemplates(kind);
    listing.catch(() => { /* dealt with below */ });
    void signInOutdated(store, kind).then((is) => { outdated.hidden = !is; });
    if (first) row.replaceChildren(...Array.from({ length: lastCount() }, placeholder));
    try {
      const view = await loadView();
      if (first) {
        row.append(...view.starters.filter(({ feature }) => !feature || featureOn(feature)).map(({ id, ...rest }) => {
          const card = cardFor({ ...rest, key: id }, view);
          card.querySelector('.template-card__foot')!.insertAdjacentHTML('beforeend', '<span class="template-card__starter">Starter</span>');
          return card;
        }));
      }
      const own: Own[] = (await listing).map(({ rkey, value }) => ({ rkey, record: value }))
        .filter(({ rkey }) => !deleted.has(rkey));
      if (current !== run) return;
      const date = ({ record }: Own) => Date.parse(String(record.updatedAt || record.createdAt)) || 0;
      const cards = own.sort((a, b) => date(b) - date(a)).map((one) => ownCard(one, view));
      row.querySelectorAll('[data-template-key], .template-card--loading').forEach((card) => card.remove());
      row.prepend(...cards);
      countOwn();
      if (!own.length) return;
      // Which are public only adds to the cards, so it comes last, and not
      // knowing doesn't matter much.
      const shares = await store.listShares(share).catch(() => undefined);
      if (!shares || current !== run) return;
      for (const one of own) {
        // Published or unpublished meanwhile, from its menu.
        if (one.published !== undefined) continue;
        one.published = shares.get(one.rkey) ?? null;
        states.get(one)?.();
      }
    } catch (error) {
      if (current !== run) return;
      row.querySelectorAll('.template-card--loading').forEach((card) => card.remove());
      say(`Your templates couldn't load: ${errorMessage(error)}`);
    }
  };

  // --- Opening and closing ---
  const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';
  const show = (open: boolean) => {
    toggle.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
    if (open && !run) void load();
  };
  show(!currentSettings()[hide]);
  toggle.addEventListener('click', () => {
    const open = !isOpen();
    menu.close();
    show(open);
    changeSettings(store, (settings) => ({ ...settings, [hide]: !open })).catch((error) => {
      // The row stays as they left it; it just won't be remembered.
      if (open) say(`Couldn't save that this row is open: ${errorMessage(error)}`);
    });
  });
  $<HTMLButtonElement>('[data-templates-signin]').addEventListener('click', () => {
    signInAgain(store.did).catch((error) => say(`Couldn't sign in again: ${errorMessage(error)}`));
  });
  // Deleted on its own page or in its editor, or here just before the page was
  // closed. Only the last can still be undone.
  const waiting = pendingDeletes(store.did, kind);
  const undoable = waiting.filter(({ started }) => !started).at(-1);
  for (const entry of waiting) if (entry !== undoable) void finish(entry);
  if (undoable) offerUndo(undoable);
  // Coming back with the Back button: a template may have changed since, and
  // a card's button may still be off from being pressed.
  const again = () => {
    if (!run) return;
    row.querySelectorAll<HTMLButtonElement>('.template-card__use').forEach((use) => { use.disabled = false; });
    void load();
  };
  window.addEventListener('pageshow', (event) => { if (event.persisted) again(); });
  return again;
}
