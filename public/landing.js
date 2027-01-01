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

// The help menu scrolls by itself. In a short window, start it where the page
// you're on can be seen.
const helpMenu = document.querySelector('.help__menu');
const helpPage = helpMenu?.querySelector('[aria-current]');
if (helpPage) {
  const below = helpPage.parentElement.getBoundingClientRect().bottom - helpMenu.getBoundingClientRect().bottom;
  if (below > 0) helpMenu.scrollTop = Math.min(below + 24, helpPage.offsetTop - helpMenu.offsetTop);
}

// A short silent video that explains itself. It plays while it's on screen,
// over and over. Someone who asked for less motion, or to save data, sees a
// still picture with a play button instead, and so does anyone whose browser
// won't start it. Nothing is loaded until it's to play.
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');
const darkScheme = matchMedia('(prefers-color-scheme: dark)');

for (const box of document.querySelectorAll('[data-video]')) {
  const video = document.createElement('video');
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'none';
  // The picture under it says what it shows, for anyone who can't see it.
  video.setAttribute('aria-hidden', 'true');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'landing__video-button';
  button.setAttribute('aria-label', 'Play video');
  const icon = document.createElement('i');
  icon.className = 'fa-solid fa-play';
  icon.setAttribute('aria-hidden', 'true');
  button.append(icon);

  // Whether it should play when it's on screen: until they say otherwise, that
  // follows their settings.
  let chosen;
  let onScreen = false;
  const wanted = () => chosen ?? !(lessMotion.matches || navigator.connection?.saveData);
  const source = () => (darkScheme.matches ? box.dataset.dark : box.dataset.light);

  // The button is only for starting it.
  const show = () => { button.hidden = wanted(); };
  const update = () => {
    show();
    if (!wanted() || !onScreen) { video.pause(); return; }
    if (video.getAttribute('src') !== source()) video.src = source();
    video.play().catch((error) => {
      // Pausing it before it got going isn't a refusal.
      if (error.name === 'AbortError') return;
      chosen = false;
      show();
    });
  };
  video.addEventListener('playing', () => { box.classList.add('has-played'); });
  button.addEventListener('click', () => { chosen = true; onScreen = true; update(); });
  lessMotion.addEventListener('change', update);
  darkScheme.addEventListener('change', () => {
    // The other video has yet to load, so the picture shows until it has.
    box.classList.remove('has-played');
    video.removeAttribute('src');
    video.load();
    update();
  });
  new IntersectionObserver((entries) => {
    onScreen = entries.at(-1).isIntersecting;
    update();
  }, { threshold: 0.35 }).observe(box);

  box.append(video, button);
  show();
}
