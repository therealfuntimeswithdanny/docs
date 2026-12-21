import { currentSettings, saveSettings } from '../features.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { errorMessage, type DocsStore } from '../store.ts';
import { TEMPLATE_KINDS, type TemplateKind, templateFrom, templatePath, type Template } from '../../shared/templates.ts';
import { useTemplate } from './actions.ts';
import { TEMPLATE_FILES } from './view.ts';

// The Templates row above the list of documents, spreadsheets or forms (its
// data-templates in the HTML says which): the person's own templates, newest
// first, then the starters. Each card draws its picture here in the browser,
// from the template itself; nothing about a private one is sent anywhere. It
// loads apart from the files, so a problem here (someone who hasn't approved
// the new permission yet, say) leaves the list alone.

type Card = Pick<Template, 'title' | 'description' | 'body'> & { key: string; starter: boolean };

export async function mountTemplateRow(section: HTMLElement, store: DocsStore) {
  const kind = section.dataset.templates as TemplateKind;
  const { noun } = TEMPLATE_KINDS[kind];
  const { hide } = TEMPLATE_FILES[kind];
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
  show(!currentSettings()[hide]);
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    show(open);
    saveSettings(store, { ...currentSettings(), [hide]: !open }).catch((error) => {
      // The row stays as they left it; it just won't be remembered.
      if (open) say(`Couldn't save that this row is open: ${errorMessage(error)}`);
    });
  });

  const view = await TEMPLATE_FILES[kind].view();
  const cardFor = ({ key, title, description, body: contents, starter }: Card) => {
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
        ${starter ? '<span class="template-card__starter">Starter</span>' : ''}
      </span>`;
    item.querySelector('.template-card__link')!.prepend(view.thumb({ title, body: contents }, (cid) => store.imageUrl(cid)));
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

  const starters: Card[] = view.starters.map(({ id, ...rest }) => ({ ...rest, key: id, starter: true }));
  const load = async () => {
    try {
      const records = await store.listTemplates(kind);
      const own = records.map(({ rkey, value }) => ({ ...templateFrom(kind, value), key: rkey, starter: false }))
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
