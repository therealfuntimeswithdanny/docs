import { wireAccountMenu } from '../accountMenu.ts';
import { confirmSignOut } from '../dialog.ts';
import type { DocsStore } from '../store.ts';

// The pieces the group pages share. Each page's frame is its own HTML file.

export type GroupPageOptions = {
  root: HTMLElement;
  store: DocsStore;
  avatarUrl?: string;
  accountLabel?: string;
  onSignOut: () => void;
};

export function wireHeader({ root, avatarUrl, accountLabel, onSignOut }: GroupPageOptions) {
  const button = root.querySelector<HTMLElement>('[data-group-account]');
  if (!button) return;
  if (avatarUrl) {
    const avatar = document.createElement('img');
    avatar.src = avatarUrl;
    avatar.alt = '';
    button.replaceChildren(avatar);
  }
  wireAccountMenu(button, { accountLabel, onSignOut: () => { void confirmSignOut(accountLabel).then((ok) => { if (ok) onSignOut(); }); } });
}

// An element with its text and attributes; nothing is read as HTML.
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, string> = {}, ...children: Array<Node | string>) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) element.setAttribute(name, value);
  element.append(...children);
  return element;
}

export const icon = (name: string) => el('i', { class: `fa-solid ${name}`, 'aria-hidden': 'true' });

export function button(label: string, run: () => unknown, kind = '') {
  const element = el('button', { type: 'button', class: `button ${kind}`.trim() }, label);
  element.addEventListener('click', () => { void run(); });
  return element;
}
