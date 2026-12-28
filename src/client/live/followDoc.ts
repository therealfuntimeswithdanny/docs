import { EditorState } from 'prosemirror-state';
import { leafletDocument } from '../editor/leaflet.ts';
import { documentToHtml, updatePreview } from '../editor/preview.ts';
import { documents } from './doc.ts';
import { type DocPointers, mountDocPointers } from './docPointers.ts';
import { followLive, type Following } from './follow.ts';

// A document someone can only read, as others write it.
export function followDocument({ show, blobUrl, ...following }: Following & {
  // It's about to be drawn: says where.
  show: (title: string, who: string) => HTMLElement;
  blobUrl: (cid: string) => Promise<string | undefined>;
}) {
  followLive({
    ...following, kind: documents, noun: 'document',
    begin: (live, changed) => {
      const doc = live.makeDoc();
      let state = EditorState.create({ doc: live.joined!.doc, plugins: [doc.plugin()] });
      let fresh = true;
      // Over the page as it's drawn here: its title, then a part for each block.
      let pointers: DocPointers | undefined;
      return {
        view: { state: () => state, dispatch: (tr) => { state = state.apply(tr); if (tr.docChanged) { pointers?.carry(tr.mapping); changed(); } } },
        draw: (who) => {
          const document = leafletDocument(state.doc, following.where.owner);
          const root = show(String(document.title), who);
          // What's there is the saved copy, drawn another way.
          if (fresh) { root.replaceChildren(); fresh = false; }
          updatePreview(root, documentToHtml(document), blobUrl);
          pointers ??= mountDocPointers({ root: root.parentElement!, doc: () => state.doc, element: (index) => root.children[index] as HTMLElement | undefined });
          pointers.place();
        },
        cursor: (cursor) => pointers?.show(cursor),
        people: (ids) => pointers?.keep(ids),
      };
    },
  });
}
