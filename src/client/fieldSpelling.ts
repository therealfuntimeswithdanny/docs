import { type Checker, createChecker, createSpellCard, type Lint, setSpellPreference, type SpellDeps, spellPreference } from './spelling.ts';
import { onPage } from './pageLife.ts';

// Spelling & grammar checking in ordinary text boxes: the form editor, its
// Design panel, brand kits, and the page people answer a form on. A text box
// can't mark part of its text, so the words' places are measured in a hidden
// copy, and the underlines are drawn as the box's own background. Nothing is
// added next to it, so forms can rebuild and move their fields freely.

export type Field = HTMLInputElement | HTMLTextAreaElement;
type Line = { left: number; top: number; width: number; height: number; spelling: boolean };
type Watched = {
  // The text the problems were found in, or undefined to check it again.
  checked?: string;
  // The text the problems are placed in now.
  text: string;
  lints: Lint[];
  // Where the underlines go in the box's text, until something moves them.
  lines?: Line[];
};

// Web addresses, numbers and the like say so with inputmode or a type of
// their own, or have spellcheck="false".
const FIELDS = 'input[type="text"]:not([inputmode]):not([spellcheck="false"]), textarea:not([spellcheck="false"])';
const CHECK_DELAY_MS = 700;

// Keeps problems on their words while the text is edited, until it's checked
// again. A problem the edit reaches into is dropped.
export function moveLints(lints: Lint[], before: string, after: string): Lint[] {
  if (before === after) return lints;
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start += 1;
  let tail = 0;
  while (tail < shorter - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  const end = before.length - tail;
  const by = after.length - before.length;
  return lints.flatMap((lint) => (lint.end <= start ? [lint] : lint.start >= end ? [{ ...lint, start: lint.start + by, end: lint.end + by }] : []));
}

// Whether an answer looks written in another language than the checker's: a
// third of its words are unknown. Marking all of them would help nobody.
export const looksForeign = (text: string, lints: Lint[]) => {
  const words = text.match(/[\p{L}\p{M}'’]+/gu)?.length ?? 0;
  return words >= 4 && lints.filter((lint) => lint.kind === 'Spelling').length * 3 >= words;
};

// --- Measuring and drawing ---
const COPIED = [
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariant', 'fontKerning', 'fontFeatureSettings', 'fontVariationSettings', 'fontOpticalSizing',
  'letterSpacing', 'wordSpacing', 'lineHeight', 'textTransform', 'textIndent', 'textAlign', 'textRendering', 'direction', 'tabSize',
] as const;
let copy: HTMLElement | undefined;

function measure(field: Field, lints: Lint[]): Line[] {
  if (!copy) {
    copy = document.createElement('div');
    copy.setAttribute('aria-hidden', 'true');
    copy.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;border:0;padding:0;margin:0;z-index:-1';
  }
  const style = getComputedStyle(field);
  for (const name of COPIED) copy.style[name] = style[name];
  const area = field instanceof HTMLTextAreaElement;
  copy.style.whiteSpace = area ? 'pre-wrap' : 'pre';
  copy.style.overflowWrap = area ? 'break-word' : 'normal';
  const { width, height } = contentSize(field, style);
  copy.style.width = `${width}px`;
  const text = document.createTextNode(field.value);
  copy.replaceChildren(text);
  document.body.append(copy);
  const box = copy.getBoundingClientRect();
  // One line of text sits in the middle of its box.
  const down = area ? 0 : (height - box.height) / 2;
  const size = parseFloat(style.fontSize);
  const range = document.createRange();
  const lines = lints.flatMap((lint) => {
    range.setStart(text, Math.min(lint.start, text.length));
    range.setEnd(text, Math.min(lint.end, text.length));
    return [...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => ({
      left: rect.left - box.left, top: rect.bottom - box.top + down - size * .09, width: rect.width, height: rect.height, spelling: lint.kind === 'Spelling',
    }));
  });
  copy.remove();
  return lines;
}

function contentSize(field: Field, style = getComputedStyle(field)) {
  return {
    width: field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
    height: field.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
  };
}

const BACKGROUND = ['background-image', 'background-repeat', 'background-origin', 'background-position', 'background-size'];
const wave = ({ left, top, width }: Line) => {
  const halves = Math.max(2, Math.round(width / 2.5));
  const step = width / halves;
  return `M${left.toFixed(1)} ${top.toFixed(1)}q${(step / 2).toFixed(2)}-2.4 ${step.toFixed(2)} 0${`t${step.toFixed(2)} 0`.repeat(halves - 1)}`;
};

function paint(field: Field, lines: Line[]) {
  if (!lines.length) {
    if (field.style.backgroundImage) for (const name of BACKGROUND) field.style.removeProperty(name);
    return;
  }
  const { width, height } = contentSize(field);
  // Room below the last line for its underline.
  const tall = height + 4;
  const shown = lines.map((line) => ({ ...line, left: line.left - field.scrollLeft, top: line.top - field.scrollTop }))
    .filter((line) => line.left < width && line.left + line.width > 0 && line.top > 0 && line.top < tall);
  const path = (spelling: boolean, color: string) => {
    const waves = shown.filter((line) => line.spelling === spelling).map(wave).join('');
    return waves ? `<path d="${waves}" stroke="${color}"/>` : '';
  };
  // The colors of .doc-lint in app.css.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${tall}" fill="none" stroke-width="1.4">${path(true, '#e5484d')}${path(false, '#d9a441')}</svg>`;
  field.style.setProperty('background-image', `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
  field.style.setProperty('background-repeat', 'no-repeat');
  field.style.setProperty('background-origin', 'content-box');
  field.style.setProperty('background-position', '0 0');
  field.style.setProperty('background-size', `${width}px ${tall}px`);
}

// Puts `text` over part of a field the way typing would: it can be undone, and
// whoever listens to the field hears about it.
function type(field: Field, start: number, end: number, text: string) {
  field.focus({ preventScroll: true });
  field.setSelectionRange(start, end);
  const before = field.value;
  document.execCommand(text ? 'insertText' : 'delete', false, text);
  if (field.value !== before) return;
  field.setRangeText(text, start, end, 'end');
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
const fits = (field: Field, lint: Lint, text: string, after: boolean) =>
  field.maxLength < 0 || field.value.length + text.length - (after ? 0 : lint.end - lint.start) <= field.maxLength;

// --- Checking ---
export type FieldSpelling = {
  // Checks the text boxes in an element, and any added to it later.
  watch: (root: HTMLElement) => void;
  // Looks again, after text was put in a box by code.
  refresh: () => void;
  enabled: () => boolean;
  setEnabled: (on: boolean) => void;
  flush: Checker['flush'];
};
export type FieldSpellingOptions = {
  // For people answering a form: `form` is the form's own text. The checker is
  // a big download, so it waits until someone goes to write an answer. It only
  // knows English, so a form or an answer in another language is left to the
  // browser's own. The card says that added words are public, and can turn
  // checking off for this visit, since there's no menu for it.
  answers?: { form: string };
  // One that something else on the page checks with too.
  checker?: Checker;
};

export function createFieldSpelling(deps: SpellDeps, { answers, checker = createChecker(deps) }: FieldSpellingOptions = {}): FieldSpelling {
  const card = createSpellCard(checker);
  const roots = new Set<HTMLElement>();
  const fields = new Map<Field, Watched>();
  let on = spellPreference();
  let started = false;
  let ready = false;
  let timer: number | undefined;
  let generation = 0;
  let cardOf: { field: Field; lint: Lint } | undefined;
  const hide = () => { cardOf = undefined; card.hide(); };

  const draw = (field: Field, again = true) => {
    const state = fields.get(field);
    if (!state) return;
    if (again) state.lines = undefined;
    // Not on screen: drawn when its size changes from nothing.
    if (!field.clientWidth) return;
    state.lines ??= on && state.lints.length ? measure(field, state.lints) : [];
    paint(field, state.lines);
  };
  const sizes = new ResizeObserver((entries) => { for (const { target } of entries) draw(target as Field); });

  // Fields come and go as a form is edited or paged through.
  const collect = () => {
    for (const root of roots) if (!root.isConnected) roots.delete(root);
    for (const field of fields.keys()) if (!field.isConnected) { sizes.unobserve(field); field.removeAttribute('spellcheck'); fields.delete(field); }
    if (cardOf && !fields.has(cardOf.field)) hide();
    for (const root of roots) {
      for (const field of root.querySelectorAll<Field>(FIELDS)) {
        if (fields.has(field)) continue;
        fields.set(field, { text: field.value, lints: [] });
        sizes.observe(field);
      }
    }
    // The browser's own checker stays until this one can take over.
    for (const [field, state] of fields) {
      if (on && ready) field.spellcheck = false; else field.removeAttribute('spellcheck');
      if (state.text !== field.value) edited(field, state);
    }
  };
  const edited = (field: Field, state: Watched) => {
    state.lints = moveLints(state.lints, state.text, field.value);
    state.text = field.value;
    draw(field);
  };

  const check = async () => {
    const run = ++generation;
    if (!on || !started) return;
    if (!ready) {
      if (!await checker.ready()) return;
      if (answers && !await checker.isEnglish(answers.form)) { on = false; return; }
      ready = true;
      if (run !== generation) return;
    }
    collect();
    let since = performance.now();
    for (const [field, state] of [...fields]) {
      const text = field.value;
      if (state.checked === text) continue;
      const found = text.trim() ? await checker.lint(text).catch(() => []) : [];
      if (run !== generation) return;
      if (field.value !== text) continue;
      state.checked = text;
      state.text = text;
      state.lints = answers && looksForeign(text, found) ? [] : found.filter((lint) => lint.end > lint.start);
      draw(field);
      // A long form takes a while: let the page breathe.
      if (performance.now() - since > 30) {
        await new Promise((resolve) => { window.setTimeout(resolve); });
        if (run !== generation) return;
        since = performance.now();
      }
    }
  };
  const schedule = (delay = CHECK_DELAY_MS) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void check(), delay);
  };
  const start = (delay?: number) => {
    if (started || !on) return;
    started = true;
    schedule(delay);
  };
  const recheck = () => {
    for (const state of fields.values()) state.checked = undefined;
    schedule(0);
  };
  const refresh = () => { collect(); schedule(); };
  const setOn = (next: boolean) => {
    on = next;
    if (!on) { generation += 1; hide(); }
    collect();
    for (const field of fields.keys()) draw(field);
    if (on) { started = true; recheck(); }
  };

  // --- The card follows the caret, as in documents ---
  const showCard = () => {
    const field = document.activeElement as Field;
    const state = fields.get(field);
    const from = field?.selectionStart, to = field?.selectionEnd;
    const lint = on && state && from !== null && to !== null ? state.lints.find((item) => item.start <= from && item.end >= to) : undefined;
    if (!state || !lint) { if (cardOf) hide(); return; }
    if (cardOf?.lint === lint && card.shown) return;
    state.lines ??= measure(field, state.lints);
    const [place] = measure(field, [lint]).slice(-1);
    if (!place) return;
    const box = field.getBoundingClientRect(), style = getComputedStyle(field);
    const line = box.top + field.clientTop + parseFloat(style.paddingTop) + place.top - field.scrollTop;
    cardOf = { field, lint };
    card.show({
      lint: { ...lint, suggestions: lint.suggestions.filter(({ kind, text }) => fits(field, lint, text, kind === 2)) },
      problem: field.value.slice(lint.start, lint.end),
      at: {
        left: box.left + field.clientLeft + parseFloat(style.paddingLeft) + place.left - field.scrollLeft,
        top: line - place.height,
        bottom: line,
      },
      parent: field.closest('dialog') ?? document.body,
      note: answers && 'Words you add are saved to your account\'s spelling dictionary, which is public.',
      replace: (text, after) => type(field, after ? lint.end : lint.start, lint.end, text),
      recheck,
      more: answers && [{ label: 'Turn off', run: () => setOn(false) }],
    });
  };
  let frame = 0;
  const follow = () => {
    window.cancelAnimationFrame(frame);
    frame = window.requestAnimationFrame(showCard);
  };
  onPage(document, 'selectionchange', () => { if (fields.has(document.activeElement as Field) || cardOf) follow(); });
  onPage(document, 'scroll', (event) => {
    const field = event.target as Field;
    if (fields.has(field)) draw(field, false);
    // Moving the caret along a long line scrolls the line itself.
    if (cardOf && field !== cardOf.field) hide();
  }, { capture: true, passive: true });
  onPage(document, 'keydown', (event) => {
    if (event.key !== 'Escape' || !cardOf) return;
    // Only the card: not the dialog the field may be in.
    event.preventDefault();
    event.stopPropagation();
    hide();
  }, true);
  // Text measured before its font arrived is in the wrong place.
  if (document.fonts) onPage(document.fonts, 'loadingdone', () => { for (const [field, state] of fields) if (state.lints.length) draw(field); });

  const watch = (root: HTMLElement) => {
    roots.add(root);
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => { queued = false; refresh(); });
    }).observe(root, { childList: true, subtree: true });
    root.addEventListener('input', (event) => {
      const field = event.target as Field, state = fields.get(field);
      if (!state) return;
      edited(field, state);
      follow();
      schedule();
    });
    root.addEventListener('focusin', (event) => {
      if (!fields.has(event.target as Field)) return;
      if (answers) start(0);
      follow();
    });
    root.addEventListener('focusout', () => { if (cardOf) hide(); });
    // A button may have changed what's in the boxes (undo, a brand kit).
    root.addEventListener('click', () => { follow(); refresh(); });
    refresh();
    if (answers || started) return;
    if ('requestIdleCallback' in window) window.requestIdleCallback(() => start(0), { timeout: 3000 });
    else start(CHECK_DELAY_MS);
  };

  return {
    watch,
    refresh,
    enabled: () => on,
    setEnabled: (next) => { setSpellPreference(next); setOn(next); },
    flush: checker.flush,
  };
}
