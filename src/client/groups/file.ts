import { approveGroups, loadProfile } from '../auth.ts';
import { hydrateIcons } from '../icons/kit.ts';
import { documentToHtml, hydratePreviewImages } from '../editor/preview.ts';
import { hydrateEmbeds } from '../editor/socialEmbed.ts';
import { sheetFrom } from '../sheets/changes.ts';
import { type Workbook, workbookFrom } from '../sheets/model.ts';
import { mountSheetPointers, type SheetPointers } from '../sheets/pointers.ts';
import { mountReadOnlyWorkbook } from '../sheets/viewer.ts';
import { createTid, DECK_COLLECTION, DOCUMENT_COLLECTION, errorMessage, FORM_COLLECTION, SHEET_COLLECTION } from '../store.ts';
import { canEdit, type Group, GROUP_FILE_ROUTE, type GroupRef, GROUPS_PATH, groupPath, type GroupFileKind, KIND_NOUNS, type MyRole, roleOf, SHARED_DOCUMENT_ROUTE, sharedDocumentPath, sharedKind } from '../../shared/groups.ts';
import { APP_PATH, formPath } from '../routes.ts';
import { confirmDialog, toast } from '../dialog.ts';
import { placeOf } from '../forms/place.ts';
import type { LiveContents } from '../forms/changes.ts';
import type { FormShape } from '../forms/live.ts';
import { picturesOf } from '../forms/pictures.ts';
import type { SharedForm } from '../forms/shared.ts';
import type { FormViewer } from '../forms/viewer.ts';
import type { DeckShape } from '../decks/live.ts';
import type { DeckViewer } from '../decks/follow.ts';
import { cursorsButton } from '../live/cursors.ts';
import type { DocShape } from '../live/doc.ts';
import type { Together } from '../live/open.ts';
import type { Refused } from '../live/session.ts';
import type { SheetShape } from '../sheets/live.ts';
import { keepTelling, NeedsApproval, tellRoster } from './atmosphere.ts';
import type { Hold, SharedDocument } from './chrome.ts';
import { bringFiles } from './listed.ts';
import { EditLock } from './lock.ts';
import { peopleIn } from './people.ts';
import { inSpace, peopleDialog, type PeopleList } from './peopleList.ts';
import { forgetRef, remember } from './refs.ts';
import { clearLeftover, deleteSharedDocument, FORM_WARNING, maySharePeople } from './shareDocument.ts';
import { GroupSpace, wrapGroup } from './spaces.ts';
import { GroupStore } from './store.ts';
import { contentsFrom, formSharing, formToEdit, openForm, withReviewers } from './formFile.ts';
import { button, el, type GroupPageOptions, icon } from './ui.ts';

// A document, spreadsheet, form or presentation in a group. One person edits at
// a time, in the same editor as their own files; everyone else reads it, and can
// start editing once that person leaves. In a group that has live editing, they're
// edited together instead (live/).
//
// The same page opens a file shared with people one by one, which is a space of
// its own with that one file (shareDocument.ts).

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
  const { pathname, search } = window.location;
  const inGroup = pathname.match(GROUP_FILE_ROUTE);
  const match = inGroup ?? pathname.match(SHARED_DOCUMENT_ROUTE);
  if (!match) { window.location.replace(GROUPS_PATH); return; }
  const [, owner, key] = match;
  // For a shared file, its space says which it is.
  let kind = (match[3] ?? 'document') as GroupFileKind;
  const noun = () => KIND_NOUNS[kind];
  let rkey = match[4] ?? '';
  const back = inGroup ? groupPath(owner, key) : APP_PATH;
  const backLabel = inGroup ? ' Back to the group' : ' Back to your files';
  const missing = inGroup ? 'This file isn\'t in the group. It may have been deleted.' : 'This file was deleted, or it isn\'t shared any more.';
  const space = new GroupSpace(store.oauthSession, owner, key, inGroup ? 'group' : 'document');
  const shared = new GroupStore(store.oauthSession, space);
  const read = () => (kind === 'sheet' ? shared.getSheet(rkey) : kind === 'form' ? shared.getOwnForm(rkey) : kind === 'deck' ? shared.getDeck(rkey) : shared.getDocument(rkey));
  const fresh = Boolean(inGroup) && new URLSearchParams(search).has('new');
  const added = !inGroup && new URLSearchParams(search).has('added');
  if (added && new URLSearchParams(search).get('review') === 'failed') toast('They can edit the form, but couldn\'t be made a reviewer. Try that again under People with access.');
  if (added) window.history.replaceState(null, '', pathname);

  // A form's link and answers are its maker's, whatever becomes of the group.
  const offerBack = async (box: Element) => {
    if (!inGroup) return;
    const own = await store.getOwnForm(rkey).catch(() => undefined);
    const place = placeOf(own);
    if (!own?.published || place?.owner !== owner || place.key !== key) return;
    box.append(el('p', {}, 'You made this form, so its link and its answers are still yours. '), button('Take it back into my files', async () => {
      if (!await confirmDialog('You get the form as it\'s live now, with its link and answers. It stops being the group\'s: what they change from now on is a copy that can\'t be sent, and your reviewers can no longer read the answers.', { title: 'Take this form back?', confirmLabel: 'Take it back' })) return;
      try {
        const { takeBack } = await import('../forms/shared.ts');
        if (await takeBack(store, rkey, { owner, key })) window.location.assign(formPath(rkey));
      } catch (error) { toast(errorMessage(error)); }
    }, 'button--primary'));
  };
  const message = (text: string, listed = false) => {
    root.replaceChildren(el('main', { class: 'group-file' },
      el('p', {}, el('a', { href: back }, icon('fa-arrow-left'), backLabel)),
      el('p', { role: 'status' }, text),
    ));
    if (kind === 'form') void offerBack(root.querySelector('main')!);
    if (listed) root.querySelector('main')!.append(button('Remove from my list', async () => { await forgetRef(store, owner, key); window.location.assign(inGroup ? GROUPS_PATH : APP_PATH); }));
  };

  let group: Group;
  let role: MyRole;
  let record: Record<string, unknown> | undefined;
  // Its address says which file it is, so it's asked for along with the group.
  const early = inGroup ? read() : undefined;
  early?.catch(() => { /* said below */ });
  try {
    group = await space.group();
    if (inGroup && group.document) { window.location.replace(sharedDocumentPath(owner, key)); return; }
    if (!inGroup) {
      if (!group.document) { window.location.replace(groupPath(owner, key)); return; }
      rkey = group.document;
      kind = sharedKind(group);
    }
    role = roleOf(group, owner, store.did);
    if (!role) { message(inGroup ? 'You aren\'t in this group. Ask whoever runs it to add you.' : 'This file isn\'t shared with you. Ask whoever sent you the link to add you.', true); return; }
    record = await (early ?? read());
    if (!record && !(fresh && canEdit(role))) { message(missing, !inGroup); return; }
  } catch (error) {
    message(errorMessage(wrapGroup(error, space.what)), !inGroup);
    if (error instanceof NeedsApproval) root.querySelector('main')!.append(button('Continue', () => approveGroups(store.did), 'button--primary'));
    return;
  }

  // --- A file shared one by one ---
  const mine = !inGroup && role === 'owner';
  const titled = String(record?.title || `Untitled ${noun()}`);
  const entry: Promise<GroupRef | undefined> = inGroup ? Promise.resolve(undefined)
    : remember(store, { owner, key, name: titled, document: rkey, ...(group.kind ? { kind: group.kind } : {}) }).catch(() => undefined);
  if (mine) {
    const cleared = entry.then((ref) => ref && clearLeftover(store, ref)).then((kept) => {
      if (kept) toast('Changes made on another device after you shared this are in your files, on their own.');
    }).catch(() => { /* next time */ });
    // What's left of a form in your own files says that it's yours to send.
    if (kind === 'form') await cleared;
  }
  // `edited`: the editor is open here, with or without others.
  let holding: Hold = (work) => work();
  const people = peopleIn(space, shared, (work) => holding(work));
  let form: SharedForm | undefined;
  const peopleHere = (hold: Hold | undefined, together: boolean): PeopleList => {
    if (hold) holding = hold;
    const list: PeopleList = {
      link: `${window.location.origin}${sharedDocumentPath(owner, key)}`,
      members: async () => (await space.group()).members,
      add: async (did, role) => {
        const alone = !(await space.group()).members.length;
        const { group: { live }, told } = await people.add(did, inSpace(role));
        // Until now there was nobody to edit it with.
        if (!hold || together || !alone || !live) return told;
        await hold(async () => {}, true);
        window.location.assign(`${pathname}?added=1`);
        return new Promise<never>(() => {});
      },
      setRole: async (did, role) => { await people.setRole(did, inSpace(role)); },
      remove: async ({ did, role }) => {
        const { shut } = await people.remove({ did, role: inSpace(role) });
        if (!shut) toast('They\'re removed, but if they have it open they may still see changes. Open this page again in a minute to stop that.');
      },
    };
    return form ? withReviewers(list, form) : list;
  };
  if (mine && group.members.length) {
    if (group.live) void people.prepare();
    // It couldn't be set up when the document was shared.
    else { await people.prepare(); group = await space.group().catch(() => group); }
  }

  if (kind === 'form' && canEdit(role)) {
    try {
      form = await openForm(store, rkey, { owner, key, ...(inGroup ? {} : { shared: true }) }, group, record);
    } catch (error) { message(errorMessage(wrapGroup(error, space.what))); return; }
  }

  // After the first save it isn't a new file, so reloading won't make it again.
  shared.saved = () => { if (window.location.search) window.history.replaceState(null, '', window.location.pathname); };
  const edit = async (saveWith: (save: () => Promise<void>) => void, live?: Together<DocShape> | Together<SheetShape> | Together<FormShape> | Together<DeckShape>) => {
    const document: SharedDocument | undefined = inGroup ? undefined : {
      personal: store, mine, entry, added,
      people: (hold) => peopleHere(hold, Boolean(live)),
      keepFiles: (record) => shared.keepFiles(record),
      remove: async () => { await deleteSharedDocument(store, { rkey: (await entry)?.rkey ?? rkey, key, document: rkey, kind: group.kind }); },
    };
    window.document.body.classList.add(...(kind === 'form' ? ['is-form'] : kind === 'sheet' ? ['is-editor', 'is-sheet'] : kind === 'deck' ? ['is-editor', 'is-deck'] : ['is-editor']));
    const saveMine = async (record: Record<string, unknown>) => {
      await bringFiles(store, space, record);
      const copy = createTid();
      await (kind === 'sheet' ? store.putSheet(copy, record) : kind === 'form' ? store.putForm(copy, record) : kind === 'deck' ? store.putDeck(copy, record) : store.putDocument(copy, record));
      return copy;
    };
    const common = { ...options, store: shared, rkey };
    const file = {
      back, base: () => shared.base(), saveWith, saveMine, document,
      ...(live && role === 'owner' ? { viewers: {
        inGroup: Boolean(inGroup), on: () => !live.session.quiet,
        set: async (on: boolean) => {
          // The others hear of it at once, and pages opened later from the record.
          live.session.setQuiet(!on);
          const { hideCursors: _was, ...rest } = await space.group();
          await space.writeGroup({ ...rest, ...(on ? {} : { hideCursors: true }) });
        },
      } } : {}),
    };
    if (kind === 'sheet') {
      const { mountSheetEditor } = await import('../sheets/editor.ts');
      await mountSheetEditor({ ...common, group: { ...file, live: live as Together<SheetShape> | undefined, owner } });
    } else if (kind === 'form') {
      const { mountFormEditor } = await import('../forms/editor.ts');
      await mountFormEditor({ ...common, group: { ...file, live: live as Together<FormShape> | undefined, form: form!, people: () => space.group() } });
    } else if (kind === 'deck') {
      const { mountDeckEditor } = await import('../decks/editor.ts');
      await mountDeckEditor({ ...common, group: { ...file, live: live as Together<DeckShape> | undefined } });
    } else {
      const { mountEditor } = await import('../editor/index.ts');
      await mountEditor({ ...common, group: { ...file, live: live as Together<DocShape> | undefined } });
    }
  };

  let holder: string | undefined;
  // With nobody to edit it with, it isn't worth connecting.
  const keys = inGroup || group.members.length ? group.live?.keys : undefined;
  // Its people are managed elsewhere, so the live editing server hears who they
  // are from whoever opens a file. If it can't, this page isn't let in, and one
  // person edits at a time.
  if (keys && group.atmosphere) {
    await tellRoster(store.oauthSession, owner, key).catch(() => { /* said when it's joined */ });
    keepTelling(store.oauthSession, owner, key);
  }
  if (canEdit(role) && keys) {
    try {
      const { openTogether } = await import('../live/open.ts');
      const opening = { space, shared, keys, rkey, fresh, read, quiet: group.hideCursors };
      const together = async () => {
        if (kind === 'sheet') {
          const { spreadsheets } = await import('../sheets/live.ts');
          return openTogether({ ...opening, kind: spreadsheets, collection: SHEET_COLLECTION, contentOf: (value) => sheetFrom({ title: value?.title, ...workbookFrom(value?.workbook) }) });
        }
        if (kind === 'form') {
          const { forms } = await import('../forms/live.ts');
          return openTogether({ ...opening, kind: forms, collection: FORM_COLLECTION, contentOf: formToEdit(form!.maker) });
        }
        if (kind === 'deck') {
          const [{ decks, liveDoc }, { wholeDeck }] = await Promise.all([import('../decks/live.ts'), import('../decks/themes.ts')]);
          return openTogether({ ...opening, kind: decks, collection: DECK_COLLECTION, contentOf: (value) => liveDoc({ title: String(value?.title ?? '').trim(), deck: wholeDeck(value?.deck) }) });
        }
        const [{ documents }, { docFromLeaflet }] = await Promise.all([import('../live/doc.ts'), import('../editor/leaflet.ts')]);
        return openTogether({ ...opening, kind: documents, collection: DOCUMENT_COLLECTION, contentOf: (value) => docFromLeaflet(value?.document ?? {}) });
      };
      const opened = await together();
      if ('together' in opened) { await edit(opened.together.hold, opened.together); return; }
      if ('missing' in opened) { message(missing, !inGroup); return; }
      if ('changed' in opened) { message(`This ${noun()} changed while it was opening. Reload to try again.`); return; }
      if ('solo' in opened) holder = opened.solo;
      else {
        const why = NOT_TOGETHER[opened.refused];
        if (why) toast(opened.refused === 'cap' && role === 'owner' ? `${why} You can see your hours in Settings.` : why);
      }
    } catch (error) { message(errorMessage(wrapGroup(error, space.what))); return; }
  }
  if (canEdit(role) && !holder) {
    const lock = new EditLock(space, rkey, () => {
      window.alert('Someone else started editing this file while you were away. Copy anything you still need, then reload.');
    });
    try {
      holder = await lock.acquire();
    } catch (error) { message(errorMessage(wrapGroup(error, space.what))); return; }
    if (!holder) {
      shared.editing = { collection: kind === 'sheet' ? SHEET_COLLECTION : kind === 'form' ? FORM_COLLECTION : kind === 'deck' ? DECK_COLLECTION : DOCUMENT_COLLECTION, rkey, check: () => lock.check() };
      await edit((save) => { lock.save = save; });
      return;
    }
  }

  // --- Reading ---
  if (kind === 'form') window.document.body.classList.add('is-form');
  const note = el('span', {});
  const action = el('span', {});
  const title = el('h1', kind === 'sheet' || kind === 'deck' ? {} : { class: 'visually-hidden' });
  const content = el('div', { class: kind === 'sheet' ? 'group-file__sheet' : kind === 'form' ? 'group-file__form' : kind === 'deck' ? 'group-file__deck' : 'group-file__page doc-page' });
  root.replaceChildren(el('main', { class: 'group-file' },
    el('p', {}, el('a', { href: back }, icon('fa-arrow-left'), backLabel)),
    el('div', { class: 'group-file__banner', role: 'status' }, icon('fa-eye'), note, action,
      ...(mine ? [button('Share', () => peopleDialog(titled, peopleHere(undefined, false), maySharePeople(), kind === 'form' ? formSharing(() => record?.published === true) : { noun: noun(), warning: () => (record?.form ? FORM_WARNING : '') }))] : [])),
    title, content,
  ));
  if (kind === 'form' && !canEdit(role)) void offerBack(root.querySelector('.group-file__banner')!);

  let viewer: ReturnType<typeof mountReadOnlyWorkbook> | undefined;
  let sheetPointers: SheetPointers | undefined;
  const drawSheet = (workbook: Workbook) => {
    if (viewer) { viewer.update(workbook); return; }
    content.replaceChildren();
    const made = viewer = mountReadOnlyWorkbook(content, workbook, undefined, () => sheetPointers?.place());
    sheetPointers = mountSheetPointers(made.grid, () => made.tab());
  };
  let formViewer: FormViewer | undefined;
  const drawForm = async (contents: LiveContents) => {
    formViewer ??= (await import('../forms/viewer.ts')).mountFormViewer(content, picturesOf(shared).url);
    formViewer.update(contents);
  };
  let deckViewer: DeckViewer | undefined;
  const drawDeck = async (contents: unknown) => {
    deckViewer ??= (await import('../decks/follow.ts')).mountDeckViewer(content, (blob) => shared.blobUrl(blob.ref.$link));
    deckViewer.update(contents);
  };
  let drawn = '';
  const draw = (value: Record<string, unknown> | undefined) => {
    const next = JSON.stringify(value ?? null);
    if (next === drawn) return;
    drawn = next;
    title.textContent = String(value?.title || 'Untitled');
    if (!value) { content.textContent = 'Nothing has been saved yet.'; return; }
    if (kind === 'sheet') { drawSheet(workbookFrom(value.workbook)); return; }
    if (kind === 'form') { void drawForm(contentsFrom(value)); return; }
    if (kind === 'deck') { void drawDeck(value.deck); return; }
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
      note.textContent = `You can read this ${noun()}. Only editors can change it.`;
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
    } catch (error) { note.textContent = errorMessage(wrapGroup(error, space.what)); }
    window.setTimeout(() => { void poll(); }, POLL_MS);
  };
  window.setTimeout(() => { void poll(); }, POLL_MS);

  if (keys && !canEdit(role)) {
    const faces = el('span', { class: 'live-people', role: 'group', hidden: '', 'data-live-people': '' });
    const pointers = cursorsButton({ store, mine: false });
    // There's nobody to point at anything until someone is here.
    const follows = () => { pointers.hidden = faces.hidden; };
    follows();
    new MutationObserver(follows).observe(faces, { attributes: true, attributeFilter: ['hidden'] });
    action.before(faces, pointers);
    const showing = (name: string, who: string) => {
      following = true;
      // Not the saved copy any more, so the next one is drawn whatever it is.
      drawn = '';
      note.textContent = who;
      title.textContent = name || 'Untitled';
    };
    shared.awaitBlobs = true;
    const what = {
      where: { session: space.session, owner, group: key, file: rkey, keys },
      people: faces,
      over: (goneFor: boolean) => {
        following = false;
        if (goneFor) { window.location.reload(); return; }
        void say(undefined);
      },
    };
    if (kind === 'sheet') {
      const { followSheet } = await import('../sheets/follow.ts');
      followSheet({ ...what, pointers: () => sheetPointers, show: (name, who, workbook) => { showing(name, who); drawSheet(workbook); } });
    } else if (kind === 'form') {
      const { followForm } = await import('../forms/viewer.ts');
      followForm({ ...what, show: (name, who, contents) => { showing(name, who); void drawForm(contents); }, pointers: () => formViewer?.pointers() });
    } else if (kind === 'deck') {
      const { followDeck } = await import('../decks/follow.ts');
      followDeck({ ...what, viewer: () => deckViewer, show: (name, who, deck) => { showing(name, who); void drawDeck(deck); } });
    } else {
      const { followDocument } = await import('../live/followDoc.ts');
      followDocument({ ...what, show: (name, who) => { showing(name, who); return content; }, blobUrl: (cid) => shared.blobUrl(cid) });
    }
  }
}
