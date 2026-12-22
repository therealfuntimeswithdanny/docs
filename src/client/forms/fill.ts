import { confirmDialog } from '../dialog.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { showFooter, showHeader } from './lookView.ts';
import {
  answerError, fileAccept, fileKindOf, fileKindsText, isQuestion, pagesOf, type Answer, type AnswerFile, type FormItem, type FormSettings,
} from './model.ts';

// A form, ready to fill in: its header, one page at a time, and a Submit
// button on the last page. Used by the page people answer on and by the
// editor's preview. Files are only uploaded on submit, so a chosen file is
// kept as a File until then. The colors and fonts of its look are set by whoever
// shows it, on the element behind it (see lookView.ts).

export type PendingFile = File | AnswerFile;
export type FillResult = { answers: Map<string, Answer>; files: Map<string, PendingFile[]> };

export type FillOptions = {
  title: string;
  description: string;
  items: FormItem[];
  settings?: FormSettings;
  imageUrl: (blob: unknown) => Promise<string | undefined>;
  initial?: Map<string, Answer>;
  // Shown above the form (who's answering, or a preview notice).
  banner?: HTMLElement;
  submitLabel?: string;
  // Sends the answers; throws to show an error and stay on the form.
  onSubmit: (result: FillResult, setStatus: (text: string) => void) => Promise<void>;
};

const fileLabel = (file: PendingFile, index: number) => (file instanceof File ? file.name : file.name || `File ${index + 1}`);
const fileSize = (bytes: number) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);

export const paragraphs = (text: string) => (text ? `<p class="form-fill__text">${esc(text)}</p>` : '');

export function mountFill(root: HTMLElement, options: FillOptions) {
  const { items, settings } = options;
  const pages = pagesOf(items);
  const answers = new Map<string, Answer>();
  const files = new Map<string, PendingFile[]>();
  for (const [id, answer] of options.initial || []) {
    answers.set(id, { ...answer, values: answer.values ? [...answer.values] : undefined });
    if (answer.files) files.set(id, [...answer.files]);
  }
  const requiredCount = items.filter((item) => isQuestion(item) && item.required).length;
  const numbers = new Map(settings?.numbers ? items.filter(isQuestion).map((item, index) => [item.id, index + 1]) : []);
  let page = 0;
  const errors = new Map<string, string>();

  root.innerHTML = `
    <div class="form-fill">
      <div class="form-fill__banner" data-fill-banner></div>
      <header class="form-card form-card--head">
        <h1 class="form-fill__title">${esc(options.title || 'Untitled form')}</h1>
        ${paragraphs(options.description)}
        ${requiredCount ? '<p class="form-fill__required-note"><span class="form-required" aria-hidden="true">*</span> Indicates a required question</p>' : ''}
      </header>
      ${settings?.progressBar && pages.length > 1 ? '<div class="form-progress" data-fill-progress role="progressbar" aria-label="Progress" aria-valuemin="1"><span></span></div>' : ''}
      <form class="form-fill__page" data-fill-form novalidate></form>
      <div data-fill-foot></div>
    </div>`;
  if (options.banner) root.querySelector('[data-fill-banner]')!.append(options.banner);
  showHeader(root.querySelector<HTMLElement>('.form-card--head')!, settings?.look, options.imageUrl);
  showFooter(root.querySelector<HTMLElement>('[data-fill-foot]')!, settings?.look);
  const form = root.querySelector<HTMLFormElement>('[data-fill-form]')!;
  const progress = root.querySelector<HTMLElement>('[data-fill-progress]');

  const answer = (id: string): Answer => {
    let a = answers.get(id);
    if (!a) { a = { question: id }; answers.set(id, a); }
    return a;
  };
  // What answerError sees for a file question: the chosen files.
  const checked = (item: FormItem) => (item.type === 'file' ? { question: item.id, files: (files.get(item.id) || []).map((f) => (f instanceof File ? { file: f, name: f.name } : f)) } : answers.get(item.id));

  const showError = (item: FormItem, card: HTMLElement) => {
    const message = errors.get(item.id) || '';
    const box = card.querySelector<HTMLElement>('[data-fill-error]')!;
    box.innerHTML = message ? `<i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> ${esc(message)}` : '';
    card.classList.toggle('has-error', Boolean(message));
  };
  const recheck = (item: FormItem, card: HTMLElement) => {
    if (!errors.has(item.id)) return;
    const message = answerError(item, checked(item));
    if (message) errors.set(item.id, message); else errors.delete(item.id);
    showError(item, card);
  };

  const questionInput = (item: FormItem, card: HTMLElement): HTMLElement => {
    const wrap = document.createElement('div');
    wrap.className = 'form-fill__input';
    const id = `q-${item.id}`;
    const a = answers.get(item.id);
    const changed = () => recheck(item, card);
    switch (item.type) {
      case 'short':
      case 'paragraph': {
        const input = document.createElement(item.type === 'short' ? 'input' : 'textarea') as HTMLInputElement | HTMLTextAreaElement;
        input.id = id;
        input.className = item.type === 'short' ? 'form-field' : 'form-field form-field--area';
        input.placeholder = 'Your answer';
        if (input instanceof HTMLInputElement) {
          const format = item.validation?.format;
          input.type = format === 'email' ? 'email' : format === 'url' ? 'url' : 'text';
          if (format === 'number') input.inputMode = 'decimal';
        } else input.rows = 3;
        if (item.validation?.maxLength) input.maxLength = item.validation.maxLength;
        input.value = a?.value ?? '';
        input.addEventListener('input', () => {
          answer(item.id).value = input.value;
          if (input instanceof HTMLTextAreaElement) { input.style.height = 'auto'; input.style.height = `${input.scrollHeight}px`; }
          changed();
        });
        wrap.append(input);
        break;
      }
      case 'choice':
      case 'checkboxes': {
        const multi = item.type === 'checkboxes';
        const group = document.createElement('div');
        group.className = 'form-options';
        group.setAttribute('role', multi ? 'group' : 'radiogroup');
        group.setAttribute('aria-labelledby', `${id}-title`);
        (item.options || []).forEach((option, index) => {
          const label = document.createElement('label');
          label.className = 'form-option';
          label.innerHTML = `<input type="${multi ? 'checkbox' : 'radio'}" name="${esc(id)}" value="${index}"><span>${esc(option)}</span>`;
          const box = label.querySelector('input')!;
          box.checked = multi ? Boolean(a?.values?.includes(option)) : a?.value === option;
          box.addEventListener('change', () => {
            const ans = answer(item.id);
            if (multi) {
              const set = new Set(ans.values || []);
              if (box.checked) set.add(option); else set.delete(option);
              ans.values = (item.options || []).filter((o) => set.has(o));
            } else {
              ans.value = option;
              if (otherText) otherText.value = '';
              delete ans.other;
            }
            changed();
          });
          group.append(label);
        });
        let otherText: HTMLInputElement | undefined;
        if (item.other) {
          const label = document.createElement('label');
          label.className = 'form-option form-option--other';
          label.innerHTML = `<input type="${multi ? 'checkbox' : 'radio'}" name="${esc(id)}" value="other"><span>Other:</span><input type="text" class="form-field form-field--inline" aria-label="Other">`;
          const [box, text] = [...label.querySelectorAll('input')];
          otherText = text;
          text.value = a?.other ?? '';
          box.checked = Boolean(a?.other);
          const sync = () => {
            const ans = answer(item.id);
            if (box.checked) { ans.other = text.value; if (!multi) delete ans.value; } else delete ans.other;
            changed();
          };
          box.addEventListener('change', () => { sync(); if (box.checked) text.focus(); });
          text.addEventListener('input', () => { box.checked = text.value.length > 0 || box.checked; sync(); });
          group.append(label);
        }
        if (!multi && !item.required) {
          const clear = document.createElement('button');
          clear.type = 'button';
          clear.className = 'form-link-button';
          clear.textContent = 'Clear selection';
          clear.addEventListener('click', () => {
            group.querySelectorAll<HTMLInputElement>('input[type="radio"]').forEach((box) => { box.checked = false; });
            if (otherText) otherText.value = '';
            answers.delete(item.id);
            changed();
          });
          wrap.append(group, clear);
        } else wrap.append(group);
        break;
      }
      case 'dropdown': {
        const select = document.createElement('select');
        select.id = id;
        select.className = 'form-field form-field--select';
        select.innerHTML = `<option value="">Choose</option>${(item.options || []).map((o, i) => `<option value="${i}">${esc(o)}</option>`).join('')}`;
        const current = (item.options || []).indexOf(a?.value ?? '');
        select.value = current >= 0 ? String(current) : '';
        select.addEventListener('change', () => {
          if (select.value === '') answers.delete(item.id);
          else answer(item.id).value = (item.options || [])[Number(select.value)];
          changed();
        });
        wrap.append(select);
        break;
      }
      case 'date':
      case 'time': {
        const input = document.createElement('input');
        input.id = id;
        input.type = item.type;
        input.className = 'form-field form-field--short';
        input.value = a?.value ?? '';
        input.addEventListener('input', () => { answer(item.id).value = input.value; changed(); });
        wrap.append(input);
        break;
      }
      case 'file': {
        const kinds = item.files?.types || ['image', 'video', 'document'];
        const max = item.files?.max ?? 1;
        const list = document.createElement('ul');
        list.className = 'form-files';
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.hidden = true;
        picker.accept = fileAccept(kinds);
        picker.multiple = max > 1;
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'button';
        add.id = id;
        add.innerHTML = '<i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i> Add file';
        const hint = document.createElement('p');
        hint.className = 'form-fill__hint';
        hint.textContent = `${max === 1 ? 'One file' : `Up to ${max} files`}: ${fileKindsText(kinds)}. Each file can be as large as your PDS allows.`;
        const render = () => {
          const chosen = files.get(item.id) || [];
          list.replaceChildren(...chosen.map((file, index) => {
            const li = document.createElement('li');
            li.className = 'form-files__item';
            li.innerHTML = `<i class="fa-solid fa-paperclip" aria-hidden="true"></i><span></span><button type="button" class="form-icon-button" aria-label="Remove"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`;
            li.querySelector('span')!.textContent = `${fileLabel(file, index)}${file instanceof File ? ` (${fileSize(file.size)})` : ''}`;
            li.querySelector('button')!.addEventListener('click', () => {
              files.set(item.id, chosen.filter((_f, i) => i !== index));
              render();
              changed();
            });
            return li;
          }));
          add.hidden = chosen.length >= max;
        };
        add.addEventListener('click', () => picker.click());
        picker.addEventListener('change', () => {
          const chosen = files.get(item.id) || [];
          const picked = [...(picker.files || [])];
          picker.value = '';
          const rejected = picked.filter((file) => !kinds.includes(fileKindOf(file) as never));
          const accepted = picked.filter((file) => !rejected.includes(file));
          files.set(item.id, [...chosen, ...accepted].slice(0, max));
          render();
          if (rejected.length) {
            errors.set(item.id, `This question takes ${fileKindsText(kinds)}.`);
            showError(item, card);
          } else changed();
        });
        render();
        wrap.append(list, add, picker, hint);
        break;
      }
      default:
        break;
    }
    return wrap;
  };

  const itemCard = (item: FormItem): HTMLElement => {
    const card = document.createElement('section');
    card.className = `form-card form-card--${item.type}`;
    card.dataset.item = item.id;
    if (item.type === 'text') {
      card.innerHTML = `${item.title ? `<h2 class="form-fill__item-title">${esc(item.title)}</h2>` : ''}${paragraphs(item.description || '')}`;
      return card;
    }
    if (item.type === 'image') {
      card.innerHTML = `${item.title ? `<h2 class="form-fill__item-title">${esc(item.title)}</h2>` : ''}<figure class="form-image"><span class="form-image__loading"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i></span></figure>`;
      const figure = card.querySelector('figure')!;
      void options.imageUrl(item.image).then((url) => {
        if (!url) { figure.innerHTML = '<span class="form-image__missing">This image could not be loaded.</span>'; return; }
        const img = document.createElement('img');
        img.src = url;
        img.alt = item.alt || '';
        figure.replaceChildren(img);
      });
      return card;
    }
    const titleTag = item.type === 'choice' || item.type === 'checkboxes' || item.type === 'file' ? 'span' : 'label';
    card.innerHTML = `
      <${titleTag} class="form-fill__question" id="q-${esc(item.id)}-title"${titleTag === 'label' ? ` for="q-${esc(item.id)}"` : ''}>${numbers.has(item.id) ? `${numbers.get(item.id)}. ` : ''}${esc(item.title || 'Untitled question')}${item.required ? ' <span class="form-required" aria-label="required">*</span>' : ''}</${titleTag}>
      ${item.description ? `<p class="form-fill__help">${esc(item.description)}</p>` : ''}
      <div data-fill-input></div>
      <p class="form-fill__error" data-fill-error role="alert"></p>`;
    card.querySelector('[data-fill-input]')!.replaceWith(questionInput(item, card));
    showError(item, card);
    return card;
  };

  const render = () => {
    const current = pages[page];
    form.replaceChildren();
    if (current.section) {
      const head = document.createElement('header');
      head.className = 'form-card form-card--section';
      head.innerHTML = `<h2>${esc(current.section.title || 'Untitled section')}</h2>${paragraphs(current.section.description || '')}`;
      form.append(head);
    }
    for (const item of current.items) form.append(itemCard(item));
    const nav = document.createElement('div');
    nav.className = 'form-fill__nav';
    const last = page === pages.length - 1;
    if (progress) {
      progress.setAttribute('aria-valuemax', String(pages.length));
      progress.setAttribute('aria-valuenow', String(page + 1));
      progress.setAttribute('aria-valuetext', `Page ${page + 1} of ${pages.length}`);
      progress.querySelector('span')!.style.width = `${((page + 1) / pages.length) * 100}%`;
    }
    nav.innerHTML = `
      ${page > 0 ? '<button type="button" class="button" data-fill-back>Back</button>' : ''}
      <button type="submit" class="button button--primary" data-fill-next>${last ? esc(options.submitLabel || settings?.submitLabel || 'Submit') : 'Next'}</button>
      ${pages.length > 1 ? `<span class="form-fill__progress">Page ${page + 1} of ${pages.length}</span>` : ''}
      <span class="form-fill__status" data-fill-status role="status" aria-live="polite"></span>
      <button type="button" class="form-link-button form-fill__clear" data-fill-clear>Clear form</button>`;
    form.append(nav);
    nav.querySelector('[data-fill-back]')?.addEventListener('click', () => { page -= 1; render(); window.scrollTo(0, 0); });
    nav.querySelector('[data-fill-clear]')!.addEventListener('click', async () => {
      if (!await confirmDialog('This clears everything you have answered. This can\'t be undone.', { title: 'Clear the form?', confirmLabel: 'Clear form', danger: true })) return;
      answers.clear();
      files.clear();
      errors.clear();
      page = 0;
      render();
      window.scrollTo(0, 0);
    });
  };

  // Next and Submit check this page's answers first.
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    let firstBad: HTMLElement | undefined;
    // Text and images have nothing to check, and no line for an error.
    for (const item of pages[page].items.filter(isQuestion)) {
      const message = answerError(item, checked(item));
      if (message) errors.set(item.id, message); else errors.delete(item.id);
      const card = form.querySelector<HTMLElement>(`[data-item="${CSS.escape(item.id)}"]`);
      if (card) { showError(item, card); if (message && !firstBad) firstBad = card; }
    }
    if (firstBad) {
      firstBad.scrollIntoView({ block: 'center', behavior: 'smooth' });
      firstBad.querySelector<HTMLElement>('input, textarea, select, button')?.focus({ preventScroll: true });
      return;
    }
    if (page < pages.length - 1) { page += 1; render(); window.scrollTo(0, 0); return; }
    const button = form.querySelector<HTMLButtonElement>('[data-fill-next]')!;
    const status = form.querySelector<HTMLElement>('[data-fill-status]')!;
    button.disabled = true;
    status.classList.remove('is-error');
    void options.onSubmit({ answers, files }, (text) => { status.textContent = text; }).catch((error: unknown) => {
      button.disabled = false;
      status.classList.add('is-error');
      status.textContent = error instanceof Error ? error.message : String(error);
    });
  });

  render();
}
