import { confirmDialog } from '../dialog.ts';
import { createTid, errorMessage, PermissionError, type DocsStore } from '../store.ts';
import { mountDesign } from './design.ts';
import { mountFill } from './fill.ts';
import { type BrandKit, KIT_PART_IDS, type KitPart, kitLook, kitRecord, lookKey, MAX_KIT_NAME } from './kits.ts';
import { DEFAULT_ACCENT, type FormLook } from './look.ts';
import { applyLook, showFooter, showHeader } from './lookView.ts';
import { DEFAULT_SETTINGS, itemsFrom } from './model.ts';
import { picturesOf } from './pictures.ts';
import { ownerSpelling } from './spelling.ts';

// Makes or edits a brand kit, over the whole window: the Design panel beside a
// sample form. Nothing is saved until Save. Opened from Settings and, to save a
// form's branding as a kit, from its Design panel.

const PART_NAMES: Record<KitPart, string> = {
  banner: 'Banner', background: 'Background color, pattern and image', shapes: 'Corners, cards and buttons', layout: 'Text size, title position and width',
};

const html = `
  <header class="kit-editor__bar">
    <label class="kit-editor__name"><span class="visually-hidden">Kit name</span><input type="text" class="form-field" data-kit-name maxlength="${MAX_KIT_NAME}" placeholder="Kit name" autocomplete="off"></label>
    <span class="kit-editor__status" data-kit-status role="status"></span>
    <button type="button" class="button" data-kit-cancel>Cancel</button>
    <button type="button" class="button button--primary" data-kit-save>Save kit</button>
  </header>
  <div class="kit-editor__body">
    <div class="kit-editor__form"><div class="form-preview__canvas" data-kit-canvas><div class="form-page" data-kit-form></div></div></div>
    <div class="kit-editor__side">
      <fieldset class="kit-editor__parts"><legend>This kit sets</legend>
        <p class="doc-side__hint">Always: brand, logo, main color and fonts. Anything you leave off stays as it is on each form.</p>
        ${KIT_PART_IDS.map((part) => `<label class="form-design__check"><input type="checkbox" data-kit-part="${part}"> ${PART_NAMES[part]}</label>`).join('')}
      </fieldset>
      <div class="form-design" data-kit-design></div>
    </div>
  </div>`;

const SAMPLE = itemsFrom([
  { id: 'name', type: 'short', title: 'Your name', required: true },
  { id: 'pick', type: 'choice', title: 'How did you hear about us?', options: ['A friend', 'Online', 'Somewhere else'] },
]);

export type KitEditorOptions = {
  store: DocsStore;
  // The kit to change, or the look to make a new one from.
  kit?: BrandKit;
  look?: FormLook;
  name?: string;
};

// Resolves with the kit once it's saved, or undefined if it's closed first.
export function openKitEditor({ store, kit, look: start, name = '' }: KitEditorOptions): Promise<BrandKit | undefined> {
  return new Promise((resolve) => {
    const pictures = picturesOf(store);
    const dialog = document.createElement('dialog');
    dialog.className = 'kit-editor';
    dialog.setAttribute('aria-label', kit ? 'Edit brand kit' : 'New brand kit');
    dialog.innerHTML = html;
    const $ = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
    const say = (text: string) => { $('[data-kit-status]').textContent = text; };
    const nameInput = $<HTMLInputElement>('[data-kit-name]');
    nameInput.value = kit?.name ?? name;

    // A new kit starts with only what every kit sets. The rest of the form's
    // look is kept here, for the parts that are ticked.
    let include: KitPart[] = kit?.include ?? [];
    let look: FormLook = kit?.look ?? start ?? {};
    let saved: BrandKit | undefined;
    const now = () => `${nameInput.value.trim()} ${include.join()} ${lookKey(kitLook(look, include))}`;
    const before = now();

    const show = () => {
      const seen = kitLook(look, include);
      // An empty look is the usual one, as on a form. Its color stands in for it,
      // since Settings has other colors than a form.
      const shown = Object.keys(seen).length ? seen : undefined;
      applyLook($('[data-kit-canvas]'), shown ?? { accent: DEFAULT_ACCENT }, pictures.url);
      showHeader($('[data-kit-form] .form-card--head'), shown, pictures.url);
      showFooter($('[data-fill-foot]'), shown);
    };
    mountFill($('[data-kit-form]'), {
      title: 'Sample form', description: 'This is how forms with this kit will look.', items: SAMPLE, settings: { ...DEFAULT_SETTINGS }, imageUrl: pictures.url,
      tryOut: 'This is only a sample.',
    });

    let uploading = 0;
    const close = () => dialog.close();
    const tryClose = async () => {
      if (now() !== before && !await confirmDialog('Your changes to this kit won\'t be kept.', { title: 'Close without saving?', confirmLabel: 'Discard changes', cancelLabel: 'Keep editing', danger: true })) return;
      close();
    };
    const design = mountDesign({
      panel: $('[data-kit-design]'),
      look: () => (Object.keys(look).length ? look : undefined),
      onChange: (next) => { look = next ?? {}; show(); },
      parts: () => include,
      upload: async (file) => {
        uploading += 1;
        const blob = await pictures.upload(file, say).finally(() => { uploading -= 1; });
        if (blob) say('');
        return blob;
      },
      imageUrl: pictures.url,
      onClose: () => void tryClose(),
    });
    dialog.querySelectorAll<HTMLInputElement>('[data-kit-part]').forEach((box) => {
      box.checked = include.includes(box.dataset.kitPart as KitPart);
      box.addEventListener('change', () => {
        include = KIT_PART_IDS.filter((part) => dialog.querySelector<HTMLInputElement>(`[data-kit-part="${part}"]`)!.checked);
        design.sync();
        show();
      });
    });

    $('[data-kit-cancel]').addEventListener('click', () => void tryClose());
    dialog.addEventListener('cancel', (event) => { if (event.target === dialog) { event.preventDefault(); void tryClose(); } });
    $('[data-kit-save]').addEventListener('click', async (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      if (uploading) { say('Wait for the image to finish uploading.'); return; }
      if (!nameInput.value.trim()) { say('Give the kit a name.'); nameInput.focus(); return; }
      button.disabled = true;
      say('Saving…');
      const at = new Date().toISOString();
      const next: BrandKit = { rkey: kit?.rkey ?? createTid(), name: nameInput.value.trim(), include, look: kitLook(look, include), createdAt: kit?.createdAt || at };
      try {
        await store.putBrandKit(next.rkey, kitRecord(next, at));
        saved = next;
        close();
      } catch (error) {
        say(error instanceof PermissionError ? 'Brand kits need a new permission. Sign out, then sign in again and approve it.' : `Not saved: ${errorMessage(error)}`);
      } finally { button.disabled = false; }
    });
    dialog.addEventListener('close', (event) => {
      // The font search is a dialog inside this one.
      if (event.target !== dialog) return;
      dialog.remove();
      resolve(saved);
    });
    document.body.append(dialog);
    design.sync();
    show();
    ownerSpelling(store).watch($('[data-kit-design]'));
    dialog.showModal();
    nameInput.focus();
  });
}
