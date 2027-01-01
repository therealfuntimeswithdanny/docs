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

  // Pages that are plain HTML already hold the menu beside the button:
  // <span class="menu-wrap"><button>…</button><ul class="account-menu">…</ul></span>.
  // Editors, built in script, get one made here.
  let wrap = button.parentElement?.classList.contains('menu-wrap') ? button.parentElement : undefined;
  let menu = wrap?.querySelector<HTMLElement>('.account-menu') ?? undefined;
  if (!wrap || !menu) {
    wrap = document.createElement('span');
    wrap.className = 'menu-wrap';
    menu = document.createElement('ul');
    menu.className = 'menu-wrap__menu account-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    menu.insertAdjacentHTML('beforeend', `
      <li class="account-menu__who" role="none" data-account-who hidden></li>
      <li role="none"><a role="menuitem" href="${SETTINGS_PATH}"><i class="fa-solid fa-gear" aria-hidden="true"></i> Settings</a></li>
      <li role="none"><a role="menuitem" href="/help" target="_blank" rel="noopener"><i class="fa-regular fa-circle-question" aria-hidden="true"></i> Help</a></li>
      <li role="none"><button type="button" role="menuitem" data-account-logout><i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i> Log out</button></li>`);
    button.replaceWith(wrap);
    wrap.append(button, menu);
  }
  const who = menu.querySelector<HTMLElement>('[data-account-who]');
  if (who && accountLabel) { who.textContent = accountLabel; who.hidden = false; }
  const box: HTMLElement = wrap;
  const panel: HTMLElement = menu;

  const items = () => [...panel.querySelectorAll<HTMLElement>('[role="menuitem"]')];

  const onDocumentClick = (event: MouseEvent) => {
    if (!box.contains(event.target as Node)) close();
  };
  function close(refocus = false) {
    if (panel.hidden) return;
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', onDocumentClick);
    if (refocus) button.focus();
  }
  const open = () => {
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', onDocumentClick);
    items()[0]?.focus();
  };

  button.addEventListener('click', () => (panel.hidden ? open() : close()));
  panel.querySelector('[data-account-logout]')!.addEventListener('click', () => {
    close();
    onSignOut();
  });
  box.addEventListener('keydown', (event) => {
    if (panel.hidden) return;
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
