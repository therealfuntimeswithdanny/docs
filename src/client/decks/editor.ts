import { TextSelection } from 'prosemirror-state';
import { alertDialog, confirmDialog, confirmSignOut, confirmUnsavedSignOut, promptDialog, toast } from '../dialog.ts';
import { wireAccountMenu } from '../accountMenu.ts';
import { inDemo, saidInDemo } from '../demo/state.ts';
import { APP_NAME } from '../config.ts';
import { buildMenubar, isMac, keyLabel, showContextMenu, showTablePicker, templateMenus, withoutMenuItem, type Menu, type MenuHandlers } from '../editor/chrome.ts';
import { IMAGE_MAX_BYTES, imageDimensions, VIDEO_MAX_BYTES, videoDimensions } from '../editor/media.ts';
import { createShare, shareDialogFor } from '../editor/share.ts';
import { createSpellcheck } from '../editor/spellcheck.ts';
import { createVersionHistory, VERSION_INTERVAL_MS } from '../editor/versions.ts';
import { featureOn } from '../features.ts';
import { createFieldSpelling } from '../fieldSpelling.ts';
import { type FontAwesomeStyle, iconFrom, iconLabel, isMoji } from '../../shared/icons.ts';
import { iconPng, iconShape } from '../icons/kit.ts';
import { iconOutline } from '../icons/outline.ts';
import { openIconPicker } from '../icons/picker.ts';
import type { IconChoice } from '../icons/search.ts';
import { groupChrome, type GroupFile, hiddenActions, type Hold } from '../groups/chrome.ts';
import type { Access } from '../groups/peopleList.ts';
import { fileRef, movedTo } from '../groups/refs.ts';
import { maySharePeople, shareDocument } from '../groups/shareDocument.ts';
import { ChangedElsewhere, type Kept, setAside as setAsideFor, watchElsewhere } from '../elsewhere.ts';
import { ChangedError } from '../groups/store.ts';
import { blobsIn } from '../../shared/groups.ts';
import { setText as fillField } from '../forms/fields.ts';
import { mergeText } from '../live/tree.ts';
import { cursorsButton, watchMouse } from '../live/cursors.ts';
import { endedNotice } from '../live/notice.ts';
import { joinWhenOpened, leaveWhenAlone, ownEnded, type OwnFile, showDevices } from '../live/own.ts';
import { showPeople } from '../live/presence.ts';
import type { DeckShape, Place, Showing } from './live.ts';
import { createFollowing, showingOf } from './following.ts';
import { type Contents, contentsOf, sumOf, treeOf } from './changes.ts';
import { createPeople, type People } from './people.ts';
import {
  createFolder, createTag, docFolder, docTags, folderAncestors, folderFrom, nextTagColor, showFolderPicker, showTagPicker, tagChip, tagFrom,
  type Folder, type Tag,
} from '../organize.ts';
import { deckPath, DECKS_PATH, takeNewDocumentFolder } from '../routes.ts';
import { createFontPicker } from '../sheets/fontPicker.ts';
import { loadFont } from '../sheets/webFonts.ts';
import { adoptOldDictionary, createChecker, setSpellPreference, spellPreference } from '../spelling.ts';
import { createTid, errorMessage, PermissionError, RECORD_BYTE_BUDGET, type DocsStore } from '../store.ts';
import { deleteTemplate, leaveDeleted, saveAsTemplate, saveTemplateCopy, templateBackupKey } from '../templates/actions.ts';
import { editedTemplateRecord, type Template, templateFrom, templatePath } from '../../shared/templates.ts';
import {
  aligned, type AlignTo, broughtSlides, centered, changedCells, copied, copiedSlide, distributed, flipped, grouped, mergedCells, ordered, rangeOf, splitCells, ungrouped, withColumn, withoutColumns, withoutItems, withoutRows, withRow,
} from './arrange.ts';
import { createCanvas, type Tool } from './canvas.ts';
import { createDeckComments } from './comments.ts';
import { closePopover, h, openColors } from './controls.ts';
import { diagramNodes, diagramToItems } from './diagrams.ts';
import { chartFromSheet, type DownloadPick, editChartData, editLink, editPageSize, pickChart, pickDiagram, pickDownload, pickInk, pickLayout, pickLine, pickShape, type LinePick } from './dialogs.ts';
import { type Ink, type Point, polygonItem } from './drawing.ts';
import { createFilm } from './filmstrip.ts';
import { createFind } from './find.ts';
import { comparePlaces, deckBlanks } from './blanks.ts';
import { nextBlank } from '../../shared/blanks.ts';
import { createFillBar, forgetFill, shouldFill } from '../templates/fill.ts';
import { createHistory } from './history.ts';
import { DECK_MENUS, DECK_SHORTCUTS, deckMarkup } from './markup.ts';
import {
  type Anim, type Blob as FileBlob, type Box, type Cell, type ChartItem, cleanBlob, cleanLink, type Color, colorIn, type Deck, deckFonts, deckFrom, type DiagramKind, type Fill, type ImageItem, isIcon, type Item, itemFrom, itemName, itemText,
  type Layout, layoutOf, type LineItem, MAX_SLIDES, type MediaItem, newId, newSlide, para, type PlaceholderType, reconnected, resizedDeck, resolved, type ShapeItem, type Slide, slideFrom, slideTitle, storedDeck, type TableItem,
  publicDeck, type TextBody, withLayout, youtubeId,
} from './model.ts';
import { createPanel, type EditorApi, type PanelName } from './panels.ts';
import { openPresenter } from './presenter.ts';
import { createPlayer } from './player.ts';
import { MAX_ITEMS, MAX_LAYOUTS, MAX_PARAS, MAX_TEXT, openedDeck, reopens } from './model.ts';
import { type FileUrl, fontName, forgetFits } from './render.ts';
import { refreshedChart } from './sheetChart.ts';
import { createShow } from './show.ts';
import { bodyState, styledBody, type TextPatch, type TextState } from './text.ts';
import { newDeck, wholeDeck, withTheme } from './themes.ts';
import { deckView } from './viewer.ts';
import { everyOnPage, onPage, pageLife } from '../pageLife.ts';

// The presentation editor at /app/decks/{rkey}. The deck lives in a
// cc.coffeencode.drive.deck record in the person's private space. Like a
// spreadsheet it saves every 15 seconds while there are changes, keeps a local
// backup, saves a version every minute and, while shared, updates the public
// copy. It also edits templates (/app/deck/template/{rkey}/edit) and presentations
// in a group or shared with people (groups/file.ts), together with whoever else
// has them open when that's turned on (live/).

const SYNC_INTERVAL_MS = 15_000;
const CLIP_TYPE = 'application/x-at-deck';
const SMALL = '(max-width: 759px)';

export type DeckEditorOptions = {
  root: HTMLElement;
  store: DocsStore;
  rkey: string;
  avatarUrl?: string;
  accountLabel?: string;
  onSignOut: () => void;
  importFile?: File;
  // The record is a template (cc.coffeencode.drive.deckTemplate).
  template?: boolean;
  group?: GroupFile<DeckShape>;
  // One of your own, which may be open on another of your devices (live/own.ts).
  own?: OwnFile<DeckShape>;
};
type Clip = { from: string; items?: Item[]; slides?: Slide[]; layouts?: Layout[]; text: string };

const deckTitleOf = (record: Record<string, unknown> | undefined) => (typeof record?.title === 'string' ? record.title.trim() : '');
const timeNow = () => new Date().toLocaleTimeString(undefined, { timeStyle: 'short' });

export async function mountDeckEditor({ root, store, rkey, avatarUrl, accountLabel, onSignOut, importFile, template: isTemplate = false, group, own }: DeckEditorOptions) {
  const life = pageLife();
  const { did } = store;
  root.innerHTML = deckMarkup(shareDialogFor('deck'));
  const page = root.querySelector<HTMLElement>('[data-doc-editor]')!;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => page.querySelector<T>(selector)!;
  const statusEl = $('[data-doc-status]');
  const setStatus = (said: string) => { const text = inDemo() ? saidInDemo(said) : said; statusEl.textContent = text; statusEl.title = text; };
  const titleInput = $<HTMLInputElement>('[data-deck-title]');
  const toolbar = $('[data-doc-toolbar]');
  const workspace = $('[data-doc-workspace]');
  const notesBox = $<HTMLTextAreaElement>('[data-deck-notes-text]');
  if (isTemplate) {
    page.querySelectorAll<HTMLElement>('.doc-bar__folder, .doc-bar__tags, .doc-bar__tag-add, .doc-bar [data-action="versionHistory"], .doc-bar [data-action="share"]').forEach((element) => { element.hidden = true; });
    $('[data-deck-template-done]').hidden = false;
    titleInput.placeholder = 'Untitled template';
    titleInput.setAttribute('aria-label', 'Template name');
  }
  if (group) groupChrome(page, group);
  // Shared with people one by one. Folders, tags and public copies are in your
  // own space, not in the presentation's.
  const shared = group?.document;
  const personal = shared?.personal ?? store;
  // Set when others can edit this at the same time (live/session.ts).
  const together = group?.live ?? own?.live;
  const live = together?.session;
  const side = live?.makeDoc();
  const templatesOn = !isTemplate && !group && featureOn('templates');
  if (avatarUrl) {
    const avatar = $<HTMLImageElement>('[data-doc-avatar]');
    avatar.src = avatarUrl;
    avatar.hidden = false;
    $('[data-doc-avatar-placeholder]').hidden = true;
  }

  const state = {
    createdAt: undefined as string | undefined, title: '', version: 0, savedVersion: -1, deleted: false, syncing: false, exists: false,
    // Being moved to a space of its own, to share it: nothing here may write to it.
    moving: false,
    folder: undefined as string | undefined, tags: [] as string[], template: undefined as Template | undefined,
    // When the stored presentation was last changed, as far as this page knows.
  };
  let loaded = false;
  const markDirty = () => { state.version += 1; queueBackup(); };
  const unsaved = () => (live ? live.unsaved : state.version !== state.savedVersion);
  // Nothing can be changed any more: editing together stopped here.
  let closing = false;
  const shut = () => closing || Boolean(live?.ended);

  // --- Where someone is ---
  let slideId = '';
  // Set while the master (undefined id) or a layout is being edited.
  let master: { layout: string | undefined } | undefined;
  let picked = new Set<string>();
  let anchor = '';
  let selection: string[] = [];
  let animPicked: string[] = [];
  const history = createHistory(newDeck(), () => ({ slide: slideId, items: selection }), () => changed());
  const deck = () => history.deck;
  const slideAt = () => Math.max(0, deck().slides.findIndex((s) => s.id === slideId));
  const slide = () => (master ? undefined : deck().slides[slideAt()]);
  const layout = (): Layout | undefined => { if (master) return deck().layouts.find((l) => l.id === master!.layout); const now = slide(); return now && layoutOf(deck(), now); };
  const items = (): Item[] => (master ? (layout() ?? deck().master).items : slide()?.items ?? []);
  const chosenRaw = () => selection.flatMap((id) => items().find((item) => item.id === id) ?? []);
  const full = <T extends Item>(item: T): T => (master ? item : resolved(deck(), layout(), item));

  const withItems = (next: Item[]): Deck => {
    const now = deck();
    if (master) return master.layout ? { ...now, layouts: now.layouts.map((l) => (l.id === master!.layout ? { ...l, items: next } : l)) } : { ...now, master: { ...now.master, items: next } };
    const at = slideAt();
    const before = now.slides[at];
    if (!before) return now;
    const gone = new Set(before.items.filter((item) => !next.some((other) => other.id === item.id)).map((item) => item.id));
    const kept = gone.size ? withoutItems(before, gone) : before;
    return { ...now, slides: now.slides.map((s, i) => (i === at ? reconnected(now, { ...kept, items: next }) : s)) };
  };
  const setItems = (update: (items: Item[]) => Item[], key?: string) => { const next = update(items()); if (next !== items()) history.set(withItems(next), key); };
  const changeItems = (update: (item: Item) => Item, key?: string) => { const ids = new Set(selection); setItems((all) => all.map((item) => (ids.has(item.id) ? update(item) : item)), key && `${key}:${selection.join()}`); };
  // The chosen slides, or all of them.
  const changeSlides = (update: (slide: Slide) => Slide, key?: string, all = false) => {
    const ids = picked.size ? picked : new Set([slideId]);
    history.set({ ...deck(), slides: deck().slides.map((s) => (all || ids.has(s.id) ? update(s) : s)) }, key);
  };
  // More than this wouldn't be there when it's opened again.
  const room = (more: number) => {
    if (more <= 0 || items().length + more <= MAX_ITEMS) return true;
    setStatus(`A slide can have ${MAX_ITEMS} things on it at most.`);
    return false;
  };
  const roomForSlides = (more: number) => {
    if (deck().slides.length + more <= MAX_SLIDES) return true;
    setStatus(`A presentation can have ${MAX_SLIDES} slides at most.`);
    return false;
  };
  // The chosen things, for changing them once a file has been uploaded: by then
  // something else may be chosen.
  const holding = () => {
    const [ids, at, on] = [new Set(selection), slideId, master];
    return (update: (item: Item) => Item) => {
      const now = deck();
      const each = <T extends { items: Item[] }>(one: T): T => ({ ...one, items: one.items.map((item) => (ids.has(item.id) ? update(item) : item)) });
      if (!on) history.set({ ...now, slides: now.slides.map((s) => (s.id === at ? each(s) : s)) });
      else if (on.layout) history.set({ ...now, layouts: now.layouts.map((l) => (l.id === on.layout ? each(l) : l)) });
      else history.set({ ...now, master: each(now.master) });
    };
  };
  const insert = (added: Item[], { typing = false, instead }: { typing?: boolean; instead?: string } = {}) => {
    canvas.stopEditing();
    if (!room(added.length - (instead ? 1 : 0))) return;
    setItems((all) => [...all.filter((item) => item.id !== instead), ...added]);
    select(added.map((item) => item.id));
    if (typing) canvas.editText(added[0].id); else canvas.root.focus({ preventScroll: true });
  };

  // --- Files ---
  // What was just uploaded can't be read back from the space until it's saved.
  const local = new Map<string, string>();
  const url: FileUrl = (blob) => { const cid = blob.ref.$link; const own = local.get(cid); return own ? Promise.resolve(own) : store.blobUrl(cid); };
  const upload = async (file: File, kind: 'image' | 'file'): Promise<FileBlob> => {
    if (file.size > (kind === 'image' ? IMAGE_MAX_BYTES : VIDEO_MAX_BYTES)) throw new Error(`${file.name || 'That file'} is too large: ${kind === 'image' ? 'pictures can be 20 MB' : 'videos and sounds can be 100 MB'} at most.`);
    setStatus(`Uploading ${file.name || 'the file'}…`);
    const blob = cleanBlob(JSON.parse(JSON.stringify(await store.uploadBlob(file))));
    if (!blob) throw new Error('Your account’s host didn’t return the uploaded file.');
    local.set(blob.ref.$link, URL.createObjectURL(file));
    // The others can see it before the presentation is saved.
    await together?.uploads.add(blob).catch(() => { /* they see it once it's saved */ });
    setStatus('');
    return blob;
  };
  const choose = (input: HTMLInputElement) => new Promise<File[]>((resolve) => {
    input.value = '';
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
  const imageInput = $<HTMLInputElement>('[data-deck-image]');
  const mediaInput = $<HTMLInputElement>('[data-deck-media]');
  const uploadImage = async () => {
    imageInput.multiple = false;
    const [file] = await choose(imageInput);
    imageInput.multiple = true;
    if (!file) return undefined;
    try { return await upload(file, 'image'); } catch (error) { setStatus(errorMessage(error)); return undefined; }
  };
  // For what's chosen now, so only while that's still what is chosen.
  const pickImage = async () => {
    const here = () => [placeName(), ...picked, ...selection].join();
    const was = here();
    const blob = await uploadImage();
    if (!blob || here() === was) return blob;
    setStatus('That picture wasn’t used, as something else was chosen while it was uploading.');
    return undefined;
  };

  // --- The canvas ---
  const ink = { pen: { color: 'a2', w: 8 } as Ink, marker: { color: '#ffe066', w: 36, marker: true } as Ink };
  const canvas = createCanvas({
    root: $('[data-deck-canvas]'),
    host: {
      deck, slide, layout, items, number: () => slideAt() + 1, url,
      selection: () => selection, select: (ids) => select(ids),
      begin: () => history.begin(), end: () => { history.end(); later(); }, cancel: () => history.cancel(),
      live: (next) => history.set(withItems(next)), settle: (next) => { history.settle(withItems(next)); },
      setGuides: (guides) => { const { guides: _old, ...rest } = deck(); history.set(guides.length ? { ...rest, guides } : rest, 'guides'); },
      onState: () => later(), onTool: () => later(),
      typing: (event) => {
        if (!filling || event.isComposing || (event.key !== 'Tab' && event.key !== 'Escape')) return false;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Tab') goToBlank(event.shiftKey); else stopFill();
        return true;
      },
      openItem: (item) => {
        if (item.type === 'chart') openData(item);
        else if (item.type === 'shape' && item.ph?.type === 'picture') void fillPicture(item);
        else showPanel('format');
      },
      contextMenu: (event, item) => openItemMenu(event, item),
      drop: (event, at) => { void dropped(event, at); },
      room, textFull: () => setStatus(`A text box can have ${MAX_TEXT.toLocaleString()} characters and ${MAX_PARAS} lines at most.`),
      editable: () => loaded && !state.deleted && !shut() && !small.matches,
      drawn: () => { people?.draw(); comments?.paint(); },
      textPlugins: () => [spell.plugin],
    },
  });
  // Everyone else, once it's edited together.
  let people: People | undefined;
  // Set up below (see Comments).
  let comments: ReturnType<typeof createDeckComments> | undefined;
  // The slide someone is on, or the layout they're changing.
  const placeName = () => (master ? `layout:${master.layout ?? ''}` : slideId);
  const film = createFilm($('[data-deck-film]'), {
    here: (id) => people?.on(id) ?? [], comments: (id) => comments?.count(id) ?? 0,
    deck, url, layout: () => (master ? master.layout ?? 'master' : undefined), current: () => (master ? master.layout ?? 'master' : slideId), picked: () => (master ? new Set() : picked),
    go: (id, how) => {
      $('[data-deck-film]').focus({ preventScroll: true });
      if (master) { master = { layout: id === 'master' ? undefined : id }; canvas.stopEditing(); select([]); refresh(); return; }
      if (how === 'toggle' && (id !== slideId || picked.size > 1)) {
        const next = new Set(picked);
        if (next.has(id)) next.delete(id); else next.add(id);
        goTo(next.has(id) ? id : next.has(slideId) ? slideId : [...next][0], next);
      } else if (how === 'range') {
        const ids = deck().slides.map((s) => s.id);
        const [a, b] = [ids.indexOf(anchor || slideId), ids.indexOf(id)].sort((x, y) => x - y);
        const from = anchor;
        goTo(id, new Set(ids.slice(Math.max(0, a), b + 1)));
        anchor = from;
      } else goTo(id);
    },
    move: (before) => {
      const moving = deck().slides.filter((s) => picked.has(s.id));
      const rest = deck().slides.filter((s) => !picked.has(s.id));
      // Before the first one that stays, from where it was dropped.
      const order = deck().slides;
      const from = before ? order.findIndex((s) => s.id === before) : order.length;
      const next = order.slice(from).find((s) => !picked.has(s.id));
      const at = next ? rest.indexOf(next) : rest.length;
      history.set({ ...deck(), slides: [...rest.slice(0, at), ...moving, ...rest.slice(at)] });
    },
    menu: (event, id) => showContextMenu(event.clientX, event.clientY, master
      ? [{ id: 'newLayout', label: 'New layout' }, ...(id === 'master' ? [] : [{ id: 'duplicateLayout', label: 'Duplicate layout' }, { id: 'deleteLayout', label: 'Delete layout' }])]
      : [{ id: 'cut', label: 'Cut' }, { id: 'copy', label: 'Copy' }, { id: 'paste', label: 'Paste' }, 'separator', { id: 'newSlide', label: 'New slide' }, { id: 'duplicateSlide', label: picked.size > 1 ? `Duplicate ${picked.size} slides` : 'Duplicate slide' }, { id: 'deleteSlide', label: picked.size > 1 ? `Delete ${picked.size} slides` : 'Delete slide' }, { id: 'skipSlide', label: 'Skip slide' }, 'separator', { id: 'layout', label: 'Change layout…' }, { id: 'panel:design', label: 'Theme and background' }, { id: 'panel:animate', label: 'Transition' }], handlers),
  });

  function select(ids: string[]) {
    if (ids.length === selection.length && ids.every((id, i) => id === selection[i])) return;
    const editing = canvas.editing();
    if (editing && (ids.length !== 1 || ids[0] !== editing.id)) { selection = ids; canvas.stopEditing(); }
    selection = ids;
    if (look && ids.length) useLook();
    canvas.drawOverlay();
    comments?.selected(master ? undefined : slideId, ids);
    live?.moved();
    later();
  }
  function goTo(id: string, set?: Set<string>) {
    if (!deck().slides.some((s) => s.id === id)) id = deck().slides[0]?.id ?? '';
    if (id !== slideId) { window.setTimeout(() => live?.moved()); canvas.stopEditing(); if (canvas.tool().kind !== 'ink' && canvas.tool().kind !== 'eraser') canvas.setTool({ kind: 'select' }); canvas.leaveGroup(); selection = []; animPicked = []; }
    slideId = id;
    picked = set ?? new Set([id]);
    if (!set) anchor = id;
    refresh();
    film.reveal();
  }

  // --- Keeping everything on screen in step ---
  function changed() {
    if (!loaded) return;
    if (shut()) return;
    markDirty();
    tellOthers();
    settleIn();
    canvas.draw();
    later();
  }
  // What's on screen is still there, or something near it is.
  function settleIn() {
    if (!master && !deck().slides.some((s) => s.id === slideId)) { slideId = deck().slides[Math.min(lastAt, deck().slides.length - 1)]?.id ?? ''; picked = new Set([slideId]); }
    if (master?.layout && !layout()) master = { layout: undefined };
    if (selection.length) { const known = new Set(items().map((item) => item.id)); if (selection.some((id) => !known.has(id))) selection = selection.filter((id) => known.has(id)); }
    lastAt = slideAt();
    live?.moved();
  }
  // --- Together ---
  let seen = side?.tree;
  const contentsNow = (): Contents => ({ title: state.title, deck: deck() });
  function tellOthers() {
    if (!side || !live) return;
    const was = side.tree;
    side.edit(contentsNow());
    seen = side.tree;
    people?.carry((at) => side.carry(at, was, side.tree));
    live.changed();
  }
  // Someone else changed it, or something done here turned out not to fit.
  const takeIn = () => {
    const was = seen!;
    seen = side!.tree;
    const { title, deck: next } = side!.contents;
    if (title !== state.title) { state.title = title; showTitle(); }
    history.receive(next);
    people?.carry((at) => side!.carry(at, was, seen!));
    settleIn();
    canvas.receive();
    updateNotes();
    markDirty();
    if (small.matches) fitScreen(); else later();
  };
  let lastAt = 0;
  let waiting = 0;
  let filmWaiting = 0;
  function later() {
    if (!waiting) waiting = window.requestAnimationFrame(() => { waiting = 0; updateToolbar(); updatePaths(); panel.update(); updateNotes(); });
    // Small pictures of the slides can wait until a drag is over.
    if (!filmWaiting) filmWaiting = window.setTimeout(() => { filmWaiting = 0; if (canvas.busy()) { later(); return; } comments?.changed(); film.update(); void fonts(); if (loaded && filling) showFill(); }, 60);
  }
  function refresh() { canvas.draw(); film.update(); later(); }
  let known = '';
  const fonts = async () => {
    const names = deckFonts(deck());
    if (names.join() === known) return;
    known = names.join();
    await Promise.all(names.map((name) => loadFont(name)));
    await document.fonts.ready;
    forgetFits();
    canvas.redraw();
    film.redraw();
  };

  // --- Text ---
  const cellBody = (item: TableItem) => { const at = canvas.cells(); const box = at && rangeOf(at); return item.cells[box?.top ?? 0]?.[box?.left ?? 0]; };
  const textState = (): TextState | undefined => {
    const editing = canvas.editing();
    if (editing) return editing.editor.state();
    const item = chosenRaw().find((one) => one.type === 'shape' || one.type === 'table');
    if (item?.type === 'table') { const cell = cellBody(item); return cell && bodyState({ ...cell.text, style: { size: 28, ...cell.text.style } }); }
    return item?.type === 'shape' ? bodyState(full(item).text ?? BLANK) : undefined;
  };
  const BLANK: TextBody = { paras: [{ runs: [] }], valign: 'middle', style: { align: 'center' } };
  const setText = (patch: TextPatch, key?: string) => {
    const editing = canvas.editing();
    if (editing) { editing.editor.apply(patch); return; }
    changeItems((item) => {
      if (item.type === 'shape') return { ...item, text: styledBody(item.text ?? BLANK, patch) };
      if (item.type === 'table') return changedCells(item, canvas.cells(), (cell) => ({ ...cell, text: styledBody(cell.text, patch) }));
      return item;
    }, key ?? Object.keys(patch).join());
  };
  const toggleText = (key: 'b' | 'i' | 'u' | 's') => setText({ [key]: !textState()?.[key] });
  const setSize = (points: number) => { if (Number.isFinite(points) && points > 0) setText({ size: Math.round(Math.min(800, Math.max(1, points)) * 2) }, 'size'); };

  // --- Spelling, in the slide's text and the notes ---
  adoptOldDictionary(did);
  const spellDeps = {
    did, loadRemoteDictionary: () => store.getDictionary(), saveRemoteDictionary: (merge: Parameters<DocsStore['updateDictionary']>[0]) => store.updateDictionary(merge),
    onUnsaved: () => toast('Saved in this browser only, because your dictionary couldn’t be reached.'),
  };
  const checker = createChecker(spellDeps);
  const spell = createSpellcheck(spellDeps, checker);
  const noteSpelling = createFieldSpelling(spellDeps, { checker });
  const setSpelling = (on: boolean) => {
    setSpellPreference(on);
    const view = canvas.editing()?.editor.view;
    if (view) spell.setEnabled(view, on);
    noteSpelling.setEnabled(on);
  };
  const nextProblem = async () => {
    if (!await checker.ready()) { setStatus('The spelling checker couldn’t load.'); return; }
    canvas.stopEditing();
    const { slides } = deck();
    const at = slideAt();
    const seen = `${slideId}:${selection[0] ?? ''}`;
    // From after what's chosen now, round to it again.
    const places = [...slides.slice(at), ...slides.slice(0, at)].flatMap((s) => s.items.flatMap((item) => (item.type === 'shape' && item.text ? [{ slide: s, item, text: item.text }] : [])));
    const from = places.findIndex((p) => `${p.slide.id}:${p.item.id}` === seen);
    setStatus('Checking…');
    for (const { slide: one, item, text } of [...places.slice(from + 1), ...places.slice(0, from + 1)]) {
      let before = 0;
      for (const p of text.paras) {
        const words = p.runs.map((run) => run.t).join('');
        const [lint] = words.trim() ? await checker.lint(words) : [];
        if (lint) {
          goTo(one.id);
          canvas.editText(item.id);
          const { view } = canvas.editing()!.editor;
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, before + 1 + lint.start, before + 1 + lint.end)));
          setStatus(lint.message);
          return;
        }
        before += p.runs.reduce((n, run) => n + run.t.length, 0) + 2;
      }
    }
    setStatus('No spelling or grammar problems found.');
  };

  // --- Notes ---
  let composingNotes = false;
  // What's in the box as the presentation last heard of it.
  let notesGiven = '';
  notesBox.addEventListener('compositionstart', () => { composingNotes = true; });
  notesBox.addEventListener('compositionend', () => { composingNotes = false; later(); });
  const updateNotes = () => {
    const now = slide();
    notesBox.disabled = !now || shut();
    // While someone writes in it too: the toolbar's undo changes them, and
    // together, so can someone else.
    if (composingNotes) return;
    const value = (now?.notes ?? '').replace(/\r\n?/g, '\n');
    if (notesBox.value !== value) { if (notesBox.dataset.slide === now?.id) fillField(notesBox, value); else notesBox.value = value; noteSpelling.refresh(); }
    notesGiven = notesBox.value;
    notesBox.dataset.slide = now?.id ?? '';
  };
  notesBox.addEventListener('input', () => {
    const id = notesBox.dataset.slide;
    // Someone else's words that aren't in the box yet stay.
    const value = mergeText(notesGiven, notesBox.value, deck().slides.find((s) => s.id === id)?.notes ?? '');
    notesGiven = notesBox.value;
    history.set({ ...deck(), slides: deck().slides.map((s) => { if (s.id !== id) return s; const { notes: _old, ...rest } = s; return value ? { ...rest, notes: value } : rest; }) }, `notes:${id}`);
  });
  noteSpelling.watch($('[data-deck-notes]'));
  const notesHeight = (px: number) => { const height = Math.min(window.innerHeight * 0.6, Math.max(40, px)); workspace.style.setProperty('--deck-notes-h', `${height}px`); try { localStorage.setItem('docs:deck-notes', String(Math.round(height))); } catch { /* best effort */ } };
  const grip = $('[data-deck-notes-grip]');
  grip.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    grip.setPointerCapture(event.pointerId);
    const start = notesBox.offsetHeight + event.clientY;
    const move = (e: PointerEvent) => notesHeight(start - e.clientY);
    grip.addEventListener('pointermove', move);
    grip.addEventListener('lostpointercapture', () => grip.removeEventListener('pointermove', move), { once: true });
  });
  grip.addEventListener('keydown', (event) => { const by = { ArrowUp: 24, ArrowDown: -24 }[event.key]; if (by) { event.preventDefault(); notesHeight(notesBox.offsetHeight + by); } });

  // --- Side panel ---
  const versionsPanel = $('[data-doc-versions]');
  const commentsSide = $('[data-doc-comments]');
  // One panel at a time goes beside the slide.
  const showSide = () => {
    page.classList.toggle('has-side', Boolean(panel.name) || !versionsPanel.hidden || !commentsSide.hidden);
    $('[data-action="versionHistory"]').setAttribute('aria-pressed', String(!versionsPanel.hidden));
    $('[data-action="comments"]').setAttribute('aria-pressed', String(!commentsSide.hidden));
  };
  const setGround = (fill: Fill | undefined, all = false) => {
    if (master) {
      const now = deck();
      if (master.layout) history.set({ ...now, layouts: now.layouts.map((l) => { if (l.id !== master!.layout) return l; const { bg: _old, ...rest } = l; return fill ? { ...rest, bg: fill } : rest; }) }, 'ground');
      else history.set({ ...now, master: { ...now.master, bg: fill ?? { type: 'solid', color: 'bg' } } }, 'ground');
      return;
    }
    changeSlides((s) => { const { bg: _old, ...rest } = s; return fill ? { ...rest, bg: fill } : rest; }, 'ground', all);
    if (all) setStatus('Every slide has this background now.');
  };
  const api: EditorApi = {
    deck, slide, layout, master: () => Boolean(master), items, url, nameOf: itemName, setText, textState, pickImage, setGround,
    chosen: () => chosenRaw().map(full), select: (ids) => { select(ids); later(); }, run: (id) => run(id),
    change: changeItems, changeItems: setItems, changeSlides, changeDeck: (update, key) => history.set(update(deck()), key),
    ground: () => (master ? (master.layout ? layout()?.bg : deck().master.bg) : slide()?.bg),
    cells: () => canvas.cells(), editData: (item) => openData(item), updateChart: (item) => { void updateCharts([item.id]); },
    setPlace: (box) => changeItems((item) => { const next = { ...canvas.freed(item), ...box } as Item; if (box.rot !== undefined) { const rot = ((box.rot % 360) + 360) % 360; if (rot) next.rot = rot; else delete next.rot; } return next.type === 'table' ? resizedTable(next) : next; }, 'place'),
    preview: (what) => preview(what), selectedAnims: () => animPicked, selectAnims: (ids) => { animPicked = ids; later(); },
    drawPath: (done) => {
      const [item] = chosenRaw().map(full);
      if (!item) return;
      setStatus('Draw the way it goes, starting anywhere.');
      canvas.setTool({ kind: 'path', done: (points) => {
        canvas.setTool({ kind: 'select' });
        if (points.length < 2) return;
        const [[x, y]] = points;
        done(points.map(([px, py]) => `${Math.round(px - x)},${Math.round(py - y)}`).join(' '));
        select([item.id]);
      } });
    },
    setTheme: (id) => { history.set(withTheme(deck(), id)); forgetFits(); },
  };
  // A table made wider or taller by typing a size: its columns and rows with it.
  const resizedTable = (item: TableItem): TableItem => {
    const fit = (list: number[], to: number) => { const total = list.reduce((a, b) => a + b, 0); return list.map((n) => Math.max(20, Math.round((n * to) / total))); };
    const next = { ...item, cols: fit(item.cols, item.w), rows: fit(item.rows, item.h) };
    return { ...next, w: next.cols.reduce((a, b) => a + b, 0), h: next.rows.reduce((a, b) => a + b, 0) };
  };
  const panel = createPanel($('[data-deck-panel]'), api, () => showPanel(undefined));
  function showPanel(name: PanelName | undefined) {
    if (name && !versionsPanel.hidden) versions?.closePanel();
    if (name) commentsSide.hidden = true;
    panel.show(name);
    showSide();
    if (name !== 'animate') animPicked = [];
    later();
  }
  const updatePaths = () => {
    const now = slide();
    const anims = panel.name === 'animate' ? now?.anims?.filter((anim) => anim.cls === 'path') ?? [] : [];
    canvas.setPaths(anims.length ? { anims, change: (id, path) => changeSlides((s) => ({ ...s, anims: s.anims?.map((a): Anim => (a.id === id ? { ...a, path } : a)) }), `path:${id}`) } : undefined, animPicked);
  };

  // --- Trying out transitions and animations, over the canvas ---
  let endPreview = () => {};
  const preview = (what: 'slide' | string[]) => {
    endPreview();
    const now = slide();
    const at = canvas.slideElement()?.getBoundingClientRect();
    if (!now || !at) return;
    canvas.stopEditing();
    const { transition, anims = [], ...still } = now;
    const run = what === 'slide' ? anims.map((a) => ({ ...a, start: a.start === 'click' ? 'after' as const : a.start })) : anims.filter((a) => what.includes(a.id)).map((a, i) => (i ? a : { ...a, start: 'after' as const }));
    const before = what === 'slide' ? deck().slides[slideAt() - 1] ?? { id: 'before', layout: 'blank', items: [], bg: { type: 'solid' as const, color: '#000000' } } : undefined;
    const shown: Slide = { ...still, ...(transition && before ? { transition: { type: transition.type, ms: transition.ms, ...(transition.dir ? { dir: transition.dir } : {}) } } : {}), ...(run.length ? { anims: run } : {}) };
    const holder = h('div', { class: 'deck-preview', style: `left:${at.left}px;top:${at.top}px;width:${at.width}px;height:${at.height}px` });
    document.body.append(holder);
    const { hidden: _h, transition: _t, anims: _a, ...plain } = before ?? shown;
    const player = createPlayer({ mount: holder, url, deck: { ...deck(), slides: before ? [plain, shown] : [shown] } });
    if (before) { player.show(0, { still: true }); player.next(); } else player.show(0);
    const watch = everyOnPage(() => { if (!player.playing) endPreview(); }, 350);
    const stop = () => endPreview();
    holder.addEventListener('pointerdown', stop);
    endPreview = () => { window.clearInterval(watch); player.destroy(); holder.remove(); endPreview = () => {}; };
  };

  // --- Putting things on the slide ---
  const middle = (w: number, hh: number): Box => { const { size } = deck(); const k = Math.min(1, (size.w * 0.9) / w, (size.h * 0.9) / hh); return { x: Math.round((size.w - w * k) / 2), y: Math.round((size.h - hh * k) / 2), w: Math.round(w * k), h: Math.round(hh * k) }; };
  const ready = () => canvas.setTool({ kind: 'select' });
  const startText = () => canvas.setTool({ kind: 'insert', done: (box, clicked) => {
    ready();
    const w = clicked ? 640 : Math.max(60, box.w);
    insert([{ id: newId(), type: 'shape', geom: 'rect', x: Math.round(box.x), y: Math.round(clicked ? box.y - 30 : box.y), w, h: clicked ? 60 : Math.max(48, box.h), text: { paras: [{ runs: [] }], fit: 'grow', valign: 'top' } }], { typing: true });
  } });
  const startShape = (geom: string) => canvas.setTool({ kind: 'insert', done: (box, clicked) => {
    ready();
    const size = clicked ? { x: Math.round(box.x - 160), y: Math.round(box.y - (geom === 'rect' ? 100 : 160)), w: 320, h: geom === 'rect' ? 200 : 320 } : { x: box.x, y: box.y, w: Math.max(8, box.w), h: Math.max(8, box.h) };
    insert([{ id: newId(), type: 'shape', geom, ...size, fill: { type: 'solid', color: 'a1' }, text: { paras: [{ runs: [] }], valign: 'middle', style: { align: 'center', color: 'bg' } } }]);
  } });
  const startLine = ({ kind, start, end }: LinePick) => canvas.setTool({ kind: 'insert', line: kind, done: (box, clicked) => {
    ready();
    const at = clicked ? { x: Math.round(box.x), y: Math.round(box.y), w: 400, h: 0 } : { x: box.x, y: box.y, w: box.w, h: box.h, ...(box.flipH ? { flipH: true } : {}), ...(box.flipV ? { flipV: true } : {}), ...(box.from ? { from: box.from } : {}), ...(box.to ? { to: box.to } : {}) };
    insert([{ id: newId(), type: 'line', kind, line: { color: 'text', w: 4 }, ...(start ? { start } : {}), ...(end ? { end } : {}), ...at } as LineItem]);
  } });
  const draw = (tool: 'pen' | 'marker' | 'eraser') => canvas.setTool(tool === 'eraser' ? { kind: 'eraser' } : { kind: 'ink', ink: ink[tool] });
  const startPolygon = () => { setStatus('Click for each corner. Click the first one again to close the shape, or double-click to end a line.'); canvas.setTool({ kind: 'polygon', done: (points, closed) => { ready(); if (points.length > 1) insert([polygonItem(points, closed, closed ? { fill: { type: 'solid', color: 'a1' } } : { line: { color: 'text', w: 4 } })]); } }); };
  const addTable = (rows: number, cols: number) => {
    const w = Math.round(deck().size.w * 0.8);
    const each = Math.round(w / cols);
    settle({ id: newId(), type: 'table', ...middle(each * cols, rows * 66), cols: Array(cols).fill(each), rows: Array(rows).fill(66), cells: Array.from({ length: rows }, () => Array.from({ length: cols }, (): Cell => ({ text: { paras: [{ runs: [] }] } }))), header: true, look: 'plain', w: each * cols, h: rows * 66 }, false);
  };
  // An icon is a shape once it's here: its outline is kept, so it can take any
  // of the theme's colors, and nobody else needs Font Awesome to see it.
  const outlineOf = async (choice: IconChoice) => {
    const shape = await iconShape(choice.name, choice.style as FontAwesomeStyle).catch(() => undefined);
    if (!shape) setStatus('Couldn’t reach Font Awesome. Check your connection and try again.');
    return shape && iconOutline(shape);
  };
  // An emoji is a picture of its own, for the same reason.
  const emojiOf = async (choice: IconChoice) => {
    setStatus('Adding the emoji…');
    const image = await iconPng(iconFrom(choice)!);
    if (!image) { setStatus('Couldn’t reach Blue Emoji. Check your connection and try again.'); return undefined; }
    try {
      const blob = await upload(new File([image.data as BlobPart], `${choice.name}.png`, { type: 'image/png' }), 'image');
      setStatus('');
      return { blob, ratio: image.width / image.height, name: `${choice.name} emoji`, alt: iconLabel(iconFrom(choice)!) };
    } catch (error) { setStatus(errorMessage(error)); return undefined; }
  };
  const addIcon = async (choice: IconChoice) => {
    if (isMoji(choice)) {
      const made = await emojiOf(choice);
      if (made) insert([{ id: newId(), type: 'image', blob: made.blob, ...middle(Math.round(240 * made.ratio), 240), name: made.name, alt: made.alt }]);
      return;
    }
    const path = await outlineOf(choice);
    if (!path) return;
    const h = 240;
    const w = Math.max(1, Math.round((h * path.w) / path.h));
    const name = `${choice.label} icon`;
    insert([{ id: newId(), type: 'shape', geom: 'custom', ...middle(w, h), path, fill: { type: 'solid', color: 'a1' }, name, alt: name }]);
  };
  // Another icon in the place of one: as tall, in the same middle, with its
  // colors, its turn and whatever moves it.
  const changeIcon = async (choice: IconChoice, change: ReturnType<typeof holding>) => {
    if (isMoji(choice)) {
      const made = await emojiOf(choice);
      if (made) change((item) => {
        if (!isIcon(item)) return item;
        const { geom: _geom, adj: _adj, path: _path, fill: _fill, line: _line, text: _text, ...kept } = item;
        const w = Math.max(1, Math.round(item.h * made.ratio));
        return { ...kept, type: 'image', blob: made.blob, w, x: Math.round(item.x + (item.w - w) / 2), name: made.name, alt: item.alt === item.name ? made.alt : item.alt };
      });
      return;
    }
    const path = await outlineOf(choice);
    if (!path) return;
    change((item) => {
      if (!isIcon(item)) return item;
      const w = Math.max(1, Math.round((item.h * path.w) / path.h));
      const name = `${choice.label} icon`;
      // Words someone wrote to describe it themselves stay.
      return { ...item, path, w, x: Math.round(item.x + (item.w - w) / 2), name, ...(item.alt === item.name ? { alt: name } : {}) };
    });
  };
  const addChart = (chart: Omit<ChartItem, 'id' | 'x' | 'y' | 'w' | 'h'>) => { settle({ ...chart, id: newId(), ...middle(1200, 720) } as ChartItem, true); showPanel('format'); };
  const addDiagram = (kind: DiagramKind) => { settle({ id: newId(), type: 'diagram', kind, nodes: diagramNodes(kind), ...middle(1400, 760) }, true); showPanel('format'); };
  // Something big put on a slide whose text is still empty goes where the text
  // would have been.
  const settle = (item: Item, fill: boolean) => {
    const spot = master ? undefined : items().find((one): one is ShapeItem => one.type === 'shape' && one.ph?.type === 'body' && one.inherit === true && !one.text?.paras.some((p) => p.runs.some((run) => run.t)));
    if (!spot) { insert([item]); return; }
    const box = full(spot);
    const k = fill ? 1 : Math.min(1, box.w / item.w, box.h / item.h);
    const [w, hh] = fill ? [box.w, box.h] : [Math.round(item.w * k), Math.round(item.h * k)];
    const place = item.type === 'table' ? { x: box.x, y: box.y } : { x: Math.round(box.x + (box.w - w) / 2), y: Math.round(box.y + (box.h - hh) / 2) };
    const cols = item.type === 'table' ? item.cols.map(() => Math.round(box.w / item.cols.length)) : [];
    insert([{ ...item, ...(item.type === 'table' ? { cols, w: cols.reduce((a, b) => a + b, 0) } : { w, h: hh }), ...place } as Item], { instead: spot.id });
  };
  const imageItem = async (file: File): Promise<ImageItem> => {
    const blob = await upload(file, 'image');
    const { width, height } = await imageDimensions(local.get(blob.ref.$link)!);
    const { size } = deck();
    const k = Math.min(1.5, (size.w * 0.6) / width, (size.h * 0.7) / height);
    return { id: newId(), type: 'image', blob, ...middle(Math.max(8, width * k), Math.max(8, height * k)) };
  };
  const addImages = async (files: File[], at?: Point) => {
    try {
      const added: Item[] = [];
      for (const file of files.slice(0, 20)) { const item = await imageItem(file); const by = added.length * 36; added.push(at ? { ...item, x: Math.round(at[0] - item.w / 2) + by, y: Math.round(at[1] - item.h / 2) + by } : { ...item, x: item.x + by, y: item.y + by }); }
      // Dropped on an empty place for a picture, it fills that.
      const [only] = added;
      const spot = added.length === 1 && only.type === 'image' && !master ? items().find((item): item is ShapeItem => item.type === 'shape' && item.ph?.type === 'picture' && inside(full(item), at)) : undefined;
      if (spot) fillWith(spot, only as ImageItem); else if (added.length === 1 && !at) settle(added[0], false); else if (added.length) insert(added);
    } catch (error) { setStatus(errorMessage(error)); }
  };
  const inside = (box: Box, at?: Point) => !at || (at[0] >= box.x && at[0] <= box.x + box.w && at[1] >= box.y && at[1] <= box.y + box.h);
  // A picture that fills a place, with what doesn't fit cropped away.
  const fillWith = (spot: ShapeItem, image: ImageItem, { x, y, w, h: hh } = full(spot), change = (update: (item: Item) => Item) => setItems((all) => all.map(update))) => {
    const ratio = (image.w / image.h) / (w / hh);
    const off = Math.round((1 - (ratio > 1 ? 1 / ratio : ratio)) * 500);
    const crop = off > 2 ? (ratio > 1 ? { l: off, r: off, t: 0, b: 0 } : { l: 0, r: 0, t: off, b: off }) : undefined;
    change((item) => (item.id === spot.id ? { id: spot.id, type: 'image', blob: image.blob, x, y, w, h: hh, ph: spot.ph, ...(spot.inherit ? { inherit: true } : {}), ...(crop ? { crop } : {}) } : item));
    if (items().some((item) => item.id === spot.id)) select([spot.id]);
  };
  const fillPicture = async (spot: ShapeItem) => {
    select([spot.id]);
    const [box, change] = [full(spot), holding()];
    imageInput.multiple = false;
    const [file] = await choose(imageInput);
    imageInput.multiple = true;
    if (file) try { fillWith(spot, await imageItem(file), box, change); } catch (error) { setStatus(errorMessage(error)); }
  };
  const addMedia = async (kind: 'video' | 'audio', given?: File) => {
    let file = given;
    if (!file) { mediaInput.accept = `${kind}/*`; [file] = await choose(mediaInput); }
    if (!file) return;
    try {
      const blob = await upload(file, 'file');
      const { width, height } = kind === 'video' ? await videoDimensions(local.get(blob.ref.$link)!) : { width: 0, height: 0 };
      const box = kind === 'video' ? middle(1100, Math.round((1100 * height) / width)) : middle(640, 110);
      insert([{ id: newId(), type: 'media', kind, blob, ...box, name: file.name.replace(/\.[^.]+$/, '').slice(0, 200) } as MediaItem]);
      showPanel('format');
    } catch (error) {
      setStatus(error instanceof PermissionError && kind === 'audio' ? 'Sign in again to let AT Drive upload sound files.' : errorMessage(error));
    }
  };
  const addYoutube = async () => {
    const text = await promptDialog('Paste the address of the video.', '', { title: 'YouTube video', confirmLabel: 'Add video', placeholder: 'https://www.youtube.com/watch?v=…', inputMode: 'url' });
    if (!text) return;
    const video = youtubeId(text);
    if (!video) { setStatus('That isn’t the address of a YouTube video.'); return; }
    insert([{ id: newId(), type: 'media', kind: 'youtube', video, ...middle(1120, 630) }]);
  };
  const dropped = async (event: DragEvent, at: Point) => {
    const files = [...(event.dataTransfer?.files ?? [])];
    if (!files.length) { const words = event.dataTransfer?.getData('text/plain'); if (words) pasteText(words, at); return; }
    const deckFile = files.find((file) => /\.pptx$/i.test(file.name));
    if (deckFile) { await importInto(deckFile); return; }
    for (const file of files) if (/^(video|audio)\//.test(file.type)) await addMedia(file.type.startsWith('video') ? 'video' : 'audio', file);
    const images = files.filter((file) => file.type.startsWith('image/'));
    if (images.length) await addImages(images, at);
  };

  // --- Charts ---
  function openData(item: ChartItem) {
    editChartData(item, (data) => {
      const { id } = item;
      setItems((all) => all.map((one) => { if (one.id !== id || one.type !== 'chart') return one; const { sheet: _sheet, ...rest } = one; const same = JSON.stringify([one.cats, one.series]) === JSON.stringify([data.cats, data.series]); return same ? one : { ...rest, ...data }; }));
      if (item.sheet) setStatus('The chart has its own values now, so it’s no longer linked to the spreadsheet.');
    });
  }
  const updateCharts = async (only?: string[]) => {
    const linked = deck().slides.flatMap((s) => s.items.filter((item): item is ChartItem => item.type === 'chart' && Boolean(item.sheet) && (!only || only.includes(item.id))));
    if (!linked.length) { setStatus('No charts here come from a spreadsheet.'); return; }
    setStatus('Getting the latest values…');
    let missing = 0;
    const records = new Map<string, Promise<Record<string, unknown> | undefined>>();
    try {
      for (const chart of linked) {
        const { rkey: key } = chart.sheet!;
        if (!records.has(key)) records.set(key, store.getSheet(key));
        const record = await records.get(key);
        if (!record || !refreshedChart(chart, record)) missing += 1;
      }
    } catch (error) { setStatus(`The spreadsheet couldn’t be read: ${errorMessage(error)}`); return; }
    // As the charts are now: they can have been changed while it was read.
    const ids = new Set(linked.map((chart) => chart.id));
    const read = new Map(await Promise.all([...records].map(async ([key, record]) => [key, await record] as const)));
    const fresh = (item: Item): Item => { const record = item.type === 'chart' && ids.has(item.id) && item.sheet && read.get(item.sheet.rkey); return record ? refreshedChart(item as ChartItem, record) ?? item : item; };
    const done = linked.length - missing;
    if (done) history.set({ ...deck(), slides: deck().slides.map((s) => (s.items.some((item) => ids.has(item.id)) ? { ...s, items: s.items.map(fresh) } : s)) });
    setStatus(missing ? `${done ? `Updated ${done}. ` : ''}${missing === 1 ? 'One chart’s spreadsheet or cells are' : `${missing} charts’ spreadsheets or cells are`} no longer there.` : done === 1 ? 'The chart is up to date.' : `${done} charts are up to date.`);
  };

  // --- Slides ---
  const addSlide = (layoutId?: string) => {
    if (!roomForSlides(1)) return;
    const at = deck().slides.length ? slideAt() : -1;
    const now = deck().slides[at];
    // After the title slide comes one with text; otherwise more of the same.
    const like = layoutId ?? (now && now.layout !== 'title' && layoutOf(deck(), now) ? now.layout : deck().layouts.find((l) => l.id === 'content' || l.id === 'body')?.id ?? deck().layouts[1]?.id ?? 'blank');
    const added = newSlide(deck(), like);
    history.set({ ...deck(), slides: [...deck().slides.slice(0, at + 1), added, ...deck().slides.slice(at + 1)] });
    goTo(added.id);
  };
  const chosenSlides = () => deck().slides.filter((s) => picked.has(s.id) || (!picked.size && s.id === slideId));
  const duplicateSlides = () => {
    if (!chosenSlides().length || !roomForSlides(chosenSlides().length)) return;
    const copies = chosenSlides().map(copiedSlide);
    const last = Math.max(...chosenSlides().map((s) => deck().slides.indexOf(s)));
    history.set({ ...deck(), slides: [...deck().slides.slice(0, last + 1), ...copies, ...deck().slides.slice(last + 1)] });
    goTo(copies[0].id, new Set(copies.map((s) => s.id)));
  };
  const deleteSlides = () => {
    const gone = new Set(chosenSlides().map((s) => s.id));
    const at = slideAt();
    const rest = deck().slides.filter((s) => !gone.has(s.id));
    const next = rest[Math.min(rest.length - 1, deck().slides.slice(0, at).filter((s) => !gone.has(s.id)).length)] ?? newSlide(deck(), 'title');
    lastAt = at;
    history.set({ ...deck(), slides: rest.length ? rest : [next] });
    goTo(next.id);
  };
  const moveSlides = (to: 'up' | 'down' | 'first' | 'last') => {
    const all = [...deck().slides];
    const ids = new Set(chosenSlides().map((s) => s.id));
    if (to === 'first' || to === 'last') { const some = all.filter((s) => ids.has(s.id)); const rest = all.filter((s) => !ids.has(s.id)); history.set({ ...deck(), slides: to === 'first' ? [...some, ...rest] : [...rest, ...some] }); film.reveal(); return; }
    const order = to === 'up' ? all.map((_, i) => i) : all.map((_, i) => all.length - 1 - i);
    const by = to === 'up' ? -1 : 1;
    let stuck = true;
    for (const i of order) { if (!ids.has(all[i].id)) { stuck = false; continue; } if (stuck) continue; [all[i], all[i + by]] = [all[i + by], all[i]]; }
    history.set({ ...deck(), slides: all });
    film.update();
    film.reveal();
  };
  const changeLayout = (id: string) => changeSlides((s) => withLayout(deck(), s, id));
  const resetSlide = () => changeSlides((s) => {
    const own = layoutOf(deck(), s);
    const again = withLayout(deck(), s, s.layout);
    // Placed by the layout again, and with its look.
    return { ...again, items: again.items.map((item) => { if (!item.ph || item.type !== 'shape' || !own) return item; const { fill: _f, line: _l, text, ...rest } = item; return { ...rest, inherit: true, ...(text ? { text: { paras: text.paras.map(({ runs, level, list }) => ({ ...(level ? { level } : {}), ...(list ? { list } : {}), runs: runs.map(({ t, b, i, link }) => ({ t, ...(b ? { b } : {}), ...(i ? { i } : {}), ...(link ? { link } : {}) })) })) } } : {}) } as Item; }) };
  });
  const roomForLayouts = (more: number) => {
    if (more <= 0 || deck().layouts.length + more <= MAX_LAYOUTS) return true;
    setStatus(`A presentation can have ${MAX_LAYOUTS} layouts at most.`);
    return false;
  };
  const setMaster = (on: boolean) => {
    canvas.stopEditing();
    canvas.setTool({ kind: 'select' });
    selection = [];
    master = on ? { layout: slide()?.layout && layoutOf(deck(), slide()!) ? slide()!.layout : undefined } : undefined;
    page.classList.toggle('is-master', on);
    $('[data-deck-master-bar]').hidden = !on;
    showPanel(on ? 'layouts' : undefined);
    refresh();
    film.reveal();
  };
  const newLayout = (from?: Layout) => {
    if (!roomForLayouts(1)) return;
    const title = deck().layouts.flatMap((l) => l.items).find((item) => item.ph?.type === 'title' && item.type === 'shape');
    const added: Layout = from ? { ...from, id: newId(), name: `${from.name} copy`.slice(0, 100), items: copied(from.items) } : { id: newId(), name: 'New layout', items: title ? copied([title]) : [] };
    history.set({ ...deck(), layouts: [...deck().layouts, added] });
    master = { layout: added.id };
    selection = [];
    refresh();
    film.reveal();
  };
  const addPlaceholder = (type: PlaceholderType) => {
    const used = items().filter((item) => item.ph?.type === type).map((item) => item.ph!.i ?? 0);
    let i = 0;
    while (used.includes(i)) i += 1;
    const { size } = deck();
    insert([{ id: newId(), type: 'shape', geom: 'rect', x: Math.round(size.w * 0.1), y: Math.round(size.h * (type === 'title' ? 0.1 : 0.35)), w: Math.round(size.w * (type === 'picture' ? 0.4 : 0.8)), h: Math.round(size.h * (type === 'title' ? 0.16 : 0.45)), ph: { type, ...(i ? { i } : {}) }, text: { paras: [{ runs: [] }] } }]);
  };

  // --- Copy and paste ---
  let clip: Clip | undefined;
  let pastes = 0;
  const scope = shared ? window.location.pathname : group ? group.back : did;
  const slidesFocused = () => document.activeElement === $('[data-deck-film]') || $('[data-deck-film]').contains(document.activeElement);
  const copyNow = (): Clip | undefined => {
    if (master && !selection.length) return undefined;
    if (selection.length && !slidesFocused()) { const chosen = chosenRaw(); return { from: scope, items: items().filter((item) => chosen.includes(item)).map(full).map(({ inherit: _i, ...item }) => item as Item), text: chosen.map(itemText).filter(Boolean).join('\n') }; }
    if (!slidesFocused() && !picked.size) return undefined;
    const slides = chosenSlides();
    return { from: scope, slides, layouts: deck().layouts.filter((l) => slides.some((s) => s.layout === l.id)), text: slides.map((s) => s.items.map(itemText).filter(Boolean).join('\n')).join('\n\n') };
  };
  const removeChosen = () => {
    if (selection.length && !slidesFocused()) { const ids = new Set(selection.filter((id) => !items().find((item) => item.id === id)?.locked)); setItems((all) => all.filter((item) => !ids.has(item.id))); select([]); } else if (master) deleteLayout(); else deleteSlides();
  };
  const deleteLayout = () => {
    if (!master?.layout) return;
    const { layout: id } = master;
    if (deck().layouts.length < 2) { setStatus('There has to be one layout.'); return; }
    const uses = deck().slides.filter((s) => s.layout === id).length;
    if (uses) { setStatus(uses === 1 ? 'One slide uses this layout. Give it another one first.' : `${uses} slides use this layout. Give them another one first.`); return; }
    history.set({ ...deck(), layouts: deck().layouts.filter((l) => l.id !== id) });
    refresh();
  };
  // Pictures from somebody else's space can't be read from this one.
  const readable = (list: Item[], from: string) => (from === scope ? list : list.filter((item) => item.type !== 'image' && !(item.type === 'media' && item.blob)));
  const pasteClip = (given: Clip, at?: Point) => {
    if (given.slides?.length && !master) {
      const layouts = (given.layouts ?? []).filter((l) => !deck().layouts.some((own) => own.id === l.id));
      if (!roomForSlides(given.slides.length) || !roomForLayouts(layouts.length)) return;
      // Links to slides that are here still lead to those.
      const here = new Set(deck().slides.map((s) => s.id));
      const slides = given.slides.map((s) => ({ ...s, items: readable(s.items, given.from) }));
      const copies = slides.some((s) => !here.has(s.id)) ? broughtSlides(slides) : slides.map(copiedSlide);
      const after = Math.max(...chosenSlides().map((s) => deck().slides.indexOf(s)));
      history.set({ ...deck(), layouts: [...deck().layouts, ...layouts], slides: [...deck().slides.slice(0, after + 1), ...copies, ...deck().slides.slice(after + 1)] });
      if (copies.length) goTo(copies[0].id, new Set(copies.map((s) => s.id)));
      return;
    }
    const list = readable(given.items ?? [], given.from);
    if (!list.length) { if (given.text) pasteText(given.text, at); return; }
    pastes += 1;
    // On the slide it came from, a little off so both can be seen.
    const same = list.some((item) => items().some((other) => other.id === item.id));
    const by = same ? 32 * pastes : 0;
    insert(copied(list, by, by).map((item) => { if (master || !item.ph) return item; const { ph: _ph, ...rest } = item; return rest as Item; }));
  };
  function pasteText(words: string, at?: Point) {
    const text = words.replace(/\r/g, '').replace(/\n+$/, '');
    if (!text.trim()) return;
    const video = !/\s/.test(text.trim()) && /youtu/.test(text) ? youtubeId(text) : undefined;
    if (video) { insert([{ id: newId(), type: 'media', kind: 'youtube', video, ...middle(1120, 630) }]); return; }
    const rows = text.split('\n').map((line) => line.split('\t'));
    if (rows.length > 1 && rows.every((r) => r.length > 1 && r.length === rows[0].length) && rows.length <= 40 && rows[0].length <= 20) {
      const each = Math.round((deck().size.w * 0.8) / rows[0].length);
      insert([{ id: newId(), type: 'table', ...middle(each * rows[0].length, rows.length * 60), w: each * rows[0].length, h: rows.length * 60, cols: rows[0].map(() => each), rows: rows.map(() => 60), header: true, look: 'plain', cells: rows.map((line) => line.map((t): Cell => ({ text: { paras: [para(t)] } }))) }]);
      return;
    }
    const lines = text.slice(0, MAX_TEXT).split('\n').slice(0, MAX_PARAS);
    if (lines.join('\n').length < text.length) toast('That’s too much for one text box, so only the start of it was added.');
    const link = lines.length === 1 ? cleanLink(text.trim()) : undefined;
    const box = middle(Math.min(1300, Math.max(400, Math.max(...lines.map((l) => l.length)) * 19)), Math.max(60, lines.length * 46));
    insert([{ id: newId(), type: 'shape', geom: 'rect', ...box, ...(at ? { x: Math.round(at[0]), y: Math.round(at[1]) } : {}), text: { paras: lines.map((l) => (link ? { runs: [{ t: l, link }] } : para(l))), fit: 'grow' } }]);
  }
  const readClip = (text: string): Clip | undefined => {
    try {
      const raw = JSON.parse(text) as Record<string, unknown>;
      const list = (value: unknown) => (Array.isArray(value) ? value : []);
      return { from: String(raw.from), text: String(raw.text ?? ''), items: list(raw.items).flatMap((item) => itemFrom(item) ?? []), slides: list(raw.slides).map(slideFrom), layouts: deckFrom({ layouts: raw.layouts }).layouts };
    } catch { return undefined; }
  };
  const inField = (target: EventTarget | null) => target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable="true"], dialog'));
  const onCopy = (event: ClipboardEvent) => {
    if (!loaded || inField(event.target) || canvas.editing() || page.classList.contains('is-viewing-version')) return;
    const now = copyNow();
    if (!now) return;
    event.preventDefault();
    clip = now;
    pastes = 0;
    event.clipboardData?.setData(CLIP_TYPE, JSON.stringify(now));
    event.clipboardData?.setData('text/plain', now.text || ' ');
    if (event.type === 'cut') removeChosen();
  };
  onPage(document, 'copy', onCopy);
  onPage(document, 'cut', onCopy);
  onPage(document, 'paste', (event) => {
    if (!loaded || inField(event.target) || canvas.editing() || small.matches) return;
    const data = event.clipboardData;
    if (!data) return;
    event.preventDefault();
    const own = data.getData(CLIP_TYPE);
    if (own) { const found = readClip(own); if (found) { pasteClip(found); return; } }
    const files = [...data.files].filter((file) => file.type.startsWith('image/'));
    if (files.length) { void addImages(files); return; }
    pasteText(data.getData('text/plain'));
  });
  const clipboardAction = async (id: 'cut' | 'copy' | 'paste') => {
    const editing = canvas.editing();
    try {
      if (editing) {
        if (id === 'paste') { editing.editor.insert(await navigator.clipboard.readText()); return; }
        await navigator.clipboard.writeText(editing.editor.selected());
        if (id === 'cut') editing.editor.insert('');
        return;
      }
      if (id === 'paste') {
        const words = await navigator.clipboard.readText().catch(() => undefined);
        if (clip && (words === undefined || words === (clip.text || ' '))) pasteClip(clip); else if (words) pasteText(words);
        else for (const one of await navigator.clipboard.read()) { const type = one.types.find((t) => t.startsWith('image/')); if (type) await addImages([new File([await one.getType(type)], 'pasted', { type })]); }
        return;
      }
      const now = copyNow();
      if (!now) return;
      clip = now;
      pastes = 0;
      if (id === 'cut') removeChosen();
      await navigator.clipboard.writeText(now.text || ' ');
    } catch { setStatus(`Your browser didn’t allow that from the menu. Use ${keyLabel(`Mod+${id === 'cut' ? 'X' : id === 'copy' ? 'C' : 'V'}`)} instead.`); }
  };
  const duplicate = () => {
    if (!selection.length || slidesFocused()) { if (!master) duplicateSlides(); return; }
    const copies = copied(items().filter((item) => selection.includes(item.id)).map((item) => canvas.freed(item)), 32, 32).map((item) => { if (master || !item.ph) return item; const kept = full(chosenRaw().find((one) => one.ph && one.type === item.type && one.ph.type === item.ph!.type) ?? item); const { ph: _ph, inherit: _i, ...rest } = item; return { ...rest, ...(rest.type === 'shape' && kept.type === 'shape' ? { fill: kept.fill, line: kept.line, text: kept.text } : {}) } as Item; });
    insert(copies);
  };

  // --- Copying how something looks ---
  type Look = { fill?: Fill; line?: ShapeItem['line']; shadow?: Item['shadow']; alpha?: number; text?: TextBody['style'] };
  let look: Look | undefined;
  let lookOn = false;
  const copyLook = () => {
    const [item] = chosenRaw().map(full);
    if (!item) { look = undefined; later(); return; }
    const text = textState();
    look = { ...(item.type === 'shape' ? { fill: item.fill, line: item.line } : item.type === 'line' || item.type === 'draw' || item.type === 'image' ? { line: item.line } : {}), shadow: item.shadow, alpha: item.alpha, ...(text ? { text: { b: Boolean(text.b), i: text.i, u: text.u, s: text.s, size: text.size, font: text.font, color: text.color, hl: text.hl, align: text.align, lh: text.lh } } : {}) };
    lookOn = true;
    setStatus('Now click what should look the same.');
    later();
  };
  const pasteLook = () => {
    if (!look) return;
    const { text, ...rest } = look;
    changeItems((item) => {
      const next = { ...item, shadow: rest.shadow, alpha: rest.alpha } as Item;
      if (next.type === 'shape') { next.fill = rest.fill; next.line = rest.line; if (text && (next.text || !item.ph)) next.text = styledBody(next.text ?? BLANK, text as TextPatch); }
      if ((next.type === 'line' || next.type === 'draw') && rest.line) next.line = rest.line;
      if (next.type === 'table' && text) return changedCells(next, canvas.cells(), (cell) => ({ ...cell, text: styledBody(cell.text, text as TextPatch) }));
      return itemFrom(next) ?? item;
    });
  };
  function useLook() { if (!lookOn) return; lookOn = false; pasteLook(); }

  // --- Tables ---
  const changeTable = (update: (table: TableItem) => TableItem | undefined) => {
    canvas.stopEditing();
    const [table] = chosenRaw();
    if (table?.type !== 'table') return;
    const next = update({ ...full(table) });
    if (next) changeItems(() => next); else removeChosen();
  };
  const cellsNow = () => { const at = canvas.cells(); if (at) return { ...at, ...rangeOf(at) }; const [table] = chosenRaw(); return table?.type === 'table' ? { r: 0, c: 0, r2: table.rows.length - 1, c2: table.cols.length - 1, top: 0, left: 0, bottom: table.rows.length - 1, right: table.cols.length - 1 } : undefined; };

  // --- Presenting ---
  // What others who follow along are told: null just after it ended.
  let showing: (() => ({ slide: string } & Showing) | null) | undefined;
  const present = (at: number, presenter = false) => {
    canvas.stopEditing();
    endPreview();
    const { slides } = deck();
    if (slides.every((s) => s.hidden)) { setStatus('Every slide is skipped, so there’s nothing to show.'); return; }
    let shown = at;
    let inkAt = 0;
    const show = createShow({
      mount: document.body, deck: deck(), url, at, presenter: (one) => { if (!openPresenter(one, url)) toast('Your browser blocked the presenter window. Allow pop-ups for this site, then try again.'); },
      onPlace: (place) => { shown = place.slide; },
      onClose: (drawn) => {
        // Said for a moment, so whoever follows along hears of it.
        showing = () => null;
        live?.moved();
        window.setTimeout(() => { if (!document.body.classList.contains('is-presenting')) showing = undefined; live?.moved(); }, 3000);
        document.body.classList.remove('is-presenting');
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
        const now = deck().slides[shown];
        if (now && !master) goTo(now.id);
        const count = [...drawn.values()].filter((list) => list.length).length;
        if (count) void confirmDialog(`You drew on ${count === 1 ? 'one slide' : `${count} slides`} while presenting.`, { title: 'Keep your drawings?', confirmLabel: 'Keep on the slides', cancelLabel: 'Discard' }).then((keep) => {
          if (!keep) return;
          let left = 0;
          history.set({ ...deck(), slides: deck().slides.map((s) => {
            const strokes = drawn.get(s.id) ?? [];
            const kept = strokes.slice(0, Math.max(0, MAX_ITEMS - s.items.length));
            left += strokes.length - kept.length;
            return kept.length ? { ...s, items: [...s.items, ...kept] } : s;
          }) });
          if (left) toast(`Some drawings weren’t kept, as a slide can have ${MAX_ITEMS} things on it at most.`);
        });
      },
    });
    if (live) {
      let strokes = show.strokes();
      const told = () => { if (show.strokes() !== strokes) { strokes = show.strokes(); inkAt = Date.now(); } live.moved(); };
      showing = () => ({ slide: show.player.deck.slides[show.player.slide].id, ...showingOf(show, inkAt) });
      show.listen(told);
      show.watchBeam(() => live.moved());
      live.moved();
    }
    document.body.classList.add('is-presenting');
    if (presenter) { if (!openPresenter(show, url)) toast('Your browser blocked the presenter window. Allow pop-ups for this site, then try again.'); } else void document.documentElement.requestFullscreen?.().catch(() => { /* shown over the page instead */ });
  };

  // --- Import and download ---
  const isBlank = () => deck().slides.every((s) => s.items.every((item) => item.type === 'shape' && item.ph && !itemText(item).trim() && !item.fill)) && deck().slides.length < 2;
  const importInto = async (file: File) => {
    canvas.stopEditing();
    setStatus(`Importing ${file.name}…`);
    try {
      const { deckFromPptx } = await import('./pptxIn.ts');
      const found = await deckFromPptx(new Uint8Array(await file.arrayBuffer()), async (bytes, type, name) => { const picture = type.startsWith('image/'); return picture && bytes.length > IMAGE_MAX_BYTES ? undefined : upload(new File([bytes as BlobPart], name, { type }), picture ? 'image' : 'file'); }, (text) => setStatus(text));
      if (!found.deck.slides.length) throw new Error('there are no slides in it.');
      const whole = isBlank();
      let added = found.deck.slides.length;
      if (whole) {
        history.set(found.deck);
        if (!state.title) { state.title = file.name.replace(/\.[^.]+$/, '').slice(0, 500); showTitle(); }
      } else {
        // What's here already stays, and as many of the file's slides come in as fit.
        const free = MAX_SLIDES - deck().slides.length;
        if (free < 1) throw new Error(`a presentation can have ${MAX_SLIDES} slides at most.`);
        const sized = resizedDeck(found.deck, deck().size);
        const slides = broughtSlides(sized.slides).slice(0, free);
        if (slides.length < sized.slides.length) found.notes.unshift(`Only the first ${slides.length} of its ${sized.slides.length} slides were added, as a presentation can have ${MAX_SLIDES}.`);
        added = slides.length;
        const used = new Set(slides.map((s) => s.layout));
        const spare = MAX_LAYOUTS - deck().layouts.length;
        const layouts = sized.layouts.length <= spare ? sized.layouts : sized.layouts.filter((l) => used.has(l.id));
        if (layouts.length > spare) throw new Error(`a presentation can have ${MAX_LAYOUTS} layouts at most. Delete some you don’t use first, under View › Master and layouts.`);
        const names = new Map(layouts.map((l) => [l.id, newId()]));
        const at = slideAt() + 1;
        history.set({ ...deck(), layouts: [...deck().layouts, ...layouts.map((l) => ({ ...l, id: names.get(l.id)! }))], slides: [...deck().slides.slice(0, at), ...slides.map((s) => ({ ...s, layout: names.get(s.layout) ?? s.layout })), ...deck().slides.slice(at)] });
      }
      goTo(deck().slides[whole ? 0 : slideAt() + 1]?.id ?? '');
      // The empty presentation may still be saving: then this is saved after it.
      void sync(true).catch(() => { /* the status says so */ });
      setStatus(`Imported ${added} ${added === 1 ? 'slide' : 'slides'}. Press ${keyLabel('Mod+Z')} to undo.`);
      if (found.notes.length) {
        const { openDialog } = await import('./dialogs.ts');
        openDialog('A few things are different', [h('p', { class: 'deck-hint' }, `Some of what’s in ${file.name} is different here:`), h('ul', { class: 'deck-import-notes' }, ...found.notes.map((note) => h('li', {}, note)))], (close) => [h('button', { type: 'button', class: 'button button--primary', onclick: close }, 'OK')]);
      }
    } catch (error) { setStatus(`Could not import ${file.name}: ${errorMessage(error)}`); }
  };
  const download = async (pick: DownloadPick) => {
    canvas.stopEditing();
    setStatus('Preparing the file…');
    try {
      const { downloadDeck } = await import('./exports.ts');
      await downloadDeck(pick, { deck: deck(), title: state.title, url, slide: slideAt() });
      setStatus(pick.kind === 'pdf' ? 'Choose “Save as PDF” in the print window to get a PDF.' : 'Downloaded.');
    } catch (error) { setStatus(`Could not make the file: ${errorMessage(error)}`); }
  };

  // --- Folders and tags ---
  const folders = new Map<string, Folder>();
  const tags = new Map<string, Tag>();
  const folderButton = $<HTMLButtonElement>('[data-doc-folder]');
  const tagButton = $<HTMLButtonElement>('[data-doc-tag-button]');
  let organizeLoad: Promise<void> | undefined;
  const loadOrganize = () => {
    organizeLoad ??= Promise.all([personal.listFolders(), personal.listTags()]).then(([folderRecords, tagRecords]) => {
      for (const folder of folderRecords.map(folderFrom)) folders.set(folder.rkey, folder);
      for (const tag of tagRecords.map(tagFrom)) tags.set(tag.rkey, tag);
      renderOrganize();
    }, (error) => { organizeLoad = undefined; throw error; });
    return organizeLoad;
  };
  const renderOrganize = () => {
    const path = folderAncestors(folders, state.folder);
    const folder = path[path.length - 1];
    const folderName = $('[data-doc-folder-name]');
    folderName.textContent = folder?.name || '';
    folderName.hidden = !folder;
    folderButton.title = folder ? `In ${path.map((f) => f.name).join(' › ')}. Move to another folder` : 'Move to folder';
    $('[data-doc-tags]').replaceChildren(...state.tags.flatMap((key) => { const tag = tags.get(key); return tag ? [tagChip(tag, { onRemove: () => setTags(state.tags.filter((k) => k !== key)) })] : []; }));
  };
  // Filing one after the other, so the last one stays.
  let filing: Promise<unknown> = Promise.resolve();
  const file = () => {
    renderOrganize();
    if (shared) {
      // Only where you keep it: the presentation is the same for everyone.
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
  const setTags = (next: string[]) => { state.tags = next; file(); };
  const openFolderPicker = async () => {
    try { await loadOrganize(); } catch (error) { setStatus(`Folders couldn't load: ${errorMessage(error)}`); return; }
    showFolderPicker(folderButton, {
      folders, current: state.folder && folders.has(state.folder) ? state.folder : undefined,
      onPick: (folder) => { state.folder = folder; file(); },
      onCreate: async (name) => { const folder = await createFolder(personal, name); folders.set(folder.rkey, folder); return folder; },
      onError: (error) => setStatus(errorMessage(error)),
    });
  };
  const openTagPicker = async () => {
    try { await loadOrganize(); } catch (error) { setStatus(`Tags couldn't load: ${errorMessage(error)}`); return; }
    showTagPicker(tagButton, {
      tags: () => [...tags.values()], selected: () => new Set(state.tags),
      onToggle: (key, on) => setTags(on ? [...state.tags.filter((k) => k !== key), key] : state.tags.filter((k) => k !== key)),
      onCreate: async (name) => { const tag = await createTag(personal, name, nextTagColor([...tags.values()])); tags.set(tag.rkey, tag); return tag; },
      onError: (error) => setStatus(errorMessage(error)),
    });
  };

  // --- Title ---
  const showTitle = () => {
    if (document.activeElement !== titleInput) titleInput.value = state.title;
    document.title = `${state.title || (isTemplate ? 'Untitled template' : 'Untitled presentation')} — ${APP_NAME}`;
  };
  const commitTitle = () => {
    const title = titleInput.value.trim().slice(0, 500);
    if (title === state.title) return;
    if (shut()) { titleInput.value = state.title; return; }
    state.title = title;
    showTitle();
    markDirty();
    tellOthers();
    if (!live) void sync();
  };
  titleInput.addEventListener('change', commitTitle);
  // Someone else may have changed it meanwhile.
  titleInput.addEventListener('blur', () => window.setTimeout(showTitle));
  titleInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); commitTitle(); canvas.root.focus(); }
    if (event.key === 'Escape') { titleInput.value = state.title; canvas.root.focus(); }
  });

  // --- Saving ---
  const deckRecord = (now: string): Record<string, unknown> => {
    if (state.template) return editedTemplateRecord('deck', state.template, { title: state.title, body: deck() as unknown as Record<string, unknown> }, did, now);
    return { createdAt: state.createdAt || now, updatedAt: now, title: state.title, deck: storedDeck(deck()), ...(state.folder && !shared ? { folder: state.folder } : {}), ...(state.tags.length && !shared ? { tags: state.tags } : {}) };
  };
  const backupKey = isTemplate ? templateBackupKey(did, rkey) : `docs:deck-backup:${did}:${rkey}`;
  const writeBackup = () => {
    if (state.deleted || state.moving) return;
    // What the others have too isn't lost with this browser.
    if (live && !live.unsent) { clearBackup(); return; }
    if (elsewhere?.stale) { elsewhere.setAside(deckRecord(new Date().toISOString())); return; }
    try {
      localStorage.setItem(backupKey, JSON.stringify({
        savedAt: Date.now(), base: group ? group.base() : elsewhere!.base(), page: elsewhere?.page, record: deckRecord(new Date().toISOString()),
        ...(live ? { bases: live.stamps(), epoch: live.info?.epoch, seq: live.seq } : {}),
      }));
    } catch { /* full or unavailable */ }
  };
  type Backup = Kept & { bases?: string[]; epoch?: string; seq?: number };
  const loadBackup = (): Backup | undefined => {
    try {
      const parsed = JSON.parse(localStorage.getItem(backupKey) || 'null') as Partial<Record<keyof Backup, unknown>> | null;
      if (!parsed || typeof parsed.savedAt !== 'number' || !parsed.record || typeof parsed.record !== 'object') return undefined;
      // One that can't be read is no use, and must not stand in the way of what's stored.
      openedDeck((parsed.record as Record<string, unknown>).deck);
      return {
        savedAt: parsed.savedAt, base: typeof parsed.base === 'string' ? parsed.base : undefined, page: typeof parsed.page === 'string' ? parsed.page : undefined, record: parsed.record as Record<string, unknown>,
        ...(Array.isArray(parsed.bases) ? { bases: parsed.bases.map(String), epoch: String(parsed.epoch), seq: Number(parsed.seq) } : {}),
      };
    } catch { return undefined; }
  };
  const clearBackup = () => { try { localStorage.removeItem(backupKey); } catch { /* ignore */ } elsewhere?.forget(); };
  // Yours alone, but maybe open twice (elsewhere.ts).
  const elsewhere = group ? undefined : watchElsewhere({
    noun: isTemplate ? 'template' : 'presentation', key: backupKey, home: DECKS_PATH, unsaved, setStatus,
    read: () => (isTemplate ? store.getTemplate('deck', rkey) : store.getDeck(rkey)),
    outside: isTemplate ? {} : {
      folder: { mine: () => state.folder, take: (folder) => { state.folder = docFolder({ folder }); renderOrganize(); } },
      tags: { mine: () => (state.tags.length ? state.tags : undefined), take: (tags) => { state.tags = docTags({ tags }); renderOrganize(); } },
    },
    record: () => deckRecord(new Date().toISOString()),
    saveCopy: async (record) => {
      if (isTemplate) return saveTemplateCopy(store, 'deck', record);
      return saveAsOwnCopy(record);
    },
    leaving: () => { state.savedVersion = state.version; clearBackup(); },
    live,
  });
  let backupTimer: number | undefined;
  function queueBackup() { if (backupTimer) window.clearTimeout(backupTimer); backupTimer = life.later(() => { if (live || unsaved()) writeBackup(); }, 1000); }
  let inFlight: Promise<void> | undefined;
  const sync = (manual = false): Promise<void> => {
    if (state.deleted || state.moving || live?.ended) return Promise.resolve();
    if (live && !live.leading) return manual ? savedByOther() : Promise.resolve();
    if (elsewhere?.stale) {
      if (!manual) return Promise.resolve();
      void elsewhere.resolve();
      return Promise.reject(elsewhere.error()!);
    }
    if (inFlight) { if (!manual) return inFlight.catch(() => {}); return inFlight.catch(() => {}).then(() => (unsaved() ? sync(true) : undefined)); }
    const saving = saveOnce(manual).finally(() => { inFlight = undefined; });
    inFlight = saving;
    return saving;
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
  // Its folder and tags aren't among the changes that make it unsaved, so this
  // saves whatever else is going on.
  const saveFiled = async () => {
    while (inFlight) await inFlight.catch(() => {});
    if (live?.leading) await sync();
  };
  // Something that writes to the presentation itself, with this page's saves
  // waiting: those that come up meanwhile skip their turn, or go after it.
  const hold: Hold = async (work) => {
    if (unsaved()) await sync(true).catch(() => { /* the others have it, or the backup does */ });
    while (inFlight) await inFlight.catch(() => {});
    if (elsewhere?.stale) { void elsewhere.resolve(); throw elsewhere.error()!; }
    const run = work().finally(() => { inFlight = undefined; });
    inFlight = run;
    return run;
  };
  // As for documents (editor/index.ts): shared from another tab or device, it
  // isn't here any more.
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
    life.replace(path);
    return true;
  };
  if (elsewhere) onPage(document, 'visibilitychange', () => { if (document.visibilityState === 'visible' && loaded) void goneElsewhere(1000).then((gone) => { if (!gone) void elsewhere.look(); }); });
  // Someone else saved it: only its owner's page can bring the public copy up to date.
  const publishShared = async () => {
    if (!share.shared || state.deleted) return;
    try {
      await share.publish(deck() as unknown as Record<string, unknown>, new Date().toISOString());
    } catch (error) { setStatus(`The public copy couldn't be updated: ${errorMessage(error)}`); }
  };
  const saveOnce = async (manual: boolean) => {
    state.syncing = true;
    const versionAtStart = state.version;
    setStatus('Saving…');
    try {
      if (await goneElsewhere(share.shared ? 0 : ASK_AGAIN_MS)) return;
      if (live) { await live.settle(); live.mark(); }
      if (state.deleted) return;
      const now = new Date().toISOString();
      state.createdAt = state.createdAt || now;
      let contents = deck();
      let record: Record<string, unknown> = {};
      const build = () => {
        contents = deck();
        if (!reopens(contents)) throw new Error('This presentation is too large to save, and wouldn’t open again. Undo your last change, or split it into two.');
        record = deckRecord(now);
        const size = new TextEncoder().encode(JSON.stringify(record)).length;
        if (size > RECORD_BYTE_BUDGET) throw new Error(`This presentation is too large to save (${Math.round(size / 1024)} KB; your account takes about ${Math.round(RECORD_BYTE_BUDGET / 1024)} KB, not counting pictures). Split it into two, or remove some drawings. Your changes are kept in this browser for now.`);
        return record;
      };
      const write = (next: Record<string, unknown>) => (isTemplate ? store.putTemplate('deck', rkey, next) : store.putDeck(rkey, next));
      if (elsewhere) await elsewhere.save(build, write); else await write(build());
      state.exists = true;
      state.savedVersion = versionAtStart;
      if (!unsaved()) clearBackup(); else writeBackup();
      together?.uploads.saved(new Set(blobsIn(record).keys()));
      const time = timeNow();
      if (isTemplate || (group && !shared?.mine)) { setStatus(`Saved at ${time}`); return; }
      if (!share.known) await share.load();
      if (share.shared) {
        try { await share.publish(contents as unknown as Record<string, unknown>, now); setStatus(`Saved at ${time} · shared copy updated`); } catch (error) { setStatus(`Saved at ${time}, but the shared copy couldn't be updated: ${errorMessage(error)}`); }
      } else setStatus(`Saved at ${time}`);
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
      setStatus(errorMessage(error) || 'The presentation could not be saved.');
      // Opened again, it goes on from the newer copy, and offers what this one had.
      if (live && error instanceof ChangedError) live.stop();
      if (manual) throw error;
    } finally { state.syncing = false; }
  };
  (group ? group.saveWith : own?.live?.hold)?.(async () => {
    if (state.deleted || live?.ended) return;
    // Someone else saves, or takes over saving, so the others having it is enough.
    if (live && !(live.leading && live.unsaved)) { await live.settle(); return; }
    if (unsaved()) await sync(true);
  });

  // From a group, the copy is your own.
  const saveAsOwnCopy = async (record: Record<string, unknown>) => {
    const now = new Date().toISOString();
    const copy = { ...record, createdAt: now, updatedAt: now, title: `Copy of ${deckTitleOf(record) || 'Untitled presentation'}` };
    const key = group ? await group.saveMine(copy) : createTid();
    if (!group) await store.putDeck(key, copy);
    return deckPath(key);
  };
  const openCopy = async (record: Record<string, unknown>) => {
    try {
      life.go(await saveAsOwnCopy(record), true);
    } catch (error) { setStatus(`Could not make a copy: ${errorMessage(error)}`); }
  };
  const makeCopy = async () => {
    try {
      if (!elsewhere?.stale && (!state.exists || unsaved())) await sync(true);
      setStatus('Making a copy…');
      await openCopy(deckRecord(new Date().toISOString()));
    } catch (error) { setStatus(`Could not make a copy: ${errorMessage(error)}`); }
  };
  const saveDeckAsTemplate = () => {
    commitTitle();
    return saveAsTemplate(store, 'deck', {
      title: state.title,
      choices: { legend: 'What to keep', options: [{ value: 'all', label: 'Keep everything' }, { value: 'look', label: 'Only the theme and layouts', hint: 'Starts with one title slide.' }] },
      save: async () => { if (!state.exists || unsaved()) await sync(true); },
      body: async (choice) => { const now = deck(); return (choice === 'look' ? { ...now, slides: [newSlide(now, now.layouts[0]?.id ?? 'title')] } : now) as unknown as Record<string, unknown>; },
      setStatus, saved: () => 'All changes saved',
    });
  };
  const leaveTemplate = async () => { commitTitle(); canvas.stopEditing(); try { if (unsaved()) await sync(true); life.go(templatePath('deck', rkey)); } catch { /* the status line says why it couldn't be saved */ } };
  const removeTemplate = async () => {
    try {
      const deleted = await deleteTemplate(store, 'deck', rkey, state.title || 'Untitled template', async () => {
        if (unsaved()) writeBackup();
        state.deleted = true;
        if (backupTimer) window.clearTimeout(backupTimer);
        setStatus('Deleting…');
        await inFlight?.catch(() => {});
      });
      if (!deleted) return;
      state.savedVersion = state.version;
      leaveDeleted(DECKS_PATH, life);
    } catch (error) { state.deleted = false; setStatus(errorMessage(error)); }
  };
  const deleteDeck = async () => {
    if (isTemplate) { await removeTemplate(); return; }
    if (!await confirmDialog(shared ? 'This deletes the presentation and its version history for everyone it\'s shared with. This cannot be undone.' : group ? 'This deletes the presentation for everyone in the group. This cannot be undone.' : 'This deletes the presentation and its version history. This cannot be undone.', { title: 'Delete this presentation?', confirmLabel: 'Delete', danger: true })) return;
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
        if (state.exists || live) await store.deleteDeck(rkey);
        live?.deleted();
      }
      clearBackup();
      state.savedVersion = state.version;
      life.go(group?.back ?? DECKS_PATH, true);
    } catch (error) {
      // It has left the others by then, so it's opened again.
      if (shared) { await alertDialog(errorMessage(error), { title: 'The presentation couldn\'t be deleted' }); life.reload(); return; }
      state.deleted = false;
      share.resume();
      setStatus(errorMessage(error));
    }
  };
  wireAccountMenu($('[data-doc-account]'), {
    accountLabel,
    onSignOut: () => {
      if (unsaved() && state.exists && !live?.ended) { setStatus('Saving before you sign out…'); void sync(true).then(onSignOut, async () => { if (await confirmUnsavedSignOut()) onSignOut(); }); return; }
      void confirmSignOut(accountLabel).then((ok) => { if (ok) onSignOut(); });
    },
  });

  // --- The toolbar ---
  const zoomSelect = $<HTMLSelectElement>('[data-deck-zoom]');
  const sizeInput = $<HTMLInputElement>('[data-deck-size]');
  const fontButton = $<HTMLButtonElement>('[data-deck-font]');
  const pressed = (id: string, on: boolean) => toolbar.querySelector(`[data-action="${id}"]`)?.setAttribute('aria-pressed', String(on));
  const bar = (name: string, color: Color | undefined) => { const element = $(`[data-deck-${name}-bar]`); element.style.background = color ? colorIn(deck().theme, color) : 'transparent'; };
  const currentFont = () => fontName(deck().theme, textState()?.font);
  let shapePending = false;
  function updateToolbar() {
    if (!loaded) return;
    const chosen = chosenRaw().map(full);
    const text = textState();
    const tool: Tool = canvas.tool();
    toolbar.querySelector<HTMLElement>('[data-for="look"]')!.hidden = !chosen.some((item) => ['shape', 'line', 'draw', 'image'].includes(item.type));
    toolbar.querySelector<HTMLElement>('[data-for="text"]')!.hidden = !text;
    const { undo, redo } = history.can();
    const typing = canvas.editing();
    toolbar.querySelector<HTMLButtonElement>('[data-action="undo"]')!.disabled = !undo && !typing;
    toolbar.querySelector<HTMLButtonElement>('[data-action="redo"]')!.disabled = !redo && !typing;
    pressed('select', tool.kind === 'select');
    pressed('textBox', tool.kind === 'insert' && !tool.line && !shapePending);
    pressed('shape', tool.kind === 'insert' && !tool.line && shapePending);
    pressed('lines', (tool.kind === 'insert' && Boolean(tool.line)) || tool.kind === 'polygon');
    pressed('draw', tool.kind === 'ink' || tool.kind === 'eraser');
    pressed('copyLook', lookOn);
    for (const name of ['format', 'design', 'animate']) pressed(`panel:${name}`, panel.name === name);
    if (text) {
      pressed('bold', Boolean(text.b)); pressed('italic', Boolean(text.i)); pressed('underline', Boolean(text.u));
      pressed('alignLeft', text.align === 'left'); pressed('alignCenter', text.align === 'center'); pressed('alignRight', text.align === 'right');
      pressed('bullets', text.list === 'bullet'); pressed('numbers', text.list === 'number');
      if (document.activeElement !== sizeInput) sizeInput.value = String((text.size ?? 36) / 2);
      $('[data-deck-font-name]').textContent = currentFont();
      bar('text', text.color ?? 'text');
      bar('hl', text.hl);
    }
    const first = chosen.find((item): item is ShapeItem => item.type === 'shape');
    toolbar.querySelector<HTMLElement>('[data-action="fillColor"]')!.hidden = !first;
    bar('fill', first?.fill?.type === 'solid' ? first.fill.color : first?.fill?.type === 'gradient' ? first.fill.from : undefined);
    const lined = chosen.find((item): item is ShapeItem => 'line' in item && Boolean((item as ShapeItem).line));
    bar('line', lined?.line?.color);
    const zoom = canvas.zoom();
    const percent = Math.round(canvas.scale() * 200);
    const now = zoomSelect.querySelector<HTMLOptionElement>('[value="now"]')!;
    now.textContent = `${percent}%`;
    zoomSelect.value = zoom === 'fit' ? 'fit' : [...zoomSelect.options].some((o) => o.value === String(percent)) ? String(percent) : 'now';
  }
  // One screen pixel for each unit would be twice the size of a printed point.
  zoomSelect.addEventListener('change', () => { canvas.setZoom(zoomSelect.value === 'fit' ? 'fit' : Number(zoomSelect.value) / 200); canvas.root.focus({ preventScroll: true }); });
  const back = () => { const typing = canvas.editing(); if (typing) typing.editor.view.focus(); else canvas.root.focus({ preventScroll: true }); };
  sizeInput.addEventListener('change', () => { setSize(Number(sizeInput.value)); back(); });
  sizeInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); sizeInput.blur(); back(); } });
  let fontFor: 'heading' | 'body' | undefined;
  const fontPicker = createFontPicker({
    page, button: fontButton, dialog: $<HTMLDialogElement>('[data-fonts-dialog]'), current: currentFont, used: () => deckFonts(deck()), usedLabel: 'In this presentation',
    onPick: (font) => {
      if (fontFor) { const which = fontFor; fontFor = undefined; history.set({ ...deck(), theme: { ...deck().theme, [which]: font } }); return; }
      const { theme } = deck();
      setText({ font: font === theme.body ? '+body' : font === theme.heading ? '+heading' : font });
      back();
    },
    onOpen: () => {}, onDismiss: () => { fontFor = undefined; back(); },
  });
  const pickColor = (id: string) => {
    const button = toolbar.querySelector<HTMLElement>(`[data-action="${id}"]`)!;
    const { theme } = deck();
    const [first] = chosenRaw().map(full);
    const text = textState();
    if (id === 'textColor') openColors(button, theme, text?.color ?? 'text', (color) => { if (color) setText({ color }); back(); }, { label: 'Text color' });
    if (id === 'highlight') openColors(button, theme, text?.hl, (hl) => { setText({ hl }); back(); }, { label: 'Highlight color', none: 'No highlight' });
    if (id === 'fillColor') openColors(button, theme, first?.type === 'shape' && first.fill?.type === 'solid' ? first.fill.color : undefined, (color) => changeItems((item) => { if (item.type !== 'shape') return item; const { fill, ...rest } = item; return color ? { ...rest, fill: { type: 'solid', color, ...(fill?.type === 'solid' && fill.alpha !== undefined ? { alpha: fill.alpha } : {}) } } : rest; }), { label: 'Fill color', none: 'No fill' });
    if (id === 'lineColor') openColors(button, theme, (first as ShapeItem | undefined)?.line?.color, (color) => changeItems((item) => {
      if (item.type === 'line' || item.type === 'draw') return color ? { ...item, line: { ...item.line, color } } : item;
      if (item.type !== 'shape' && item.type !== 'image') return item;
      const { line, ...rest } = item;
      return color ? { ...rest, line: { w: 4, ...line, color } } as Item : rest as Item;
    }), { label: 'Outline color', none: first?.type === 'line' || first?.type === 'draw' ? undefined : 'No outline' });
  };

  // --- Menus ---
  const openItemMenu = (event: MouseEvent, item: Item | undefined) => {
    const many = selection.length > 1;
    showContextMenu(event.clientX, event.clientY, item ? [
      { id: 'cut', label: 'Cut' }, { id: 'copy', label: 'Copy' }, { id: 'paste', label: 'Paste' }, { id: 'duplicate', label: 'Duplicate' }, { id: 'remove', label: 'Delete' }, 'separator',
      ...(item.type === 'table' && !many ? [{ id: 'rowAbove', label: 'Row above' }, { id: 'rowBelow', label: 'Row below' }, { id: 'colLeft', label: 'Column left' }, { id: 'colRight', label: 'Column right' }, { id: 'deleteRow', label: 'Delete row' }, { id: 'deleteCol', label: 'Delete column' }, { id: 'mergeCells', label: 'Merge cells' }, { id: 'splitCells', label: 'Split cell' }, 'separator' as const] : []),
      ...(item.type === 'chart' && !many ? [{ id: 'editData', label: 'Edit data…' }, ...(item.sheet ? [{ id: 'updateChart', label: 'Update from AT Sheets' }] : []), 'separator' as const] : []),
      ...(item.type === 'image' && !many ? [{ id: 'crop', label: 'Crop' }, { id: 'replaceImage', label: 'Replace picture…' }, { id: 'resetImage', label: 'Reset picture' }, 'separator' as const] : []),
      ...(isIcon(item) && !many && featureOn('icons') ? [{ id: 'changeIcon', label: 'Change icon…' }, 'separator' as const] : []),
      ...(item.type === 'diagram' && !many ? [{ id: 'explode', label: 'Turn into shapes' }, 'separator' as const] : []),
      { id: 'front', label: 'Bring to front' }, { id: 'forward', label: 'Bring forward' }, { id: 'backward', label: 'Send backward' }, { id: 'back', label: 'Send to back' }, 'separator',
      ...(many && !chosenRaw().every((one) => one.group && one.group === item.group) ? [{ id: 'group', label: 'Group' }] : []), ...(chosenRaw().some((one) => one.group) ? [{ id: 'ungroup', label: 'Ungroup' }] : []),
      { id: 'lock', label: 'Lock' }, { id: 'link', label: 'Link…' }, 'separator', { id: 'panel:animate', label: 'Animate' }, { id: 'panel:format', label: 'Format options' },
      ...(!master && comments?.has(slideId, item.id) ? [{ id: 'showComments', label: 'Show comments' }] : []),
    ] : [{ id: 'paste', label: 'Paste' }, { id: 'selectAll', label: 'Select all' }, 'separator', { id: 'newSlide', label: 'New slide' }, { id: 'layout', label: 'Change layout…' }, { id: 'resetSlide', label: 'Reset to the layout' }, { id: 'skipSlide', label: 'Skip slide' }, 'separator', { id: 'panel:design', label: 'Theme and background' }, { id: 'panel:animate', label: 'Transition' }, { id: 'guides', label: 'Guides' }, { id: 'rulers', label: 'Rulers' }, { id: 'grid', label: 'Grid' }], handlers);
  };
  const ON_ITEMS = new Set(['front', 'forward', 'backward', 'back', 'left', 'center', 'right', 'top', 'middle', 'bottom', 'centerX', 'centerY', 'turnRight', 'turnLeft', 'flipX', 'flipY', 'ungroup', 'lock', 'link', 'copyLook', 'pasteLook', 'crop', 'replaceImage', 'resetImage', 'changeIcon', 'explode']);
  const ON_TEXT = new Set(['bold', 'italic', 'underline', 'strike', 'sup', 'sub', 'alignLeft', 'alignCenter', 'alignRight', 'alignJustify', 'bullets', 'numbers', 'indent', 'outdent', 'clearFormat']);
  const ON_SLIDES = new Set(['newSlide', 'newSlideLayout', 'duplicateSlide', 'deleteSlide', 'skipSlide', 'slideUp', 'slideDown', 'slideFirst', 'slideLast', 'layout', 'resetSlide', 'panel:animate', 'chart', 'sheetChart']);
  const handlers: MenuHandlers = {
    run: (id) => run(id),
    state: (id) => {
      const chosen = chosenRaw();
      const text = textState();
      const checked = (on: boolean, enabled = true) => ({ enabled, checked: on });
      if (master && ON_SLIDES.has(id)) return { enabled: false };
      switch (id) {
        case 'undo': return { enabled: history.can().undo || Boolean(canvas.editing()) };
        case 'redo': return { enabled: history.can().redo || Boolean(canvas.editing()) };
        case 'bold': return checked(Boolean(text?.b), Boolean(text));
        case 'italic': return checked(Boolean(text?.i), Boolean(text));
        case 'underline': return checked(Boolean(text?.u), Boolean(text));
        case 'strike': return checked(Boolean(text?.s), Boolean(text));
        case 'sup': case 'sub': return checked(text?.pos === id, Boolean(text));
        case 'alignLeft': case 'alignCenter': case 'alignRight': case 'alignJustify': return checked(text?.align === id.slice(5).toLowerCase(), Boolean(text));
        case 'bullets': return checked(text?.list === 'bullet', Boolean(text));
        case 'numbers': return checked(text?.list === 'number', Boolean(text));
        case 'spreadX': case 'spreadY': return { enabled: selection.length > 2 };
        case 'group': return { enabled: selection.length > 1 };
        case 'ungroup': return { enabled: chosen.some((item) => item.group) };
        case 'lock': return checked(chosen.some((item) => item.locked), chosen.length > 0);
        case 'pasteLook': return { enabled: Boolean(look) && chosen.length > 0 };
        case 'guides': case 'rulers': case 'grid': return checked(canvas.shown()[id]);
        case 'nextBlank': return { enabled: deckBlanks(deck()).length > 0 };
        case 'clearGuides': return { enabled: Boolean(deck().guides?.length) };
        case 'notes': return checked(!page.classList.contains('has-no-notes'));
        case 'spelling': return checked(spellPreference());
        case 'loop': return checked(Boolean(deck().loop));
        case 'skipSlide': return checked(Boolean(slide()?.hidden));
        case 'master': return checked(Boolean(master));
        case 'versionHistory': return checked(!versionsPanel.hidden);
        case 'mergeCells': { const at = canvas.cells(); return { enabled: Boolean(at && (at.r !== at.r2 || at.c !== at.c2)) }; }
        case 'updateCharts': return { enabled: deck().slides.some((s) => s.items.some((item) => item.type === 'chart' && item.sheet)) };
        case 'panel:format': case 'panel:design': case 'panel:animate': case 'panel:layers': return checked(panel.name === id.slice(6));
        default: return { enabled: ON_ITEMS.has(id) ? chosen.length > 0 : ON_TEXT.has(id) ? Boolean(text) : true };
      }
    },
  };
  const list = (kind: 'bullet' | 'number') => setText({ list: textState()?.list === kind ? 'none' : kind });
  const toolButton = (id: string) => toolbar.querySelector<HTMLElement>(`[data-action="${id}"]`)!;
  const arrange = (update: (items: Item[], ids: Set<string>) => Item[]) => {
    // Lined up from where things really are, not where their layout says.
    canvas.stopEditing();
    setItems((all) => { const ids = new Set(selection); return update(all.map((item) => (ids.has(item.id) && item.inherit && !master ? { ...canvas.freed(item) } : item)), ids); });
  };
  const undo = (what: 'undo' | 'redo') => {
    const editing = canvas.editing();
    if (editing) { if (editing.editor[what]()) return; canvas.stopEditing(); }
    const where = history[what]();
    if (!where) return;
    if (!master && where.slide && where.slide !== slideId && deck().slides.some((s) => s.id === where.slide)) goTo(where.slide);
    select(where.items.filter((id) => items().some((item) => item.id === id)));
  };
  const openLink = () => {
    const editing = canvas.editing();
    const words = editing?.editor.selected();
    const [item] = chosenRaw();
    const current = editing ? editing.editor.state().link : item?.link;
    editLink(current, deck(), (i) => `Slide ${i + 1}${slideTitle(deck().slides[i]) ? `: ${slideTitle(deck().slides[i]).slice(0, 40)}` : ''}`, (value) => {
      const link = cleanLink(value);
      if (value && !link) { setStatus('That isn’t an address that can be linked to.'); return; }
      if (editing && canvas.editing() === editing) { if (link && !words) { editing.editor.insert(link); return; } editing.editor.apply({ link }); return; }
      changeItems((one) => { const { link: _old, ...rest } = one; return link ? { ...rest, link } as Item : rest as Item; });
    });
  };

  // --- Filling in the blanks of a template ---
  // While it's on, Tab in a blank goes to the next one, on any slide.
  let filling = false;
  let blankAt: number[] | undefined;
  const showFill = () => {
    const left = filling ? deckBlanks(deck()).length : 0;
    if (filling && !left) { filling = false; forgetFill(); }
    fillBar.show(left);
  };
  const stopFill = () => { filling = false; blankAt = undefined; forgetFill(); showFill(); };
  const goToBlank = (back_ = false, start = false) => {
    canvas.stopEditing();
    const here = start ? [-1] : blankAt ?? [slideAt()];
    const blank = nextBlank(deckBlanks(deck()), (one) => comparePlaces(one.at, here), back_);
    if (!blank) { stopFill(); return; }
    if (master) setMaster(false);
    filling = true;
    blankAt = blank.at;
    goTo(blank.slide);
    select([blank.item]);
    if (blank.words) canvas.editText(blank.item, { cell: blank.cell, blank: blank.words }); else showPanel('format');
    showFill();
  };
  const fillBar = createFillBar(page, { hint: 'Tab for the next, Esc to stop', next: () => goToBlank(), stop: () => { stopFill(); back(); } });

  let versions: ReturnType<typeof createVersionHistory> | undefined;
  const find = createFind({ bar: $('[data-find-bar]'), deck, set: (next) => { canvas.stopEditing(); history.set(next); }, go: (id, item) => { if (master) setMaster(false); goTo(id); select(item ? [item] : []); if (!item && page.classList.contains('has-no-notes')) run('notes'); }, setStatus, done: back });

  function run(id: string) {
    if (!loaded) return;
    if (id.startsWith('placeholder:')) { addPlaceholder(id.slice(12) as PlaceholderType); return; }
    if (id.startsWith('cellFill:')) { const fill = JSON.parse(id.slice(9)) as Fill | null; changeTable((table) => changedCells(table, canvas.cells(), (cell) => { const { fill: _old, ...rest } = cell; return fill ? { ...rest, fill } : rest; })); return; }
    if (id.startsWith('panel:')) { const name = id.slice(6) as PanelName; if (name === 'animate' && master) return; showPanel(panel.name === name ? undefined : name); return; }
    if (master && ON_SLIDES.has(id)) return;
    const at = slideAt();
    if (id !== 'shape') shapePending = false;
    switch (id) {
      case 'undo': case 'redo': undo(id); break;
      case 'cut': case 'copy': case 'paste': void clipboardAction(id); break;
      case 'duplicate': duplicate(); break;
      case 'remove': removeChosen(); break;
      case 'copyLook': if (lookOn) { lookOn = false; later(); } else copyLook(); break;
      case 'pasteLook': lookOn = false; pasteLook(); break;
      case 'selectAll': { const editing = canvas.editing(); if (!editing) select(items().filter((item) => !item.locked).map((item) => item.id)); break; }
      case 'find': find.open(); break;
      case 'nextBlank': goToBlank(); break;
      case 'present': present(0); break;
      case 'presentHere': present(at); break;
      case 'presenter': present(at, true); break;
      case 'presentMenu': { const box = $('[data-action="presentMenu"]').getBoundingClientRect(); showContextMenu(box.left - 160, box.bottom + 6, [{ id: 'presentHere', label: 'From this slide' }, { id: 'present', label: 'From the start' }, { id: 'presenter', label: 'With presenter view' }], handlers); break; }
      case 'zoomFit': canvas.setZoom('fit'); break;
      case 'zoomIn': canvas.setZoom(Math.min(4, canvas.scale() * 1.25)); break;
      case 'zoomOut': canvas.setZoom(Math.max(0.05, canvas.scale() / 1.25)); break;
      case 'notes': page.classList.toggle('has-no-notes'); break;
      case 'rulers': case 'guides': case 'grid': {
        const on = !canvas.shown()[id];
        // Turned on with none there, guides start in the middle.
        if (id === 'guides' && on && !deck().guides?.length) history.set({ ...deck(), guides: [{ axis: 'x', at: Math.round(deck().size.w / 2) }, { axis: 'y', at: Math.round(deck().size.h / 2) }] });
        canvas.show({ [id]: on });
        break;
      }
      case 'clearGuides': { const { guides: _old, ...rest } = deck(); history.set(rest); break; }
      case 'master': setMaster(!master); break;
      case 'masterDone': setMaster(false); break;
      case 'newLayout': newLayout(); break;
      case 'duplicateLayout': newLayout(layout()); break;
      case 'deleteLayout': deleteLayout(); break;
      case 'select': ready(); break;
      case 'textBox': startText(); break;
      case 'shape': pickShape(toolButton('shape'), deck().theme, (geom) => { shapePending = true; startShape(geom); }); break;
      case 'icon': openIconPicker({ at: () => toolButton('icon').getBoundingClientRect(), pick: (choice) => void addIcon(choice), back: () => canvas.root.focus({ preventScroll: true }) }); break;
      case 'changeIcon': if (selection.length === 1 && chosenRaw().some(isIcon)) { const change = holding(); openIconPicker({ at: () => toolButton('icon').getBoundingClientRect(), pick: (choice) => void changeIcon(choice, change), back: () => canvas.root.focus({ preventScroll: true }) }); } break;
      case 'line': startLine({ kind: 'straight' }); break;
      case 'arrow': startLine({ kind: 'straight', end: 'arrow' }); break;
      case 'elbow': startLine({ kind: 'elbow', end: 'arrow' }); break;
      case 'curve': startLine({ kind: 'curve', end: 'arrow' }); break;
      case 'lines': pickLine(toolButton('lines'), startLine, (what) => { if (what === 'polygon') startPolygon(); else run('pen'); }); break;
      case 'polygon': startPolygon(); break;
      case 'pen': case 'marker': case 'draw': {
        const now = canvas.tool();
        const tool = id === 'draw' ? (now.kind === 'eraser' ? 'eraser' : now.kind === 'ink' && now.ink.marker ? 'marker' : 'pen') : id;
        draw(tool);
        pickInk(toolButton('draw'), deck().theme, { tool, ...ink }, (next, look) => { if (look && next !== 'eraser') ink[next] = look; draw(next); }, ready);
        break;
      }
      case 'image': void choose(imageInput).then((files) => { if (files.length) void addImages(files); }); break;
      case 'table': showTablePicker(toolButton('table').getBoundingClientRect(), addTable); break;
      case 'chart': pickChart(toolButton('chart'), deck().theme, addChart, () => run('sheetChart')); break;
      case 'sheetChart': void chartFromSheet(store, deck().theme, addChart); break;
      case 'diagram': pickDiagram(toolButton('diagram'), deck(), url, addDiagram); break;
      case 'media': { const box = toolButton('media').getBoundingClientRect(); showContextMenu(box.left, box.bottom + 6, [{ id: 'video', label: 'Video from this device…' }, { id: 'audio', label: 'Sound from this device…' }, { id: 'youtube', label: 'YouTube video…' }], handlers); break; }
      case 'video': case 'audio': void addMedia(id); break;
      case 'youtube': void addYoutube(); break;
      case 'link': if (selection.length) openLink(); break;
      case 'fillColor': case 'lineColor': case 'textColor': case 'highlight': pickColor(id); break;
      case 'googleFonts': fontPicker.openSearch(); break;
      case 'headingFont': fontFor = 'heading'; fontPicker.openSearch(); break;
      case 'bodyFont': fontFor = 'body'; fontPicker.openSearch(); break;
      case 'sizeUp': setSize(stepSize((textState()?.size ?? 36) / 2, 1)); break;
      case 'sizeDown': setSize(stepSize((textState()?.size ?? 36) / 2, -1)); break;
      case 'bold': toggleText('b'); break;
      case 'italic': toggleText('i'); break;
      case 'underline': toggleText('u'); break;
      case 'strike': toggleText('s'); break;
      case 'sup': case 'sub': setText({ pos: textState()?.pos === id ? undefined : id }); break;
      case 'alignLeft': setText({ align: 'left' }); break;
      case 'alignCenter': setText({ align: 'center' }); break;
      case 'alignRight': setText({ align: 'right' }); break;
      case 'alignJustify': setText({ align: 'justify' }); break;
      case 'bullets': list('bullet'); break;
      case 'numbers': list('number'); break;
      case 'indent': setText({ level: 1 }, ''); break;
      case 'outdent': setText({ level: -1 }, ''); break;
      case 'clearFormat': setText({ b: undefined, i: undefined, u: undefined, s: undefined, size: undefined, font: undefined, color: undefined, hl: undefined, pos: undefined }); break;
      case 'newSlide': addSlide(); break;
      case 'newSlideLayout': pickLayout(toolButton('newSlideLayout'), deck(), url, undefined, addSlide, 'New slide'); break;
      case 'layout': pickLayout(toolButton('layout'), deck(), url, slide()?.layout, changeLayout, 'Layout'); break;
      case 'resetSlide': canvas.stopEditing(); resetSlide(); break;
      case 'duplicateSlide': duplicateSlides(); break;
      case 'deleteSlide': deleteSlides(); break;
      case 'skipSlide': { const hide = !slide()?.hidden; changeSlides((s) => { const { hidden: _old, ...rest } = s; return hide ? { ...rest, hidden: true } : rest; }); break; }
      case 'slideUp': moveSlides('up'); break;
      case 'slideDown': moveSlides('down'); break;
      case 'slideFirst': moveSlides('first'); break;
      case 'slideLast': moveSlides('last'); break;
      case 'loop': { const { loop, ...rest } = deck(); history.set(loop ? rest : { ...rest, loop: true }); break; }
      case 'front': case 'forward': case 'backward': case 'back': arrange((all, ids) => ordered(all, ids, id)); break;
      case 'left': case 'center': case 'right': case 'top': case 'middle': case 'bottom': arrange((all, ids) => aligned(all, ids, id as AlignTo, deck().size)); break;
      case 'spreadX': arrange((all, ids) => distributed(all, ids, 'x')); break;
      case 'spreadY': arrange((all, ids) => distributed(all, ids, 'y')); break;
      case 'centerX': arrange((all, ids) => centered(all, ids, 'x', deck().size)); break;
      case 'centerY': arrange((all, ids) => centered(all, ids, 'y', deck().size)); break;
      case 'turnRight': case 'turnLeft': arrange((all, ids) => all.map((item) => { if (!ids.has(item.id)) return item; const rot = ((item.rot ?? 0) + (id === 'turnRight' ? 90 : 270)) % 360; const { rot: _old, ...rest } = item; return (rot ? { ...rest, rot } : rest) as Item; })); break;
      case 'flipX': arrange((all, ids) => flipped(all, ids, 'x')); break;
      case 'flipY': arrange((all, ids) => flipped(all, ids, 'y')); break;
      case 'group': arrange(grouped); break;
      case 'ungroup': arrange(ungrouped); break;
      case 'lock': { const on = !chosenRaw().some((item) => item.locked); canvas.stopEditing(); changeItems((item) => { const { locked: _old, ...rest } = item; return (on ? { ...rest, locked: true } : rest) as Item; }); break; }
      case 'crop': if (chosenRaw()[0]?.type === 'image') canvas.setCrop(selection[0]); break;
      case 'replaceImage': { const change = holding(); void uploadImage().then((blob) => { if (blob) change((item) => { if (item.type !== 'image') return item; const { crop: _old, ...rest } = item; return { ...rest, blob }; }); }); break; }
      case 'resetImage': changeItems((item) => { if (item.type !== 'image') return item; const { crop: _c, bright: _b, contrast: _k, tint: _t, geom: _g, ...rest } = item; return rest; }); break;
      case 'explode': { const [item] = chosenRaw().map(full); if (item?.type !== 'diagram') break; const parts = diagramToItems(item, deck().theme, newId); if (!room(parts.length - 1)) break; setItems((all) => all.flatMap((one) => (one.id === item.id ? parts : [one]))); select(parts.map((part) => part.id)); break; }
      case 'editData': { const [item] = chosenRaw(); if (item?.type === 'chart') openData(item); break; }
      case 'updateChart': void updateCharts(selection); break;
      case 'updateCharts': void updateCharts(); break;
      case 'rowAbove': { const c = cellsNow(); if (c) changeTable((t) => withRow(t, c.top, c.top)); break; }
      case 'rowBelow': { const c = cellsNow(); if (c) changeTable((t) => withRow(t, c.bottom + 1, c.bottom)); break; }
      case 'colLeft': { const c = cellsNow(); if (c) changeTable((t) => withColumn(t, c.left, c.left)); break; }
      case 'colRight': { const c = cellsNow(); if (c) changeTable((t) => withColumn(t, c.right + 1, c.right)); break; }
      case 'deleteRow': { const c = cellsNow(); if (c) changeTable((t) => withoutRows(t, c.top, c.bottom)); break; }
      case 'deleteCol': { const c = cellsNow(); if (c) changeTable((t) => withoutColumns(t, c.left, c.right)); break; }
      case 'mergeCells': { const c = canvas.cells(); if (c) changeTable((t) => mergedCells(t, c)); break; }
      case 'splitCells': { const c = canvas.cells(); if (c) changeTable((t) => splitCells(t, c)); break; }
      case 'pageSetup': editPageSize(deck(), (size, fit) => { if (size.w !== deck().size.w || size.h !== deck().size.h) { history.set(resizedDeck(deck(), size, fit)); forgetFits(); refresh(); } }); break;
      case 'spelling': setSpelling(!spellPreference()); break;
      case 'spellNext': void nextProblem(); break;
      case 'share': share.open(); break;
      case 'moveToFolder': void openFolderPicker(); break;
      case 'tags': void openTagPicker(); break;
      case 'save': if (!state.exists) markDirty(); void sync(true).catch(() => { /* the status line says why */ }); break;
      case 'saveVersion': void (async () => {
        const name = await promptDialog('Leave it empty to save it without a name.', '', { title: 'Name this version', confirmLabel: 'Save version' });
        if (name === null || !versions) return;
        try {
          if (unsaved() || !state.exists) await sync(true);
          await versions.save('manual', name.trim() || undefined);
          setStatus(`Saved the version${name.trim() ? ` “${name.trim()}”` : ''}.`);
          if (versionsPanel.hidden) run('versionHistory');
        } catch (error) { setStatus(`Could not save the version: ${errorMessage(error)}`); }
      })(); break;
      case 'versionHistory': canvas.stopEditing(); if (versionsPanel.hidden) showPanel(undefined); commentsSide.hidden = true; versions?.togglePanel(); showSide(); break;
      case 'comments': case 'showComments': {
        const show = id === 'showComments' || commentsSide.hidden;
        if (show) { showPanel(undefined); if (!versionsPanel.hidden) versions?.closePanel(); }
        if (show && commentsSide.hidden) void comments?.load();
        commentsSide.hidden = !show;
        showSide();
        if (show && selection.length) comments?.selected(master ? undefined : slideId, selection);
        break;
      }
      case 'newDeck': life.go(deckPath(createTid())); break;
      case 'makeCopy': void makeCopy(); break;
      case 'saveAsTemplate': void saveDeckAsTemplate(); break;
      case 'templateDone': void leaveTemplate(); break;
      case 'openDecks': life.go(DECKS_PATH); break;
      case 'import': importInput.value = ''; importInput.click(); break;
      case 'download': pickDownload((pick) => { void download(pick); }); break;
      case 'print': pickDownload((pick) => { void download(pick); }, 'pdf'); break;
      case 'rename': titleInput.focus(); titleInput.select(); break;
      case 'delete': void deleteDeck(); break;
      case 'shortcuts': $<HTMLDialogElement>('[data-shortcuts-dialog]').showModal(); break;
      default: break;
    }
  }
  const importInput = $<HTMLInputElement>('[data-deck-import]');
  importInput.addEventListener('change', () => { const [one] = importInput.files ?? []; if (one) void importInto(one); });
  const stepSize = (now: number, by: 1 | -1) => { const steps = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 72, 80, 96, 120, 144, 160, 200, 240]; return by > 0 ? steps.find((s) => s > now) ?? now + 40 : [...steps].reverse().find((s) => s < now) ?? Math.max(1, now - 1); };

  // A chart from one of your spreadsheets would be one the others can't update.
  const left = group ? [...hiddenActions(group), 'sheetChart', 'updateCharts'] : [];
  const iconsOn = featureOn('icons');
  toolButton('icon').hidden = !iconsOn;
  const kept: Menu[] = [...(templatesOn ? [] : ['saveAsTemplate']), ...(iconsOn ? [] : ['icon']), ...left].reduce((menus, id) => withoutMenuItem(menus, id), DECK_MENUS);
  buildMenubar($('[data-doc-menubar]'), handlers, isTemplate ? templateMenus(kept) : kept);
  toolbar.addEventListener('mousedown', (event) => { if ((event.target as HTMLElement).closest('button')) event.preventDefault(); });
  toolbar.addEventListener('click', (event) => { const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-action]'); if (!button || !toolbar.contains(button)) return; if (button.getAttribute('aria-expanded') === 'true') closePopover(); else run(button.dataset.action || ''); });
  toolbar.querySelectorAll<HTMLElement>('[data-shortcut]').forEach((button) => { button.title = `${button.title} (${keyLabel(button.dataset.shortcut || '')})`; });
  page.querySelectorAll<HTMLButtonElement>('.doc-bar [data-action], .doc-versions [data-action], .deck-master-bar [data-action]').forEach((button) => button.addEventListener('click', () => run(button.dataset.action || '')));
  page.querySelectorAll<HTMLButtonElement>('[data-dialog-close]').forEach((button) => button.addEventListener('click', () => button.closest('dialog')?.close()));
  page.querySelectorAll<HTMLDialogElement>('dialog').forEach((dialog) => dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); }));
  $('[data-shortcut-list]').append(...DECK_SHORTCUTS.map(([label, keys]) => h('div', {}, h('dt', {}, label), h('dd', {}, ...keys.split(' / ').flatMap((combo, i) => [i ? ' / ' : undefined, h('kbd', {}, combo.length === 1 ? combo : keyLabel(combo))])))));

  // --- Keys ---
  const onKey = (event: KeyboardEvent) => {
    if (!loaded || event.defaultPrevented || document.body.classList.contains('is-presenting')) return;
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    const typing = canvas.editing();
    const does = (id: string) => { event.preventDefault(); run(id); };
    if (event.key === 'F5' && mod) { does(event.shiftKey ? 'present' : 'presentHere'); return; }
    if (event.key === 'F7') { does('spellNext'); return; }
    if (mod) {
      if (key === 's' && !event.shiftKey) { does('save'); return; }
      if (key === '/') { does('shortcuts'); return; }
      if (event.altKey && event.shiftKey && event.code === 'KeyH') { if (!isTemplate) does('versionHistory'); return; }
      if (key === 'f' && !event.shiftKey) { does('find'); return; }
      if (key === 'p' && !event.shiftKey) { does('print'); return; }
    }
    const field = event.target instanceof HTMLElement && Boolean(event.target.closest('input, textarea, select, dialog, .deck-popover, .icon-picker, .doc-menu'));
    if (field || small.matches || page.classList.contains('is-viewing-version')) return;
    if (mod) {
      const chord = `${event.altKey ? 'Alt+' : ''}${event.shiftKey ? 'Shift+' : ''}`;
      const code = event.code.replace(/^(Key|Digit)/, '').toLowerCase();
      const id = ({ 'k': 'link', '\\': 'clearFormat', '.': 'sup', ',': 'sub', ']': 'indent', '[': 'outdent', '=': 'zoomIn', '-': 'zoomOut', '0': 'zoomFit', '+': 'zoomIn' } as Record<string, string>)[event.altKey ? '' : key]
        ?? ({ 'Shift+x': 'strike', 'Shift+l': 'alignLeft', 'Shift+e': 'alignCenter', 'Shift+r': 'alignRight', 'Shift+j': 'alignJustify', 'Shift+8': 'bullets', 'Shift+7': 'numbers', 'Shift+period': 'sizeUp', 'Shift+comma': 'sizeDown', 'Alt+c': 'copyLook', 'Alt+v': 'pasteLook', 'Alt+g': 'group', 'Alt+Shift+g': 'ungroup' } as Record<string, string>)[`${chord}${code}`];
      if (event.shiftKey && (code === 'period' || code === 'comma')) { does(code === 'period' ? 'sizeUp' : 'sizeDown'); return; }
      if (id) { if (id === 'link' && !selection.length) return; does(id); return; }
      if (typing) return;
      const own = ({ z: event.shiftKey ? 'redo' : 'undo', y: 'redo', d: 'duplicate', a: 'selectAll', b: 'bold', i: 'italic', u: 'underline', m: 'newSlide' } as Record<string, string>)[key];
      if (own && !event.altKey) { if (own === 'selectAll' && slidesFocused() && !master) { event.preventDefault(); picked = new Set(deck().slides.map((s) => s.id)); refresh(); return; } does(own); return; }
      if (event.key.startsWith('Arrow') && event.shiftKey && selection.length) { does({ ArrowUp: 'front', ArrowDown: 'back' }[event.key] ?? ''); return; }
      if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !master) { does(event.key === 'ArrowUp' ? 'slideUp' : 'slideDown'); return; }
      return;
    }
    if (typing || event.altKey) return;
    const go = (by: number) => {
      event.preventDefault();
      if (master) { const ids = [undefined, ...deck().layouts.map((l) => l.id)]; const next = ids[Math.min(ids.length - 1, Math.max(0, ids.indexOf(master.layout) + by))]; master = { layout: next }; select([]); refresh(); film.reveal(); return; }
      const to = Math.min(deck().slides.length - 1, Math.max(0, slideAt() + by));
      const next = deck().slides[to].id;
      if (event.shiftKey && slidesFocused()) { const ids = deck().slides.map((s) => s.id); const [a, b] = [ids.indexOf(anchor), to].sort((x, y) => x - y); const from = anchor; goTo(next, new Set(ids.slice(a, b + 1))); anchor = from; } else goTo(next);
    };
    if (event.key === 'PageDown') { go(1); return; }
    if (event.key === 'PageUp') { go(-1); return; }
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); if (selection.length && canvas.cells() && canvas.cells()!.r !== canvas.cells()!.r2) { changeTable((t) => changedCells(t, canvas.cells(), (cell) => ({ ...cell, text: { ...cell.text, paras: [{ runs: [] }] } }))); return; } removeChosen(); return; }
    if (slidesFocused()) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') go(1);
      else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') go(-1);
      else if (event.key === 'Home') go(-1e6);
      else if (event.key === 'End') go(1e6);
      else if (event.key === 'Enter' && !master) does('newSlide');
      return;
    }
    if (event.key === 'Escape') { if (lookOn) { lookOn = false; later(); } endPreview(); if (canvas.escape()) event.preventDefault(); return; }
    if (event.key === 'Enter' && canvas.enter()) { event.preventDefault(); return; }
    if ((event.key === 'Enter' || event.key === 'F2') && selection.length === 1) {
      const [item] = chosenRaw();
      event.preventDefault();
      if (item.type === 'shape' && item.ph?.type === 'picture') void fillPicture(item); else if (item.type === 'shape') canvas.editText(item.id, { all: true }); else if (item.type === 'table') { const c = canvas.cells(); canvas.editText(item.id, { cell: [c?.r ?? 0, c?.c ?? 0], all: true }); } else if (item.type === 'chart') openData(item);
      return;
    }
    if (event.key === 'Tab') {
      const order = items().filter((item) => !item.locked).map((item) => item.id);
      if (!order.length || document.activeElement !== canvas.root) return;
      const now = order.indexOf(selection[selection.length - 1] ?? '');
      const next = now + (event.shiftKey ? -1 : 1);
      // Past the last one, focus goes on through the page.
      if (selection.length && (next < 0 || next >= order.length)) { select([]); return; }
      event.preventDefault();
      select([order[selection.length ? next : event.shiftKey ? order.length - 1 : 0]]);
      return;
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (step) {
      if (!selection.length) { go(step[0] + step[1]); return; }
      event.preventDefault();
      const by = event.shiftKey ? 1 : 10;
      const ids = new Set(selection);
      setItems((all) => all.map((item) => (ids.has(item.id) && !item.locked ? { ...canvas.freed(item), x: canvas.freed(item).x + step[0] * by, y: canvas.freed(item).y + step[1] * by } as Item : item)), `nudge:${selection.join()}`);
      return;
    }
    if (event.key.length !== 1 || event.isComposing) return;
    // Typing with one shape chosen writes in it; otherwise letters pick a tool.
    const [only] = chosenRaw();
    if (selection.length === 1 && only.type === 'shape' && only.ph?.type !== 'picture' && !only.locked) { event.preventDefault(); canvas.editText(only.id, { text: event.key }); return; }
    if (selection.length) return;
    const tool = ({ t: 'textBox', l: 'line', p: 'pen', v: 'select' } as Record<string, string>)[key];
    if (tool) does(tool); else if (key === 'r' || key === 'o') { event.preventDefault(); shapePending = true; startShape(key === 'r' ? 'rect' : 'ellipse'); }
  };
  onPage(document, 'keydown', onKey);
  // The canvas shows it has the focus only when that came by the Tab key.
  onPage(document, 'keydown', (event) => { if (event.key === 'Tab') page.classList.add('is-tabbing'); }, true);
  onPage(document, 'pointerdown', () => page.classList.remove('is-tabbing'), true);

  // --- Load ---
  const hydrate = (value: Record<string, unknown>) => {
    if (typeof value.createdAt === 'string' && !state.createdAt) state.createdAt = value.createdAt;
    state.title = deckTitleOf(value);
    history.reset(wholeDeck(value.deck));
    if (isTemplate) { state.template = templateFrom('deck', value); return; }
    if (!shared) { state.folder = docFolder(value); state.tags = docTags(value); }
  };
  let restoredFromBackup = false;
  let setAside: Record<string, unknown> | undefined;
  let savedStamp = '';
  try {
    setStatus('Opening your private space…');
    const [remote, moved] = await Promise.all([
      together ? together.record : isTemplate ? store.getTemplate('deck', rkey) : store.getDeck(rkey),
      // One you've shared with people has moved: its old address still finds it.
      group || isTemplate ? undefined : movedTo(store, rkey).catch((error: unknown) => (error instanceof PermissionError ? undefined : new Error(errorMessage(error)))),
    ]);
    if (typeof moved === 'string') { life.replace(moved); return; }
    // Not a new presentation, perhaps, and a blank one would take its place.
    if (moved && !remote) throw moved;
    savedStamp = String(remote?.updatedAt ?? '');
    elsewhere?.opened(remote);
    const backup = loadBackup();
    if (live) {
      // What's in this browser is looked at once the presentation is on screen.
      state.exists = Boolean(remote);
      if (remote) hydrate(remote);
      const { title, deck: now } = side!.contents;
      state.title = title;
      history.reset(now);
    } else if (remote) {
      state.exists = true;
      // It may have been changed since, on another device or by someone else.
      const what = backup && (elsewhere ? elsewhere.decide(backup, remote) : backup.base === savedStamp || backup.bases?.includes(savedStamp) ? 'restore' : 'drop');
      const fits = what === 'restore';
      if (backup && elsewhere && !fits) {
        if (what === 'aside') { setAside = backup.record; elsewhere.setAside(setAside); }
        clearBackup();
      }
      if (backup && fits) { restoredFromBackup = true; hydrate(backup.record); } else hydrate(remote);
    } else if (backup) { restoredFromBackup = true; hydrate(backup.record); } else if (isTemplate) throw new Error('it may have been deleted, or it belongs to another account.'); else state.folder = takeNewDocumentFolder(rkey);
  } catch (error) {
    setStatus(errorMessage(error));
    const gate = $('[data-doc-gate]');
    gate.hidden = false;
    if (isTemplate) gate.querySelector('h2')!.textContent = 'This template couldn’t be opened';
    $('[data-doc-gate-message]').textContent = error instanceof PermissionError ? error.message : `Could not open this ${isTemplate ? 'template' : 'presentation'}: ${errorMessage(error)}`;
    return;
  }

  versions = createVersionHistory({
    store, documentRkey: rkey, currentDocument: () => storedDeck(deck()),
    restore: (content) => { canvas.stopEditing(); if (master) setMaster(false); const next = deckFrom(content); if (!next.slides.length) throw new Error('There is nothing in that version.'); history.set(next); refresh(); },
    blobUrl: () => Promise.resolve(undefined), setStatus, panel: versionsPanel, viewer: $('[data-version-viewer]'),
    onViewerToggle: (open) => { page.classList.toggle('is-viewing-version', open); },
    versions: { put: (key, record) => store.putDeckVersion(key, record), list: (cursor) => store.listDeckVersions(cursor), owner: 'deck', title: () => state.title || 'Untitled presentation', render: (body, content) => { body.replaceChildren(); deckView(body, deckFrom(content), url); } },
    empty: 'No versions yet. One is saved every minute while you work.',
  });
  versionsPanel.querySelector('[data-version-close]')?.addEventListener('click', showSide);

  const visibility = $('[data-doc-visibility]');
  const shareIcon = $('[data-doc-share-icon]');
  // Adding the first person moves the presentation (groups/shareDocument.ts), so
  // everything is saved first and nothing here writes to it from then on.
  const shareWith = async (who: string, role: Access, say: (text: string) => void): Promise<never> => {
    canvas.stopEditing();
    try {
      if (!state.exists) state.version += 1;
      while (unsaved()) await sync(true);
      state.moving = true;
      while (inFlight || versions!.saving) await new Promise((resolve) => { window.setTimeout(resolve, 50); });
      if (backupTimer) window.clearTimeout(backupTimer);
      const path = await shareDocument(store, rkey, { did: who, role }, say, 'deck');
      live?.deleted();
      clearBackup();
      life.go(path);
      return await new Promise<never>(() => {});
    } catch (error) {
      state.moving = false;
      throw error;
    }
  };
  // --- Comments ---
  // Those on the public copy, for whoever shared it. They're written on the
  // shared page (sharedComments.ts).
  const commentsButton = $('[data-doc-comments-button]');
  const publicStore = shared?.mine ? personal : store;
  comments = createDeckComments({
    box: commentsSide, did: publicStore.did, rkey, session: publicStore.oauthSession, isOwner: true, open: false,
    hidden: () => share.hiddenComments,
    hide: (uri) => share.hideComment(uri),
    deck, slide: () => (master ? undefined : slideId), layer: canvas.people, scale: () => canvas.scale(),
    goTo: ({ slide: to, item }) => {
      if (small.matches) { commentsSide.hidden = true; showSide(); smallSlides?.slideOf(to.id)?.scrollIntoView({ block: 'center' }); return; }
      if (master) setMaster(false);
      if (to.id !== slideId || picked.size > 1) goTo(to.id);
      select(item ? [item.id] : []);
    },
    onMark: () => run('showComments'),
    onCount: (count) => {
      const badge = $('[data-doc-comments-count]');
      badge.textContent = String(count);
      badge.hidden = count === 0;
      later();
    },
  });
  commentsSide.querySelector('[data-comments-close]')!.addEventListener('click', () => { commentsSide.hidden = true; showSide(); });
  commentsSide.querySelector('[data-comments-reload]')!.addEventListener('click', () => void comments!.load());

  const share = createShare({
    people: isTemplate || (group && !shared?.mine) ? undefined : {
      list: shared ? shared.people(hold) : { members: async () => [], add: shareWith, setRole: async () => {}, remove: async () => {} },
      mayAdd: maySharePeople(),
    },
    beforePublish: shared?.keepFiles,
    kind: 'deck', publicDeck: (contents, notes) => storedDeck(publicDeck(contents as unknown as Deck, { notes })), store: publicStore, rkey, page, avatarUrl, accountLabel, title: () => state.title || 'Untitled presentation', currentDocument: () => deck() as unknown as Record<string, unknown>,
    flush: async () => { canvas.stopEditing(); if (!state.exists) markDirty(); if (unsaved()) await sync(true); },
    onCommentsChange: (allowed) => {
      commentsButton.hidden = !allowed;
      if (allowed) { void comments!.load(); return; }
      comments!.clear();
      commentsSide.hidden = true;
      showSide();
    },
    onSharedChange: (isPublic) => {
      shareIcon.setAttribute('class', `fa-solid ${isPublic ? 'fa-earth-americas' : isPublic === undefined ? 'fa-circle-question' : shared ? 'fa-user-group' : 'fa-lock'}`);
      visibility.innerHTML = isPublic ? '<i class="fa-solid fa-earth-americas" aria-hidden="true"></i> Shared via link' : isPublic === undefined ? '<i class="fa-solid fa-circle-question" aria-hidden="true"></i> Sharing unknown' : shared ? '<i class="fa-solid fa-user-group" aria-hidden="true"></i> Shared with people' : '<i class="fa-solid fa-lock" aria-hidden="true"></i> Private';
      visibility.title = isPublic ? 'Anyone with the link can see and play this presentation. Its public copy is a record on your account.' : isPublic === undefined ? 'Couldn’t check whether this presentation is shared. Saving checks again; open Share to see.' : shared ? 'Only the people it’s shared with can open this presentation.' : 'Only you can open this presentation. It is stored in a private space on your account.';
      visibility.classList.toggle('is-shared', isPublic === true);
    },
  });
  if (isTemplate) {
    visibility.innerHTML = '<i class="fa-solid fa-shapes" aria-hidden="true"></i> Template';
    visibility.title = 'You are editing a template. If it is public, the public copy changes only when you update it from the template’s page.';
  } else if (!group || shared) {
    // Others can have written since the public copy was made.
    void share.load().then(() => { if (shared && state.exists && share.behind(savedStamp)) void publishShared(); });
    if (shared) void shared.entry.then((entry) => { state.folder = entry?.folder; state.tags = entry?.tags ?? []; renderOrganize(); });
    void loadOrganize().catch(() => { /* the pickers retry and report it */ });
  }

  // --- Editing together ---
  const goLive = () => {
    const session = live!;
    const faces = document.createElement('span');
    faces.className = 'live-people';
    faces.dataset.livePeople = '';
    faces.setAttribute('role', 'group');
    faces.hidden = true;
    $('.doc-bar__actions').prepend(faces, cursorsButton({ store: personal, mine: true, viewers: group?.viewers }));
    people = createPeople({ canvas, here: placeName, items: () => items().map(full), redraw: () => film.people() });
    const mouseAt = watchMouse((over) => canvas.root.contains(over), () => session.moved());
    // They write in one place and select in another, so both are told.
    onPage(document, 'selectionchange', () => { if (canvas.editing()) session.moved(); });
    const following = createFollowing({ mount: page, deck, url });
    const mine = (): Place => {
      const now = showing?.();
      if (now) { const { slide: on, ...show } = now; return { slide: on, items: [], show }; }
      const mouse = mouseAt();
      const [x, y] = mouse && !small.matches ? canvas.toUnits({ clientX: mouse.x, clientY: mouse.y }) : [];
      const typing = canvas.editing();
      return {
        slide: placeName(), items: selection.slice(0, 200),
        ...(x !== undefined && y !== undefined ? { mouse: { x: Math.round(x), y: Math.round(y) } } : {}),
        ...(typing ? { text: { item: typing.id, ...(typing.cell ? { cell: typing.cell } : {}), ...typing.editor.place() } } : {}),
        ...(now === null ? { show: null } : {}),
      };
    };
    const offerCopy = (message: string, record: Record<string, unknown>) => toast(message, { label: 'Save as a copy', run: () => { void openCopy(record); } });

    // Goes to where someone is.
    const goToPerson = (who: string, name: string) => {
      const at = people!.where(who);
      const layoutId = at?.slide.startsWith('layout:') ? at.slide.slice(7) : undefined;
      if (!at || (layoutId === undefined ? !deck().slides.some((s) => s.id === at.slide) : layoutId && !deck().layouts.some((l) => l.id === layoutId))) { setStatus(`${name} hasn't opened a slide yet.`); return; }
      if (Boolean(master) !== (layoutId !== undefined)) setMaster(layoutId !== undefined);
      if (layoutId === undefined) goTo(at.slide); else { canvas.stopEditing(); master = { layout: layoutId || undefined }; select([]); refresh(); film.reveal(); }
      people!.point(who);
    };
    // Nothing changes from here on, but it can still be read.
    const stopEditing = () => {
      canvas.stopEditing();
      closing = true;
      page.classList.add('is-ended');
      for (const part of [$('[data-doc-menubar]'), $('[data-deck-panel]'), titleInput]) part.inert = true;
      canvas.drawOverlay();
      later();
    };

    session.attach({
      show: takeIn,
      selected: mine,
      save: () => { if (unsaved()) void sync(); },
      saved: (_at, byMe) => {
        state.exists = true;
        if (!byMe && !own) void publishShared();
        if (session.unsaved) return;
        state.savedVersion = state.version;
        clearBackup();
        together!.uploads.saved(new Set(blobsIn(deck()).keys()));
        if (!byMe) setStatus(`Saved at ${timeNow()}`);
      },
      people: () => {
        if (own) showDevices(faces, session.people.length - 1); else void showPeople(faces, session.people, did, goToPerson);
        people!.keep(session.people);
        following.keep(session.people.map(({ id }) => id));
      },
      note: ({ folder, tags: chosen }) => {
        state.folder = docFolder({ folder });
        state.tags = docTags({ tags: chosen });
        renderOrganize();
        elsewhere?.justSet('folder', 'tags');
        void saveFiled();
      },
      cursor: (cursor) => { if (session.people.some(({ id }) => id === cursor.id)) { people!.moved(cursor); following.moved(cursor); } },
      connection: (up) => {
        faces.classList.toggle('is-away', !up);
        if (!up) people!.keep([]);
        setStatus(up ? 'Connected again' : 'Not connected. Your changes are sent once you\'re back online.');
      },
      stopping: () => {
        stopEditing();
        setStatus('Editing together is stopping. Saving…');
      },
      ended: (why, unsent) => {
        // What was sent stays with the others, unless it stopped for everyone.
        const lost = unsent || (session.unsaved && (why === 'cap' || why === 'withdrawn' || why === 'broken'));
        writeBackup();
        const last = deckRecord(new Date().toISOString());
        if (own) {
          void ownEnded({
            why, lost, unsaved: session.unsaved, page, noun: 'presentation', back: DECKS_PATH, copy: async () => { life.go(await saveAsOwnCopy(last), true); },
            stillThere: async () => Boolean(await store.getDeck(rkey) ?? await movedTo(store, rkey)),
            aside: () => { clearBackup(); setAsideFor(backupKey, last); }, leaving: () => { state.savedVersion = state.version; },
          });
          return;
        }
        // Opened again, changes kept in this browser go back in if they still fit.
        if (why === 'changed') { life.reload(); return; }
        stopEditing();
        faces.hidden = true;
        people!.keep([]);
        following.keep([]);
        endedNotice(page, why, { unsaved: lost, back: group!.back, copy: () => openCopy(last), shared: Boolean(shared), noun: 'presentation' });
        setStatus('Editing has stopped here');
      },
    });

    if (together!.leftBehind) {
      const left = contentsOf(together!.leftBehind.tree);
      offerCopy('Changes from an earlier session weren\'t saved, and the presentation has changed since.', { title: left.title, deck: storedDeck(left.deck) });
    }
    const backup = loadBackup();
    if (!backup) return;
    const kept = contentsOf(treeOf({ title: deckTitleOf(backup.record), deck: wholeDeck(backup.record.deck) }));
    if (sumOf(treeOf(kept)) === sumOf(side!.tree)) { clearBackup(); return; }
    // Only onto what they were made on. Otherwise they'd undo someone's work.
    const stamp = String(together!.record?.updatedAt);
    const fits = backup.epoch === session.info!.epoch ? backup.seq === session.seq : session.seq === 0 && (backup.base === stamp || Boolean(backup.bases?.includes(stamp)));
    if (fits) {
      state.title = kept.title;
      showTitle();
      history.set(kept.deck);
      tellOthers();
      refresh();
      setStatus('Restored unsaved changes from this browser — saving…');
    } else {
      clearBackup();
      offerCopy('Changes made in this browser never reached the others, and the presentation has changed since.', backup.record);
    }
  };

  // --- Phones show and present, but don't edit ---
  const smallView = $('[data-deck-small]');
  let smallShown: Deck | undefined;
  let smallSlides: ReturnType<typeof deckView> | undefined;
  const fitScreen = () => {
    page.classList.toggle('is-small', small.matches);
    smallView.hidden = !small.matches;
    if (!small.matches) { smallView.replaceChildren(); smallShown = undefined; canvas.draw(); film.update(); return; }
    canvas.stopEditing();
    if (smallShown === deck()) return;
    smallShown = deck();
    const slides = h('div', {});
    smallView.replaceChildren(h('p', { class: 'deck-hint' }, 'You can look through and present on a small screen. To edit, open this presentation on a computer or tablet.'), slides);
    smallSlides = deckView(slides, deck(), url, { open: (i) => present(i) });
  };
  life.onEnd(() => { canvas.destroy(); });
  onPage(small, 'change', fitScreen);

  onPage(window, 'beforeunload', (event) => {
    // Together, what the others have is kept, and saved by one of them.
    if (live && (live.ended || (!live.unsent && !(live.leading && live.alone)))) return;
    if (unsaved() && !state.syncing && !state.deleted) { event.preventDefault(); event.returnValue = ''; }
  });
  // Together, live/session.ts says when.
  if (!live) everyOnPage(() => { if (unsaved()) void sync(); }, SYNC_INTERVAL_MS);
  else onPage(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden' && live.leading && unsaved()) void sync(); });
  everyOnPage(() => {
    if (!isTemplate && state.exists && !state.deleted && !state.moving && !versions!.saving && (!live || (live.leading && live.connected))) void versions!.save('auto');
  }, VERSION_INTERVAL_MS);
  onPage(window, 'pagehide', () => { if (unsaved() && !state.deleted) writeBackup(); });
  versions.markSaved(storedDeck(deck()));

  loaded = true;
  slideId = deck().slides[0]?.id ?? '';
  picked = new Set([slideId]);
  anchor = slideId;
  try { const height = Number(localStorage.getItem('docs:deck-notes')); if (height) notesHeight(height); } catch { /* best effort */ }
  showTitle();
  workspace.hidden = false;
  fitScreen();
  refresh();
  if (restoredFromBackup || !state.exists) { markDirty(); void sync(); } else state.savedVersion = state.version;
  setStatus(restoredFromBackup ? 'Restored unsaved changes from this browser — saving…' : state.exists ? 'All changes saved' : 'New presentation — it saves automatically');
  void elsewhere?.offerAside(setAside);
  const going = {
    ready: () => !state.deleted && !state.moving && !elsewhere?.stale && !showing?.(),
    leaving: () => { canvas.stopEditing(); if (unsaved()) writeBackup(); state.savedVersion = state.version; },
  };
  const save = async () => { canvas.stopEditing(); if (unsaved()) await sync(true); };
  if (own?.watch) joinWhenOpened(own.watch, { ...going, save });
  // Together or in a group, whatever holds the file does this.
  if (!group && !own?.live) life.saveFirst(async () => { if (state.deleted || state.moving) return; if (elsewhere?.stale && unsaved()) throw elsewhere.error(); await save(); });
  if (own?.live) leaveWhenAlone(own.live.session, going);
  if (live) goLive();
  if (!state.exists && !state.title && !importFile && !small.matches) showPanel('design');
  canvas.root.focus({ preventScroll: true });
  if (importFile) await importInto(importFile);
  else if (shouldFill(rkey) && !small.matches) goToBlank(false, true);
  if (shared?.added) share.open();
}
const small = window.matchMedia(SMALL);
