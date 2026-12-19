import { signIn } from './auth.ts';
import { APP_NAME } from './config.ts';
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
      avatar: typeof actor.avatar === 'string' && actor.avatar.startsWith('https://') ? actor.avatar : undefined,
    }];
  });
}

export type LoginOptions = {
  next: string;
  message?: string;
  // For someone only answering a form: what the page says, and the smaller
  // scope it asks for.
  scope?: string;
  heading?: string;
  lede?: string;
  note?: string;
  icon?: string;
};

// What the sign-in page says for ?authType=forms: signing in only to answer
// forms, with the smaller scope (RESPONDENT_SCOPE).
export const FORMS_LOGIN = {
  heading: 'Sign in to answer forms',
  lede: 'Use your Bluesky handle or any AT Protocol account. Only people with a form\'s link can see it.',
  note: 'AT Forms only asks to read the forms you open and save your answers to your own PDS, where only each form\'s owner can read them.',
  icon: 'fa-solid fa-clipboard-list',
} satisfies Partial<LoginOptions>;

export function mountLogin(root: HTMLElement, {
  next, message = '', scope, heading = `Sign in to ${APP_NAME}`,
  lede = 'Use your Bluesky handle or any AT Protocol account. Your documents stay private, stored on your own PDS.',
  note = 'No new account or password. You approve AT Drive: Docs on your own PDS.',
  icon = 'fa-solid fa-file-lines',
}: LoginOptions) {
  document.title = `${heading} — ${APP_NAME}`;
  document.body.classList.remove('is-editor');
  root.innerHTML = `
    <main class="signin">
      <div class="signin__card">
        <a href="/" class="signin__home" aria-label="${esc(APP_NAME)} home"><i class="${esc(icon)} signin__logo" aria-hidden="true"></i></a>
        <h1>${esc(heading)}</h1>
        <p class="signin__lede">${esc(lede)}</p>
        <form class="signin__form" data-signin autocomplete="off">
          <label class="visually-hidden" for="signin-handle">Your handle</label>
          <div class="signin__field">
            <i class="fa-solid fa-at signin__at" aria-hidden="true"></i>
            <input id="signin-handle" name="handle" placeholder="you.bsky.social" autocapitalize="none" spellcheck="false" required
              role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="signin-suggestions">
            <ul class="signin__suggestions" id="signin-suggestions" role="listbox" aria-label="Matching accounts" hidden></ul>
          </div>
          <button type="submit" class="button button--primary">Sign in</button>
        </form>
        <p class="signin__error" data-signin-error role="alert">${esc(message)}</p>
        <p class="signin__note"><i class="fa-solid fa-lock" aria-hidden="true"></i> ${esc(note)} <a href="/legal/privacy">Privacy policy</a></p>
      </div>
    </main>`;

  const form = root.querySelector<HTMLFormElement>('[data-signin]')!;
  const input = form.querySelector<HTMLInputElement>('input')!;
  const button = form.querySelector<HTMLButtonElement>('button')!;
  const list = form.querySelector<HTMLUListElement>('.signin__suggestions')!;
  const error = root.querySelector<HTMLElement>('[data-signin-error]')!;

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

  input.focus();
}
