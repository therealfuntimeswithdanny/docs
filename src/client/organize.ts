import { confirmDialog, promptDialog } from './dialog.ts';
import { createTid, type DocsStore, type StoredRecord } from './store.ts';

// Folders and tags: records in the person's private space
// (cc.coffeencode.docs.folder and cc.coffeencode.docs.tag). A document names
// its folder and tags by record key. Folders nest through `parent`. Shared by
// the home page and the editor: the model helpers, and the folder and tag
// pickers both of them open.

export const TAG_COLORS = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const;
export type TagColor = typeof TAG_COLORS[number];

export type Folder = { rkey: string; name: string; parent?: string; color?: TagColor; createdAt: string };
export type Tag = { rkey: string; name: string; color: TagColor; createdAt: string };

const text = (value: unknown, fallback: string) => (typeof value === 'string' && value.trim() ? value.trim() : fallback);

export const folderFrom = ({ rkey, value }: StoredRecord): Folder => ({
  rkey,
  name: text(value.name, 'Untitled folder'),
  parent: typeof value.parent === 'string' && value.parent ? value.parent : undefined,
  color: typeof value.color === 'string' ? tagColor(value.color) : undefined,
  createdAt: text(value.createdAt, ''),
});

export const tagColor = (value: unknown): TagColor => (TAG_COLORS as readonly unknown[]).includes(value) ? value as TagColor : 'gray';

export const tagFrom = ({ rkey, value }: StoredRecord): Tag => ({
  rkey,
  name: text(value.name, 'Untitled tag'),
  color: tagColor(value.color),
  createdAt: text(value.createdAt, ''),
});

const folderRecord = (folder: Folder) => ({
  name: folder.name,
  ...(folder.parent ? { parent: folder.parent } : {}),
  ...(folder.color ? { color: folder.color } : {}),
  createdAt: folder.createdAt,
});
const tagRecord = (tag: Tag) => ({ name: tag.name, color: tag.color, createdAt: tag.createdAt });

export async function saveFolder(store: DocsStore, folder: Folder) { await store.putFolder(folder.rkey, folderRecord(folder)); }
export async function saveTag(store: DocsStore, tag: Tag) { await store.putTag(tag.rkey, tagRecord(tag)); }

export async function createFolder(store: DocsStore, name: string, parent?: string): Promise<Folder> {
  const folder: Folder = { rkey: createTid(), name, parent, createdAt: new Date().toISOString() };
  await saveFolder(store, folder);
  return folder;
}

export async function createTag(store: DocsStore, name: string, color: TagColor): Promise<Tag> {
  const tag: Tag = { rkey: createTid(), name, color, createdAt: new Date().toISOString() };
  await saveTag(store, tag);
  return tag;
}

// A new tag takes the next color along, so tags made in a row look different.
export const nextTagColor = (tags: Tag[]): TagColor => TAG_COLORS[1 + (tags.length % (TAG_COLORS.length - 1))];

// A document's folder and tags, as stored on its record.
export const docFolder = (record: Record<string, unknown> | undefined) => (typeof record?.folder === 'string' && record.folder ? record.folder : undefined);
export const docTags = (record: Record<string, unknown> | undefined) => (Array.isArray(record?.tags)
  ? [...new Set(record.tags.filter((tag): tag is string => typeof tag === 'string' && Boolean(tag)))]
  : []);

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
export const sortByName = <T extends { name: string }>(items: T[]) => [...items].sort(byName);

// The folder a folder really sits in: its parent if that exists and doesn't
// lead back round to it; otherwise the top level.
export function effectiveParent(folders: Map<string, Folder>, rkey: string): string | undefined {
  const parent = folders.get(rkey)?.parent;
  if (!parent || !folders.has(parent)) return undefined;
  const seen = new Set([rkey]);
  for (let at: string | undefined = parent; at; at = folders.get(at)?.parent) {
    if (seen.has(at)) return undefined;
    if (!folders.has(at)) break;
    seen.add(at);
  }
  return parent;
}

// The path to a folder, top level first, ending with the folder itself.
export function folderAncestors(folders: Map<string, Folder>, rkey: string | undefined): Folder[] {
  const path: Folder[] = [];
  const seen = new Set<string>();
  for (let at = rkey; at && folders.has(at) && !seen.has(at); at = effectiveParent(folders, at)) {
    seen.add(at);
    path.unshift(folders.get(at)!);
  }
  return path;
}

export const folderChildren = (folders: Map<string, Folder>, parent: string | undefined) =>
  sortByName([...folders.values()].filter((folder) => effectiveParent(folders, folder.rkey) === parent));

// A folder and everything inside it.
export function folderDescendants(folders: Map<string, Folder>, rkey: string): Set<string> {
  const found = new Set([rkey]);
  const queue = [rkey];
  while (queue.length) {
    for (const child of folderChildren(folders, queue.shift())) {
      if (!found.has(child.rkey)) { found.add(child.rkey); queue.push(child.rkey); }
    }
  }
  return found;
}

// Every folder as a tree, in display order, with its depth.
export function flattenFolders(folders: Map<string, Folder>): Array<{ folder: Folder; depth: number }> {
  const rows: Array<{ folder: Folder; depth: number }> = [];
  const walk = (parent: string | undefined, depth: number) => {
    for (const folder of folderChildren(folders, parent)) {
      rows.push({ folder, depth });
      walk(folder.rkey, depth + 1);
    }
  };
  walk(undefined, 0);
  return rows;
}

export const folderMap = (folders: Folder[]) => new Map(folders.map((folder) => [folder.rkey, folder]));

// --- UI ---

export function tagChip(tag: Tag, options: { onRemove?: () => void } = {}): HTMLElement {
  const chip = document.createElement('span');
  chip.className = 'tag-chip';
  chip.dataset.color = tag.color;
  const label = document.createElement('span');
  label.textContent = tag.name;
  chip.append(label);
  if (options.onRemove) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'tag-chip__remove';
    remove.setAttribute('aria-label', `Remove tag ${tag.name}`);
    remove.title = 'Remove tag';
    remove.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
    remove.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); options.onRemove!(); });
    chip.append(remove);
  }
  return chip;
}

let closeOpenPopover: (() => void) | undefined;

// A small panel under a button; closes on Escape, an outside click, or close().
function openPopover(anchor: HTMLElement, label: string): { panel: HTMLElement; close: () => void } {
  closeOpenPopover?.();
  const panel = document.createElement('div');
  panel.className = 'org-pop';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', label);
  document.body.append(panel);
  const place = () => {
    const rect = anchor.getBoundingClientRect();
    panel.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - panel.offsetWidth - 8))}px`;
    const below = rect.bottom + 4;
    panel.style.top = `${below + panel.offsetHeight > window.innerHeight - 8 ? Math.max(8, rect.top - panel.offsetHeight - 4) : below}px`;
  };
  // A page dialog opened from the menu (naming a new folder) has its own clicks and Escape.
  const inDialog = (event: Event) => (event.target as Element | null)?.closest?.('dialog.app-dialog') != null;
  const onDown = (event: Event) => {
    const target = event.target as Node;
    if (inDialog(event)) return;
    if (!panel.contains(target) && !anchor.contains(target)) close();
  };
  const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !inDialog(event)) { event.preventDefault(); close(); anchor.focus(); } };
  const close = () => {
    panel.remove();
    document.removeEventListener('mousedown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', close);
    anchor.setAttribute('aria-expanded', 'false');
    if (closeOpenPopover === close) closeOpenPopover = undefined;
  };
  document.addEventListener('mousedown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', close);
  anchor.setAttribute('aria-expanded', 'true');
  closeOpenPopover = close;
  // Placed once its content is in.
  queueMicrotask(place);
  return { panel, close };
}

const popHeading = (title: string) => {
  const heading = document.createElement('div');
  heading.className = 'org-pop__heading';
  heading.textContent = title;
  return heading;
};

const popItem = (iconClass: string, label: string, checked = false) => {
  const item = document.createElement('button');
  item.type = 'button';
  item.className = 'org-pop__item';
  if (checked) item.setAttribute('aria-current', 'true');
  const icon = document.createElement('i');
  icon.className = iconClass;
  icon.setAttribute('aria-hidden', 'true');
  const text = document.createElement('span');
  text.className = 'org-pop__label';
  text.textContent = label;
  const check = document.createElement('i');
  check.className = checked ? 'fa-solid fa-check org-pop__check' : 'org-pop__check';
  check.setAttribute('aria-hidden', 'true');
  item.append(icon, text, check);
  return item;
};

// A small menu to color a folder, or clear its color.
export function showFolderColorPicker(anchor: HTMLElement, options: { current: TagColor | undefined; onPick: (color: TagColor | undefined) => void }) {
  const { panel, close } = openPopover(anchor, 'Folder color');
  panel.append(popHeading('Folder color'));
  const list = document.createElement('div');
  list.className = 'org-pop__list';
  const pick = (color: TagColor | undefined) => { close(); if (color !== options.current) options.onPick(color); };
  const none = popItem('fa-regular fa-circle', 'No color', !options.current);
  none.addEventListener('click', () => pick(undefined));
  list.append(none);
  for (const color of TAG_COLORS) {
    const item = popItem('tag-dot', color[0].toUpperCase() + color.slice(1), color === options.current);
    item.querySelector<HTMLElement>('i')!.dataset.color = color;
    item.addEventListener('click', () => pick(color));
    list.append(item);
  }
  panel.append(list);
}

export type FolderPickerOptions = {
  title?: string;
  folders: Map<string, Folder>;
  current: string | undefined;
  // Folders that can't be picked (a folder can't move into itself).
  exclude?: Set<string>;
  onPick: (folder: string | undefined) => void;
  // Makes a top-level folder; the picker then picks it.
  onCreate: (name: string) => Promise<Folder>;
  onError: (error: unknown) => void;
};

export function showFolderPicker(anchor: HTMLElement, options: FolderPickerOptions) {
  const { panel, close } = openPopover(anchor, options.title || 'Move to folder');
  panel.append(popHeading(options.title || 'Move to folder'));
  const list = document.createElement('div');
  list.className = 'org-pop__list';
  const pick = (folder: string | undefined) => { close(); if (folder !== options.current) options.onPick(folder); };
  const none = popItem('fa-solid fa-house', 'No folder', !options.current);
  none.addEventListener('click', () => pick(undefined));
  list.append(none);
  for (const { folder, depth } of flattenFolders(options.folders)) {
    const item = popItem('fa-solid fa-folder', folder.name, folder.rkey === options.current);
    if (folder.color) item.querySelector<HTMLElement>('i')!.dataset.color = folder.color;
    item.style.paddingLeft = `${14 + depth * 18}px`;
    item.disabled = Boolean(options.exclude?.has(folder.rkey));
    item.addEventListener('click', () => pick(folder.rkey));
    list.append(item);
  }
  panel.append(list);
  const create = popItem('fa-solid fa-folder-plus', 'New folder…');
  create.classList.add('org-pop__footer');
  create.addEventListener('click', async () => {
    const name = (await promptDialog('Give the folder a name.', '', { title: 'New folder', confirmLabel: 'Create folder' }))?.trim();
    if (!name) return;
    create.disabled = true;
    options.onCreate(name).then((folder) => pick(folder.rkey), (error) => { create.disabled = false; options.onError(error); });
  });
  panel.append(create);
  (list.querySelector<HTMLElement>('[aria-current="true"]') || list.querySelector<HTMLElement>('button:not(:disabled)'))?.focus({ preventScroll: true });
}

export type TagPickerOptions = {
  tags: () => Tag[];
  selected: () => Set<string>;
  onToggle: (tag: string, on: boolean) => void;
  onCreate: (name: string) => Promise<Tag>;
  onError: (error: unknown) => void;
};

// A checklist of tags with a box that filters it or makes a new tag.
export function showTagPicker(anchor: HTMLElement, options: TagPickerOptions) {
  const { panel } = openPopover(anchor, 'Tags');
  panel.append(popHeading('Tags'));
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'org-pop__input';
  input.placeholder = 'Find or create a tag';
  input.maxLength = 50;
  input.setAttribute('aria-label', 'Find or create a tag');
  const list = document.createElement('div');
  list.className = 'org-pop__list';
  panel.append(input, list);
  let busy = false;

  const create = (name: string) => {
    if (busy) return;
    busy = true;
    options.onCreate(name).then((tag) => {
      busy = false;
      input.value = '';
      options.onToggle(tag.rkey, true);
      render();
      input.focus();
    }, (error) => { busy = false; options.onError(error); });
  };

  const render = () => {
    const query = input.value.trim();
    const lower = query.toLowerCase();
    const selected = options.selected();
    const tags = sortByName(options.tags());
    list.replaceChildren();
    for (const tag of tags.filter((t) => !lower || t.name.toLowerCase().includes(lower))) {
      const on = selected.has(tag.rkey);
      const item = popItem('tag-dot', tag.name, on);
      item.setAttribute('role', 'menuitemcheckbox');
      item.setAttribute('aria-checked', String(on));
      item.querySelector<HTMLElement>('.tag-dot')!.dataset.color = tag.color;
      item.addEventListener('click', () => { options.onToggle(tag.rkey, !on); render(); });
      list.append(item);
    }
    if (query && !tags.some((tag) => tag.name.toLowerCase() === lower)) {
      const item = popItem('fa-solid fa-plus', `Create “${query}”`);
      item.dataset.create = '';
      item.addEventListener('click', () => create(query));
      list.append(item);
    }
    if (!list.childElementCount) {
      const empty = document.createElement('p');
      empty.className = 'org-pop__empty';
      empty.textContent = 'No tags yet. Type a name to make one.';
      list.append(empty);
    }
  };
  input.addEventListener('input', render);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const query = input.value.trim();
    if (!query) return;
    const match = options.tags().find((tag) => tag.name.toLowerCase() === query.toLowerCase());
    if (match) {
      if (!options.selected().has(match.rkey)) options.onToggle(match.rkey, true);
      input.value = '';
      render();
    } else {
      create(query);
    }
  });
  render();
  input.focus({ preventScroll: true });
}

export type TagManagerOptions = {
  tags: () => Tag[];
  onSave: (tag: Tag) => Promise<void>;
  onDelete: (tag: Tag) => Promise<void>;
  onCreate: (name: string) => Promise<Tag>;
  onError: (error: unknown) => void;
};

// A dialog to rename, recolor, delete and add tags.
export function openTagManager(options: TagManagerOptions) {
  const dialog = document.createElement('dialog');
  dialog.className = 'doc-dialog tag-manager';
  dialog.setAttribute('aria-labelledby', 'tag-manager-title');
  dialog.innerHTML = `
    <div class="doc-dialog__card">
      <h1 id="tag-manager-title">Tags</h1>
      <ul class="tag-manager__list" data-list></ul>
      <form class="tag-manager__new" data-new><input type="text" maxlength="50" placeholder="New tag name" aria-label="New tag name" required><button type="submit" class="button"><i class="fa-solid fa-plus" aria-hidden="true"></i> Add tag</button></form>
      <div class="doc-dialog__actions"><button type="button" class="button" data-close>Done</button></div>
    </div>`;
  const list = dialog.querySelector<HTMLElement>('[data-list]')!;
  const render = () => {
    list.replaceChildren();
    const tags = sortByName(options.tags());
    if (!tags.length) {
      const empty = document.createElement('li');
      empty.className = 'tag-manager__empty';
      empty.textContent = 'You have no tags yet.';
      list.append(empty);
    }
    for (const tag of tags) {
      const row = document.createElement('li');
      row.className = 'tag-manager__row';
      const name = document.createElement('input');
      name.type = 'text';
      name.value = tag.name;
      name.maxLength = 50;
      name.setAttribute('aria-label', `Name of tag ${tag.name}`);
      name.addEventListener('change', () => {
        const value = name.value.trim();
        if (!value || value === tag.name) { name.value = tag.name; return; }
        const previous = tag.name;
        tag.name = value;
        options.onSave(tag).catch((error) => { tag.name = previous; name.value = previous; options.onError(error); });
      });
      const colors = document.createElement('div');
      colors.className = 'tag-manager__colors';
      colors.setAttribute('role', 'radiogroup');
      colors.setAttribute('aria-label', `Color of tag ${tag.name}`);
      for (const color of TAG_COLORS) {
        const swatch = document.createElement('button');
        swatch.type = 'button';
        swatch.className = 'tag-dot tag-dot--swatch';
        swatch.dataset.color = color;
        swatch.setAttribute('role', 'radio');
        swatch.setAttribute('aria-checked', String(color === tag.color));
        swatch.setAttribute('aria-label', color);
        swatch.title = color[0].toUpperCase() + color.slice(1);
        swatch.addEventListener('click', () => {
          if (color === tag.color) return;
          const previous = tag.color;
          tag.color = color;
          render();
          options.onSave(tag).catch((error) => { tag.color = previous; render(); options.onError(error); });
        });
        colors.append(swatch);
      }
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'doc-list__action doc-list__action--danger';
      remove.title = 'Delete tag';
      remove.setAttribute('aria-label', `Delete tag ${tag.name}`);
      remove.innerHTML = '<i class="fa-solid fa-trash" aria-hidden="true"></i>';
      remove.addEventListener('click', async () => {
        if (!await confirmDialog('It comes off every document that has it.', { title: `Delete the tag “${tag.name}”?`, confirmLabel: 'Delete tag', danger: true })) return;
        remove.disabled = true;
        options.onDelete(tag).then(render, (error) => { remove.disabled = false; options.onError(error); });
      });
      row.append(name, colors, remove);
      list.append(row);
    }
  };
  const form = dialog.querySelector<HTMLFormElement>('[data-new]')!;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = form.querySelector('input')!;
    const value = input.value.trim();
    if (!value) return;
    if (options.tags().some((tag) => tag.name.toLowerCase() === value.toLowerCase())) { input.select(); return; }
    options.onCreate(value).then(() => { input.value = ''; render(); }, options.onError);
  });
  dialog.querySelector('[data-close]')!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  render();
  dialog.showModal();
  return { render };
}
