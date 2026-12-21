import { currentSettings, saveSettings } from '../features.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { documentToHtml, hydratePreviewImages } from '../editor/preview.ts';
import { errorMessage, type DocsStore } from '../store.ts';
import { templateFrom, templatePath, type Template } from '../../shared/templates.ts';
import { useTemplate } from './actions.ts';
import { STARTERS } from './starters.ts';

// The Templates row above the document list: the person's own templates,
// newest first, then the starters. Each card draws the top of its page here in
// the browser, from the template itself; nothing about a private one is sent
// anywhere. It loads apart from the documents, so a problem here (someone who
// hasn't approved the new permission yet, say) leaves the list alone.

type Card = Pick<Template, 'title' | 'description' | 'document'> & { key: string; starter: boolean };

// A page shows about this many blocks before the card cuts it off.
const THUMB_BLOCKS = 24;

// A small picture of a template's first page. Embedded pages, posts and videos
// become plain boxes, so looking at the row never contacts another site.
export function templateThumb(document: Record<string, unknown>, title: string, imageUrl: DocsStore['imageUrl']): HTMLElement {
  const thumb = window.document.createElement('span');
  thumb.className = 'template-thumb';
  thumb.setAttribute('aria-hidden', 'true');
  thumb.inert = true;
  const pages = Array.isArray(document.pages) ? document.pages as Array<{ blocks?: unknown[] }> : [];
  const blocks = Array.isArray(pages[0]?.blocks) ? pages[0].blocks.slice(0, THUMB_BLOCKS) : [];
  // A <template>'s content is inert: nothing in it loads until it's on the page.
  const holder = window.document.createElement('template');
  holder.innerHTML = `<span class="template-thumb__page draft-preview">${documentToHtml({ title, pages: [{ blocks }] })}</span>`;
  holder.content.querySelectorAll('iframe, video, .social-embed, .prose-bsky-embed').forEach((element) => {
    const box = window.document.createElement('span');
    box.className = 'template-thumb__box';
    element.replaceWith(box);
  });
  // The card is one link; links inside its picture would be links in a link.
  holder.content.querySelectorAll('a').forEach((link) => {
    const plain = window.document.createElement('span');
    plain.className = `${link.className} template-thumb__link`;
    plain.append(...link.childNodes);
    link.replaceWith(plain);
  });
  holder.content.querySelector('.draft-preview__empty')?.remove();
  thumb.append(holder.content);
  hydratePreviewImages(thumb, (cid) => imageUrl(cid));
  return thumb;
}

export function mountTemplateRow(section: HTMLElement, store: DocsStore) {
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => section.querySelector<T>(selector)!;
  const toggle = $<HTMLButtonElement>('[data-templates-toggle]');
  const body = $('[data-templates-body]');
  const row = $('[data-templates-row]');
  const status = $('[data-templates-status]');
  const hint = $('[data-templates-hint]');
  const say = (text: string) => { status.textContent = text; status.hidden = !text; };

  const show = (open: boolean) => {
    toggle.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
  };
  show(!currentSettings().hideTemplates);
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    show(open);
    saveSettings(store, { ...currentSettings(), hideTemplates: !open }).catch((error) => {
      // The row stays as they left it; it just won't be remembered.
      if (open) say(`Couldn't save that this row is open: ${errorMessage(error)}`);
    });
  });

  const cardFor = ({ key, title, description, document, starter }: Card) => {
    const item = window.document.createElement('li');
    item.className = 'template-card';
    item.innerHTML = `
      <a class="template-card__link" href="${esc(templatePath(key))}">
        <span class="template-card__text">
          <span class="template-card__name"></span>
          <span class="template-card__description"></span>
        </span>
      </a>
      <span class="template-card__foot">
        <button type="button" class="template-card__use"><i class="fa-solid fa-plus" aria-hidden="true"></i> Use template</button>
        ${starter ? '<span class="template-card__starter">Starter</span>' : ''}
      </span>`;
    item.querySelector('.template-card__link')!.prepend(templateThumb(document, title, (cid) => store.imageUrl(cid)));
    const name = item.querySelector<HTMLElement>('.template-card__name')!;
    name.textContent = title;
    name.title = title;
    const about = item.querySelector<HTMLElement>('.template-card__description')!;
    about.textContent = description;
    about.title = description;
    const use = item.querySelector<HTMLButtonElement>('.template-card__use')!;
    use.setAttribute('aria-label', `Create a document using ${title}`);
    use.addEventListener('click', () => {
      use.disabled = true;
      say('Creating your document…');
      useTemplate(store, { title, document }).then(
        (path) => window.location.assign(path),
        (error) => { use.disabled = false; say(`Couldn't create the document: ${errorMessage(error)}`); },
      );
    });
    return item;
  };

  const starters: Card[] = STARTERS.map(({ id, ...rest }) => ({ ...rest, key: id, starter: true }));
  const load = async () => {
    try {
      const records = await store.listTemplates();
      const own = records.map(({ rkey, value }) => ({ ...templateFrom(value), key: rkey, starter: false }))
        .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
      row.replaceChildren(...[...own, ...starters].map(cardFor));
      hint.hidden = own.length > 0;
      say('');
    } catch (error) {
      row.replaceChildren(...starters.map(cardFor));
      hint.hidden = true;
      say(`Your templates couldn't load: ${errorMessage(error)}`);
    }
  };
  // Coming back with the Back button: a template may have changed since, and
  // a card's button may still be off from being pressed.
  window.addEventListener('pageshow', (event) => { if (event.persisted) void load(); });
  return load();
}
