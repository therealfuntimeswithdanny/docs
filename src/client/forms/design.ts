import { FONTS, fontStack } from '../../shared/fonts.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { createFontSearch } from '../sheets/fontPicker.ts';
import {
  ACCENTS, BACKGROUNDS, type Brand, BRAND_MAX, type BrandLink, COVER_ARTS, type Cover, type CoverArt, cleanEmoji, DEFAULT_ACCENT, dominantColors, type FormLook, type Logo, lookFonts, lookFrom, paletteOf, pictureIn, PICTURES, THEMES, themeOf, typedLink, withTheme,
} from './look.ts';
import { blobCid, blobMime } from './blobRef.ts';
import { setText } from './fields.ts';
import { applyKit, type BrandKit, kitChanges, type KitPart } from './kits.ts';
import { applyLook, artElement, type ImageUrl, logoUrl, setArtColors } from './lookView.ts';

// The Design panel of the form editor: branding, themes, banner, logo, colors,
// fonts and shapes. It changes the look as things are picked; the editor shows
// and saves it. The panel is built the first time it opens (its previews load
// fonts), and `sync` brings it in step with the look. The brand kit editor
// (kitEditor.ts) uses it too, without the themes and the list of kits.

export type DesignOptions = {
  panel: HTMLElement;
  look: () => FormLook | undefined;
  // `kit` is the key of the brand kit the form was given last.
  onChange: (look: FormLook | undefined, kit: string | undefined) => void;
  // For a form: the owner's brand kits, and the one it was given.
  kits?: {
    current: () => string | undefined;
    list: () => Promise<BrandKit[]>;
    // Makes a kit from the form's look. Undefined if it was called off.
    create: () => Promise<BrandKit | undefined>;
  };
  // For a kit: the parts it sets. The rest of the panel is hidden.
  parts?: () => readonly KitPart[];
  // Uploads a picture and gives its blob ref, or undefined if that failed
  // (the editor says why).
  upload: (file: File) => Promise<unknown>;
  imageUrl: ImageUrl;
  onClose: () => void;
};

const EMOJI = ['📝', '📋', '🎉', '📅', '☕', '🎓', '💼', '❤️', '🌱', '🏆', '🐾', '🎵'];
// Google Fonts that work well in a form. Any other is a search away.
const PICKED_FONTS: Array<[string, string[]]> = [
  ['Clean', ['Inter', 'DM Sans', 'Work Sans', 'Poppins', 'Montserrat', 'Outfit', 'Lexend', 'Atkinson Hyperlegible']],
  ['Classic', ['Lora', 'Merriweather', 'Playfair Display', 'Source Serif 4', 'EB Garamond', 'Libre Baskerville', 'Roboto Slab']],
  ['Friendly', ['Nunito', 'Quicksand', 'Fredoka', 'Baloo 2', 'Comfortaa']],
  ['Striking', ['Space Grotesk', 'Bricolage Grotesque', 'Archivo Black', 'Oswald', 'Bebas Neue']],
  ['Handwriting and code', ['Caveat', 'Pacifico', 'JetBrains Mono', 'IBM Plex Mono']],
];
const MORE_FONTS = '…more';
const ART_NAMES: Record<CoverArt, string> = { glow: 'Glow', waves: 'Waves', hills: 'Hills', bubbles: 'Bubbles', blocks: 'Blocks', confetti: 'Confetti' };

// One-of-several choices. The first is the usual look, stored as nothing.
type Choice = { field: keyof FormLook | 'cover.height' | 'cover.focus' | 'logo.size' | 'logo.side' | 'logo.place' | 'backdrop.fit'; label: string; options: Array<[string, string]> };
const CHOICES = {
  mode: { field: 'mode', label: 'Light and dark', options: [['', 'Follow each person'], ['light', 'Light'], ['dark', 'Dark']] },
  pattern: { field: 'pattern', label: 'Pattern', options: [['', 'None'], ['dots', 'Dots'], ['grid', 'Grid'], ['lines', 'Lines'], ['diagonal', 'Diagonal'], ['checks', 'Checks']] },
  height: { field: 'cover.height', label: 'Height', options: [['short', 'Short'], ['', 'Medium'], ['tall', 'Tall']] },
  focus: { field: 'cover.focus', label: 'Keep in view', options: [['top', 'Top'], ['', 'Center'], ['bottom', 'Bottom']] },
  logoSize: { field: 'logo.size', label: 'Size', options: [['small', 'Small'], ['', 'Medium'], ['large', 'Large']] },
  logoSide: { field: 'logo.side', label: 'Position', options: [['', 'With the title'], ['left', 'Left'], ['center', 'Center'], ['right', 'Right']] },
  logoPlace: { field: 'logo.place', label: 'Show it', options: [['', 'In the brand header'], ['title', 'Above the title']] },
  fit: { field: 'backdrop.fit', label: 'Fit', options: [['', 'Fill the page'], ['tile', 'Repeat']] },
  textSize: { field: 'textSize', label: 'Text size', options: [['small', 'Small'], ['', 'Medium'], ['large', 'Large']] },
  align: { field: 'align', label: 'Title', options: [['', 'Left'], ['center', 'Centered']] },
  corners: { field: 'corners', label: 'Corners', options: [['square', 'Square'], ['', 'Soft'], ['round', 'Round']] },
  cards: { field: 'cards', label: 'Questions', options: [['', 'Outlined'], ['shadow', 'Raised'], ['plain', 'No cards']] },
  buttons: { field: 'buttons', label: 'Buttons', options: [['', 'Pill'], ['rounded', 'Rounded'], ['square', 'Square']] },
  width: { field: 'width', label: 'Width', options: [['narrow', 'Narrow'], ['', 'Medium'], ['wide', 'Wide']] },
  strip: { field: 'strip', label: 'Color strip', options: [['', 'Show'], ['none', 'Hide']] },
} satisfies Record<string, Choice>;

const choice = ({ field, label, options }: Choice) => `
  <fieldset class="form-choice"><legend>${label}</legend><div class="form-choice__options">${options.map(([value, name]) =>
    `<label><input type="radio" name="design-${field}" data-choice="${field}" value="${value}"><span>${name}</span></label>`).join('')}</div></fieldset>`;
const swatches = (field: 'accent' | 'background', colors: Array<[string, string]>, before = '') => `
  <div class="form-swatches" data-swatches="${field}">${before}${colors.map(([name, color]) =>
    `<button type="button" class="form-swatch" data-color="${color}" style="--swatch:${color}" title="${name}" aria-label="${name}" aria-pressed="false"></button>`).join('')}
    <label class="form-swatch form-swatch--custom" title="Any color"><input type="color" data-custom="${field}" aria-label="Any color"><i class="fa-solid fa-eye-dropper" aria-hidden="true"></i></label>
  </div>`;
const fontSelect = (field: 'headingFont' | 'bodyFont', label: string) => `
  <label class="form-design__field"><span>${label}</span><select data-font="${field}"></select></label>`;

const panelHtml = (uid: string) => `
  <div class="doc-side__header"><h2 id="${uid}-title">Design</h2><span>
    <button type="button" class="doc-bar__icon" data-design-undo title="Undo design change" aria-label="Undo design change" disabled><i class="fa-solid fa-rotate-left" aria-hidden="true"></i></button>
    <button type="button" class="doc-bar__icon" data-design-close title="Close" aria-label="Close design"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
  </span></div>
  <section data-kits-section hidden><h3>Brand kit</h3>
    <div class="form-kits" data-kits></div>
    <p class="doc-side__hint" data-kits-note role="status"></p>
    <div class="form-design__row">
      <button type="button" class="button" data-kit-create><i class="fa-solid fa-plus" aria-hidden="true"></i> Save as brand kit</button>
      <a href="/app/settings#settings-kits" target="_blank" rel="noopener">Manage kits</a>
    </div>
  </section>
  <section data-themes-section><h3>Theme</h3><div class="form-themes" data-themes></div></section>
  <section><h3>Brand</h3>
    <label class="form-design__field"><span>Name</span><input type="text" data-brand="name" maxlength="${BRAND_MAX.name}" placeholder="Your organization" autocomplete="off"></label>
    <label class="form-design__field"><span>Tagline</span><input type="text" data-brand="tagline" maxlength="${BRAND_MAX.tagline}" autocomplete="off"></label>
    <label class="form-design__field"><span>Website</span><input type="text" inputmode="url" data-brand-url placeholder="example.com" autocomplete="off" spellcheck="false"></label>
    <p class="doc-side__hint" data-brand-url-note hidden>That isn't a web address or email yet, so it isn't used.</p>
    <label class="form-design__field"><span>Footer text</span><textarea data-brand="footer" rows="2" maxlength="${BRAND_MAX.footer}" placeholder="Contact details, or a note about privacy"></textarea></label>
    <div class="form-design__links" data-brand-links role="group" aria-label="Footer links"></div>
    <div class="form-design__row"><button type="button" class="button" data-brand-link-add><i class="fa-solid fa-plus" aria-hidden="true"></i> Add footer link</button></div>
  </section>
  <section data-part="banner"><h3>Banner</h3>
    <div class="form-arts" data-arts></div>
    <div class="form-design__row">
      <button type="button" class="button" data-cover-pick><i class="fa-solid fa-upload" aria-hidden="true"></i> <span>Upload image</span></button>
      <button type="button" class="form-link-button" data-cover-remove>Remove banner</button>
    </div>
    <div data-cover-options>
      <label class="form-design__field" data-cover-image><span>Alt text</span><input type="text" data-cover-alt maxlength="2000" placeholder="Describe the image"></label>
      ${choice(CHOICES.height)}
      <div data-cover-image>${choice(CHOICES.focus)}</div>
    </div>
  </section>
  <section><h3>Logo</h3>
    <div class="form-emoji" data-emoji>${EMOJI.map((emoji) => `<button type="button" data-emoji-pick="${emoji}" aria-label="${emoji}" aria-pressed="false">${emoji}</button>`).join('')}<input type="text" data-emoji-input placeholder="Any" aria-label="Any emoji" autocomplete="off" spellcheck="false"></div>
    <div class="form-design__row">
      <button type="button" class="button" data-logo-pick><i class="fa-solid fa-upload" aria-hidden="true"></i> <span>Upload logo</span></button>
      <button type="button" class="form-link-button" data-logo-remove>Remove logo</button>
    </div>
    <label class="form-design__field" data-logo-image><span>Alt text</span><input type="text" data-logo-alt maxlength="2000" placeholder="Describe the logo"></label>
    <div data-logo-options>
      ${choice(CHOICES.logoSize)}
      ${choice(CHOICES.logoSide)}
      <div data-logo-place>${choice(CHOICES.logoPlace)}</div>
      <div class="form-design__row" data-logo-image>
        <button type="button" class="button" data-dark-pick><i class="fa-solid fa-upload" aria-hidden="true"></i> <span>Logo for dark mode</span></button>
        <button type="button" class="form-link-button" data-dark-remove>Remove it</button>
      </div>
      <label class="form-design__check"><input type="checkbox" data-logo-watermark> Show it faintly behind the form</label>
    </div>
  </section>
  <section><h3>Colors</h3>
    <p class="form-design__label">Main color</p>
    ${swatches('accent', ACCENTS)}
    <div data-suggested hidden><p class="form-design__label">From your banner</p><div class="form-swatches" data-swatches="accent" data-suggested-list></div></div>
    <p class="doc-side__hint" data-accent-note hidden>This color is hard to read on the form's cards, so text and buttons use a stronger shade of it.</p>
    <div class="form-design__part" data-part="background">
    <p class="form-design__label">Background</p>
    ${swatches('background', BACKGROUNDS, '<button type="button" class="form-swatch form-swatch--auto" data-color="" title="Match the main color" aria-label="Match the main color" aria-pressed="false"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i></button>')}
    ${choice(CHOICES.pattern)}
    <div class="form-design__row">
      <button type="button" class="button" data-backdrop-pick><i class="fa-solid fa-upload" aria-hidden="true"></i> <span>Background image</span></button>
      <button type="button" class="form-link-button" data-backdrop-remove>Remove image</button>
    </div>
    <div data-backdrop-options>${choice(CHOICES.fit)}<p class="doc-side__hint">It covers the pattern. Text outside the cards gets a plain backing, so it can still be read.</p></div>
    ${choice(CHOICES.mode)}
    </div>
  </section>
  <section><h3>Text</h3>
    ${fontSelect('headingFont', 'Titles')}
    ${fontSelect('bodyFont', 'Questions and answers')}
    <div class="form-design__part" data-part="layout">
    ${choice(CHOICES.textSize)}
    ${choice(CHOICES.align)}
    ${choice(CHOICES.width)}
    </div>
  </section>
  <section data-part="shapes"><h3>Shape</h3>
    ${choice(CHOICES.corners)}
    ${choice(CHOICES.cards)}
    ${choice(CHOICES.buttons)}
    ${choice(CHOICES.strip)}
  </section>
  <section class="form-design__end">
    <button type="button" class="button" data-design-reset><i class="fa-solid fa-eraser" aria-hidden="true"></i> Reset design</button>
    <p class="doc-side__hint">Fonts load from Google Fonts, here and for the people who answer. <span data-form-only>The submit button's text, a progress bar and more are in the Settings tab.</span></p>
  </section>
  <input type="file" accept="image/*" data-design-file hidden>
  <dialog class="doc-dialog sheet-functions sheet-fonts" data-fonts-dialog aria-labelledby="${uid}-fonts">
    <div class="doc-dialog__card">
      <h1 id="${uid}-fonts">Google Fonts</h1>
      <input type="search" class="sheet-functions__search" data-fonts-search placeholder="Search fonts" aria-label="Search fonts" autocomplete="off">
      <p class="doc-side__hint" data-fonts-status role="status"></p>
      <ul class="sheet-functions__list" data-fonts-list></ul>
      <p class="doc-side__hint">Previews and the fonts you use load from Google Fonts.</p>
      <div class="doc-dialog__actions"><button type="button" class="button" data-fonts-close>Close</button></div>
    </div>
  </dialog>`;

let mounts = 0;
type Slot = 'cover' | 'logo' | 'dark' | 'backdrop';

// The colors that stand out in a picture. None if it can't be read.
async function colorsIn(url: string): Promise<string[]> {
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(image, 0, 0, 64, 64);
    return dominantColors(context.getImageData(0, 0, 64, 64).data);
  } catch { return []; }
}

export function mountDesign({ panel, look, onChange, kits, parts, upload, imageUrl, onClose }: DesignOptions) {
  // Two panels can be on one page (a form's, and a kit being made from it), so
  // each has its own names for its radio buttons.
  const uid = `form-design-${mounts += 1}`;
  panel.innerHTML = panelHtml(uid);
  panel.querySelectorAll<HTMLInputElement>('input[type="radio"]').forEach((radio) => { radio.name = `${uid}-${radio.name}`; });
  panel.setAttribute('aria-labelledby', `${uid}-title`);
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => panel.querySelector<T>(selector)!;
  const all = <T extends HTMLElement = HTMLElement>(selector: string) => [...panel.querySelectorAll<T>(selector)];
  const fontDialog = $<HTMLDialogElement>('[data-fonts-dialog]');

  // --- Changing the look, and undoing it ---
  type State = { look: FormLook | undefined; kit: string | undefined };
  const undone: State[] = [];
  const currentKit = () => kits?.current();
  const undoButton = $<HTMLButtonElement>('[data-design-undo]');
  let lastChange = { what: '', at: 0 };
  const change = (next: FormLook | undefined, what = '', kit = currentKit()) => {
    const clean = lookFrom(next);
    if (JSON.stringify(clean) === JSON.stringify(look()) && (kit || undefined) === currentKit()) { sync(); return; }
    // Dragging through colors, or typing, counts as one change.
    const now = Date.now();
    if (!what || what !== lastChange.what || now - lastChange.at > 1500) undone.push({ look: look(), kit: currentKit() });
    if (undone.length > 50) undone.shift();
    lastChange = { what, at: now };
    onChange(clean, kit || undefined);
    sync();
  };
  const patch = (fields: Partial<FormLook>, what?: string) => change({ ...look(), ...fields }, what);
  const patchCover = (fields: Partial<Cover>, what?: string) => patch({ cover: { ...look()?.cover, ...fields } }, what);
  // A PDS deletes a picture once nothing saved uses it, and refuses to save
  // anything that names one it doesn't have. So a picture that comes back is
  // uploaded again first. Undefined if that failed (the editor says why).
  const withPictures = async (next: FormLook | undefined): Promise<{ look: FormLook | undefined } | undefined> => {
    const kept = new Set(PICTURES.map((slot) => blobCid(pictureIn(look(), slot))));
    const back: Record<string, unknown> = { ...next };
    for (const slot of PICTURES) {
      const [part, field] = slot;
      const image = pictureIn(next, slot);
      if (!image || kept.has(blobCid(image))) continue;
      const url = await imageUrl(image);
      const bytes = url ? await fetch(url).then((response) => response.blob()).catch(() => undefined) : undefined;
      const again = bytes && await upload(new File([bytes], 'image', { type: blobMime(image) || bytes.type }));
      if (!again) return undefined;
      back[part] = { ...back[part] as object, [field]: again };
    }
    return { look: lookFrom(back) };
  };
  let undoing = false;
  undoButton.addEventListener('click', async () => {
    if (!undone.length || undoing) return;
    undoing = true;
    undoButton.disabled = true;
    const before = look();
    const last = undone[undone.length - 1];
    const back = await withPictures(last.look).catch(() => undefined);
    undoing = false;
    // Left as it is if something else was picked meanwhile.
    if (back && look() === before) {
      undone.pop();
      lastChange = { what: '', at: 0 };
      onChange(back.look, last.kit);
    }
    sync();
  });
  $('[data-design-reset]').addEventListener('click', () => change(undefined, '', ''));
  $('[data-design-close]').addEventListener('click', onClose);
  panel.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !fontDialog.open) { event.preventDefault(); onClose(); } });

  // --- Brand kits ---
  $('[data-kits-section]').hidden = !kits;
  $('[data-themes-section]').hidden = !kits;
  $('[data-form-only]').hidden = !kits;
  let saved: BrandKit[] = [];
  const showKits = () => {
    $('[data-kits]').replaceChildren(...saved.map((kit) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'form-kit';
      button.dataset.kit = kit.rkey;
      button.append(kitMark(kit, imageUrl));
      const name = document.createElement('span');
      name.textContent = kit.name;
      button.append(name);
      button.addEventListener('click', () => change(applyKit(look(), kit), '', kit.rkey));
      return button;
    }));
  };
  // Read again each time the panel opens, since kits are also edited in Settings.
  const loadKits = async () => {
    if (!kits) return;
    try {
      saved = await kits.list();
      showKits();
      $('[data-kits-note]').textContent = '';
      sync();
    } catch (error) {
      $('[data-kits-note]').textContent = `Your brand kits didn't load: ${error instanceof Error ? error.message : String(error)}`;
    }
  };
  $('[data-kit-create]').addEventListener('click', async () => {
    const kit = await kits?.create();
    if (!kit) return;
    saved = [...saved, kit];
    showKits();
    change(applyKit(look(), kit), '', kit.rkey);
  });
  const syncKits = () => {
    const current = saved.find((kit) => kit.rkey === currentKit());
    all<HTMLElement>('[data-kit]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.kit === current?.rkey)));
    if (!kits) return;
    $('[data-kits-note]').textContent = current && kitChanges(look(), current) ? `This form has changed since “${current.name}” was applied, or the kit has. Press it to apply it again.`
      : saved.length ? '' : 'Save this form\'s name, logo, colors and fonts as a kit to use them on other forms.';
  };

  // --- Brand ---
  const patchBrand = (fields: Partial<Brand>, what: string) => patch({ brand: { ...look()?.brand, ...fields } }, what);
  all<HTMLInputElement>('[data-brand]').forEach((input) => input.addEventListener('input', () => patchBrand({ [input.dataset.brand!]: input.value }, `brand-${input.dataset.brand}`)));
  const website = $<HTMLInputElement>('[data-brand-url]');
  const noteWebsite = () => { $('[data-brand-url-note]').hidden = !website.value.trim() || Boolean(typedLink(website.value)); };
  website.addEventListener('input', () => { patchBrand({ url: typedLink(website.value) }, 'brand-url'); noteWebsite(); });
  // What's typed for each link. Only the ones that make sense are in the look,
  // so a half-typed one stays here until it does.
  let drafts: Array<{ label: string; url: string }> = [];
  const typedLinks = (): BrandLink[] => drafts.flatMap(({ label, url }) => { const link = typedLink(url); return link ? [{ ...(label.trim() ? { label } : {}), url: link }] : []; });
  const saveLinks = () => patchBrand({ links: typedLinks() }, 'brand-links');
  const shownLink = (url: string) => url.replace(/^mailto:/, '');
  const renderLinks = () => {
    $('[data-brand-links]').replaceChildren(...drafts.map((draft, index) => {
      const row = document.createElement('div');
      row.className = 'form-design__link';
      row.innerHTML = `<input type="text" data-link-label maxlength="${BRAND_MAX.label}" placeholder="Label" aria-label="Label of link ${index + 1}" autocomplete="off">
        <input type="text" inputmode="url" data-link-url placeholder="Address or email" aria-label="Address of link ${index + 1}" autocomplete="off" spellcheck="false">
        <button type="button" class="form-icon-button" title="Remove link" aria-label="Remove link ${index + 1}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`;
      const [label, url] = [...row.querySelectorAll('input')];
      label.value = draft.label;
      url.value = draft.url;
      const check = () => url.setAttribute('aria-invalid', String(Boolean(url.value.trim()) && !typedLink(url.value)));
      check();
      label.addEventListener('input', () => { draft.label = label.value; saveLinks(); });
      url.addEventListener('input', () => { draft.url = url.value; check(); saveLinks(); });
      row.querySelector('button')!.addEventListener('click', () => { drafts.splice(index, 1); renderLinks(); saveLinks(); $('[data-brand-link-add]').focus(); });
      return row;
    }));
    $<HTMLButtonElement>('[data-brand-link-add]').hidden = drafts.length >= BRAND_MAX.links;
  };
  $('[data-brand-link-add]').addEventListener('click', () => {
    drafts.push({ label: '', url: '' });
    renderLinks();
    $('[data-brand-links]').lastElementChild!.querySelector('input')!.focus();
  });
  // `theirs`: someone else changed the look, so what's being typed may have
  // changed as well. The look has it without the space someone just typed.
  const syncBrand = (theirs: boolean) => {
    const brand = look()?.brand;
    for (const input of all<HTMLInputElement>('[data-brand]')) {
      const value = brand?.[input.dataset.brand as 'name'] ?? '';
      if (input !== document.activeElement || (theirs && input.value.trim() !== value.trim())) setText(input, value);
    }
    if (website !== document.activeElement && (typedLink(website.value) ?? '') !== (brand?.url ?? '')) website.value = shownLink(brand?.url ?? '');
    noteWebsite();
    // Undo, or a kit, changed them: what was typed gives way.
    const clean = lookFrom({ brand: { links: typedLinks() } })?.brand?.links ?? [];
    if (JSON.stringify(clean) !== JSON.stringify(brand?.links ?? [])) {
      drafts = (brand?.links ?? []).map(({ label, url }) => ({ label: label ?? '', url: shownLink(url) }));
      renderLinks();
    }
  };

  // --- Themes ---
  for (const theme of THEMES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'form-theme';
    button.dataset.theme = theme.id;
    button.innerHTML = `<span class="form-theme__page" aria-hidden="true"><span class="form-theme__card">Aa<i></i></span></span><span class="form-theme__name">${esc(theme.name)}</span>`;
    // An empty look is the usual one, which these few colors stand in for.
    applyLook(button.querySelector<HTMLElement>('.form-theme__page')!, Object.keys(theme.look).length ? theme.look : { accent: DEFAULT_ACCENT });
    button.addEventListener('click', () => change(withTheme(look(), theme)));
    $('[data-themes]').append(button);
  }

  // --- Banner and logo ---
  for (const art of COVER_ARTS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.art = art;
    button.title = ART_NAMES[art];
    button.setAttribute('aria-label', `${ART_NAMES[art]} banner`);
    button.append(artElement(art));
    button.addEventListener('click', () => patch({ cover: { art, height: look()?.cover?.height } }));
    $('[data-arts]').append(button);
  }
  const file = $<HTMLInputElement>('[data-design-file]');
  const slots: Record<Slot, { get: () => unknown; set: (image: unknown) => void }> = {
    // A new picture has new alt text.
    cover: { get: () => look()?.cover, set: (image) => patchCover({ art: undefined, image, alt: undefined }) },
    logo: { get: () => look()?.logo, set: (image) => patch({ logo: { ...look()?.logo, emoji: undefined, image, alt: undefined, dark: undefined } }) },
    dark: { get: () => look()?.logo, set: (image) => patch({ logo: { ...look()?.logo, dark: image } }) },
    backdrop: { get: () => look()?.backdrop, set: (image) => patch({ backdrop: { ...look()?.backdrop, image } }) },
  };
  let picking: Slot = 'cover';
  // Which upload is the latest: an earlier one that finishes late is dropped,
  // and so is one whose banner or logo was changed while it uploaded.
  const uploads: Record<Slot, number> = { cover: 0, logo: 0, dark: 0, backdrop: 0 };
  const busy = (which: Slot, on: boolean) => {
    const button = $<HTMLButtonElement>(`[data-${which}-pick]`);
    button.disabled = on;
    button.querySelector('i')!.className = on ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-upload';
  };
  for (const which of Object.keys(slots) as Slot[]) $(`[data-${which}-pick]`).addEventListener('click', () => { picking = which; file.click(); });
  file.addEventListener('change', async () => {
    const chosen = file.files?.[0];
    const which = picking;
    file.value = '';
    if (!chosen) return;
    const turn = ++uploads[which];
    const before = JSON.stringify(slots[which].get());
    busy(which, true);
    const image = await upload(chosen);
    if (turn !== uploads[which]) return;
    busy(which, false);
    if (image && JSON.stringify(slots[which].get()) === before) slots[which].set(image);
  });
  $('[data-cover-remove]').addEventListener('click', () => patch({ cover: undefined }));
  $('[data-logo-remove]').addEventListener('click', () => patch({ logo: undefined }));
  $('[data-dark-remove]').addEventListener('click', () => patch({ logo: { ...look()?.logo, dark: undefined } }));
  $('[data-backdrop-remove]').addEventListener('click', () => patch({ backdrop: undefined }));
  $<HTMLInputElement>('[data-logo-watermark]').addEventListener('change', (event) => patch({ logo: { ...look()?.logo, watermark: (event.target as HTMLInputElement).checked || undefined } }));
  const setEmoji = (emoji: string | undefined) => patch({ logo: { ...look()?.logo, image: undefined, emoji } });
  $<HTMLInputElement>('[data-cover-alt]').addEventListener('input', (event) => patchCover({ alt: (event.target as HTMLInputElement).value }, 'cover-alt'));
  $<HTMLInputElement>('[data-logo-alt]').addEventListener('input', (event) => patch({ logo: { ...look()?.logo, alt: (event.target as HTMLInputElement).value } as Logo }, 'logo-alt'));
  all<HTMLButtonElement>('[data-emoji-pick]').forEach((button) => button.addEventListener('click', () => setEmoji(button.dataset.emojiPick)));
  const emojiInput = $<HTMLInputElement>('[data-emoji-input]');
  emojiInput.addEventListener('input', () => {
    const emoji = cleanEmoji(emojiInput.value);
    if (emoji) setEmoji(emoji); else if (!emojiInput.value && look()?.logo?.emoji) patch({ logo: undefined });
  });

  // --- Colors ---
  const pickColor = (field: 'accent' | 'background', color: string | undefined, what?: string) =>
    patch({ [field]: color && !(field === 'accent' && color === DEFAULT_ACCENT) ? color : undefined }, what);
  panel.addEventListener('click', (event) => {
    const swatch = (event.target as HTMLElement).closest<HTMLElement>('[data-color]');
    if (swatch) pickColor(swatch.closest<HTMLElement>('[data-swatches]')!.dataset.swatches as 'accent', swatch.dataset.color);
  });
  all<HTMLInputElement>('[data-custom]').forEach((input) => input.addEventListener('input', () => {
    pickColor(input.dataset.custom as 'accent', input.value, input.dataset.custom);
  }));
  // The banner's colors, read once for each picture.
  let suggestedFor = '';
  const suggest = async (image: unknown) => {
    const key = image ? JSON.stringify(image) : '';
    if (key === suggestedFor) return;
    suggestedFor = key;
    $('[data-suggested]').hidden = true;
    const url = image ? await imageUrl(image) : undefined;
    const colors = url ? await colorsIn(url) : [];
    if (key !== suggestedFor || !colors.length) return;
    $('[data-suggested-list]').innerHTML = colors.map((color) =>
      `<button type="button" class="form-swatch" data-color="${color}" style="--swatch:${color}" title="${color}" aria-label="Color ${color}" aria-pressed="false"></button>`).join('');
    $('[data-suggested]').hidden = false;
    syncSwatches();
  };

  // --- Fonts ---
  const fontSearch = createFontSearch(fontDialog);
  $('[data-fonts-close]').addEventListener('click', () => fontDialog.close());
  const listed = new Set([...FONTS, ...PICKED_FONTS.flatMap(([, fonts]) => fonts)]);
  const options = (fonts: string[]) => fonts.map((font) => `<option value="${esc(font)}">${esc(font)}</option>`).join('');
  all<HTMLSelectElement>('[data-font]').forEach((select) => {
    select.addEventListener('change', () => {
      const field = select.dataset.font as 'headingFont';
      if (select.value !== MORE_FONTS) { patch({ [field]: select.value || undefined }); return; }
      // Back to the current font, in case the search is closed.
      sync();
      fontSearch.open((font) => patch({ [field]: font }));
    });
  });
  const syncFonts = () => {
    const extra = lookFonts(look()).filter((font) => !listed.has(font));
    for (const select of all<HTMLSelectElement>('[data-font]')) {
      const current = look()?.[select.dataset.font as 'headingFont'] ?? '';
      const key = extra.join('|');
      if (select.dataset.extra !== key) {
        select.dataset.extra = key;
        select.innerHTML = `<option value="">Standard</option>${extra.length ? `<optgroup label="In this form">${options(extra)}</optgroup>` : ''}${
          PICKED_FONTS.map(([name, fonts]) => `<optgroup label="${name}">${options(fonts)}</optgroup>`).join('')
        }<optgroup label="On most devices">${options(FONTS)}</optgroup><option value="${MORE_FONTS}">Search Google Fonts…</option>`;
      }
      select.value = current;
      select.style.fontFamily = current ? fontStack(current) : '';
    }
  };

  // --- Choices ---
  all<HTMLInputElement>('[data-choice]').forEach((radio) => radio.addEventListener('change', () => {
    const field = radio.dataset.choice!, value = radio.value || undefined;
    const [part, inner] = field.split('.') as ['cover', string | undefined];
    patch((inner ? { [part]: { ...look()?.[part], [inner]: value } } : { [part]: value }) as Partial<FormLook>);
  }));

  const syncSwatches = () => {
    const now = { accent: look()?.accent ?? DEFAULT_ACCENT, background: look()?.background ?? '' };
    for (const group of all('[data-swatches]')) {
      const current = now[group.dataset.swatches as 'accent'];
      let found = false;
      for (const button of group.querySelectorAll<HTMLElement>('[data-color]')) {
        const on = button.dataset.color === current;
        found ||= on;
        button.setAttribute('aria-pressed', String(on));
      }
      const custom = group.querySelector<HTMLInputElement>('[data-custom]');
      if (!custom) continue;
      custom.value = current || paletteOf(look() ?? {}, 'light').canvas;
      custom.parentElement!.classList.toggle('is-current', !found);
      custom.parentElement!.style.setProperty('--swatch', custom.value);
    }
  };

  function sync(theirs = false) {
    // Undoing would take back what they did as well.
    if (theirs) undone.length = 0;
    const now = look() ?? {};
    const theme = themeOf(now);
    all<HTMLElement>('[data-theme]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.theme === theme?.id)));
    undoButton.disabled = undoing || !undone.length;

    const shownParts = parts?.();
    all<HTMLElement>('[data-part]').forEach((element) => { element.hidden = Boolean(shownParts) && !shownParts!.includes(element.dataset.part as KitPart); });
    syncKits();
    syncBrand(theirs);

    setArtColors($('[data-arts]'), now);
    all<HTMLElement>('[data-art]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.art === now.cover?.art)));
    $('[data-cover-options]').hidden = !now.cover;
    all('[data-cover-image]').forEach((element) => { element.hidden = !now.cover?.image; });
    $('[data-cover-remove]').hidden = !now.cover;
    $('[data-cover-pick] span').textContent = now.cover?.image ? 'Replace image' : 'Upload image';
    $('[data-logo-remove]').hidden = !now.logo;
    $('[data-logo-options]').hidden = !now.logo;
    all('[data-logo-image]').forEach((element) => { element.hidden = !now.logo?.image; });
    $('[data-logo-place]').hidden = !now.brand?.name && !now.brand?.tagline;
    $('[data-dark-remove]').hidden = !now.logo?.dark;
    $('[data-dark-pick] span').textContent = now.logo?.dark ? 'Replace dark mode logo' : 'Logo for dark mode';
    $<HTMLInputElement>('[data-logo-watermark]').checked = Boolean(now.logo?.watermark);
    $('[data-backdrop-options]').hidden = $('[data-backdrop-remove]').hidden = !now.backdrop;
    $('[data-backdrop-pick] span').textContent = now.backdrop ? 'Replace background image' : 'Background image';
    $('[data-logo-pick] span').textContent = now.logo?.image ? 'Replace logo' : 'Upload logo';
    // Left alone while it's typed in.
    const show = (selector: string, value: string) => { const input = $<HTMLInputElement>(selector); if (input !== document.activeElement) input.value = value; };
    show('[data-cover-alt]', now.cover?.alt ?? '');
    show('[data-logo-alt]', now.logo?.alt ?? '');
    all<HTMLElement>('[data-emoji-pick]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.emojiPick === now.logo?.emoji)));
    show('[data-emoji-input]', EMOJI.includes(now.logo?.emoji ?? '') ? '' : now.logo?.emoji ?? '');

    syncSwatches();
    $('[data-accent-note]').hidden = !now.accent || now.mode === 'dark' || paletteOf(now, 'light').card.accent === now.accent;
    void suggest(now.cover?.image);
    syncFonts();
    all<HTMLInputElement>('[data-choice]').forEach((radio) => {
      const field = radio.dataset.choice!;
      const [part, inner] = field.split('.') as ['cover', 'height' | undefined];
      const value = inner ? now[part]?.[inner] : now[part];
      radio.checked = radio.value === (value ?? '');
    });
  }

  return { sync, loadKits };
}

// A kit's logo, or else its main color.
export function kitMark(kit: BrandKit, imageUrl: ImageUrl): HTMLElement {
  const mark = document.createElement('span');
  mark.className = 'form-kit__mark';
  mark.style.setProperty('--swatch', kit.look.accent ?? DEFAULT_ACCENT);
  void logoUrl(kit.look.logo, imageUrl).then((url) => {
    if (!url) return;
    const image = document.createElement('img');
    image.src = url;
    image.alt = '';
    mark.classList.add('has-logo');
    mark.append(image);
  });
  return mark;
}
