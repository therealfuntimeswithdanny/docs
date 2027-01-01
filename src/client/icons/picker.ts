import { iconFrom } from '../../shared/icons.ts';
import { iconArt } from './kit.ts';
import { type Found, recentIcons, rememberIcon, searchAll, type IconChoice } from './search.ts';

// The box for finding an icon, which every app opens.

export type Beside = { left: number; top: number; bottom: number };
type Options = {
  // Where it opens. Asked again when what it shows changes its size.
  at: () => Beside;
  pick: (choice: IconChoice) => void;
  // After Escape, an icon being picked, or the one there being removed.
  back: () => void;
  // The icon that's there now, which can also have a color or be taken away. An
  // emoji has its own colors, so there `color` is undefined.
  now?: { color: string | undefined; setColor: (color: string) => void; remove: () => void };
};

const button = (label: string, className = '') => {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.textContent = label;
  return element;
};

function choiceButton(choice: IconChoice, pick: () => void) {
  const element = button('', 'icon-picker__icon');
  element.title = choice.label;
  element.setAttribute('aria-label', choice.label);
  void iconArt(iconFrom(choice)!).then((art) => { if (art) element.replaceChildren(art); }, () => {});
  element.addEventListener('click', pick);
  return element;
}

export function placeBeside(element: HTMLElement, { left, top, bottom }: Beside) {
  const { offsetWidth: width, offsetHeight: height } = element;
  element.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
  const below = bottom + 8;
  element.style.top = `${below + height > window.innerHeight - 8 ? Math.max(8, top - height - 8) : below}px`;
}

let closeOpen: (() => void) | undefined;

export function openIconPicker({ at, pick, back, now }: Options) {
  closeOpen?.();
  const picker = document.createElement('div');
  picker.className = 'icon-picker';
  picker.setAttribute('role', 'dialog');
  picker.setAttribute('aria-label', now ? 'Change the icon' : 'Insert an icon');
  picker.innerHTML = '<input type="search" class="icon-picker__search" placeholder="Search icons and emoji" aria-label="Search icons and emoji" autocomplete="off" spellcheck="false"><p class="icon-picker__status" role="status" aria-live="polite"></p><div class="icon-picker__results"></div>';
  const input = picker.querySelector('input')!;
  const status = picker.querySelector<HTMLElement>('.icon-picker__status')!;
  const results = picker.querySelector<HTMLElement>('.icon-picker__results')!;
  let ticket = 0;
  let timer: number | undefined;
  // Whether what's typed is still being looked for, and Enter was pressed since.
  let searching = false;
  let entered = false;

  const close = () => {
    ticket += 1;
    window.clearTimeout(timer);
    picker.remove();
    document.removeEventListener('pointerdown', outside, true);
    if (closeOpen === close) closeOpen = undefined;
  };
  closeOpen = close;
  const outside = (event: Event) => { if (!picker.contains(event.target as Node)) close(); };
  const gridOf = (icons: IconChoice[]) => {
    const grid = document.createElement('div');
    grid.className = 'icon-picker__grid';
    grid.append(...icons.map((choice) => choiceButton(choice, () => { close(); rememberIcon(choice); pick(choice); back(); })));
    return grid;
  };
  const section = (name: string, icons: IconChoice[]) => {
    if (!icons.length) return [];
    const group = document.createElement('section');
    group.setAttribute('aria-label', name);
    const heading = document.createElement('h3');
    heading.textContent = name;
    group.append(heading, gridOf(icons));
    return [group];
  };
  const pickFirst = () => {
    entered = false;
    (results.querySelector<HTMLButtonElement>('[aria-label="Font Awesome"] button') ?? results.querySelector('button'))?.click();
  };
  const showRecent = () => {
    const recent = recentIcons();
    searching = false;
    status.textContent = recent.length ? 'Recently used' : 'Type to search, for example “coffee” or “star”.';
    results.replaceChildren(...(recent.length ? [gridOf(recent)] : []));
    placeBeside(picker, at());
  };
  const search = (query: string, mine: number) => searchAll(query, 24, (icons, emoji, emojiFirst) => {
    if (mine !== ticket) return;
    const listed = (found: Found) => (Array.isArray(found) ? found : []);
    const failed = [icons === 'failed' ? 'Font Awesome' : '', emoji === 'failed' ? 'Blue Emoji' : ''].filter(Boolean);
    // Enter takes the first icon, and an emoji only if there's no icon.
    searching = !icons || (!emoji && !listed(icons).length);
    status.textContent = !icons || !emoji ? 'Searching…'
      : failed.length ? `Couldn't reach ${failed.join(' or ')}. Check your connection and try again.`
        : icons.length + emoji.length ? '' : `No free icons or emoji match “${query}”.`;
    const sections = [section('Font Awesome', listed(icons)), section('Blue Emoji', listed(emoji))];
    results.replaceChildren(...(emojiFirst ? sections.reverse() : sections).flat());
    placeBeside(picker, at());
    if (entered && !searching) pickFirst();
  });
  input.addEventListener('input', () => {
    const query = input.value.trim();
    const mine = ++ticket;
    window.clearTimeout(timer);
    entered = false;
    if (!query) { showRecent(); return; }
    searching = true;
    status.textContent = 'Searching…';
    timer = window.setTimeout(() => search(query, mine), 250);
  });
  // What's typed here isn't a shortcut of the page behind it.
  picker.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); close(); back(); return; }
    if (event.key === 'Enter' && event.target === input) {
      event.preventDefault();
      // The icons there are still the ones from before.
      if (searching) entered = true; else pickFirst();
    }
  });
  if (now) {
    const row = document.createElement('div');
    row.className = 'icon-picker__now';
    const label = document.createElement('label');
    const color = document.createElement('input');
    color.type = 'color';
    color.value = now.color || '#1f1f1f';
    // Once it's picked: each of these is a step to undo.
    color.addEventListener('change', () => now.setColor(color.value));
    label.append(color, ' Color');
    const plain = button('Use the text color');
    plain.addEventListener('click', () => now.setColor(''));
    const remove = button('Remove icon');
    remove.addEventListener('click', () => { close(); now.remove(); back(); });
    row.append(...(now.color === undefined ? [] : [label, plain]), remove);
    picker.append(row);
  }
  document.body.append(picker);
  document.addEventListener('pointerdown', outside, true);
  showRecent();
  input.focus();
}
