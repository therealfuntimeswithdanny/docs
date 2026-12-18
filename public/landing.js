// Keeps the AT Docs / AT Sheets tabs in step with the URL (#docs, #sheets).
const docs = document.getElementById('tab-docs');
const sheets = document.getElementById('tab-sheets');

function fromHash() {
  const sheetsOn = location.hash === '#sheets';
  if (docs && sheets) (sheetsOn ? sheets : docs).checked = true;
}

for (const [input, hash] of [[docs, '#docs'], [sheets, '#sheets']]) {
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
