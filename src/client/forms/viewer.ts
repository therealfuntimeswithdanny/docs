import type { Following } from '../live/follow.ts';
import { followLive } from '../live/follow.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import type { LiveContents } from './changes.ts';
import { forms } from './live.ts';
import { DEFAULT_ENDING } from './logic.ts';
import { iconBeside } from './icons.ts';
import { hydrateIcons } from '../icons/kit.ts';
import { applyLook, type ImageUrl, loadLookFonts, showFooter, showHeader } from './lookView.ts';
import { type FormItem, hasOptions, MAX_FILES, typeLabel } from './model.ts';
import { mountPointers, type Pointers } from './pointers.ts';
import { endingName, itemName, logicPages, planOf, scoreName } from './walk.ts';

// A form for someone who can look at it, but not change it: all of its pages
// and endings at once, in its own look. While others edit it, it changes here
// as they do, with their mouse pointers over it.

const words = (text: string | undefined) => (text ? `<p class="form-fill__text">${esc(text)}</p>` : '');
const SAMPLES: Partial<Record<FormItem['type'], string>> = { short: 'Short answer', paragraph: 'Long answer', date: 'A date', time: 'A time' };

function bodyOf(item: FormItem, scores: string): string {
  if (hasOptions(item.type)) {
    const mark = item.type === 'checkboxes' ? 'fa-regular fa-square' : 'fa-regular fa-circle';
    const lines = [...(item.options ?? []), ...(item.other ? ['Other…'] : [])];
    return `<ul class="form-look__options">${lines.map((option, i) => `<li>${item.type === 'dropdown' ? `${i + 1}.` : `<i class="${mark}" aria-hidden="true"></i>`} ${esc(option)}</li>`).join('')}</ul>`;
  }
  if (item.type === 'file') return `<div class="form-edit-sample">${(item.files?.max ?? 1) > 1 ? `Up to ${Math.min(MAX_FILES, item.files!.max)} files` : 'A file'}</div>`;
  if (item.type === 'score') return `<div class="form-edit-sample">${esc(scores)}</div>`;
  if (item.type === 'image') return '<figure class="form-image" data-image></figure>';
  return SAMPLES[item.type] ? `<div class="form-edit-sample">${SAMPLES[item.type]}</div>` : '';
}

export type FormViewer = { update: (form: LiveContents) => void; pointers: () => Pointers };

export function mountFormViewer(box: HTMLElement, imageUrl: ImageUrl): FormViewer {
  box.innerHTML = `<div class="form-main form-look"><section class="form-panel" data-form-panel="questions">
    <div class="form-card form-card--head" data-block="head"><h2 class="form-fill__title"></h2><div data-about></div></div>
    <ol class="form-items"></ol><section class="form-endings"></section><div data-foot hidden></div></section></div>`;
  const $ = (selector: string) => box.querySelector<HTMLElement>(selector)!;
  const panel = $('.form-panel');
  const list = $('ol');
  const endingsBox = $('.form-endings');
  let form: LiveContents | undefined;
  let look = '';
  let pointers: Pointers | undefined;

  // Only what changed is drawn again, so pictures don't flicker.
  const cards = new Map<string, { element: HTMLElement; drawn: string }>();
  const card = (id: string, tag: 'li' | 'div', attribute: string, className: string, html: string, image?: unknown, alt = ''): HTMLElement => {
    const drawn = JSON.stringify([className, html, image, alt]);
    const known = cards.get(id);
    if (known?.drawn === drawn) return known.element;
    const element = document.createElement(tag);
    element.className = `form-card ${className}`;
    element.setAttribute(attribute, id.slice(id.indexOf(':') + 1));
    element.innerHTML = html;
    const figure = element.querySelector('[data-image]');
    if (figure && image) {
      void imageUrl(image).then((src) => {
        if (!src) return;
        const picture = document.createElement('img');
        picture.src = src;
        picture.alt = alt;
        figure.replaceChildren(picture);
      });
    }
    cards.set(id, { element, drawn });
    return element;
  };

  const update = (next: LiveContents) => {
    form = next;
    const { items, settings } = next;
    const plan = planOf({ items, settings });
    const numbers = new Map(logicPages(items).map((page) => [page.id, page.number]));
    $('.form-fill__title').innerHTML = `${iconBeside(settings.icon)}${esc(next.title || 'Untitled form')}`;
    $('[data-about]').innerHTML = words(next.description);
    list.replaceChildren(...items.map((item) => {
      const score = (settings.scores ?? []).find(({ id }) => id === item.score);
      const label = item.type === 'section' ? `<div class="form-item__section-label">Page ${numbers.get(item.id) ?? ''}</div>` : '';
      const title = item.title || item.icon ? `<h3 class="form-fill__question">${iconBeside(item.icon)}${esc(item.title)}${item.required ? ' <span class="form-required">*</span>' : ''}</h3>` : item.type === 'image' || item.type === 'section' ? '' : `<h3 class="form-fill__question">${esc(typeLabel(item.type))}</h3>`;
      return card(`item:${item.id}`, 'li', 'data-item', `form-item form-item--${item.type}`, `${label}${title}${words(item.description)}${bodyOf(item, score ? scoreName(score) : 'A score')}`, item.image, item.alt);
    }));
    if (!items.length) list.innerHTML = '<li class="form-items__empty">This form has no questions yet.</li>';
    const own = settings.endings?.find(({ id }) => id === DEFAULT_ENDING);
    const others = (settings.endings ?? []).filter(({ id }) => id !== DEFAULT_ENDING);
    endingsBox.replaceChildren(...[{ ...own, id: DEFAULT_ENDING, heading: settings.thanksHeading, message: settings.confirmation }, ...others].map((ending) => card(
      `ending:${ending.id}`, 'div', 'data-ending', 'form-ending',
      `<div class="form-ending__label">${ending.id === DEFAULT_ENDING ? 'Ending' : `Ending: ${esc(endingName(plan.endings, ending.id))}`}</div><h3 class="form-fill__question">${esc(ending.heading || 'Thanks!')}</h3>${words(ending.message)}${ending.image ? '<figure class="form-image" data-image></figure>' : ''}${ending.button ? `<p class="form-edit-sample">Button: ${esc(ending.button.label || 'Continue')}</p>` : ''}`,
      ending.image, ending.alt,
    )));
    const styled = JSON.stringify([settings.look]);
    if (styled !== look) {
      look = styled;
      applyLook(panel, settings.look, imageUrl);
      showHeader($('.form-card--head'), settings.look, imageUrl);
      showFooter($('[data-foot]'), settings.look);
      void loadLookFonts(settings.look);
    }
    void hydrateIcons(box);
    pointers?.place();
  };
  return {
    update,
    pointers: () => pointers ??= mountPointers({
      main: $('.form-main'), tab: () => 'questions', moved: () => {},
      label: (id) => { const item = form?.items.find((entry) => entry.id === id); return item ? itemName(item) : ''; },
    }),
  };
}

// Follows it as others change it.
export function followForm({ show, pointers, ...following }: Following & { show: (title: string, who: string, form: LiveContents) => void; pointers: () => Pointers | undefined }) {
  followLive({
    ...following, kind: forms, noun: 'form',
    begin: (live, changed) => {
      const side = live.makeDoc();
      return {
        view: { show: changed, selected: () => undefined },
        draw: (who) => { const form = side.contents; show(form.title, who, form); },
        cursor: (cursor) => pointers()?.show(cursor),
        people: (ids) => pointers()?.keep(ids),
      };
    },
  });
}
