// Fonts and images loaded (or a few seconds passed), so the screenshot is complete.
export async function whenReady(root: HTMLElement) {
  const images = [...root.querySelectorAll('img')].map((img) => new Promise<void>((resolve) => {
    if (img.complete && img.naturalWidth) { resolve(); return; }
    img.addEventListener('load', () => resolve(), { once: true });
    img.addEventListener('error', () => resolve(), { once: true });
  }));
  await Promise.race([
    Promise.all([document.fonts.ready, ...images]),
    new Promise((resolve) => window.setTimeout(resolve, 6000)),
  ]);
}
