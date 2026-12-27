import { loadProfile } from '../auth.ts';
import { hydrateIcons } from '../icons/kit.ts';
import { documentToHtml, hydratePreviewImages } from '../editor/preview.ts';
import { hydrateEmbeds } from '../editor/socialEmbed.ts';
import { workbookFrom } from '../sheets/model.ts';
import { mountReadOnlyWorkbook } from '../sheets/viewer.ts';
import { createTid, DOCUMENT_COLLECTION, errorMessage, SHEET_COLLECTION } from '../store.ts';
import { blobsIn, canEdit, type Group, GROUP_FILE_ROUTE, GROUPS_PATH, groupPath, type MyRole, roleOf } from '../../shared/groups.ts';
import { toast } from '../dialog.ts';
import type { Together } from '../live/open.ts';
import type { Refused } from '../live/session.ts';
import { EditLock } from './lock.ts';
import { GroupSpace, wrapGroup } from './spaces.ts';
import { GroupStore } from './store.ts';
import { button, el, type GroupPageOptions, icon } from './ui.ts';

// A document or spreadsheet in a group. One person edits at a time, in the
// same editor as their own files; everyone else reads it, and can start
// editing once that person leaves. In a group that has live editing, documents
// are edited together instead (live/).

const POLL_MS = 10_000;

// Said when a group has live editing but this page can't join it.
const NOT_TOGETHER: Partial<Record<Refused, string>> = {
  cap: 'Editing together has reached its limit for this month, so one person edits at a time.',
  permission: 'To edit together with others, sign out, then sign in again.',
  unreachable: 'Editing together isn\'t available right now, so one person edits at a time.',
  'old-page': 'AT Drive has been updated. Reload to edit together with others.',
};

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

  let group: Group;
  let role: MyRole;
  let record: Record<string, unknown> | undefined;
  try {
    group = await space.group();
    role = roleOf(group, owner, store.did);
    if (!role) {
      message('You aren\'t in this group. Ask the person who made it to add you.');
      root.querySelector('main')!.append(button('Remove from my list', async () => { await store.deleteGroupRef(key); window.location.assign(GROUPS_PATH); }));
      return;
    }
    record = await read();
    if (!record && !(fresh && canEdit(role))) { message('This file isn\'t in the group. It may have been deleted.'); return; }
  } catch (error) { message(errorMessage(wrapGroup(error))); return; }

  // After the first save it isn't a new file, so reloading won't make it again.
  shared.saved = () => { if (window.location.search) window.history.replaceState(null, '', window.location.pathname); };
  const edit = async (saveWith: (save: () => Promise<void>) => void, live?: Together) => {
    document.body.classList.add('is-editor', ...(kind === 'sheet' ? ['is-sheet'] : []));
    const saveMine = async (record: Record<string, unknown>) => {
      for (const [cid, mimeType] of blobsIn(record)) {
        const found = await space.blob(cid);
        if (found && found.repo !== store.did) await store.uploadBlob(new File([found.bytes as BlobPart], 'file', { type: mimeType || found.type }));
      }
      const copy = createTid();
      await (kind === 'sheet' ? store.putSheet(copy, record) : store.putDocument(copy, record));
      return copy;
    };
    const common = { ...options, store: shared, rkey, group: { back, base: () => shared.base(), saveWith, saveMine, live } };
    if (kind === 'sheet') {
      const { mountSheetEditor } = await import('../sheets/editor.ts');
      await mountSheetEditor(common);
    } else {
      const { mountEditor } = await import('../editor/index.ts');
      await mountEditor(common);
    }
  };

  let holder: string | undefined;
  const keys = kind === 'document' ? group.live?.keys : undefined;
  if (canEdit(role) && keys) {
    try {
      const { openTogether } = await import('../live/open.ts');
      const opened = await openTogether({ space, shared, keys, rkey, fresh });
      if ('together' in opened) { await edit(opened.together.hold, opened.together); return; }
      if ('missing' in opened) { message('This file isn\'t in the group. It may have been deleted.'); return; }
      if ('changed' in opened) { message('This document changed while it was opening. Reload to try again.'); return; }
      if ('solo' in opened) holder = opened.solo;
      else {
        const why = NOT_TOGETHER[opened.refused];
        if (why) toast(why);
      }
    } catch (error) { message(errorMessage(wrapGroup(error))); return; }
  }
  if (canEdit(role) && !holder) {
    const lock = new EditLock(space, rkey, () => {
      window.alert('Someone else started editing this file while you were away. Copy anything you still need, then reload.');
    });
    try {
      holder = await lock.acquire();
    } catch (error) { message(errorMessage(wrapGroup(error))); return; }
    if (!holder) {
      shared.editing = { collection: kind === 'sheet' ? SHEET_COLLECTION : DOCUMENT_COLLECTION, rkey, check: () => lock.check() };
      await edit((save) => { lock.save = save; });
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
  // Set while people are editing together and this page follows along.
  let following = false;
  const say = async (who: string | undefined) => {
    if (following) return;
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
      if (!following) {
        const [value, who] = await Promise.all([read(), canEdit(role) ? space.holder(rkey) : undefined]);
        if (!following) { draw(value); await say(who); }
      }
    } catch (error) { note.textContent = errorMessage(wrapGroup(error)); }
    window.setTimeout(() => { void poll(); }, POLL_MS);
  };
  window.setTimeout(() => { void poll(); }, POLL_MS);

  if (keys && !canEdit(role)) {
    const people = el('span', { class: 'live-people', role: 'group', hidden: '', 'data-live-people': '' });
    action.before(people);
    const { followLive } = await import('../live/follow.ts');
    followLive({
      where: { session: space.session, owner, group: key, file: rkey, keys },
      people,
      show: (document, who) => {
        following = true;
        // Not the saved copy any more, so the next one is drawn whatever it is.
        drawn = '';
        note.textContent = who;
        title.textContent = String(document.title);
        return { root: content, blobUrl: (cid) => shared.blobUrl(cid) };
      },
      over: (goneFor) => {
        following = false;
        if (goneFor) { window.location.reload(); return; }
        void say(undefined);
      },
    });
  }
}
