import type { Node as PMNode } from 'prosemirror-model';
import { NodeSelection, Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import { ICON_SIZES, ICON_STYLES, iconElementAttrs, iconFrom, type IconAttrs } from '../../shared/icons.ts';
import { hydrateIcons, iconShape, iconSvg } from '../icons/kit.ts';
import { recentIcons, rememberIcon, searchIcons, type IconChoice } from '../icons/search.ts';
import { endUndoGroup } from './history.ts';
import { schema } from './schema.ts';

// Icons in the editor: how one is drawn, the search box, ":name" suggestions
// and the controls for a selected icon.

export function iconNodeView(node: PMNode): NodeView {
  const dom = document.createElement('span');
  const render = (attrs: IconAttrs) => {
    // Added, not set: ProseMirror keeps its own class here while selected.
    dom.classList.add('doc-icon');
    for (const [key, value] of Object.entries(iconElementAttrs(attrs))) if (key !== 'class') dom.setAttribute(key, value);
    if (!attrs.color && attrs.size === 100) dom.removeAttribute('style');
    void hydrateIcons(dom.parentElement && dom.isConnected ? dom.parentElement : wrap());
  };
  // Before it is on the page, give hydrateIcons something to look inside.
  const wrap = () => { const holder = document.createElement('span'); holder.append(dom); return holder; };
  render(node.attrs as IconAttrs);
  return {
    dom,
    update(next) {
      if (next.type !== schema.nodes.icon) return false;
      render(next.attrs as IconAttrs);
      return true;
    },
    ignoreMutation: () => true,
  };
}

export const canInsertIcon = (view: EditorView) => {
  const { $from, $to } = view.state.selection;
  return $from.parent.inlineContent && $from.sameParent($to)
    && $from.parent.canReplaceWith($from.index(), $to.index(), schema.nodes.icon);
};

// Its own undo step, so undoing it gives back what was typed to get it.
function insertIcon(view: EditorView, choice: IconChoice, range?: { from: number; to: number }) {
  const { from, to } = range ?? view.state.selection;
  const marks = view.state.storedMarks ?? view.state.doc.resolve(from).marks();
  const node = schema.nodes.icon.create(iconFrom(choice)!, null, marks);
  view.dispatch(endUndoGroup(view.state));
  const tr = view.state.tr.replaceWith(from, to, node);
  // A replacement further back than the cursor leaves the cursor where it is.
  if (!range || view.state.selection.from <= to) tr.setSelection(TextSelection.create(tr.doc, from + 1)).scrollIntoView();
  view.dispatch(tr);
  view.dispatch(endUndoGroup(view.state));
  rememberIcon(choice);
}

const choiceButton = (choice: IconChoice, pick: () => void) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-picker__icon';
  button.title = choice.label;
  button.setAttribute('aria-label', choice.label);
  void iconSvg(iconFrom(choice)!).then((svg) => { if (svg) button.replaceChildren(svg); }, () => {});
  button.addEventListener('click', pick);
  return button;
};

const place = (element: HTMLElement, view: EditorView, pos: number) => {
  const coords = view.coordsAtPos(pos);
  const { offsetWidth: width, offsetHeight: height } = element;
  element.style.left = `${Math.max(8, Math.min(coords.left, window.innerWidth - width - 8))}px`;
  const below = coords.bottom + 8;
  element.style.top = `${below + height > window.innerHeight - 8 ? Math.max(8, coords.top - height - 8) : below}px`;
};

// The search box. With `onPick`, the choice goes there instead of into the text.
export function openIconPicker(view: EditorView, onPick?: (choice: IconChoice) => void) {
  document.querySelector('.icon-picker')?.remove();
  const picker = document.createElement('div');
  picker.className = 'icon-picker';
  picker.setAttribute('role', 'dialog');
  picker.setAttribute('aria-label', 'Insert an icon');
  picker.innerHTML = '<input type="search" class="icon-picker__search" placeholder="Search Font Awesome icons" aria-label="Search icons" autocomplete="off" spellcheck="false"><p class="icon-picker__status" role="status" aria-live="polite"></p><div class="icon-picker__grid"></div>';
  const input = picker.querySelector('input')!;
  const status = picker.querySelector<HTMLElement>('.icon-picker__status')!;
  const grid = picker.querySelector<HTMLElement>('.icon-picker__grid')!;
  const at = view.state.selection.from;
  let ticket = 0;
  let timer: number | undefined;

  const close = () => {
    ticket += 1;
    window.clearTimeout(timer);
    picker.remove();
    document.removeEventListener('pointerdown', outside, true);
  };
  const outside = (event: Event) => { if (!picker.contains(event.target as Node)) close(); };
  const show = (icons: IconChoice[], message: string) => {
    status.textContent = message;
    grid.replaceChildren(...icons.map((choice) => choiceButton(choice, () => {
      close();
      if (onPick) onPick(choice);
      else if (canInsertIcon(view)) { insertIcon(view, choice); view.focus(); }
    })));
    place(picker, view, at);
  };
  const showRecent = () => {
    const recent = recentIcons();
    show(recent, recent.length ? 'Recently used' : 'Type to search, for example “coffee” or “star”.');
  };
  input.addEventListener('input', () => {
    const query = input.value.trim();
    const mine = ++ticket;
    window.clearTimeout(timer);
    if (!query) { showRecent(); return; }
    status.textContent = 'Searching…';
    timer = window.setTimeout(() => {
      searchIcons(query).then(
        (icons) => { if (mine === ticket) show(icons, icons.length ? '' : `No free icons match “${query}”.`); },
        () => { if (mine === ticket) show([], 'Couldn\'t reach Font Awesome. Check your connection and try again.'); },
      );
    }, 200);
  });
  picker.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); view.focus(); return; }
    if (event.key === 'Enter' && event.target === input) {
      event.preventDefault();
      grid.querySelector<HTMLButtonElement>('button')?.click();
    }
  });
  document.body.append(picker);
  document.addEventListener('pointerdown', outside, true);
  showRecent();
  input.focus();
}

// ":name:" typed in full, waiting for the kit to say whether there is such an
// icon. The ranges follow the text while more is typed.
type Typed = { from: number; to: number; name: string };
const typedKey = new PluginKey<Typed[]>('iconTyped');
const WORD = /(?:^|[\s(\uFFFC]):([a-z][a-z0-9-]{1,40})$/;

async function convertTyped(view: EditorView, typed: Typed) {
  let style: IconChoice['style'] | undefined;
  try {
    for (const candidate of ICON_STYLES) if (!style && await iconShape(typed.name, candidate)) style = candidate;
  } catch { /* the text stays */ }
  if (view.isDestroyed) return;
  const now = typedKey.getState(view.state)?.find((entry) => entry.name === typed.name && entry.from >= 0);
  if (!now) return;
  view.dispatch(view.state.tr.setMeta(typedKey, { done: now }));
  if (!style || view.state.doc.textBetween(now.from, now.to) !== `:${now.name}:`) return;
  insertIcon(view, { name: now.name, style, label: now.name }, now);
}

// ":coff" at the start of a word suggests icons; ":coffee:" typed in full
// becomes the icon if there is one by that name.
export const iconSuggestPlugin = () => {
  let list: HTMLElement | undefined;
  let open: { from: number; to: number; icons: IconChoice[]; index: number } | undefined;
  let query = '';
  let ticket = 0;
  let dismissedAt = -1;

  const close = () => { open = undefined; query = ''; ticket += 1; if (list) { list.hidden = true; list.replaceChildren(); } };
  const pick = (view: EditorView, choice: IconChoice) => {
    if (!open) return;
    const range = { from: open.from, to: open.to };
    close();
    insertIcon(view, choice, range);
  };
  const render = (view: EditorView) => {
    if (!open || !list) return;
    list.replaceChildren(...open.icons.map((choice, index) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'icon-suggest__item';
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(index === open!.index));
      const art = document.createElement('span');
      void iconSvg(iconFrom(choice)!).then((svg) => { if (svg) art.replaceChildren(svg); }, () => {});
      const name = document.createElement('span');
      name.textContent = `:${choice.name}:`;
      row.append(art, name);
      row.addEventListener('pointerdown', (event) => { event.preventDefault(); pick(view, choice); });
      return row;
    }));
    list.hidden = !open.icons.length;
    if (open.icons.length) place(list, view, open.from);
  };

  return new Plugin<Typed[]>({
    key: typedKey,
    state: {
      init: () => [],
      apply(tr, list) {
        const meta = tr.getMeta(typedKey) as { add?: Typed; done?: Typed } | undefined;
        let next = list.filter((entry) => entry !== meta?.done);
        if (tr.docChanged) next = next.map((entry) => ({ ...entry, from: tr.mapping.map(entry.from, 1), to: tr.mapping.map(entry.to, -1) }));
        return meta?.add ? [...next, meta.add] : next;
      },
    },
    props: {
      // Only the closing colon being typed converts, so undo's text stays text.
      handleTextInput(view, from, to, text) {
        const $from = view.state.doc.resolve(from);
        if (text !== ':' || from !== to || !$from.parent.inlineContent || $from.parent.type.spec.code
          || $from.parent.type.name === 'title' || schema.marks.code.isInSet($from.marks())) return false;
        const name = $from.parent.textBetween(0, $from.parentOffset, undefined, '\uFFFC').match(WORD)?.[1];
        if (!name) return false;
        const typed = { from: from - name.length - 1, to: from + 1, name };
        // After the colon itself has gone in.
        window.setTimeout(() => {
          if (view.isDestroyed || view.state.doc.textBetween(typed.from, Math.min(typed.to, view.state.doc.content.size)) !== `:${name}:`) return;
          view.dispatch(view.state.tr.setMeta(typedKey, { add: typed }));
          void convertTyped(view, typed);
        });
        return false;
      },
      handleKeyDown(view, event) {
        if (!open?.icons.length) return false;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          open.index = (open.index + (event.key === 'ArrowDown' ? 1 : -1) + open.icons.length) % open.icons.length;
          render(view);
          return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') { pick(view, open.icons[open.index]); return true; }
        if (event.key === 'Escape') { dismissedAt = open.from; close(); return true; }
        return false;
      },
    },
    view: () => {
      list = document.createElement('div');
      list.className = 'icon-suggest';
      list.setAttribute('role', 'listbox');
      list.hidden = true;
      document.body.append(list);
      return {
        update(view, previous) {
          const { $from, empty } = view.state.selection;
          const code = schema.marks.code.isInSet($from.marks());
          const before = empty && $from.parent.inlineContent && !$from.parent.type.spec.code && $from.parent.type.name !== 'title' && !code
            ? $from.parent.textBetween(0, $from.parentOffset, undefined, '\uFFFC') : '';
          const match = before.match(WORD);
          if (!match || !view.hasFocus()) { close(); return; }
          const word = match[1];
          const to = view.state.selection.from;
          const from = to - word.length - 1;
          if (from === dismissedAt) { close(); return; }
          dismissedAt = -1;
          // Only typing opens it, not moving the cursor past some old text.
          if (!open && previous.doc.eq(view.state.doc)) return;
          const key = `${from}:${word}`;
          if (key === query) return;
          query = key;
          open = { from, to, icons: open?.from === from ? open.icons : [], index: 0 };
          const mine = ++ticket;
          window.setTimeout(() => {
            if (mine !== ticket) return;
            searchIcons(word).then((icons) => {
              if (mine !== ticket || !open) return;
              open.icons = icons.slice(0, 6);
              open.index = 0;
              render(view);
            }, () => { if (mine === ticket) close(); });
          }, 180);
        },
        destroy() { list?.remove(); },
      };
    },
  });
};

const SIZE_NAMES: Record<number, string> = { 100: 'S', 150: 'M', 200: 'L', 300: 'XL' };

// The controls shown under a selected icon.
export const iconControlsPlugin = () => new Plugin({
  view: (editorView) => {
    const bar = document.createElement('div');
    bar.className = 'icon-controls';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Icon');
    bar.hidden = true;
    bar.innerHTML = `
      <label class="icon-controls__color" title="Color"><input type="color" data-icon-color aria-label="Icon color"></label>
      <button type="button" data-do="nocolor" title="Use the text color">Auto</button>
      <span class="icon-controls__sep"></span>
      ${ICON_SIZES.map((size) => `<button type="button" data-size="${size}" title="Size ${size}%">${SIZE_NAMES[size]}</button>`).join('')}
      <span class="icon-controls__sep"></span>
      <button type="button" data-do="rotate" title="Rotate" aria-label="Rotate"><i class="fa-solid fa-rotate-right" aria-hidden="true"></i></button>
      <button type="button" data-do="flipx" title="Flip sideways" aria-label="Flip sideways"><i class="fa-solid fa-left-right" aria-hidden="true"></i></button>
      <button type="button" data-do="flipy" title="Flip upside down" aria-label="Flip upside down"><i class="fa-solid fa-up-down" aria-hidden="true"></i></button>
      <span class="icon-controls__sep"></span>
      <button type="button" data-do="replace" title="Change icon" aria-label="Change icon"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i></button>
      <button type="button" data-do="remove" title="Remove" aria-label="Remove icon"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>`;
    document.body.append(bar);
    const color = bar.querySelector<HTMLInputElement>('[data-icon-color]')!;
    let view = editorView;

    const selected = () => {
      const { selection } = view.state;
      return selection instanceof NodeSelection && selection.node.type === schema.nodes.icon ? selection : undefined;
    };
    const change = (next: (attrs: IconAttrs) => Partial<IconAttrs>) => {
      const selection = selected();
      if (!selection) return;
      const attrs = selection.node.attrs as IconAttrs;
      const tr = view.state.tr.setNodeMarkup(selection.from, null, { ...attrs, ...next(attrs) }, selection.node.marks);
      view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, selection.from)));
    };
    const flip = (attrs: IconAttrs, axis: 'horizontal' | 'vertical'): IconAttrs['flip'] => {
      const x = (attrs.flip === 'horizontal' || attrs.flip === 'both') !== (axis === 'horizontal');
      const y = (attrs.flip === 'vertical' || attrs.flip === 'both') !== (axis === 'vertical');
      return x && y ? 'both' : x ? 'horizontal' : y ? 'vertical' : '';
    };
    bar.addEventListener('mousedown', (event) => { if ((event.target as HTMLElement).closest('button')) event.preventDefault(); });
    color.addEventListener('input', () => change(() => ({ color: color.value })));
    bar.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest('button');
      if (!button) return;
      const size = Number(button.dataset.size);
      if (size) { change(() => ({ size })); return; }
      switch (button.dataset.do) {
        case 'nocolor': change(() => ({ color: '' })); break;
        case 'rotate': change((attrs) => ({ rotate: (attrs.rotate + 90) % 360 })); break;
        case 'flipx': change((attrs) => ({ flip: flip(attrs, 'horizontal') })); break;
        case 'flipy': change((attrs) => ({ flip: flip(attrs, 'vertical') })); break;
        case 'replace': openIconPicker(view, (choice) => { change(() => ({ name: choice.name, style: choice.style })); rememberIcon(choice); view.focus(); }); break;
        case 'remove': view.dispatch(view.state.tr.deleteSelection()); view.focus(); break;
        default: break;
      }
    });

    const update = (next: EditorView) => {
      view = next;
      const selection = selected();
      bar.hidden = !selection || !view.dom.offsetParent;
      if (!selection || bar.hidden) return;
      const attrs = selection.node.attrs as IconAttrs;
      color.value = attrs.color || '#000000';
      bar.querySelectorAll<HTMLElement>('[data-size]').forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.size) === attrs.size)));
      place(bar, view, selection.from);
    };
    // Gone once you move to something outside the editor and these controls.
    const leave = (event: FocusEvent) => {
      const to = event.relatedTarget as Node | null;
      if (to && !bar.contains(to) && !view.dom.contains(to)) bar.hidden = true;
    };
    editorView.dom.addEventListener('focusout', leave);
    bar.addEventListener('focusout', leave);
    return { update, destroy() { editorView.dom.removeEventListener('focusout', leave); bar.remove(); } };
  },
});
