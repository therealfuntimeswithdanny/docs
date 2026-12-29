import { iconFrom, iconLabel, type PlainIcon } from '../../shared/icons.ts';
import { hydrateIcons, iconHtml } from '../icons/kit.ts';
import { openIconPicker } from '../icons/picker.ts';

// The icon beside a form's title, or a question's.

// In markup, before the words it goes with. hydrateIcons draws it if the icons
// haven't come yet.
export const iconBeside = (icon: PlainIcon | undefined) => (icon ? `${iconHtml(iconFrom(icon)!, true)} ` : '');

const NONE = '<i class="fa-brands fa-font-awesome" aria-hidden="true"></i>';

// The button in the editor that shows which it is, and changes it.
export function showIcon(button: HTMLElement, icon: PlainIcon | undefined) {
  const label = icon ? `Change the icon (${iconLabel(icon)})` : 'Add an icon';
  button.innerHTML = icon ? iconHtml(iconFrom(icon)!, true) : NONE;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.classList.toggle('has-icon', Boolean(icon));
  if (icon) void hydrateIcons(button);
}

export function wireIcon(button: HTMLElement, current: () => PlainIcon | undefined, set: (icon: PlainIcon | undefined) => void) {
  const change = (icon: PlainIcon | undefined) => { set(icon); showIcon(button, icon); };
  showIcon(button, current());
  button.addEventListener('click', () => {
    const now = current();
    openIconPicker({
      at: () => button.getBoundingClientRect(),
      pick: ({ name, style }) => { const color = current()?.color; change({ name, style, ...(color ? { color } : {}) }); },
      back: () => button.focus(),
      now: now && {
        color: now.color ?? '',
        // Someone else may have taken it away while this was open.
        setColor: (color) => { const icon = current(); if (icon) change({ name: icon.name, style: icon.style, ...(color ? { color } : {}) }); },
        remove: () => change(undefined),
      },
    });
  });
}
