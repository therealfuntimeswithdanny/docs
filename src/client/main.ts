import type { OAuthSession } from '@atproto/oauth-client-browser';
import { initAuth, loadProfile, signIn, signOut } from './auth.ts';
import { APP_NAME } from './config.ts';
import { draftEscapeHtml as esc } from './html.ts';
import { APP_PATH, DOCUMENT_ROUTE } from './routes.ts';
import { DocsStore, errorMessage, isRecordKey } from './store.ts';

// Entry point: restore the session (or finish signing in), then show the
// document list at /app or the editor at /app/document/{rkey}.

const root = document.getElementById('app')!;

function showSignIn(message = '') {
  document.title = `${APP_NAME} — private documents on AT Protocol`;
  document.body.classList.remove('is-editor');
  root.innerHTML = `
    <main class="signin">
      <div class="signin__card">
        <i class="fa-solid fa-file-lines signin__logo" aria-hidden="true"></i>
        <h1>${esc(APP_NAME)}</h1>
        <p class="signin__lede">Write documents that stay private, stored on your own PDS.</p>
        <form class="signin__form" data-signin>
          <label class="visually-hidden" for="signin-handle">Your handle</label>
          <input id="signin-handle" name="handle" placeholder="you.bsky.social" autocomplete="username" autocapitalize="none" spellcheck="false" required>
          <button type="submit" class="button button--primary">Sign in</button>
        </form>
        <p class="signin__error" data-signin-error role="alert">${esc(message)}</p>
        <p class="signin__note"><i class="fa-solid fa-lock" aria-hidden="true"></i> Your documents live in a private space on your account. Only you can read them.</p>
      </div>
    </main>`;
  const form = root.querySelector<HTMLFormElement>('[data-signin]')!;
  const error = root.querySelector<HTMLElement>('[data-signin-error]')!;
  const input = form.querySelector<HTMLInputElement>('input')!;
  input.focus();
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const button = form.querySelector<HTMLButtonElement>('button')!;
    button.disabled = true;
    error.textContent = '';
    signIn(input.value, window.location.pathname).catch((reason) => {
      button.disabled = false;
      error.textContent = errorMessage(reason);
    });
  });
}

async function showApp(session: OAuthSession) {
  const store = new DocsStore(session);
  const profile = await loadProfile(session.did);
  const accountLabel = profile.handle ? `@${profile.handle}` : session.did;
  const onSignOut = () => { void signOut(session).then(() => window.location.assign('/')); };
  const common = { root, store, avatarUrl: profile.avatar, accountLabel, onSignOut };

  const match = window.location.pathname.match(DOCUMENT_ROUTE);
  if (match) {
    const rkey = decodeURIComponent(match[1]);
    if (!isRecordKey(rkey)) { window.location.replace(APP_PATH); return; }
    document.body.classList.add('is-editor');
    const { mountEditor } = await import('./editor/index.ts');
    await mountEditor({ ...common, rkey });
    return;
  }
  if (window.location.pathname !== APP_PATH) window.history.replaceState(null, '', APP_PATH);
  const { mountHome } = await import('./home.ts');
  await mountHome(common);
}

async function start() {
  try {
    const { session, returnTo } = await initAuth();
    if (!session) { showSignIn(); return; }
    if (returnTo && returnTo !== window.location.pathname) window.history.replaceState(null, '', returnTo);
    // Drop the OAuth callback parameters from the address bar.
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
    await showApp(session);
  } catch (error) {
    showSignIn(`Sign-in failed: ${errorMessage(error)}`);
  }
}

void start();
