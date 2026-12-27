import { EditorState } from 'prosemirror-state';
import { leafletDocument } from '../editor/leaflet.ts';
import { documentToHtml, updatePreview } from '../editor/preview.ts';
import { showPeople } from './presence.ts';
import { LiveRefused, LiveSession, type Where } from './session.ts';

// For someone who can only read a group's document: it changes in front of
// them as others write. Between sessions the page shows the saved copy.

const RETRY_MS = 60_000;

export function followLive({ where, people, show, over }: {
  where: Where;
  people: HTMLElement;
  // The document is about to be drawn: says where, and who is writing.
  show: (document: Record<string, unknown>, who: string) => { root: HTMLElement; blobUrl: (cid: string) => Promise<string | undefined> };
  // Nobody is editing together any more. `reload`: what this page may see has changed.
  over: (reload: boolean) => void;
}) {
  const watch = async () => {
    let live: LiveSession;
    try { live = await LiveSession.join(where, true); } catch (error) {
      if (error instanceof LiveRefused && error.why === 'unreachable') window.setTimeout(() => { void watch(); }, RETRY_MS);
      return;
    }
    const again = () => { people.hidden = true; window.setTimeout(() => { void watch(); }, 1000); };
    live.onEnded = () => { over(false); again(); };

    const follow = () => {
      if (!live.info || !live.joined) return;
      live.onSession = undefined;
      const doc = live.makeDoc();
      let state = EditorState.create({ doc: live.joined.doc, plugins: [doc.plugin()] });
      let who = '';
      let queued = false;
      let fresh = true;
      const draw = () => {
        queued = false;
        if (live.ended) return;
        const document = leafletDocument(state.doc, where.owner);
        const { root, blobUrl } = show(document, who);
        // What's there is the saved copy, drawn another way.
        if (fresh) { root.replaceChildren(); fresh = false; }
        updatePreview(root, documentToHtml(document), blobUrl);
      };
      const queue = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
      const names = async () => {
        const known = await showPeople(people, live.people, where.session.did);
        const writing = known.filter((p) => p.role === 'editor').map((p) => p.name);
        who = writing.length ? `${new Intl.ListFormat('en').format(writing)} ${writing.length === 1 ? 'is' : 'are'} editing. You can read along.` : 'You can read this document. Only editors can change it.';
        queue();
      };
      live.attach({
        state: () => state,
        dispatch: (tr) => { state = state.apply(tr); if (tr.docChanged) queue(); },
        people: () => { void names(); },
        ended: (why) => {
          // Out of the group, or able to edit now: the page finds out by loading again.
          const reload = !['changed', 'broken', 'cap', 'withdrawn'].includes(why);
          over(reload);
          if (!reload) again();
        },
        save: () => {}, saved: () => {}, cursor: () => {}, connection: () => {}, stopping: () => {},
      });
      queue();
    };
    if (live.info) follow();
    else live.onSession = follow;
    live.onPeople = () => { if (!live.info) void showPeople(people, live.people, where.session.did); };
  };
  void watch();
}
