import { FONTS, fontStack } from '../../shared/fonts.ts';
import { googleFonts, loadFont, searchFonts } from './webFonts.ts';
import { onPage } from '../pageLife.ts';

// The toolbar's font menu, and the dialog that searches Google Fonts (which
// the Design panel of AT Forms uses too).

export type FontPickerOptions = {
  page: HTMLElement;
  button: HTMLButtonElement;
  dialog: HTMLDialogElement;
  // The font of the active cell, and the other fonts this spreadsheet uses.
  current: () => string;
  used: () => string[];
  // The heading over them.
  usedLabel?: string;
  onPick: (font: string) => void;
  // The menu is about to open and take the focus.
  onOpen: () => void;
  // The menu was dismissed without picking.
  onDismiss: () => void;
};

export function createFontPicker({ page, button, dialog, current, used, usedLabel = 'In this spreadsheet', onPick, onOpen, onDismiss }: FontPickerOptions) {
  const menu = document.createElement('div');
  menu.className = 'doc-menu sheet-font-menu';
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', 'Font');
  menu.hidden = true;
  page.append(menu);

  const heading = (text: string) => {
    const el = document.createElement('div');
    el.className = 'sheet-font-menu__heading';
    el.setAttribute('role', 'presentation');
    el.textContent = text;
    return el;
  };
  const option = (font: string) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'sheet-font-option';
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(font === current()));
    item.dataset.font = font;
    item.style.fontFamily = fontStack(font);
    item.textContent = font;
    item.addEventListener('click', () => { close(); onPick(font); });
    return item;
  };
  const items = () => [...menu.querySelectorAll<HTMLButtonElement>('.sheet-font-option')];

  const close = () => {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  };
  const open = () => {
    onOpen();
    const extra = [...new Set([...used(), current()])].filter((font) => !FONTS.includes(font)).sort((a, b) => a.localeCompare(b));
    extra.forEach((font) => { void loadFont(font); });
    menu.replaceChildren(...(extra.length ? [heading(usedLabel), ...extra.map(option), heading('Standard')] : []), ...FONTS.map(option));
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    const rect = button.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${rect.bottom + 4}px`;
    menu.style.maxHeight = `${Math.max(160, window.innerHeight - rect.bottom - 12)}px`;
    const selected = items().find((item) => item.dataset.font === current()) ?? items()[0];
    selected?.focus();
  };

  button.addEventListener('click', () => { if (menu.hidden) open(); else { close(); onDismiss(); } });
  button.addEventListener('keydown', (event) => { if (event.key === 'ArrowDown') { event.preventDefault(); open(); } });
  menu.addEventListener('keydown', (event) => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const to = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : undefined;
    if (to !== undefined) { event.preventDefault(); list[(to + list.length) % list.length]?.focus(); }
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); close(); onDismiss(); }
  });
  onPage(document, 'mousedown', (event) => {
    if (!menu.contains(event.target as Node) && !button.contains(event.target as Node)) close();
  });
  onPage(window, 'resize', close);

  const search = createFontSearch(dialog);
  return {
    close,
    openSearch: () => { close(); search.open(onPick); },
  };
}

// The Google Fonts dialog. One dialog can serve several buttons: whoever opens
// it says what to do with the font that's picked.
export function createFontSearch(dialog: HTMLDialogElement) {
  let onPick: (font: string) => void = () => {};
  const search = dialog.querySelector<HTMLInputElement>('[data-fonts-search]')!;
  const results = dialog.querySelector<HTMLElement>('[data-fonts-list]')!;
  const note = dialog.querySelector<HTMLElement>('[data-fonts-status]')!;
  // Previews load as their rows come into view, not all at once.
  let observer: IntersectionObserver | undefined;
  let query = 0;
  const showResults = async () => {
    const asked = ++query;
    let fonts;
    try { fonts = await googleFonts(); } catch { note.textContent = 'The font list couldn\u2019t load. Check your connection and try again.'; return; }
    if (asked !== query) return;
    const found = searchFonts(fonts, search.value);
    note.textContent = found.length ? '' : 'No fonts match.';
    observer?.disconnect();
    observer = new IntersectionObserver((entries, self) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        self.unobserve(entry.target);
        void loadFont((entry.target as HTMLElement).dataset.font!);
      }
    }, { root: results });
    results.replaceChildren(...found.map(({ family }) => {
      const item = document.createElement('li');
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.dataset.font = family;
      pick.style.fontFamily = fontStack(family);
      pick.textContent = family;
      pick.addEventListener('click', () => { dialog.close(); onPick(family); });
      item.append(pick);
      observer!.observe(pick);
      return item;
    }));
    results.scrollTop = 0;
  };
  search.addEventListener('input', () => { void showResults(); });
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); results.querySelector('button')?.click(); }
  });
  dialog.addEventListener('close', () => observer?.disconnect());

  return {
    open: (pick: (font: string) => void) => {
      onPick = pick;
      search.value = '';
      results.replaceChildren();
      note.textContent = 'Loading fonts…';
      dialog.showModal();
      search.focus();
      void showResults();
    },
  };
}
