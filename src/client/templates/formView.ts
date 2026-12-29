import { mountFill } from '../forms/fill.ts';
import { iconBeside } from '../forms/icons.ts';
import { hydrateIcons } from '../icons/kit.ts';
import { applyLook, loadLookFonts, showHeader } from '../forms/lookView.ts';
import { type FormItem, type FormSettings, hasOptions, isQuestion } from '../forms/model.ts';
import { blobCid } from '../forms/spaces.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { pageText } from '../pageText.ts';
import { whenReady } from '../whenReady.ts';
import { FORM_STARTERS } from './formStarters.ts';
import { emptyThumb, type TemplateView } from './view.ts';

// How a form template looks: a form people can try, with nothing sent or
// saved, and its first questions on a card.

// More than fit on a card.
const THUMB_ITEMS = 6;

const text = (value: unknown) => (value ? `<span class="form-fill__text">${esc(String(value))}</span>` : '');
const mark = (item: FormItem) => (item.type === 'checkboxes' ? 'fa-regular fa-square' : 'fa-regular fa-circle');

// One item as a picture: no real fields, since the card is one link.
function picture(item: FormItem): string {
  const title = item.title || item.icon ? `<span class="form-fill__question">${iconBeside(item.icon)}${esc(item.title)}${item.required ? ' <span class="form-required">*</span>' : ''}</span>` : '';
  let body = '';
  if (item.type === 'choice' || item.type === 'checkboxes') {
    body = [...(item.options || []).slice(0, 8), ...(item.other ? ['Other'] : [])]
      .map((option) => `<span class="template-thumb__option"><i class="${mark(item)}"></i> ${esc(option)}</span>`).join('');
  } else if (hasOptions(item.type)) body = '<span class="template-thumb__field">Choose</span>';
  else if (item.type === 'score') body = '<span class="template-thumb__field">0</span>';
  else if (item.type === 'image') body = '<span class="template-thumb__box" data-thumb-image></span>';
  else if (isQuestion(item)) body = '<span class="template-thumb__field">Your answer</span>';
  return `<span class="form-card">${title}${text(item.description)}${body}</span>`;
}

export const formView: TemplateView = {
  starters: FORM_STARTERS,

  thumb: ({ title, body }, url) => {
    const thumb = emptyThumb('form');
    // Bodies always come through itemsFrom and settingsFrom (see templateFrom).
    const items = (body.items as FormItem[]).slice(0, THUMB_ITEMS);
    const { look, icon } = body.settings as FormSettings;
    const imageUrl = async (blob: unknown) => {
      const cid = blobCid(blob);
      return cid ? url(cid, 'image') : undefined;
    };
    applyLook(thumb, look, imageUrl);
    const page = document.createElement('span');
    page.className = 'template-thumb__form';
    page.innerHTML = `<span class="form-card form-card--head"><span class="form-fill__title">${iconBeside(icon)}${esc(title)}</span>${text(body.description)}</span>${items.map(picture).join('')}`;
    showHeader(page.querySelector<HTMLElement>('.form-card--head')!, look, imageUrl, false);
    const boxes = [...page.querySelectorAll('[data-thumb-image]')];
    items.filter((item) => item.type === 'image').forEach((item, index) => {
      const cid = blobCid(item.image);
      if (cid) void url(cid, 'image').then((src) => { if (src) boxes[index].innerHTML = `<img src="${esc(src)}" alt="">`; }, () => {});
    });
    thumb.append(page);
    void hydrateIcons(thumb);
    return thumb;
  },

  show: async (container, { title, body }, url) => {
    const settings = body.settings as FormSettings;
    const imageUrl = async (blob: unknown) => {
      const cid = blobCid(blob);
      return cid ? url(cid, 'image') : undefined;
    };
    applyLook(container, settings.look, imageUrl);
    mountFill(container, {
      title,
      description: String(body.description),
      items: body.items as FormItem[],
      settings,
      imageUrl,
      tryOut: pageText('not-sent'),
    });
    // Their names have to be known before anything can wait for the fonts.
    await loadLookFonts(settings.look);
    await whenReady(container);
  },
};
