import { Plugin, PluginKey, TextSelection, type EditorState } from 'prosemirror-state';
import { cdnAvatar } from '../../shared/cdn.ts';
import type { EditorView } from 'prosemirror-view';
import { blankSelected } from './blanks.ts';
import { schema } from './schema.ts';

// Popup menus that follow the cursor: the "/" block menu, the "@" mention
// picker, and the floating formatting bubble over a text selection.

export type SlashItem = { name: string; keywords: string; icon: string; run: (view: EditorView) => void };

// True on phones and tablets, where the primary pointer is a finger.
const coarsePointer = { get matches() { return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches; } };

const textBeforeCursor = (state: EditorState) => {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock) return undefined;
  const name = $from.parent.type.name;
  if (name === 'code_block' || name === 'title') return undefined;
  return $from.parent.textBetween(0, $from.parentOffset, undefined, '\uFFFC');
};

const popup = (className: string) => {
  const element = document.createElement('div');
  element.className = className;
  element.hidden = true;
  element.addEventListener('mousedown', (event) => event.preventDefault());
  document.body.append(element);
  return element;
};

const placeBelow = (element: HTMLElement, view: EditorView, pos: number, width: number, height: number) => {
  const coords = view.coordsAtPos(pos);
  element.style.left = `${Math.max(8, Math.min(coords.left, window.innerWidth - width - 8))}px`;
  const below = coords.bottom + 6;
  element.style.top = `${below + height > window.innerHeight - 8 ? Math.max(8, coords.top - height - 6) : below}px`;
};

// --- Slash menu ---
export const slashKey = new PluginKey('ccSlash');
export const slashMenuPlugin = (items: () => SlashItem[]) => {
  const menu = popup('draft-slash-menu');
  let open: { from: number; to: number; matches: SlashItem[]; index: number } | undefined;
  let dismissedAt = -1;

  const close = () => { open = undefined; menu.hidden = true; };
  const apply = (view: EditorView, item: SlashItem) => {
    if (!open) return;
    const { from, to } = open;
    close();
    view.dispatch(view.state.tr.delete(from, to));
    item.run(view);
  };
  const render = (view: EditorView) => {
    if (!open) return;
    menu.replaceChildren();
    if (!open.matches.length) {
      const empty = document.createElement('p');
      empty.className = 'draft-slash-menu__empty';
      empty.textContent = 'No matching blocks';
      menu.append(empty);
    }
    open.matches.forEach((item, index) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'draft-slash-menu__item';
      row.setAttribute('aria-selected', String(index === open!.index));
      const icon = document.createElement('i');
      icon.className = item.icon || 'fa-solid fa-heading';
      icon.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.textContent = item.name;
      row.append(icon, label);
      row.addEventListener('click', () => apply(view, item));
      menu.append(row);
    });
    menu.hidden = false;
    placeBelow(menu, view, open.from, 260, Math.min(300, menu.scrollHeight || 300));
    menu.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  };

  return new Plugin({
    key: slashKey,
    props: {
      handleKeyDown(view, event) {
        if (!open) return false;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          const count = open.matches.length;
          if (count) open.index = (open.index + (event.key === 'ArrowDown' ? 1 : -1) + count) % count;
          render(view);
          return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          const item = open.matches[open.index];
          if (item) { apply(view, item); return true; }
          close();
          return false;
        }
        if (event.key === 'Escape') { dismissedAt = open.from; close(); return true; }
        return false;
      },
    },
    view: () => ({
      update(view) {
        const before = textBeforeCursor(view.state);
        const match = before?.match(/(?:^|\s)\/([a-z0-9 ]{0,24})$/i);
        if (!match || !view.hasFocus()) { close(); return; }
        const query = match[1].toLowerCase().trim();
        const to = view.state.selection.from;
        const from = to - match[1].length - 1;
        if (from === dismissedAt) { close(); return; }
        dismissedAt = -1;
        const all = items();
        const matches = all.filter((item) => `${item.name} ${item.keywords}`.toLowerCase().includes(query));
        if (match[1].endsWith(' ') && !matches.length) { close(); return; }
        const index = open && open.from === from ? Math.min(open.index, Math.max(0, matches.length - 1)) : 0;
        open = { from, to, matches, index };
        render(view);
      },
      destroy() { menu.remove(); },
    }),
  });
};

// --- Mention picker ---
type Actor = { did: string; handle: string; displayName?: string; avatar?: string };
export const mentionPlugin = () => {
  const list = popup('mention-picker mention-picker--editor');
  list.setAttribute('role', 'listbox');
  let open: { from: number; to: number; query: string; actors: Actor[]; index: number } | undefined;
  let pending = 0;
  let lastQuery = '';

  const close = () => { open = undefined; list.hidden = true; list.replaceChildren(); };
  const pick = (view: EditorView, actor: Actor) => {
    if (!open) return;
    const { from, to } = open;
    close();
    const mention = schema.nodes.mention.create({ did: actor.did, handle: actor.handle });
    const tr = view.state.tr.replaceWith(from, to, [mention, schema.text(' ')]);
    tr.setSelection(TextSelection.create(tr.doc, from + 2));
    view.dispatch(tr);
    view.focus();
  };
  const render = (view: EditorView) => {
    if (!open) return;
    list.replaceChildren();
    open.actors.forEach((actor, index) => {
      const item = document.createElement('li');
      item.className = 'mention-picker__item';
      item.setAttribute('role', 'option');
      if (index === open!.index) item.classList.add('is-active');
      const avatar = cdnAvatar(actor.avatar);
      if (avatar) {
        const img = document.createElement('img');
        img.src = avatar;
        img.alt = '';
        img.className = 'mention-picker__avatar';
        item.append(img);
      }
      const name = document.createElement('strong');
      name.textContent = actor.displayName || actor.handle;
      const handle = document.createElement('span');
      handle.className = 'mention-picker__handle';
      handle.textContent = `@${actor.handle}`;
      item.append(name, handle);
      item.addEventListener('pointerdown', (event) => { event.preventDefault(); pick(view, actor); });
      list.append(item);
    });
    list.hidden = !open.actors.length;
    placeBelow(list, view, open.from, 280, list.scrollHeight || 240);
  };
  const search = (view: EditorView, query: string) => {
    const ticket = ++pending;
    window.setTimeout(async () => {
      if (ticket !== pending) return;
      try {
        const response = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.actor.searchActorsTypeahead?q=${encodeURIComponent(query)}&limit=6`);
        if (!response.ok) throw new Error('typeahead failed');
        const payload = await response.json() as { actors?: Actor[] };
        if (ticket !== pending || !open || open.query !== query) return;
        open.actors = (payload.actors || []).filter((actor) => actor && /^did:/.test(actor.did || '') && typeof actor.handle === 'string');
        open.index = 0;
        render(view);
      } catch { close(); }
    }, 140);
  };

  return new Plugin({
    props: {
      handleKeyDown(view, event) {
        if (!open || !open.actors.length) return false;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          open.index = (open.index + (event.key === 'ArrowDown' ? 1 : -1) + open.actors.length) % open.actors.length;
          render(view);
          return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') { pick(view, open.actors[open.index]); return true; }
        if (event.key === 'Escape') { close(); return true; }
        return false;
      },
    },
    view: () => ({
      update(view) {
        const before = textBeforeCursor(view.state);
        const match = before?.match(/(^|[\s(])@([a-zA-Z0-9.-]{1,40})$/);
        if (!match || match[2].includes('..') || !view.hasFocus()) { close(); lastQuery = ''; return; }
        const to = view.state.selection.from;
        const from = to - match[2].length - 1;
        const query = match[2];
        if (open && open.from === from) { open.to = to; open.query = query; }
        else open = { from, to, query, actors: [], index: 0 };
        if (query !== lastQuery) { lastQuery = query; search(view, query); }
        render(view);
      },
      destroy() { list.remove(); },
    }),
  });
};

// --- Floating formatting bubble ---
export type BubbleButton = { id: string; icon: string; label: string; run: (view: EditorView) => void; active?: (state: EditorState) => boolean };
export const bubblePlugin = (buttons: BubbleButton[]) => {
  const menu = popup('draft-select-menu');
  menu.setAttribute('role', 'toolbar');
  menu.setAttribute('aria-label', 'Text formatting');
  let currentView: EditorView | undefined;
  buttons.forEach((spec, index) => {
    if (index === 4) {
      const sep = document.createElement('span');
      sep.className = 'draft-select-menu__sep';
      menu.append(sep);
    }
    const element = document.createElement('button');
    element.type = 'button';
    element.dataset.bubble = spec.id;
    element.title = spec.label;
    element.setAttribute('aria-label', spec.label);
    const icon = document.createElement('i');
    icon.className = spec.icon;
    icon.setAttribute('aria-hidden', 'true');
    element.append(icon);
    element.addEventListener('click', () => { if (currentView) spec.run(currentView); });
    menu.append(element);
  });
  const hide = () => { menu.hidden = true; };
  const update = (view: EditorView) => {
    currentView = view;
    const { selection } = view.state;
    const name = selection.$from.parent.type.name;
    if (selection.empty || !(selection instanceof TextSelection) || !view.hasFocus()
      || name === 'title' || name === 'code_block' || blankSelected(view.state)) { hide(); return; }
    menu.hidden = false;
    const start = view.coordsAtPos(selection.from);
    const end = view.coordsAtPos(selection.to);
    const left = Math.max(8, Math.min((start.left + end.left) / 2 - menu.offsetWidth / 2, window.innerWidth - menu.offsetWidth - 8));
    const above = Math.min(start.top, end.top) - menu.offsetHeight - 8;
    menu.style.left = `${left}px`;
    // On touch screens the system's own copy/paste bar sits above the
    // selection, so this menu goes below it.
    const below = Math.max(start.bottom, end.bottom) + (coarsePointer.matches ? 36 : 8);
    menu.style.top = `${above >= 8 && !coarsePointer.matches ? above : below}px`;
    for (const spec of buttons) {
      const element = menu.querySelector<HTMLElement>(`[data-bubble="${spec.id}"]`);
      if (element && spec.active) element.setAttribute('aria-pressed', String(spec.active(view.state)));
    }
  };
  return new Plugin({
    view: () => ({
      update,
      destroy() { menu.remove(); },
    }),
    props: {
      handleDOMEvents: {
        blur: () => { window.setTimeout(hide, 150); return false; },
      },
    },
  });
};
