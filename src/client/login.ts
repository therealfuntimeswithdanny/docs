import { wireAltSignIn } from './altSignIn.ts';
import { signIn } from './auth.ts';
import { cdnAvatar } from '../shared/cdn.ts';
import { draftEscapeHtml as esc } from './html.ts';
import { errorMessage } from './store.ts';

// The sign-in page at /app/login: a handle field that suggests accounts as
// you type, then AT Protocol OAuth. `next` is where to go once signed in.

const TYPEAHEAD_URL = 'https://typeahead.waow.tech/xrpc/tech.waow.typeahead.searchActors';
const TYPEAHEAD_CLIENT = 'coffeencode.cc';
const SUGGESTION_LIMIT = 8;

type Actor = { did: string; handle: string; displayName?: string; avatar?: string };

const thumbnail = (avatar: string | undefined) => avatar?.replace('/img/avatar/', '/img/avatar_thumbnail/');

async function searchActors(query: string, signal: AbortSignal): Promise<Actor[]> {
  const url = `${TYPEAHEAD_URL}?${new URLSearchParams({ q: query, limit: String(SUGGESTION_LIMIT) })}`;
  const response = await fetch(url, { signal, headers: { 'X-Client': TYPEAHEAD_CLIENT }, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) return [];
  const payload = await response.json() as { actors?: unknown[] };
  return (payload.actors || []).flatMap((raw) => {
    const actor = raw as Partial<Actor> | null;
    if (!actor || typeof actor.did !== 'string' || !actor.did.startsWith('did:') || typeof actor.handle !== 'string') return [];
    return [{
      did: actor.did,
      handle: actor.handle,
      displayName: typeof actor.displayName === 'string' && actor.displayName.trim() ? actor.displayName.trim() : undefined,
      avatar: cdnAvatar(actor.avatar),
    }];
  });
}

// Which wording the page shows. Every variant's text is in the page's HTML
// (public/app/login.html, and public/app/respond.html for 'respond'):
// - full: signing in to AT Drive.
// - forms: signing in only to answer forms, with the smaller scope
//   (RESPONDENT_SCOPE).
// - respond: signing in to answer one particular form.
// - respond-optional: the same, for a form that doesn't need it.
// Wording can be for more than one, with spaces between.
export type LoginVariant = 'full' | 'forms' | 'respond' | 'respond-optional';

export type LoginOptions = {
  next: string;
  variant?: LoginVariant;
  // The id of a message in the page's HTML (data-login-notice) to show.
  notice?: string;
  // An error to show, such as why a sign-in failed.
  message?: string;
  // The scope to ask for, when it isn't all of AT Drive (see RESPONDENT_SCOPE).
  scope?: string;
};

export function showLoginVariant(root: HTMLElement, variant: LoginVariant) {
  root.querySelectorAll<HTMLElement>('[data-login-variant]').forEach((part) => { part.hidden = !part.dataset.loginVariant!.split(' ').includes(variant); });
}

// Wires up the sign-in card already in the page.
export function wireLogin(root: HTMLElement, { next, variant = 'full', notice, message = '', scope }: LoginOptions) {
  const card = root.querySelector<HTMLElement>('.signin')!;
  card.hidden = false;
  root.querySelector<HTMLAnchorElement>('[data-login-back]')?.addEventListener('click', (event) => {
    if (window.history.length > 1) {
      event.preventDefault();
      window.history.back();
    }
  });
  showLoginVariant(root, variant);
  root.querySelectorAll<HTMLElement>('[data-login-notice]').forEach((part) => { part.hidden = part.dataset.loginNotice !== notice; });
  document.title = root.querySelector<HTMLElement>(`[data-login-variant~="${variant}"]`)?.dataset.title ?? document.title;
  document.body.classList.remove('is-editor');
  const form = root.querySelector<HTMLFormElement>('[data-signin]')!;
  const input = form.querySelector<HTMLInputElement>('input')!;
  const button = form.querySelector<HTMLButtonElement>('button')!;
  const list = form.querySelector<HTMLUListElement>('.signin__suggestions')!;
  const error = root.querySelector<HTMLElement>('[data-signin-error]')!;
  error.textContent = message;

  let actors: Actor[] = [];
  let active = -1;
  let controller: AbortController | undefined;
  let timer: number | undefined;

  const close = () => {
    actors = [];
    active = -1;
    list.hidden = true;
    list.replaceChildren();
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  };

  const highlight = (index: number) => {
    active = index;
    list.querySelectorAll<HTMLElement>('[role="option"]').forEach((option, i) => {
      option.setAttribute('aria-selected', String(i === index));
      if (i === index) option.scrollIntoView({ block: 'nearest' });
    });
    if (index >= 0) input.setAttribute('aria-activedescendant', `signin-option-${index}`);
    else input.removeAttribute('aria-activedescendant');
  };

  const submit = (handle: string) => {
    close();
    button.disabled = true;
    input.disabled = true;
    error.textContent = '';
    signIn(handle, next, scope).catch((reason) => {
      button.disabled = false;
      input.disabled = false;
      input.focus();
      error.textContent = errorMessage(reason);
    });
  };

  const render = () => {
    list.replaceChildren(...actors.map((actor, index) => {
      const option = document.createElement('li');
      option.id = `signin-option-${index}`;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.className = 'signin__option';
      const avatar = thumbnail(actor.avatar);
      option.innerHTML = `${avatar
        ? `<img src="${esc(avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
        : '<i class="fa-solid fa-circle-user" aria-hidden="true"></i>'}
        <span><strong>${esc(actor.displayName || actor.handle)}</strong><span>@${esc(actor.handle)}</span></span>`;
      // pointerdown, not click: keep focus in the field until the choice lands.
      option.addEventListener('pointerdown', (event) => { event.preventDefault(); input.value = actor.handle; submit(actor.handle); });
      option.addEventListener('pointermove', () => { if (active !== index) highlight(index); });
      return option;
    }));
    list.hidden = !actors.length;
    input.setAttribute('aria-expanded', String(actors.length > 0));
    highlight(-1);
  };

  input.addEventListener('input', () => {
    error.textContent = '';
    window.clearTimeout(timer);
    controller?.abort();
    const query = input.value.trim().replace(/^@/, '');
    if (query.length < 2 || query.startsWith('did:')) { close(); return; }
    timer = window.setTimeout(() => {
      controller = new AbortController();
      const { signal } = controller;
      searchActors(query, signal)
        .then((found) => { if (!signal.aborted) { actors = found; render(); } })
        .catch(() => { if (!signal.aborted) close(); });
    }, 150);
  });

  input.addEventListener('keydown', (event) => {
    if (list.hidden || !actors.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      highlight(active < 0 ? (step > 0 ? 0 : actors.length - 1) : (active + step + actors.length) % actors.length);
    } else if (event.key === 'Enter' && active >= 0) {
      event.preventDefault();
      input.value = actors[active].handle;
      submit(actors[active].handle);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });
  input.addEventListener('blur', () => { window.setTimeout(close, 100); });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submit(input.value);
  });

  button.disabled = false;
  input.focus();

  // Creating an account, Google and GitHub.
  wireAltSignIn(root, { next, scope, showError: (text) => { error.textContent = text; } });
}
