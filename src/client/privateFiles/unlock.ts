import { saveBlob } from '../images/transfer.ts';
import { errorMessage, type DocsStore } from '../store.ts';
import { METHODS, type PrivateFile } from './files.ts';
import { unlock } from './seal.ts';
import { readPrivateFile } from './transfer.ts';

// Asks for a private file's password, and downloads it once that's right. The
// password is asked for every time, and kept nowhere.
export function openPrivateFile(store: DocsStore, file: PrivateFile) {
  const dialog = document.createElement('dialog');
  dialog.className = 'doc-dialog private-unlock';
  dialog.setAttribute('aria-labelledby', 'private-unlock-title');
  dialog.innerHTML = `
    <form class="doc-dialog__card" data-form>
      <h1 id="private-unlock-title"></h1>
      <label class="image-upload__field">Password <input type="password" autocomplete="off" required data-password aria-describedby="private-unlock-status"></label>
      <label class="private-show"><input type="checkbox" data-show> Show password</label>
      <p class="private-unlock__status" id="private-unlock-status" data-status role="status"></p>
      <div class="doc-dialog__actions">
        <button type="button" class="button" data-cancel>Cancel</button>
        <button type="submit" class="button button--primary" data-go>Unlock and download</button>
      </div>
    </form>`;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const password = $<HTMLInputElement>('[data-password]'), go = $<HTMLButtonElement>('[data-go]'), status = $('[data-status]');
  $('h1').textContent = `Unlock “${file.name}”`;
  const resting = `Locked with ${METHODS[file.method].name}. If you've forgotten the password, the file can't be opened.`;
  status.textContent = resting;

  const busy = (on: boolean) => { password.readOnly = on; go.disabled = on; };
  const run = async () => {
    busy(true);
    status.textContent = 'Checking the password…';
    try {
      const own = await unlock(file, password.value);
      if (!dialog.open) return;
      if (!own) {
        status.textContent = 'That password isn\'t right. Try again.';
        busy(false);
        password.select();
        return;
      }
      status.textContent = 'Downloading…';
      const blob = await readPrivateFile(store, file, own);
      // Cancelled meanwhile.
      if (!dialog.open) return;
      saveBlob(blob, file.name);
      dialog.close();
    } catch (error) {
      status.textContent = `It couldn't be downloaded: ${errorMessage(error)}`;
      busy(false);
    }
  };
  $('[data-form]').addEventListener('submit', (event) => { event.preventDefault(); if (!go.disabled) void run(); });
  $<HTMLInputElement>('[data-show]').addEventListener('change', (event) => { password.type = (event.currentTarget as HTMLInputElement).checked ? 'text' : 'password'; });
  $('[data-cancel]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  password.focus();
}
