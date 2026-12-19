import { SETTINGS_PATH } from './routes.ts';

// The account menu behind a page's avatar: Settings and Log out. It uses the
// same dropdown styles as the New and Import menus on the home page. Each page
// passes its own sign-out, so saving first and asking first stay where they were.

type AccountMenuOptions = {
  accountLabel?: string;
  onSignOut: () => void;
};

export function wireAccountMenu(button: HTMLElement, { accountLabel, onSignOut }: AccountMenuOptions) {
  button.title = accountLabel ? `Signed in as ${accountLabel}` : 'Account';
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');

  const wrap = document.createElement('span');
  wrap.className = 'menu-wrap';
  const menu = document.createElement('ul');
  menu.className = 'menu-wrap__menu account-menu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  if (accountLabel) {
    const who = document.createElement('li');
    who.className = 'account-menu__who';
    who.setAttribute('role', 'none');
    who.textContent = accountLabel;
    menu.append(who);
  }
  menu.insertAdjacentHTML('beforeend', `
    <li role="none"><a role="menuitem" href="${SETTINGS_PATH}"><i class="fa-solid fa-gear" aria-hidden="true"></i> Settings</a></li>
    <li role="none"><button type="button" role="menuitem" data-account-logout><i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i> Log out</button></li>`);

  button.replaceWith(wrap);
  wrap.append(button, menu);

  const items = () => [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];

  const onDocumentClick = (event: MouseEvent) => {
    if (!wrap.contains(event.target as Node)) close();
  };
  function close(refocus = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', onDocumentClick);
    if (refocus) button.focus();
  }
  const open = () => {
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', onDocumentClick);
    items()[0]?.focus();
  };

  button.addEventListener('click', () => (menu.hidden ? open() : close()));
  menu.querySelector('[data-account-logout]')!.addEventListener('click', () => {
    close();
    onSignOut();
  });
  wrap.addEventListener('keydown', (event) => {
    if (menu.hidden) return;
    if (event.key === 'Escape') { close(true); return; }
    if (event.key === 'Tab') { close(); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const list = items();
      const at = Math.max(list.indexOf(document.activeElement as HTMLElement), 0);
      list[(at + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
    }
  });
}
