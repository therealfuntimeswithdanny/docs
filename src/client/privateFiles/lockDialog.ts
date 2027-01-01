import { errorMessage, PermissionError, type DocsStore, type StoredRecord } from '../store.ts';
import { type Existing, LeftBehind, lockExisting } from './existing.ts';
import { PASSWORD_FIELDS, passwordFields } from './password.ts';

// Encrypts files that are already here with a password: one, or all of a
// folder's, one after another.
export type LockOptions = {
  store: DocsStore;
  // The file's or folder's name.
  title: string;
  folder: boolean;
  items: Existing[];
  // "2 documents", "1 image": what's encrypted, and what in the folder can't be.
  counts: string[];
  left: string[];
  // Waits for changes to one that are still being saved.
  before: (index: number) => Promise<unknown> | undefined;
  // `deleted`: whether the original is gone.
  onLocked: (index: number, record: StoredRecord, deleted: boolean) => void;
};

const listed = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

export function openLock({ store, title, folder, items, counts, left, before, onLocked }: LockOptions) {
  const dialog = document.createElement('dialog');
  dialog.className = 'doc-dialog image-upload private-lock';
  dialog.setAttribute('aria-labelledby', 'private-lock-title');
  dialog.innerHTML = `
    <form class="doc-dialog__card" data-form>
      <h1 id="private-lock-title"></h1>
      <div data-setup>
        <p data-about></p>${PASSWORD_FIELDS}
        <p class="image-upload__privacy"><i class="fa-solid fa-lock" aria-hidden="true"></i> <span>Your password never leaves this page. Names, sizes, folders and tags aren't encrypted. Until now your account's host could read what's inside, and it may still have older copies.</span></p>
      </div>
      <div data-progress hidden>
        <progress data-bar aria-labelledby="private-lock-title"></progress>
        <p data-status role="status"></p>
        <ul class="image-upload__failed" data-failed></ul>
      </div>
      <div class="doc-dialog__actions">
        <button type="button" class="button" data-cancel>Cancel</button>
        <button type="submit" class="button button--primary" data-go>Encrypt</button>
      </div>
    </form>`;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const cancel = $<HTMLButtonElement>('[data-cancel]'), go = $<HTMLButtonElement>('[data-go]'), status = $('[data-status]'), bar = $<HTMLProgressElement>('[data-bar]');
  $('h1').textContent = `Encrypt “${title}”`;
  const versions = items.some(({ kind }) => kind !== 'image');
  $('[data-about]').textContent = [
    folder ? `This encrypts ${listed(counts)} in this folder and the folders inside it, all with one password. Files you add later aren't encrypted.` : '',
    left.length ? `${listed(left)} can't be encrypted, because forms and shared files have to be read by other people.` : '',
    `To open ${folder ? 'one' : 'it'} again, you unlock it with the password${versions ? ', which puts it back as it was, with its version history' : ''}. Close ${folder ? 'these files' : 'it'} anywhere else ${folder ? 'they\'re' : 'it\'s'} open first.`,
  ].filter(Boolean).join(' ');
  const fields = passwordFields(dialog);

  let working = false, stopped = false;
  const run = async () => {
    working = true;
    $('[data-setup]').hidden = true;
    $('[data-progress]').hidden = false;
    go.hidden = true;
    cancel.textContent = 'Stop';
    bar.max = items.length;
    bar.value = 0;
    status.textContent = 'Getting ready…';
    const failed: string[] = [];
    let done = 0, halt = '';
    try {
      const lock = await fields.lock();
      const limit = await store.uploadLimit();
      for (const [index, item] of items.entries()) {
        if (stopped || halt) break;
        status.textContent = items.length > 1 ? `Encrypting ${index + 1} of ${items.length}. Keep this page open.` : 'Encrypting. Keep this page open.';
        try {
          await before(index)?.catch(() => { /* said already */ });
          onLocked(index, await lockExisting(store, item, lock, limit), true);
          done += 1;
        } catch (error) {
          if (error instanceof LeftBehind) onLocked(index, error.sent, false);
          if (error instanceof PermissionError) halt = errorMessage(error);
          else if (/RateLimit|Too Many|\b429\b/i.test(errorMessage(error))) halt = 'Your account\'s host only takes so many files at a time. The rest are as they were. Try them in a few hours or tomorrow.';
          else failed.push(`${item.title}: ${errorMessage(error)}`);
        }
        bar.value = index + 1;
      }
    } catch (error) { halt = errorMessage(error); }
    working = false;
    if (!failed.length && !halt && done === items.length && !folder) { dialog.close(); return; }
    status.textContent = [
      `${done} of ${items.length} file${items.length === 1 ? '' : 's'} encrypted.`,
      halt || (stopped && done + failed.length < items.length ? 'You stopped the rest, which are as they were.' : ''), failed.length ? 'Not finished:' : '',
    ].filter(Boolean).join(' ');
    $('[data-failed]').replaceChildren(...failed.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
    cancel.textContent = 'Close';
    cancel.disabled = false;
    cancel.focus();
  };
  $('[data-form]').addEventListener('submit', (event) => { event.preventDefault(); if (!working && !go.hidden) void run(); });
  cancel.addEventListener('click', () => {
    if (!working) { dialog.close(); return; }
    // The one that's being encrypted is finished.
    stopped = true;
    cancel.disabled = true;
    status.textContent = 'Stopping after this one…';
  });
  dialog.addEventListener('cancel', (event) => { if (working) event.preventDefault(); });
  const leaving = (event: BeforeUnloadEvent) => { if (working) event.preventDefault(); };
  window.addEventListener('beforeunload', leaving);
  dialog.addEventListener('close', () => { window.removeEventListener('beforeunload', leaving); dialog.remove(); });
  document.body.append(dialog);
  dialog.showModal();
  $('[data-password]').focus();
}
