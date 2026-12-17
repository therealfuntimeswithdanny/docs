import { draftEscapeHtml as esc } from '../html.ts';
import { errorMessage, type DocsStore } from '../store.ts';
import { SHARE_COLLECTION, sharedPath } from '../../shared/share.ts';

// The Share dialog, laid out like Google Docs': who has access, General
// access (Restricted or Anyone with the link), Copy link and a QR code.
// Sharing writes a public cc.coffeencode.docs.share record with this
// document's rkey; while it exists every save updates it, and choosing
// Restricted deletes it.

export const shareDialogMarkup = `
  <dialog class="doc-dialog share-dialog" data-share-dialog aria-labelledby="share-dialog-title">
    <div class="doc-dialog__card share-dialog__card">
      <section data-share-main>
        <h1 id="share-dialog-title">Share “<span data-share-title></span>”</h1>
        <h2 class="share-dialog__heading">People with access</h2>
        <div class="share-person">
          <span class="share-person__avatar" data-share-avatar><i class="fa-solid fa-circle-user" aria-hidden="true"></i></span>
          <span class="share-person__name"><strong data-share-account></strong> (you)</span>
          <span class="share-person__role">Owner</span>
        </div>
        <h2 class="share-dialog__heading">General access</h2>
        <div class="share-access" data-share-access-row>
          <span class="share-access__icon" data-share-icon aria-hidden="true"><i class="fa-solid fa-lock"></i></span>
          <div class="share-access__main">
            <select class="share-access__select" data-share-access aria-label="General access">
              <option value="restricted">Restricted</option>
              <option value="link">Anyone with the link</option>
            </select>
            <p class="share-access__hint" data-share-hint>Only you can open this document.</p>
          </div>
          <span class="share-access__role" data-share-role hidden title="People with the link can read, download and make a copy. Only you can edit.">Viewer</span>
        </div>
        <div class="share-dialog__qr" data-share-qr hidden>
          <div data-share-qr-code></div>
          <p>Scan to open the shared document.</p>
        </div>
        <p class="share-dialog__status" data-share-status role="status" aria-live="polite"></p>
        <div class="share-dialog__footer">
          <button type="button" class="button share-dialog__copy" data-share-copy><i class="fa-solid fa-link" aria-hidden="true"></i> Copy link</button>
          <button type="button" class="button share-dialog__qr-toggle" data-share-qr-toggle aria-pressed="false" title="Show a QR code for the link"><i class="fa-solid fa-qrcode" aria-hidden="true"></i> QR code</button>
          <span class="share-dialog__spacer"></span>
          <button type="button" class="button button--primary" data-dialog-close>Done</button>
        </div>
      </section>
      <section class="share-confirm" data-share-confirm hidden aria-labelledby="share-confirm-title">
        <span class="share-confirm__icon" aria-hidden="true"><i class="fa-solid fa-earth-americas"></i></span>
        <h1 id="share-confirm-title">Make this document public?</h1>
        <p>Sharing creates a <strong>public record</strong> (<code>${SHARE_COLLECTION}</code>) on your PDS. <strong>Anyone with the link can read it.</strong></p>
        <ul class="share-confirm__list">
          <li>Public records on the AT Protocol aren't hidden. Apps and services that index your account can find and copy it, not only people you send the link to.</li>
          <li>While sharing is on, your edits are published as you save.</li>
          <li>Turning sharing off deletes the record, but copies others already made may remain.</li>
          <li>Your version history stays private.</li>
        </ul>
        <div class="doc-dialog__actions">
          <button type="button" class="button" data-share-cancel>Cancel</button>
          <button type="button" class="button button--primary" data-share-confirm-button><i class="fa-solid fa-earth-americas" aria-hidden="true"></i> Share publicly</button>
        </div>
      </section>
    </div>
  </dialog>`;

export type ShareOptions = {
  store: DocsStore;
  rkey: string;
  page: HTMLElement;
  avatarUrl?: string;
  accountLabel?: string;
  title: () => string;
  currentDocument: () => Record<string, unknown>;
  // Saves the private document first, so the two never drift apart.
  flush: () => Promise<void>;
  onSharedChange: (shared: boolean) => void;
};

export function createShare({ store, rkey, page, avatarUrl, accountLabel, title, currentDocument, flush, onSharedChange }: ShareOptions) {
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => page.querySelector<T>(selector)!;
  const dialog = $<HTMLDialogElement>('[data-share-dialog]');
  const main = $('[data-share-main]');
  const confirm = $('[data-share-confirm]');
  const access = $<HTMLSelectElement>('[data-share-access]');
  const hint = $('[data-share-hint]');
  const icon = $('[data-share-icon]');
  const role = $('[data-share-role]');
  const status = $('[data-share-status]');
  const copyButton = $<HTMLButtonElement>('[data-share-copy]');
  const qrToggle = $<HTMLButtonElement>('[data-share-qr-toggle]');
  const qrBox = $('[data-share-qr]');

  let shared: boolean | undefined;
  let createdAt: string | undefined;
  let busy = false;

  const link = () => `${window.location.origin}${sharedPath(store.did, rkey)}`;
  const setStatus = (text: string, isError = false) => {
    status.textContent = text;
    status.classList.toggle('is-error', isError);
  };

  $('[data-share-account]').textContent = accountLabel || store.did;
  if (avatarUrl) $('[data-share-avatar]').innerHTML = `<img src="${esc(avatarUrl)}" alt="">`;

  const render = () => {
    const isShared = shared === true;
    access.value = isShared ? 'link' : 'restricted';
    access.disabled = busy || shared === undefined;
    hint.textContent = shared === undefined ? 'Checking…'
      : isShared ? 'Anyone on the internet with the link can view. It is a public record on your PDS.'
        : 'Only you can open this document.';
    icon.innerHTML = `<i class="fa-solid ${isShared ? 'fa-earth-americas' : 'fa-lock'}"></i>`;
    icon.classList.toggle('is-public', isShared);
    role.hidden = !isShared;
    copyButton.disabled = !isShared;
    copyButton.title = isShared ? link() : 'Choose “Anyone with the link” to get a link';
    qrToggle.disabled = !isShared;
    if (!isShared) { qrBox.hidden = true; qrToggle.setAttribute('aria-pressed', 'false'); }
  };

  const showConfirm = (open: boolean) => {
    main.hidden = open;
    confirm.hidden = !open;
    (open ? $('[data-share-cancel]') : access).focus();
  };

  const record = (now: string, document = currentDocument()) => ({
    createdAt: createdAt || now,
    updatedAt: now,
    title: typeof document.title === 'string' ? document.title : title(),
    document,
  });

  const setShared = (value: boolean) => {
    shared = value;
    render();
    onSharedChange(value);
  };

  const turnOn = async () => {
    busy = true;
    render();
    setStatus('Sharing…');
    try {
      await flush();
      const now = new Date().toISOString();
      createdAt = now;
      await store.putShare(rkey, record(now));
      setShared(true);
      setStatus('Anyone with the link can now view this document.');
    } catch (error) {
      createdAt = undefined;
      setStatus(`Could not share: ${errorMessage(error)}`, true);
    } finally {
      busy = false;
      render();
    }
  };

  const turnOff = async () => {
    busy = true;
    render();
    setStatus('Turning off sharing…');
    try {
      await store.deleteShare(rkey);
      createdAt = undefined;
      setShared(false);
      setStatus('Sharing is off. The public record was deleted.');
    } catch (error) {
      setStatus(`Could not turn off sharing: ${errorMessage(error)}`, true);
    } finally {
      busy = false;
      render();
    }
  };

  access.addEventListener('change', () => {
    if (access.value === 'link' && !shared) { access.value = 'restricted'; showConfirm(true); }
    else if (access.value === 'restricted' && shared) void turnOff();
  });
  $('[data-share-cancel]').addEventListener('click', () => showConfirm(false));
  $('[data-share-confirm-button]').addEventListener('click', () => { showConfirm(false); void turnOn(); });

  copyButton.addEventListener('click', () => {
    void navigator.clipboard.writeText(link()).then(
      () => setStatus('Link copied.'),
      () => setStatus(`Copy this link: ${link()}`),
    );
  });

  qrToggle.addEventListener('click', async () => {
    const show = qrBox.hidden;
    qrToggle.setAttribute('aria-pressed', String(show));
    if (show) {
      const { default: qrcode } = await import('qrcode-generator');
      const code = qrcode(0, 'M');
      code.addData(link());
      code.make();
      $('[data-share-qr-code]').innerHTML = code.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    }
    qrBox.hidden = !show;
  });

  dialog.addEventListener('close', () => { showConfirm(false); setStatus(''); });

  return {
    get shared() { return shared === true; },
    async load() {
      try {
        const existing = await store.getShare(rkey);
        createdAt = typeof existing?.createdAt === 'string' ? existing.createdAt : undefined;
        setShared(Boolean(existing));
      } catch {
        // Without the sharing permission yet, the document can't be shared.
        setShared(false);
      }
    },
    open() {
      $('[data-share-title]').textContent = title() || 'Untitled document';
      render();
      showConfirm(false);
      dialog.showModal();
      if (shared === undefined) void this.load();
    },
    // Called after every successful save while shared.
    async publish(document: Record<string, unknown>, now: string) {
      if (shared !== true) return;
      await store.putShare(rkey, record(now, document));
    },
  };
}
