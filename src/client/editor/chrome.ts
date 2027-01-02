// The editor's chrome: the Docs-style menu bar, the keyboard shortcut list,
// the table size picker and the table context menu. Everything here is
// plain DOM; actions are dispatched back to the editor by id.

import { SERVICES } from '../../shared/embeds.ts';
import { DEMO_HIDDEN, inDemo } from '../demo/state.ts';

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const keyLabel = (shortcut: string) => shortcut
  .split('+')
  .map((part) => {
    if (part === 'Mod') return isMac ? '⌘' : 'Ctrl';
    if (part === 'Alt') return isMac ? '⌥' : 'Alt';
    if (part === 'Shift') return isMac ? '⇧' : 'Shift';
    if (part === 'Ctrl') return isMac ? '⌃' : 'Ctrl';
    return part;
  })
  .join(isMac ? '' : '+');

export type MenuEntry = { id: string; label: string; shortcut?: string; icon?: string } | 'separator';
export type Menu = { id: string; label: string; items: MenuEntry[] };

export const MENUS: Menu[] = [
  { id: 'file', label: 'File', items: [
    { id: 'share', label: 'Share…', icon: 'fa-solid fa-user-plus' },
    { id: 'publish', label: 'Publish…', icon: 'fa-solid fa-newspaper' },
    'separator',
    { id: 'moveToFolder', label: 'Move to folder…', icon: 'fa-solid fa-folder-tree' },
    { id: 'tags', label: 'Tags…', icon: 'fa-solid fa-tag' },
    'separator',
    { id: 'save', label: 'Save now', shortcut: 'Mod+S', icon: 'fa-solid fa-floppy-disk' },
    { id: 'saveVersion', label: 'Name this version…', icon: 'fa-solid fa-bookmark' },
    { id: 'versionHistory', label: 'Version history', shortcut: 'Mod+Alt+Shift+H', icon: 'fa-solid fa-clock-rotate-left' },
    'separator',
    { id: 'newDocument', label: 'New document', icon: 'fa-solid fa-file-circle-plus' },
    { id: 'makeCopy', label: 'Make a copy', icon: 'fa-solid fa-copy' },
    { id: 'saveAsTemplate', label: 'Save as template…', icon: 'fa-solid fa-shapes' },
    { id: 'openDocuments', label: 'Open all documents', icon: 'fa-solid fa-folder-open' },
    'separator',
    { id: 'import', label: 'Import Markdown or Word…', icon: 'fa-solid fa-file-import' },
    { id: 'downloadPdf', label: 'Download as PDF', shortcut: 'Mod+P', icon: 'fa-solid fa-file-pdf' },
    { id: 'downloadDocx', label: 'Download as Word (.docx)', icon: 'fa-solid fa-file-word' },
    { id: 'downloadMarkdown', label: 'Download as Markdown (.md)', icon: 'fa-brands fa-markdown' },
    { id: 'downloadHtml', label: 'Download as web page (.html)', icon: 'fa-solid fa-file-code' },
    'separator',
    { id: 'rename', label: 'Rename', icon: 'fa-solid fa-i-cursor' },
    { id: 'delete', label: 'Delete document', icon: 'fa-solid fa-trash' },
  ] },
  { id: 'edit', label: 'Edit', items: [
    { id: 'undo', label: 'Undo', shortcut: 'Mod+Z', icon: 'fa-solid fa-rotate-left' },
    { id: 'redo', label: 'Redo', shortcut: isMac ? 'Mod+Shift+Z' : 'Mod+Y', icon: 'fa-solid fa-rotate-right' },
    'separator',
    { id: 'selectAll', label: 'Select all', shortcut: 'Mod+A' },
    'separator',
    { id: 'find', label: 'Find', shortcut: 'Mod+F', icon: 'fa-solid fa-magnifying-glass' },
    { id: 'findReplace', label: 'Find and replace', shortcut: isMac ? 'Mod+Shift+H' : 'Mod+H', icon: 'fa-solid fa-arrow-right-arrow-left' },
    { id: 'nextBlank', label: 'Next [blank]', icon: 'fa-solid fa-pen' },
    'separator',
    { id: 'moveUp', label: 'Move block up', shortcut: 'Alt+Shift+↑' },
    { id: 'moveDown', label: 'Move block down', shortcut: 'Alt+Shift+↓' },
  ] },
  { id: 'view', label: 'View', items: [
    { id: 'preview', label: 'Preview', icon: 'fa-solid fa-eye' },
    { id: 'outline', label: 'Outline', icon: 'fa-solid fa-list' },
    { id: 'wordCount', label: 'Word count', shortcut: 'Mod+Shift+C', icon: 'fa-solid fa-calculator' },
    { id: 'spellcheck', label: 'Spelling and grammar check', icon: 'fa-solid fa-spell-check' },
  ] },
  { id: 'insert', label: 'Insert', items: [
    { id: 'image', label: 'Image…', icon: 'fa-solid fa-image' },
    { id: 'video', label: 'Video…', icon: 'fa-solid fa-film' },
    { id: 'table', label: 'Table…', icon: 'fa-solid fa-table' },
    'separator',
    { id: 'link', label: 'Link', shortcut: 'Mod+K', icon: 'fa-solid fa-link' },
    { id: 'divider', label: 'Divider', icon: 'fa-solid fa-minus' },
    { id: 'quote', label: 'Quote', icon: 'fa-solid fa-quote-left' },
    { id: 'codeBlock', label: 'Code block', icon: 'fa-solid fa-file-code' },
    'separator',
    { id: 'embed', label: 'Website embed', icon: 'fa-solid fa-window-restore' },
    { id: 'linkCard', label: 'Link card', icon: 'fa-solid fa-globe' },
    { id: 'button', label: 'Button', icon: 'fa-solid fa-square-check' },
    { id: 'bskyPost', label: 'Bluesky post', icon: 'fa-brands fa-bluesky' },
    { id: 'math', label: 'Math', icon: 'fa-solid fa-square-root-variable' },
    { id: 'icon', label: 'Icon…', icon: 'fa-brands fa-font-awesome' },
  ] },
  { id: 'format', label: 'Format', items: [
    { id: 'bold', label: 'Bold', shortcut: 'Mod+B', icon: 'fa-solid fa-bold' },
    { id: 'italic', label: 'Italic', shortcut: 'Mod+I', icon: 'fa-solid fa-italic' },
    { id: 'underline', label: 'Underline', shortcut: 'Mod+U', icon: 'fa-solid fa-underline' },
    { id: 'strike', label: 'Strikethrough', shortcut: 'Mod+Shift+X', icon: 'fa-solid fa-strikethrough' },
    { id: 'highlight', label: 'Highlight', shortcut: isMac ? 'Ctrl+Mod+H' : 'Mod+Shift+H', icon: 'fa-solid fa-highlighter' },
    { id: 'code', label: 'Inline code', shortcut: 'Mod+Shift+M', icon: 'fa-solid fa-code' },
    { id: 'clear', label: 'Clear formatting', shortcut: 'Mod+\\', icon: 'fa-solid fa-eraser' },
    'separator',
    { id: 'firstLineIndent', label: 'First-line indent', icon: 'fa-solid fa-indent' },
    { id: 'lineSpacingDefault', label: 'Line spacing: default' },
    { id: 'lineSpacing115', label: 'Line spacing: 1.15' },
    { id: 'lineSpacing15', label: 'Line spacing: 1.5' },
    { id: 'lineSpacingDouble', label: 'Line spacing: double' },
    'separator',
    { id: 'paragraph', label: 'Normal text', shortcut: 'Mod+Alt+0' },
    { id: 'heading1', label: 'Heading 1', shortcut: 'Mod+Alt+1' },
    { id: 'heading2', label: 'Heading 2', shortcut: 'Mod+Alt+2' },
    { id: 'heading3', label: 'Heading 3', shortcut: 'Mod+Alt+3' },
    'separator',
    { id: 'bulletList', label: 'Bulleted list', shortcut: 'Mod+Shift+8', icon: 'fa-solid fa-list-ul' },
    { id: 'orderedList', label: 'Numbered list', shortcut: 'Mod+Shift+7', icon: 'fa-solid fa-list-ol' },
    { id: 'indent', label: 'Increase indent', shortcut: 'Tab', icon: 'fa-solid fa-indent' },
    { id: 'outdent', label: 'Decrease indent', shortcut: 'Shift+Tab', icon: 'fa-solid fa-outdent' },
    'separator',
    { id: 'alignLeft', label: 'Align left', shortcut: 'Mod+Shift+L', icon: 'fa-solid fa-align-left' },
    { id: 'alignCenter', label: 'Align center', shortcut: 'Mod+Shift+E', icon: 'fa-solid fa-align-center' },
    { id: 'alignRight', label: 'Align right', shortcut: 'Mod+Shift+R', icon: 'fa-solid fa-align-right' },
    { id: 'alignJustify', label: 'Justify', shortcut: 'Mod+Shift+J', icon: 'fa-solid fa-align-justify' },
  ] },
  { id: 'table', label: 'Table', items: [
    { id: 'table', label: 'Insert table…', icon: 'fa-solid fa-table' },
    'separator',
    { id: 'rowAbove', label: 'Insert row above' },
    { id: 'rowBelow', label: 'Insert row below' },
    { id: 'colLeft', label: 'Insert column left' },
    { id: 'colRight', label: 'Insert column right' },
    'separator',
    { id: 'deleteRow', label: 'Delete row' },
    { id: 'deleteCol', label: 'Delete column' },
    { id: 'deleteTable', label: 'Delete table' },
    'separator',
    { id: 'colAlignLeft', label: 'Align column left' },
    { id: 'colAlignCenter', label: 'Align column center' },
    { id: 'colAlignRight', label: 'Align column right' },
    'separator',
    { id: 'headerRow', label: 'Header row' },
    { id: 'borders', label: 'Borders' },
    { id: 'striped', label: 'Striped rows' },
  ] },
  { id: 'help', label: 'Help', items: [
    { id: 'shortcuts', label: 'Keyboard shortcuts', shortcut: 'Mod+/', icon: 'fa-regular fa-keyboard' },
  ] },
];

export type MenuState = { enabled: boolean; checked?: boolean };
export type MenuHandlers = { run: (id: string) => void; state: (id: string) => MenuState };

// With social embeds on, everything that embeds a page or post has a menu of
// its own, after Insert.
export function withEmbedMenu(menus: Menu[]): Menu[] {
  const tidy = withoutMenuItem(withoutMenuItem(menus, 'embed'), 'bskyPost');
  const embed: Menu = { id: 'embed', label: 'Embed', items: [
    { id: 'xPost', label: SERVICES.x.label, icon: SERVICES.x.icon },
    { id: 'facebookPost', label: SERVICES.facebook.label, icon: SERVICES.facebook.icon },
    { id: 'bskyPost', label: 'Bluesky post', icon: 'fa-brands fa-bluesky' },
    { id: 'youtubeVideo', label: SERVICES.youtube.label, icon: SERVICES.youtube.icon },
    { id: 'mastodonPost', label: SERVICES.mastodon.label, icon: SERVICES.mastodon.icon },
    'separator',
    { id: 'embed', label: 'Website embed', icon: 'fa-solid fa-window-restore' },
  ] };
  return tidy.flatMap((menu) => (menu.id === 'insert' ? [menu, embed] : [menu]));
}

// The menus for editing a template, which has no sharing, folder, tags,
// or copies of its own. Only a document's can have versions: the ones copied
// from the document it was saved from.
export function templateMenus(menus: Menu[], { versions = false } = {}): Menu[] {
  const unused = ['share', 'publish', 'moveToFolder', 'tags', 'saveVersion', ...(versions ? [] : ['versionHistory']), 'makeCopy', 'saveAsTemplate'];
  return unused.reduce(withoutMenuItem, menus).map((menu) => ({
    ...menu,
    items: menu.items.map((item) => (item !== 'separator' && item.id === 'delete' ? { ...item, label: 'Delete template…' } : item)),
  }));
}

// The menus without one item, and without a separator it leaves at the start
// or end of its menu, or next to another.
export function withoutMenuItem(menus: Menu[], id: string): Menu[] {
  return menus.map((menu) => {
    const items = menu.items.filter((item) => item === 'separator' || item.id !== id);
    const tidy = items.filter((item, i) => item !== 'separator'
      || (i > 0 && i < items.length - 1 && items[i - 1] !== 'separator'));
    return { ...menu, items: tidy };
  });
}

export function buildMenubar(container: HTMLElement, handlers: MenuHandlers, all: Menu[] = MENUS) {
  const menus = inDemo() ? DEMO_HIDDEN.reduce(withoutMenuItem, all) : all;
  let openMenu: { menu: Menu; button: HTMLButtonElement; panel: HTMLElement } | undefined;
  const close = () => {
    if (!openMenu) return;
    openMenu.panel.remove();
    openMenu.button.setAttribute('aria-expanded', 'false');
    openMenu = undefined;
  };
  const open = (menu: Menu, button: HTMLButtonElement) => {
    close();
    const panel = document.createElement('div');
    panel.className = 'doc-menu';
    panel.setAttribute('role', 'menu');
    for (const entry of menu.items) {
      if (entry === 'separator') {
        const separator = document.createElement('div');
        separator.className = 'doc-menu__separator';
        separator.setAttribute('role', 'separator');
        panel.append(separator);
        continue;
      }
      const state = handlers.state(entry.id);
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'doc-menu__item';
      item.setAttribute('role', state.checked === undefined ? 'menuitem' : 'menuitemcheckbox');
      if (state.checked !== undefined) item.setAttribute('aria-checked', String(state.checked));
      item.disabled = !state.enabled;
      const iconEl = document.createElement('i');
      iconEl.className = state.checked ? 'fa-solid fa-check' : (entry.icon || '');
      iconEl.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.className = 'doc-menu__label';
      label.textContent = entry.label;
      item.append(iconEl, label);
      if (entry.shortcut) {
        const shortcut = document.createElement('kbd');
        shortcut.className = 'doc-menu__shortcut';
        shortcut.textContent = keyLabel(entry.shortcut);
        item.append(shortcut);
      }
      item.addEventListener('click', () => { close(); handlers.run(entry.id); });
      panel.append(item);
    }
    const rect = button.getBoundingClientRect();
    panel.style.left = `${Math.max(4, Math.min(rect.left, window.innerWidth - 300))}px`;
    panel.style.top = `${rect.bottom + 2}px`;
    document.body.append(panel);
    button.setAttribute('aria-expanded', 'true');
    openMenu = { menu, button, panel };
    (panel.querySelector('button:not([disabled])') as HTMLElement | null)?.focus({ preventScroll: true });
  };
  for (const menu of menus) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'doc-menubar__item';
    button.textContent = menu.label;
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => (openMenu?.menu === menu ? close() : open(menu, button)));
    // Hover switches menus for a mouse only: a tap also fires pointerenter, and
    // switching there would make the tap's click close the menu it just opened.
    button.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse' && openMenu && openMenu.menu !== menu) open(menu, button); });
    container.append(button);
  }
  document.addEventListener('mousedown', (event) => {
    if (!openMenu) return;
    const target = event.target as Node;
    if (!openMenu.panel.contains(target) && !container.contains(target)) close();
  });
  document.addEventListener('keydown', (event) => {
    if (!openMenu) return;
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const items = [...openMenu.panel.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const buttons = [...container.querySelectorAll<HTMLButtonElement>('.doc-menubar__item')];
      const index = buttons.indexOf(openMenu.button);
      const next = buttons[(index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length];
      open(menus[buttons.indexOf(next)], next);
    }
  });
  window.addEventListener('blur', close);
  // Phones fire resize when the on-screen keyboard or browser bar moves; close
  // only when the width really changes.
  let lastWidth = window.innerWidth;
  window.addEventListener('resize', () => { if (window.innerWidth !== lastWidth) { lastWidth = window.innerWidth; close(); } });
  return { close };
}

export const SHORTCUTS: Array<[string, string]> = [
  ['Undo / redo', `Mod+Z / ${isMac ? 'Mod+Shift+Z' : 'Mod+Y'}`],
  ['Save now', 'Mod+S'],
  ['Print or save as PDF', 'Mod+P'],
  ['Bold / italic / underline', 'Mod+B / Mod+I / Mod+U'],
  ['Strikethrough', 'Mod+Shift+X'],
  ['Highlight', isMac ? 'Ctrl+Mod+H' : 'Mod+Shift+H'],
  ['Inline code', 'Mod+Shift+M'],
  ['Link', 'Mod+K'],
  ['Clear formatting', 'Mod+\\'],
  ['Normal text / Heading 1–3', 'Mod+Alt+0 / Mod+Alt+1–3'],
  ['Bulleted / numbered list', 'Mod+Shift+8 / Mod+Shift+7'],
  ['Indent / outdent list item', 'Tab / Shift+Tab'],
  ['Align left / center / right / justify', 'Mod+Shift+L / E / R / J'],
  ['Move block up / down', 'Alt+Shift+↑ / ↓'],
  ['Line break', 'Shift+Enter'],
  ['Paste without formatting', 'Mod+Shift+V'],
  ['Find / find and replace', `Mod+F / ${isMac ? 'Mod+Shift+H' : 'Mod+H'}`],
  ['Word count', 'Mod+Shift+C'],
  ['Version history', 'Mod+Alt+Shift+H'],
  ['Block menu', '/'],
  ['Mention someone', '@'],
  ['Add an icon (when Icons is on)', ':name'],
  ['Next / previous table cell', 'Tab / Shift+Tab'],
  ['Keyboard shortcuts', 'Mod+/'],
];

export function renderShortcutList(list: HTMLElement) {
  list.replaceChildren();
  for (const [label, keys] of SHORTCUTS) {
    const row = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    keys.split(' / ').forEach((combo, index) => {
      if (index) dd.append(' / ');
      const kbd = document.createElement('kbd');
      kbd.textContent = combo.length === 1 ? combo : keyLabel(combo);
      dd.append(kbd);
    });
    row.append(dt, dd);
    list.append(row);
  }
}

// Docs-style grid for picking a table size.
export function showTablePicker(anchor: DOMRect, onPick: (rows: number, columns: number) => void) {
  document.querySelector('.doc-table-picker')?.remove();
  const picker = document.createElement('div');
  picker.className = 'doc-table-picker';
  const grid = document.createElement('div');
  grid.className = 'doc-table-picker__grid';
  const label = document.createElement('div');
  label.className = 'doc-table-picker__label';
  label.textContent = '1 × 1';
  const size = 10;
  const cells: HTMLElement[] = [];
  const highlight = (rows: number, columns: number) => {
    cells.forEach((cell) => {
      const r = Number(cell.dataset.row);
      const c = Number(cell.dataset.col);
      cell.classList.toggle('is-active', r <= rows && c <= columns);
    });
    label.textContent = `${columns} × ${rows}`;
  };
  for (let row = 1; row <= size; row += 1) {
    for (let column = 1; column <= size; column += 1) {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'doc-table-picker__cell';
      cell.dataset.row = String(row);
      cell.dataset.col = String(column);
      cell.setAttribute('aria-label', `${column} by ${row} table`);
      cell.addEventListener('mouseenter', () => highlight(row, column));
      cell.addEventListener('focus', () => highlight(row, column));
      cell.addEventListener('click', () => { picker.remove(); onPick(row, column); });
      cells.push(cell);
      grid.append(cell);
    }
  }
  picker.append(grid, label);
  picker.addEventListener('mousedown', (event) => event.preventDefault());
  picker.style.top = `${anchor.bottom + 4}px`;
  document.body.append(picker);
  picker.style.left = `${Math.max(4, Math.min(anchor.left, window.innerWidth - picker.offsetWidth - 4))}px`;
  highlight(1, 1);
  const dismiss = (event: Event) => {
    if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
    if (event.type === 'mousedown' && picker.contains(event.target as Node)) return;
    picker.remove();
    document.removeEventListener('mousedown', dismiss);
    document.removeEventListener('keydown', dismiss);
  };
  window.setTimeout(() => {
    document.addEventListener('mousedown', dismiss);
    document.addEventListener('keydown', dismiss);
  });
}

// Right-click menu inside a table.
export function showContextMenu(x: number, y: number, items: Array<{ id: string; label: string } | 'separator'>, handlers: MenuHandlers) {
  document.querySelector('.doc-menu--context')?.remove();
  const panel = document.createElement('div');
  panel.className = 'doc-menu doc-menu--context';
  panel.setAttribute('role', 'menu');
  for (const entry of items) {
    if (entry === 'separator') {
      const separator = document.createElement('div');
      separator.className = 'doc-menu__separator';
      panel.append(separator);
      continue;
    }
    const state = handlers.state(entry.id);
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'doc-menu__item';
    item.disabled = !state.enabled;
    const iconEl = document.createElement('i');
    iconEl.className = state.checked ? 'fa-solid fa-check' : '';
    iconEl.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'doc-menu__label';
    label.textContent = entry.label;
    item.append(iconEl, label);
    item.addEventListener('click', () => { panel.remove(); handlers.run(entry.id); });
    panel.append(item);
  }
  panel.addEventListener('mousedown', (event) => event.preventDefault());
  document.body.append(panel);
  panel.style.left = `${Math.min(x, window.innerWidth - panel.offsetWidth - 8)}px`;
  panel.style.top = `${Math.min(y, window.innerHeight - panel.offsetHeight - 8)}px`;
  const dismiss = (event: Event) => {
    if (event.type === 'mousedown' && panel.contains(event.target as Node)) return;
    if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
    panel.remove();
    document.removeEventListener('mousedown', dismiss);
    document.removeEventListener('keydown', dismiss);
  };
  window.setTimeout(() => {
    document.addEventListener('mousedown', dismiss);
    document.addEventListener('keydown', dismiss);
  });
}
