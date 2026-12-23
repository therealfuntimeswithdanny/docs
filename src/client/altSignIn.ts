import { signIn } from './auth.ts';
import { OAUTH_SCOPE, PDS_URL, RESPONDENT_SCOPE } from './config.ts';
import { APP_PATH, safeNext } from './routes.ts';
import { errorMessage } from './store.ts';

// The buttons under the handle field: create a Coffee & Code account, or use
// Google or GitHub (the Worker's part is in src/worker/auth/). Their markup is
// in public/app/login.html and public/app/respond.html.

const ERRORS: Record<string, string> = {
  denied: 'Sign-in was cancelled.',
  expired: 'That sign-in attempt expired. Try again.',
  failed: "Sign-in didn't complete. Try again.",
  unavailable: "That sign-in method or account isn't available.",
};

export async function postJson<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "That didn't work. Try again.");
  return data;
}

export type SignInOptions = { create?: boolean; google?: boolean; github?: boolean };
export const signInOptions = (): Promise<SignInOptions> =>
  fetch('/api/auth/options').then((response) => (response.ok ? response.json() as Promise<SignInOptions> : {}), () => ({}));

type AltOptions = { next: string; scope?: string; showError: (text: string) => void };

export function wireAltSignIn(root: HTMLElement, { next, scope, showError }: AltOptions) {
  const box = root.querySelector<HTMLElement>('[data-alt-signin]');
  if (!box) return;
  const failed = new URLSearchParams(window.location.search).get('auth_error');
  if (failed) showError(ERRORS[failed] ?? ERRORS.failed);

  const query = new URLSearchParams({ next, authType: scope === RESPONDENT_SCOPE ? 'forms' : 'full' });
  const create = box.querySelector<HTMLButtonElement>('[data-create-account]')!;
  const panel = box.querySelector<HTMLElement>('[data-invite]')!;
  const code = box.querySelector<HTMLElement>('[data-invite-code]')!;
  const copy = box.querySelector<HTMLButtonElement>('[data-invite-copy]')!;

  void signInOptions().then((options) => {
    create.hidden = !options.create;
    for (const provider of ['google', 'github'] as const) {
      const anchor = box.querySelector<HTMLAnchorElement>(`[data-provider="${provider}"]`)!;
      anchor.hidden = !options[provider];
      anchor.href = `/auth/${provider}/start?${query}`;
    }
    box.hidden = !(options.create || options.google || options.github);
  });

  // Assigned, not added: the page can be wired more than once.
  create.onclick = async () => {
    create.disabled = true;
    showError('');
    try {
      const { ticket } = await postJson<{ ticket: string }>('/api/invite-ticket');
      code.textContent = (await postJson<{ code: string }>('/api/invite-code', { ticket })).code;
      panel.hidden = false;
    } catch (error) {
      showError(errorMessage(error));
      create.disabled = false;
    }
  };
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code.textContent || '');
      copy.textContent = 'Copied';
    } catch {
      getSelection()?.selectAllChildren(code);
    }
  };
  box.querySelector<HTMLButtonElement>('[data-invite-continue]')!.onclick = () => {
    signIn(PDS_URL, next, scope, 'create').catch((error) => showError(errorMessage(error)));
  };
}

// /app/login?handoff=1: Google, GitHub or sign-up has said which account this
// is, so sign in to it. The answer is in a cookie, so a link can't choose it.
export async function resumeHandoff(root: HTMLElement) {
  try {
    const { did, next, authType } = await postJson<{ did: string; next: string; authType: string }>('/api/auth/handoff');
    await signIn(did, next === APP_PATH ? APP_PATH : safeNext(next), authType === 'forms' ? RESPONDENT_SCOPE : OAUTH_SCOPE);
  } catch (error) {
    root.querySelector<HTMLElement>('[data-signin-error]')!.textContent = errorMessage(error);
  }
}
