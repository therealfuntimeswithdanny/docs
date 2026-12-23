import { postJson } from './altSignIn.ts';
import { errorMessage } from './store.ts';

// /app/signup (public/app/signup.html): finishing a Coffee & Code account for
// someone Google or GitHub has verified. The Worker holds their details.
export async function mountSignUp(root: HTMLElement) {
  const form = root.querySelector<HTMLFormElement>('[data-signup]')!;
  const error = root.querySelector<HTMLElement>('[data-signup-error]')!;
  const button = form.querySelector<HTMLButtonElement>('button')!;
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;

  try {
    const response = await fetch('/api/signup');
    const found = await response.json() as { error?: string; provider: string; email: string; handle: string; displayName: string };
    if (!response.ok) throw new Error(found.error);
    root.querySelector('[data-signup-provider]')!.textContent = found.provider === 'google' ? 'Google' : 'GitHub';
    root.querySelector('[data-signup-email]')!.textContent = found.email;
    field('handle').value = found.handle;
    field('displayName').value = found.displayName;
    form.hidden = false;
  } catch (reason) {
    error.textContent = errorMessage(reason);
    return;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    button.disabled = true;
    try {
      const { redirect } = await postJson<{ redirect: string }>('/api/signup', Object.fromEntries(new FormData(form)));
      window.location.replace(redirect);
    } catch (reason) {
      error.textContent = errorMessage(reason);
      button.disabled = false;
    }
  });
}
