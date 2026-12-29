import { Plugin, PluginKey, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Person } from '../../shared/live.ts';
import { loadProfile } from '../auth.ts';
import type { Selected } from './doc.ts';
import type { Cursor as CursorAt } from './session.ts';

// Who else is in a document: their pictures at the top, and where they are in
// the text.

type Cursor = CursorAt<Selected>;

type Face = { name: string; avatar?: string };
const faces = new Map<string, Promise<Face>>();
export function faceOf(did: string): Promise<Face> {
  let face = faces.get(did);
  if (!face) {
    face = loadProfile(did).then(({ displayName, handle, avatar }) => ({ name: displayName || (handle ? `@${handle}` : 'Someone'), avatar }));
    faces.set(did, face);
  }
  return face;
}
// What someone is called here, whatever their profile says.
export const faceIs = (did: string, name: string) => { faces.set(did, Promise.resolve({ name })); };

// White text reads on each of these. The same person has the same one everywhere.
const COLORS = ['#b4232c', '#1b6e3c', '#1f5fbf', '#8a3ab9', '#a04a00', '#0f6b78', '#b01e74', '#5a5f00'];
export const colorOf = (did: string) => COLORS[[...did].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];

const SHOWN = 4;
// Everyone else who has it open, once each however many tabs they have. With
// `go`, clicking someone who's writing goes to where they are.
export async function showPeople(box: HTMLElement, people: Person[], me: string, go?: (did: string, name: string) => void) {
  const others = [...new Map(people.filter((p) => p.did !== me).map((p) => [p.did, p])).values()];
  box.dataset.for = others.map((p) => p.did + p.role).join();
  const key = box.dataset.for;
  const known = await Promise.all(others.map(async (p) => ({ ...p, ...await faceOf(p.did) })));
  if (box.dataset.for !== key) return known;
  box.hidden = !known.length;
  box.setAttribute('aria-label', known.length ? `Also here: ${known.map((p) => p.name).join(', ')}` : '');
  box.replaceChildren(...known.slice(0, SHOWN).map(({ did, name, avatar, role }) => {
    const jump = go && role === 'editor';
    const face = document.createElement(jump ? 'button' : 'span');
    face.className = 'live-face';
    face.title = role === 'viewer' ? `${name} (viewing)` : jump ? `Go to where ${name} is` : name;
    if (jump) {
      (face as HTMLButtonElement).type = 'button';
      face.setAttribute('aria-label', face.title);
      face.addEventListener('click', () => go(did, name));
    }
    face.style.setProperty('--live', colorOf(did));
    if (avatar) {
      const img = document.createElement('img');
      img.src = avatar;
      img.alt = '';
      face.append(img);
    } else face.textContent = name.replace('@', '').slice(0, 1).toUpperCase();
    return face;
  }));
  if (known.length > SHOWN) {
    const more = document.createElement('span');
    more.className = 'live-face live-face--more';
    more.textContent = `+${known.length - SHOWN}`;
    more.title = known.slice(SHOWN).map((p) => p.name).join(', ');
    box.append(more);
  }
  return known;
}

// --- Cursors ---
type Shown = Cursor & { name: string; at: number };
const key = new PluginKey<Map<string, Shown>>('ccLiveCursors');
const NAME_MS = 2500;

export const cursorsPlugin = () => new Plugin<Map<string, Shown>>({
  key,
  state: {
    init: () => new Map(),
    apply(tr, held) {
      const next = tr.getMeta(key) as Map<string, Shown> | undefined;
      if (next) return next;
      if (!tr.docChanged || !held.size) return held;
      // What's typed where someone's cursor is goes after it, as it does for them.
      return new Map([...held].map(([id, c]) => [id, { ...c, a: tr.mapping.map(c.a, -1), h: tr.mapping.map(c.h, -1) }]));
    },
  },
  props: {
    decorations(state) {
      const held = key.getState(state);
      if (!held?.size) return null;
      const size = state.doc.content.size;
      return DecorationSet.create(state.doc, [...held.values()].flatMap((c) => {
        const [a, h] = [Math.min(size, c.a), Math.min(size, c.h)];
        const color = colorOf(c.did);
        const caret = Decoration.widget(h, () => {
          const mark = document.createElement('span');
          mark.className = 'live-cursor';
          mark.style.setProperty('--live', color);
          const name = document.createElement('span');
          name.className = 'live-cursor__name';
          name.textContent = c.name;
          mark.append(name);
          return mark;
          // The name shows again each time it moves, then only its line stays.
        }, { key: `${c.id}:${c.at}`, side: -1, ignoreSelection: true });
        return a === h ? [caret] : [caret, Decoration.inline(Math.min(a, h), Math.max(a, h), { class: 'live-selection', style: `--live: ${color}` })];
      }));
    },
  },
});

export async function showCursor(cursor: Cursor, view: () => { state: { tr: Transaction }; dispatch: (tr: Transaction) => void }, still: () => boolean) {
  const { name } = await faceOf(cursor.did);
  if (!still()) return;
  const { state, dispatch } = view();
  const held = key.getState(state as never) ?? new Map<string, Shown>();
  const before = held.get(cursor.id);
  // Their mouse moved, and nothing else (docPointers.ts).
  if (before && before.a === cursor.a && before.h === cursor.h) return;
  const at = before && Date.now() - before.at < NAME_MS ? before.at : Date.now();
  dispatch(state.tr.setMeta(key, new Map(held).set(cursor.id, { ...cursor, name, at })).setMeta('addToHistory', false));
}

// Those of people who left go.
export function keepCursors(people: Person[], tr: Transaction, state: Parameters<typeof key.getState>[0]): Transaction | undefined {
  const held = key.getState(state);
  if (!held || [...held.keys()].every((id) => people.some((p) => p.id === id))) return undefined;
  return tr.setMeta(key, new Map([...held].filter(([id]) => people.some((p) => p.id === id)))).setMeta('addToHistory', false);
}
