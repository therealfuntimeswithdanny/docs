// Keeps the AT Docs / AT Sheets / AT Forms tabs in step with the URL (#docs, #sheets, #forms).
const tabs = [
  [document.getElementById('tab-docs'), '#docs'],
  [document.getElementById('tab-sheets'), '#sheets'],
  [document.getElementById('tab-forms'), '#forms'],
];

function fromHash() {
  const match = tabs.find(([input, hash]) => input && location.hash === hash) ?? tabs[0];
  if (match[0]) match[0].checked = true;
}

for (const [input, hash] of tabs) {
  input?.addEventListener('change', () => {
    if (input.checked) history.replaceState(null, '', hash);
  });
}

addEventListener('hashchange', fromHash);
fromHash();

// "Features" links scroll to whichever features section is showing.
for (const link of document.querySelectorAll('[data-scroll="features"]')) {
  link.addEventListener('click', (event) => {
    const target = [...document.querySelectorAll('[data-features]')].find((el) => el.offsetParent !== null);
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: 'smooth' });
  });
}
