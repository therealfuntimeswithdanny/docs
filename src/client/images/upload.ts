import { createFolder, flattenFolders, folderChildren, type Folder } from '../organize.ts';
import { eachOf, errorMessage, PermissionError, type DocsStore, type StoredRecord } from '../store.ts';
import { DEFAULT_METHOD, type Method, METHODS, MIN_PASSWORD, withoutLitter } from '../privateFiles/files.ts';
import type { Lock } from '../privateFiles/seal.ts';
import { formatBytes, insideOne, type Picked, pickedFrom, pickedFromDrop, sortPicked } from './files.ts';
import { sendImage } from './transfer.ts';

// The Upload images dialog: pick images or a folder of them, say where they go,
// and watch them being sent. Upload private files is the same dialog, for files
// of any kind, with a password to lock them with.

export type UploadOptions = {
  store: DocsStore;
  // Private files rather than images.
  locked?: boolean;
  folders: Map<string, Folder>;
  // The folder that's open, if one is.
  current: string | undefined;
  // Dropped on the page.
  picked?: Picked[];
  // Whether a folder already has this image, as after an upload that was stopped.
  // Not asked of private files: one that's there may have another password.
  has: (folder: string | undefined, name: string, size: number) => boolean;
  onFolder: (folder: Folder) => void;
  onSent: (record: StoredRecord) => void;
  // Closed after sending something: the folder it went in.
  onDone: (folder: string | undefined) => void;
};

const NEW = 'new', TOP = 'top';
// Nothing after one of these would go any better.
const isLimit = (error: unknown) => /RateLimit|Too Many|\b429\b/i.test(errorMessage(error));

const PRIVACY = 'Private to you. Each image is encrypted in your browser before it\'s uploaded, and nothing is shared or listed publicly. Your account\'s host keeps the key with your other private files, so whoever runs it could technically open them.';
const LOCKED_PRIVACY = 'Each file is encrypted in your browser before it\'s uploaded, and your password never leaves this page. Your account\'s host can\'t open the files, but it can see their names, sizes and folders.';
const PASSWORD = `
        <label class="image-upload__field">Password <input type="password" autocomplete="new-password" required minlength="${MIN_PASSWORD}" aria-describedby="image-upload-strength" data-password></label>
        <p class="private-hint" id="image-upload-strength">At least ${MIN_PASSWORD} characters. Longer is safer: try a few words that don't belong together.</p>
        <label class="image-upload__field">Password again <input type="password" autocomplete="new-password" required data-again></label>
        <label class="private-show"><input type="checkbox" data-show> Show password</label>
        <label class="image-upload__field">Encryption method <select data-method aria-describedby="image-upload-method">${Object.entries(METHODS).map(([id, { name }]) => `<option value="${id}">${name}${id === DEFAULT_METHOD ? ' (recommended)' : ''}</option>`).join('')}</select></label>
        <p class="private-hint" id="image-upload-method">Both are strong. AES is the most widely used, and usually faster. You won't need to remember which you chose.</p>
        <p class="private-warning"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> <span><strong>Don't lose the password.</strong> Nobody can reset it or recover it, us included. Without it, these files can't ever be opened.</span></p>`;

export function openUpload({ store, locked = false, folders, current, picked: dropped, has, onFolder, onSent, onDone }: UploadOptions) {
  const noun = locked ? 'file' : 'image';
  const count = (n: number) => `${n} ${noun}${n === 1 ? '' : 's'}`;
  const dialog = document.createElement('dialog');
  dialog.className = 'doc-dialog image-upload';
  dialog.setAttribute('aria-labelledby', 'image-upload-title');
  dialog.innerHTML = `
    <form class="doc-dialog__card" data-form>
      <h1 id="image-upload-title">Upload ${locked ? 'private files' : 'images'}</h1>
      <div data-setup>
        <div class="image-upload__pick" data-drop>
          <p data-chosen>Drop ${noun}s or a folder here, or choose them.</p>
          <span><button type="button" class="button" data-files><i class="fa-solid fa-${locked ? 'file' : 'images'}" aria-hidden="true"></i> Choose ${noun}s</button>
          <button type="button" class="button" data-directory><i class="fa-solid fa-folder-open" aria-hidden="true"></i> Choose a folder</button></span>
        </div>
        <input type="file" ${locked ? '' : 'accept="image/*,.heic,.heif"'} multiple hidden data-files-input>
        <input type="file" webkitdirectory multiple hidden data-directory-input>
        <label class="image-upload__field">Save in <select data-where></select></label>
        <label class="image-upload__field" data-name-field>Folder name <input type="text" maxlength="100" autocomplete="off" placeholder="${locked ? 'Private' : 'Science fair'}" data-name></label>${locked ? PASSWORD : ''}
        <p class="image-upload__privacy"><i class="fa-solid fa-lock" aria-hidden="true"></i> <span>${locked ? LOCKED_PRIVACY : PRIVACY}</span></p>
      </div>
      <div data-progress hidden>
        <progress data-bar aria-labelledby="image-upload-title"></progress>
        <p data-status role="status"></p>
        <ul class="image-upload__failed" data-failed></ul>
      </div>
      <div class="doc-dialog__actions">
        <button type="button" class="button" data-cancel>Cancel</button>
        <button type="submit" class="button button--primary" data-go disabled>Upload</button>
      </div>
    </form>`;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const where = $<HTMLSelectElement>('[data-where]'), name = $<HTMLInputElement>('[data-name]');
  const go = $<HTMLButtonElement>('[data-go]'), cancel = $<HTMLButtonElement>('[data-cancel]');
  const status = $('[data-status]'), bar = $<HTMLProgressElement>('[data-bar]'), failedList = $('[data-failed]');
  const parent = current ? folders.get(current) : undefined;

  const option = (value: string, label: string) => { const one = document.createElement('option'); one.value = value; one.textContent = label; return one; };
  where.append(option(NEW, parent ? `New folder in ${parent.name}` : 'New folder'), option(TOP, 'No folder'));
  // Names may be the same, or start with spaces a browser would drop.
  for (const { folder, depth } of flattenFolders(folders)) where.append(option(`folder:${folder.rkey}`, `${'\u2003'.repeat(depth)}${folder.name}`));
  where.value = current ? `folder:${current}` : locked ? TOP : NEW;

  let images: Picked[] = [];
  const refresh = () => {
    const fresh = where.value === NEW;
    $('[data-name-field]').hidden = !fresh;
    go.disabled = !images.length || (fresh && !name.value.trim());
  };
  const choose = (picked: Picked[]) => {
    const { images: found, others } = locked ? { images: withoutLitter(picked), others: 0 } : sortPicked(picked);
    const one = insideOne(found);
    images = one?.picked ?? found;
    // A folder stays one, under its own name.
    if (one) { where.value = NEW; name.value = one.name.slice(0, 100); }
    const size = images.reduce((sum, { file }) => sum + file.size, 0);
    const left = others ? ` ${others} other file${others === 1 ? ' isn\'t an image and is' : 's aren\'t images and are'} left out.` : '';
    $('[data-chosen]').textContent = images.length ? `${count(images.length)}, ${formatBytes(size)}.${left}` : `There are no ${noun}s there.${left}`;
    refresh();
    if (images.length && where.value === NEW && !name.value) name.focus();
  };

  for (const kind of ['files', 'directory']) {
    const input = $<HTMLInputElement>(`[data-${kind}-input]`);
    $(`[data-${kind}]`).addEventListener('click', () => input.click());
    input.addEventListener('change', () => { const files = pickedFrom(input.files ?? []); input.value = ''; if (files.length) choose(files); });
  }
  where.addEventListener('change', () => { refresh(); if (where.value === NEW) name.focus(); });
  name.addEventListener('input', refresh);

  const password = dialog.querySelector<HTMLInputElement>('[data-password]'), again = dialog.querySelector<HTMLInputElement>('[data-again]');
  const match = () => again?.setCustomValidity(again.value === password!.value ? '' : 'The two passwords aren\'t the same.');
  password?.addEventListener('input', match);
  again?.addEventListener('input', match);
  dialog.querySelector('[data-show]')?.addEventListener('change', (event) => {
    for (const input of [password!, again!]) input.type = (event.currentTarget as HTMLInputElement).checked ? 'text' : 'password';
  });

  // --- Sending ---
  let sending = false, stopped = false, sent = 0;
  let target: string | undefined;
  // What the password makes, kept for trying again, and the private files that went.
  let lock: Lock | undefined;
  const gone = new Set<Picked>();

  // The folder of this name, made if there isn't one yet.
  const folderNamed = async (label: string, inside: string | undefined) => {
    const existing = folderChildren(folders, inside).find((folder) => folder.name === label);
    if (existing) return existing.rkey;
    const folder = await createFolder(store, label, inside);
    onFolder(folder);
    return folder.rkey;
  };

  const send = async (batch: Picked[]) => {
    sending = true;
    stopped = false;
    $('[data-setup]').hidden = true;
    $('[data-progress]').hidden = false;
    failedList.replaceChildren();
    go.hidden = true;
    cancel.textContent = 'Stop';
    cancel.disabled = false;
    bar.max = batch.length;
    bar.value = 0;
    status.textContent = 'Getting ready…';
    const failed: Array<{ one: Picked; why: string }> = [];
    let done = 0, already = 0, halt = '';
    const before = sent;
    try {
      if (locked) {
        const { lockFrom } = await import('../privateFiles/seal.ts');
        lock ??= await lockFrom(password!.value, $<HTMLSelectElement>('[data-method]').value as Method);
      }
      const chosen = where.value;
      target = chosen === TOP ? undefined : chosen === NEW ? await folderNamed(name.value.trim(), parent?.rkey) : chosen.slice('folder:'.length);
      // From now on it's a folder that exists, so trying again uses it too.
      if (chosen === NEW) { where.append(option(`folder:${target}`, name.value.trim())); where.value = `folder:${target}`; }
      // One at a time, so two files never make the same folder twice.
      const places = new Map<string, string | undefined>([['[]', target]]);
      for (const { path } of batch) {
        let inside = target;
        for (let depth = 1; depth <= path.length; depth += 1) {
          const at = JSON.stringify(path.slice(0, depth));
          if (!places.has(at)) places.set(at, await folderNamed(path[depth - 1].slice(0, 100), inside));
          inside = places.get(at);
        }
      }
      const limit = await store.uploadLimit();
      const sendLocked = lock && (await import('../privateFiles/transfer.ts')).sendPrivateFile;
      const tell = () => { bar.value = done; status.textContent = `${done} of ${batch.length} done. Keep this page open.`; };
      tell();
      await eachOf(batch, async (one) => {
        if (stopped || halt) return;
        const folder = places.get(JSON.stringify(one.path));
        try {
          if (locked ? gone.has(one) : has(folder, one.file.name, one.file.size)) already += 1;
          else {
            onSent(await (sendLocked ? sendLocked(store, one.file, folder, limit, lock!) : sendImage(store, one.file, folder, limit)));
            gone.add(one);
            sent += 1;
          }
          done += 1;
          tell();
        } catch (error) {
          if (error instanceof PermissionError) halt = errorMessage(error);
          else if (isLimit(error)) halt = 'Your account\'s host only takes so many files at a time, and that\'s all for now. Try the rest later, in a few hours or tomorrow' + (locked ? '.' : ': images already here are skipped.');
          failed.push({ one, why: errorMessage(error) });
        }
      }, 3);
    } catch (error) {
      halt = errorMessage(error);
    }
    sending = false;
    const now = sent - before;
    const place = target && folders.get(target)?.name;
    const parts = [now || !already ? `${count(now)} uploaded${place && now ? ` to ${place}` : ''}.` : '', already ? `${count(already)} ${already === 1 ? 'was' : 'were'} already there.` : '',
      halt || (stopped && done < batch.length ? 'You stopped the rest.' : failed.length ? `${count(failed.length)} couldn't be uploaded:` : '')];
    status.textContent = parts.filter(Boolean).join(' ');
    bar.value = done;
    if (!halt) {
      failedList.replaceChildren(...failed.map(({ one, why }) => Object.assign(document.createElement('li'), { textContent: `${one.file.name}: ${why}` })));
    }
    cancel.textContent = 'Close';
    cancel.disabled = false;
    if (done < batch.length) {
      // Whatever went is skipped, so the whole batch can go again.
      images = batch;
      go.textContent = 'Try the rest again';
      go.hidden = false;
      go.disabled = false;
    }
    cancel.focus();
  };

  $('[data-form]').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!sending && !go.disabled) void send(images);
  });
  cancel.addEventListener('click', () => {
    if (!sending) { dialog.close(); return; }
    // What's on its way is let through.
    stopped = true;
    cancel.disabled = true;
    status.textContent = 'Stopping…';
  });
  dialog.addEventListener('cancel', (event) => { if (sending) event.preventDefault(); });
  dialog.addEventListener('dragover', (event) => { event.preventDefault(); event.stopPropagation(); });
  dialog.addEventListener('drop', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (sending || $('[data-setup]').hidden || !event.dataTransfer) return;
    pickedFromDrop(event.dataTransfer).then(choose, (error) => { $('[data-chosen]').textContent = `That couldn't be read: ${errorMessage(error)}`; });
  });
  const leaving = (event: BeforeUnloadEvent) => { if (sending) event.preventDefault(); };
  window.addEventListener('beforeunload', leaving);
  dialog.addEventListener('close', () => {
    window.removeEventListener('beforeunload', leaving);
    dialog.remove();
    if (sent) onDone(target);
  });
  document.body.append(dialog);
  dialog.showModal();
  refresh();
  if (dropped) choose(dropped);
}
