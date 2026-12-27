import { loadProfile } from '../auth.ts';
import { hydrateIcons } from '../icons/kit.ts';
import { documentToHtml, hydratePreviewImages } from '../editor/preview.ts';
import { hydrateEmbeds } from '../editor/socialEmbed.ts';
import { workbookFrom } from '../sheets/model.ts';
import { mountReadOnlyWorkbook } from '../sheets/viewer.ts';
import { createTid, DOCUMENT_COLLECTION, errorMessage, SHEET_COLLECTION } from '../store.ts';
import { blobsIn, canEdit, GROUP_FILE_ROUTE, GROUPS_PATH, groupPath, type MyRole, roleOf } from '../../shared/groups.ts';
import { EditLock } from './lock.ts';
import { GroupSpace, wrapGroup } from './spaces.ts';
import { GroupStore } from './store.ts';
import { button, el, type GroupPageOptions, icon } from './ui.ts';

// A document or spreadsheet in a group. One person edits at a time, in the
// same editor as their own files; everyone else reads it, and can start
// editing once that person leaves.

const POLL_MS = 10_000;

export async function mountGroupFile(options: GroupPageOptions) {
  const { root, store } = options;
  const match = window.location.pathname.match(GROUP_FILE_ROUTE);
  if (!match) { window.location.replace(GROUPS_PATH); return; }
  const [, owner, key, kind, rkey] = match;
  const back = groupPath(owner, key);
  const space = new GroupSpace(store.oauthSession, owner, key);
  const shared = new GroupStore(store.oauthSession, space);
  const read = () => (kind === 'sheet' ? shared.getSheet(rkey) : shared.getDocument(rkey));
  const fresh = new URLSearchParams(window.location.search).has('new');

  const message = (text: string) => root.replaceChildren(el('main', { class: 'group-file' },
    el('p', {}, el('a', { href: back }, icon('fa-arrow-left'), ' Back to the group')),
    el('p', { role: 'status' }, text),
  ));

  let role: MyRole;
  let record: Record<string, unknown> | undefined;
  try {
    role = roleOf(await space.group(), owner, store.did);
    if (!role) {
      message('You aren\'t in this group. Ask the person who made it to add you.');
      root.querySelector('main')!.append(button('Remove from my list', async () => { await store.deleteGroupRef(key); window.location.assign(GROUPS_PATH); }));
      return;
    }
    record = await read();
    if (!record && !(fresh && canEdit(role))) { message('This file isn\'t in the group. It may have been deleted.'); return; }
  } catch (error) { message(errorMessage(wrapGroup(error))); return; }

  let holder: string | undefined;
  if (canEdit(role)) {
    const lock = new EditLock(space, rkey, () => {
      window.alert('Someone else started editing this file while you were away. Copy anything you still need, then reload.');
    });
    try {
      holder = await lock.acquire();
    } catch (error) { message(errorMessage(wrapGroup(error))); return; }
    if (!holder) {
      shared.editing = { collection: kind === 'sheet' ? SHEET_COLLECTION : DOCUMENT_COLLECTION, rkey, check: () => lock.check() };
      document.body.classList.add('is-editor', ...(kind === 'sheet' ? ['is-sheet'] : []));
      // After the first save it isn't a new file, so reloading won't make it again.
      shared.saved = () => { if (window.location.search) window.history.replaceState(null, '', window.location.pathname); };
      const saveMine = async (record: Record<string, unknown>) => {
        for (const [cid, mimeType] of blobsIn(record)) {
          const found = await space.blob(cid);
          if (found && found.repo !== store.did) await store.uploadBlob(new File([found.bytes as BlobPart], 'file', { type: mimeType || found.type }));
        }
        const copy = createTid();
        await (kind === 'sheet' ? store.putSheet(copy, record) : store.putDocument(copy, record));
        return copy;
      };
      const group = { back, base: () => shared.base(), saveWith: (save: () => Promise<void>) => { lock.save = save; }, saveMine };
      const common = { ...options, store: shared, rkey, group };
      if (kind === 'sheet') {
        const { mountSheetEditor } = await import('../sheets/editor.ts');
        await mountSheetEditor(common);
      } else {
        const { mountEditor } = await import('../editor/index.ts');
        await mountEditor(common);
      }
      return;
    }
  }

  // --- Reading ---
  const note = el('span', {});
  const action = el('span', {});
  const title = el('h1', kind === 'sheet' ? {} : { class: 'visually-hidden' });
  const content = el('div', { class: kind === 'sheet' ? 'group-file__sheet' : 'group-file__page doc-page' });
  root.replaceChildren(el('main', { class: 'group-file' },
    el('p', {}, el('a', { href: back }, icon('fa-arrow-left'), ' Back to the group')),
    el('div', { class: 'group-file__banner', role: 'status' }, icon('fa-eye'), note, action),
    title, content,
  ));

  let drawn = '';
  const draw = (value: Record<string, unknown> | undefined) => {
    const next = JSON.stringify(value ?? null);
    if (next === drawn) return;
    drawn = next;
    title.textContent = String(value?.title || 'Untitled');
    if (!value) { content.textContent = 'Nothing has been saved yet.'; return; }
    if (kind === 'sheet') {
      content.replaceChildren();
      mountReadOnlyWorkbook(content, workbookFrom(value.workbook));
      return;
    }
    content.innerHTML = documentToHtml({ ...(value.document as Record<string, unknown>), title: String(value.title || '') });
    hydratePreviewImages(content, (cid) => shared.blobUrl(cid));
    hydrateEmbeds(content);
    void hydrateIcons(content);
  };

  let named: { did: string; name: string } | undefined;
  const say = async (who: string | undefined) => {
    if (!canEdit(role)) {
      note.textContent = 'You can read this file. Only editors can change it.';
      return;
    }
    if (!who) {
      note.textContent = 'Nobody is editing this now.';
      if (!action.firstChild) action.append(button('Start editing', () => window.location.reload(), 'button--primary'));
      return;
    }
    if (named?.did !== who) named = { did: who, name: (await loadProfile(who)).handle || who };
    note.textContent = `@${named.name} is editing. You can read it, and edit once they leave.`;
    action.replaceChildren();
  };

  draw(record);
  await say(holder);
  const poll = async () => {
    try {
      const [value, who] = await Promise.all([read(), canEdit(role) ? space.holder(rkey) : undefined]);
      draw(value);
      await say(who);
    } catch (error) { note.textContent = errorMessage(wrapGroup(error)); }
    window.setTimeout(() => { void poll(); }, POLL_MS);
  };
  window.setTimeout(() => { void poll(); }, POLL_MS);
}
