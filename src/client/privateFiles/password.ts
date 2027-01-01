import { DEFAULT_METHOD, type Method, METHODS, MIN_PASSWORD } from './files.ts';

// Choosing a password and an encryption method: the same fields wherever
// something is locked.
export const PASSWORD_FIELDS = `
        <label class="image-upload__field">Password <input type="password" autocomplete="new-password" required minlength="${MIN_PASSWORD}" aria-describedby="private-strength" data-password></label>
        <p class="private-hint" id="private-strength">At least ${MIN_PASSWORD} characters. Longer is safer: try a few words that don't belong together.</p>
        <label class="image-upload__field">Password again <input type="password" autocomplete="new-password" required data-again></label>
        <label class="private-show"><input type="checkbox" data-show> Show password</label>
        <label class="image-upload__field">Encryption method <select data-method aria-describedby="private-method">${Object.entries(METHODS).map(([id, { name }]) => `<option value="${id}">${name}${id === DEFAULT_METHOD ? ' (recommended)' : ''}</option>`).join('')}</select></label>
        <p class="private-hint" id="private-method">Both are strong. AES is the most widely used, and usually faster. You won't need to remember which you chose.</p>
        <p class="private-warning"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> <span><strong>Don't lose the password.</strong> Nobody can reset it or recover it, us included. Without it, these files can't ever be opened.</span></p>`;

// Call once they're in the page. What was chosen is read when it's needed.
export function passwordFields(dialog: HTMLElement) {
  const $ = <T extends HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const password = $<HTMLInputElement>('[data-password]'), again = $<HTMLInputElement>('[data-again]');
  const match = () => again.setCustomValidity(again.value === password.value ? '' : 'The two passwords aren\'t the same.');
  password.addEventListener('input', match);
  again.addEventListener('input', match);
  $<HTMLInputElement>('[data-show]').addEventListener('change', (event) => {
    for (const input of [password, again]) input.type = (event.currentTarget as HTMLInputElement).checked ? 'text' : 'password';
  });
  return { lock: async () => (await import('./seal.ts')).lockFrom(password.value, $<HTMLSelectElement>('[data-method]').value as Method) };
}
