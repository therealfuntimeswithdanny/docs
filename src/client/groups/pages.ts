import { approveGroups, loadProfile, signInAsGroup } from '../auth.ts';
import { choiceDialog, confirmDialog, linkDialog, promptDialog, toast } from '../dialog.ts';
import { featureOn, showFeatures } from '../features.ts';
import { formatUpdated, KIND_ICONS, showTab, sortRows, textOf, wireMenus, wireOrder } from '../fileList.ts';
import { createFileThumbs } from '../fileThumbs.ts';
import { highlightHtml, parseQuery, searchDocument, type SearchQuery } from '../search.ts';
import { createTid, errorMessage, type DocsStore, type StoredRecord } from '../store.ts';
import { canEdit, type Group, GROUP_FILE_ROUTE, type GroupRef, GROUP_ROUTE, GROUPS_PATH, groupFilePath, type GroupFileKind, groupPath, KIND_NOUNS, type MyRole, type Role, roleOf, sharedDocumentPath } from '../../shared/groups.ts';
import type { Editors } from '../../shared/atmosphere.ts';
import { iconFrom, type PlainIcon } from '../../shared/icons.ts';
import { TEMPLATE_KIND_IDS, TEMPLATE_KINDS, type TemplateKind } from '../../shared/templates.ts';
import { forgetLive } from '../live/manage.ts';
import { takeBackNotice } from '../notices/send.ts';
import { copyOfForm } from '../forms/model.ts';
import { leftOf } from '../forms/place.ts';
import { showIcon, wireIcon } from '../forms/icons.ts';
import { hydrateIcons, iconHtml } from '../icons/kit.ts';
import { findFiles, hostPage, NeedsApproval } from './atmosphere.ts';
import { bringFiles } from './listed.ts';
import { wireHeader } from './header.ts';
import { didOf, peopleIn } from './people.ts';
import { goTo } from '../shell.ts';
import { forgetRef, knownRefs, listRefs, remember } from './refs.ts';
import { GroupSpace, wrapGroup } from './spaces.ts';
import { GroupStore } from './store.ts';
import { button, el, type GroupPageOptions, icon } from './ui.ts';

// /app/groups lists the groups you're in; /app/groups/{owner}/{key} is one:
// its files, templates, brand kits and people.

export { GROUP_FILE_ROUTE };

// The icon someone gave a group, or the one they all have.
const logoOf = (chosen: PlainIcon | undefined) => {
  if (!chosen) return icon('fa-users');
  const holder = el('span', { class: 'group-logo' });
  holder.innerHTML = iconHtml(iconFrom(chosen)!, true);
  void hydrateIcons(holder);
  return holder;
};

const titleOf = (value: Record<string, unknown>) => String(value.title || value.name || 'Untitled');

// What's the same on both pages: the file lists' tabs, and the account's menu.
const wireTop = (options: GroupPageOptions) => {
  wireHeader(options);
  showFeatures(options.root);
  showTab(options.root.querySelector<HTMLElement>('.home__tab.is-current')!);
};
const highlighted = (className: string, text: string, query: SearchQuery) => {
  const element = el('span', { class: className });
  element.innerHTML = highlightHtml(text, query);
  return element;
};

export async function mountGroups(options: GroupPageOptions) {
  const { root, store } = options;
  wireTop(options);
  const search = root.querySelector<HTMLInputElement>('[data-group-search]')!;
  const list = root.querySelector<HTMLElement>('[data-groups]')!;
  const status = root.querySelector<HTMLElement>('[data-group-status]')!;

  root.querySelector<HTMLButtonElement>('[data-group-new]')!.addEventListener('click', async () => {
    const name = (await promptDialog('Group name', '', { title: 'New group', confirmLabel: 'Create' }))?.trim();
    if (!name) return;
    status.textContent = 'Creating…';
    try {
      const key = createTid();
      await GroupSpace.create(store.oauthSession, key, name.slice(0, 80));
      await remember(store, { owner: store.did, key, name });
      goTo(groupPath(store.did, key));
    } catch (error) { status.textContent = errorMessage(wrapGroup(error)); }
  });

  // An Atmosphere Group someone is already in. It opens if it has been set up
  // for AT Drive; otherwise whoever runs it can do that here.
  const use = async (handle: string) => {
    status.textContent = 'Looking for the group…';
    try {
      const { did } = await didOf(handle);
      const key = await findFiles(store.oauthSession, did);
      if (key) { goTo(groupPath(did, key)); return; }
      status.textContent = '';
      const editors = await choiceDialog(`@${handle} isn't set up for AT Drive yet. If you run the group, you can do that now: you sign in as the group where it lives, and come back here as yourself. Who should be able to change its files? Everyone in the group can read them.`, [
        { value: 'everyone', label: 'Everyone in the group' }, { value: 'admins', label: 'Only its admins' },
      ], { title: 'Set up this group' });
      if (!editors) return;
      const name = (await promptDialog('What to call it in AT Drive', handle.split('.')[0], { title: 'Group name', confirmLabel: 'Continue' }))?.trim();
      if (!name) return;
      status.textContent = 'Opening the group\'s host…';
      await signInAsGroup({ group: did, person: store.did, name: name.slice(0, 80), editors: editors as Editors });
    } catch (error) {
      if (!(error instanceof NeedsApproval)) { status.textContent = errorMessage(error); return; }
      status.textContent = '';
      if (await confirmDialog(`${error.message} You sign in again to approve that, and come back here.`, { title: 'One more permission', confirmLabel: 'Continue' })) {
        await approveGroups(store.did, `${GROUPS_PATH}?${new URLSearchParams({ use: handle })}`).catch((reason) => { status.textContent = errorMessage(reason); });
      }
    }
  };
  if (featureOn('atmosphereGroups')) {
    const useButton = root.querySelector<HTMLButtonElement>('[data-group-use]')!;
    useButton.hidden = false;
    useButton.addEventListener('click', async () => {
      const handle = (await promptDialog('The group\'s handle', '', { title: 'Use an Atmosphere Group', confirmLabel: 'Continue' }))?.trim().replace(/^@/, '').toLowerCase();
      if (handle) await use(handle);
    });
  }

  let refs: GroupRef[] = [];
  const draw = () => {
    const query = parseQuery(search.value);
    const shown = refs.filter((ref) => searchDocument(ref.name || 'Group', '', query));
    status.textContent = !refs.length ? 'You\'re not in any groups yet. Make one, or open the link someone sent you.'
      : shown.length ? '' : `No groups match “${search.value.trim()}”.`;
    list.replaceChildren(...shown.map((ref) => el('li', { class: 'folder-card' },
      el('a', { class: 'folder-card__link', href: groupPath(ref.owner, ref.key) }, logoOf(ref.icon),
        el('span', { class: 'folder-card__text' },
          highlighted('folder-card__name', ref.name || 'Group', query),
          el('span', { class: 'folder-card__meta' }, ref.owner === store.did ? 'You made this' : 'Member'))),
    )));
    list.hidden = !shown.length;
  };
  const showRefs = (all: GroupRef[]) => {
    // Files shared one by one are with your files (home.ts).
    refs = all.filter((ref) => !ref.document);
    draw();
    search.oninput = draw;
  };
  const known = knownRefs();
  if (known) showRefs(known);
  try {
    const now = await listRefs(store);
    if (JSON.stringify(now) !== JSON.stringify(known)) showRefs(now);
  } catch (error) { status.textContent = errorMessage(error); }
  // Back from approving the permission: carry on with the same group.
  const again = new URLSearchParams(window.location.search).get('use');
  if (!again) return;
  window.history.replaceState(null, '', GROUPS_PATH);
  await use(again);
}

// The groups opened on this page, as they were last read: shown while they're
// read again.
type Files = Record<GroupFileKind, StoredRecord[]>;
type Seen = { group: Group; files?: Files };
const seen = new Map<string, Seen>();

export async function mountGroup(options: GroupPageOptions) {
  const { root, store } = options;
  wireTop(options);
  const match = window.location.pathname.match(GROUP_ROUTE);
  if (!match) { window.location.replace(GROUPS_PATH); return; }
  const [, owner, key] = match;
  const space = new GroupSpace(store.oauthSession, owner, key);
  const shared = new GroupStore(store.oauthSession, space);
  const heading = root.querySelector<HTMLElement>('[data-group-name]')!;
  const logo = root.querySelector<HTMLElement>('[data-group-logo]')!;
  const status = root.querySelector<HTMLElement>('[data-group-status]')!;
  const body = root.querySelector<HTMLElement>('[data-group-body]')!;
  const list = root.querySelector<HTMLElement>('[data-group-files]')!;
  const search = root.querySelector<HTMLInputElement>('[data-group-search]')!;
  // Files have the file lists' buttons. The other tabs put theirs in the same place.
  const fileActions = root.querySelector<HTMLElement>('[data-group-file-actions]')!;
  const menus = root.querySelector<HTMLElement>('[data-group-menus]')!;
  const actions = root.querySelector<HTMLElement>('[data-group-actions]')!;

  // The tabs can be used from here on: one picked while the group is still
  // loading is the one shown first.
  let wanted = 'files';
  let pick = (next: string) => { wanted = next; };
  root.querySelectorAll<HTMLButtonElement>('[data-group-tab]').forEach((item) => {
    item.disabled = false;
    item.addEventListener('click', () => pick(item.dataset.groupTab!));
  });

  const listFiles = async (): Promise<Files> => {
    const [document, sheet, form, deck] = await Promise.all([shared.listDocuments(), shared.listSheets(), shared.listForms(), shared.listDecks()]);
    return { document, sheet, form, deck };
  };
  const id = `${owner}/${key}`;
  // Asked for along with the group, as nearly everyone comes for them.
  let coming: Promise<Files> | undefined = listFiles();
  coming.catch(() => { /* said when they're shown */ });
  const reading = space.group();
  reading.catch(() => { /* said below */ });
  const before = seen.get(id);
  let old = before?.files;

  let group!: Group;
  let role: MyRole;
  let logoButton: HTMLButtonElement | undefined;
  const enter = (found: Group) => {
    group = found;
    role = roleOf(found, owner, store.did);
    if (!role) throw new Error('You aren\'t in this group. Ask whoever runs it to add you.');
    menus.hidden = !canEdit(role);
    heading.textContent = found.name;
    showLogo();
    document.title = `${found.name} – AT Drive`;
  };
  // Whoever made the group picks its icon. Everyone else just sees it.
  const showLogo = () => {
    if (logoButton) showIcon(logoButton, group.icon);
    else if (role === 'owner' && featureOn('icons')) {
      logoButton = el('button', { type: 'button', class: 'form-icon-button' });
      logo.replaceChildren(logoButton);
      wireIcon(logoButton, () => group.icon, saveIcon);
    } else logo.replaceChildren(...(group.icon ? [logoOf(group.icon)] : []));
  };
  const saveIcon = (chosen: PlainIcon | undefined) => {
    const { icon: was, ...rest } = group;
    // Shown at once, and put back if it can't be saved.
    const mine = group = { ...rest, ...(chosen ? { icon: chosen } : {}) };
    void inTurn(async () => {
      await members.prepare();
      const saved = await space.setIcon(chosen);
      // Another may have been picked meanwhile, whose own turn is next.
      if (group === mine) group = saved;
      seen.set(id, { ...seen.get(id), group: saved });
      listIt();
    }).catch((error) => {
      if (group === mine) { group = { ...rest, ...(was ? { icon: was } : {}) }; if (logoButton) showIcon(logoButton, was); }
      status.textContent = `The icon couldn't be saved: ${errorMessage(wrapGroup(error))}`;
    });
  };
  // Changes to the group's own record, one after another: each writes all of it.
  let turn: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = turn.then(work);
    turn = next.catch(() => {});
    return next;
  };
  const refuse = (error: unknown) => {
    seen.delete(id);
    pick = () => {};
    fileActions.hidden = actions.hidden = list.hidden = true;
    search.oninput = null;
    heading.textContent = 'Group';
    status.textContent = errorMessage(wrapGroup(error));
    if (error instanceof NeedsApproval) { body.replaceChildren(button('Continue', () => approveGroups(store.did), 'button--primary')); return; }
    // A group that's gone, or one you were removed from, can leave your list.
    body.replaceChildren(button('Remove from my list', async () => {
      await forgetRef(store, owner, key);
      window.location.assign(GROUPS_PATH);
    }));
  };
  try {
    const found = before?.group ?? await reading;
    if (found.document) { window.location.replace(sharedDocumentPath(owner, key)); return; }
    // Another page was opened meanwhile (shell.ts).
    if (!root.isConnected) return;
    enter(found);
    seen.set(id, { ...before, group: found });
  } catch (error) { if (root.isConnected) refuse(error); return; }
  // Opening the link is how a member gets the group into their own list.
  const listIt = () => void remember(store, { owner, key, name: group.name, ...(group.icon ? { icon: group.icon } : {}) }).catch(() => {});
  if (!before) listIt();
  const members = peopleIn(space, shared);
  if (role === 'owner') void members.prepare();

  // Runs one thing at a time, says what went wrong, then redraws.
  let busy = false;
  const act = async (doing: string, work: () => Promise<unknown>) => {
    if (busy) return;
    busy = true;
    // Read before this, so not what's there after it.
    coming = old = undefined;
    status.textContent = doing;
    try {
      await inTurn(work);
      status.textContent = '';
      await show(tab);
    } catch (error) { status.textContent = errorMessage(wrapGroup(error)); } finally { busy = false; }
  };

  const open = (kind: GroupFileKind, rkey: string, fresh = false) => `${groupFilePath(owner, key, kind, rkey)}${fresh ? '?new=1' : ''}`;

  const row = (label: string, detail: string, ...actions: Node[]) =>
    el('li', { class: 'group-row' }, el('span', { class: 'group-row__name' }, label), el('small', {}, detail), ...actions);
  const listOf = (rows: Node[], empty: string) => (rows.length ? el('ul', { class: 'group-list' }, ...rows) : el('p', { class: 'group-empty' }, empty));

  // The pickers offer the latest, and say so when that isn't all of them.
  const PICK = 30;
  const when = (value: Record<string, unknown>) => Date.parse(String(value.updatedAt || value.createdAt || '')) || 0;
  const recent = <T extends { value: Record<string, unknown> }>(items: T[]) => [...items].sort((a, b) => when(b.value) - when(a.value)).slice(0, PICK);
  const cut = (items: unknown[]) => (items.length > PICK ? ` Showing the ${PICK} most recent.` : '');

  // Puts one of your own files into the group. It's written there before it's
  // taken away here, so stopping halfway leaves two copies and loses nothing.
  async function moveIn(kind: GroupFileKind) {
    const mine = kind === 'sheet' ? await store.listSheets() : kind === 'form' ? await store.listForms() : kind === 'deck' ? await store.listDecks() : await store.listDocuments();
    if (!mine.length) { toast(`You have no ${KIND_NOUNS[kind]}s to move.`); return; }
    const what = kind === 'form' ? 'Editors here can change it, and everyone here can see its version history. Its link and its answers stay yours: nobody here can read the answers unless you make them a reviewer, and only you can send it.'
      : 'It moves out of your own files, and its public link stops working if it has one. It can\'t be moved back yet.';
    const rkey = await choiceDialog(`${what}${cut(mine)}`,
      recent(mine).map((file) => ({ value: file.rkey, label: titleOf(file.value) })), { title: `Move a ${KIND_NOUNS[kind]} to ${group.name}` });
    if (!rkey) return;
    const value = mine.find((file) => file.rkey === rkey)!.value;
    if (value.form) { toast('This spreadsheet collects a form\'s answers, so it can\'t be moved into a group yet.'); return; }
    await act('Moving…', async () => {
      const { folder: _folder, tags: _tags, ...record } = value;
      const moved = { ...record, updatedAt: new Date().toISOString() };
      if (kind === 'form') {
        // What's left in your own files says that it's yours to send. Changes
        // from another tab in the meantime are kept, as a form of their own.
        shared.own(moved);
        await shared.putForm(rkey, { ...moved, owner: store.did });
        for (const version of await store.formVersionsOf(rkey)) await shared.putFormVersion(version.rkey, version.value);
        const latest = await store.getForm(rkey) ?? value;
        if (latest.updatedAt !== value.updatedAt) await store.putForm(createTid(), copyOfForm(latest, new Date().toISOString(), titleOf(latest)));
        await store.putForm(rkey, leftOf(latest, { owner, key }));
        await store.removeFormVersions(rkey);
      } else if (kind === 'sheet') {
        await shared.putSheet(rkey, moved);
        for (const version of await store.sheetVersionsOf(rkey)) await shared.putSheetVersion(version.rkey, version.value);
        await store.deleteSheet(rkey);
      } else if (kind === 'deck') {
        await shared.putDeck(rkey, moved);
        for (const version of (await store.listAllDeckVersions()).filter((v) => v.value.deck === rkey)) await shared.putDeckVersion(version.rkey, version.value);
        await store.deleteDeck(rkey);
      } else {
        await shared.putDocument(rkey, moved);
        for (const version of (await store.listAllVersions()).filter((v) => v.value.document === rkey)) await shared.putVersion(version.rkey, version.value);
        await store.deleteDocument(rkey);
      }
    });
  }

  const closeMenus = wireMenus(menus);
  menus.querySelectorAll<HTMLButtonElement>('[data-new-kind]').forEach((item) => {
    item.addEventListener('click', () => window.location.assign(open(item.dataset.newKind as GroupFileKind, createTid(), true)));
  });
  menus.querySelectorAll<HTMLButtonElement>('[data-move-kind]').forEach((item) => {
    item.addEventListener('click', () => { closeMenus(); moveIn(item.dataset.moveKind as GroupFileKind).catch((error) => { status.textContent = errorMessage(wrapGroup(error)); }); });
  });

  type FileRow = { kind: GroupFileKind; rkey: string; title: string; updatedAt: string; record: Record<string, unknown> };
  let rows: FileRow[] = [];
  const thumbs = createFileThumbs(shared);
  const order = wireOrder(root, list, () => drawFiles());
  const fileItem = (file: FileRow, query: SearchQuery, snippet: string) => {
    const title = highlighted('doc-list__title', file.title, query);
    title.title = file.title;
    const kindIcon = icon(KIND_ICONS[file.kind]);
    kindIcon.classList.add('doc-list__kind');
    title.prepend(kindIcon, ' ');
    const created = order.sort === 'created';
    const link = el('a', { class: 'doc-list__link', href: open(file.kind, file.rkey) },
      el('span', { class: 'doc-list__text' }, title, ...(snippet ? [highlighted('doc-list__snippet', snippet, query)] : [])),
      el('span', { class: 'doc-list__meta', title: created ? 'Created' : 'Last modified' }, formatUpdated(created ? String(file.record.createdAt || file.updatedAt) : file.updatedAt)));
    if (order.layout === 'grid') link.prepend(thumbs.for(file));
    return el('li', { class: 'doc-list__item', 'data-kind': file.kind, 'data-rkey': file.rkey }, link);
  };
  function drawFiles() {
    const query = parseQuery(search.value);
    const found = new Map<FileRow, string>();
    for (const file of rows) {
      const hit = searchDocument(file.title, query.terms.length ? textOf(file) : '', query);
      if (hit) found.set(file, hit.snippet);
    }
    thumbs.reset();
    list.replaceChildren(...sortRows([...found.keys()], order.sort).map((file) => fileItem(file, query, found.get(file)!)));
    list.hidden = !found.size;
    body.replaceChildren(...(found.size ? [] : [el('p', { class: 'group-empty' }, rows.length ? `Nothing matches “${search.value.trim()}”.` : 'No files in this group yet.')]));
  }
  // The other tabs' lists are short, and found by name.
  const filterRows = () => {
    const query = parseQuery(search.value);
    body.querySelectorAll<HTMLElement>('.group-row').forEach((item) => { item.hidden = !searchDocument(item.querySelector('.group-row__name')!.textContent!, '', query); });
  };

  // What a tab has under the heading, and its buttons beside it.
  type Shown = { buttons: Node[]; content: Node[] };
  async function files(): Promise<undefined> {
    let held = old;
    old = undefined;
    if (!held) {
      held = await (coming ?? listFiles());
      coming = undefined;
      seen.set(id, { group, files: held });
    }
    const all = held;
    rows = (Object.keys(all) as GroupFileKind[]).flatMap((kind) => all[kind].map(({ rkey, value }) => ({
      kind, rkey, title: titleOf(value), updatedAt: String(value.updatedAt || value.createdAt || ''), record: value,
    })));
  }

  async function addFromMine(mine: Array<StoredRecord & { put: () => Promise<unknown> }>, what: string) {
    if (!mine.length) { toast(`You have no ${what} to add.`); return; }
    const shown = recent(mine);
    const picked = await choiceDialog(`The group gets a copy. Yours stays as it is.${cut(mine)}`,
      shown.map((item, i) => ({ value: String(i), label: titleOf(item.value) })), { title: `Add to ${group.name}` });
    if (picked !== undefined) await act('Adding…', shown[Number(picked)].put);
  }

  // Templates and brand kits work the same way: copied in, copied out.
  type Shelf = { rkey: string; value: Record<string, unknown>; detail: string; save: () => Promise<unknown>; drop: () => Promise<unknown> };
  const shelf = (items: Shelf[], empty: string) => listOf(items.map((item) => row(
    titleOf(item.value), item.detail,
    button('Copy to mine', () => act('Copying…', async () => { await bringFiles(store, space, item.value); await item.save(); toast('Copied to your own.'); })),
    ...(canEdit(role) ? [button('Remove', async () => {
      if (await confirmDialog(`“${titleOf(item.value)}” is removed for everyone in the group. Copies people made stay.`, { title: 'Remove from the group?', confirmLabel: 'Remove', danger: true })) await act('Removing…', item.drop);
    }, 'button--danger')] : []),
  )), empty);

  const kinds = () => TEMPLATE_KIND_IDS.filter((kind) => kind === 'document' || featureOn(({ sheet: 'sheets', form: 'forms', deck: 'decks' } as const)[kind]));

  async function templates(): Promise<Shown> {
    const held = (await Promise.all(TEMPLATE_KIND_IDS.map(async (kind) => (await shared.listTemplates(kind)).map((t) => ({
      ...t, detail: TEMPLATE_KINDS[kind].noun, save: () => store.putTemplate(kind, createTid(), t.value), drop: () => shared.deleteTemplate(kind, t.rkey),
    }))))).flat();
    const add = button('Add one of my templates', async () => {
      const mine = (await Promise.all(kinds().map(async (kind: TemplateKind) => (await store.listTemplates(kind))
        .map((t) => ({ ...t, put: () => shared.putTemplate(kind, t.rkey, t.value) }))))).flat();
      await addFromMine(mine, 'templates');
    });
    return { buttons: canEdit(role) ? [add] : [], content: [shelf(held, 'No templates in this group yet.')] };
  }

  async function kits(): Promise<Shown> {
    const held = (await shared.listBrandKits()).map((kit) => ({
      ...kit, detail: 'Brand kit', save: () => store.putBrandKit(createTid(), kit.value), drop: () => shared.deleteBrandKit(kit.rkey),
    }));
    const add = button('Add one of my brand kits', async () => {
      const mine = (await store.listBrandKits()).map((kit) => ({ ...kit, put: () => shared.putBrandKit(kit.rkey, kit.value) }));
      await addFromMine(mine, 'brand kits');
    });
    return { buttons: canEdit(role) ? [add] : [], content: [shelf(held, 'No brand kits in this group yet.')] };
  }

  async function addPerson() {
    const handle = (await promptDialog('Their handle, such as name.bsky.social', '', { title: 'Add a person', confirmLabel: 'Add' }))?.trim().replace(/^@/, '').toLowerCase();
    if (!handle) return;
    const role = await choiceDialog(`What can @${handle} do?`, [{ value: 'editor', label: 'Editor: change files' }, { value: 'viewer', label: 'Viewer: only read' }], { title: 'Role' });
    if (!role) return;
    await act('Adding…', async () => {
      const { did } = await didOf(handle);
      if (did === owner) throw new Error('You\'re already in this group.');
      const added = await members.add(did, role as Role);
      group = added.group;
      await linkDialog(`${added.told ? 'They get a notification in AT Drive. If they\'re new to it, send them this link.' : 'Send them this link.'} They turn on Groups in Settings, then open it.`, `${window.location.origin}${groupPath(owner, key)}`, { title: 'Added' });
    });
  }

  async function people(): Promise<Shown> {
    const everyone = [...(group.atmosphere ? [] : [{ did: owner, role: 'owner' as const }]), ...group.members];
    const names = await Promise.all(everyone.map(async ({ did }) => (await loadProfile(did)).handle));
    const mine = role === 'owner';
    const managed = group.atmosphere ? await hostPage(owner) : undefined;
    const rows = everyone.map((member, i) => row(
      names[i] ? `@${names[i]}` : member.did,
      member.role === 'owner' ? 'Made this group' : member.role === 'editor' ? 'Editor' : 'Viewer',
      ...(mine && member.role !== 'owner' ? [
        button(member.role === 'editor' ? 'Make viewer' : 'Make editor', () => act('Saving…', async () => {
          group = await members.setRole(member.did, member.role === 'editor' ? 'viewer' : 'editor');
        })),
        button('Remove', async () => {
          if (!await confirmDialog('They can no longer open the group. What they saved is copied to your account first, so the group keeps it.', { title: 'Remove this person?', confirmLabel: 'Remove', danger: true })) return;
          await act('Removing…', async () => {
            const done = await members.remove({ did: member.did, role: member.role as Role });
            group = done.group;
            if (!done.shut) toast('They\'re removed, but if they have a file open they may still see changes to it. Open this page again in a minute to stop that.');
          });
        }, 'button--danger'),
      ] : []),
      // Nobody here hears of it when a group lets someone go, so what they
      // saved last is copied by whoever asks for it, beforehand.
      ...(group.atmosphere && canEdit(role) && member.role === 'editor' && member.did !== store.did ? [
        button('Keep their files', async () => {
          if (!await confirmDialog('Files they were the last to save are copied to your account, so the group still has them if this person leaves. Do this before they\'re removed.', { title: 'Keep their files?', confirmLabel: 'Copy' })) return;
          await act('Copying…', async () => { await shared.adopt(member.did); toast('Copied. The group keeps these files if they leave.'); });
        }),
      ] : []),
    ));
    return {
      buttons: [
        button('Invite link', () => linkDialog(group.atmosphere ? 'Only people in the group can open it.' : 'Only people who have been added can open it.', `${window.location.origin}${groupPath(owner, key)}`, { title: 'Group link' })),
        ...(managed ? [el('a', { class: 'button', href: managed, target: '_blank', rel: 'noopener' }, 'Manage people')] : []),
        mine
          ? button('Delete group', async () => {
            if (!await confirmDialog('Nobody can open the group or its files any more. Copies stay on members\' accounts. This cannot be undone.', { title: `Delete ${group.name}?`, confirmLabel: 'Delete', danger: true })) return;
            await act('Deleting…', async () => { await members.prepare(); await forgetLive(space, await space.group()); await space.deleteGroup(); await forgetRef(store, owner, key); await takeBackNotice(store.oauthSession, key); window.location.assign(GROUPS_PATH); await new Promise(() => {}); });
          }, 'button--danger')
          : button('Remove from my list', () => act('Leaving…', async () => { await forgetRef(store, owner, key); window.location.assign(GROUPS_PATH); await new Promise(() => {}); })),
        ...(mine ? [button('Add a person', addPerson, 'button--primary')] : []),
      ],
      content: [
        listOf(rows, ''),
        el('p', { class: 'group-empty' }, 'Each file is stored on the account of whoever last saved it. If they delete it there, or delete their account, the group goes back to an older copy or loses the file.'),
        ...(group.atmosphere ? [el('p', { class: 'group-empty' }, 'People join and leave this group where it lives, not here. If someone leaves, files they were the last to save go back to an older copy, unless another editor saved or kept them first.')] : []),
      ],
    };
  }

  const TABS = { files, templates, kits, people };
  let tab: keyof typeof TABS = 'files';
  async function show(next: keyof typeof TABS) {
    tab = next;
    root.querySelectorAll<HTMLButtonElement>('[data-group-tab]').forEach((item) => {
      item.setAttribute('aria-pressed', String(item.dataset.groupTab === next));
    });
    body.setAttribute('aria-busy', 'true');
    try {
      const shown = await TABS[next]();
      if (tab !== next) return;
      fileActions.hidden = Boolean(shown);
      actions.hidden = !shown?.buttons.length;
      actions.replaceChildren(...(shown?.buttons ?? []));
      list.hidden = Boolean(shown);
      if (shown) { body.replaceChildren(...shown.content); filterRows(); } else drawFiles();
      search.oninput = shown ? filterRows : drawFiles;
    } catch (error) {
      if (tab !== next) return;
      body.replaceChildren();
      list.hidden = actions.hidden = true;
      search.oninput = null;
      status.textContent = errorMessage(wrapGroup(error));
    } finally { if (tab === next) body.removeAttribute('aria-busy'); }
  }
  pick = (next) => { status.textContent = ''; void show(next as keyof typeof TABS); };
  await show(wanted as keyof typeof TABS);
  if (!before) return;

  // That was as it was last time.
  try {
    const now = await reading;
    if (!root.isConnected) return;
    const changed = JSON.stringify(now) !== JSON.stringify(before.group);
    // Changed here meanwhile: that's newer.
    if (group === before.group) enter(now);
    if (changed) listIt();
    const files = await coming;
    if (!files || busy || !root.isConnected) return;
    if (changed || (tab === 'files' && JSON.stringify(files) !== JSON.stringify(before.files))) await show(tab);
    coming = undefined;
  } catch (error) { if (root.isConnected) refuse(wrapGroup(error)); }
}
