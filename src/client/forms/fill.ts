import { confirmDialog } from '../dialog.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { hydrateIcons } from '../icons/kit.ts';
import { endingBody, endingHeading } from './endingView.ts';
import { endingFor, hidesScores, keptUnsaved } from './hidden.ts';
import { type Ending, LOGIC_MAX, type LinkValue, type Outcome } from './logic.ts';
import { iconBeside } from './icons.ts';
import { celebrate, showFooter, showHeader } from './lookView.ts';
import {
  answerError, fileAccept, fileKindOf, fileKindsText, fittingAnswer, isQuestion, offeredOptions, withOptionIds, DEFAULT_SETTINGS, type Answer, type AnswerFile, type FormItem, type FormSettings,
} from './model.ts';
import { itemName, localDate, nextFrom, outcomeOf, pageName, planOf, scoreName, scoreText, targetText, walk, whenText } from './walk.ts';

// A form, ready to fill in: its header, one page at a time, and a Submit
// button on the last page. Used by the page people answer on and by the
// editor's preview. Files are only uploaded on submit, so a chosen file is
// kept as a File until then. The colors and fonts of its look are set by whoever
// shows it, on the element behind it (see lookView.ts).
//
// Every change follows the answers through the form's logic again (walk.ts),
// and updates the page in place, so nobody loses their place while typing.

export type PendingFile = File | AnswerFile;
// Only what's on the path the person ended up taking.
export type FillResult = { answers: Map<string, Answer>; files: Map<string, PendingFile[]>; ending: Ending; outcome?: Outcome; linkValues: LinkValue[]; sendCopy?: boolean };

export type FillOptions = {
  title: string;
  description: string;
  items: FormItem[];
  settings?: FormSettings;
  imageUrl: (blob: unknown) => Promise<string | undefined>;
  initial?: Map<string, Answer>;
  // What the form's link carried.
  linkValues?: LinkValue[];
  // Shown above the form (who's answering, or a preview notice).
  banner?: HTMLElement;
  submitLabel?: string;
  // Offers a copy by email beside Submit: to `email`, or, when the sign-in
  // can't say what it is, with a button to sign in again.
  copy?: { email?: string; checked?: boolean; signIn?: () => void };
  // Said on an ending that turns people away, after their answers not being sent.
  unsavedNote?: string;
  // Told when such an ending is shown.
  onUnsent?: () => void;
  // Told whenever an answer changes. Chosen files are in the answers as Files.
  onChange?: (answers: Map<string, Answer>) => void;
  // Trying the form out: this is said on its endings, and nothing is sent.
  tryOut?: string;
  // Says what happens next and why, for the form's owner.
  explain?: boolean;
  // Sends the answers; throws to show an error and stay on the form. An ending
  // that turns people away never gets here.
  onSubmit?: (result: FillResult, setStatus: (text: string) => void) => Promise<void>;
};

const fileLabel = (file: PendingFile, index: number) => (file instanceof File ? file.name : file.name || `File ${index + 1}`);
const fileSize = (bytes: number) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);

export const paragraphs = (text: string) => (text ? `<p class="form-fill__text">${esc(text)}</p>` : '');

export function mountFill(root: HTMLElement, options: FillOptions) {
  const { items, settings } = options;
  const plan = planOf({ items, settings });
  const { pages, branches } = plan;
  const hideScores = hidesScores(settings);
  // Whether an answer can change anything else on the page.
  const reacts = branches || plan.scores.some(({ parts }) => parts.length > 0);
  const links = new Map((options.linkValues || []).map(({ name, value }) => [name, value]));
  const answers = new Map<string, Answer>();
  const files = new Map<string, PendingFile[]>();
  for (const [id, given] of options.initial || []) {
    const item = items.find((entry) => entry.id === id);
    const answer = item && fittingAnswer(item, given);
    if (!answer) continue;
    answers.set(id, { ...answer, values: answer.values ? [...answer.values] : undefined });
    // A file chosen and not sent comes back as the File itself.
    if (given.files) files.set(id, given.files.map((f) => (f.file instanceof File ? f.file : f)));
  }
  // So what they chose is still found if its option is reworded meanwhile.
  const withIds = (id: string, given: Answer) => { const item = items.find((entry) => entry.id === id); return item ? withOptionIds(item, given) : given; };
  const report = () => {
    if (!options.onChange) return;
    const all = new Map([...answers].map(([id, given]) => [id, withIds(id, given)]));
    for (const [id, list] of files) all.set(id, { question: id, files: list.map((f) => (f instanceof File ? { file: f, name: f.name } : f)) });
    options.onChange(all);
  };
  const requiredCount = items.filter((item) => isQuestion(item) && item.required).length + plan.rules.filter((rule) => rule.then === 'require').length;
  const errors = new Map<string, string>();

  root.innerHTML = `
    <div class="form-fill">
      <div class="form-fill__banner" data-fill-banner></div>
      <header class="form-card form-card--head">
        <h1 class="form-fill__title">${iconBeside(settings?.icon)}${esc(options.title || 'Untitled form')}</h1>
        <div data-fill-about>${paragraphs(options.description)}
        ${requiredCount ? '<p class="form-fill__required-note"><span class="form-required" aria-hidden="true">*</span> Indicates a required question</p>' : ''}</div>
        <div data-fill-ending hidden></div>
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
  const follow = () => walk(plan, checked, undefined, links);
  let at = follow();
  let page = at.path[0];
  // A question as it is for this person: a rule may require it.
  const asked = (item: FormItem): FormItem => ({ ...item, required: at.required.has(item.id) || undefined });

  const showError = (item: FormItem, card: HTMLElement) => {
    const message = errors.get(item.id) || '';
    const box = card.querySelector<HTMLElement>('[data-fill-error]')!;
    box.innerHTML = message ? `<i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> ${esc(message)}` : '';
    card.classList.toggle('has-error', Boolean(message));
  };
  const recheck = (item: FormItem, card: HTMLElement) => {
    if (!errors.has(item.id)) return;
    const message = answerError(asked(item), checked(item));
    if (message) errors.set(item.id, message); else errors.delete(item.id);
    showError(item, card);
  };

  const questionInput = (item: FormItem, card: HTMLElement): HTMLElement => {
    const wrap = document.createElement('div');
    wrap.className = 'form-fill__input';
    const id = `q-${item.id}`;
    const a = answers.get(item.id);
    const changed = () => { if (reacts) update(); recheck(item, card); report(); };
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
        offeredOptions(item).forEach((option) => {
          const index = (item.options || []).indexOf(option);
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
        select.innerHTML = `<option value="">Choose</option>${offeredOptions(item).map((o) => `<option value="${(item.options || []).indexOf(o)}">${esc(o)}</option>`).join('')}`;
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
        hint.textContent = `${max === 1 ? 'One file' : `Up to ${max} files`}: ${fileKindsText(kinds)}. Each file can be as large as your account's host allows.`;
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
            if (reacts) update();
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
      card.innerHTML = `${item.title || item.icon ? `<h2 class="form-fill__item-title">${iconBeside(item.icon)}${esc(item.title)}</h2>` : ''}${paragraphs(item.description || '')}`;
      return card;
    }
    if (item.type === 'score') {
      const name = item.title || plan.scores.find(({ id }) => id === item.score)?.name || 'Score';
      card.innerHTML = `<p class="form-score"><span class="form-score__name">${iconBeside(item.icon)}${esc(name)}</span> <output class="form-score__value" data-fill-score></output></p>${paragraphs(item.description || '')}`;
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
      <${titleTag} class="form-fill__question" id="q-${esc(item.id)}-title"${titleTag === 'label' ? ` for="q-${esc(item.id)}"` : ''}>${iconBeside(item.icon)}<span data-fill-number></span>${esc(item.title || 'Untitled question')}<span class="form-required" data-fill-required aria-label="required" hidden> *</span></${titleTag}>
      ${item.description ? `<p class="form-fill__help">${esc(item.description)}</p>` : ''}
      <div data-fill-input></div>
      <p class="form-fill__error" data-fill-error role="alert"></p>`;
    card.querySelector('[data-fill-input]')!.replaceWith(questionInput(item, card));
    showError(item, card);
    return card;
  };

  const cards = new Map<string, HTMLElement>();

  // Follows the answers again, and shows what that changes on this page.
  const scoreOf = (id: string | undefined) => {
    const score = plan.scores.find((candidate) => candidate.id === id);
    const got = at.scores.find((result) => result.id === id);
    return score && got ? scoreText(score, got.value, got.max) : undefined;
  };
  const update = () => {
    at = follow();
    const next = nextFrom(at, page);
    for (const item of pages[page].items) {
      const card = cards.get(item.id)!;
      const visible = at.visible.has(item.id);
      card.hidden = !visible;
      if (!visible) { errors.delete(item.id); if (isQuestion(item)) showError(item, card); }
      if (item.type === 'score') {
        const text = hideScores ? undefined : scoreOf(item.score);
        card.hidden ||= text === undefined;
        const output = card.querySelector('[data-fill-score]')!;
        // Only when it changes, or it's read out again for every letter typed.
        if (output.textContent !== (text ?? '')) output.textContent = text ?? '';
      }
      if (!isQuestion(item)) continue;
      card.querySelector<HTMLElement>('[data-fill-required]')!.hidden = !at.required.has(item.id);
      card.querySelector('[data-fill-number]')!.textContent = settings?.numbers && visible ? `${at.seen.indexOf(item.id) + 1}. ` : '';
    }
    const sends = next.to === undefined && !keptUnsaved(settings, at.ending);
    form.querySelector('[data-fill-next]')!.textContent = sends ? options.submitLabel || settings?.submitLabel || 'Submit' : 'Next';
    form.querySelector<HTMLElement>('[data-fill-links]')!.hidden = !links.size || !sends;
    const copyBox = form.querySelector<HTMLElement>('[data-fill-copy]');
    if (copyBox) copyBox.hidden = !sends;
    const why = form.querySelector<HTMLElement>('[data-fill-why]');
    if (!why) return;
    const lead = next.to !== undefined ? pageName(pages[next.to]) : targetText(plan, { ending: at.ending.id });
    const hidden = pages[page].items.filter((item) => !at.visible.has(item.id)).map((item) => `“${itemName(item)}”`);
    why.innerHTML = `<i class="fa-solid fa-code-branch" aria-hidden="true"></i><span><strong>Next: ${esc(lead)}</strong> ${next.rule ? `because ${esc(whenText(next.rule, plan))}` : next.after !== undefined ? `as set after page ${pages[next.after].number}` : '(no rule changes this)'}${hidden.length ? `<br>Hidden on this page: ${esc(hidden.join(', '))}` : ''}${plan.scores.map((score) => `<br>${esc(scoreName(score))}: ${esc(scoreOf(score.id) ?? 'none on this path')}`).join('')}</span>`;
  };

  // How far along they are, on their own path. It can turn out longer as they
  // answer, but going on never moves the bar back.
  let reached = 0;
  const showProgress = (onward: boolean) => {
    if (!progress) return;
    const share = (at.path.indexOf(page) + 1) / at.path.length;
    reached = onward ? Math.max(reached, share) : share;
    const percent = Math.round(reached * 100);
    progress.setAttribute('aria-valuemax', String(branches ? 100 : pages.length));
    progress.setAttribute('aria-valuenow', String(branches ? percent : page + 1));
    progress.setAttribute('aria-valuetext', branches ? `${percent}%` : `Page ${page + 1} of ${pages.length}`);
    progress.querySelector('span')!.style.width = `${reached * 100}%`;
  };

  // Said by Submit: these came with the link, and they're sent too.
  const showLinks = () => { form.querySelector('[data-fill-links]')!.textContent = `Also sent: ${[...links].map(([name, value]) => `${name}: ${value}`).join(', ')}`; };

  // Kept while they go back and forth between pages.
  let wantsCopy = Boolean(options.copy?.checked);

  const render = (onward = false) => {
    const current = pages[page];
    form.replaceChildren();
    cards.clear();
    if (current.section) {
      const head = document.createElement('header');
      head.className = 'form-card form-card--section';
      head.innerHTML = `<h2>${iconBeside(current.section.icon)}${esc(current.section.title || 'Untitled page')}</h2>${paragraphs(current.section.description || '')}`;
      form.append(head);
    }
    for (const item of current.items) { const card = itemCard(item); cards.set(item.id, card); form.append(card); }
    if (options.explain && reacts) {
      const why = document.createElement('p');
      why.className = 'form-why';
      why.dataset.fillWhy = '';
      form.append(why);
    }
    const nav = document.createElement('div');
    nav.className = 'form-fill__nav';
    const position = at.path.indexOf(page);
    if (options.copy) {
      const box = document.createElement('div');
      box.className = 'form-fill__copy';
      box.dataset.fillCopy = '';
      if (options.copy.email) {
        box.innerHTML = `<label><input type="checkbox"> <span>Send a copy of my responses to my email <small>${esc(options.copy.email)}</small></span></label>`;
        const input = box.querySelector('input')!;
        input.checked = wantsCopy;
        input.addEventListener('change', () => { wantsCopy = input.checked; });
      } else {
        box.innerHTML = '<button type="button" class="form-link-button">Sign in again to email yourself a copy</button>';
        box.querySelector('button')!.addEventListener('click', () => options.copy!.signIn?.());
      }
      form.append(box);
    }
    nav.innerHTML = `
      ${position > 0 ? '<button type="button" class="button" data-fill-back>Back</button>' : ''}
      <button type="submit" class="button button--primary" data-fill-next></button>
      ${pages.length > 1 && !branches ? `<span class="form-fill__progress">Page ${page + 1} of ${pages.length}</span>` : ''}
      <span class="form-fill__status" data-fill-status role="status" aria-live="polite"></span>
      <p class="form-fill__links" data-fill-links hidden></p>
      <button type="button" class="form-link-button form-fill__clear" data-fill-clear>Clear form</button>`;
    form.append(nav);
    void hydrateIcons(root);
    showLinks();
    update();
    showProgress(onward);
    // What led here can't change on this page, so the way back can't either.
    nav.querySelector('[data-fill-back]')?.addEventListener('click', () => { page = at.path[position - 1]; render(); window.scrollTo(0, 0); });
    nav.querySelector('[data-fill-clear]')!.addEventListener('click', async () => {
      if (!await confirmDialog('This clears everything you have answered. This can\'t be undone.', { title: 'Clear the form?', confirmLabel: 'Clear form', danger: true })) return;
      answers.clear();
      files.clear();
      errors.clear();
      report();
      at = follow();
      page = at.path[0];
      render();
      window.scrollTo(0, 0);
    });
  };

  // Marks what's wrong on a page, and says which question to go to first.
  const check = (index: number): FormItem | undefined => {
    let first: FormItem | undefined;
    // Text and images have nothing to check, and no line for an error.
    for (const item of pages[index].items) {
      if (!isQuestion(item) || !at.visible.has(item.id)) continue;
      const message = answerError(asked(item), checked(item));
      if (message) { errors.set(item.id, message); first ??= item; } else errors.delete(item.id);
      const card = index === page ? cards.get(item.id) : undefined;
      if (card) showError(item, card);
    }
    return first;
  };
  const goTo = (item: FormItem) => {
    const card = cards.get(item.id);
    card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    card?.querySelector<HTMLElement>('input, textarea, select, button')?.focus({ preventScroll: true });
  };

  // An ending nothing was sent for. The form stays behind it, as it was.
  const showEnding = ({ ending, outcome, answers: given }: FillResult) => {
    const box = root.querySelector<HTMLElement>('[data-fill-ending]')!;
    const others = [form, progress, ...root.querySelectorAll<HTMLElement>('[data-fill-banner], [data-fill-about], .form-why--links')].filter((part) => part !== null);
    const heading = document.createElement('h2');
    heading.className = 'form-message__heading';
    heading.tabIndex = -1;
    heading.textContent = endingHeading(ending);
    const actions = document.createElement('p');
    actions.className = 'form-message__actions';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'button';
    back.textContent = 'Back to the questions';
    back.dataset.fillReturn = '';
    back.addEventListener('click', () => {
      box.hidden = true;
      for (const part of others) part.hidden = false;
      form.querySelector<HTMLElement>('[data-fill-next]')?.focus();
    });
    actions.append(back);
    box.replaceChildren(heading, endingBody(ending, options.imageUrl, { items, answers: given, seen: outcome?.seen, scores: outcome?.scores, settings }));
    const note = options.tryOut ?? (ending.unsaved ? options.unsavedNote : undefined);
    if (note) {
      const line = document.createElement('p');
      line.className = 'form-ending__note';
      line.textContent = note;
      box.append(line);
    }
    box.append(actions);
    for (const part of others) part.hidden = true;
    box.hidden = false;
    heading.focus({ preventScroll: true });
    root.scrollIntoView({ block: 'start' });
    if (ending.confetti) celebrate(settings?.look);
  };

  // Next and Submit check this page's answers first.
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (reacts) update();
    const wrong = check(page);
    if (wrong) { goTo(wrong); return; }
    const next = nextFrom(at, page);
    if (next.to !== undefined) { page = next.to; render(true); window.scrollTo(0, 0); return; }
    // The last look: every page on the way, in case one changed since.
    for (const index of at.path) {
      const missed = check(index);
      if (!missed) continue;
      page = index;
      render();
      goTo(missed);
      return;
    }
    const seen = new Set(at.seen);
    const only = <T>(all: Map<string, T>) => new Map([...all].filter(([id]) => seen.has(id)));
    const result: FillResult = {
      answers: new Map([...only(answers)].map(([id, given]) => [id, withIds(id, given)])), files: only(files), ending: at.ending,
      ...(reacts ? { outcome: outcomeOf(plan, at, localDate()) } : {}), ...(wantsCopy && options.copy?.email ? { sendCopy: true } : {}), linkValues: [...links].map(([name, value]) => ({ name, value })),
    };
    const unsaved = keptUnsaved(settings, at.ending);
    if (options.tryOut || unsaved || !options.onSubmit) {
      for (const [id, list] of result.files) result.answers.set(id, { question: id, files: list.map((file) => (file instanceof File ? { file, name: file.name } : file)) });
      showEnding({ ...result, ending: endingFor(settings ?? DEFAULT_SETTINGS, at.ending) });
      if (unsaved) options.onUnsent?.();
      return;
    }
    const button = form.querySelector<HTMLButtonElement>('[data-fill-next]')!;
    const status = form.querySelector<HTMLElement>('[data-fill-status]')!;
    button.disabled = true;
    status.classList.remove('is-error');
    void options.onSubmit(result, (text) => { status.textContent = text; }).catch((error: unknown) => {
      button.disabled = false;
      status.classList.add('is-error');
      status.textContent = error instanceof Error ? error.message : String(error);
    });
  });

  // Trying out what the form does with values from its link.
  if (options.explain && settings?.linkValues) {
    const box = document.createElement('fieldset');
    box.className = 'form-why form-why--links';
    box.innerHTML = '<legend>Values from the link</legend><p>Type what the form’s link would carry, to see what your rules do with it.</p>';
    for (const name of settings.linkValues) {
      const label = document.createElement('label');
      label.innerHTML = `<span>${esc(name)}</span> <input type="text" class="form-field" maxlength="${LOGIC_MAX.link}" autocomplete="off">`;
      label.querySelector('input')!.addEventListener('input', (event) => {
        const value = (event.target as HTMLInputElement).value.trim();
        if (value) links.set(name, value); else links.delete(name);
        showLinks();
        // Unlike an answer, it can change the way to the page they're on.
        at = follow();
        if (at.path.includes(page)) update(); else { page = at.path[0]; render(); }
      });
      box.append(label);
    }
    form.before(box);
  }
  render();
}
