import { postJson, signInOptions } from './altSignIn.ts';
import { errorMessage } from './store.ts';

// Settings: adding Google or GitHub to this Coffee & Code account.

const NAMES = { google: 'Google', github: 'GitHub' } as const;
const ERRORS: Record<string, string> = {
  denied: 'Linking was cancelled.',
  expired: 'That took too long. Try again.',
  already_linked: 'That account is already linked to a different Coffee & Code account.',
  wrong_account: 'You signed in to a different account. Sign in to the one shown here.',
  wrong_server: "That isn't a Coffee & Code account.",
};

export async function wireLinks(root: HTMLElement, did: string | undefined) {
  const section = root.querySelector<HTMLElement>('[data-settings-links]');
  if (!section || !did) return;
  const options = await signInOptions();
  if (!options.google && !options.github) return;
  section.hidden = false;
  const status = section.querySelector<HTMLElement>('[data-link-status]')!;

  const params = new URLSearchParams(window.location.search);
  const linked = params.get('linked');
  const failed = params.get('auth_error');
  if (linked === 'google' || linked === 'github') status.textContent = `${NAMES[linked]} is linked.`;
  else if (failed) status.textContent = ERRORS[failed] ?? "Linking didn't work. Try again.";
  if (linked || failed) section.scrollIntoView({ block: 'center' });

  for (const provider of ['google', 'github'] as const) {
    const button = section.querySelector<HTMLButtonElement>(`[data-link="${provider}"]`)!;
    button.hidden = !options[provider];
    button.addEventListener('click', async () => {
      button.disabled = true;
      status.textContent = '';
      try {
        window.location.assign((await postJson<{ url: string }>(`/api/link/${provider}`, { did })).url);
      } catch (error) {
        status.textContent = errorMessage(error);
        button.disabled = false;
      }
    });
  }
}
