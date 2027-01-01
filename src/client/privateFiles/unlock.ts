import { saveBlob } from '../images/transfer.ts';
import { errorMessage, type DocsStore, type StoredRecord } from '../store.ts';
import { type Holds, HOLDS, METHODS, type PrivateFile } from './files.ts';
import { unlock } from './seal.ts';
import { readPrivateFile } from './transfer.ts';

// Asks for a private file's password, and once that's right downloads it, or
// puts it back as the document or image it was (existing.ts). The password is
// asked for every time, and kept nowhere.
export function openPrivateFile(store: DocsStore, file: PrivateFile, row: { rkey: string; record: Record<string, unknown> }, onBack: (back: { kind: Holds; record: StoredRecord }) => void) {
  const { holds } = file;
  const downloads = !holds || holds === 'image';
  const dialog = document.createElement('dialog');
  dialog.className = 'doc-dialog private-unlock';
  dialog.setAttribute('aria-labelledby', 'private-unlock-title');
  dialog.innerHTML = `
    <form class="doc-dialog__card" data-form>
      <h1 id="private-unlock-title"></h1>
      ${holds ? `<p>${downloads ? 'Download it, or remove the encryption to have it among your images again.' : `Unlocking removes the encryption and makes it an ordinary ${HOLDS[holds]} again, so you can open it. You can encrypt it again afterwards.`}</p>` : ''}
      <label class="image-upload__field">Password <input type="password" autocomplete="off" required data-password aria-describedby="private-unlock-status"></label>
      <label class="private-show"><input type="checkbox" data-show> Show password</label>
      <p class="private-unlock__status" id="private-unlock-status" data-status role="status"></p>
      <div class="doc-dialog__actions">
        <button type="button" class="button" data-cancel>Cancel</button>
        ${holds && downloads ? '<button type="button" class="button" data-back>Remove encryption</button>' : ''}
        <button type="submit" class="button button--primary" data-go>${downloads ? 'Unlock and download' : 'Unlock'}</button>
      </div>
    </form>`;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const password = $<HTMLInputElement>('[data-password]'), go = $<HTMLButtonElement>('[data-go]'), status = $('[data-status]'), cancel = $<HTMLButtonElement>('[data-cancel]');
  const back = dialog.querySelector<HTMLButtonElement>('[data-back]');
  $('h1').textContent = `Unlock “${file.name}”`;
  status.textContent = `Locked with ${METHODS[file.method].name}. If you've forgotten the password, the file can't be opened.`;

  // While it's being put back, it can't be stopped half way.
  let putting = false;
  const busy = (on: boolean) => { password.readOnly = on; go.disabled = on; if (back) back.disabled = on; };
  const run = async (download: boolean) => {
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
      status.textContent = download ? 'Downloading…' : 'Unlocking. Keep this page open.';
      const blob = await readPrivateFile(store, file, own);
      // Cancelled meanwhile.
      if (!dialog.open) return;
      if (download) saveBlob(holds ? await (await import('./existing.ts')).imageIn(blob) : blob, file.name);
      else {
        putting = true;
        cancel.disabled = true;
        onBack(await (await import('./existing.ts')).putBack(store, { rkey: row.rkey, value: row.record }, blob));
      }
      dialog.close();
    } catch (error) {
      status.textContent = `It couldn't be ${download ? 'downloaded' : 'unlocked, and is still here encrypted'}: ${errorMessage(error)}`;
      busy(false);
    } finally {
      putting = false;
      cancel.disabled = false;
    }
  };
  $('[data-form]').addEventListener('submit', (event) => { event.preventDefault(); if (!go.disabled) void run(downloads); });
  back?.addEventListener('click', () => { if ($<HTMLFormElement>('[data-form]').reportValidity()) void run(false); });
  $<HTMLInputElement>('[data-show]').addEventListener('change', (event) => { password.type = (event.currentTarget as HTMLInputElement).checked ? 'text' : 'password'; });
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => { if (putting) event.preventDefault(); });
  const leaving = (event: BeforeUnloadEvent) => { if (putting) event.preventDefault(); };
  window.addEventListener('beforeunload', leaving);
  dialog.addEventListener('close', () => { window.removeEventListener('beforeunload', leaving); dialog.remove(); });
  document.body.append(dialog);
  dialog.showModal();
  password.focus();
}
