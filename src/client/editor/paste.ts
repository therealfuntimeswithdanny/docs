import { DOMParser as PMDOMParser, Fragment, Slice, type Node as PMNode } from 'prosemirror-model';
import { Plugin, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { endUndoGroup } from './history.ts';
import { schema } from './schema.ts';

// Clipboard and drag-and-drop: image files upload into blocks at the cursor
// (or drop point), Markdown source converts to formatting, and pasted HTML is
// cleaned up. Images from other sites get copied into the person's own PDS.

export type EmbedForLink = (url: string) => PMNode | Promise<PMNode | undefined> | undefined;
export type PasteDeps = {
  uploadImages: (files: File[], pos: number, replaceSelection: boolean) => void;
  // Given a pasted link on an empty line, the embed it should become (or a
  // promise of one, if it has to be looked up). Left out when embeds are off.
  embedForLink?: EmbedForLink;
};

const mediaFiles = (data: DataTransfer | null) => [...(data?.files || [])]
  .filter((file) => file.type.startsWith('image/') || file.type.startsWith('video/'));

// Markdown sniffing: block markers at line starts, links, or inline
// emphasis/code. Conservative so ordinary prose isn't converted.
export const looksLikeMarkdown = (text: string): boolean => (
  /^ {0,3}#{1,6} \S/m.test(text)
  || /^ {0,3}```/m.test(text)
  || /^ {0,3}(?:[-+*]|\d{1,9}[.)]) \S/m.test(text)
  || /^ {0,3}> ?\S/m.test(text)
  || /^ {0,3}(?:[-*_]\s*){3,}$/m.test(text)
  || /\[[^\]\n]+\]\((?:https?:\/\/|mailto:)[^)\s]+\)/.test(text)
  || /(^|[\s(])\*\*[^*\n]+\*\*/.test(text)
  || /(^|[\s(])__[^_\n]+__/.test(text)
  || /`[^`\n]+`/.test(text)
);

// Turn foreign HTML into what the schema understands: tables become one
// paragraph per row, <img> becomes an image block that copies itself in,
// scripts and styling go away.
export const cleanPastedHtml = (html: string): string => {
  const template = document.createElement('template');
  template.innerHTML = html;
  const root = template.content;
  root.querySelectorAll('script, style, template, iframe, object, embed, svg, meta, link, noscript').forEach((node) => node.remove());
  // Pass-through blocks carry raw Leaflet JSON; never accept them from the
  // clipboard, where any web page could have put one.
  root.querySelectorAll('[data-pm-node="unsupported"]').forEach((node) => node.remove());
  root.querySelectorAll('table').forEach((table) => {
    const fragment = document.createDocumentFragment();
    table.querySelectorAll('tr').forEach((row) => {
      const cells = [...row.querySelectorAll('th, td')].map((cell) => (cell.textContent || '').trim()).filter(Boolean);
      if (!cells.length) return;
      const paragraph = document.createElement('p');
      paragraph.textContent = cells.join('\t');
      fragment.append(paragraph);
    });
    table.replaceWith(fragment);
  });
  root.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || '';
    if (img.closest('[data-pm-node]')) return;
    if (!/^(https?:\/\/|data:image\/)/i.test(src)) { img.remove(); return; }
    const block = document.createElement('div');
    block.setAttribute('data-pm-node', 'image');
    block.setAttribute('data-attrs', JSON.stringify({ remoteSrc: src, alt: img.getAttribute('alt') || '' }));
    img.replaceWith(block);
  });
  const container = document.createElement('div');
  container.append(root);
  return container.innerHTML;
};

const markdownSlice = async (text: string): Promise<Slice | undefined> => {
  try {
    const { marked } = await import('marked');
    const html = cleanPastedHtml(await marked.parse(text));
    const container = document.createElement('div');
    container.innerHTML = html;
    return PMDOMParser.fromSchema(schema).parseSlice(container);
  } catch {
    return undefined;
  }
};

// A link to a post or video, pasted on an empty line, goes in as a link and
// then turns into its embed: one undo gives the link back, and a link that
// can't be looked up just stays.
const pasteEmbed = (view: EditorView, url: string, embedForLink: EmbedForLink): boolean => {
  const { $from, empty } = view.state.selection;
  if (!empty || $from.depth !== 1 || $from.parent.type !== schema.nodes.paragraph || $from.parent.content.size) return false;
  if (!/^https?:\/\/\S+$/i.test(url)) return false;
  const embed = embedForLink(url);
  if (!embed) return false;
  const at = $from.before();
  const link = view.state.tr.insert(at + 1, schema.text(url, [schema.marks.link.create({ href: url })])).scrollIntoView();
  view.dispatch(link);
  view.dispatch(endUndoGroup(view.state));

  const convert = (node: PMNode | undefined) => {
    if (!node || view.isDestroyed) return;
    // The line may have moved, or been edited, while the post was looked up.
    let pos = -1;
    view.state.doc.forEach((block, offset) => {
      if (block.type !== schema.nodes.paragraph || block.textContent !== url || block.childCount !== 1) return;
      if (!schema.marks.link.isInSet(block.firstChild!.marks)) return;
      if (pos < 0 || Math.abs(offset - at) < Math.abs(pos - at)) pos = offset;
    });
    if (pos < 0) return;
    // Anything typed elsewhere while waiting is an undo step of its own.
    view.dispatch(endUndoGroup(view.state));
    const end = pos + url.length + 2;
    const { from } = view.state.selection;
    const cursorOnLine = from >= pos && from <= end;
    const tr = view.state.tr.replaceWith(pos, end, node);
    const after = pos + node.nodeSize;
    if (tr.doc.resolve(after).nodeAfter?.type !== schema.nodes.paragraph) tr.insert(after, schema.nodes.paragraph.create());
    if (cursorOnLine) tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView();
    view.dispatch(tr);
    view.dispatch(endUndoGroup(view.state));
  };
  if (embed instanceof Promise) void embed.then(convert, () => {});
  else convert(embed);
  return true;
};

export const pastePlugin = (deps: PasteDeps) => new Plugin({
  props: {
    transformPastedHTML: (html) => cleanPastedHtml(html),
    handlePaste(view, event) {
      const data = event.clipboardData;
      const files = mediaFiles(data);
      const text = data?.getData('text/plain') || '';
      const html = data?.getData('text/html') || '';
      // A copied image carries the file plus some HTML pointing at it; the
      // file is what we want. Text with files (a copied document) wins.
      if (files.length && !text.trim()) {
        deps.uploadImages(files, view.state.selection.from, true);
        return true;
      }
      if (deps.embedForLink && pasteEmbed(view, text.trim(), deps.embedForLink)) return true;
      const parent = view.state.selection.$from.parent.type.name;
      if (!html && text && parent !== 'code_block' && parent !== 'title' && looksLikeMarkdown(text)) {
        void markdownSlice(text).then((slice) => {
          if (!slice) { view.dispatch(view.state.tr.insertText(text)); return; }
          view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
        });
        return true;
      }
      return false;
    },
    handleDrop(view, event, _slice, moved) {
      if (moved) return false;
      const files = mediaFiles(event.dataTransfer);
      if (!files.length) return false;
      const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
      const pos = coords?.pos ?? view.state.selection.from;
      deps.uploadImages(files, pos, false);
      event.preventDefault();
      return true;
    },
  },
});

// Insert block nodes at a position inside text: the paragraph splits around
// them (like Docs inserting an image mid-sentence). Returns the position of
// the first inserted node.
export const insertBlocksAt = (view: EditorView, pos: number, blocks: PMNode[], replaceSelection = false): number => {
  let tr = view.state.tr;
  if (replaceSelection && !view.state.selection.empty) {
    tr = tr.deleteSelection();
    pos = tr.selection.from;
  }
  const $pos = tr.doc.resolve(pos);
  const titleArea = $pos.node(1)?.type.name === 'title';
  let insertAt: number;
  if ($pos.depth === 0 || titleArea) {
    insertAt = titleArea ? tr.doc.child(0).nodeSize : pos;
  } else if ($pos.parent.isTextblock && $pos.depth === 1) {
    const parent = $pos.parent;
    if (parent.content.size === 0) {
      tr.delete($pos.before(), $pos.after());
      insertAt = $pos.before();
    } else if ($pos.parentOffset === 0) {
      insertAt = $pos.before();
    } else if ($pos.parentOffset === parent.content.size) {
      insertAt = $pos.after();
    } else {
      tr.split(pos);
      insertAt = pos + 1;
    }
  } else {
    // Inside a list, table or other nested structure: go after the top block.
    insertAt = $pos.after(1);
  }
  tr.insert(insertAt, Fragment.from(blocks));
  const after = insertAt + blocks.reduce((size, node) => size + node.nodeSize, 0);
  const next = tr.doc.resolve(after).nodeAfter;
  if (!next) tr.insert(after, schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(after + 1, tr.doc.content.size))));
  view.dispatch(tr.scrollIntoView());
  return insertAt;
};
