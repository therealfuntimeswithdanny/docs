import { draftEscapeHtml as esc } from '../html.ts';
import { mountPeople, type PeopleList } from '../groups/peopleList.ts';
import { errorMessage, PermissionError, type DocsStore, type ShareKind } from '../store.ts';
import { createDomainPicker } from '../domains/picker.ts';
import { featureOn } from '../features.ts';
import { hiddenCommentsOf, SHARE_COLLECTION, sharedPath } from '../../shared/share.ts';
import { SHEET_SHARE_COLLECTION, sharedSheetPath } from '../../shared/sheetShare.ts';
import { DECK_SHARE_COLLECTION, sharedDeckPath } from '../../shared/deckShare.ts';

// The Share dialog, laid out like Google Docs': who has access, General
// access (Restricted or Anyone with the link), Copy link and a QR code.
// Sharing writes a public cc.coffeencode.docs.share record with this
// document's rkey; while it exists every save updates it, and choosing
// Restricted deletes it. With Anyone with the link, the role is Viewer or
// Commenter (allowComments on the record: readers may then comment).

// Templates are published from their own page, not from this dialog.
type DialogKind = Extract<ShareKind, 'document' | 'sheet' | 'deck'>;
const NOUNS: Record<DialogKind, string> = { document: 'document', sheet: 'spreadsheet', deck: 'presentation' };
const COLLECTIONS: Record<DialogKind, string> = { document: SHARE_COLLECTION, sheet: SHEET_SHARE_COLLECTION, deck: DECK_SHARE_COLLECTION };
const PATHS: Record<DialogKind, (did: string, rkey: string) => string> = { document: sharedPath, sheet: sharedSheetPath, deck: sharedDeckPath };

export const shareDialogFor = (kind: DialogKind) => `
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
        <div data-share-people hidden></div>
        <h2 class="share-dialog__heading" data-share-general>General access</h2>
        <div class="share-access" data-share-access-row data-share-general>
          <span class="share-access__icon" data-share-icon aria-hidden="true"><i class="fa-solid fa-lock"></i></span>
          <div class="share-access__main">
            <select class="share-access__select" data-share-access aria-label="General access">
              <option value="restricted">Restricted</option>
              <option value="link">Anyone with the link</option>
            </select>
            <p class="share-access__hint" data-share-hint>Only you can open this ${NOUNS[kind]}.</p>
          </div>
          <select class="share-access__select share-access__role" data-share-role hidden aria-label="Role for people with the link" title="Viewers can read, download and make a copy. Commenters can also comment. Only you can edit.">
            <option value="viewer">Viewer</option>
            <option value="commenter">Commenter</option>
          </select>
        </div>
        ${kind === 'deck' ? `<label class="share-dialog__notes" data-share-notes-row hidden><input type="checkbox" data-share-notes> <span>Include speaker notes</span></label>` : ''}
        <div class="domain-pick" data-share-domain hidden></div>
        <div class="share-dialog__qr" data-share-qr hidden>
          <div data-share-qr-code></div>
          <p>Scan to open the shared ${NOUNS[kind]}.</p>
        </div>
        <p class="share-dialog__status" data-share-status role="status" aria-live="polite"></p>
        <div class="share-dialog__footer">
          <button type="button" class="button share-dialog__copy" data-share-copy data-share-general><i class="fa-solid fa-link" aria-hidden="true"></i> Copy link</button>
          <button type="button" class="button share-dialog__qr-toggle" data-share-qr-toggle data-share-general aria-pressed="false" title="Show a QR code for the link"><i class="fa-solid fa-qrcode" aria-hidden="true"></i> QR code</button>
          <span class="share-dialog__spacer"></span>
          <button type="button" class="button button--primary" data-dialog-close>Done</button>
        </div>
      </section>
      <section class="share-confirm" data-share-confirm hidden aria-labelledby="share-confirm-title">
        <span class="share-confirm__icon" aria-hidden="true"><i class="fa-solid fa-earth-americas"></i></span>
        <h1 id="share-confirm-title">Make this ${NOUNS[kind]} public?</h1>
        <p>Sharing creates a <strong>public record</strong> (<code>${COLLECTIONS[kind]}</code>) on your account. <strong>Anyone with the link can read it.</strong></p>
        <ul class="share-confirm__list">
          <li>Public records aren't hidden. Apps and services that index your account can find and copy it, not only people you send the link to.</li>
          <li>While sharing is on, your edits are published as you save.</li>
          <li>Turning sharing off deletes the record, but copies others already made may remain.</li>
          <li>Your version history stays private.</li>
          ${kind === 'deck' ? '<li>Your speaker notes stay private too, unless you choose to include them.</li>' : ''}
        </ul>
        <div class="doc-dialog__actions">
          <button type="button" class="button" data-share-cancel>Cancel</button>
          <button type="button" class="button button--primary" data-share-confirm-button><i class="fa-solid fa-earth-americas" aria-hidden="true"></i> Share publicly</button>
        </div>
      </section>
    </div>
  </dialog>`;
export const shareDialogMarkup = shareDialogFor('document');

export type ShareOptions = {
  // A spreadsheet shares its workbook and a presentation its deck
  // (currentDocument returns them).
  kind?: DialogKind;
  store: DocsStore;
  rkey: string;
  page: HTMLElement;
  avatarUrl?: string;
  accountLabel?: string;
  title: () => string;
  currentDocument: () => Record<string, unknown>;
  // Saves the private document first, so the two never drift apart.
  flush: () => Promise<void>;
  // undefined: it couldn't be checked (a network error, say).
  onSharedChange: (shared: boolean | undefined) => void;
  // Called when the Commenter role is turned on or off.
  onCommentsChange?: (allowed: boolean) => void;
  // Whether it can be given a public link here. Without, only people are shown.
  general?: boolean;
  // Sharing with people one by one, where the owner has that.
  people?: { list: PeopleList; mayAdd: boolean; warning?: () => string };
  // Before the public copy is written with this document.
  beforePublish?: (document: Record<string, unknown>) => Promise<void>;
  // What a presentation's public copy holds: without the speaker notes unless
  // they're included.
  publicDeck?: (deck: Record<string, unknown>, notes: boolean) => Record<string, unknown>;
};

export function createShare({ kind = 'document', store, rkey, page, avatarUrl, accountLabel, title, currentDocument, flush, onSharedChange, onCommentsChange, general = true, people, beforePublish, publicDeck }: ShareOptions) {
  const noun = NOUNS[kind];
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => page.querySelector<T>(selector)!;
  const dialog = $<HTMLDialogElement>('[data-share-dialog]');
  const main = $('[data-share-main]');
  const confirm = $('[data-share-confirm]');
  const access = $<HTMLSelectElement>('[data-share-access]');
  const hint = $('[data-share-hint]');
  const icon = $('[data-share-icon]');
  const role = $<HTMLSelectElement>('[data-share-role]');
  const status = $('[data-share-status]');
  const copyButton = $<HTMLButtonElement>('[data-share-copy]');
  const qrToggle = $<HTMLButtonElement>('[data-share-qr-toggle]');
  const qrBox = $('[data-share-qr]');

  const peopleBox = people && mountPeople($('[data-share-people]'), people.list, (text, isError = false) => { setStatus(text, isError); if (!busy) render(); }, { noun, warning: people.warning });

  let shared: boolean | undefined;
  // When the public copy was last written.
  let publishedAt = '';
  let createdAt: string | undefined;
  let allowComments = false;
  let hiddenComments: string[] = [];
  // Whether a presentation's public copy has the speaker notes.
  let withNotes = false;
  const notesBox = page.querySelector<HTMLInputElement>('[data-share-notes]');
  let busy = false;
  // Why the last check of whether the document is shared failed, if it did.
  let loadError = '';

  // The public copy is written and deleted one thing at a time, so turning
  // sharing off can't be undone by a save that was on its way.
  let queue: Promise<unknown> = Promise.resolve();
  let stopped = false;
  // Which publish is the latest to be asked for, and to be written.
  let asked = 0;
  let written = 0;
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work);
    queue = run.catch(() => {});
    return run;
  };

  const domain = featureOn('customDomains')
    ? createDomainPicker({ session: store.oauthSession, kind, rkey, box: $('[data-share-domain]'), onChange: () => render() })
    : undefined;
  const link = () => domain?.url() ?? `${window.location.origin}${PATHS[kind](store.did, rkey)}`;
  const setStatus = (text: string, isError = false) => {
    status.textContent = text;
    status.classList.toggle('is-error', isError);
  };

  $('[data-share-account]').textContent = accountLabel || store.did;
  if (avatarUrl) $('[data-share-avatar]').innerHTML = `<img src="${esc(avatarUrl)}" alt="">`;

  const render = () => {
    // One that's public already can still be made private.
    dialog.querySelectorAll<HTMLElement>('[data-share-general]').forEach((part) => { part.hidden = !general && shared !== true; });
    const isShared = shared === true;
    access.value = isShared ? 'link' : 'restricted';
    access.disabled = busy || shared === undefined;
    hint.textContent = shared === undefined ? (loadError ? `Couldn't check whether this ${noun} is shared: ${loadError}` : 'Checking…')
      : isShared ? `Anyone on the internet with the link can ${allowComments ? 'comment' : kind === 'deck' ? 'view and play it' : 'view'}. It is a public record on your account.`
        : peopleBox?.count ? `Only the people above can open this ${noun}.` : `Only you can open this ${noun}.`;
    icon.innerHTML = `<i class="fa-solid ${isShared ? 'fa-earth-americas' : 'fa-lock'}"></i>`;
    icon.classList.toggle('is-public', isShared);
    role.hidden = !isShared;
    role.value = allowComments ? 'commenter' : 'viewer';
    role.disabled = busy;
    if (notesBox) {
      notesBox.closest<HTMLElement>('[data-share-notes-row]')!.hidden = !isShared;
      notesBox.checked = withNotes;
      notesBox.disabled = busy;
    }
    copyButton.disabled = !isShared;
    copyButton.title = isShared ? link() : 'Choose “Anyone with the link” to get a link';
    qrToggle.disabled = !isShared;
    // These are for the public link: the people it's shared with have their own.
    if (!isShared && peopleBox?.count) copyButton.hidden = qrToggle.hidden = true;
    if (!isShared) { qrBox.hidden = true; qrToggle.setAttribute('aria-pressed', 'false'); }
    else if (!qrBox.hidden) void drawQr();
    // Only a shared file can be on a domain.
    if (!isShared) $('[data-share-domain]').hidden = true;
  };

  const showConfirm = (open: boolean) => {
    main.hidden = open;
    confirm.hidden = !open;
    (open ? $('[data-share-cancel]') : access).focus();
  };

  const record = (now: string, document = currentDocument()) => (kind === 'deck' ? {
    createdAt: createdAt || now,
    updatedAt: now,
    title: title() || 'Untitled presentation',
    ...(withNotes ? { notes: true } : {}),
    deck: publicDeck!(document, withNotes),
    allowComments,
    hiddenComments,
  } : kind === 'sheet' ? {
    createdAt: createdAt || now,
    updatedAt: now,
    title: title() || 'Untitled spreadsheet',
    workbook: document,
    allowComments,
    hiddenComments,
  } : {
    createdAt: createdAt || now,
    updatedAt: now,
    title: typeof document.title === 'string' ? document.title : title(),
    document,
    allowComments,
    hiddenComments,
  });
  const setComments = (allowed: boolean, hidden: string[]) => {
    const changed = allowed !== allowComments;
    allowComments = allowed;
    hiddenComments = hidden;
    if (changed) onCommentsChange?.(allowed);
  };

  const setShared = (value: boolean | undefined) => {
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
      const document = currentDocument();
      await beforePublish?.(document);
      createdAt = now;
      asked += 1;
      const turn = asked;
      await inTurn(async () => { await store.putShare(rkey, record(now, document), kind); written = turn; });
      publishedAt = now;
      setShared(true);
      setStatus(`Anyone with the link can now view this ${noun}.${peopleBox?.count ? ' What others write is added to the public copy while you have it open.' : ''}`);
      void domain?.load();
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
      await inTurn(async () => {
        await store.deleteShare(rkey, kind);
        createdAt = undefined;
        withNotes = false;
        setComments(false, []);
        setShared(false);
      });
      setStatus('Sharing is off. The public record was deleted.');
    } catch (error) {
      setStatus(`Could not turn off sharing: ${errorMessage(error)}`, true);
    } finally {
      busy = false;
      render();
    }
  };

  role.addEventListener('change', async () => {
    const allow = role.value === 'commenter';
    busy = true;
    render();
    setStatus(allow ? 'Letting people with the link comment…' : 'Making people with the link viewers…');
    try {
      // Change only the role, on the live record: comments removed on the
      // shared page (or in another tab) since this page opened stay removed,
      // and the public copy keeps the last saved text.
      await inTurn(async () => {
        const existing = await store.getShare(rkey, kind);
        if (!existing) {
          setComments(false, []);
          setShared(false);
          throw new Error(`This ${noun} is no longer shared.`);
        }
        const previous = { allowed: allowComments, hidden: hiddenComments };
        setComments(allow, hiddenCommentsOf(existing.hiddenComments));
        try {
          await store.putShare(rkey, { ...existing, allowComments: allow }, kind);
        } catch (error) {
          setComments(previous.allowed, previous.hidden);
          throw error;
        }
      });
      setStatus(allow
        ? 'People with the link can now comment. Their comments are public records in their own accounts.'
        : 'People with the link can view, but no longer comment.');
    } catch (error) {
      setStatus(`Could not change the role: ${errorMessage(error)}`, true);
    } finally {
      busy = false;
      render();
    }
  });

  notesBox?.addEventListener('change', async () => {
    const before = withNotes;
    const wanted = notesBox.checked;
    withNotes = wanted;
    busy = true;
    render();
    setStatus(withNotes ? 'Adding the speaker notes to the public copy…' : 'Taking the speaker notes out of the public copy…');
    try {
      await flush();
      const now = new Date().toISOString();
      asked += 1;
      const turn = asked;
      await inTurn(async () => {
        const existing = await store.getShare(rkey, kind);
        if (!existing) { setComments(false, []); setShared(false); throw new Error(`This ${noun} is no longer shared.`); }
        // A save that was on its way has just read the choice from before.
        withNotes = wanted;
        // Comments removed on the shared page since stay removed.
        setComments(existing.allowComments === true, hiddenCommentsOf(existing.hiddenComments));
        await store.putShare(rkey, record(now), kind);
        written = turn;
        publishedAt = now;
      });
      setStatus(wanted ? 'People with the link can now read your speaker notes.' : 'The speaker notes are private again.');
    } catch (error) {
      withNotes = before;
      setStatus(`Could not change that: ${errorMessage(error)}`, true);
    } finally {
      busy = false;
      render();
    }
  });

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

  const drawQr = async () => {
    const { default: qrcode } = await import('qrcode-generator');
    const code = qrcode(0, 'M');
    code.addData(link());
    code.make();
    $('[data-share-qr-code]').innerHTML = code.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  };

  qrToggle.addEventListener('click', async () => {
    const show = qrBox.hidden;
    qrToggle.setAttribute('aria-pressed', String(show));
    if (show) await drawQr();
    qrBox.hidden = !show;
  });

  dialog.addEventListener('close', () => { showConfirm(false); setStatus(''); });
  // Adding someone can take a moment, and leads to another page.
  dialog.addEventListener('cancel', (event) => { if (peopleBox?.busy) event.preventDefault(); });

  return {
    get shared() { return shared === true; },
    get allowComments() { return shared === true && allowComments; },
    get hiddenComments() { return hiddenComments; },
    // Whether it's known if the document is shared (see load).
    get known() { return shared !== undefined; },
    // Whether the public copy is from before this, as when others wrote while
    // its owner was away.
    behind(savedAt: string) { return shared === true && (Date.parse(publishedAt) || 0) < Date.parse(savedAt); },
    // Finds out whether the document is shared; it never throws. Without the
    // sharing permission it can't be. Any other failure leaves it unknown,
    // rather than calling a shared document private (and leaving its public
    // copy behind as it's edited): saving and opening the dialog check again.
    async load() {
      try {
        const existing = await store.getShare(rkey, kind);
        loadError = '';
        createdAt = typeof existing?.createdAt === 'string' ? existing.createdAt : undefined;
        publishedAt = typeof existing?.updatedAt === 'string' ? existing.updatedAt : '';
        withNotes = existing?.notes === true;
        setComments(existing?.allowComments === true, hiddenCommentsOf(existing?.hiddenComments));
        setShared(Boolean(existing));
      } catch (error) {
        if (error instanceof PermissionError) { loadError = ''; setShared(false); return; }
        loadError = errorMessage(error);
        setShared(undefined);
      }
    },
    open() {
      $('[data-share-title]').textContent = title() || `Untitled ${noun}`;
      if (shared === undefined) loadError = ''; // checking again, below
      render();
      showConfirm(false);
      dialog.showModal();
      if (shared === undefined) void this.load().then(() => { if (shared) void domain?.load(); });
      else if (shared) void domain?.load();
      if (people) void peopleBox!.show(people.mayAdd).then(render);
    },
    // Called after every successful save while shared.
    async publish(document: Record<string, unknown>, now: string) {
      if (shared !== true || stopped) return;
      asked += 1;
      const turn = asked;
      // This can take a while: sharing can be turned off meanwhile, or a newer
      // text published.
      await beforePublish?.(document);
      await inTurn(async () => {
        if (shared !== true || stopped || turn < written) return;
        // Sharing settings can change in another tab (or on the shared page,
        // where the owner removes comments): take them from the live record.
        const existing = await store.getShare(rkey, kind);
        if (!existing) { setComments(false, []); setShared(false); return; }
        setComments(existing.allowComments === true, hiddenCommentsOf(existing.hiddenComments));
        withNotes = existing.notes === true;
        await store.putShare(rkey, record(now, document), kind);
        written = turn;
        publishedAt = now;
      });
    },
    // The document is being deleted: nothing more is published, unless that fails.
    async stop() { stopped = true; await queue; },
    resume() { stopped = false; },
    // Removes someone's comment from this file (hides it for everyone).
    async hideComment(uri: string) {
      await inTurn(async () => {
        const existing = await store.getShare(rkey, kind);
        if (!existing) throw new Error(`This ${noun} is no longer shared.`);
        const hidden = [...new Set([...hiddenCommentsOf(existing.hiddenComments), uri])];
        await store.putShare(rkey, { ...existing, hiddenComments: hidden }, kind);
        setComments(existing.allowComments === true, hidden);
      });
    },
  };
}
