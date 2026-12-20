// Applies the theme chosen in AT Drive's Settings before the stylesheet loads,
// so the page doesn't flash the wrong colors. With no choice saved, the
// system setting decides. A separate file: the Content-Security-Policy only
// allows scripts from this origin.
try {
  var theme = localStorage.getItem('docs:theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch (e) { /* no storage: follow the system */ }
