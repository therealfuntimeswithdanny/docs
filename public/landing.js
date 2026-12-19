// Site pages (the homepage and the /docs, /sheets and /forms pages).
// This is a separate file because the Content-Security-Policy only allows scripts from this origin.

// The homepage used to switch tools with tabs (/#docs, /#sheets, /#forms). Old links to
// those now go to the tool's own page.
const toolPages = { '#docs': '/docs', '#sheets': '/sheets', '#forms': '/forms' };
if (location.pathname === '/' && toolPages[location.hash]) location.replace(toolPages[location.hash]);

// The Tools menu is a native <details>. Close it on a click outside, on Escape,
// and when keyboard focus moves out of it.
const menus = [...document.querySelectorAll('.landing__tools')];

document.addEventListener('click', (event) => {
  for (const menu of menus) if (menu.open && !menu.contains(event.target)) menu.open = false;
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  for (const menu of menus) {
    if (!menu.open) continue;
    menu.open = false;
    if (menu.contains(document.activeElement)) menu.querySelector('summary')?.focus();
  }
});

for (const menu of menus) {
  menu.addEventListener('focusout', (event) => {
    if (menu.open && event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
  });
}
