// Dialogs that sit in the page, in place of the browser's alert, confirm and
// prompt pop-ups. Each one returns a promise, with the same answers as the
// browser's: confirmDialog gives true or false, promptDialog gives the text or
// null, and alertDialog resolves once it is closed. Escape, the Cancel button
// and a click on the backdrop all count as cancelling.
import { CATEGORIES, cleanTags, type Listing, TAGS_MAX } from '../shared/listing.ts';

type DialogOptions = {
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Styles the confirm button as destructive and starts with Cancel focused. */
  danger?: boolean;
};

type PromptOptions = DialogOptions & { placeholder?: string; inputMode?: HTMLInputElement['inputMode'] };

let counter = 0;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function button(label: string, className: string, type: 'button' | 'submit' = 'button') {
  const element = make('button', `button ${className}`.trim(), label);
  element.type = type;
  return element;
}

// Opens a modal dialog and resolves with whatever `finish` was given, or with
// `cancelled` if it closed any other way. `build` fills the card and returns
// the element to focus first.
function open<T>(cancelled: T, options: DialogOptions, build: (card: HTMLElement, finish: (value: T) => void, ids: { title?: string; message: string }) => HTMLElement | undefined, message: string): Promise<T> {
  return new Promise((resolve) => {
    const id = `app-dialog-${counter += 1}`;
    const dialog = make('dialog', 'doc-dialog app-dialog');
    const card = make('div', 'doc-dialog__card');
    dialog.append(card);
    let result = cancelled;
    const finish = (value: T) => { result = value; dialog.close(); };

    if (options.title) {
      const heading = make('h1', '', options.title);
      heading.id = `${id}-title`;
      card.append(heading);
      dialog.setAttribute('aria-labelledby', heading.id);
    }
    const text = make('p', 'app-dialog__message', message);
    text.id = `${id}-message`;
    dialog.setAttribute(options.title ? 'aria-describedby' : 'aria-labelledby', text.id);
    card.append(text);

    const focus = build(card, finish, { title: options.title ? `${id}-title` : undefined, message: text.id });
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
    document.body.append(dialog);
    dialog.showModal();
    focus?.focus();
    if (focus instanceof HTMLInputElement) focus.select();
  });
}

export function confirmDialog(message: string, options: DialogOptions = {}): Promise<boolean> {
  return open<boolean>(false, options, (card, finish) => {
    const actions = make('div', 'doc-dialog__actions');
    const cancel = button(options.cancelLabel ?? 'Cancel', '');
    const confirm = button(options.confirmLabel ?? 'OK', options.danger ? 'app-dialog__danger' : 'button--primary');
    cancel.addEventListener('click', () => finish(false));
    confirm.addEventListener('click', () => finish(true));
    actions.append(cancel, confirm);
    card.append(actions);
    return options.danger ? cancel : confirm;
  }, message);
}

export function alertDialog(message: string, options: DialogOptions = {}): Promise<void> {
  return open<void>(undefined, options, (card, finish) => {
    const actions = make('div', 'doc-dialog__actions');
    const ok = button(options.confirmLabel ?? 'OK', 'button--primary');
    ok.addEventListener('click', () => finish());
    actions.append(ok);
    card.append(actions);
    return ok;
  }, message);
}

export function promptDialog(message: string, value = '', options: PromptOptions = {}): Promise<string | null> {
  return open<string | null>(null, options, (card, finish, ids) => {
    const form = make('form', 'app-dialog__form');
    const input = make('input', 'app-dialog__input');
    input.type = 'text';
    input.value = value;
    input.autocomplete = 'off';
    input.spellcheck = false;
    if (options.placeholder) input.placeholder = options.placeholder;
    if (options.inputMode) input.inputMode = options.inputMode;
    input.setAttribute('aria-labelledby', ids.message);
    const actions = make('div', 'doc-dialog__actions');
    const cancel = button(options.cancelLabel ?? 'Cancel', '');
    const confirm = button(options.confirmLabel ?? 'OK', 'button--primary', 'submit');
    cancel.addEventListener('click', () => finish(null));
    form.addEventListener('submit', (event) => { event.preventDefault(); finish(input.value); });
    actions.append(cancel, confirm);
    form.append(input, actions);
    card.append(form);
    return input;
  }, message);
}

// A question with more than one way to go ahead: resolves with the chosen
// value, or undefined if cancelled. Cancel is focused first.
export function choiceDialog<T extends string>(message: string, choices: Array<{ value: T; label: string; danger?: boolean }>, options: DialogOptions = {}): Promise<T | undefined> {
  return open<T | undefined>(undefined, options, (card, finish) => {
    const actions = make('div', 'doc-dialog__actions app-dialog__choices');
    const cancel = button(options.cancelLabel ?? 'Cancel', '');
    cancel.addEventListener('click', () => finish(undefined));
    actions.append(cancel);
    for (const choice of choices) {
      const pick = button(choice.label, choice.danger ? 'app-dialog__danger' : '');
      pick.addEventListener('click', () => finish(choice.value));
      actions.append(pick);
    }
    card.append(actions);
    return cancel;
  }, message);
}

// Asks for a name and an optional description, and for one of `choices` if
// there are any (the first is picked to start with), and offers a checkbox if
// `check` is given (off to start with). The name can't be empty.
export type Details = { title: string; description: string; choice?: string; checked: boolean };
export type DetailsOptions = DialogOptions & {
  titleMax: number;
  descriptionMax: number;
  choices?: { legend: string; options: Array<{ value: string; label: string; hint?: string }> };
  check?: { label: string; hint?: string };
};
export function detailsDialog(message: string, value: { title: string; description: string }, options: DetailsOptions): Promise<Details | null> {
  return open<Details | null>(null, options, (card, finish, ids) => {
    const form = make('form', 'app-dialog__form');
    const field = (label: string, input: HTMLInputElement | HTMLTextAreaElement, max: number, initial: string) => {
      const row = make('label', 'app-dialog__field');
      input.className = 'app-dialog__input';
      input.maxLength = max;
      input.value = initial;
      input.autocomplete = 'off';
      row.append(make('span', '', label), input);
      return row;
    };
    const name = make('input', '');
    name.type = 'text';
    name.required = true;
    const description = make('textarea', '');
    description.rows = 3;
    const actions = make('div', 'doc-dialog__actions');
    const cancel = button(options.cancelLabel ?? 'Cancel', '');
    const confirm = button(options.confirmLabel ?? 'Save', 'button--primary', 'submit');
    cancel.addEventListener('click', () => finish(null));
    name.addEventListener('input', () => name.setCustomValidity(''));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!name.value.trim()) { name.setCustomValidity('Enter a name.'); name.reportValidity(); return; }
      const choice = form.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value;
      const checked = Boolean(form.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked);
      finish({ title: name.value.trim(), description: description.value.trim(), checked, ...(choice ? { choice } : {}) });
    });
    actions.append(cancel, confirm);
    form.append(field('Name', name, options.titleMax, value.title), field('Description (optional)', description, options.descriptionMax, value.description));
    if (options.choices) form.append(choiceFields(options.choices));
    if (options.check) {
      const box = make('div', 'app-dialog__options');
      box.append(optionRow('checkbox', options.check).row);
      form.append(box);
    }
    form.append(actions);
    form.setAttribute('aria-describedby', ids.message);
    card.append(form);
    return name;
  }, message);
}

// How a published template shows in the marketplace (shared/templates.ts).
// Resolves with null if cancelled.
export function listingDialog(message: string, value: Listing, options: DialogOptions = {}): Promise<Listing | null> {
  return open<Listing | null>(null, options, (card, finish) => {
    const form = make('form', 'app-dialog__form');
    const list = optionRow('checkbox', { label: 'List it in the template marketplace', hint: 'People can find it there. Without this, they need its link.' });
    list.input.checked = value.listed;
    const box = make('div', 'app-dialog__options');
    box.append(list.row);
    const field = (label: string, input: HTMLElement) => {
      const row = make('label', 'app-dialog__field');
      input.className = 'app-dialog__input';
      row.append(make('span', '', label), input);
      return row;
    };
    const category = make('select', '');
    for (const [id, name] of [['', 'None'], ...Object.entries(CATEGORIES)]) {
      const option = make('option', '', name);
      option.value = id;
      category.append(option);
    }
    category.value = value.category;
    const tags = make('input', '');
    tags.type = 'text';
    tags.autocomplete = 'off';
    tags.maxLength = 300;
    tags.placeholder = 'meeting, weekly, team';
    tags.value = value.tags.join(', ');
    const about = make('div', '');
    about.append(field('Category', category), field(`Tags, up to ${TAGS_MAX}, with commas between`, tags));
    const show = () => { about.hidden = !list.input.checked; };
    list.input.addEventListener('change', show);
    show();
    const actions = make('div', 'doc-dialog__actions');
    const cancel = button(options.cancelLabel ?? 'Cancel', '');
    const confirm = button(options.confirmLabel ?? 'Save', 'button--primary', 'submit');
    cancel.addEventListener('click', () => finish(null));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      finish({ listed: list.input.checked, category: category.value, tags: cleanTags(tags.value.split(',')) });
    });
    actions.append(cancel, confirm);
    form.append(box, about, actions);
    card.append(form);
    return confirm;
  }, message);
}

function optionRow(type: 'radio' | 'checkbox', { label, hint }: { label: string; hint?: string }) {
  const row = make('label', 'app-dialog__option');
  const input = make('input', '');
  input.type = type;
  const text = make('span', '');
  text.append(make('span', '', label));
  if (hint) text.append(make('small', '', hint));
  row.append(input, text);
  return { row, input };
}

function choiceFields({ legend, options }: NonNullable<DetailsOptions['choices']>) {
  const set = make('fieldset', 'app-dialog__options');
  set.append(make('legend', '', legend));
  options.forEach((option, index) => {
    const { row, input } = optionRow('radio', option);
    input.name = 'details-choice';
    input.value = option.value;
    input.checked = index === 0;
    set.append(row);
  });
  return set;
}

// Shows a link with a button that copies it.
export function linkDialog(message: string, url: string, options: DialogOptions = {}): Promise<void> {
  return open<void>(undefined, options, (card, finish, ids) => {
    const input = make('input', 'app-dialog__input');
    input.type = 'text';
    input.readOnly = true;
    input.value = url;
    input.setAttribute('aria-labelledby', ids.message);
    input.addEventListener('focus', () => input.select());
    const status = make('p', 'app-dialog__note');
    status.setAttribute('role', 'status');
    const actions = make('div', 'doc-dialog__actions');
    const done = button('Done', '');
    const copy = button('Copy link', 'button--primary');
    done.addEventListener('click', () => finish());
    copy.addEventListener('click', () => {
      void navigator.clipboard.writeText(url).then(
        () => { status.textContent = 'Link copied.'; },
        () => { status.textContent = 'Couldn\'t copy it. Select the link above and copy it yourself.'; input.focus(); },
      );
    });
    actions.append(done, copy);
    card.append(input, status, actions);
    return copy;
  }, message);
}

// A message at the bottom of the page that goes away by itself, with an
// optional link or button. It waits while the pointer or focus is on it.
// `closed` runs once when it goes, however that happens (its time is up, it's
// closed, or another takes its place), except when its button was pressed.
let closeToast: (() => void) | undefined;
export function toast(message: string, action?: { label: string; href: string } | { label: string; run: () => void }, closed?: () => void) {
  closeToast?.();
  const box = make('div', 'app-toast');
  box.setAttribute('role', 'status');
  document.body.append(box);
  box.append(make('span', '', message));
  let timer = 0;
  const end = (acted = false) => {
    if (closeToast !== dismiss) return;
    closeToast = undefined;
    window.clearTimeout(timer);
    box.remove();
    if (!acted) closed?.();
  };
  const dismiss = () => end();
  closeToast = dismiss;
  if (action && 'href' in action) {
    const anchor = make('a', '', action.label);
    anchor.href = action.href;
    anchor.target = '_blank';
    anchor.rel = 'noopener';
    box.append(anchor);
  } else if (action) {
    const press = make('button', 'app-toast__action', action.label);
    press.type = 'button';
    press.addEventListener('click', () => { end(true); action.run(); });
    box.append(press);
  }
  const close = make('button', 'app-toast__close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
  close.addEventListener('click', dismiss);
  box.append(close);
  const start = () => { window.clearTimeout(timer); timer = window.setTimeout(dismiss, 10_000); };
  const hold = () => window.clearTimeout(timer);
  box.addEventListener('pointerenter', hold);
  box.addEventListener('pointerleave', start);
  box.addEventListener('focusin', hold);
  box.addEventListener('focusout', start);
  start();
}

// The questions every page asks before signing out.
export const confirmSignOut = (accountLabel?: string) =>
  confirmDialog(accountLabel ? `You'll be signed out of ${accountLabel}.` : 'You\'ll be signed out of AT Drive.', { title: 'Sign out?', confirmLabel: 'Sign out' });

export const confirmUnsavedSignOut = () =>
  confirmDialog('Some changes are not saved yet. If you sign out now, they will be lost.', { title: 'Sign out anyway?', confirmLabel: 'Sign out anyway', danger: true });
