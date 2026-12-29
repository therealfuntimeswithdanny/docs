import { wireAccountMenu } from '../accountMenu.ts';
import { confirmSignOut } from '../dialog.ts';
import { mountBell } from '../notices/bell.ts';
import type { GroupPageOptions } from './ui.ts';

// The bell and the account menu at the top of a group's page, and the admin page.
export function wireHeader({ root, store, avatarUrl, accountLabel, onSignOut }: GroupPageOptions) {
  const button = root.querySelector<HTMLElement>('[data-group-account]');
  if (!button) return;
  if (avatarUrl) {
    const avatar = document.createElement('img');
    avatar.src = avatarUrl;
    avatar.alt = '';
    button.replaceChildren(avatar);
  }
  mountBell(button, store.oauthSession);
  wireAccountMenu(button, { accountLabel, onSignOut: () => { void confirmSignOut(accountLabel).then((ok) => { if (ok) onSignOut(); }); } });
}
