import { loadProfile } from '../auth.ts';
import { choiceDialog, confirmDialog, linkDialog, promptDialog, toast } from '../dialog.ts';
import { featureOn } from '../features.ts';
import { createTid, errorMessage, type DocsStore, type StoredRecord } from '../store.ts';
import { blobsIn, canEdit, type Group, GROUP_FILE_ROUTE, GROUP_ROUTE, GROUPS_PATH, groupFilePath, type GroupFileKind, groupPath, MAX_MEMBERS, type MyRole, roleOf } from '../../shared/groups.ts';
import { TEMPLATE_KIND_IDS, TEMPLATE_KINDS, type TemplateKind } from '../../shared/templates.ts';
import { changeKey, forgetLive, prepareLive, tellLive } from '../live/manage.ts';
import { GroupSpace, wrapGroup } from './spaces.ts';
import { GroupStore } from './store.ts';
import { button, el, type GroupPageOptions, icon, wireHeader } from './ui.ts';

// /app/groups lists the groups you're in; /app/groups/{owner}/{key} is one:
// its files, templates, brand kits and people.

export { GROUP_FILE_ROUTE };

const titleOf = (value: Record<string, unknown>) => String(value.title || value.name || 'Untitled');
const dateOf = (value: Record<string, unknown>) => {
  const time = Date.parse(String(value.updatedAt || value.createdAt || ''));
  return time ? new Date(time).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '';
};

export async function mountGroups(options: GroupPageOptions) {
  const { root, store } = options;
  wireHeader(options);
  const list = root.querySelector<HTMLElement>('[data-groups]')!;
  const status = root.querySelector<HTMLElement>('[data-group-status]')!;

  root.querySelector<HTMLButtonElement>('[data-group-new]')!.addEventListener('click', async () => {
    const name = (await promptDialog('Group name', '', { title: 'New group', confirmLabel: 'Create' }))?.trim();
    if (!name) return;
    status.textContent = 'Creating…';
    try {
      const key = createTid();
      await GroupSpace.create(store.oauthSession, key, name.slice(0, 80));
      await store.putGroupRef(key, { owner: store.did, key, name, addedAt: new Date().toISOString() });
      window.location.assign(groupPath(store.did, key));
    } catch (error) { status.textContent = errorMessage(wrapGroup(error)); }
  });

  try {
    const refs = await store.listGroupRefs();
    status.textContent = refs.length ? '' : 'You\'re not in any groups yet. Make one, or open the link someone sent you.';
    list.replaceChildren(...refs.map(({ value }) => el('li', { class: 'group-row' },
      el('a', { href: groupPath(String(value.owner), String(value.key)) }, icon('fa-users'), ' ', String(value.name || 'Group')),
      el('small', {}, value.owner === store.did ? 'You made this' : 'Member'),
    )));
  } catch (error) { status.textContent = errorMessage(error); }
}

export async function mountGroup(options: GroupPageOptions) {
  const { root, store } = options;
  wireHeader(options);
  const match = window.location.pathname.match(GROUP_ROUTE);
  if (!match) { window.location.replace(GROUPS_PATH); return; }
  const [, owner, key] = match;
  const space = new GroupSpace(store.oauthSession, owner, key);
  const shared = new GroupStore(store.oauthSession, space);
  const heading = root.querySelector<HTMLElement>('[data-group-name]')!;
  const status = root.querySelector<HTMLElement>('[data-group-status]')!;
  const body = root.querySelector<HTMLElement>('[data-group-body]')!;

  // The tabs can be used from here on: one picked while the group is still
  // loading is the one shown first.
  let wanted = 'files';
  let pick = (next: string) => { wanted = next; };
  root.querySelectorAll<HTMLButtonElement>('[data-group-tab]').forEach((item) => {
    item.disabled = false;
    item.addEventListener('click', () => pick(item.dataset.groupTab!));
  });

  let group: Group;
  let role: MyRole;
  try {
    group = await space.group();
    role = roleOf(group, owner, store.did);
    if (!role) throw new Error('You aren\'t in this group. Ask the person who made it to add you.');
  } catch (error) {
    heading.textContent = 'Group';
    status.textContent = errorMessage(wrapGroup(error));
    // A group that's gone, or one you were removed from, can leave your list.
    body.replaceChildren(button('Remove from my list', async () => {
      await store.deleteGroupRef(key);
      window.location.assign(GROUPS_PATH);
    }));
    return;
  }
  heading.textContent = group.name;
  document.title = `${group.name} – AT Drive`;
  // Opening the link is how a member gets the group into their own list.
  void store.putGroupRef(key, { owner, key, name: group.name, addedAt: new Date().toISOString() }).catch(() => {});
  // Editing together, if you have it. Changes to people wait for it.
  let preparing: Promise<void> = Promise.resolve();
  if (role === 'owner') preparing = prepareLive(space).catch(() => { /* tried again next time */ });
  // Tells the live editing server who is in the group once this change is made.
  const tell = async (change: (members: Group['members']) => Group['members']) => {
    await preparing;
    group = await space.group();
    return tellLive(space, group, change(group.members));
  };

  // Runs one thing at a time, says what went wrong, then redraws.
  let busy = false;
  const act = async (doing: string, work: () => Promise<unknown>) => {
    if (busy) return;
    busy = true;
    status.textContent = doing;
    try {
      await work();
      status.textContent = '';
      await show(tab);
    } catch (error) { status.textContent = errorMessage(wrapGroup(error)); } finally { busy = false; }
  };

  const open = (kind: GroupFileKind, rkey: string, fresh = false) => `${groupFilePath(owner, key, kind, rkey)}${fresh ? '?new=1' : ''}`;

  const row = (label: Node | string, detail: string, ...actions: Node[]) =>
    el('li', { class: 'group-row' }, el('span', { class: 'group-row__name' }, label), el('small', {}, detail), ...actions);
  const listOf = (rows: Node[], empty: string) => (rows.length ? el('ul', { class: 'group-list' }, ...rows) : el('p', { class: 'group-empty' }, empty));
  const toolbar = (...items: Node[]) => el('div', { class: 'group-actions' }, ...items);

  // The pickers offer the latest, and say so when that isn't all of them.
  const PICK = 30;
  const when = (value: Record<string, unknown>) => Date.parse(String(value.updatedAt || value.createdAt || '')) || 0;
  const recent = <T extends { value: Record<string, unknown> }>(items: T[]) => [...items].sort((a, b) => when(b.value) - when(a.value)).slice(0, PICK);
  const cut = (items: unknown[]) => (items.length > PICK ? ` Showing the ${PICK} most recent.` : '');

  // Puts one of your own files into the group. It's written there before it's
  // taken away here, so stopping halfway leaves two copies and loses nothing.
  async function moveIn(kind: GroupFileKind) {
    const mine = kind === 'sheet' ? await store.listSheets() : await store.listDocuments();
    if (!mine.length) { toast(`You have no ${kind === 'sheet' ? 'spreadsheets' : 'documents'} to move.`); return; }
    const rkey = await choiceDialog(`It moves out of your own files, and its public link stops working if it has one. It can't be moved back yet.${cut(mine)}`,
      recent(mine).map((file) => ({ value: file.rkey, label: titleOf(file.value) })), { title: `Move a ${kind === 'sheet' ? 'spreadsheet' : 'document'} to ${group.name}` });
    if (!rkey) return;
    const value = mine.find((file) => file.rkey === rkey)!.value;
    if (value.form) { toast('This spreadsheet collects a form\'s answers, so it can\'t be moved into a group yet.'); return; }
    await act('Moving…', async () => {
      const { folder: _folder, tags: _tags, ...record } = value;
      const moved = { ...record, updatedAt: new Date().toISOString() };
      if (kind === 'sheet') {
        await shared.putSheet(rkey, moved);
        // Every page of versions: deleting the original removes them all.
        let cursor: string | undefined;
        const seen = new Set<string>();
        do {
          const page = await store.listSheetVersions(cursor);
          for (const version of page.records.filter((v) => v.value.sheet === rkey)) await shared.putSheetVersion(version.rkey, version.value);
          cursor = page.cursor && !seen.has(page.cursor) && page.records.length ? page.cursor : undefined;
          if (cursor) seen.add(cursor);
        } while (cursor);
        await store.deleteSheet(rkey);
      } else {
        await shared.putDocument(rkey, moved);
        for (const version of (await store.listAllVersions()).filter((v) => v.value.document === rkey)) await shared.putVersion(version.rkey, version.value);
        await store.deleteDocument(rkey);
      }
    });
  }

  async function files() {
    const [documents, sheets] = await Promise.all([shared.listDocuments(), shared.listSheets()]);
    const all = [
      ...documents.map((file) => ({ ...file, kind: 'document' as const })),
      ...sheets.map((file) => ({ ...file, kind: 'sheet' as const })),
    ].sort((a, b) => (Date.parse(String(b.value.updatedAt)) || 0) - (Date.parse(String(a.value.updatedAt)) || 0));
    const sheetsOn = featureOn('sheets');
    return [
      ...(canEdit(role) ? [toolbar(
        button('New document', () => window.location.assign(open('document', createTid(), true)), 'button--primary'),
        ...(sheetsOn ? [button('New spreadsheet', () => window.location.assign(open('sheet', createTid(), true)))] : []),
        button('Move in a document', () => moveIn('document')),
        ...(sheetsOn ? [button('Move in a spreadsheet', () => moveIn('sheet'))] : []),
      )] : []),
      listOf(all.map((file) => row(
        el('a', { href: open(file.kind, file.rkey) }, icon(file.kind === 'sheet' ? 'fa-table' : 'fa-file-lines'), ' ', titleOf(file.value)),
        dateOf(file.value),
      )), 'No files in this group yet.'),
    ];
  }

  // Files a record uses that someone else added are copied into your account.
  async function copyToMine(record: Record<string, unknown>) {
    for (const [cid, mimeType] of blobsIn(record)) {
      const found = await space.blob(cid);
      if (found) await store.uploadBlob(new File([found.bytes as BlobPart], 'file', { type: mimeType || found.type }));
    }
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
    button('Copy to mine', () => act('Copying…', async () => { await copyToMine(item.value); await item.save(); toast('Copied to your own.'); })),
    ...(canEdit(role) ? [button('Remove', async () => {
      if (await confirmDialog(`“${titleOf(item.value)}” is removed for everyone in the group. Copies people made stay.`, { title: 'Remove from the group?', confirmLabel: 'Remove', danger: true })) await act('Removing…', item.drop);
    }, 'button--danger')] : []),
  )), empty);

  const kinds = () => TEMPLATE_KIND_IDS.filter((kind) => kind === 'document' || featureOn(kind === 'sheet' ? 'sheets' : 'forms'));

  async function templates() {
    const held = (await Promise.all(TEMPLATE_KIND_IDS.map(async (kind) => (await shared.listTemplates(kind)).map((t) => ({
      ...t, detail: TEMPLATE_KINDS[kind].noun, save: () => store.putTemplate(kind, createTid(), t.value), drop: () => shared.deleteTemplate(kind, t.rkey),
    }))))).flat();
    const add = button('Add one of my templates', async () => {
      const mine = (await Promise.all(kinds().map(async (kind: TemplateKind) => (await store.listTemplates(kind))
        .map((t) => ({ ...t, put: () => shared.putTemplate(kind, t.rkey, t.value) }))))).flat();
      await addFromMine(mine, 'templates');
    });
    return [...(canEdit(role) ? [toolbar(add)] : []), shelf(held, 'No templates in this group yet.')];
  }

  async function kits() {
    const held = (await shared.listBrandKits()).map((kit) => ({
      ...kit, detail: 'Brand kit', save: () => store.putBrandKit(createTid(), kit.value), drop: () => shared.deleteBrandKit(kit.rkey),
    }));
    const add = button('Add one of my brand kits', async () => {
      const mine = (await store.listBrandKits()).map((kit) => ({ ...kit, put: () => shared.putBrandKit(kit.rkey, kit.value) }));
      await addFromMine(mine, 'brand kits');
    });
    return [...(canEdit(role) ? [toolbar(add)] : []), shelf(held, 'No brand kits in this group yet.')];
  }

  async function addPerson() {
    const handle = (await promptDialog('Their handle, such as name.bsky.social', '', { title: 'Add a person', confirmLabel: 'Add' }))?.trim().replace(/^@/, '').toLowerCase();
    if (!handle) return;
    const role = await choiceDialog(`What can @${handle} do?`, [{ value: 'editor', label: 'Editor: change files' }, { value: 'viewer', label: 'Viewer: only read' }], { title: 'Role' });
    if (!role) return;
    await act('Adding…', async () => {
      const response = await fetch(`https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`);
      const did = response.ok ? (await response.json() as { did?: string }).did : undefined;
      if (!did) throw new Error(`No account found for @${handle}.`);
      if (did === owner) throw new Error('You\'re already in this group.');
      if (group.members.length >= MAX_MEMBERS) throw new Error(`A group holds ${MAX_MEMBERS} people.`);
      await space.putMember(did, role as 'editor' | 'viewer');
      await tell((members) => members);
      await linkDialog('Send them this link. They turn on Groups in Settings, then open it.', `${window.location.origin}${groupPath(owner, key)}`, { title: 'Added' });
    });
  }

  async function people() {
    const everyone = [{ did: owner, role: 'owner' as const }, ...group.members];
    const names = await Promise.all(everyone.map(async ({ did }) => (await loadProfile(did)).handle));
    const mine = role === 'owner';
    const rows = everyone.map((member, i) => row(
      names[i] ? `@${names[i]}` : member.did,
      member.role === 'owner' ? 'Made this group' : member.role === 'editor' ? 'Editor' : 'Viewer',
      ...(mine && member.role !== 'owner' ? [
        button(member.role === 'editor' ? 'Make viewer' : 'Make editor', () => act('Saving…', async () => {
          const role = member.role === 'editor' ? 'viewer' : 'editor';
          // Out of any document they're editing before their copies are taken over.
          if (role === 'viewer') {
            await tell((members) => members.map((m) => (m.did === member.did ? { ...m, role } : m)));
            await shared.adopt(member.did);
          }
          await space.putMember(member.did, role);
          if (role === 'editor') await tell((members) => members);
          group = await space.group();
        })),
        button('Remove', async () => {
          if (!await confirmDialog('They can no longer open the group. What they saved is copied to your account first, so the group keeps it.', { title: 'Remove this person?', confirmLabel: 'Remove', danger: true })) return;
          await act('Removing…', async () => {
            const without = (members: Group['members']) => members.filter((m) => m.did !== member.did);
            const told = await tell(without);
            if (member.role === 'editor') await shared.adopt(member.did);
            await space.removeMember(member.did);
            await changeKey(space);
            group = await space.group();
            if (!told && !await tell(without)) toast('They\'re removed, but if they have a document open they may still see changes to it. Open this page again in a minute to stop that.');
          });
        }, 'button--danger'),
      ] : []),
    ));
    return [
      toolbar(
        ...(mine ? [button('Add a person', addPerson, 'button--primary')] : []),
        button('Invite link', () => linkDialog('Only people who have been added can open it.', `${window.location.origin}${groupPath(owner, key)}`, { title: 'Group link' })),
        mine
          ? button('Delete group', async () => {
            if (!await confirmDialog('Nobody can open the group or its files any more. Copies stay on members\' accounts. This cannot be undone.', { title: `Delete ${group.name}?`, confirmLabel: 'Delete', danger: true })) return;
            await act('Deleting…', async () => { await preparing; await forgetLive(space, await space.group()); await space.deleteGroup(); await store.deleteGroupRef(key); window.location.assign(GROUPS_PATH); await new Promise(() => {}); });
          }, 'button--danger')
          : button('Remove from my list', () => act('Leaving…', async () => { await store.deleteGroupRef(key); window.location.assign(GROUPS_PATH); await new Promise(() => {}); })),
      ),
      listOf(rows, ''),
      el('p', { class: 'group-empty' }, 'Each file is stored on the account of whoever last saved it. If they delete it there, or delete their account, the group goes back to an older copy or loses the file.'),
    ];
  }

  const TABS = { files, templates, kits, people };
  let tab: keyof typeof TABS = 'files';
  async function show(next: keyof typeof TABS) {
    tab = next;
    root.querySelectorAll<HTMLButtonElement>('[data-group-tab]').forEach((item) => {
      item.classList.toggle('is-current', item.dataset.groupTab === next);
      item.setAttribute('aria-pressed', String(item.dataset.groupTab === next));
    });
    body.setAttribute('aria-busy', 'true');
    try {
      const content = await TABS[next]();
      if (tab === next) body.replaceChildren(...content);
    } catch (error) {
      body.replaceChildren();
      status.textContent = errorMessage(wrapGroup(error));
    } finally { body.removeAttribute('aria-busy'); }
  }
  pick = (next) => { status.textContent = ''; void show(next as keyof typeof TABS); };
  await show(wanted as keyof typeof TABS);
}
