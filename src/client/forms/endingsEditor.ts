import { confirmDialog } from '../dialog.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import type { ImageUrl } from './lookView.ts';
import { typedLink } from './look.ts';
import { DEFAULT_ENDING, type Ending, LOGIC_MAX } from './logic.ts';
import { type FormSettings, newItemId } from './model.ts';
import { endingName, type Plan, scoreName } from './walk.ts';

// The endings, as cards after the last page of the Questions tab. The default
// one is always there: its heading, message and confetti are settings, wired
// with the rest of them in editor.ts, and this adds what else it can have. The
// others come with logic.

export type EndingsOptions = {
  box: HTMLElement;
  settings: () => FormSettings;
  // Whether logic's controls show.
  on: () => boolean;
  plan: () => Plan;
  // `structure` when an ending was added, deleted or renamed.
  changed: (structure: boolean) => void;
  upload: (file: File) => Promise<unknown>;
  imageUrl: ImageUrl;
};
export type EndingsEditor = { render: () => void; add: () => string | undefined; notes: () => void };

export const defaultEndingCard = (headingMax: number) => `
  <div class="form-card form-card--editing form-ending" data-ending="${DEFAULT_ENDING}">
    <div class="form-ending__label" data-ending-label>Ending</div>
    <p class="form-ending__about" data-ending-about>What people see after they send the form.</p>
    <label class="form-settings__field form-settings__field--flush"><span>Heading</span><input type="text" class="form-field" data-setting-text="thanksHeading" maxlength="${headingMax}" placeholder="Thanks!"></label>
    <label class="form-settings__field form-settings__field--flush"><span>Message</span><textarea class="form-field form-field--area" rows="2" data-setting-text="confirmation"></textarea></label>
    <div data-ending-extras></div>
    <label class="form-switch"><input type="checkbox" data-setting="celebrate"><span class="form-switch__text"><strong>Confetti</strong><small>A short burst in the form's colors. People who prefer less motion don't see it.</small></span></label>
  </div>`;

export function mountEndings({ box, settings, on, plan, changed, upload, imageUrl }: EndingsOptions): EndingsEditor {
  const others = box.querySelector<HTMLElement>('[data-endings-list]')!;
  const add = box.querySelector<HTMLButtonElement>('[data-ending-add]')!;
  const usual = box.querySelector<HTMLElement>(`[data-ending="${DEFAULT_ENDING}"]`)!;

  const entry = (id: string): Ending => {
    const endings = settings().endings ??= [];
    let ending = endings.find((candidate) => candidate.id === id);
    if (!ending) { ending = { id }; endings.push(ending); }
    return ending;
  };
  const stored = (id: string) => settings().endings?.find((ending) => ending.id === id);
  const set = <K extends keyof Ending>(id: string, key: K, value: Ending[K] | undefined, structure = false) => {
    const ending = entry(id);
    if (value === undefined || value === false || value === '') delete ending[key]; else ending[key] = value;
    changed(structure);
  };

  // The button, picture and copy of answers, which every ending can have.
  const extras = (id: string): HTMLElement => {
    const ending = stored(id);
    const part = document.createElement('div');
    part.className = 'form-ending__extras';
    part.innerHTML = `
      <div class="form-ending__pair">
        <label class="form-settings__field form-settings__field--flush"><span>Button link <small>optional</small></span><input type="text" inputmode="url" class="form-field" data-ending-url placeholder="cal.com/you" autocomplete="off" spellcheck="false"></label>
        <label class="form-settings__field form-settings__field--flush"><span>Button text</span><input type="text" class="form-field" data-ending-button maxlength="${LOGIC_MAX.label}" placeholder="Continue"></label>
      </div>
      <p class="form-ending__hint" data-ending-url-note></p>
      <figure class="form-image form-image--edit" data-ending-image hidden></figure>
      <div class="form-edit-rules">
        <button type="button" class="button" data-ending-pick><i class="fa-regular fa-image" aria-hidden="true"></i> <span></span></button>
        <button type="button" class="button" data-ending-unpick hidden>Remove image</button>
        <label class="form-edit-rules__grow" data-ending-alt-field hidden>Alt text <input type="text" class="form-field" data-ending-alt placeholder="Describe the image for people who can't see it"></label>
        <input type="file" accept="image/*" data-ending-file hidden>
      </div>
      <div data-ending-scores></div>
      <label class="form-switch"><input type="checkbox" data-ending-copy><span class="form-switch__text"><strong>Show people their answers</strong><small>Lists what they answered, for them to keep.</small></span></label>`;
    const $ = <T extends HTMLElement = HTMLInputElement>(selector: string) => part.querySelector<T>(selector)!;

    const url = $('[data-ending-url]');
    const label = $('[data-ending-button]');
    url.value = ending?.button?.url ?? '';
    label.value = ending?.button?.label ?? '';
    const link = () => {
      const typed = typedLink(url.value);
      return typed && !typed.startsWith('mailto:') ? typed : undefined;
    };
    const showLink = () => {
      const to = link();
      $('[data-ending-url-note]').textContent = to ? `People see where it goes: ${new URL(to).host.replace(/^www\./, '')}`
        : url.value.trim() ? 'That isn\'t a web address yet, so there\'s no button.' : '';
      label.disabled = !to;
    };
    const saveLink = () => {
      const to = link();
      showLink();
      set(id, 'button', to ? { url: to, ...(label.value.trim() ? { label: label.value.trim() } : {}) } : undefined);
    };
    url.addEventListener('input', saveLink);
    label.addEventListener('input', saveLink);
    showLink();

    const file = $('[data-ending-file]');
    const alt = $('[data-ending-alt]');
    const showImage = () => {
      const image = stored(id)?.image;
      const figure = $<HTMLElement>('[data-ending-image]');
      figure.hidden = !image;
      $('[data-ending-pick] span').textContent = image ? 'Replace image' : 'Add an image';
      $('[data-ending-unpick]').hidden = !image;
      $('[data-ending-alt-field]').hidden = !image;
      if (!image) return;
      figure.replaceChildren();
      void imageUrl(image).then((src) => {
        const picture = document.createElement(src ? 'img' : 'span');
        if (src) { (picture as HTMLImageElement).src = src; (picture as HTMLImageElement).alt = stored(id)?.alt ?? ''; } else { picture.className = 'form-image__missing'; picture.textContent = 'This image could not be loaded.'; }
        figure.replaceChildren(picture);
      });
    };
    $('[data-ending-pick]').addEventListener('click', () => file.click());
    file.addEventListener('change', () => {
      const picked = file.files?.[0];
      file.value = '';
      // Deleted while it uploaded: nothing to put it on.
      if (picked) void upload(picked).then((blob) => { if (blob && (id === DEFAULT_ENDING || stored(id))) { set(id, 'image', blob); showImage(); } });
    });
    $('[data-ending-unpick]').addEventListener('click', () => { delete entry(id).alt; alt.value = ''; set(id, 'image', undefined); showImage(); $('[data-ending-pick]').focus(); });
    alt.value = ending?.alt ?? '';
    alt.addEventListener('input', () => set(id, 'alt', alt.value));
    showImage();

    $<HTMLElement>('[data-ending-scores]').append(...(settings().scores ?? []).map((score) => {
      const row = document.createElement('label');
      row.className = 'form-switch';
      row.innerHTML = '<input type="checkbox"><span class="form-switch__text"><strong></strong></span>';
      row.querySelector('strong')!.textContent = `Show “${scoreName(score)}”`;
      const check = row.querySelector('input')!;
      check.dataset.endingScore = score.id;
      check.checked = Boolean(ending?.scores?.includes(score.id));
      check.addEventListener('change', () => {
        // In the order the form has them.
        const now = new Set(stored(id)?.scores);
        if (check.checked) now.add(score.id); else now.delete(score.id);
        const next = (settings().scores ?? []).flatMap((other) => (now.has(other.id) ? [other.id] : []));
        set(id, 'scores', next.length ? next : undefined);
      });
      return row;
    }));

    const copy = $('[data-ending-copy]');
    copy.checked = Boolean(ending?.copy);
    copy.addEventListener('change', () => set(id, 'copy', copy.checked));
    return part;
  };

  const card = (ending: Ending): HTMLElement => {
    const { id } = ending;
    const made = document.createElement('div');
    made.className = 'form-card form-card--editing form-ending';
    made.dataset.ending = id;
    made.innerHTML = `
      <div class="form-ending__label" data-ending-label></div>
      <label class="form-settings__field form-settings__field--flush"><span>Heading</span><input type="text" class="form-field" data-ending-heading maxlength="${LOGIC_MAX.heading}"></label>
      <label class="form-settings__field form-settings__field--flush"><span>Message</span><textarea class="form-field form-field--area" rows="2" data-ending-message maxlength="${LOGIC_MAX.message}"></textarea></label>
      <div data-ending-extras></div>
      <label class="form-switch"><input type="checkbox" data-ending-confetti><span class="form-switch__text"><strong>Confetti</strong></span></label>
      <label class="form-switch"><input type="checkbox" data-ending-unsaved><span class="form-switch__text"><strong>Turn people away</strong><small>Nothing is sent or saved, so you won't see that they were here, and they can answer again.</small></span></label>
      <p class="logic-problem" data-ending-problem hidden><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> <span></span></p>
      <div class="form-item__foot"><span class="form-item__spacer"></span><button type="button" class="form-icon-button" data-ending-delete title="Delete" aria-label="Delete ending"><i class="fa-regular fa-trash-can" aria-hidden="true"></i></button></div>`;
    const $ = <T extends HTMLElement = HTMLInputElement>(selector: string) => made.querySelector<T>(selector)!;
    const heading = $('[data-ending-heading]');
    heading.value = ending.heading ?? '';
    heading.addEventListener('input', () => { set(id, 'heading', heading.value, true); });
    const message = $<HTMLTextAreaElement>('[data-ending-message]');
    message.value = ending.message ?? '';
    message.addEventListener('input', () => set(id, 'message', message.value));
    const confetti = $('[data-ending-confetti]');
    confetti.checked = Boolean(ending.confetti);
    confetti.addEventListener('change', () => set(id, 'confetti', confetti.checked));
    const unsaved = $('[data-ending-unsaved]');
    unsaved.checked = Boolean(ending.unsaved);
    const showWords = () => {
      heading.placeholder = unsaved.checked ? 'That’s the end of the form' : 'Thanks!';
      message.placeholder = unsaved.checked ? 'Why the form ends here' : 'Your response has been recorded.';
    };
    showWords();
    unsaved.addEventListener('change', () => { showWords(); set(id, 'unsaved', unsaved.checked, true); });
    $('[data-ending-extras]').replaceWith(extras(id));
    $('[data-ending-delete]').addEventListener('click', async () => {
      const logic = settings().logic;
      const uses = [...(logic?.rules ?? []), ...(logic?.after ?? [])].filter((user) => user.ending === id).length;
      if (uses && !await confirmDialog(`${uses === 1 ? 'One place in the form leads' : `${uses} places in the form lead`} here. ${uses === 1 ? 'It stops' : 'They stop'} working until you choose where else to go.`, { title: 'Delete this ending?', confirmLabel: 'Delete', danger: true })) return;
      settings().endings = settings().endings?.filter((other) => other.id !== id);
      render();
      changed(true);
      add.focus();
    });
    return made;
  };

  // Names and warnings, without touching the fields.
  const notes = () => {
    const { endings, problems } = plan();
    usual.querySelector('[data-ending-label]')!.textContent = endings.length > 1 ? 'Default ending' : 'Ending';
    usual.querySelector('[data-ending-about]')!.textContent = endings.length > 1
      ? 'What people see after they send the form, unless a rule chooses another ending.' : 'What people see after they send the form.';
    others.querySelectorAll<HTMLElement>('[data-ending]').forEach((element) => {
      element.querySelector('[data-ending-label]')!.innerHTML = `Ending: ${esc(endingName(endings, element.dataset.ending!))}`;
      const problem = problems.find((candidate) => candidate.ending === element.dataset.ending);
      const note = element.querySelector<HTMLElement>('[data-ending-problem]')!;
      note.hidden = !problem;
      note.querySelector('span')!.textContent = problem?.message ?? '';
    });
  };
  const render = () => {
    const shown = on();
    usual.querySelector('[data-ending-extras]')!.replaceChildren(...(shown ? [extras(DEFAULT_ENDING)] : []));
    others.replaceChildren(...(settings().endings ?? []).filter((ending) => ending.id !== DEFAULT_ENDING).map(card));
    add.hidden = !shown || (settings().endings?.length ?? 0) >= LOGIC_MAX.endings;
    notes();
  };
  const create = () => {
    if ((settings().endings?.length ?? 0) >= LOGIC_MAX.endings) return undefined;
    const { id } = entry(newItemId());
    render();
    changed(true);
    return id;
  };
  add.addEventListener('click', () => {
    const id = create();
    const made = id && others.querySelector<HTMLElement>(`[data-ending="${id}"]`);
    if (!made) return;
    made.scrollIntoView({ block: 'center', behavior: 'smooth' });
    made.querySelector<HTMLElement>('[data-ending-heading]')!.focus({ preventScroll: true });
  });
  return { render, add: create, notes };
}
