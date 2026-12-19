// Dialogs that sit in the page, in place of the browser's alert, confirm and
// prompt pop-ups. Each one returns a promise, with the same answers as the
// browser's: confirmDialog gives true or false, promptDialog gives the text or
// null, and alertDialog resolves once it is closed. Escape, the Cancel button
// and a click on the backdrop all count as cancelling.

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

// The questions every page asks before signing out.
export const confirmSignOut = (accountLabel?: string) =>
  confirmDialog(accountLabel ? `You'll be signed out of ${accountLabel}.` : 'You\'ll be signed out of AT Drive.', { title: 'Sign out?', confirmLabel: 'Sign out' });

export const confirmUnsavedSignOut = () =>
  confirmDialog('Some changes are not saved yet. If you sign out now, they will be lost.', { title: 'Sign out anyway?', confirmLabel: 'Sign out anyway', danger: true });
