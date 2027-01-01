import { errorMessage, type DocsStore } from '../store.ts';
import type { ImageRecord } from './files.ts';
import { showAddress } from '../svg.ts';
import { readImage, saveImage } from './transfer.ts';

// One image at a time over the page, with the ones beside it in the list a
// press or an arrow key away.
export function viewImages(store: DocsStore, images: Array<{ title: string; image: ImageRecord | undefined }>, start: number) {
  const dialog = document.createElement('dialog');
  dialog.className = 'image-viewer';
  dialog.innerHTML = `
    <header class="image-viewer__bar">
      <h1 data-name id="image-viewer-name"></h1>
      <span data-count></span>
      <button type="button" data-save title="Download" aria-label="Download"><i class="fa-solid fa-download" aria-hidden="true"></i></button>
      <button type="button" data-close title="Close" aria-label="Close"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
    </header>
    <div class="image-viewer__stage" data-stage></div>
    <button type="button" class="image-viewer__step image-viewer__step--back" data-back title="Previous" aria-label="Previous image"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
    <button type="button" class="image-viewer__step image-viewer__step--on" data-on title="Next" aria-label="Next image"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>`;
  dialog.setAttribute('aria-labelledby', 'image-viewer-name');
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const stage = $('[data-stage]'), save = $<HTMLButtonElement>('[data-save]');
  const say = (text: string) => {
    const line = document.createElement('p');
    line.setAttribute('role', 'status');
    line.textContent = text;
    stage.replaceChildren(line);
  };
  let at = start;
  let address = '';
  const drop = () => { if (address.startsWith('blob:')) URL.revokeObjectURL(address); address = ''; };

  const show = async () => {
    const mine = at;
    const { title, image } = images[at];
    drop();
    $('[data-name]').textContent = title;
    $('[data-count]').textContent = images.length > 1 ? `${at + 1} of ${images.length}` : '';
    $<HTMLButtonElement>('[data-back]').hidden = at === 0;
    $<HTMLButtonElement>('[data-on]').hidden = at === images.length - 1;
    save.disabled = !image;
    if (!image) { say('This image is damaged and can\'t be opened.'); return; }
    say('Opening…');
    try {
      const next = await showAddress(await readImage(store, image));
      if (mine !== at || !dialog.open) { if (next.startsWith('blob:')) URL.revokeObjectURL(next); return; }
      address = next;
      const picture = new Image();
      picture.alt = title;
      picture.onload = () => { if (mine === at) stage.replaceChildren(picture); };
      picture.onerror = () => { if (mine === at) say('This browser can\'t show this kind of image. You can still download it.'); };
      picture.src = next;
    } catch (error) {
      if (mine === at) say(`It couldn't be opened: ${errorMessage(error)}`);
    }
  };
  const step = (by: number) => {
    if (!images[at + by]) return;
    at += by;
    void show();
    // The button pressed may have gone, at either end.
    if (!dialog.contains(document.activeElement) || (document.activeElement as HTMLElement).hidden) $('[data-close]').focus();
  };
  $('[data-back]').addEventListener('click', () => step(-1));
  $('[data-on]').addEventListener('click', () => step(1));
  $('[data-close]').addEventListener('click', () => dialog.close());
  save.addEventListener('click', () => {
    const { image } = images[at];
    if (!image) return;
    save.disabled = true;
    saveImage(store, image).catch((error) => say(`It couldn't be downloaded: ${errorMessage(error)}`)).finally(() => { save.disabled = false; });
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') step(-1);
    if (event.key === 'ArrowRight') step(1);
  });
  stage.addEventListener('click', (event) => { if (event.target === stage) dialog.close(); });
  dialog.addEventListener('close', () => { drop(); dialog.remove(); });
  document.body.append(dialog);
  dialog.showModal();
  $('[data-close]').focus();
  void show();
}
