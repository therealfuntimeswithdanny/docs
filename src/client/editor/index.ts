import { alertDialog, confirmDialog, confirmSignOut, confirmUnsavedSignOut, promptDialog, toast } from '../dialog.ts';
import { wireAccountMenu } from '../accountMenu.ts';
import { inDemo, saidInDemo } from '../demo/state.ts';
import { dropCursor } from 'prosemirror-dropcursor';
import { gapCursor } from 'prosemirror-gapcursor';
import { closeHistory, history, redoDepth, undoDepth } from 'prosemirror-history';
import { Fragment, Slice, type Node as PMNode } from 'prosemirror-model';
import { liftListItem, sinkListItem } from 'prosemirror-schema-list';
import { AllSelection, EditorState, NodeSelection, Plugin, TextSelection, type Command, type Transaction } from 'prosemirror-state';
import {
  addColumnAfter, addColumnBefore, addRowAfter, addRowBefore, deleteColumn, deleteRow, deleteTable,
  isInTable, selectedRect, tableEditing,
} from 'prosemirror-tables';
import { EditorView } from 'prosemirror-view';
import { APP_NAME } from '../config.ts';
import { copyOfRecord } from '../copy.ts';
import { ChangedElsewhere, type Kept, setAside as setAsideFor, watchElsewhere } from '../elsewhere.ts';
import { APP_PATH, DOCS_PATH, documentPath, takeNewDocumentFolder } from '../routes.ts';
import { deleteTemplate, leaveDeleted, saveAsTemplate, saveTemplateCopy, templateBackupKey } from '../templates/actions.ts';
import { createFillBar, forgetFill, shouldFill } from '../templates/fill.ts';
import { cleanDescription, parseTemplateUri, templatePath } from '../../shared/templates.ts';
import { createFolder, createTag, docFolder, docTags, folderAncestors, folderFrom, nextTagColor, showFolderPicker, showTagPicker, tagChip, tagFrom, type Folder, type Tag } from '../organize.ts';
import { draftEscapeHtml } from '../html.ts';
import { createTid, errorMessage, PermissionError, RECORD_BYTE_BUDGET, type DocsStore } from '../store.ts';
import { documentBlanks, fillKey, fillPlugin, goToBlank, stopFilling } from './blanks.ts';
import {
  buildMenubar, isMac, keyLabel, MENUS, renderShortcutList, showContextMenu, showTablePicker, templateMenus, withEmbedMenu, withoutMenuItem, type MenuState,
} from './chrome.ts';
import { featureOn } from '../features.ts';
import {
  clearFormatting, currentAlignment, currentBlockKind, editorKeymap, insertBlock, insertTable,
  linkAtSelection, markActive, markdownInputRules, moveBlock, selectedParagraphs, setAlignment, setBlock, setLink,
  setParagraphFormat, tableColumnAlign, tableToggle, toggle, type BlockKind,
} from './commands.ts';
import { COPIED_AUTOSAVES, copyVersions } from './copyVersions.ts';
import { hydrateIcons, iconPng } from '../icons/kit.ts';
import { canInsertIcon, iconControlsPlugin, iconSuggestPlugin, openIconPicker } from './icons.ts';
import { documentToDocx, documentToHtmlPage, documentToMarkdown, download, drawIcons, fileName } from './export.ts';
import { HISTORY_LIMIT, historyPlugins, redoCommand, restoreHistory, serializeHistory, undoCommand } from './history.ts';
import { docFromLeaflet, docTitle, leafletBlocksFromDoc, leafletDocument } from './leaflet.ts';
import { editorMarkup } from './markup.ts';
import { fetchRemoteImage, UploadRegistry } from './media.ts';
import { bubblePlugin, mentionPlugin, slashMenuPlugin, type SlashItem } from './menus.ts';
import { focusAtomField, nodeViews, type EditorContext } from './nodeViews.ts';
import { insertBlocksAt, pastePlugin, type EmbedForLink } from './paste.ts';
import {
  findKey, findPlugin, placeholderPlugin, replaceFindMatch, selectFindMatch, setFind, tableAlignPlugin,
} from './plugins.ts';
import { documentToHtml, hydratePreviewImages, updatePreview } from './preview.ts';
import {
  BSKY_POST_LINK, mastodonFrom, postUrl, SERVICES, socialEmbedFrom, type SocialEmbed,
} from '../../shared/embeds.ts';
import type { LineHeight } from './leafletFormat.ts';
import { schema } from './schema.ts';
import { commentsPlugin, createCommentsPanel } from './comments.ts';
import { fileToHtml, importTitle } from './importer.ts';
import { createShare } from './share.ts';
import type { Access } from '../groups/peopleList.ts';
import { ChangedError } from '../groups/store.ts';
import { fileRef, movedTo } from '../groups/refs.ts';
import { maySharePeople, shareDocument } from '../groups/shareDocument.ts';
import { hiddenActions, groupChrome, type GroupFile } from '../groups/chrome.ts';
import { changeTo, isRemote, keepSelection, liveTableEditing, repairFirst, type DocShape } from '../live/doc.ts';
import { cursorsButton } from '../live/cursors.ts';
import { docMouse, type DocPointers, mountDocPointers } from '../live/docPointers.ts';
import { endedNotice } from '../live/notice.ts';
import { joinWhenOpened, leaveWhenAlone, ownEnded, type OwnFile, showDevices } from '../live/own.ts';
import { cursorsPlugin, keepCursors, showCursor, showPeople } from '../live/presence.ts';
import { createSpellcheck } from './spellcheck.ts';
import { adoptOldDictionary } from '../spelling.ts';
import { createVersionHistory, VERSION_INTERVAL_MS } from './versions.ts';

const SYNC_INTERVAL_MS = 15000;
// The Format menu's line spacing items and the spacing each sets (see schema.ts).
const LINE_SPACING_ITEMS: Record<string, LineHeight> = { lineSpacingDefault: null, lineSpacing115: 115, lineSpacing15: 150, lineSpacingDouble: 200 };
const OUTLINE_PREF_KEY = 'docs:editor-outline';

export type EditorPageOptions = {
  root: HTMLElement;
  store: DocsStore;
  rkey: string;
  avatarUrl?: string;
  accountLabel?: string;
  onSignOut: () => void;
  // A file to import into this (new) document as soon as it opens.
  importFile?: File;
  // The record is a template (cc.coffeencode.docs.template), not a document.
  // It has no sharing, comments, folder, tags or version history here;
  // publishing is on the template's own page.
  template?: boolean;
  // A file that belongs to a group (groups/file.ts).
  group?: GroupFile;
  // One of your own, which may be open on another of your devices (live/own.ts).
  own?: OwnFile<DocShape>;
};

export async function mountEditor({ root, store, rkey, avatarUrl, accountLabel, onSignOut, importFile: fileToImport, template: isTemplate = false, group, own }: EditorPageOptions) {
  const did = store.did;
  root.innerHTML = editorMarkup;
  const page = root.querySelector<HTMLElement>('[data-doc-editor]')!;
  // Sharing is a beta feature. Switched off, the Share menu item is gone and
  // the Share button shows only on a document that's already shared, so it
  // can still be unshared; its public copy keeps up with each save.
  const sharingOn = !isTemplate && (!group || group.document?.mine === true) && featureOn('docSharing');
  // A document shared with people one by one. Folders, tags and public copies
  // are in your own space, not in the document's.
  const shared = group?.document;
  const personal = shared?.personal ?? store;
  // Whether social embeds and icons can be added (their stage in
  // app.config.json); ones in a document always show.
  const embedsOn = featureOn('socialEmbeds');
  const iconsOn = featureOn('icons');
  page.querySelector<HTMLElement>('[data-action="icon"]')!.hidden = !iconsOn;
  const shareButton = page.querySelector<HTMLElement>('.doc-bar__share[data-action="share"]');
  if (shareButton) shareButton.hidden = !sharingOn && !shared?.mine;
  const publishingOn = !isTemplate && (!group || group.document?.mine === true) && featureOn('publishing');
  const templatesOn = !isTemplate && !group && featureOn('templates');
  if (group) groupChrome(page, group);
  // Set when others can edit this at the same time (live/session.ts).
  const together = group?.live ?? own?.live;
  const live = together?.session;
  const readRecord = () => (isTemplate ? store.getTemplate('document', rkey) : store.getDocument(rkey));
  const writeRecord = (record: Record<string, unknown>) => (isTemplate ? store.putTemplate('document', rkey, record) : store.putDocument(rkey, record));
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => page.querySelector<T>(selector);

  const statusEl = $('[data-doc-status]')!;
  const workspace = $('[data-doc-workspace]')!;
  const mount = $('[data-editor-mount]')!;
  const toolbar = $('[data-doc-toolbar]')!;
  const menubar = $('[data-doc-menubar]')!;
  const previewEl = $('[data-doc-preview]')!;
  const printEl = $('[data-doc-print]')!;

  // The status line is cut off when long; its tooltip has the whole message.
  const setStatus = (said: string) => { const text = inDemo() ? saidInDemo(said) : said; statusEl.textContent = text; statusEl.title = text; };
  const barTitle = $<HTMLInputElement>('[data-doc-bar-title]');
  const outlineEl = $('[data-doc-outline]');
  const outlineList = $('[data-outline-list]');
  const wordCountEl = $<HTMLButtonElement>('[data-doc-wordcount]');
  const wordCountDialog = $<HTMLDialogElement>('[data-wordcount-dialog]');
  const shortcutsDialog = $<HTMLDialogElement>('[data-shortcuts-dialog]');
  const importInput = $<HTMLInputElement>('[data-doc-import-file]');
  const blockStyle = $<HTMLSelectElement>('[data-block-style]');
  const avatar = $<HTMLImageElement>('[data-doc-avatar]');
  const accountButton = $<HTMLButtonElement>('[data-doc-account]');

  if (avatar && avatarUrl) {
    avatar.src = avatarUrl;
    avatar.hidden = false;
    $('[data-doc-avatar-placeholder]')?.setAttribute('hidden', '');
  }
  if (accountButton) {
    wireAccountMenu(accountButton, {
      accountLabel,
      onSignOut: () => {
        // Until the document has opened (or if it couldn't), there's nothing to save.
        if (view && unsaved()) {
          setStatus('Saving before you sign out…');
          void sync(true).then(onSignOut, async () => { if (await confirmUnsavedSignOut()) onSignOut(); });
          return;
        }
        void confirmSignOut(accountLabel).then((ok) => { if (ok) onSignOut(); });
      },
    });
  }

  const state = {
    createdAt: undefined as string | undefined,
    version: 0,
    savedVersion: -1,
    syncing: false,
    // Set once the person deletes the document: nothing saves after that.
    deleted: false,
    // While it moves to a space of its own, so it can be shared with people:
    // nothing changes it or saves it.
    moving: false,
    exists: false,
    // Where the document is filed: a folder and tags, by record key.
    folder: undefined as string | undefined,
    tags: [] as string[],
    // A template's own fields, which the editor doesn't show but every save
    // has to keep.
    templateFields: {} as Record<string, unknown>,
  };
  // Something here isn't in the saved copy yet. Together with others, that's
  // everyone's changes: one of the pages saves for all of them.
  const unsaved = () => (live ? live.unsaved : state.version !== state.savedVersion);

  // --- Blob display ---
  const uploads = new UploadRegistry(async (file) => {
    const blob = await store.uploadBlob(file);
    await together?.uploads.add(blob);
    return blob;
  });
  const blobUrlForCid = (cid: string) => {
    const local = uploads.blobUrls.get(cid);
    return local ? Promise.resolve(local) : store.blobUrl(cid);
  };
  // On screen, an image that's public on your repo loads through atCDN
  // (store.imageUrl). Videos, printing and downloads keep blobUrlForCid.
  const displayUrlForCid = (cid: string, element?: Element) => {
    const local = uploads.blobUrls.get(cid);
    if (local) return Promise.resolve(local);
    return element && element.tagName !== 'IMG' ? store.blobUrl(cid) : store.imageUrl(cid);
  };
  const blobUrl = (blob: unknown) => {
    const { ref, mimeType } = (blob || {}) as { ref?: { $link?: unknown }; mimeType?: unknown };
    const cid = ref?.$link;
    if (typeof cid !== 'string') return Promise.resolve(undefined);
    return typeof mimeType === 'string' && mimeType.startsWith('image/') ? displayUrlForCid(cid) : blobUrlForCid(cid);
  };

  // --- Editor ---
  const pickFile = (accept: string, multiple = false) => new Promise<File[]>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.addEventListener('change', () => resolve([...(input.files || [])]));
    input.click();
  });

  // Assigned once the document has loaded; undefined until then (or if it can't open).
  let view: EditorView;
  const dispatchCommand = (command: Command) => {
    const ok = command(view.state, view.dispatch, view);
    view.focus();
    return ok;
  };

  // Images and videos (pasted, dropped or picked) upload as blobs.
  const uploadImages = (files: File[], pos: number, replaceSelection: boolean) => {
    const nodes = files.map((file) => (file.type.startsWith('video/')
      ? schema.nodes.video.create({ uploadId: uploads.start('video', file), playback: 'controls' })
      : schema.nodes.image.create({ uploadId: uploads.start('image', file) })));
    if (nodes.length) insertBlocksAt(view, pos, nodes, replaceSelection);
  };
  const setNodeAttrsWhere = (match: (node: PMNode) => boolean, attrs: (node: PMNode) => Record<string, unknown>, addToHistory = false) => {
    const tr = view.state.tr;
    view.state.doc.descendants((node, pos) => {
      if (match(node)) tr.setNodeMarkup(pos, null, { ...node.attrs, ...attrs(node) });
      return !node.isAtom;
    });
    if (!tr.docChanged) return;
    if (!addToHistory) tr.setMeta('addToHistory', false);
    view.dispatch(tr);
  };

  uploads.onChange((entry) => {
    if (!view || entry.status !== 'done' || !entry.result) return;
    const result = entry.result;
    setNodeAttrsWhere((node) => node.attrs.uploadId === entry.id, () => ({
      blob: result.blob, width: result.width, height: result.height, uploadId: null,
    }));
  });

  // Patch nodes whose uploads already finished (redo can bring a placeholder
  // back) and start copying images pasted from other sites.
  const sourcesIn = (doc: PMNode) => {
    const found = new Set<string>();
    doc.descendants((node) => { if (node.type === schema.nodes.image && node.attrs.remoteSrc && !node.attrs.blob) found.add(node.attrs.remoteSrc); return !node.isAtom; });
    return found;
  };
  // Together with others, only whoever pasted an image copies it.
  const pasted = new Set<string>();
  const notePasted = (before: PMNode) => {
    const now = sourcesIn(view.state.doc);
    if (!now.size) return;
    const old = sourcesIn(before);
    for (const src of now) if (!old.has(src)) pasted.add(src);
  };
  const reconcileMedia = () => {
    const finished: string[] = [];
    const remote: Array<{ src: string }> = [];
    view.state.doc.descendants((node) => {
      if (node.attrs.uploadId) {
        const entry = uploads.get(node.attrs.uploadId);
        if (entry?.status === 'done') finished.push(entry.id);
      } else if (node.type === schema.nodes.image && node.attrs.remoteSrc && !node.attrs.blob && (!live || pasted.has(node.attrs.remoteSrc))) {
        remote.push({ src: node.attrs.remoteSrc });
      }
      return !node.isAtom;
    });
    for (const id of finished) {
      const result = uploads.get(id)!.result!;
      setNodeAttrsWhere((node) => node.attrs.uploadId === id, () => ({ blob: result.blob, width: result.width, height: result.height, uploadId: null }));
    }
    for (const { src } of remote) {
      const id = uploads.start('image', () => fetchRemoteImage(src));
      setNodeAttrsWhere((node) => node.type === schema.nodes.image && node.attrs.remoteSrc === src && !node.attrs.uploadId, () => ({ uploadId: id, remoteSrc: null }));
    }
  };
  uploads.onChange((entry) => {
    if (entry.status !== 'error' || !view) return;
    if (/copy the image/i.test(entry.error || '')) setStatus(entry.error || 'An image could not be copied.');
  });

  const resolveBskyPostRef = async (input: string): Promise<{ uri: string; cid: string }> => {
    let uri = input.trim();
    const web = uri.match(/^https?:\/\/(?:www\.)?bsky\.app\/profile\/([^/]+)\/post\/([a-zA-Z0-9._~:-]+)/);
    if (web) {
      const profile: { did?: string } = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(web[1])}`)
        .then(async (response): Promise<{ did?: string }> => (response.ok ? await response.json() as { did?: string } : {}));
      if (!profile.did) throw new Error(`Could not resolve the Bluesky account "${web[1]}".`);
      uri = `at://${profile.did}/app.bsky.feed.post/${web[2]}`;
    }
    if (!/^at:\/\/did:[a-z0-9]+:[a-zA-Z0-9._:%-]+\/app\.bsky\.feed\.post\/[a-zA-Z0-9._~:-]+$/.test(uri)) {
      throw new Error('Use a bsky.app post link or an at:// post URI.');
    }
    const posts: { posts?: Array<{ cid?: string }> } = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts?uris=${encodeURIComponent(uri)}`)
      .then(async (response): Promise<{ posts?: Array<{ cid?: string }> }> => (response.ok ? await response.json() as { posts?: Array<{ cid?: string }> } : {}));
    const cid = posts.posts?.[0]?.cid;
    if (!cid) throw new Error('That Bluesky post could not be found.');
    return { uri, cid };
  };

  // Any site can have an address shaped like a Mastodon post's, so ask the
  // server itself whether it is one (and a public one).
  const mastodonPostExists = async (url: string): Promise<boolean> => {
    try {
      const response = await fetch(`${new URL(url).origin}/api/oembed?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(8000), credentials: 'omit' });
      if (!response.ok) return false;
      const { html } = await response.json() as { html?: unknown };
      return typeof html === 'string' && html.includes('mastodon-embed');
    } catch { return false; }
  };

  // The embed a pasted link turns into (see paste.ts).
  const embedForLink: EmbedForLink = (url) => {
    if (BSKY_POST_LINK.test(url)) return resolveBskyPostRef(url).then((ref) => schema.nodes.bsky_post.create({ url, ...ref }));
    const node = (social: SocialEmbed) => schema.nodes.embed.create({ service: social.service, url: postUrl(social) });
    const social = socialEmbedFrom(url);
    if (social) return node(social);
    const mastodon = mastodonFrom(url);
    return mastodon && mastodonPostExists(postUrl(mastodon)).then((found) => (found ? node(mastodon) : undefined));
  };

  const ctx: EditorContext = {
    uploads,
    together: Boolean(live),
    blobUrl,
    blobCopy: (blob) => {
      const cid = (blob as { ref?: { $link?: unknown } } | null)?.ref?.$link;
      return typeof cid === 'string' ? blobUrlForCid(cid) : Promise.resolve(undefined);
    },
    pickFile: async (accept) => (await pickFile(accept))[0],
    startImageUpload: (file, pos) => {
      if (pos === undefined) { uploadImages([file], view.state.selection.from, true); return; }
      const node = view.state.doc.nodeAt(pos);
      if (node?.type !== schema.nodes.image) return;
      view.dispatch(view.state.tr.setNodeMarkup(pos, null, { ...node.attrs, uploadId: uploads.start('image', file), blob: null, remoteSrc: null }));
    },
    startVideoUpload: (file, pos) => {
      if (pos === undefined) { uploadImages([file], view.state.selection.from, true); return; }
      const node = view.state.doc.nodeAt(pos);
      if (node?.type !== schema.nodes.video) return;
      view.dispatch(view.state.tr.setNodeMarkup(pos, null, { ...node.attrs, uploadId: uploads.start('video', file), blob: null, url: '' }));
    },
    resolveBskyPostRef,
    mastodonPostExists,
  };

  // --- Spellcheck (the personal dictionary is the shared cc.coffeencode.dictionary record) ---
  adoptOldDictionary(store.did);
  const spell = createSpellcheck({
    did: store.did,
    loadRemoteDictionary: () => store.getDictionary(),
    saveRemoteDictionary: (merge) => store.updateDictionary(merge),
  });

  // --- Actions (menus, toolbar, shortcuts) ---
  const insertAtom = (type: keyof typeof schema.nodes, attrs?: Record<string, unknown>) => {
    const node = schema.nodes[type].create(attrs);
    if (!insertBlock(node)(view.state, view.dispatch)) return;
    const pos = view.state.selection instanceof NodeSelection ? view.state.selection.from : -1;
    if (pos >= 0) window.setTimeout(() => focusAtomField(view, pos));
  };
  const promptLink = async () => {
    const current = linkAtSelection(view.state);
    const url = await promptDialog(current ? 'Leave it empty to remove the link.' : 'Where should the link go?', current || 'https://', { title: current ? 'Edit link' : 'Add link', confirmLabel: current ? 'Save' : 'Add link', placeholder: 'https://', inputMode: 'url' });
    if (url === null) { view.focus(); return; }
    if (!url.trim() || url.trim() === 'https://') {
      if (current) dispatchCommand(setLink(''));
      else view.focus();
      return;
    }
    dispatchCommand(setLink(url));
  };
  const openTablePicker = (anchor?: DOMRect) => {
    const rect = anchor || toolbar.querySelector('[data-action="table"]')?.getBoundingClientRect() || toolbar.getBoundingClientRect();
    showTablePicker(rect, (rows, columns) => dispatchCommand(insertTable(rows, columns)));
  };

  let previewOpen = false;
  // Below 900px the outline and side panels float over the page instead of
  // sitting beside it, so the outline starts closed there.
  const narrow = window.matchMedia('(max-width: 899px)');
  let outlineOpen = !narrow.matches && (() => { try { return localStorage.getItem(OUTLINE_PREF_KEY) === 'on'; } catch { return false; } })();
  const versionsPanel = $('[data-doc-versions]');
  const showVersions = (open: boolean) => {
    if (open) versions.openPanel(); else if (versionsPanel && !versionsPanel.hidden) versions.closePanel();
    page.querySelector('[data-action="versionHistory"]')?.setAttribute('aria-pressed', String(open));
  };

  const findBar = $('[data-find-bar]');
  const findInput = findBar?.querySelector<HTMLInputElement>('[data-find-input]');
  const replaceInput = findBar?.querySelector<HTMLInputElement>('[data-replace-input]');
  const openFind = (withReplace: boolean) => {
    if (!findBar || !findInput) return;
    findBar.hidden = false;
    findBar.querySelector<HTMLElement>('[data-replace-row]')!.hidden = !withReplace;
    const { from, to, empty } = view.state.selection;
    if (!empty) findInput.value = view.state.doc.textBetween(from, to, ' ').slice(0, 200);
    view.dispatch(setFind(view.state, { query: findInput.value }));
    findInput.focus();
    findInput.select();
  };
  const closeFind = () => {
    if (!findBar) return;
    findBar.hidden = true;
    view.dispatch(setFind(view.state, { query: '' }));
    view.focus();
  };

  const tableCommand = (command: Command): Command => (s, d, v) => {
    if (!isInTable(s)) return false;
    if (live && d && v) { repairFirst(s, d); return command(v.state, d, v); }
    return command(s, d, v);
  };
  const blockActions: Record<string, BlockKind> = {
    paragraph: 'paragraph', heading1: 'heading1', heading2: 'heading2', heading3: 'heading3',
    bulletList: 'bullet_list', orderedList: 'ordered_list', quote: 'blockquote', codeBlock: 'code_block',
  };
  const commands: Record<string, Command> = {
    undo: undoCommand,
    redo: redoCommand,
    bold: toggle(schema.marks.strong),
    italic: toggle(schema.marks.em),
    underline: toggle(schema.marks.underline),
    strike: toggle(schema.marks.strike),
    highlight: toggle(schema.marks.highlight),
    code: toggle(schema.marks.code),
    clear: clearFormatting,
    alignLeft: setAlignment('left'),
    alignCenter: setAlignment('center'),
    alignRight: setAlignment('right'),
    alignJustify: setAlignment('justify'),
    firstLineIndent: setParagraphFormat({ indent: true }),
    lineSpacingDefault: setParagraphFormat({ lineHeight: LINE_SPACING_ITEMS.lineSpacingDefault }),
    lineSpacing115: setParagraphFormat({ lineHeight: LINE_SPACING_ITEMS.lineSpacing115 }),
    lineSpacing15: setParagraphFormat({ lineHeight: LINE_SPACING_ITEMS.lineSpacing15 }),
    lineSpacingDouble: setParagraphFormat({ lineHeight: LINE_SPACING_ITEMS.lineSpacingDouble }),
    indent: sinkListItem(schema.nodes.list_item),
    outdent: liftListItem(schema.nodes.list_item),
    moveUp: moveBlock(-1),
    moveDown: moveBlock(1),
    rowAbove: tableCommand(addRowBefore),
    rowBelow: tableCommand(addRowAfter),
    colLeft: tableCommand(addColumnBefore),
    colRight: tableCommand(addColumnAfter),
    deleteRow: tableCommand(deleteRow),
    deleteCol: tableCommand(deleteColumn),
    deleteTable: tableCommand(deleteTable),
    colAlignLeft: tableColumnAlign('left'),
    colAlignCenter: tableColumnAlign('center'),
    colAlignRight: tableColumnAlign('right'),
    headerRow: tableToggle('headerRow'),
    borders: tableToggle('borders'),
    striped: tableToggle('striped'),
    selectAll: (s, d) => { if (d) d(s.tr.setSelection(new AllSelection(s.doc))); return true; },
  };
  for (const [id, kind] of Object.entries(blockActions)) commands[id] = setBlock(kind);
  commands.divider = (s, d) => insertBlock(schema.nodes.horizontal_rule.create())(s, d);

  const runExport = async (label: string, work: () => Promise<void>) => {
    setStatus(`Preparing ${label}…`);
    try {
      await work();
      setStatus(`Downloaded ${label}.`);
    } catch (error) {
      setStatus(`Could not create the ${label}: ${errorMessage(error)}`);
    }
  };
  const printDocument = () => {
    // The print view is the preview rendering, so it matches what you see.
    printEl.innerHTML = documentToHtml(serializeDocument());
    hydratePreviewImages(printEl, blobUrlForCid);
    const images = [...printEl.querySelectorAll('img')];
    const ready = Promise.race([
      Promise.all(images.map((img) => new Promise<void>((resolve) => {
        if (img.complete && img.src) resolve();
        else { img.addEventListener('load', () => resolve(), { once: true }); img.addEventListener('error', () => resolve(), { once: true }); }
      }))),
      new Promise((resolve) => window.setTimeout(resolve, 4000)),
    ]);
    void Promise.all([ready, hydrateIcons(printEl)]).then(() => window.print());
  };

  // --- Folder and tags ---
  // The person's folders and tags load in the background; the pickers wait
  // for them. Filing a document saves it like an edit does.
  const folders = new Map<string, Folder>();
  const tags = new Map<string, Tag>();
  const folderButton = $<HTMLButtonElement>('[data-doc-folder]');
  const folderName = $('[data-doc-folder-name]');
  const tagButton = $<HTMLButtonElement>('[data-doc-tag-button]');
  const tagList = $('[data-doc-tags]');
  let organizeLoad: Promise<void> | undefined;
  const loadOrganize = () => {
    organizeLoad ??= Promise.all([personal.listFolders(), personal.listTags()]).then(([folderRecords, tagRecords]) => {
      for (const folder of folderRecords.map(folderFrom)) folders.set(folder.rkey, folder);
      for (const tag of tagRecords.map(tagFrom)) tags.set(tag.rkey, tag);
      renderOrganize();
    }, (error) => {
      organizeLoad = undefined;
      throw error;
    });
    return organizeLoad;
  };
  const renderOrganize = () => {
    const path = folderAncestors(folders, state.folder);
    const folder = path[path.length - 1];
    if (folderName) {
      folderName.textContent = folder?.name || '';
      folderName.hidden = !folder;
    }
    if (folderButton) {
      folderButton.title = folder ? `In ${path.map((f) => f.name).join(' › ')}. Move to another folder` : 'Move to folder';
      folderButton.setAttribute('aria-label', folder ? `In folder ${folder.name}. Move to another folder` : 'Move to folder');
    }
    if (tagList) {
      tagList.replaceChildren(...state.tags.flatMap((key) => {
        const tag = tags.get(key);
        return tag ? [tagChip(tag, { onRemove: () => setTags(state.tags.filter((t) => t !== key)) })] : [];
      }));
    }
  };
  const fileDocument = () => {
    renderOrganize();
    if (shared) {
      // Only where you keep it: the document is the same for everyone.
      const { folder, tags: chosen } = state;
      filing = filing.then(async () => {
        const entry = await shared.entry;
        if (entry) await fileRef(personal, entry.rkey, { folder, tags: chosen });
      }).catch((error) => setStatus(`Could not save its folder and tags: ${errorMessage(error)}`));
      return;
    }
    // The page that saves does it, and the others show it.
    if (live && own) { elsewhere?.justSet('folder', 'tags'); void live.tell({ folder: state.folder, tags: state.tags }); void saveFiled(); return; }
    markDirty();
    void sync();
  };
  let filing: Promise<void> = Promise.resolve();
  const setTags = (next: string[]) => { state.tags = next; fileDocument(); };
  const openFolderPicker = async () => {
    if (!folderButton) return;
    try { await loadOrganize(); } catch (error) { setStatus(`Folders couldn't load: ${errorMessage(error)}`); return; }
    showFolderPicker(folderButton, {
      folders,
      current: state.folder && folders.has(state.folder) ? state.folder : undefined,
      onPick: (folder) => { state.folder = folder; fileDocument(); },
      onCreate: async (name) => { const folder = await createFolder(personal, name); folders.set(folder.rkey, folder); return folder; },
      onError: (error) => setStatus(errorMessage(error)),
    });
  };
  const openTagPicker = async () => {
    if (!tagButton) return;
    try { await loadOrganize(); } catch (error) { setStatus(`Tags couldn't load: ${errorMessage(error)}`); return; }
    showTagPicker(tagButton, {
      tags: () => [...tags.values()],
      selected: () => new Set(state.tags),
      onToggle: (key, on) => setTags(on ? [...state.tags.filter((t) => t !== key), key] : state.tags.filter((t) => t !== key)),
      onCreate: async (name) => {
        const tag = await createTag(personal, name, nextTagColor([...tags.values()]));
        tags.set(tag.rkey, tag);
        return tag;
      },
      onError: (error) => setStatus(errorMessage(error)),
    });
  };

  let versions: ReturnType<typeof createVersionHistory>;
  let share: ReturnType<typeof createShare>;
  // The Share button is for public links and for people, and either can be off.
  const mayShare = sharingOn || shared?.mine === true || (!group && !isTemplate && maySharePeople());
  let commentsPanel: ReturnType<typeof createCommentsPanel>;
  const actions: Record<string, () => void> = {
    save: () => { void sync(true).catch(() => {}); },
    share: () => share.open(),
    publish: () => void import('../publishing/dialog.ts').then(({ openPublish }) => openPublish({
      store: personal, rkey, currentDocument: serializeDocument, beforePublish: shared?.keepFiles, flush: saveFirst,
    })).catch((error) => setStatus(errorMessage(error))),
    moveToFolder: () => void openFolderPicker(),
    tags: () => void openTagPicker(),
    comments: () => {
      const open = !commentsPanel.isOpen;
      if (open) showVersions(false);
      commentsPanel.open(open);
      if (open) void commentsPanel.load();
    },
    saveVersion: async () => {
      const name = await promptDialog('Leave it empty to save it without a name.', '', { title: 'Name this version', confirmLabel: 'Save version' });
      if (name === null) return;
      setStatus('Saving version…');
      void versions.save('manual', name.trim() || undefined)
        .then(() => setStatus(`Saved version${name.trim() ? ` “${name.trim()}”` : ''}.`))
        .catch((error) => setStatus(errorMessage(error)));
    },
    versionHistory: () => {
      const open = versionsPanel?.hidden !== false;
      if (open) commentsPanel?.open(false);
      showVersions(open);
    },
    newDocument: () => window.open(documentPath(createTid()), '_blank', 'noopener'),
    makeCopy: () => void makeCopy(),
    saveAsTemplate: () => void saveDocumentAsTemplate(),
    templateDone: () => void leaveTemplate(),
    openDocuments: () => { window.location.assign(APP_PATH); },
    import: () => importInput?.click(),
    downloadPdf: printDocument,
    downloadDocx: () => void runExport('Word document', async () => {
      const document = serializeDocument();
      download(await documentToDocx(document, blobUrlForCid, iconPng), fileName(String(document.title), 'docx'));
    }),
    downloadMarkdown: () => void runExport('Markdown file', async () => {
      const document = serializeDocument();
      download(new Blob([documentToMarkdown(document, await drawIcons(document, iconPng))], { type: 'text/markdown;charset=utf-8' }), fileName(String(document.title), 'md'));
    }),
    downloadHtml: () => void runExport('web page', async () => {
      const document = serializeDocument();
      download(new Blob([await documentToHtmlPage(document, blobUrlForCid, iconPng)], { type: 'text/html;charset=utf-8' }), fileName(String(document.title), 'html'));
    }),
    rename: () => { barTitle?.focus(); barTitle?.select(); },
    delete: () => void deleteDocument(),
    find: () => openFind(false),
    findReplace: () => openFind(true),
    nextBlank: () => nextBlank(),
    preview: () => {
      previewOpen = !previewOpen;
      workspace.classList.toggle('is-previewing', previewOpen);
      previewEl.hidden = !previewOpen;
      page.querySelector('[data-action="preview"]')?.setAttribute('aria-pressed', String(previewOpen));
      if (previewOpen) renderPreview();
    },
    outline: () => {
      outlineOpen = !outlineOpen;
      if (!narrow.matches) { try { localStorage.setItem(OUTLINE_PREF_KEY, outlineOpen ? 'on' : 'off'); } catch { /* best effort */ } }
      renderOutline();
    },
    wordCount: () => showWordCount(),
    spellcheck: () => spell.setEnabled(view, !spell.isEnabled(view.state)),
    image: () => void pickFile('image/*', true).then((files) => { if (files.length) uploadImages(files, view.state.selection.from, false); }),
    video: () => void pickFile('video/*').then((files) => { if (files.length) uploadImages(files.slice(0, 1), view.state.selection.from, false); }),
    table: () => (isInTable(view.state) ? undefined : openTablePicker()),
    link: promptLink,
    embed: () => insertAtom('embed'),
    linkCard: () => insertAtom('link_card'),
    button: () => insertAtom('button'),
    bskyPost: () => insertAtom('bsky_post'),
    math: () => insertAtom('math'),
    icon: () => {
      if (canInsertIcon(view)) openIconPicker(view);
      else setStatus('Click in a line of text to add an icon there.');
    },
    xPost: () => insertAtom('embed', { service: 'x' }),
    facebookPost: () => insertAtom('embed', { service: 'facebook' }),
    youtubeVideo: () => insertAtom('embed', { service: 'youtube' }),
    mastodonPost: () => insertAtom('embed', { service: 'mastodon' }),
    shortcuts: () => shortcutsDialog?.showModal(),
  };
  if (isTemplate) for (const id of ['share', 'moveToFolder', 'tags', 'comments', 'saveVersion', 'makeCopy']) delete actions[id];
  if (!templatesOn) delete actions.saveAsTemplate;
  if (!publishingOn) delete actions.publish;
  if (group) for (const id of hiddenActions(group)) delete actions[id];
  const run = (id: string) => {
    const action = actions[id];
    if (action) { action(); return; }
    const command = commands[id];
    if (command) dispatchCommand(command);
  };
  const menuState = (id: string): MenuState => {
    if (!view) return { enabled: true };
    const s = view.state;
    switch (id) {
      case 'undo': return { enabled: undoDepth(s) > 0 };
      case 'redo': return { enabled: redoDepth(s) > 0 };
      case 'nextBlank': return { enabled: documentBlanks(s.doc).length > 0 };
      case 'preview': return { enabled: true, checked: previewOpen };
      case 'outline': return { enabled: true, checked: outlineOpen };
      case 'spellcheck': return { enabled: true, checked: spell.isEnabled(s) };
      case 'table': return { enabled: !isInTable(s) };
      case 'headerRow': case 'borders': case 'striped': {
        if (!isInTable(s)) return { enabled: false };
        const table = selectedRect(s).table;
        const checked = id === 'striped' ? table.attrs.style === 'striped' : Boolean(table.attrs[id]);
        return { enabled: true, checked };
      }
      // Ticked when every selected paragraph has it (indent follows the first,
      // as the command toggles from it).
      case 'firstLineIndent': case 'lineSpacingDefault': case 'lineSpacing115': case 'lineSpacing15': case 'lineSpacingDouble': {
        const paragraphs = selectedParagraphs(s).map(({ node }) => node);
        if (!paragraphs.length) return { enabled: false };
        if (id === 'firstLineIndent') return { enabled: true, checked: Boolean(paragraphs[0].attrs.indent) };
        const value = LINE_SPACING_ITEMS[id];
        return { enabled: true, checked: paragraphs.every((node) => (node.attrs.lineHeight ?? null) === value) };
      }
      default: {
        const command = commands[id];
        if (command) return { enabled: command(s, undefined, view) };
        return { enabled: true };
      }
    }
  };
  const handlers = { run, state: menuState };
  const offered = iconsOn ? MENUS : withoutMenuItem(MENUS, 'icon');
  const menus = embedsOn ? withEmbedMenu(offered) : offered;
  const withTemplates = templatesOn ? menus : withoutMenuItem(menus, 'saveAsTemplate');
  const withPublish = publishingOn ? withTemplates : withoutMenuItem(withTemplates, 'publish');
  const ownMenus = sharingOn || shared?.mine ? withPublish : withoutMenuItem(withPublish, 'share');
  const groupMenus = group ? hiddenActions(group).reduce((kept, id) => withoutMenuItem(kept, id), ownMenus) : ownMenus;
  buildMenubar(menubar, handlers, isTemplate ? templateMenus(menus, { versions: true }) : groupMenus);

  const slashItems = (): SlashItem[] => {
    const item = (name: string, keywords: string, icon: string, id: string): SlashItem => ({ name, keywords, icon, run: () => run(id) });
    return [
      item('Normal text', 'paragraph text p', 'fa-solid fa-paragraph', 'paragraph'),
      item('Heading 1', 'h1 title', 'fa-solid fa-heading', 'heading1'),
      item('Heading 2', 'h2 subtitle', 'fa-solid fa-heading', 'heading2'),
      item('Heading 3', 'h3 section', 'fa-solid fa-heading', 'heading3'),
      item('Bulleted list', 'list bullet ul', 'fa-solid fa-list-ul', 'bulletList'),
      item('Numbered list', 'list number ol', 'fa-solid fa-list-ol', 'orderedList'),
      item('Quote', 'blockquote callout', 'fa-solid fa-quote-left', 'quote'),
      item('Code block', 'code pre', 'fa-solid fa-file-code', 'codeBlock'),
      item('Table', 'table grid rows columns', 'fa-solid fa-table', 'table'),
      item('Image', 'picture photo img upload', 'fa-solid fa-image', 'image'),
      item('Video', 'movie film clip mp4 upload', 'fa-solid fa-film', 'video'),
      item('Divider', 'hr rule line separator', 'fa-solid fa-minus', 'divider'),
      item('Website embed', 'embed iframe site', 'fa-solid fa-window-restore', 'embed'),
      item('Link card', 'website url card link', 'fa-solid fa-globe', 'linkCard'),
      item('Button', 'cta link button', 'fa-solid fa-square-check', 'button'),
      item('Bluesky post', 'bsky skeet bluesky', 'fa-brands fa-bluesky', 'bskyPost'),
      ...(embedsOn ? [
        item(SERVICES.x.label, 'twitter tweet embed social', SERVICES.x.icon, 'xPost'),
        item(SERVICES.facebook.label, 'fb embed social', SERVICES.facebook.icon, 'facebookPost'),
        item(SERVICES.youtube.label, 'yt shorts embed social', SERVICES.youtube.icon, 'youtubeVideo'),
        item(SERVICES.mastodon.label, 'toot fediverse embed social', SERVICES.mastodon.icon, 'mastodonPost'),
      ] : []),
      item('Math', 'tex equation formula sum', 'fa-solid fa-square-root-variable', 'math'),
      ...(iconsOn ? [item('Icon', 'font awesome symbol emoji', 'fa-brands fa-font-awesome', 'icon')] : []),
    ];
  };

  const keyCommand = (id: string): Command => () => { run(id); return true; };
  const extraKeys: Record<string, Command> = {
    'Mod-s': keyCommand('save'),
    'Mod-p': keyCommand('downloadPdf'),
    'Mod-k': keyCommand('link'),
    'Mod-f': keyCommand('find'),
    [isMac ? 'Shift-Mod-h' : 'Mod-h']: keyCommand('findReplace'),
    'Shift-Mod-c': keyCommand('wordCount'),
    'Mod-/': keyCommand('shortcuts'),
    'Shift-Alt-Mod-h': keyCommand('versionHistory'),
  };
  // On a Mac ⌘H hides the browser, so find & replace takes ⌘⇧H (as in Docs)
  // and highlight moves to ⌃⌘H.
  if (isMac) extraKeys['Ctrl-Mod-h'] = toggle(schema.marks.highlight);

  const createState = (doc: PMNode) => EditorState.create({
    doc,
    plugins: [
      // The saved undo history is one person's, so it isn't kept here.
      ...(live ? [
        history({ depth: HISTORY_LIMIT, newGroupDelay: 600 }),
        live.makeDoc().plugin(),
        cursorsPlugin(),
        // Tab in a table's last cell adds a row.
        new Plugin({ props: { handleKeyDown(v, event) { if (event.key === 'Tab') repairFirst(v.state, v.dispatch); return false; } } }),
      ] : historyPlugins()),
      commentsPlugin(),
      slashMenuPlugin(slashItems),
      mentionPlugin(),
      ...(iconsOn ? [iconSuggestPlugin()] : []),
      iconControlsPlugin(),
      fillPlugin(),
      ...editorKeymap(extraKeys),
      markdownInputRules(),
      pastePlugin({ uploadImages, embedForLink: embedsOn ? embedForLink : undefined }),
      dropCursor({ color: 'var(--accent)', width: 2 }),
      gapCursor(),
      live ? liveTableEditing(() => live.leading) : tableEditing(),
      placeholderPlugin(),
      tableAlignPlugin(),
      findPlugin(),
      spell.plugin,
      bubblePlugin([
        { id: 'bold', icon: 'fa-solid fa-bold', label: 'Bold', run: () => run('bold'), active: (s) => markActive(s, schema.marks.strong) },
        { id: 'italic', icon: 'fa-solid fa-italic', label: 'Italic', run: () => run('italic'), active: (s) => markActive(s, schema.marks.em) },
        { id: 'underline', icon: 'fa-solid fa-underline', label: 'Underline', run: () => run('underline'), active: (s) => markActive(s, schema.marks.underline) },
        { id: 'strike', icon: 'fa-solid fa-strikethrough', label: 'Strikethrough', run: () => run('strike'), active: (s) => markActive(s, schema.marks.strike) },
        { id: 'highlight', icon: 'fa-solid fa-highlighter', label: 'Highlight', run: () => run('highlight'), active: (s) => markActive(s, schema.marks.highlight) },
        { id: 'code', icon: 'fa-solid fa-code', label: 'Inline code', run: () => run('code'), active: (s) => markActive(s, schema.marks.code) },
        { id: 'link', icon: 'fa-solid fa-link', label: 'Link', run: () => run('link'), active: (s) => markActive(s, schema.marks.link) },
      ]),
    ],
  });

  // --- Dirty tracking, preview, outline, word count, toolbar state ---
  const markDirty = () => { state.version += 1; queueBackup(); };
  let previewQueued = false;
  const queuePreview = () => {
    if (!previewOpen || previewQueued) return;
    previewQueued = true;
    requestAnimationFrame(() => { previewQueued = false; renderPreview(); });
  };

  const bodyText = (doc: PMNode, from = 0, to = doc.content.size) => doc.textBetween(from, to, '\n', ' ');
  const countWords = (text: string) => (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) || []).length;
  const bodyStart = (doc: PMNode) => doc.child(0).nodeSize;
  const updateWordCount = () => {
    if (!wordCountEl) return;
    const doc = view.state.doc;
    const words = countWords(bodyText(doc, bodyStart(doc)));
    const { from, to, empty } = view.state.selection;
    const selected = empty ? 0 : countWords(bodyText(doc, from, to));
    wordCountEl.textContent = selected ? `${selected} of ${words} words` : `${words} ${words === 1 ? 'word' : 'words'}`;
  };
  const showWordCount = () => {
    if (!wordCountDialog) return;
    const doc = view.state.doc;
    const text = bodyText(doc, bodyStart(doc));
    const words = countWords(text);
    const body = wordCountDialog.querySelector<HTMLElement>('[data-wordcount-body]');
    const { from, to, empty } = view.state.selection;
    const rows: Array<[string, string]> = [
      ['Words', words.toLocaleString()],
      ['Characters', text.replace(/\n/g, '').length.toLocaleString()],
      ['Characters excluding spaces', text.replace(/\s/g, '').length.toLocaleString()],
      ['Reading time', `${Math.max(1, Math.round(words / 238))} min`],
    ];
    if (!empty) rows.unshift(['Words in selection', countWords(bodyText(doc, from, to)).toLocaleString()]);
    if (body) body.innerHTML = rows.map(([label, value]) => `<div><dt>${draftEscapeHtml(label)}</dt><dd>${draftEscapeHtml(value)}</dd></div>`).join('');
    wordCountDialog.showModal();
  };

  const renderOutline = () => {
    if (!outlineEl || !outlineList) return;
    outlineEl.hidden = !outlineOpen;
    workspace.classList.toggle('has-outline', outlineOpen);
    if (!outlineOpen) return;
    const items: Array<{ text: string; level: number; pos: number }> = [];
    view.state.doc.forEach((node, offset) => {
      // Without the ":name:" of any icons in the heading.
      const text = node.type === schema.nodes.heading ? node.textBetween(0, node.content.size, '', ' ').trim() : '';
      if (text) items.push({ text, level: node.attrs.level, pos: offset });
    });
    const cursor = view.state.selection.from;
    const activeIndex = items.reduce((found, item, index) => (item.pos <= cursor ? index : found), -1);
    outlineList.replaceChildren();
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'doc-outline__empty';
      empty.textContent = 'Headings you add appear here.';
      outlineList.append(empty);
      return;
    }
    items.forEach((item, index) => {
      const link = document.createElement('button');
      link.type = 'button';
      link.className = `doc-outline__item doc-outline__item--${Math.min(3, item.level)}`;
      if (index === activeIndex) link.setAttribute('aria-current', 'true');
      link.textContent = item.text;
      link.addEventListener('click', () => {
        const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, item.pos + 1));
        view.dispatch(tr);
        (view.nodeDOM(item.pos) as HTMLElement | null)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        view.focus();
        if (narrow.matches) { outlineOpen = false; renderOutline(); }
      });
      outlineList.append(link);
    });
  };

  const updateToolbar = () => {
    const s = view.state;
    const kind = currentBlockKind(s);
    const align = currentAlignment(s) || 'left';
    const inTable = isInTable(s);
    toolbar.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((button) => {
      const id = button.dataset.action || '';
      let pressed: boolean | undefined;
      switch (id) {
        case 'bold': pressed = markActive(s, schema.marks.strong); break;
        case 'italic': pressed = markActive(s, schema.marks.em); break;
        case 'underline': pressed = markActive(s, schema.marks.underline); break;
        case 'strike': pressed = markActive(s, schema.marks.strike); break;
        case 'highlight': pressed = markActive(s, schema.marks.highlight); break;
        case 'code': pressed = markActive(s, schema.marks.code); break;
        case 'link': pressed = markActive(s, schema.marks.link); break;
        case 'bulletList': pressed = kind === 'bullet_list'; break;
        case 'orderedList': pressed = kind === 'ordered_list'; break;
        case 'alignLeft': pressed = align === 'left'; break;
        case 'alignCenter': pressed = align === 'center'; break;
        case 'alignRight': pressed = align === 'right'; break;
        case 'alignJustify': pressed = align === 'justify'; break;
        case 'spellcheck': pressed = spell.isEnabled(s); break;
        case 'undo': button.disabled = undoDepth(s) === 0; break;
        case 'redo': button.disabled = redoDepth(s) === 0; break;
        default: break;
      }
      if (pressed !== undefined) button.setAttribute('aria-pressed', String(pressed));
    });
    if (blockStyle) {
      const value = kind && !['bullet_list', 'ordered_list'].includes(kind) ? kind : kind ? 'paragraph' : '';
      const name = s.selection.$from.parent.type.name;
      blockStyle.disabled = name === 'title' || s.selection instanceof NodeSelection;
      blockStyle.value = value || 'paragraph';
    }
    toolbar.querySelectorAll<HTMLElement>('[data-table-only]').forEach((element) => { element.hidden = !inTable; });
  };

  let lastTitle = '';
  const showTitle = (title: string) => {
    // Leave the field alone while it is being typed in.
    if (barTitle && document.activeElement !== barTitle) barTitle.value = title;
    document.title = `${title || (isTemplate ? 'Untitled template' : 'Untitled document')} — ${APP_NAME}`;
  };
  // --- Filling in the blanks of a template ---
  const fillBar = createFillBar(page, {
    hint: 'Tab for the next, Esc to stop',
    next: () => nextBlank(),
    stop: () => { view.dispatch(stopFilling(view.state)); view.focus(); },
  });
  const nextBlank = () => {
    const tr = goToBlank(view.state);
    if (tr) view.dispatch(tr);
    view.focus();
  };

  const afterChange = (tr: Transaction, previous: EditorState) => {
    const fill = fillKey.getState(view.state);
    fillBar.show(fill?.on ? fill.blanks.length : undefined);
    if (fillKey.getState(previous)?.on && !fill?.on) forgetFill();
    if (tr.docChanged) {
      if (live && !isRemote(tr)) notePasted(previous.doc);
      markDirty();
      queuePreview();
      const title = docTitle(view.state.doc);
      if (title !== lastTitle) {
        lastTitle = title;
        showTitle(title);
      }
      window.setTimeout(reconcileMedia);
    }
    if (tr.docChanged || tr.selectionSet || previous.storedMarks !== view.state.storedMarks || tr.getMeta('ccSpell')) {
      updateToolbar();
      updateWordCount();
      if (outlineOpen) renderOutline();
    }
    const find = findKey.getState(view.state);
    const countEl = findBar?.querySelector<HTMLElement>('[data-find-count]');
    if (countEl && find) countEl.textContent = find.query ? (find.matches.length ? `${find.current + 1} of ${find.matches.length}` : 'No results') : '';
  };

  // --- Serialization ---
  const serializeDocument = () => leafletDocument(view.state.doc, did);

  const documentRecord = (now: string) => {
    const content = serializeDocument();
    const record: Record<string, unknown> = {
      createdAt: state.createdAt || now,
      updatedAt: now,
      title: content.title,
      ...state.templateFields,
      document: content,
    };
    if (state.folder && !shared) record.folder = state.folder;
    if (state.tags.length && !shared) record.tags = state.tags;
    // A template is read whole by the Templates row, so it's kept light.
    if (isTemplate) return record;
    // Undo history rides along in whatever room the PDS request limit leaves.
    const used = new TextEncoder().encode(JSON.stringify(record)).length;
    const history = serializeHistory(view.state, RECORD_BYTE_BUDGET - used);
    if (history) record.editorHistory = history;
    return record;
  };

  // Local backup: unsynced changes are mirrored to localStorage so losing the
  // session never loses writing. A successful sync clears it.
  const backupKey = isTemplate ? templateBackupKey(did, rkey) : `docs:backup:${did}:${rkey}`;
  const writeBackup = () => {
    if (state.deleted || state.moving) return;
    // What the others have too isn't lost with this browser.
    if (live && !live.unsent) { clearBackup(); return; }
    if (elsewhere?.stale) { elsewhere.setAside(documentRecord(new Date().toISOString())); return; }
    try {
      localStorage.setItem(backupKey, JSON.stringify({
        savedAt: Date.now(), base: group ? group.base() : elsewhere!.base(), page: elsewhere?.page, record: documentRecord(new Date().toISOString()),
        ...(live ? { bases: live.stamps(), epoch: live.info?.epoch, seq: live.seq } : {}),
      }));
    } catch { /* A document that can't serialize yet isn't worth backing up. */ }
  };
  type Backup = Kept & { bases?: string[]; epoch?: string; seq?: number };
  const loadBackup = (): Backup | undefined => {
    try {
      const parsed = JSON.parse(localStorage.getItem(backupKey) || 'null') as Partial<Record<keyof Backup, unknown>> | null;
      if (!parsed || typeof parsed.savedAt !== 'number' || !parsed.record || typeof parsed.record !== 'object') return undefined;
      return {
        savedAt: parsed.savedAt, base: typeof parsed.base === 'string' ? parsed.base : undefined, page: typeof parsed.page === 'string' ? parsed.page : undefined, record: parsed.record as Record<string, unknown>,
        ...(Array.isArray(parsed.bases) ? { bases: parsed.bases.map(String), epoch: String(parsed.epoch), seq: Number(parsed.seq) } : {}),
      };
    } catch { return undefined; }
  };
  const clearBackup = () => { try { localStorage.removeItem(backupKey); } catch { /* ignore */ } elsewhere?.forget(); };
  const saveCopyOf = async (record: Record<string, unknown>) => {
    const copy = createTid();
    await store.putDocument(copy, copyOfRecord(record, new Date().toISOString()));
    return documentPath(copy);
  };
  // Yours alone, but maybe open twice (elsewhere.ts).
  const elsewhere = group ? undefined : watchElsewhere({
    noun: isTemplate ? 'template' : 'document', key: backupKey, home: DOCS_PATH, unsaved, setStatus,
    read: () => (isTemplate ? store.getTemplate('document', rkey) : store.getDocument(rkey)),
    outside: isTemplate ? {} : {
      folder: { mine: () => state.folder, take: (folder) => { state.folder = docFolder({ folder }); renderOrganize(); } },
      tags: { mine: () => (state.tags.length ? state.tags : undefined), take: (tags) => { state.tags = docTags({ tags }); renderOrganize(); } },
    },
    record: () => documentRecord(new Date().toISOString()),
    saveCopy: (record) => (isTemplate ? saveTemplateCopy(store, 'document', record) : saveCopyOf(record)),
    leaving: () => { state.savedVersion = state.version; clearBackup(); },
    live,
  });
  let backupTimer: number | undefined;
  const queueBackup = () => {
    if (backupTimer) window.clearTimeout(backupTimer);
    // It may have been saved by then.
    backupTimer = window.setTimeout(() => { if (live || unsaved()) writeBackup(); }, 1000);
  };

  const renderPreview = () => {
    if (!previewOpen) return;
    updatePreview(previewEl, documentToHtml(serializeDocument()), displayUrlForCid);
  };

  // --- Sync ---
  const resolvePendingPostRefs = async () => {
    const pending: Array<{ url: string }> = [];
    view.state.doc.descendants((node) => {
      if (node.type === schema.nodes.bsky_post && node.attrs.url && !node.attrs.cid) pending.push({ url: node.attrs.url });
      return !node.isAtom;
    });
    for (const { url } of pending) {
      try {
        const ref = await resolveBskyPostRef(url);
        setNodeAttrsWhere((node) => node.type === schema.nodes.bsky_post && node.attrs.url === url && !node.attrs.cid, () => ref);
      } catch { /* an unresolvable post is saved without its reference */ }
    }
  };

  // One save runs at a time. An autosave that comes up while one is running
  // skips its turn, but a save someone asked for (Save, signing out, sharing)
  // waits for it and then saves whatever changed since, so it never returns
  // before the latest edits are stored.
  let inFlight: Promise<void> | undefined;
  (group ? group.saveWith : own?.live?.hold)?.(async () => {
    if (state.deleted || live?.ended) return;
    // Someone else saves, or takes over saving, so the others having it is enough.
    if (live && !(live.leading && live.unsaved)) { await live.settle(); return; }
    if (unsaved()) await sync(true);
  });
  // An image isn't in what's saved until it has been uploaded.
  const uploaded = async () => {
    const waiting = () => {
      let found = false;
      view.state.doc.descendants((node) => { found ||= Boolean(node.attrs.uploadId) && uploads.get(node.attrs.uploadId)?.status === 'uploading'; return !found; });
      return found;
    };
    while (waiting()) await new Promise((resolve) => { window.setTimeout(resolve, 100); });
  };
  // Its folder and tags aren't among the changes that make it unsaved, so this
  // saves whatever else is going on.
  const saveFiled = async () => {
    while (inFlight) await inFlight.catch(() => {});
    if (live?.leading) await sync();
  };
  // Something that writes to the document itself, with this page's saves waiting:
  // those that come up meanwhile skip their turn, or go after it. `leaving`: the
  // page goes away afterwards.
  const hold = async (work: () => Promise<void>, leaving = false): Promise<void> => {
    if (leaving) await uploaded();
    if (unsaved()) await sync(true).catch(() => { /* the others have it, or the backup does */ });
    while (inFlight) await inFlight.catch(() => {});
    if (elsewhere?.stale) { void elsewhere.resolve(); throw elsewhere.error()!; }
    const run = work().finally(() => { inFlight = undefined; });
    inFlight = run;
    return run;
  };
  const sync = (manual = false): Promise<void> => {
    if (state.deleted || state.moving || live?.ended) return Promise.resolve();
    if (live && !live.leading) return manual ? savedByOther() : Promise.resolve();
    if (elsewhere?.stale) {
      if (!manual) return Promise.resolve();
      void elsewhere.resolve();
      return Promise.reject(elsewhere.error()!);
    }
    if (inFlight) {
      if (!manual) return inFlight.catch(() => {});
      return inFlight.catch(() => {}).then(() => (unsaved() ? sync(true) : undefined));
    }
    const run = saveOnce(manual).finally(() => { inFlight = undefined; });
    inFlight = run;
    return run;
  };

  // Before the document is made public.
  const saveFirst = async () => {
    if (!state.exists) markDirty();
    if (unsaved()) await sync(true);
  };

  const savedByOther = async (): Promise<void> => {
    setStatus('Saving…');
    try {
      await live!.savedByLead();
      setStatus(`Saved at ${timeNow()}`);
    } catch (error) {
      // They left, and it's up to this page now.
      if (live!.leading) return sync(true);
      setStatus(errorMessage(error));
      throw error;
    }
  };

  // Shared with people from another tab or device, one of your documents isn't
  // here any more. Asked when coming back to this page, and before a save after
  // a while away. What wasn't saved yet is offered as a copy over there.
  const ASK_AGAIN_MS = 60_000;
  let askedAt = Date.now();
  const goneElsewhere = async (after = ASK_AGAIN_MS): Promise<boolean> => {
    if (group || isTemplate || state.moving || state.deleted || Date.now() - askedAt < after) return false;
    const path = await movedTo(store, rkey).catch(() => undefined);
    askedAt = Date.now();
    if (!path || state.moving) return false;
    if (unsaved()) writeBackup();
    state.deleted = true;
    state.savedVersion = state.version;
    window.location.replace(path);
    return true;
  };
  if (elsewhere) document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && view) void goneElsewhere(1000).then((gone) => { if (!gone) void elsewhere.look(); }); });

  const timeNow = () => new Date().toLocaleTimeString(undefined, { timeStyle: 'short' });
  // Someone else saved it: only its owner's page can bring the public copy up to date.
  const publishShared = async () => {
    if (!share.shared || state.deleted) return;
    try {
      await share.publish(serializeDocument(), new Date().toISOString());
    } catch (error) { setStatus(`The public copy couldn't be updated: ${errorMessage(error)}`); }
  };
  const saveOnce = async (manual: boolean) => {
    state.syncing = true;
    const versionAtStart = state.version;
    setStatus('Saving…');
    try {
      // One with a public link has its public copy to lose too.
      if (await goneElsewhere(share.shared ? 0 : ASK_AGAIN_MS)) return;
      await resolvePendingPostRefs();
      if (live) { await live.settle(); live.mark(); }
      if (state.deleted) return;
      const now = new Date().toISOString();
      state.createdAt = state.createdAt || now;
      const record = elsewhere ? await elsewhere.save(() => documentRecord(now), writeRecord) : documentRecord(now);
      if (!elsewhere) await writeRecord(record);
      state.exists = true;
      state.savedVersion = versionAtStart;
      // Changes made while saving now sit on top of what was just saved.
      if (!unsaved()) clearBackup(); else if (elsewhere) writeBackup();
      const time = timeNow();
      // A template's public copy only changes when its owner updates it.
      if (isTemplate) { setStatus(`Saved at ${time}`); return; }
      // If opening couldn't tell whether the document is shared, check again,
      // so a shared document's public copy keeps up.
      if (!share.known) await share.load();
      if (share.shared) {
        // The public copy follows the private one; a failure here never
        // undoes the private save.
        try {
          await share.publish(record.document as Record<string, unknown>, now);
          setStatus(`Saved at ${time} · shared copy updated`);
        } catch (error) {
          setStatus(`Saved at ${time}, but the shared copy couldn't be updated: ${errorMessage(error)}`);
        }
      } else {
        setStatus(`Saved at ${time}`);
      }
    } catch (error) {
      if (error instanceof ChangedElsewhere) {
        // It may have been shared with people, which moves it.
        if (error.gone && await goneElsewhere(0)) return;
        if (live) {
          // Everyone opens it again as it is now, and what wasn't saved is offered.
          if (live.unsaved && !error.gone) { clearBackup(); elsewhere!.keepAside(); }
          live.outside(error.gone);
          return;
        }
        elsewhere!.stop(error);
        void elsewhere!.resolve();
      }
      writeBackup();
      live?.saveFailed();
      setStatus(error instanceof Error ? error.message : 'The document could not be saved.');
      // Opened again, it goes on from the newer copy, and offers what this one had.
      if (live && error instanceof ChangedError) live.stop();
      if (manual) throw error;
    } finally {
      state.syncing = false;
    }
  };

  // Saves this document, then makes a copy of it (see copy.ts) and opens the
  // copy here; Back returns to this one.
  const makeCopy = async () => {
    try {
      if (!elsewhere?.stale && (!state.exists || unsaved())) await sync(true);
      setStatus('Making a copy…');
      if (shared) { await saveMine(copyOfRecord(documentRecord(new Date().toISOString()), new Date().toISOString())); return; }
      const rkey = createTid();
      await store.putDocument(rkey, copyOfRecord(documentRecord(new Date().toISOString()), new Date().toISOString()));
      window.location.assign(documentPath(rkey));
    } catch (error) {
      setStatus(`Could not make a copy: ${errorMessage(error)}`);
    }
  };

  // Saves this document, then a private template with the same text and
  // images. The document itself stays as it is.
  const saveDocumentAsTemplate = async () => {
    await saveAsTemplate(store, 'document', {
      title: docTitle(view.state.doc),
      save: async () => { if (!state.exists || unsaved()) await sync(true); },
      body: async () => serializeDocument(),
      history: {
        label: 'Copy version history too',
        hint: `The versions you named and the latest ${COPIED_AUTOSAVES} others, to look at or restore while editing the template. They stay private, even if you publish it.`,
        copy: (template, progress) => copyVersions(store, rkey, template, progress),
      },
      setStatus,
      saved: () => 'All changes saved',
    });
    view.focus();
  };

  // Done, when editing a template: saves it and goes back to its page.
  const leaveTemplate = async () => {
    try {
      if (state.version !== state.savedVersion) await sync(true);
      window.location.assign(templatePath('document', rkey));
    } catch { /* the status line says why it couldn't be saved */ }
  };

  const removeTemplate = async () => {
    try {
      const deleted = await deleteTemplate(store, 'document', rkey, docTitle(view.state.doc) || 'Untitled template', async () => {
        // As for a document, below: nothing may save it back. Undo brings back
        // what wasn't saved yet too.
        if (state.version !== state.savedVersion) writeBackup();
        state.deleted = true;
        if (backupTimer) window.clearTimeout(backupTimer);
        setStatus('Deleting…');
        await inFlight?.catch(() => {});
      });
      if (!deleted) return;
      state.savedVersion = state.version;
      leaveDeleted(DOCS_PATH);
    } catch (error) {
      state.deleted = false;
      setStatus(errorMessage(error));
    }
  };

  const deleteDocument = async () => {
    if (isTemplate) { await removeTemplate(); return; }
    if (!await confirmDialog(shared ? 'This deletes the document and its version history for everyone it\'s shared with. This cannot be undone.' : group ? 'This deletes the document for everyone in the group. This cannot be undone.' : `This deletes the document and its version history${publishingOn ? ', and takes its post down if you published it' : ''}. This cannot be undone.`, { title: 'Delete this document?', confirmLabel: 'Delete', danger: true })) return;
    // Stop saving, and let a save that's already under way finish first:
    // otherwise it could write the document, and its shared copy, back after
    // they were deleted.
    state.deleted = true;
    if (backupTimer) window.clearTimeout(backupTimer);
    setStatus('Deleting…');
    try {
      await inFlight?.catch(() => {});
      await share.stop();
      if (shared) {
        live?.leave();
        await shared.remove();
      } else {
        if (state.exists || live) await store.deleteDocument(rkey);
        live?.deleted();
      }
      clearBackup();
      state.savedVersion = state.version;
      window.location.assign(group?.back ?? APP_PATH);
    } catch (error) {
      // It has left the others by then, so it's opened again.
      if (shared) { await alertDialog(errorMessage(error), { title: 'The document couldn\'t be deleted' }); window.location.reload(); return; }
      share.resume();
      state.deleted = false;
      setStatus(errorMessage(error));
    }
  };

  // --- Import (Markdown / Word) ---
  const importFile = async (file: File) => {
    setStatus(`Importing ${file.name}…`);
    const html = await fileToHtml(file);
    const { cleanPastedHtml } = await import('./paste.ts');
    const { DOMParser: PMDOMParser } = await import('prosemirror-model');
    const container = document.createElement('div');
    container.innerHTML = cleanPastedHtml(html);
    let slice = PMDOMParser.fromSchema(schema).parseSlice(container);
    if (!slice.content.size) throw new Error('Nothing importable was found in that file.');
    const doc = view.state.doc;
    // An untitled document takes the file's opening Heading 1 as its title
    // (otherwise the file name).
    let title = importTitle(file);
    const first = slice.content.firstChild;
    if (!docTitle(doc) && slice.content.childCount > 1
      && first?.type === schema.nodes.heading && first.attrs.level === 1 && first.textContent.trim()) {
      title = first.textContent.trim();
      const rest: PMNode[] = [];
      slice.content.forEach((node, _offset, index) => { if (index > 0) rest.push(node); });
      slice = new Slice(Fragment.from(rest), 0, slice.openEnd);
    }
    const start = bodyStart(doc);
    const bodyEmpty = doc.childCount === 2 && doc.child(1).content.size === 0 && doc.child(1).isTextblock;
    const tr = view.state.tr;
    if (bodyEmpty) tr.replace(start, doc.content.size, slice);
    else tr.replace(doc.content.size, doc.content.size, slice);
    if (!docTitle(doc)) tr.insertText(title, 1);
    view.dispatch(tr.scrollIntoView());
    setStatus(`Imported ${file.name}. Press ${isMac ? '⌘Z' : 'Ctrl+Z'} to undo.`);
  };
  importInput?.addEventListener('change', () => {
    const file = importInput.files?.[0];
    importInput.value = '';
    if (file) importFile(file).catch((error) => setStatus(errorMessage(error)));
  });

  // Dialog close buttons.
  page.querySelectorAll<HTMLButtonElement>('[data-dialog-close]').forEach((button) => {
    button.addEventListener('click', () => button.closest('dialog')?.close());
  });
  page.querySelectorAll<HTMLDialogElement>('dialog').forEach((dialog) => {
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { if (view) view.focus(); });
  });
  const shortcutList = shortcutsDialog?.querySelector<HTMLElement>('[data-shortcut-list]');
  if (shortcutList) renderShortcutList(shortcutList);

  // --- Changes that can't go into a group's document ---
  const saveMine = (record: Record<string, unknown>) => (group ? group.saveMine(record).then(documentPath) : saveCopyOf(record))
    .then((path) => window.location.assign(path), (error) => setStatus(`Could not make a copy: ${errorMessage(error)}`));
  const offerCopy = (message: string, record: Record<string, unknown>) => toast(message, { label: 'Save as a copy', run: () => { void saveMine(record); } });

  // --- Load the document ---
  let initialDoc: PMNode = docFromLeaflet({});
  let initialHistory: unknown;
  let restoredFromBackup = false;
  let setAside: Record<string, unknown> | undefined;
  let savedStamp = '';
  const hydrate = (value: Record<string, unknown>) => {
    if (typeof value.createdAt === 'string' && !state.createdAt) state.createdAt = value.createdAt;
    initialDoc = docFromLeaflet(value.document);
    if (isTemplate) {
      const description = cleanDescription(value.description);
      state.templateFields = {
        ...(description ? { description } : {}),
        ...(parseTemplateUri('document', value.source) ? { source: value.source } : {}),
      };
      return;
    }
    initialHistory = value.editorHistory;
    state.folder = docFolder(value);
    state.tags = docTags(value);
  };
  try {
    setStatus('Opening your private space…');
    // One you've shared with people has moved: its old address still finds it.
    const [remote, moved] = await Promise.all([
      together ? together.record : readRecord(),
      // Without the permission there's nothing it could have moved to.
      group || isTemplate ? undefined : movedTo(store, rkey).catch((error: unknown) => (error instanceof PermissionError ? undefined : new Error(errorMessage(error)))),
    ]);
    if (typeof moved === 'string') { window.location.replace(moved); return; }
    // Not a new document, perhaps, and a blank one would take its place.
    if (moved && !remote) throw moved;
    savedStamp = String(remote?.updatedAt ?? '');
    elsewhere?.opened(remote);
    const backup = loadBackup();
    if (live) {
      // What's in this browser is looked at once the document is on screen.
      state.exists = Boolean(remote);
      state.createdAt = typeof remote?.createdAt === 'string' ? remote.createdAt : undefined;
      initialDoc = live.joined!.doc;
      if (own && remote) { state.folder = docFolder(remote); state.tags = docTags(remote); }
    } else if (remote) {
      state.exists = true;
      state.createdAt = typeof remote.createdAt === 'string' ? remote.createdAt : undefined;
      // Only onto the copy they were made on: another tab or device, or in a
      // group someone else, may have saved it since.
      const fits = backup && (elsewhere ? elsewhere.decide(backup, remote) === 'restore' : backup.base === remote.updatedAt || Boolean(backup.bases?.includes(String(remote.updatedAt))));
      if (backup && !fits && elsewhere) {
        if (elsewhere.decide(backup, remote) === 'aside') { setAside = backup.record; elsewhere.setAside(setAside); }
        clearBackup();
      } else if (backup && !fits) {
        try { localStorage.setItem(`${backupKey}:conflict`, JSON.stringify(backup.record)); clearBackup(); } catch { /* left where it is */ }
        offerCopy('Unsaved changes from before someone else saved this weren\'t added.', backup.record);
      }
      if (backup && fits) {
        restoredFromBackup = true;
        hydrate(backup.record);
      } else {
        hydrate(remote);
      }
    } else if (backup) {
      restoredFromBackup = true;
      hydrate(backup.record);
    } else if (isTemplate) {
      // Templates are only made by saving a document as one.
      throw new Error('it may have been deleted, or it belongs to another account.');
    } else {
      // A new document started from inside a folder on the home page.
      state.folder = takeNewDocumentFolder(rkey);
    }
  } catch (error) {
    setStatus(errorMessage(error));
    const gate = $('[data-doc-gate]');
    if (gate) {
      gate.hidden = false;
      if (isTemplate) gate.querySelector('h2')!.textContent = 'This template couldn\'t be opened';
      const message = gate.querySelector<HTMLElement>('[data-doc-gate-message]');
      if (message) message.textContent = error instanceof PermissionError ? error.message : `Could not open this ${isTemplate ? 'template' : 'document'}: ${errorMessage(error)}`;
    }
    return;
  }

  let pointers: DocPointers | undefined;
  const restoredState = initialHistory ? restoreHistory(initialHistory, initialDoc, createState) : undefined;
  if (initialHistory && !restoredState) console.warn('Saved undo history did not match this document; starting a fresh history.');
  view = new EditorView(mount, {
    state: restoredState || createState(initialDoc),
    nodeViews: nodeViews(ctx),
    attributes: { class: 'doc-page__editor', 'aria-label': 'Document', spellcheck: 'false' },
    dispatchTransaction(tr) {
      if (state.moving && tr.docChanged) return;
      const previous = view.state;
      if (live) keepSelection(tr, previous.selection);
      view.updateState(view.state.apply(tr));
      afterChange(tr, previous);
      if (tr.docChanged) pointers?.carry(tr.mapping);
      live?.changed();
    },
    handleDOMEvents: {
      contextmenu: (editorView, event) => {
        if (!isInTable(editorView.state)) return false;
        const target = event.target as HTMLElement;
        if (!target.closest('td, th')) return false;
        const pos = editorView.posAtCoords({ left: event.clientX, top: event.clientY });
        if (pos && !(editorView.state.selection.from <= pos.pos && editorView.state.selection.to >= pos.pos)) {
          editorView.dispatch(editorView.state.tr.setSelection(TextSelection.near(editorView.state.doc.resolve(pos.pos))));
        }
        event.preventDefault();
        showContextMenu(event.clientX, event.clientY, [
          { id: 'rowAbove', label: 'Insert row above' }, { id: 'rowBelow', label: 'Insert row below' },
          { id: 'colLeft', label: 'Insert column left' }, { id: 'colRight', label: 'Insert column right' },
          'separator',
          { id: 'deleteRow', label: 'Delete row' }, { id: 'deleteCol', label: 'Delete column' }, { id: 'deleteTable', label: 'Delete table' },
          'separator',
          { id: 'colAlignLeft', label: 'Align column left' }, { id: 'colAlignCenter', label: 'Align column center' }, { id: 'colAlignRight', label: 'Align column right' },
          'separator',
          { id: 'headerRow', label: 'Header row' }, { id: 'borders', label: 'Borders' }, { id: 'striped', label: 'Striped rows' },
        ], handlers);
        return true;
      },
    },
  });

  versions = createVersionHistory({
    store,
    documentRkey: rkey,
    currentDocument: serializeDocument,
    restore: (document) => {
      // A template keeps its own name, not the one the document had then.
      const restored = docFromLeaflet(isTemplate ? { ...document, title: docTitle(view.state.doc) } : document);
      // Its own undo step, never merged with typing just before it.
      const tr = closeHistory(view.state.tr).replaceWith(0, view.state.doc.content.size, restored.content);
      tr.setSelection(TextSelection.near(tr.doc.resolve(1)));
      view.dispatch(tr.scrollIntoView());
    },
    blobUrl: displayUrlForCid,
    setStatus,
    empty: isTemplate ? 'No versions were copied to this template.' : undefined,
    panel: versionsPanel!,
    viewer: $('[data-version-viewer]')!,
    onViewerToggle: (open) => {
      workspace.classList.toggle('is-viewing-version', open);
      // Back in the editor (after a restore too), so undo works straight away.
      if (!open) view.focus();
    },
  });
  const commentsButton = $('[data-doc-comments-button]');
  const commentsCount = $('[data-doc-comments-count]');
  commentsPanel = createCommentsPanel({
    store,
    rkey,
    page,
    view: () => view,
    hidden: () => share.hiddenComments,
    hide: (uri) => share.hideComment(uri),
    onCount: (count) => {
      if (!commentsCount) return;
      commentsCount.textContent = String(count);
      commentsCount.hidden = count === 0;
    },
  });
  const visibility = $('[data-doc-visibility]');
  const shareIcon = $('[data-doc-share-icon]');
  // Adding the first person moves the document (groups/shareDocument.ts), so
  // everything is saved first and nothing here writes to it from then on.
  const shareWith = async (did: string, role: Access, say: (text: string) => void): Promise<never> => {
    view.setProps({ editable: () => false });
    try {
      if (!state.exists) state.version += 1;
      await uploaded();
      while (unsaved()) await sync(true);
      state.moving = true;
      while (inFlight || versions.saving) await new Promise((resolve) => { window.setTimeout(resolve, 50); });
      if (backupTimer) window.clearTimeout(backupTimer);
      const path = await shareDocument(store, rkey, { did, role }, say);
      live?.deleted();
      clearBackup();
      window.location.assign(path);
      return await new Promise<never>(() => {});
    } catch (error) {
      state.moving = false;
      view.setProps({ editable: undefined });
      throw error;
    }
  };
  const people = isTemplate || (group && !shared?.mine) ? undefined : {
    list: shared ? shared.people(hold) : {
      members: async () => [], add: shareWith,
      setRole: async () => {}, remove: async () => {},
    },
    mayAdd: maySharePeople(),
  };
  share = createShare({
    store: shared?.mine ? personal : store,
    general: sharingOn,
    people,
    beforePublish: shared?.keepFiles,
    rkey,
    page,
    avatarUrl,
    accountLabel,
    title: () => docTitle(view.state.doc),
    currentDocument: serializeDocument,
    flush: saveFirst,
    onCommentsChange: (allowed) => {
      if (commentsButton) commentsButton.hidden = !allowed;
      if (allowed) void commentsPanel.load();
      else commentsPanel.clear();
    },
    onSharedChange: (isPublic) => {
      if (shareButton) shareButton.hidden = !mayShare && isPublic !== true;
      shareIcon?.setAttribute('class', `fa-solid ${isPublic ? 'fa-earth-americas' : isPublic === undefined ? 'fa-circle-question' : shared ? 'fa-user-group' : 'fa-lock'}`);
      if (!visibility) return;
      visibility.innerHTML = isPublic
        ? '<i class="fa-solid fa-earth-americas" aria-hidden="true"></i> Shared via link'
        : isPublic === undefined
          ? '<i class="fa-solid fa-circle-question" aria-hidden="true"></i> Sharing unknown'
          : shared
            ? '<i class="fa-solid fa-user-group" aria-hidden="true"></i> Shared with people'
            : '<i class="fa-solid fa-lock" aria-hidden="true"></i> Private';
      visibility.title = isPublic
        ? 'Anyone with the link can read this document. Its public copy is a record on your account.'
        : isPublic === undefined
          ? 'Couldn\'t check whether this document is shared. Saving checks again; open Share to see.'
          : shared
            ? 'Only the people it\'s shared with can open this document.'
            : 'Only you can read this document. It is stored in a private space on your account.';
      visibility.classList.toggle('is-shared', isPublic === true);
    },
  });
  if (isTemplate) {
    for (const element of [folderButton, tagButton, tagList, commentsButton]) if (element) element.hidden = true;
    $('[data-doc-template-done]')!.hidden = false;
    if (barTitle) { barTitle.placeholder = 'Untitled template'; barTitle.setAttribute('aria-label', 'Template name'); }
    if (visibility) {
      visibility.innerHTML = '<i class="fa-solid fa-shapes" aria-hidden="true"></i> Template';
      visibility.title = 'You are editing a template. If it is public, the public copy changes only when you update it from the template\'s page.';
    }
  } else {
    // Turning on comments (here or once loaded) loads them; see onCommentsChange.
    // Others can have written since the public copy was made.
    void share.load().then(() => { if (shared && state.exists && share.behind(savedStamp)) void publishShared(); });
    if (shared) void shared.entry.then((entry) => { state.folder = entry?.folder; state.tags = entry?.tags ?? []; renderOrganize(); });
    void loadOrganize().catch(() => { /* the pickers retry and report it */ });
  }
  versionsPanel?.querySelector('[data-version-close]')?.addEventListener('click', () => {
    page.querySelector('[data-action="versionHistory"]')?.setAttribute('aria-pressed', 'false');
  });

  // Toolbar wiring.
  toolbar.addEventListener('mousedown', (event) => {
    if ((event.target as HTMLElement).closest('button')) event.preventDefault();
  });
  toolbar.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');
    if (!button || !toolbar.contains(button)) return;
    if (button.dataset.action === 'table') { openTablePicker(button.getBoundingClientRect()); return; }
    run(button.dataset.action || '');
  });
  blockStyle?.addEventListener('change', () => {
    run(blockStyle.value === 'blockquote' ? 'quote' : blockStyle.value === 'code_block' ? 'codeBlock' : blockStyle.value);
  });
  page.querySelectorAll<HTMLButtonElement>('.doc-bar [data-action], .doc-side [data-action], .doc-outline [data-action]').forEach((button) => {
    button.addEventListener('click', () => run(button.dataset.action || ''));
  });
  wordCountEl?.addEventListener('click', showWordCount);
  // The title in the bar is the document's first line: typing there changes
  // it on Enter or when the field loses focus, Escape puts the old one back.
  const commitBarTitle = () => {
    if (!barTitle) return;
    const name = barTitle.value.trim().slice(0, 500);
    if (name === docTitle(view.state.doc)) { barTitle.value = name; return; }
    const title = view.state.doc.child(0);
    view.dispatch(view.state.tr.replaceWith(1, 1 + title.content.size, name ? schema.text(name) : []));
  };
  const focusBody = () => {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1 + view.state.doc.child(0).content.size)));
    view.focus();
  };
  barTitle?.addEventListener('change', commitBarTitle);
  barTitle?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); commitBarTitle(); focusBody(); }
    if (event.key === 'Escape') { event.preventDefault(); barTitle.value = docTitle(view.state.doc); focusBody(); }
  });

  // Find bar wiring.
  if (findBar && findInput && replaceInput) {
    findInput.addEventListener('input', () => view.dispatch(setFind(view.state, { query: findInput.value, current: 0 })));
    findInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        const tr = selectFindMatch(view.state, event.shiftKey ? -1 : 1);
        if (tr) view.dispatch(tr);
      }
      if (event.key === 'Escape') { event.preventDefault(); closeFind(); }
    });
    replaceInput.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); closeFind(); } });
    findBar.querySelector('[data-find-next]')?.addEventListener('click', () => { const tr = selectFindMatch(view.state, 1); if (tr) view.dispatch(tr); });
    findBar.querySelector('[data-find-prev]')?.addEventListener('click', () => { const tr = selectFindMatch(view.state, -1); if (tr) view.dispatch(tr); });
    findBar.querySelector('[data-replace-one]')?.addEventListener('click', () => { const tr = replaceFindMatch(view.state, replaceInput.value, false); if (tr) view.dispatch(tr); });
    findBar.querySelector('[data-replace-all]')?.addEventListener('click', () => { const tr = replaceFindMatch(view.state, replaceInput.value, true); if (tr) view.dispatch(tr); });
    findBar.querySelector<HTMLInputElement>('[data-find-case]')?.addEventListener('change', (event) => {
      view.dispatch(setFind(view.state, { matchCase: (event.target as HTMLInputElement).checked }));
    });
    findBar.querySelector('[data-find-close]')?.addEventListener('click', closeFind);
  }

  // Page-wide shortcuts that should work even when focus is in a side panel.
  document.addEventListener('keydown', (event) => {
    if (!(event.metaKey || event.ctrlKey)) return;
    const inEditor = view.dom.contains(event.target as Node);
    if (inEditor) return; // the editor keymap handles these
    const key = event.key.toLowerCase();
    const id = key === 's' && !event.shiftKey ? 'save'
      : key === 'p' && !event.shiftKey ? 'downloadPdf'
        : key === '/' ? 'shortcuts'
          : key === 'h' && event.altKey && event.shiftKey ? 'versionHistory'
            : key === 'c' && event.shiftKey ? 'wordCount'
              : key === 'f' && !event.shiftKey ? 'find'
                : undefined;
    if (!id) return;
    if (id === 'find' && findBar?.contains(event.target as Node)) { event.preventDefault(); findInput?.select(); return; }
    event.preventDefault();
    run(id);
  });

  // Keyboard hints in toolbar tooltips.
  toolbar.querySelectorAll<HTMLElement>('[data-shortcut]').forEach((button) => {
    button.title = `${button.title} (${keyLabel(button.dataset.shortcut || '')})`;
  });

  // --- Editing together ---
  const goLive = () => {
    const session = live!;
    const people = document.createElement('span');
    people.className = 'live-people';
    people.dataset.livePeople = '';
    people.setAttribute('role', 'group');
    people.hidden = true;
    $('.doc-bar__actions')!.prepend(people, cursorsButton({ store: personal, mine: true, viewers: group?.viewers }));
    const onPage = { root: mount, doc: () => view.state.doc, element: (_index: number, at: number) => { const dom = view.nodeDOM(at); return dom instanceof HTMLElement ? dom : undefined; } };
    pointers = mountDocPointers(onPage);
    const mouse = docMouse({ ...onPage, moved: () => session.moved() });

    session.attach({
      state: () => view.state,
      dispatch: (tr) => view.dispatch(tr),
      mouse,
      save: () => { if (unsaved()) void sync(); },
      saved: (_at, mine) => {
        state.exists = true;
        if (!mine && !own) void publishShared();
        if (session.unsaved) return;
        state.savedVersion = state.version;
        clearBackup();
        if (!mine) setStatus(`Saved at ${timeNow()}`);
        const inDocument = new Set<string>();
        view.state.doc.descendants((node) => {
          const cid = (node.attrs.blob as { ref?: { $link?: unknown } } | null | undefined)?.ref?.$link;
          if (typeof cid === 'string') inDocument.add(cid);
          return !node.isAtom;
        });
        together!.uploads.saved(inDocument);
      },
      people: () => {
        if (own) showDevices(people, session.people.length - 1); else void showPeople(people, session.people, did);
        const tr = keepCursors(session.people, view.state.tr, view.state);
        if (tr) view.dispatch(tr);
        pointers!.keep(session.people.map(({ id }) => id));
      },
      note: ({ folder, tags: chosen }) => {
        state.folder = docFolder({ folder });
        state.tags = docTags({ tags: chosen });
        renderOrganize();
        elsewhere?.justSet('folder', 'tags');
        void saveFiled();
      },
      cursor: (cursor) => {
        const here = () => session.people.some((p) => p.id === cursor.id);
        if (here()) pointers!.show(cursor);
        void showCursor(cursor, () => view, here);
      },
      connection: (up) => {
        people.classList.toggle('is-away', !up);
        if (!up) pointers!.keep([]);
        setStatus(up ? 'Connected again' : 'Not connected. Your changes are sent once you\'re back online.');
      },
      stopping: () => {
        view.setProps({ editable: () => false });
        setStatus('Editing together is stopping. Saving…');
      },
      ended: (why, unsent) => {
        view.setProps({ editable: () => false });
        // What was sent stays with the others, unless it stopped for everyone.
        const lost = unsent || (session.unsaved && (why === 'cap' || why === 'withdrawn' || why === 'broken'));
        writeBackup();
        const last = documentRecord(new Date().toISOString());
        if (own) {
          void ownEnded({
            why, lost, unsaved: session.unsaved, page, noun: 'document', back: APP_PATH, copy: async () => { window.location.assign(await saveCopyOf(last)); },
            stillThere: async () => Boolean(await readRecord() ?? await movedTo(store, rkey)),
            aside: () => { clearBackup(); setAsideFor(backupKey, last); }, leaving: () => { state.savedVersion = state.version; },
          });
          return;
        }
        // Opened again, changes kept in this browser go back in if they still fit.
        if (why === 'changed') { window.location.reload(); return; }
        people.hidden = true;
        pointers!.keep([]);
        endedNotice(page, why, { unsaved: lost, back: group!.back, copy: () => saveMine(last), shared: Boolean(shared) });
        setStatus('Editing has stopped here');
      },
    });

    if (together!.leftBehind) offerCopy('Changes from an earlier session weren\'t saved, and the document has changed since.', { document: leafletDocument(together!.leftBehind, did), title: docTitle(together!.leftBehind), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    const backup = loadBackup();
    if (!backup) return;
    const mine = docFromLeaflet(backup.record.document);
    if (JSON.stringify(leafletDocument(mine, did)) === JSON.stringify(serializeDocument())) { clearBackup(); return; }
    // Only onto what they were made on. Otherwise they'd undo someone's work.
    const stamp = String(together!.record?.updatedAt);
    const fits = backup.epoch === session.info!.epoch ? backup.seq === session.seq : session.seq === 0 && (backup.base === stamp || Boolean(backup.bases?.includes(stamp)));
    if (fits) {
      view.dispatch(changeTo(view.state.tr, mine));
      setStatus('Restored unsaved changes from this browser — saving…');
    } else {
      clearBackup();
      offerCopy('Changes made in this browser never reached the others, and the document has changed since.', backup.record);
    }
  };

  // Unsaved-change protection and periodic saves.
  window.addEventListener('beforeunload', (event) => {
    // Together, what the others have is kept, and saved by one of them.
    if (live && (live.ended || (!live.unsent && !(live.leading && live.alone)))) return;
    if (unsaved() && !state.syncing) { event.preventDefault(); event.returnValue = ''; }
  });
  // The timers keep running for the life of the page. A page kept for the
  // Back button is frozen with its timers paused, and they pick up again when
  // it comes back; stopping them on pagehide meant a document reopened with
  // Back never saved on its own again.
  // Together, live/session.ts says when.
  if (!live) window.setInterval(() => { if (unsaved()) void sync(); }, SYNC_INTERVAL_MS);
  else document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && live.leading && unsaved()) void sync(); });
  window.setInterval(() => {
    if (!isTemplate && state.exists && !state.deleted && !versions.saving && (!live || (live.leading && live.connected))) void versions.save('auto');
  }, VERSION_INTERVAL_MS);
  window.addEventListener('pagehide', () => {
    if (unsaved() && !state.deleted) writeBackup();
  });

  try { versions.markSaved(serializeDocument()); } catch { /* first auto version will capture it */ }

  lastTitle = docTitle(view.state.doc);
  showTitle(lastTitle);
  if (restoredFromBackup) {
    markDirty();
    void sync();
  } else if (!state.exists) {
    // Save a new document straight away so it shows up in the list.
    markDirty();
    void sync();
  } else {
    state.savedVersion = state.version;
  }
  workspace.hidden = false;
  updateToolbar();
  updateWordCount();
  renderOutline();
  setStatus(restoredFromBackup
    ? 'Restored unsaved changes from this browser — saving…'
    : state.exists ? 'All changes saved' : 'New document — it saves automatically');
  // Start in the title for a new document, otherwise at the top of the body.
  const focusPos = docTitle(view.state.doc) ? bodyStart(view.state.doc) + 1 : 1;
  view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(focusPos))).setMeta('addToHistory', false));
  view.focus();
  if (live) goLive();
  void elsewhere?.offerAside(setAside);
  const going = {
    ready: () => !state.deleted && !state.moving && !elsewhere?.stale,
    leaving: () => { if (unsaved()) writeBackup(); state.savedVersion = state.version; },
  };
  if (own?.watch) joinWhenOpened(own.watch, { ...going, save: async () => { await uploaded(); if (unsaved()) await sync(true); } });
  if (own?.live) leaveWhenAlone(own.live.session, going);
  if (shared?.added) share.open();
  if (shouldFill(rkey)) {
    nextBlank();
    if (!fillKey.getState(view.state)?.on) forgetFill();
  }
  if (fileToImport) await importFile(fileToImport).catch((error) => setStatus(`Could not import ${fileToImport.name}: ${errorMessage(error)}`));
}
