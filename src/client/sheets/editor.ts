import { alertDialog, confirmDialog, confirmSignOut, confirmUnsavedSignOut, promptDialog, toast } from '../dialog.ts';
import { wireAccountMenu } from '../accountMenu.ts';
import { inDemo, saidInDemo } from '../demo/state.ts';
import { APP_NAME } from '../config.ts';
import { buildMenubar, isMac, keyLabel, showContextMenu, templateMenus, withoutMenuItem, type Menu, type MenuHandlers } from '../editor/chrome.ts';
import { createShare } from '../editor/share.ts';
import { loadProfile } from '../auth.ts';
import { cellIconText, isMoji } from '../../shared/icons.ts';
import { openIconPicker } from '../icons/picker.ts';
import { dateOrder, setDateOrder } from '../dateOrder.ts';
import { hiddenActions, groupChrome, type GroupFile, type Hold } from '../groups/chrome.ts';
import { fileRef, movedTo } from '../groups/refs.ts';
import { FORM_WARNING, maySharePeople, shareDocument } from '../groups/shareDocument.ts';
import { ChangedElsewhere, type Kept, offerAside, setAside as putAside, watchElsewhere } from '../elsewhere.ts';
import { ChangedError } from '../groups/store.ts';
import { endedNotice } from '../live/notice.ts';
import { joinWhenOpened, leaveWhenAlone, ownEnded, type OwnFile, showDevices } from '../live/own.ts';
import { showPeople } from '../live/presence.ts';
import type { Access } from '../groups/peopleList.ts';
import { createVersionHistory, VERSION_INTERVAL_MS } from '../editor/versions.ts';
import { featureOn } from '../features.ts';
import {
  createFolder, createTag, docFolder, docTags, folderAncestors, folderFrom, nextTagColor, showFolderPicker, showTagPicker, tagChip, tagFrom,
  type Folder, type Tag,
} from '../organize.ts';
import { sheetPath, SHEETS_PATH, takeNewDocumentFolder } from '../routes.ts';
import { createTid, errorMessage, PermissionError, type DocsStore } from '../store.ts';
import { deleteTemplate, leaveDeleted, saveAsTemplate, saveTemplateCopy, templateBackupKey } from '../templates/actions.ts';
import { createFillBar, forgetFill, shouldFill } from '../templates/fill.ts';
import { findBlanks, nextBlank } from '../../shared/blanks.ts';
import { bytesIn, isPacked, MAX_SHEET_BYTES, PACKED_SHEET_BYTES, packedWorkbook, PLAIN_SHEET_BYTES, SheetTooLarge, sizeText, storedSheetRecord, storedWorkbook } from '../../shared/packedSheet.ts';
import { editedTemplateRecord, type Template, templateFrom, templatePath } from '../../shared/templates.ts';
import { sheetLinkFrom } from '../forms/sheetLink.ts';
import { closeBorderMenu, borderLine, openBorderMenu } from './borderMenu.ts';
import { type BorderPlace, setBorders } from './borders.ts';
import { blockAround, readingOf } from './chartData.ts';
import { createChartPanel } from './chartPanel.ts';
import { createSheetComments } from './comments.ts';
import { ChartLayer } from './charts.ts';
import { applyOps, carry, carryCells, carryNear, changesBetween, cloneSheet, diff, type Op, over, sheetFrom, written } from './changes.ts';
import { parseCsv, toCsv } from './csv.ts';
import { datesInRows, withDate } from './dates.ts';
import { Engine, FUNCTION_NAMES, isFormula, numberText, parseLiteral } from './engine.ts';
import { downloadBlob, safeFileName, tabDisplayRows, tabsFromFile } from './files.ts';
import { closeFilterMenu, openFilterMenu } from './filterMenu.ts';
import { valuesIn } from './filters.ts';
import { createFontPicker } from './fontPicker.ts';
import { formatNumber, displayOf, valueOf } from './format.ts';
import { fontStack, Grid, type Point } from './grid.ts';
import { FUNCTION_HELP } from './help.ts';
import type { LiveSheet, SheetShape } from './live.ts';
import { sheetMarkup } from './markup.ts';
import {
  addr, cellIcon, chartRect, cleanChart, cleanFilter, type ColumnFilter, clearHiddenCells, cleanFontSize, colName, currencyPlaces, DEFAULT_FONT, DEFAULT_FONT_SIZE, cleanLocks, emptyTab, heightForSize, isLocked, lockRects, locksWithout, MAX_CHARTS, MAX_COLS, MAX_FONT_SIZE, MAX_ROWS, MIN_FONT_SIZE, newChartId, nextTabName, parseAddr, parseRange, rectAddr, rectsOverlap, styleIn, usedExtent, without, withoutIcon, withoutLocks, workbookFrom,
  type Cell, type CellStyle, type Chart, type DateLook, type Rule, type NumberFormat, type Workbook,
} from './model.ts';
import {
  addTabs, copyClip, deleteTab, filterBlocker, growingFilters, moveLine, setRules, duplicateTab, fill, mergeBlocker, mergeCells, mergeLosesContent, moveBlock, moveRows, moveTab,
  normalize, pasteClip, pasteValues, renameTab, setCell, setStyle, sortBlocker, sortOrder, structural, unmergeCells, type Clip, type Range,
} from './ops.ts';
import { cursorsButton } from '../live/cursors.ts';
import { mountSheetPointers, sheetMouse } from './pointers.ts';
import { iconsForPrinting, mountPrinting } from './print.ts';
import { itemFor, rulesFor } from './rules.ts';
import { closePickMenu, openColorsDialog, openListDialog, openPickMenu, rangesText, type RulesHost } from './rulesDialog.ts';
import { SheetPeople } from './presence.ts';
import { hasResponses, withoutNumbers, withoutResponses } from './template.ts';
import { UndoHistory } from './undo.ts';
import { mountReadOnlyWorkbook } from './viewer.ts';
import { ensureFonts, workbookFonts } from './webFonts.ts';
import { everyOnPage, onPage, pageLife } from '../pageLife.ts';

// The spreadsheet editor at /app/sheets/{rkey}. The workbook lives in a
// cc.coffeencode.docs.sheet record in the person's private space; it saves
// every 15 seconds while there are changes, keeps a local backup, saves a
// version every minute (every ten, once it's large) and, while shared, updates
// the public copy.
//
// It also edits templates, at /app/sheet/template/{rkey}/edit. Those have no
// sharing, versions, folder, tags or form.
//
// Shared with others, several people can change it at once. Then what's on
// screen belongs to live.ts: changes go through it, and others' arrive from it.

const SYNC_INTERVAL_MS = 15000;
// A large spreadsheet has to be read and compressed for these, so it waits longer.
const BACKUP_MS = 1000, LARGE_BACKUP_MS = 5000;
const LARGE_VERSION_MS = 10 * 60_000;

export type SheetEditorOptions = {
  root: HTMLElement;
  store: DocsStore;
  rkey: string;
  avatarUrl?: string;
  accountLabel?: string;
  onSignOut: () => void;
  importFile?: File;
  // The record is a template (cc.coffeencode.docs.sheetTemplate).
  template?: boolean;
  // A file that belongs to a group (groups/file.ts).
  group?: SheetGroup;
  // One of your own, which may be open on another of your devices (live/own.ts).
  own?: OwnFile<SheetShape>;
};
// `owner`: the account protected cells are for.
export type SheetGroup = GroupFile<SheetShape> & { owner: string };

export { isSheetImportable, SHEET_IMPORT_ACCEPT } from './files.ts';

const MENUS: Menu[] = [
  { id: 'file', label: 'File', items: [
    { id: 'share', label: 'Share…', icon: 'fa-solid fa-user-plus' },
    'separator',
    { id: 'moveToFolder', label: 'Move to folder…', icon: 'fa-solid fa-folder-tree' },
    { id: 'tags', label: 'Tags…', icon: 'fa-solid fa-tag' },
    'separator',
    { id: 'save', label: 'Save now', shortcut: 'Mod+S', icon: 'fa-solid fa-floppy-disk' },
    { id: 'saveVersion', label: 'Name this version…', icon: 'fa-solid fa-bookmark' },
    { id: 'versionHistory', label: 'Version history', shortcut: 'Mod+Alt+Shift+H', icon: 'fa-solid fa-clock-rotate-left' },
    'separator',
    { id: 'newSheet', label: 'New spreadsheet', icon: 'fa-solid fa-file-circle-plus' },
    { id: 'makeCopy', label: 'Make a copy', icon: 'fa-solid fa-copy' },
    { id: 'saveAsTemplate', label: 'Save as template…', icon: 'fa-solid fa-shapes' },
    { id: 'openSheets', label: 'Open all spreadsheets', icon: 'fa-solid fa-folder-open' },
    'separator',
    { id: 'import', label: 'Import CSV or Excel as new sheets…', icon: 'fa-solid fa-file-import' },
    { id: 'downloadXlsx', label: 'Download as Excel (.xlsx)', icon: 'fa-solid fa-file-excel' },
    { id: 'downloadCsv', label: 'Download this sheet as CSV', icon: 'fa-solid fa-file-csv' },
    { id: 'print', label: 'Print this sheet or save it as PDF', shortcut: 'Mod+P', icon: 'fa-solid fa-print' },
    'separator',
    { id: 'rename', label: 'Rename', icon: 'fa-solid fa-i-cursor' },
    { id: 'delete', label: 'Delete spreadsheet', icon: 'fa-solid fa-trash' },
  ] },
  { id: 'edit', label: 'Edit', items: [
    { id: 'undo', label: 'Undo', shortcut: 'Mod+Z', icon: 'fa-solid fa-rotate-left' },
    { id: 'redo', label: 'Redo', shortcut: isMac ? 'Mod+Shift+Z' : 'Mod+Y', icon: 'fa-solid fa-rotate-right' },
    'separator',
    { id: 'cut', label: 'Cut', shortcut: 'Mod+X', icon: 'fa-solid fa-scissors' },
    { id: 'copy', label: 'Copy', shortcut: 'Mod+C', icon: 'fa-solid fa-copy' },
    { id: 'paste', label: 'Paste', shortcut: 'Mod+V', icon: 'fa-solid fa-paste' },
    { id: 'pasteValues', label: 'Paste values only', shortcut: 'Mod+Shift+V' },
    'separator',
    { id: 'fillDown', label: 'Fill down', shortcut: 'Mod+D', icon: 'fa-solid fa-arrow-down' },
    { id: 'fillRight', label: 'Fill right', shortcut: 'Mod+R', icon: 'fa-solid fa-arrow-right' },
    { id: 'clear', label: 'Delete values', shortcut: 'Delete', icon: 'fa-solid fa-eraser' },
    'separator',
    { id: 'selectAll', label: 'Select all', shortcut: 'Mod+A' },
    { id: 'find', label: 'Find and replace', shortcut: 'Mod+F', icon: 'fa-solid fa-magnifying-glass' },
    { id: 'nextBlank', label: 'Next [blank]', icon: 'fa-solid fa-pen' },
  ] },
  { id: 'view', label: 'View', items: [
    { id: 'freezeRows0', label: 'Freeze: no rows' },
    { id: 'freezeRows1', label: 'Freeze: 1 row' },
    { id: 'freezeRows2', label: 'Freeze: 2 rows' },
    { id: 'freezeRowsHere', label: 'Freeze rows up to the current row' },
    'separator',
    { id: 'freezeCols0', label: 'Freeze: no columns' },
    { id: 'freezeCols1', label: 'Freeze: 1 column' },
    { id: 'freezeColsHere', label: 'Freeze columns up to the current column' },
    'separator',
    { id: 'showFormulas', label: 'Show formulas', shortcut: 'Mod+`', icon: 'fa-solid fa-code' },
  ] },
  { id: 'insert', label: 'Insert', items: [
    { id: 'rowAbove', label: 'Row above' },
    { id: 'rowBelow', label: 'Row below' },
    { id: 'colLeft', label: 'Column left' },
    { id: 'colRight', label: 'Column right' },
    'separator',
    { id: 'insertChart', label: 'Chart', icon: 'fa-solid fa-chart-column' },
    { id: 'icon', label: 'Icon…', icon: 'fa-brands fa-font-awesome' },
    { id: 'addTab', label: 'Sheet', icon: 'fa-solid fa-plus' },
    'separator',
    { id: 'insertSum', label: 'SUM', icon: 'fa-solid fa-square-root-variable' },
    { id: 'insertAverage', label: 'AVERAGE' },
    { id: 'insertCount', label: 'COUNT' },
    { id: 'insertMax', label: 'MAX' },
    { id: 'insertMin', label: 'MIN' },
    { id: 'functions', label: 'Function…' },
    'separator',
    { id: 'insertDate', label: 'Today’s date', shortcut: 'Mod+;', icon: 'fa-regular fa-calendar' },
  ] },
  { id: 'format', label: 'Format', items: [
    { id: 'fmtAuto', label: 'Number: automatic' },
    { id: 'fmtNumber', label: 'Number: 1,000.12', shortcut: 'Mod+Shift+1' },
    { id: 'fmtCurrency', label: 'Number: currency', shortcut: 'Mod+Shift+4', icon: 'fa-solid fa-dollar-sign' },
    { id: 'fmtPound', label: 'Number: pounds (£)', icon: 'fa-solid fa-sterling-sign' },
    { id: 'fmtEuro', label: 'Number: euros (€)', icon: 'fa-solid fa-euro-sign' },
    { id: 'fmtYen', label: 'Number: yen (¥)', icon: 'fa-solid fa-yen-sign' },
    { id: 'fmtPercent', label: 'Number: percent', shortcut: 'Mod+Shift+5', icon: 'fa-solid fa-percent' },
    { id: 'fmtDate', label: 'Number: date', shortcut: 'Mod+Shift+3', icon: 'fa-regular fa-calendar' },
    { id: 'fmtDateDmy', label: 'Number: date, 31/01/2026' },
    { id: 'fmtDateMdy', label: 'Number: date, 01/31/2026' },
    { id: 'fmtDateLong', label: 'Number: date, 31 Jan 2026' },
    { id: 'fmtDatetime', label: 'Number: date and time' },
    { id: 'fmtTime', label: 'Number: time or hours', icon: 'fa-regular fa-clock' },
    { id: 'fmtText', label: 'Plain text' },
    { id: 'decimalsMore', label: 'More decimal places' },
    { id: 'decimalsLess', label: 'Fewer decimal places' },
    'separator',
    { id: 'typeDmy', label: 'I type dates day first (5/3 is 5 March)' },
    { id: 'typeMdy', label: 'I type dates month first (5/3 is May 3)' },
    'separator',
    { id: 'bold', label: 'Bold', shortcut: 'Mod+B', icon: 'fa-solid fa-bold' },
    { id: 'italic', label: 'Italic', shortcut: 'Mod+I', icon: 'fa-solid fa-italic' },
    { id: 'underline', label: 'Underline', shortcut: 'Mod+U', icon: 'fa-solid fa-underline' },
    { id: 'strike', label: 'Strikethrough', shortcut: 'Mod+Shift+X', icon: 'fa-solid fa-strikethrough' },
    'separator',
    { id: 'alignLeft', label: 'Align left', icon: 'fa-solid fa-align-left' },
    { id: 'alignCenter', label: 'Align center', icon: 'fa-solid fa-align-center' },
    { id: 'alignRight', label: 'Align right', icon: 'fa-solid fa-align-right' },
    { id: 'alignTop', label: 'Align to the top' },
    { id: 'alignMiddle', label: 'Align to the middle' },
    { id: 'alignBottom', label: 'Align to the bottom' },
    { id: 'wrap', label: 'Wrap text', icon: 'fa-solid fa-arrow-turn-down' },
    { id: 'borders', label: 'Borders…', icon: 'fa-solid fa-border-all' },
    'separator',
    { id: 'mergeCells', label: 'Merge cells', shortcut: 'Mod+Alt+Shift+M', icon: 'fa-solid fa-arrows-left-right-to-line' },
    { id: 'unmergeCells', label: 'Unmerge cells' },
    'separator',
    { id: 'textColor', label: 'Text color…', icon: 'fa-solid fa-font' },
    { id: 'fillColor', label: 'Fill color…', icon: 'fa-solid fa-fill-drip' },
    { id: 'resetColors', label: 'Reset colors' },
    { id: 'colors', label: 'Conditional formatting…', icon: 'fa-solid fa-palette' },
    { id: 'colWidth', label: 'Column width…', icon: 'fa-solid fa-arrows-left-right' },
    'separator',
    { id: 'clearFormat', label: 'Clear formatting', shortcut: 'Mod+\\', icon: 'fa-solid fa-text-slash' },
  ] },
  { id: 'data', label: 'Data', items: [
    { id: 'sortAsc', label: 'Sort by this column, A → Z', icon: 'fa-solid fa-arrow-down-a-z' },
    { id: 'sortDesc', label: 'Sort by this column, Z → A', icon: 'fa-solid fa-arrow-down-z-a' },
    { id: 'sortAscHeader', label: 'Sort below the header row, A → Z' },
    { id: 'sortDescHeader', label: 'Sort below the header row, Z → A' },
    'separator',
    { id: 'filter', label: 'Filter', shortcut: 'Mod+Shift+L', icon: 'fa-solid fa-filter' },
    { id: 'filterAgain', label: 'Apply the filter again' },
    { id: 'filterClear', label: 'Show all the rows' },
    'separator',
    { id: 'list', label: 'Dropdown list…', icon: 'fa-solid fa-list' },
    'separator',
    { id: 'deleteRows', label: 'Delete selected rows', icon: 'fa-solid fa-grip-lines' },
    { id: 'deleteCols', label: 'Delete selected columns', icon: 'fa-solid fa-grip-lines-vertical' },
    'separator',
    { id: 'protectCells', label: 'Protect these cells', icon: 'fa-solid fa-lock' },
    { id: 'protectTab', label: 'Protect this whole sheet', icon: 'fa-solid fa-lock' },
  ] },
  { id: 'help', label: 'Help', items: [
    { id: 'shortcuts', label: 'Keyboard shortcuts', shortcut: 'Mod+/', icon: 'fa-regular fa-keyboard' },
    { id: 'functions', label: 'Functions', icon: 'fa-solid fa-square-root-variable' },
  ] },
];

const DATE_ACTIONS = { fmtDateDmy: 'dmy', fmtDateMdy: 'mdy', fmtDateLong: 'long' } as const;
const CURRENCIES = { fmtPound: '£', fmtEuro: '€', fmtYen: '¥' } as const;

const SHORTCUTS: Array<[string, string]> = [
  ['Edit the cell', 'Enter / F2'],
  ['Finish editing and move down / right', 'Enter / Tab'],
  ['New line in a cell', 'Alt+Enter'],
  ['Cancel editing', 'Esc'],
  ['Move / extend the selection', '↑↓←→ / Shift+↑↓←→'],
  ['Jump to the edge of the data', 'Mod+↑↓←→'],
  ['Select the column / row', 'Ctrl+Space / Shift+Space'],
  ['Select all', 'Mod+A'],
  ['Delete values', 'Delete'],
  ['Undo / redo', `Mod+Z / ${isMac ? 'Mod+Shift+Z' : 'Mod+Y'}`],
  ['Cut / copy / paste', 'Mod+X / Mod+C / Mod+V'],
  ['Paste values only', 'Mod+Shift+V'],
  ['Fill down / right', 'Mod+D / Mod+R'],
  ['Bold / italic / underline', 'Mod+B / Mod+I / Mod+U'],
  ['Strikethrough', 'Mod+Shift+X'],
  ['Number / date / currency / percent', 'Mod+Shift+1 / 3 / 4 / 5'],
  ['Filter on / off', 'Mod+Shift+L'],
  ['Filter the column of a heading, or pick from a list', 'Alt+↓'],
  ['Borders around / no borders', 'Mod+Shift+7 / Mod+Shift+6'],
  ['Clear formatting', 'Mod+\\'],
  ['Insert today’s date', 'Mod+;'],
  ['Move / resize a selected chart', '↑↓←→ / Shift+↑↓←→'],
  ['Edit / duplicate a selected chart', 'Enter / Mod+D'],
  ['Show formulas', 'Mod+`'],
  ['Find and replace', 'Mod+F'],
  ['Save now', 'Mod+S'],
  ['Version history', 'Mod+Alt+Shift+H'],
  ['Keyboard shortcuts', 'Mod+/'],
];

const sheetTitleOf = (record: Record<string, unknown> | undefined) => (typeof record?.title === 'string' ? record.title.trim() : '');

export async function mountSheetEditor({ root, store, rkey, avatarUrl, accountLabel, onSignOut, importFile, template: isTemplate = false, group, own }: SheetEditorOptions) {
  const life = pageLife();
  const did = store.did;
  root.innerHTML = sheetMarkup;
  const page = root.querySelector<HTMLElement>('[data-doc-editor]')!;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => page.querySelector<T>(selector)!;
  const statusEl = $('[data-doc-status]');
  const setStatus = (said: string) => { const text = inDemo() ? saidInDemo(said) : said; statusEl.textContent = text; statusEl.title = text; };
  const titleInput = $<HTMLInputElement>('[data-sheet-title]');
  const toolbar = $('[data-doc-toolbar]');
  if (isTemplate) {
    page.querySelectorAll<HTMLElement>('.doc-bar__folder, .doc-bar__tags, .doc-bar__tag-add, .doc-bar [data-action="versionHistory"], .doc-bar [data-action="share"]')
      .forEach((element) => { element.hidden = true; });
    $('[data-sheet-template-done]').hidden = false;
    titleInput.placeholder = 'Untitled template';
    titleInput.setAttribute('aria-label', 'Template name');
  }
  const mergingOn = featureOn('cellMerging');
  const templatesOn = !isTemplate && !group && featureOn('templates');
  if (group) groupChrome(page, group);
  // Shared with people one by one. Folders, tags and public copies are in your
  // own space, not in the spreadsheet's.
  const shared = group?.document;
  const mayProtect = group?.owner === did;
  const personal = shared?.personal ?? store;
  // Set when others can edit this at the same time (live/session.ts).
  const together = group?.live ?? own?.live;
  const live = together?.session;
  const side = live?.makeDoc();
  const workspace = $('[data-doc-workspace]');
  const footer = $('[data-sheet-footer]');
  const nameBox = $<HTMLInputElement>('[data-sheet-name-box]');
  const formulaInput = $<HTMLTextAreaElement>('[data-sheet-formula]');
  const tabsList = $('[data-sheet-tabs]');
  const summary = $('[data-sheet-summary]');
  const suggestList = $('[data-sheet-suggest]');
  const formatSelect = $<HTMLSelectElement>('[data-sheet-format]');
  const fontButton = $<HTMLButtonElement>('[data-sheet-font]');
  const sizeSelect = $<HTMLSelectElement>('[data-sheet-size]');
  const colorInput = $<HTMLInputElement>('[data-sheet-color]');
  const fillInput = $<HTMLInputElement>('[data-sheet-fill]');

  if (avatarUrl) {
    const avatar = $<HTMLImageElement>('[data-doc-avatar]');
    avatar.src = avatarUrl;
    avatar.hidden = false;
    $('[data-doc-avatar-placeholder]').hidden = true;
  }

  const state = {
    createdAt: undefined as string | undefined,
    title: '',
    version: 0,
    savedVersion: -1,
    syncing: false,
    deleted: false,
    // Being moved to a space of its own, to share it: nothing here may write to it.
    moving: false,
    exists: false,
    folder: undefined as string | undefined,
    tags: [] as string[],
    // The form whose responses this spreadsheet collects (AT Forms), if any.
    form: undefined as string | undefined,
    // The template as it was opened: every save keeps what isn't shown here.
    template: undefined as Template | undefined,
    showFormulas: false,
  };
  let workbook: Workbook = workbookFrom(undefined);
  // Menus and the toolbar do nothing until the spreadsheet has opened.
  let loaded = false;
  let active = 0;
  const engine = new Engine(workbook);
  const markDirty = () => { state.version += 1; queueBackup(); };
  const unsaved = () => (live ? live.unsaved : state.version !== state.savedVersion);
  // What's stored and shared of it: together, the title is in there as well.
  const contents = () => ({ tabs: workbook.tabs }) as unknown as Record<string, unknown>;

  wireAccountMenu($('[data-doc-account]'), {
    accountLabel,
    onSignOut: () => {
      if (unsaved() && state.exists && !live?.ended) {
        setStatus('Saving before you sign out…');
        void sync(true).then(onSignOut, async () => { if (await confirmUnsavedSignOut()) onSignOut(); });
        return;
      }
      void confirmSignOut(accountLabel).then((ok) => { if (ok) onSignOut(); });
    },
  });

  // --- Grid ---
  const tab = () => workbook.tabs[active];
  let editing: { row: number; col: number; tab: number; original: string; typed: boolean } | undefined;
  const findState = { query: '', matchCase: false, matches: [] as Point[], index: -1 };
  const matchKeys = new Set<string>();
  const grid = new Grid($('[data-sheet-grid]'), {
    tab, tabIndex: () => active, engine: () => engine, showFormulas: () => state.showFormulas,
  }, {
    onSelectionChange: () => { live?.moved(); if (loaded) leaveBlank(); if (!editing) showActiveCell(); updateToolbar(); updateSummary(); comments?.selected(grid.active.row, grid.active.col); },
    onActivate: () => startEdit(),
    onResizeColumn: (col, width) => change(() => {
      tab().cols = { ...(tab().cols || {}), [colName(col)]: width };
    }),
    onContextMenu: (event) => showCellMenu(event.clientX, event.clientY),
    onFilter: (col, at) => filterColumn(col, at),
    onPick: (at) => { pickHere(at); },
    capturePointer: (at, phase) => pickReference(at, phase),
    cellClass: (r, c) => (matchKeys.has(`${r}:${c}`) ? (findState.matches[findState.index]?.row === r && findState.matches[findState.index]?.col === c ? 'is-match is-current-match' : 'is-match') : charted && r >= charted.r1 && r <= charted.r2 && c >= charted.c1 && c <= charted.c2 ? 'is-charted' : ''),
    cellMark: (r1, c1, r2, c2, on) => {
      const other = others?.mark(r1, c1, r2, c2, on);
      const mark = comments ? comments.mark(r1, c1, r2, c2, other) : other;
      if (!lockedHere(r1, c1)) return mark;
      return { css: mark?.css ?? '', className: `is-locked ${mark?.className ?? ''}`, title: `${mark?.title ? `${mark.title}. ` : ''}Only ${mayProtect ? 'you' : ownerName} can change these cells` };
    },
    onRender: () => { charts?.draw(); chartPanel?.render(); others?.place(); pointers?.place(); },
  });
  const pointers = live && mountSheetPointers(grid, () => tab().id);
  const mouseIn = live && sheetMouse(grid, () => live.moved());
  // Set up below (see Charts). `charted`: the cells the selected one shows.
  let charts: ChartLayer | undefined;
  let chartPanel: ReturnType<typeof createChartPanel> | undefined;
  let charted: Range | undefined;
  // Set up below (see Comments).
  let comments: ReturnType<typeof createSheetComments> | undefined;
  const others = live && new SheetPeople(grid, () => tab().id, () => drawSoon());
  // Protected blocks, looked up for every cell that's drawn. A whole tab that's
  // protected says so on the tab instead.
  let blocks: { from?: string[]; rects: Range[] } = { rects: [] };
  const lockedHere = (row: number, col: number) => {
    const { locks } = tab();
    if (!group || !locks) return false;
    if (blocks.from !== locks) blocks = { from: locks, rects: lockRects(tab()) };
    return blocks.rects.some((r) => row >= r.r1 && row <= r.r2 && col >= r.c1 && col <= r.c2);
  };
  let ownerName = 'the owner';
  if (group && !mayProtect) void loadProfile(group.owner).then(({ handle }) => { if (handle) { ownerName = `@${handle}`; if (loaded) { renderTabs(); grid.render(); } } }).catch(() => { /* as it was */ });
  const cellEditor = document.createElement('textarea');
  cellEditor.className = 'sheet-cell-editor';
  cellEditor.hidden = true;
  cellEditor.spellcheck = false;
  cellEditor.setAttribute('aria-label', 'Edit cell');
  grid.container.append(cellEditor);

  const rawAt = (p: Point) => tab().cells[addr(p.row, p.col)]?.v ?? '';
  const styleAt = (p: Point) => tab().cells[addr(p.row, p.col)]?.s;

  const rangeLabel = () => {
    const r = grid.range();
    const a = addr(r.r1, r.c1);
    return r.r1 === r.r2 && r.c1 === r.c2 ? a : `${a}:${addr(r.r2, r.c2)}`;
  };
  const showActiveCell = () => {
    // Others' changes come while a place to go to is being typed.
    if (document.activeElement !== nameBox) nameBox.value = rangeLabel();
    formulaInput.value = rawAt(grid.active);
  };

  // --- Undo ---
  type Where = { active: number; anchor: Point; focus: Point };
  const past = new UndoHistory<Where>();
  const where = (): Where => ({ active, anchor: grid.anchor, focus: grid.focus });
  const step = (which: 'undo' | 'redo') => {
    const found = past[which](JSON.stringify(workbook), where());
    if (!found) return;
    engine.kept.clear();
    workbook = workbookFrom(JSON.parse(found.text));
    active = Math.min(found.where.active, workbook.tabs.length - 1);
    // There's no telling where the cells that were cut are now.
    if (clip?.cut) clip = { ...clip, cut: false };
    afterChange();
    grid.select(found.where.anchor, found.where.focus);
  };
  // --- Rows a filter hides ---
  const hiddenRows = () => engine.hidden(active);
  // The rows of a range that show.
  const seenIn = (r: Range) => { const hidden = hiddenRows(); const rows: number[] = []; for (let row = r.r1; row <= r.r2; row += 1) if (!hidden.has(row)) rows.push(row); return rows; };
  type Filtered = Map<string, { asked: string; hidden: ReadonlySet<number> }>;
  const filtered = (): Filtered => new Map(workbook.tabs.flatMap((t, i) => (t.filter?.cols ? [[t.id, { asked: JSON.stringify(t.filter.cols), hidden: engine.hidden(i) }] as const] : [])));
  // After a change, with `was` from before it. A row that stopped fitting stays
  // until the filter is applied again, or it would go while it's being filled in.
  const keepRows = (was: Filtered, ops: Op[]) => {
    let again = false;
    for (const id of [...engine.kept.keys()]) if (!was.has(id)) { engine.kept.delete(id); again = true; }
    if (again) engine.reset(workbook);
    workbook.tabs.forEach((t, i) => {
      const before = was.get(t.id);
      if (!before) return;
      const moves = ops.filter((op) => (op.t === 'shift' || op.t === 'sort') && op.tab === t.id);
      const rows = moves.length || JSON.stringify(t.filter?.cols) !== before.asked ? undefined : [...engine.hidden(i)].filter((row) => !before.hidden.has(row));
      const kept = engine.kept.get(t.id);
      if (rows && !rows.length) return;
      if (!rows && !kept) return;
      if (rows) engine.kept.set(t.id, new Set([...(kept ?? []), ...rows]));
      else if (JSON.stringify(t.filter?.cols) === before.asked && moves.every((op) => op.t === 'shift' && op.axis === 'row')) {
        const line = (row: number) => moves.reduce<number | undefined>((at, op) => (at === undefined || op.t !== 'shift' ? undefined : moveLine(at, 'row', op.at, op.count)), row);
        engine.kept.set(t.id, new Set([...kept!].flatMap((row) => line(row) ?? [])));
      } else engine.kept.delete(t.id);
      engine.reset(workbook);
    });
  };
  const afterChange = (was?: Filtered, ops: Op[] = []) => {
    engine.reset(workbook);
    if (was) keepRows(was, ops);
    markCharted();
    markDirty();
    void ensureFonts(workbook);
    renderTabs();
    grid.render();
    comments?.changed();
    live?.changed();
    showActiveCell();
    updateToolbar();
    updateSummary();
    if (findState.query) runFind(false);
    showFill();
    if (!editing && hiddenRows().has(grid.anchor.row)) grid.select(grid.anchor);
  };
  const protectedText = () => (tab()?.locked ? `This sheet is protected. Only ${ownerName} can change it.` : `Those cells are protected. Only ${ownerName} can change them.`);
  // Pasting or filling over a merge can't leave anything in the cells it hides.
  const tidy = () => { if (tab()?.merges) clearHiddenCells(tab()); };
  // Editing together has stopped, or is about to: a change now could miss the
  // last save.
  let closing = false;
  const shut = () => closing || Boolean(live?.ended);
  // Every change goes through here, as one undo step. `known`: rows or columns
  // it inserts, deletes or sorts, for whoever is working around them.
  const change = (mutate: () => void, known: Op[] = [], undoable = true): boolean => {
    if (shut() || state.moving) return false;
    if (side) return changeTogether(side, mutate, known, undoable);
    const before = JSON.stringify(workbook);
    const was = filtered();
    const grown = growingFilters(workbook);
    const at = where();
    const undone = (why: string) => {
      workbook = workbookFrom(JSON.parse(before));
      active = at.active;
      setStatus(why);
      engine.reset(workbook);
      grid.render();
      return false;
    };
    try {
      mutate();
      tidy();
      grown(workbook);
    } catch (error) { return undone(errorMessage(error)); }
    const after = JSON.stringify(workbook);
    if (after === before) { grid.render(); return false; }
    if (group && !mayProtect && /"lock(ed|s)":/.test(before)) {
      const was = { title: '', ...JSON.parse(before) as Workbook };
      if (applyOps(cloneSheet(was), changesBetween(was, { title: '', tabs: workbook.tabs }, known), false).denied) return undone(protectedText());
    }
    // Taking it back would take others' work with it (see addResponses).
    if (undoable) past.add(before, after, at); else past.clear();
    carryCut(known);
    afterChange(was, known);
    return true;
  };
  const undo = () => {
    if (side) stepTogether(side, 'undo'); else step('undo');
  };
  const redo = () => {
    if (side) stepTogether(side, 'redo'); else step('redo');
  };
  const canUndo = () => side?.canUndo ?? past.canUndo;
  const canRedo = () => side?.canRedo ?? past.canRedo;

  // --- Changing it together ---
  const sizeOf = (value: unknown) => bytesIn(JSON.stringify(value));
  // Why nobody could save it like this, if so. Whether it fits once compressed
  // is only found out as it nears that: `room` is how large it may get before
  // that has to be looked at again.
  let room = 0;
  const tooLarge = (next: Workbook, size: number): string | undefined => {
    if (size <= PLAIN_SHEET_BYTES || (size <= room && size <= MAX_SHEET_BYTES)) return undefined;
    try {
      const { packed } = storedWorkbook({ tabs: next.tabs }) as { packed?: string };
      // At worst what's added isn't made any smaller, and a third is lost to writing it as text.
      room = size + (PACKED_SHEET_BYTES - (packed?.length ?? 0)) / 2;
      return undefined;
    } catch (error) {
      if (error instanceof SheetTooLarge) return `That would make this spreadsheet too large to save (${error.sizes}). Remove some cells or formatting first.`;
      throw error;
    }
  };
  function changeTogether(on: LiveSheet, mutate: () => void, known: Op[], undoable: boolean): boolean {
    const was = active;
    const rows = filtered();
    const grown = growingFilters(on.sheet);
    const next = cloneSheet(on.sheet);
    workbook = next;
    const undone = (why?: string) => {
      workbook = on.sheet;
      active = was;
      state.title = on.sheet.title;
      showTitle();
      if (why) setStatus(why);
      engine.reset(workbook);
      grid.render();
      return false;
    };
    try {
      mutate();
      tidy();
      grown(next);
    } catch (error) { return undone(errorMessage(error)); }
    next.title = state.title;
    // Nobody could save it. Making it smaller always works.
    const size = sizeOf(next);
    const why = tooLarge(next, size);
    if (why && size > sizeOf(on.sheet)) return undone(why);
    const made = on.edit(next, known, undoable);
    if (made === 'same') return undone();
    if (made === 'denied') return undone(protectedText());
    if (made === 'large') return undone('That\u2019s too much to add at once. Add it in smaller parts.');
    workbook = on.sheet;
    carryCut(made);
    others?.carry(made);
    pointers?.carry(made);
    afterChange(rows, made);
    return true;
  }
  function stepTogether(on: LiveSheet, which: 'undo' | 'redo') {
    if (shut()) return;
    const here = tab().id;
    const was = filtered();
    const done = on[which]();
    if (!done) return;
    if (done === 'denied') { setStatus(protectedText()); updateToolbar(); return; }
    workbook = on.sheet;
    state.title = on.sheet.title;
    showTitle();
    carryCut(done.ops);
    others?.carry(done.ops);
    pointers?.carry(done.ops);
    // Goes to what it wrote, as that can be anywhere by now.
    const [first] = done.cells;
    const at = workbook.tabs.findIndex((t) => t.id === (first?.tab ?? here));
    const moved = workbook.tabs[at]?.id !== here;
    active = at < 0 ? Math.min(active, workbook.tabs.length - 1) : at;
    if (moved) grid.resetSize();
    afterChange(was, done.ops);
    const cells = done.cells.filter((c) => c.tab === tab().id);
    if (!cells.length) { grid.select(grid.anchor, grid.focus); return; }
    const [rows, cols] = [cells.map((c) => c.row), cells.map((c) => c.col)];
    grid.selectRange({ r1: Math.min(...rows), c1: Math.min(...cols), r2: Math.max(...rows), c2: Math.max(...cols) });
  }

  // Someone else changed it: everything here that says where something is
  // moves along, and it's drawn again.
  const changedByOthers = (ops: Op[], by: string) => {
    if (!side) return;
    const before = workbook.tabs.map((t) => t.id);
    const here = before[active];
    const rows = filtered();
    workbook = side.sheet;
    engine.reset(workbook);
    keepRows(rows, ops);
    closeFilterMenu();
    const now = (index: number) => workbook.tabs.findIndex((t) => t.id === before[index]);
    const place = (index: number, p: Point) => ({ tab: before[index], row: p.row, col: p.col });
    if (now(active) < 0) {
      active = Math.min(active, workbook.tabs.length - 1);
      if (editing) dropEdit();
      grid.resetSize();
      grid.anchor = grid.focus = { row: 0, col: 0 };
      grid.container.scrollTo(0, 0);
      setStatus('The sheet you were on was deleted.');
    } else {
      grid.anchor = carryNear(ops, place(active, grid.anchor)) ?? grid.anchor;
      grid.focus = carryNear(ops, place(active, grid.focus)) ?? grid.focus;
      if (editing) {
        const from = place(editing.tab, editing);
        const at = carry(ops, from, true);
        if (at) {
          // What's being typed keeps meaning the same cells.
          const key = addr(editing.row, editing.col);
          const [typed] = over([{ t: 'set', tab: from.tab, cells: { [key]: { v: cellEditor.value } } }], ops)[0];
          const v = typed?.t === 'set' ? Object.values(typed.cells)[0]?.v : undefined;
          if (v !== undefined && v !== cellEditor.value) {
            const input = editorFor();
            const left = input.value.length - input.selectionStart;
            cellEditor.value = formulaInput.value = v;
            input.setSelectionRange(v.length - left, v.length - left);
          }
          refPick = undefined;
          Object.assign(editing, { row: at.row, col: at.col, tab: now(editing.tab) });
          if (tab().id === from.tab) grid.anchor = grid.focus = { row: at.row, col: at.col };
        } else {
          dropEdit();
          setStatus('The cell you were typing in was deleted.');
        }
      }
      active = workbook.tabs.findIndex((t) => t.id === here);
      if (grid.resizing) { const at = carry(ops, { tab: here, row: 0, col: grid.resizing.col }); if (at) grid.resizing.col = at.col; else grid.resizing = undefined; }
    }
    if (clip) {
      const carried = placeOf(clip.tab) < 0 ? undefined : carryCells(ops, clip.tab, clip.from, clip.cells);
      // Rows a filter hid between them may have come or gone.
      if (clip.rows && ops.some((op) => op.t === 'shift' || op.t === 'sort')) clip = undefined; else if (carried) clip = { ...clip, ...carried }; else if (clip.cut) clip = { ...clip, cut: false }; else clip = undefined;
    }
    filling.at = undefined;
    // Looked for again once it's drawn; until then, these are where they went.
    if (findState.query) findState.matches = findState.matches.map((m) => (workbook.tabs[active]?.id === here && carryNear(ops, { tab: here, ...m })) || m);
    others?.carry(ops);
    pointers?.carry(ops);
    others?.flash(written(ops, 400), by);
    if (state.title !== side.sheet.title) { state.title = side.sheet.title; showTitle(); }
    state.version += 1;
    // A list someone is picking from stays open while its cell and what's in it
    // are the same.
    if (picking) {
      const at = carry(ops, picking, true);
      if (!at || at.row !== picking.row || at.col !== picking.col || tab().id !== picking.tab || itemsAt(picking) !== picking.items) closePickMenu();
    }
    drawSoon();
  };
  let drawing = 0;
  const drawSoon = () => {
    if (drawing || !loaded) return;
    drawing = requestAnimationFrame(() => {
      drawing = 0;
      markCharted();
      comments?.changed();
      void ensureFonts(workbook);
      drawTabs();
      if (findState.query) runFind(false); else grid.render();
      if (editing) positionEditor(); else showActiveCell();
      updateToolbar();
      updateSummary();
      showFill();
    });
  };

  // --- Editing a cell ---
  const positionEditor = () => {
    if (!editing) return;
    const el = grid.cellElement({ row: editing.row, col: editing.col });
    if (!el) { cellEditor.style.visibility = 'hidden'; return; }
    cellEditor.style.visibility = '';
    const box = grid.container.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    cellEditor.style.left = `${rect.left - box.left + grid.container.scrollLeft}px`;
    cellEditor.style.top = `${rect.top - box.top + grid.container.scrollTop}px`;
    cellEditor.style.minWidth = `${rect.width}px`;
    cellEditor.style.minHeight = `${rect.height}px`;
    cellEditor.style.width = `${Math.min(600, Math.max(rect.width, cellEditor.value.split('\n').reduce((w, line) => Math.max(w, line.length), 0) * 8 * ((styleAt(editing)?.size ?? tab().size ?? DEFAULT_FONT_SIZE) / DEFAULT_FONT_SIZE) + 16))}px`;
    const style = styleIn(tab(), styleAt(editing));
    cellEditor.style.fontFamily = style?.font ? fontStack(style.font) : '';
    // Phones zoom in on text under 16px, so they set a floor (app.css).
    cellEditor.style.fontSize = style.size ? `max(${style.size}pt, var(--cell-editor-min, 0px))` : '';
    cellEditor.style.lineHeight = style?.size ? `${heightForSize(style.size) - 4}px` : '';
    cellEditor.style.fontWeight = style?.b ? '700' : '';
    cellEditor.style.fontStyle = style?.i ? 'italic' : '';
    // As wide as the cell, going on below, for text that wraps.
    const wraps = Boolean(style.wrap) && !cellEditor.value.startsWith('=');
    cellEditor.style.whiteSpace = wraps ? 'pre-wrap' : '';
    if (wraps) cellEditor.style.width = `${Math.max(60, rect.width)}px`;
    cellEditor.style.textAlign = style?.align && !cellEditor.value.startsWith('=') ? style.align : 'left';
  };
  grid.container.addEventListener('scroll', () => requestAnimationFrame(positionEditor), { passive: true });

  const startEdit = (initial?: string, via: 'cell' | 'bar' = 'cell') => {
    if (editing) return;
    if (versionsOpen() || shut() || state.moving) return;
    const p = grid.active;
    grid.select(p);
    if (group && !mayProtect && isLocked(tab(), p.row, p.col)) {
      setStatus(protectedText());
      if (via === 'bar') grid.container.focus({ preventScroll: true });
      return;
    }
    const original = rawAt(p);
    editing = { row: p.row, col: p.col, tab: active, original, typed: initial !== undefined };
    const value = initial ?? original;
    cellEditor.value = value;
    formulaInput.value = value;
    cellEditor.hidden = false;
    page.classList.add('is-editing-cell');
    requestAnimationFrame(positionEditor);
    positionEditor();
    if (via === 'cell') {
      cellEditor.focus({ preventScroll: true });
      cellEditor.setSelectionRange(value.length, value.length);
    }
    refPick = undefined;
    updateSuggest();
  };
  const finishEdit = (commit: boolean, move?: [number, number]) => {
    if (!editing) return;
    const e = editing;
    const value = cellEditor.value;
    editing = undefined;
    refPick = undefined;
    cellEditor.hidden = true;
    page.classList.remove('is-editing-cell');
    hideSuggest();
    // What's typed in a cell with a list is what's in the list, if it's there.
    const list = commit && value !== e.original && value.trim() && !isFormula(value) ? rulesFor(workbook, e.tab, engine).list(e.row, e.col) : undefined;
    const item = list && itemFor(list.items(), value);
    const refused = Boolean(list?.rule.only && !item);
    if (refused) toast(`“${value.trim().slice(0, 60)}” isn’t in the list for ${addr(e.row, e.col)}, so it wasn’t kept.`);
    if (commit && value !== e.original && !refused) {
      if (active !== e.tab) active = e.tab;
      change(() => {
        const existing = workbook.tabs[e.tab].cells[addr(e.row, e.col)];
        setCell(workbook.tabs[e.tab], e.row, e.col, item ? { v: item.v, s: existing?.s } : withDate(tidyInput(asPercent(value, existing)), typedStyle(value, existing?.s), dateOrder()));
      });
    }
    if (move) grid.select(grid.step({ row: e.row, col: e.col }, move[0], move[1]));
    else grid.render();
    showActiveCell();
    grid.container.focus({ preventScroll: true });
  };
  // Its cell is gone, so there's nowhere to put it.
  const dropEdit = () => {
    editing = undefined;
    refPick = undefined;
    cellEditor.hidden = true;
    page.classList.remove('is-editing-cell');
    hideSuggest();
    grid.container.focus({ preventScroll: true });
  };
  // Typing €5 where amounts are in pounds makes it one in euros.
  const typedStyle = (value: string, style: CellStyle | undefined): CellStyle | undefined => {
    if (style?.fmt !== 'currency' || !/\p{Sc}/u.test(value)) return style;
    const { hint } = isFormula(value) ? { hint: undefined } : parseLiteral(value);
    if (hint?.fmt !== 'currency') return style;
    const { cur: _cur, ...rest } = style;
    return hint.cur ? { ...rest, cur: hint.cur } : rest;
  };
  // 5 in a cell of percents is 5%. One that already holds 0.05 is written that way.
  const asPercent = (value: string, cell: Cell | undefined) => (cell?.s?.fmt === 'percent' && (!cell.v || cell.v.trim().endsWith('%')) && /^\s*[-+]?[\d,]*\.?\d+\s*$/.test(value) ? `${value.trim()}%` : value);
  // A formula missing closing parentheses gets them, as other spreadsheets do.
  const tidyInput = (value: string) => {
    if (!isFormula(value)) return value;
    let depth = 0;
    let quoted = false;
    for (const ch of value) {
      if (ch === '"') quoted = !quoted;
      else if (!quoted && ch === '(') depth += 1;
      else if (!quoted && ch === ')') depth -= 1;
    }
    return depth > 0 && !quoted ? value + ')'.repeat(depth) : value;
  };

  const editorFor = () => (document.activeElement === formulaInput ? formulaInput : cellEditor);
  const syncEditors = (from: HTMLTextAreaElement) => {
    const other = from === cellEditor ? formulaInput : cellEditor;
    other.value = from.value;
    positionEditor();
    updateSuggest();
  };
  cellEditor.addEventListener('input', () => { refPick = undefined; syncEditors(cellEditor); });
  formulaInput.addEventListener('focus', () => { if (!editing) startEdit(undefined, 'bar'); });
  formulaInput.addEventListener('input', () => { refPick = undefined; syncEditors(formulaInput); });
  formulaInput.addEventListener('blur', () => {
    // Clicking into the cell editor or a suggestion keeps editing.
    window.setTimeout(() => {
      const focused = document.activeElement;
      if (editing && focused !== cellEditor && focused !== formulaInput && !suggestList.contains(focused)) finishEdit(true);
    });
  });
  cellEditor.addEventListener('blur', () => {
    window.setTimeout(() => {
      const focused = document.activeElement;
      if (editing && focused !== cellEditor && focused !== formulaInput && !suggestList.contains(focused) && !grid.container.contains(focused)) finishEdit(true);
    });
  });

  const editorKeydown = (event: KeyboardEvent) => {
    const input = event.currentTarget as HTMLTextAreaElement;
    // Keys that belong to a word still being put together, in Japanese for one.
    // Safari says so only with the old key code.
    if (!editing || event.isComposing || event.keyCode === 229) return;
    if (!suggestList.hidden) {
      const items = [...suggestList.querySelectorAll<HTMLElement>('li')];
      const current = items.findIndex((item) => item.getAttribute('aria-selected') === 'true');
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const next = (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items.forEach((item, i) => item.setAttribute('aria-selected', String(i === next)));
        return;
      }
      if ((event.key === 'Tab' || event.key === 'Enter') && current >= 0) {
        event.preventDefault();
        const { item } = items[current].dataset;
        if (item !== undefined) acceptItem(item, event.key === 'Tab' ? [0, 1] : [1, 0]); else acceptSuggestion(items[current].dataset.fn || '');
        return;
      }
      if (event.key === 'Escape') { event.preventDefault(); hideSuggest(); return; }
    }
    if (event.key === 'Enter' && (event.altKey || (event.ctrlKey && !isMac))) {
      event.preventDefault();
      const start = input.selectionStart;
      input.setRangeText('\n', start, input.selectionEnd, 'end');
      syncEditors(input);
      return;
    }
    if (event.key === 'Enter') { event.preventDefault(); finishEdit(true, [event.shiftKey ? -1 : 1, 0]); return; }
    if (event.key === 'Tab' && atBlank()) { event.preventDefault(); goToBlank(event.shiftKey); return; }
    if (event.key === 'Tab') { event.preventDefault(); finishEdit(true, [0, event.shiftKey ? -1 : 1]); return; }
    if (event.key === 'Escape') { event.preventDefault(); finishEdit(false); return; }
    // Typing straight into a cell: arrows finish and move, unless it's a formula.
    const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (input === cellEditor && editing.typed && event.key in arrows && !input.value.startsWith('=') && !event.shiftKey) {
      event.preventDefault();
      finishEdit(true, arrows[event.key]);
    }
  };
  cellEditor.addEventListener('keydown', editorKeydown);
  formulaInput.addEventListener('keydown', editorKeydown);

  // Clicking cells while writing a formula puts their address in it.
  let refPick: { start: number; end: number; anchor: Point } | undefined;
  const canPick = () => {
    if (!editing || editing.tab !== active) return false;
    const input = editorFor();
    const text = input.value;
    if (!text.startsWith('=')) return false;
    const caret = input.selectionStart;
    if (refPick && caret === refPick.end) return true;
    return /[=(,+\-*/^&<>:;]\s*$/.test(text.slice(0, caret));
  };
  const pickReference = (at: Point, phase: 'down' | 'move' | 'up') => {
    if (phase === 'down' && !canPick()) {
      if (editing) finishEdit(true);
      return false;
    }
    if (!editing) return false;
    const input = editorFor();
    if (phase === 'down') {
      const caret = input.selectionStart;
      const start = refPick && caret === refPick.end ? refPick.start : caret;
      refPick = { start, end: caret, anchor: at };
    }
    if (!refPick) return true;
    const a = refPick.anchor;
    const text = a.row === at.row && a.col === at.col ? addr(at.row, at.col)
      : `${addr(Math.min(a.row, at.row), Math.min(a.col, at.col))}:${addr(Math.max(a.row, at.row), Math.max(a.col, at.col))}`;
    input.setRangeText(text, refPick.start, refPick.end, 'end');
    refPick.end = refPick.start + text.length;
    syncEditors(input);
    hideSuggest();
    input.focus({ preventScroll: true });
    return true;
  };

  // --- Function suggestions ---
  const hideSuggest = () => { suggestList.hidden = true; suggestList.replaceChildren(); };
  const suggestToken = () => {
    const input = editorFor();
    if (!input.value.startsWith('=')) return undefined;
    const before = input.value.slice(0, input.selectionStart);
    const m = /(^=|[=(,+\-*/^&<>;\s])([A-Za-z][A-Za-z0-9.]*)$/.exec(before);
    return m ? { word: m[2], start: before.length - m[2].length, end: input.selectionStart } : undefined;
  };
  const updateSuggest = () => {
    const token = editing ? suggestToken() : undefined;
    const word = token?.word.toUpperCase();
    const names = word ? FUNCTION_NAMES.filter((name) => name.startsWith(word) && name !== word).slice(0, 8) : [];
    const list = editing && !token && !editorFor().value.startsWith('=') && editorFor().value.trim() ? rulesFor(workbook, editing.tab, engine).list(editing.row, editing.col) : undefined;
    const wanted = list ? editorFor().value.trim().toLowerCase() : '';
    const items = list ? list.items().filter(({ text }) => text.toLowerCase().includes(wanted) && text.toLowerCase() !== wanted).slice(0, 8) : [];
    if (!names.length && !items.length) { hideSuggest(); return; }
    // From the list of the cell. Picked at once only if nothing else may be typed.
    if (items.length) suggestList.replaceChildren(...items.map(({ text }, i) => {
      const row = document.createElement('li');
      row.dataset.item = text;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(i === 0 && Boolean(list!.rule.only)));
      row.append(Object.assign(document.createElement('strong'), { textContent: text }));
      row.addEventListener('mousedown', (event) => { event.preventDefault(); acceptItem(text, [1, 0]); });
      return row;
    })); else suggestList.replaceChildren(...names.map((name, i) => {
      const item = document.createElement('li');
      item.dataset.fn = name;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(i === 0));
      const help = FUNCTION_HELP[name];
      item.innerHTML = '<strong></strong><span></span>';
      item.querySelector('strong')!.textContent = help?.[0] || `${name}()`;
      item.querySelector('span')!.textContent = help?.[1] || '';
      item.addEventListener('mousedown', (event) => { event.preventDefault(); acceptSuggestion(name); });
      return item;
    }));
    suggestList.hidden = false;
    const input = editorFor();
    const rect = input.getBoundingClientRect();
    const box = workspace.getBoundingClientRect();
    suggestList.style.left = `${Math.max(4, rect.left - box.left)}px`;
    suggestList.style.top = `${rect.bottom - box.top + 2}px`;
  };
  const acceptItem = (text: string, move: [number, number]) => { cellEditor.value = formulaInput.value = text; finishEdit(true, move); };
  const acceptSuggestion = (name: string) => {
    const token = suggestToken();
    if (!token || !name) return;
    const input = editorFor();
    input.setRangeText(`${name}(`, token.start, token.end, 'end');
    syncEditors(input);
    hideSuggest();
    input.focus();
  };

  // --- Filling in the blanks of a template ---
  // While it's on, Tab in a blank goes to the next one, on any sheet. In any
  // other cell Tab moves right, as always.
  type CellAt = { tab: number; row: number; col: number };
  const filling: { on: boolean; at?: CellAt } = { on: false };
  const order = (a: CellAt, b: CellAt) => a.tab - b.tab || a.row - b.row || a.col - b.col;
  const blankCells = () => workbook.tabs.flatMap((t, index) => Object.entries(t.cells).flatMap(([key, { v }]) => {
    const [blank] = isFormula(v) ? [] : findBlanks(v);
    const at = blank && parseAddr(key);
    return at && !engine.hidden(index).has(at.row) ? [{ tab: index, ...at, ...blank, whole: blank.to - blank.from === v.trim().length }] : [];
  }).sort(order));
  const activeAt = (): CellAt => ({ tab: active, row: grid.active.row, col: grid.active.col });
  const atBlank = () => filling.on && ((filling.at && !order(filling.at, activeAt())) || (!isFormula(rawAt(grid.active)) && findBlanks(rawAt(grid.active)).length > 0));
  const leaveBlank = () => { if (filling.at && order(filling.at, activeAt())) filling.at = undefined; };
  const stopFill = () => { filling.on = false; filling.at = undefined; forgetFill(); showFill(); };
  const goToBlank = (back = false, from?: CellAt) => {
    if (editing) finishEdit(true);
    const here = from ?? activeAt();
    const cell = nextBlank(blankCells(), (one) => order(one, here), back);
    if (!cell) { stopFill(); return; }
    filling.on = true;
    switchTab(cell.tab);
    grid.select({ row: cell.row, col: cell.col });
    filling.at = activeAt();
    grid.container.focus({ preventScroll: true });
    // Typing replaces a whole cell, so when the blank is only part of it, that
    // part is selected instead.
    if (!cell.whole) {
      startEdit();
      cellEditor.setSelectionRange(cell.from, cell.to);
    }
    showFill();
  };
  const fillBar = createFillBar(page, { hint: 'Tab for the next, Esc to stop', next: () => goToBlank(), stop: () => { stopFill(); grid.container.focus({ preventScroll: true }); } });
  function showFill() {
    const left = filling.on ? blankCells().length : 0;
    if (filling.on && !left) { filling.on = false; forgetFill(); }
    fillBar.show(left);
  }

  // --- Keyboard on the grid ---
  grid.container.addEventListener('keydown', (event) => {
    if (event.target !== grid.container) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key;
    if (key === 'Escape' && !findBar.hidden) { closeFind(); return; }
    if (key === 'Escape' && filling.on) { stopFill(); return; }
    if (key === 'ArrowDown' && event.altKey && !mod && (filterHere() || pickHere(grid.active))) { event.preventDefault(); return; }
    if (key === 'Tab' && atBlank()) { event.preventDefault(); goToBlank(event.shiftKey); return; }
    if (grid.handleNavKey(event)) { event.preventDefault(); return; }
    if (key === 'Enter' || key === 'F2') { event.preventDefault(); startEdit(); return; }
    if (key === 'Tab') { event.preventDefault(); grid.select(grid.step(grid.active, 0, event.shiftKey ? -1 : 1)); return; }
    if (key === 'Delete' || key === 'Backspace') { event.preventDefault(); run('clear'); return; }
    if (key === ' ' && event.shiftKey && !mod) { event.preventDefault(); selectRows(); return; }
    if (key === ' ' && event.ctrlKey) { event.preventDefault(); selectCols(); return; }
    if (mod && event.altKey && event.shiftKey && event.code === 'KeyM') { event.preventDefault(); run('toggleMerge'); return; }
    if (mod && !event.altKey) {
      const k = key.toLowerCase();
      const id = k === 'z' ? (event.shiftKey ? 'redo' : 'undo') : k === 'y' ? 'redo'
        : k === 'b' ? 'bold' : k === 'i' ? 'italic' : k === 'u' ? 'underline'
          : k === 'x' && event.shiftKey ? 'strike' : k === 'l' && event.shiftKey ? 'filter' : k === 'd' ? 'fillDown' : k === 'r' ? 'fillRight'
            : k === 'a' ? 'selectAll' : k === '\\' ? 'clearFormat' : k === '`' ? 'showFormulas'
              : k === ';' ? 'insertDate'
                : event.shiftKey && (event.code === 'Digit7') ? 'borderOuter' : event.shiftKey && (event.code === 'Digit6') ? 'borderNone'
                : event.shiftKey && (event.code === 'Digit1') ? 'fmtNumber'
                  : event.shiftKey && (event.code === 'Digit3') ? 'fmtDate'
                    : event.shiftKey && (event.code === 'Digit4') ? 'fmtCurrency'
                      : event.shiftKey && (event.code === 'Digit5') ? 'fmtPercent'
                        : undefined;
      if (id) { event.preventDefault(); run(id); }
      return;
    }
    // AltGr is Ctrl and Alt together on Windows, and Option writes letters on a Mac.
    const writes = event.getModifierState('AltGraph') || (!mod && (!event.altKey || isMac));
    if (writes && key.length === 1 && key !== '\u00a0') {
      event.preventDefault();
      startEdit(key);
    } else if (writes && key === 'Dead') {
      // An accent, waiting for its letter: both go in the cell.
      startEdit('');
    }
  });
  // Typing into a cell on a phone: the on-screen keyboard sends input, not keys.
  grid.container.addEventListener('beforeinput', (event) => {
    if (editing || event.target !== grid.container) return;
    const data = (event as InputEvent).data;
    // What's still being put together arrives in the cell by itself.
    if (data) { event.preventDefault(); startEdit((event as InputEvent).isComposing ? '' : data); }
  });

  const selectRows = () => {
    const r = grid.range();
    grid.select({ row: r.r1, col: 0 }, { row: r.r2, col: grid.colCount - 1 });
  };
  const selectCols = () => {
    const r = grid.range();
    grid.select({ row: 0, col: r.c1 }, { row: Math.max(grid.rowCount - 1, usedExtent(tab()).rows), col: r.c2 });
  };

  // The name box: type a cell or range to go there.
  nameBox.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { grid.container.focus(); showActiveCell(); return; }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const text = nameBox.value.trim().toUpperCase();
    const [a, b] = text.split(':');
    const p1 = parseAddr(a || '');
    const p2 = b ? parseAddr(b) : p1;
    if (!p1 || !p2) { setStatus(`“${nameBox.value}” isn't a cell like B4 or a range like A1:C10.`); return; }
    grid.container.focus();
    grid.select(p1, p2);
  });
  nameBox.addEventListener('focus', () => nameBox.select());

  // --- Clipboard ---
  // `tab`: its id. `values`: what the cells came to. `size`: how many rows and
  // columns were selected, which can be more than have anything in them.
  let clip: (Clip & { cut: boolean; text: string; tab: string; values: Clip['cells']; size: { rows: number; cols: number } }) | undefined;
  // Cells that were cut go along with inserted, deleted and sorted rows. Once
  // they've come apart they can't be moved any more, only copied.
  function carryCut(ops: Op[]) {
    if (!clip?.cut) return;
    const carried = carryCells(ops, clip.tab, clip.from, clip.cells);
    clip = carried ? { ...clip, ...carried } : { ...clip, cut: false };
  }
  // Whether they're still what was cut: someone may have typed there since. A
  // formula counts as the same one, as it changes along with other cells.
  const stillThere = ({ tab: id, from, cells }: NonNullable<typeof clip>) => {
    const on = workbook.tabs[placeOf(id)];
    return Boolean(on) && cells.every((row, i) => row.every((cell, j) => {
      const [was, is] = [cell?.v ?? '', on.cells[addr(from.row + i, from.col + j)]?.v ?? ''];
      return was === is || (isFormula(was) && isFormula(is));
    }));
  };
  const clipText = (range: Range) => {
    const { r1, r2, c1, c2 } = normalize(range);
    const rows: string[][] = [];
    for (const r of seenIn({ r1, r2, c1, c2 })) {
      const row: string[] = [];
      for (let c = c1; c <= c2; c += 1) {
        const cell = tab().cells[addr(r, c)];
        row.push(cell ? displayOf(engine.result(active, r, c), cell.s).text : '');
      }
      rows.push(row);
    }
    return rows;
  };
  const tsv = (rows: string[][]) => rows.map((row) => row.map((v) => (/[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join('\t')).join('\n');
  const htmlTable = (rows: string[][]) => `<table>${rows.map((row) => `<tr>${row.map((v) => `<td>${v.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</td>`).join('')}</tr>`).join('')}</table>`;
  // Selected from their headings, which goes down past the last row in use.
  const wholeColumns = (r: Range) => r.r1 === 0 && r.r2 >= Math.max(99, usedExtent(tab()).rows);
  const wholeRows = (r: Range) => r.c1 === 0 && r.c2 >= Math.max(25, usedExtent(tab()).cols);
  const copySelection = (cut: boolean) => {
    const range = grid.range();
    const usedRows = usedExtent(tab());
    const bounded = { ...range, r2: Math.min(range.r2, Math.max(range.r1, usedRows.rows)), c2: Math.min(range.c2, Math.max(range.c1, usedRows.cols)) };
    const rows = clipText(bounded);
    const copied = copyClip(tab(), bounded, hiddenRows());
    if (cut && copied.rows) { cut = false; setStatus('Copied the rows that show. Rows a filter hides can\u2019t be cut along with them, so nothing is moved.'); }
    const values = copied.cells.map((row, i) => row.map((cell, j) => cell && valueOf(engine.result(active, copied.rows?.[i] ?? bounded.r1 + i, bounded.c1 + j), cell)));
    clip = { ...copied, cut, text: tsv(rows), tab: tab().id, values, size: { rows: wholeColumns(range) ? MAX_ROWS : range.r2 - range.r1 + 1, cols: wholeRows(range) ? MAX_COLS : range.c2 - range.c1 + 1 } };
    return { text: clip.text, html: htmlTable(rows) };
  };
  const pasteText = (text: string, valuesOnly: boolean) => {
    const target = grid.range();
    // The nth row that shows, from the first of these.
    const hidden = hiddenRows();
    const places: number[] = [];
    const to = (n: number) => { while (places.length <= n) { let row = places.length ? places[places.length - 1] + 1 : target.r1; while (hidden.has(row)) row += 1; places.push(row); } return places[n]; };
    // Our own copy: formulas and formatting come along.
    if (clip && text.replace(/\r\n/g, '\n') === clip.text) {
      const source = clip;
      const moves = source.cut && stillThere(source);
      const last = target.r1 + source.cells.length - 1;
      if (moves && [...hidden].some((row) => row >= target.r1 && row <= last)) { setStatus('Rows a filter hides are in the way. Show all the rows, then paste again.'); return; }
      const pasted = change(() => {
        const height = source.cells.length;
        const width = Math.max(1, ...source.cells.map((row) => row.length));
        // One copied cell (or block) over a bigger selection fills it.
        const tall = seenIn(target).length;
        const wide = target.c2 - target.c1 + 1;
        const repeatRows = !source.cut && tall % height === 0 ? tall / height : 1;
        const repeatCols = !source.cut && wide % width === 0 ? wide / width : 1;
        // The looks of what's there, which values alone leave as they are.
        const looks = valuesOnly && moves ? copyClip(tab(), { r1: target.r1, c1: target.c1, r2: target.r1 + height - 1, c2: target.c1 + width - 1 }) : undefined;
        if (moves) {
          const { row, col } = source.from;
          const follow = { r1: row, c1: col, r2: Math.min(MAX_ROWS, row + source.size.rows) - 1, c2: Math.min(MAX_COLS, col + source.size.cols) - 1 };
          moveBlock(workbook, placeOf(source.tab), { r1: row, c1: col, r2: row + height - 1, c2: col + width - 1 }, active, target.r1, target.c1, follow);
          looks?.cells.forEach((cells, i) => cells.forEach((cell, j) => setCell(tab(), target.r1 + i, target.c1 + j, cell)));
        }
        for (let i = 0; i < repeatRows; i += 1) for (let j = 0; j < repeatCols; j += 1) {
          const [row, col] = [target.r1 + i * height, target.c1 + j * width];
          const nth = (n: number) => to(i * height + n);
          if (valuesOnly) pasteValues(tab(), source.values, row, col, nth); else if (!moves) pasteClip(tab(), source, row, col, nth);
        }
        grid.selectRange({ r1: target.r1, c1: target.c1, r2: Math.min(MAX_ROWS - 1, to(Math.max(height * repeatRows, 1) - 1)), c2: target.c1 + Math.max(width * repeatCols, 1) - 1 }, false);
      });
      if (source.cut && pasted) clip = undefined;
      return;
    }
    const rows = parseCsv(text.replace(/\r\n/g, '\n').replace(/\n$/, ''), '\t');
    if (!rows.length) return;
    const dated = datesInRows(rows, dateOrder());
    change(() => {
      const fillAll = rows.length === 1 && rows[0].length === 1;
      if (fillAll) {
        for (const r of seenIn(target)) for (let c = target.c1; c <= target.c2; c += 1) {
          setCell(tab(), r, c, dated(0, 0, tab().cells[addr(r, c)]?.s));
        }
        return;
      }
      rows.forEach((row, i) => row.forEach((_value, j) => {
        const r = to(i);
        const c = target.c1 + j;
        if (r < MAX_ROWS && c < MAX_COLS) setCell(tab(), r, c, dated(i, j, tab().cells[addr(r, c)]?.s));
      }));
      grid.selectRange({ r1: target.r1, c1: target.c1, r2: Math.min(MAX_ROWS - 1, to(rows.length - 1)), c2: target.c1 + Math.max(...rows.map((row) => row.length)) - 1 }, false);
    });
  };
  const gridHasFocus = () => document.activeElement === grid.container;
  let pasteValuesNext = false;
  onPage(document, 'copy', (event) => {
    if (!gridHasFocus() || editing) return;
    const { text, html } = copySelection(false);
    event.clipboardData?.setData('text/plain', text);
    event.clipboardData?.setData('text/html', html);
    event.preventDefault();
  });
  onPage(document, 'cut', (event) => {
    if (!gridHasFocus() || editing) return;
    const { text, html } = copySelection(true);
    event.clipboardData?.setData('text/plain', text);
    event.clipboardData?.setData('text/html', html);
    event.preventDefault();
  });
  onPage(document, 'paste', (event) => {
    if (!gridHasFocus() || editing) return;
    event.preventDefault();
    pasteText(event.clipboardData?.getData('text/plain') || '', pasteValuesNext);
    pasteValuesNext = false;
  });
  // Mod+Shift+V: let the browser fire a paste, and take values only.
  onPage(document, 'keydown', (event) => {
    if (gridHasFocus() && (event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'v') pasteValuesNext = true;
  }, true);

  // --- Formatting ---
  const applyStyle = (update: (style: CellStyle) => CellStyle) => change(() => setStyle(tab(), grid.range(), update, hiddenRows()));
  const drawBorders = (place: BorderPlace, line: string) => {
    if (editing) finishEdit(true);
    const r = grid.range();
    const used = usedExtent(tab());
    // Down a whole column, to the last row with anything in it.
    change(() => setBorders(tab(), { ...r, r2: wholeColumns(r) ? Math.max(r.r1, used.rows) : r.r2, c2: wholeRows(r) ? Math.max(r.c1, used.cols) : r.c2 }, place, line, hiddenRows()));
  };
  const toggle = (key: 'b' | 'i' | 'u' | 's') => {
    const on = !styleAt(grid.active)?.[key];
    applyStyle((s) => ({ ...s, [key]: on }));
  };
  const setFormat = (fmt: NumberFormat, cur?: string, date?: DateLook) => applyStyle((s) => ({ ...s, fmt: fmt === 'auto' ? undefined : fmt, dp: undefined, cur, date: date ?? (fmt === 'datetime' ? s.date : undefined) }));
  // Goes in every cell selected, before what's written there.
  const pickIcon = () => {
    const now = cellIcon(styleAt(grid.active));
    openIconPicker({
      at: () => (grid.container.querySelector('td.is-active') ?? toolbar.querySelector('[data-action="icon"]')!).getBoundingClientRect(),
      pick: (choice) => applyStyle((s) => ({ ...s, icon: cellIconText(choice) })),
      back: () => grid.container.focus({ preventScroll: true }),
      now: now && { color: isMoji(now) ? undefined : now.color, setColor: (color) => applyStyle((s) => ({ ...s, iconColor: s.icon && color ? color : undefined })), remove: () => applyStyle(withoutIcon) },
    });
  };
  const shiftDecimals = (delta: number) => {
    const p = grid.active;
    const result = engine.result(active, p.row, p.col);
    const style = styleAt(p);
    const current = style?.dp ?? result.hint?.dp ?? (typeof result.value === 'number'
      ? (style?.fmt === 'currency' ? currencyPlaces(style.cur ?? result.hint?.cur) : style?.fmt === 'number' || style?.fmt === 'percent' ? 2 : (numberText(result.value).split('.')[1]?.length ?? 0)) : 0);
    const dp = Math.max(0, Math.min(10, current + delta));
    applyStyle((s) => ({ ...s, dp }));
  };

  // --- Merged cells ---
  const selectionMerged = () => { const r = grid.range(); return grid.merges().some((m) => rectsOverlap(m, r)); };
  const selectionIsOneMerge = () => {
    const r = grid.range();
    return grid.merges().some((m) => m.r1 === r.r1 && m.r2 === r.r2 && m.c1 === r.c1 && m.c2 === r.c2);
  };
  const mergeSelection = async () => {
    if (!mergingOn) return;
    const r = grid.range();
    const blocked = mergeBlocker(tab(), r);
    if (blocked) { setStatus(blocked); return; }
    if (mergeLosesContent(tab(), r)) {
      const ok = await confirmDialog('Merging keeps only the top-left cell\u2019s value and deletes the values in the other cells.', {
        title: 'Merge cells?', confirmLabel: 'Merge', danger: true,
      });
      if (!ok) return;
    }
    // Someone can have added rows above it meanwhile.
    const now = grid.range();
    let merged: Range | undefined;
    if (change(() => { merged = mergeCells(tab(), now); }) && merged) {
      grid.selectRange(merged);
      setStatus(`Merged ${rectAddr(merged)}. Press ${keyLabel('Mod+Z')} to undo.`);
    }
  };
  const unmergeSelection = () => {
    const r = grid.range();
    let count = 0;
    if (change(() => { count = unmergeCells(tab(), r); })) {
      grid.selectRange(r);
      setStatus(count === 1 ? 'Unmerged the cells.' : `Unmerged ${count} groups of cells.`);
    }
  };

  const activeFont = () => styleAt(grid.active)?.font ?? tab().font ?? DEFAULT_FONT;
  const activeSize = () => styleAt(grid.active)?.size ?? tab().size ?? DEFAULT_FONT_SIZE;
  // Selects a size, listing it in its place if the list doesn't have it.
  const showChoice = (select: HTMLSelectElement, value: number) => {
    select.querySelector('[data-extra]')?.remove();
    const text = String(value);
    if (![...select.options].some((o) => o.value === text)) {
      const extra = new Option(text, text);
      extra.dataset.extra = '';
      select.add(extra, [...select.options].find((o) => Number(o.value) > value) ?? null);
    }
    select.value = text;
  };

  const updateToolbar = () => {
    const style = styleAt(grid.active);
    const pressed = (action: string, on: boolean) => toolbar.querySelector(`[data-action="${action}"]`)?.setAttribute('aria-pressed', String(on));
    pressed('bold', Boolean(style?.b));
    pressed('italic', Boolean(style?.i));
    pressed('underline', Boolean(style?.u));
    pressed('strike', Boolean(style?.s));
    pressed('alignLeft', style?.align === 'left');
    pressed('alignCenter', style?.align === 'center');
    pressed('alignRight', style?.align === 'right');
    pressed('wrap', Boolean(style?.wrap));
    pressed('fmtCurrency', style?.fmt === 'currency' && !style.cur);
    pressed('fmtPercent', style?.fmt === 'percent');
    pressed('showFormulas', state.showFormulas);
    pressed('freezeRow', Boolean(tab().frozenRows));
    pressed('filter', Boolean(tab().filter));
    // The merge button shows when merging is on, and otherwise only on a merge, so it can be undone.
    const merged = selectionMerged();
    const mergeButton = toolbar.querySelector<HTMLButtonElement>('[data-action="toggleMerge"]');
    if (mergeButton) mergeButton.hidden = !mergingOn && !merged;
    pressed('toggleMerge', merged);
    formatSelect.value = style?.fmt || 'auto';
    const fontName = $('[data-sheet-font-name]');
    fontName.textContent = activeFont();
    fontName.style.fontFamily = fontStack(activeFont());
    fontButton.setAttribute('aria-label', `Font: ${activeFont()}`);
    showChoice(sizeSelect, activeSize());
    const sizeButton = (action: string) => toolbar.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!;
    sizeButton('sizeDown').disabled = activeSize() <= MIN_FONT_SIZE;
    sizeButton('sizeUp').disabled = activeSize() >= MAX_FONT_SIZE;
    $('[data-sheet-color-bar]').style.background = style?.color || 'var(--ink)';
    $('[data-sheet-fill-bar]').style.background = style?.fill || 'transparent';
    const undoButton = toolbar.querySelector<HTMLButtonElement>('[data-action="undo"]');
    const redoButton = toolbar.querySelector<HTMLButtonElement>('[data-action="redo"]');
    if (undoButton) undoButton.disabled = !canUndo();
    if (redoButton) redoButton.disabled = !canRedo();
  };

  // Sum, average and count of the selection, like other spreadsheets show.
  const updateSummary = () => {
    const r = grid.range();
    const cells = (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1);
    const { filter } = tab();
    const hidden = hiddenRows();
    if (cells < 2) {
      const rect = filter?.cols && parseRange(filter.cells);
      summary.textContent = rect ? `Showing ${(rect.r2 - rect.r1 - hidden.size).toLocaleString()} of ${(rect.r2 - rect.r1).toLocaleString()} rows` : '';
      return;
    }
    const used = usedExtent(tab());
    let sum = 0;
    let count = 0;
    let filled = 0;
    let times = 0;
    for (let row = r.r1; row <= Math.min(r.r2, used.rows); row += 1) {
      if (hidden.has(row)) continue;
      for (let col = r.c1; col <= Math.min(r.c2, used.cols); col += 1) {
        if (!tab().cells[addr(row, col)]) continue;
        const { value: v, hint } = engine.result(active, row, col);
        if (v !== null && v !== '') filled += 1;
        const fmt = tab().cells[addr(row, col)].s?.fmt ?? hint?.fmt;
        // Dates added up are nothing. Hours are hours, if that's all there is.
        if (typeof v === 'number' && fmt !== 'date' && fmt !== 'datetime') { sum += v; count += 1; if (fmt === 'time') times += 1; }
      }
    }
    const n = (x: number) => (times === count ? formatNumber(x, 'time') : Number(x.toPrecision(12)).toLocaleString(undefined, { maximumFractionDigits: 10 }));
    summary.textContent = count ? `Sum: ${n(sum)} · Average: ${n(sum / count)} · Count: ${count}` : filled ? `Count: ${filled}` : '';
  };

  // --- Tabs ---
  const switchTab = (index: number) => {
    if (editing) finishEdit(true);
    closeFilterMenu();
    closeBorderMenu();
    closePickMenu();
    if (index === active || index < 0 || index >= workbook.tabs.length) return;
    active = index;
    grid.resetSize();
    grid.container.scrollTo(0, 0);
    renderTabs();
    grid.select({ row: 0, col: 0 });
    if (findState.query) runFind(false);
  };
  // Tabs go by their id: others can move and delete them while a menu or a
  // question about one is open.
  const placeOf = (id: string) => workbook.tabs.findIndex((t) => t.id === id);
  const renameTabHere = async (id: string) => {
    const name = await promptDialog('Enter a new name for the tab.', workbook.tabs[placeOf(id)]?.name ?? '', { title: 'Rename sheet', confirmLabel: 'Rename' });
    if (!name?.trim() || placeOf(id) < 0) return;
    change(() => { renameTab(workbook, placeOf(id), name); });
  };
  const tabMenu = (x: number, y: number, id: string) => {
    showContextMenu(x, y, [
      { id: 'rename', label: 'Rename' },
      { id: 'duplicate', label: 'Duplicate' },
      { id: 'delete', label: 'Delete' },
      'separator',
      { id: 'left', label: 'Move left' },
      { id: 'right', label: 'Move right' },
      ...(mayProtect ? ['separator' as const, { id: 'protect', label: 'Protect sheet' }] : []),
    ], {
      state: (what) => { const index = placeOf(id); return { checked: what === 'protect' && Boolean(workbook.tabs[index]?.locked), enabled: what === 'delete' ? workbook.tabs.length > 1 : what === 'left' ? index > 0 : what === 'right' ? index < workbook.tabs.length - 1 : true }; },
      run: async (what) => {
        const index = placeOf(id);
        if (index < 0) return;
        // Undo, for one, is a key pressed in the grid.
        grid.container.focus({ preventScroll: true });
        if (what === 'protect') protectTab(id);
        if (what === 'rename') void renameTabHere(id);
        if (what === 'duplicate') { let at = index; if (change(() => { at = duplicateTab(workbook, index); })) switchTab(at); }
        if (what === 'delete') {
          if (!await confirmDialog('Formulas that use it will show #REF!. Undo brings it back.', { title: `Delete the sheet “${workbook.tabs[index].name}”?`, confirmLabel: 'Delete sheet', danger: true })) return;
          grid.container.focus({ preventScroll: true });
          if (placeOf(id) < 0) return;
          const here = tab().id;
          if (change(() => { deleteTab(workbook, placeOf(id)); active = placeOf(here) < 0 ? Math.min(active, workbook.tabs.length - 1) : placeOf(here); })) grid.resetSize();
        }
        if (what === 'left' || what === 'right') {
          const here = tab().id;
          change(() => { moveTab(workbook, index, index + (what === 'left' ? -1 : 1)); active = placeOf(here); });
        }
      },
    });
  };
  // Who else is on a tab. On their own, as a tab replaced while it's being
  // clicked never hears about it.
  const drawDots = () => {
    for (const button of tabsList.querySelectorAll<HTMLElement>('[data-tab]')) {
      const people = others?.on(button.dataset.tab!) ?? [];
      const box = button.querySelector<HTMLElement>('.sheet-tab__people')!;
      box.title = people.length ? `${new Intl.ListFormat('en').format(people.map((p) => p.name))} ${people.length === 1 ? 'is' : 'are'} here` : '';
      box.replaceChildren(...people.map(({ color }) => { const dot = document.createElement('i'); dot.style.background = color; return dot; }));
    }
  };
  let tabsDrawn = '';
  const drawTabs = () => {
    const next = JSON.stringify([tab().id, workbook.tabs.map((t) => [t.id, t.name, t.locked])]);
    if (next === tabsDrawn) drawDots(); else renderTabs();
  };
  const renderTabs = () => {
    tabsDrawn = JSON.stringify([tab().id, workbook.tabs.map((t) => [t.id, t.name, t.locked])]);
    tabsList.replaceChildren(...workbook.tabs.map((t, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sheet-tab';
      button.dataset.tab = t.id;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(i === active));
      button.title = 'Double-click to rename; right-click for more';
      const people = document.createElement('span');
      people.className = 'sheet-tab__people';
      const caret = document.createElement('span');
      caret.className = 'sheet-tab__menu';
      caret.innerHTML = '<i class="fa-solid fa-caret-down" aria-hidden="true"></i>';
      caret.setAttribute('aria-label', `Options for ${t.name}`);
      button.append(t.name);
      if (group && t.locked) {
        const lock = document.createElement('i');
        lock.className = 'fa-solid fa-lock sheet-tab__lock';
        lock.setAttribute('aria-hidden', 'true');
        button.append(lock);
        button.title = `Only ${mayProtect ? 'you' : ownerName} can change this sheet`;
      }
      button.append(people, caret);
      button.addEventListener('click', (event) => {
        if ((event.target as HTMLElement).closest('.sheet-tab__menu')) {
          const rect = button.getBoundingClientRect();
          tabMenu(rect.left, rect.top - 180, t.id);
          return;
        }
        switchTab(placeOf(t.id));
      });
      button.addEventListener('dblclick', () => renameTabHere(t.id));
      button.addEventListener('contextmenu', (event) => { event.preventDefault(); tabMenu(event.clientX, event.clientY - 180, t.id); });
      return button;
    }));
    drawDots();
    tabsList.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  // --- Find and replace ---
  const findBar = $('[data-find-bar]');
  const findInput = $<HTMLInputElement>('[data-find-input]');
  const replaceInput = $<HTMLInputElement>('[data-replace-input]');
  const findCount = $('[data-find-count]');
  const runFind = (jump: boolean) => {
    const was = findState.matches[findState.index];
    findState.query = findInput.value;
    findState.matchCase = $<HTMLInputElement>('[data-find-case]').checked;
    findState.matches = [];
    matchKeys.clear();
    if (findState.query) {
      const q = findState.matchCase ? findState.query : findState.query.toLowerCase();
      const norm = (s: string) => (findState.matchCase ? s : s.toLowerCase());
      for (const [key, cell] of Object.entries(tab().cells)) {
        const p = parseAddr(key)!;
        if (hiddenRows().has(p.row)) continue;
        const shown = displayOf(engine.result(active, p.row, p.col), cell.s).text;
        if (norm(shown).includes(q) || norm(cell.v).includes(q)) { findState.matches.push(p); matchKeys.add(`${p.row}:${p.col}`); }
      }
      findState.matches.sort((a, b) => a.row - b.row || a.col - b.col);
    }
    if (jump) {
      const a = grid.active;
      const next = findState.matches.findIndex((m) => m.row > a.row || (m.row === a.row && m.col >= a.col));
      findState.index = findState.matches.length ? (next < 0 ? 0 : next) : -1;
      if (findState.index >= 0) grid.select(findState.matches[findState.index]);
    } else if (was) {
      const next = findState.matches.findIndex((m) => m.row > was.row || (m.row === was.row && m.col >= was.col));
      findState.index = next < 0 ? findState.matches.length - 1 : next;
    } else findState.index = Math.min(findState.index, findState.matches.length - 1);
    findCount.textContent = findState.query ? (findState.matches.length ? `${findState.index + 1} of ${findState.matches.length}` : 'No results') : '';
    grid.render();
  };
  const stepFind = (delta: number) => {
    if (!findState.matches.length) return;
    findState.index = (findState.index + delta + findState.matches.length) % findState.matches.length;
    grid.select(findState.matches[findState.index]);
    findCount.textContent = `${findState.index + 1} of ${findState.matches.length}`;
  };
  const openFind = () => { findBar.hidden = false; findInput.focus(); findInput.select(); };
  const closeFind = () => {
    findBar.hidden = true;
    findInput.value = '';
    findState.query = '';
    findState.matches = [];
    matchKeys.clear();
    grid.render();
    grid.container.focus();
  };
  // Formulas stay as they are: a 1 in one is as likely to be part of A1.
  const formulaAt = (p: Point) => { const cell = tab().cells[addr(p.row, p.col)]; return Boolean(cell && isFormula(cell.v) && cell.s?.fmt !== 'text'); };
  const replaceIn = (p: Point): boolean => {
    const cell = tab().cells[addr(p.row, p.col)];
    if (!cell || formulaAt(p)) return false;
    const flags = findState.matchCase ? 'g' : 'gi';
    const pattern = new RegExp(findState.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
    const v = cell.v.replace(pattern, () => replaceInput.value);
    if (v === cell.v) return false;
    setCell(tab(), p.row, p.col, { v, s: cell.s });
    return true;
  };
  findInput.addEventListener('input', () => runFind(true));
  findInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); stepFind(event.shiftKey ? -1 : 1); }
    if (event.key === 'Escape') { event.preventDefault(); closeFind(); }
  });
  replaceInput.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); closeFind(); } });
  $('[data-find-next]').addEventListener('click', () => stepFind(1));
  $('[data-find-prev]').addEventListener('click', () => stepFind(-1));
  $('[data-find-close]').addEventListener('click', closeFind);
  $('[data-find-case]').addEventListener('change', () => runFind(true));
  $('[data-replace-one]').addEventListener('click', () => {
    const p = findState.matches[findState.index];
    if (!p) return;
    if (formulaAt(p)) { stepFind(1); setStatus(`${addr(p.row, p.col)} is a formula, which Replace leaves as it is. Edit the cell to change it.`); return; }
    change(() => { replaceIn(p); });
    runFind(false);
    stepFind(0);
  });
  $('[data-replace-all]').addEventListener('click', () => {
    if (!findState.matches.length) return;
    const formulas = findState.matches.some(formulaAt);
    let count = 0;
    if (!change(() => { count = findState.matches.filter(replaceIn).length; }) && count) return;
    setStatus(`Replaced in ${count} cell${count === 1 ? '' : 's'}.${formulas ? ' Formulas stay as they are.' : ''}`);
    runFind(false);
  });

  // --- Folders and tags ---
  const folders = new Map<string, Folder>();
  const tags = new Map<string, Tag>();
  const folderButton = $<HTMLButtonElement>('[data-doc-folder]');
  const tagButton = $<HTMLButtonElement>('[data-doc-tag-button]');
  let organizeLoad: Promise<void> | undefined;
  const loadOrganize = () => {
    organizeLoad ??= Promise.all([personal.listFolders(), personal.listTags()]).then(([folderRecords, tagRecords]) => {
      for (const folder of folderRecords.map(folderFrom)) folders.set(folder.rkey, folder);
      for (const t of tagRecords.map(tagFrom)) tags.set(t.rkey, t);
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
    $('[data-doc-tags]').replaceChildren(...state.tags.flatMap((key) => {
      const t = tags.get(key);
      return t ? [tagChip(t, { onRemove: () => setTags(state.tags.filter((k) => k !== key)) })] : [];
    }));
  };
  // Filing one after the other, so the last one stays.
  let filing: Promise<unknown> = Promise.resolve();
  const fileSheet = () => {
    renderOrganize();
    if (shared) {
      // Only where you keep it: the spreadsheet is the same for everyone.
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
  const setTags = (next: string[]) => { state.tags = next; fileSheet(); };
  const openFolderPicker = async () => {
    try { await loadOrganize(); } catch (error) { setStatus(`Folders couldn't load: ${errorMessage(error)}`); return; }
    showFolderPicker(folderButton, {
      folders,
      current: state.folder && folders.has(state.folder) ? state.folder : undefined,
      onPick: (folder) => { state.folder = folder; fileSheet(); },
      onCreate: async (name) => { const folder = await createFolder(personal, name); folders.set(folder.rkey, folder); return folder; },
      onError: (error) => setStatus(errorMessage(error)),
    });
  };
  const openTagPicker = async () => {
    try { await loadOrganize(); } catch (error) { setStatus(`Tags couldn't load: ${errorMessage(error)}`); return; }
    showTagPicker(tagButton, {
      tags: () => [...tags.values()],
      selected: () => new Set(state.tags),
      onToggle: (key, on) => setTags(on ? [...state.tags.filter((k) => k !== key), key] : state.tags.filter((k) => k !== key)),
      onCreate: async (name) => { const t = await createTag(personal, name, nextTagColor([...tags.values()])); tags.set(t.rkey, t); return t; },
      onError: (error) => setStatus(errorMessage(error)),
    });
  };

  // --- Title ---
  const showTitle = () => {
    if (document.activeElement !== titleInput) titleInput.value = state.title;
    document.title = `${state.title || (isTemplate ? 'Untitled template' : 'Untitled spreadsheet')} — ${APP_NAME}`;
  };
  const commitTitle = () => {
    const title = titleInput.value.trim().slice(0, 500);
    if (title === state.title) return;
    if (shut()) { titleInput.value = state.title; return; }
    state.title = title;
    // Together it's part of the spreadsheet, and undone like the rest of it.
    if (side) { change(() => {}); showTitle(); return; }
    showTitle();
    markDirty();
    void sync();
  };
  titleInput.addEventListener('change', commitTitle);
  titleInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); commitTitle(); grid.container.focus(); }
    if (event.key === 'Escape') { titleInput.value = state.title; grid.container.focus(); }
  });

  // --- Saving ---
  const sheetRecord = (now: string) => {
    if (state.template) return editedTemplateRecord('sheet', state.template, { title: state.title, body: contents() }, did, now);
    const record: Record<string, unknown> = {
      createdAt: state.createdAt || now,
      updatedAt: now,
      title: state.title,
      workbook: contents(),
    };
    if (state.folder && !shared) record.folder = state.folder;
    if (state.tags.length && !shared) record.tags = state.tags;
    if (state.form) record.form = state.form;
    return record;
  };
  const backupKey = isTemplate ? templateBackupKey(did, rkey) : `docs:sheet-backup:${did}:${rkey}`;
  // Browsers keep about 5 MB for a site.
  const packedRecord = (record: Record<string, unknown>) => ({ ...record, workbook: packedWorkbook(record.workbook as Record<string, unknown>) });
  const writeBackup = () => {
    if (state.deleted || state.moving) return;
    // What the others have too isn't lost with this browser.
    if (live && !live.unsent) { clearBackup(); return; }
    if (elsewhere?.stale) { elsewhere.setAside(packedRecord(sheetRecord(new Date().toISOString()))); return; }
    try {
      localStorage.setItem(backupKey, JSON.stringify({
        savedAt: Date.now(), base: group ? group.base() : elsewhere!.base(), page: elsewhere?.page, record: packedRecord(sheetRecord(new Date().toISOString())),
        ...(live ? { bases: live.stamps(), epoch: live.info?.epoch, seq: live.seq } : {}),
      }));
    } catch { /* full or unavailable */ }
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
  // Yours alone, but maybe open twice (elsewhere.ts).
  const elsewhere = group ? undefined : watchElsewhere({
    noun: isTemplate ? 'template' : 'spreadsheet', key: backupKey, home: SHEETS_PATH, unsaved, setStatus,
    read: () => (isTemplate ? store.getTemplate('sheet', rkey) : store.getSheet(rkey)),
    outside: isTemplate ? {} : {
      folder: { mine: () => state.folder, take: (folder) => { state.folder = docFolder({ folder }); renderOrganize(); } },
      tags: { mine: () => (state.tags.length ? state.tags : undefined), take: (tags) => { state.tags = docTags({ tags }); renderOrganize(); } },
      // Unlinked, on the form's own page.
      form: { mine: () => state.form, take: (form) => { state.form = typeof form === 'string' && form ? form : undefined; } },
    },
    record: () => packedRecord(sheetRecord(new Date().toISOString())),
    saveCopy: async (record) => {
      if (isTemplate) return saveTemplateCopy(store, 'sheet', record);
      return saveAsOwnCopy(record);
    },
    // Saving over them would lose them.
    why: () => (state.form ? 'It was changed somewhere else, most likely by new form responses. Saving from here would remove them.' : undefined),
    leaving: () => { state.savedVersion = state.version; clearBackup(); },
    live,
  });
  // Whether it was too large to be stored as it is, as of the last save.
  let large = false;
  let backupTimer: number | undefined;
  function queueBackup() {
    if (backupTimer) window.clearTimeout(backupTimer);
    backupTimer = life.later(() => { if (live || unsaved()) writeBackup(); }, large ? LARGE_BACKUP_MS : BACKUP_MS);
  }

  let inFlight: Promise<void> | undefined;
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
    const runSave = saveOnce(manual).finally(() => { inFlight = undefined; });
    inFlight = runSave;
    return runSave;
  };
  const timeNow = () => new Date().toLocaleTimeString(undefined, { timeStyle: 'short' });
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
  (group ? group.saveWith : own?.live?.hold)?.(async () => {
    if (state.deleted || live?.ended) return;
    // Someone else saves, or takes over saving, so the others having it is enough.
    if (live && !(live.leading && live.unsaved)) { await live.settle(); return; }
    if (unsaved()) await sync(true);
  });
  // Its folder and tags aren't among the changes that make it unsaved, so this
  // saves whatever else is going on.
  const saveFiled = async () => {
    while (inFlight) await inFlight.catch(() => {});
    if (live?.leading) await sync();
  };
  // Something that writes to the spreadsheet itself, with this page's saves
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
      await share.publish(contents(), new Date().toISOString());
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
      let record: Record<string, unknown> = {};
      const build = () => {
        try {
          // Once for both copies, if it's shared.
          record = storedSheetRecord(sheetRecord(now));
          large = isPacked(record.workbook);
        } catch (error) {
          if (!(error instanceof SheetTooLarge)) throw error;
          large = true;
          room = 0;
          throw new Error(`${error.message} Your changes are kept in this browser for now.`);
        }
        return record;
      };
      const write = (next: Record<string, unknown>) => (isTemplate ? store.putTemplate('sheet', rkey, next) : store.putSheet(rkey, next));
      if (elsewhere) await elsewhere.save(build, write); else await write(build());
      state.exists = true;
      state.savedVersion = versionAtStart;
      // Changes made while saving now sit on top of what was just saved.
      if (!unsaved()) clearBackup(); else writeBackup();
      const time = timeNow();
      // A template's public copy only changes when its owner updates it.
      if (isTemplate) { setStatus(`Saved at ${time}`); return; }
      if (!share.known) await share.load();
      if (share.shared) {
        try {
          await share.publish(record.workbook as Record<string, unknown>, now);
          setStatus(`Saved at ${time} · shared copy updated`);
        } catch (error) {
          setStatus(`Saved at ${time}, but the shared copy couldn't be updated: ${errorMessage(error)}`);
        }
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
      setStatus(errorMessage(error) || 'The spreadsheet could not be saved.');
      // Opened again, it goes on from the newer copy, and offers what this one had.
      if (live && error instanceof ChangedError) live.stop();
      if (manual) throw error;
    } finally {
      state.syncing = false;
    }
  };

  // A version of it under a name of its own, not linked to any form. From a
  // group, the copy is your own.
  const saveAsOwnCopy = async (record: Record<string, unknown>) => {
    const now = new Date().toISOString();
    const { form: _form, workbook: body, ...rest } = record;
    const copy = { ...rest, workbook: withoutLocks(workbookFrom(body)), createdAt: now, updatedAt: now, title: `Copy of ${sheetTitleOf(record) || state.title || 'Untitled spreadsheet'}` };
    let key = createTid();
    if (group) key = await group.saveMine(copy); else await store.putSheet(key, copy);
    return sheetPath(key);
  };
  const openCopy = (record: Record<string, unknown>) => saveAsOwnCopy(record)
    .then((path) => life.go(path, true), (error) => setStatus(`Could not make a copy: ${errorMessage(error)}`));
  const makeCopy = async () => {
    try {
      if (!elsewhere?.stale && (!state.exists || unsaved())) await sync(true);
      setStatus('Making a copy…');
      if (group) { life.go(await saveAsOwnCopy(sheetRecord(new Date().toISOString())), true); return; }
      const copyKey = createTid();
      const now = new Date().toISOString();
      // A copy isn't linked to the form.
      const { form: _form, ...copy } = sheetRecord(now);
      await store.putSheet(copyKey, { ...copy, createdAt: now, title: `Copy of ${state.title || 'Untitled spreadsheet'}` });
      life.go(sheetPath(copyKey));
    } catch (error) {
      setStatus(`Could not make a copy: ${errorMessage(error)}`);
    }
  };

  // Saves this spreadsheet, then a private template with its cells, without
  // the answers of a form it collects. The spreadsheet stays as it is.
  const saveSheetAsTemplate = () => {
    commitTitle();
    return saveAsTemplate(store, 'sheet', {
      title: state.title,
      note: state.form || hasResponses(workbook) ? 'The answers from your form are left out: only their column headings are kept.' : '',
      choices: {
        legend: 'What to keep',
        options: [
          { value: 'all', label: 'Keep everything' },
          { value: 'labels', label: 'Clear the numbers', hint: 'Numbers and dates you typed are removed. Labels, formulas and formatting stay.' },
        ],
      },
      save: async () => { if (!state.exists || unsaved()) await sync(true); },
      body: async (choice) => {
        // If the form can't be read this stops, so answers are never copied
        // by mistake.
        const form = state.form ? await store.getForm(state.form) : undefined;
        const link = sheetLinkFrom(form?.sheet);
        const linkedTab = link?.rkey === rkey ? link.tab : undefined;
        if (state.form && !linkedTab && !hasResponses(workbook)) {
          throw new Error('This spreadsheet collects answers from a form, but the form is gone, so AT Sheets can\'t tell which cells are answers. Make a copy, delete the answers from it, and save the copy as a template.');
        }
        const contents = withoutResponses(workbook, linkedTab);
        return (choice === 'labels' ? withoutNumbers(contents) : contents) as unknown as Record<string, unknown>;
      },
      setStatus,
      saved: () => 'All changes saved',
    }).then(() => grid.container.focus({ preventScroll: true }));
  };

  // Done, when editing a template: saves it and goes back to its page.
  const leaveTemplate = async () => {
    commitTitle();
    try {
      if (state.version !== state.savedVersion) await sync(true);
      life.go(templatePath('sheet', rkey));
    } catch { /* the status line says why it couldn't be saved */ }
  };

  const removeTemplate = async () => {
    try {
      const deleted = await deleteTemplate(store, 'sheet', rkey, state.title || 'Untitled template', async () => {
        // Nothing may save it back. Undo brings back what wasn't saved yet too.
        if (state.version !== state.savedVersion) writeBackup();
        state.deleted = true;
        if (backupTimer) window.clearTimeout(backupTimer);
        setStatus('Deleting…');
        await inFlight?.catch(() => {});
      });
      if (!deleted) return;
      state.savedVersion = state.version;
      leaveDeleted(SHEETS_PATH, life);
    } catch (error) {
      state.deleted = false;
      setStatus(errorMessage(error));
    }
  };

  const deleteSheet = async () => {
    if (isTemplate) { await removeTemplate(); return; }
    if (!await confirmDialog(shared ? 'This deletes the spreadsheet and its version history for everyone it\'s shared with. This cannot be undone.' : group ? 'This deletes the spreadsheet for everyone in the group. This cannot be undone.' : 'This deletes the spreadsheet and its version history. This cannot be undone.', { title: 'Delete this spreadsheet?', confirmLabel: 'Delete', danger: true })) return;
    state.deleted = true;
    if (backupTimer) window.clearTimeout(backupTimer);
    setStatus('Deleting…');
    try {
      await inFlight?.catch(() => {});
      if (shared) {
        await share.stop();
        live?.leave();
        await shared.remove();
      } else {
        if (state.exists || live) await store.deleteSheet(rkey);
        live?.deleted();
      }
      clearBackup();
      state.savedVersion = state.version;
      life.go(group?.back ?? SHEETS_PATH, true);
    } catch (error) {
      // It has left the others by then, so it's opened again.
      if (shared) { await alertDialog(errorMessage(error), { title: 'The spreadsheet couldn\'t be deleted' }); life.reload(); return; }
      state.deleted = false;
      setStatus(errorMessage(error));
    }
  };

  // --- Import and download ---
  const isBlankWorkbook = () => workbook.tabs.length === 1 && !Object.keys(workbook.tabs[0].cells).length && !workbook.tabs[0].charts;
  const importInto = async (file: File) => {
    setStatus(`Importing ${file.name}…`);
    const { tabs: imported, truncated } = await tabsFromFile(file);
    const replace = isBlankWorkbook();
    // Said now rather than when it's saved, with the file still at hand.
    try {
      storedWorkbook({ tabs: replace ? imported : [...workbook.tabs, ...imported] });
    } catch (error) {
      if (!(error instanceof SheetTooLarge)) throw error;
      throw new Error(`${replace ? 'it\u2019s' : 'with it, this spreadsheet would be'} too large to save (${error.sizes}). Split it into smaller files.`);
    }
    const name = file.name.replace(/\.[^.]+$/, '');
    const added = change(() => {
      if (replace) workbook.tabs = [];
      if (!state.title) state.title = name;
      addTabs(workbook, imported);
      active = replace ? 0 : workbook.tabs.length - imported.length;
    });
    if (!added) return;
    showTitle();
    grid.resetSize();
    grid.select({ row: 0, col: 0 });
    setStatus(`Imported ${file.name}${truncated ? ` (only the first ${MAX_ROWS.toLocaleString()} rows and ${MAX_COLS} columns)` : ''}. Press ${keyLabel('Mod+Z')} to undo.`);
  };
  const importInput = $<HTMLInputElement>('[data-sheet-import-file]');
  importInput.addEventListener('change', () => {
    const file = importInput.files?.[0];
    importInput.value = '';
    if (file) importInto(file).catch((error) => setStatus(`Could not import ${file.name}: ${errorMessage(error)}`));
  });
  const downloadXlsx = async () => {
    setStatus('Preparing the Excel file…');
    try {
      const { workbookToXlsx } = await import('./xlsx.ts');
      const bytes = workbookToXlsx(workbook, state.title || 'Untitled spreadsheet');
      downloadBlob(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), safeFileName(state.title, 'xlsx'));
      setStatus('Downloaded as Excel.');
    } catch (error) {
      setStatus(`Could not make the Excel file: ${errorMessage(error)}`);
    }
  };
  const downloadCsv = () => {
    const csv = toCsv(tabDisplayRows(workbook, active, engine));
    const name = workbook.tabs.length > 1 ? `${state.title || 'Untitled spreadsheet'} - ${tab().name}` : state.title;
    downloadBlob(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }), safeFileName(name, 'csv'));
  };

  mountPrinting(() => { if (editing) finishEdit(true); return loaded && !versionsOpen() ? { title: state.title || 'Untitled spreadsheet', workbook, tab: active, engine } : undefined; }, setStatus);

  // --- Dialogs ---
  page.querySelectorAll<HTMLButtonElement>('[data-dialog-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog')?.close()));
  page.querySelectorAll<HTMLDialogElement>('dialog').forEach((dialog) => {
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { if (!editing) grid.container.focus({ preventScroll: true }); });
  });
  const shortcutList = $('[data-shortcut-list]');
  for (const [label, keys] of mergingOn ? [...SHORTCUTS, ['Merge or unmerge cells', 'Mod+Alt+Shift+M'] as [string, string]] : SHORTCUTS) {
    const row = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    keys.split(' / ').forEach((combo, i) => {
      if (i) dd.append(' / ');
      const kbd = document.createElement('kbd');
      kbd.textContent = combo.length === 1 ? combo : keyLabel(combo);
      dd.append(kbd);
    });
    row.append(dt, dd);
    shortcutList.append(row);
  }
  const functionsDialog = $<HTMLDialogElement>('[data-functions-dialog]');
  const functionsSearch = $<HTMLInputElement>('[data-functions-search]');
  const functionsList = $('[data-functions-list]');
  const renderFunctions = () => {
    const q = functionsSearch.value.trim().toUpperCase();
    functionsList.replaceChildren(...FUNCTION_NAMES.filter((name) => !q || name.includes(q) || (FUNCTION_HELP[name]?.[1] || '').toUpperCase().includes(q)).map((name) => {
      const item = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = '<code></code><span></span>';
      b.querySelector('code')!.textContent = FUNCTION_HELP[name]?.[0] || `${name}()`;
      b.querySelector('span')!.textContent = FUNCTION_HELP[name]?.[1] || '';
      b.addEventListener('click', () => { functionsDialog.close(); insertFunction(name); });
      item.append(b);
      return item;
    }));
  };
  functionsSearch.addEventListener('input', renderFunctions);
  functionsSearch.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); functionsList.querySelector('button')?.click(); }
  });
  // Starts a formula with this function in the active cell, over the
  // selection when there's a range selected (or the numbers above).
  const insertFunction = (name: string) => {
    const r = grid.range();
    let target = grid.active;
    let arg = '';
    if (r.r1 !== r.r2 || r.c1 !== r.c2) {
      arg = `${addr(r.r1, r.c1)}:${addr(r.r2, r.c2)}`;
      target = r.r1 === r.r2 ? { row: r.r1, col: Math.min(MAX_COLS - 1, r.c2 + 1) } : { row: Math.min(MAX_ROWS - 1, r.r2 + 1), col: r.c1 };
    } else if (['SUM', 'AVERAGE', 'COUNT', 'MAX', 'MIN'].includes(name)) {
      // The run of numbers just above, as AutoSum does.
      let top = target.row - 1;
      while (top >= 0 && typeof engine.value(active, top, target.col) === 'number') top -= 1;
      if (top < target.row - 1) arg = `${addr(top + 1, target.col)}:${addr(target.row - 1, target.col)}`;
    }
    grid.select(target);
    startEdit(`=${name}(${arg}`);
    if (!arg) return;
    cellEditor.value = `=${name}(${arg})`;
    syncEditors(cellEditor);
    cellEditor.setSelectionRange(cellEditor.value.length - 1, cellEditor.value.length - 1);
  };

  const pickColor = (input: HTMLInputElement) => { input.click(); };
  colorInput.addEventListener('input', () => applyStyle((s) => ({ ...s, color: colorInput.value })));
  fillInput.addEventListener('input', () => applyStyle((s) => ({ ...s, fill: fillInput.value })));
  formatSelect.addEventListener('change', () => { setFormat(formatSelect.value as NumberFormat); grid.container.focus(); });
  // Choosing the tab's default takes the cell's own setting away.
  const setFont = (name: string) => {
    if (!loaded) return;
    if (editing) finishEdit(true);
    const font = name === (tab().font ?? DEFAULT_FONT) ? undefined : name;
    applyStyle((s) => ({ ...s, font }));
    grid.container.focus({ preventScroll: true });
  };
  const setSize = (points: number) => {
    const next = cleanFontSize(points);
    applyStyle((s) => ({ ...s, size: next === (tab().size ?? DEFAULT_FONT_SIZE) ? undefined : next }));
  };
  sizeSelect.addEventListener('change', () => { setSize(Number(sizeSelect.value)); grid.container.focus(); });
  const fontPicker = createFontPicker({
    page,
    button: fontButton,
    dialog: $<HTMLDialogElement>('[data-fonts-dialog]'),
    current: activeFont,
    used: () => workbookFonts(workbook),
    onPick: setFont,
    // Commits a cell being edited, which would otherwise take the focus back.
    onOpen: () => { if (editing) finishEdit(true); },
    onDismiss: () => { if (!editing) grid.container.focus({ preventScroll: true }); },
  });

  // --- Charts ---
  const versionsPanel = $('[data-doc-versions]');
  const chartSide = $('[data-chart-panel]');
  const commentsSide = $('[data-doc-comments]');
  // One panel at a time goes beside the cells.
  const showSide = () => {
    page.classList.toggle('has-side', !versionsPanel.hidden || !chartSide.hidden || !commentsSide.hidden);
    $('[data-action="comments"]').setAttribute('aria-pressed', String(!commentsSide.hidden));
    $('[data-action="versionHistory"]').setAttribute('aria-pressed', String(!versionsPanel.hidden));
  };
  const mayChart = () => !versionsOpen() && !shut() && !state.moving && !(group && !mayProtect && tab().locked);
  // Changes one. What's undefined goes.
  const changeChart = (id: string, parts: Partial<Chart>) => {
    const { id: at } = tab();
    change(() => {
      const on = workbook.tabs[placeOf(at)];
      const was = on?.charts?.[id];
      if (was) on.charts = { ...on.charts, [id]: cleanChart({ ...was, ...parts }) ?? was };
    });
  };
  const removeChart = (id: string) => {
    if (!change(() => { const { [id]: _gone, ...left } = tab().charts ?? {}; if (Object.keys(left).length) tab().charts = left; else delete tab().charts; })) return;
    setStatus(`Deleted the chart. Press ${keyLabel('Mod+Z')} to undo.`);
  };
  const closeChartPanel = () => { chartSide.hidden = true; charts!.select(undefined); };
  const openChart = (id: string) => {
    if (!mayChart()) { if (tab().locked) setStatus(protectedText()); return; }
    charts!.select(id);
    if (!versionsPanel.hidden) versions.togglePanel();
    commentsSide.hidden = true;
    chartSide.hidden = false;
    showSide();
    chartPanel!.render();
    // The panel may have taken the room it was in.
    requestAnimationFrame(() => charts!.reveal(id));
  };
  const addChart = (chart: Chart): string | undefined => {
    if (Object.keys(tab().charts ?? {}).length >= MAX_CHARTS) { setStatus(`A sheet can have up to ${MAX_CHARTS} charts.`); return undefined; }
    const id = newChartId();
    return change(() => { tab().charts = { ...tab().charts, [id]: cleanChart(chart)! }; }) ? id : undefined;
  };
  // Of the selected cells, or of the block of them around the one selected.
  const insertChart = () => {
    if (!mayChart()) { if (tab().locked) setStatus(protectedText()); return; }
    const picked = grid.range();
    const one = picked.r1 === picked.r2 && picked.c1 === picked.c2;
    const cells = one || selectionIsOneMerge() ? blockAround(tab(), picked.r1, picked.c1) : picked;
    if (!cells || usedExtent(tab()).rows < 0) { setStatus('A chart shows numbers from the sheet. Put some in first, then select them.'); return; }
    // Beside the cells goes the panel first, so the chart's place is in what's left.
    if (!versionsPanel.hidden) versions.togglePanel();
    commentsSide.hidden = true;
    chartSide.hidden = false;
    showSide();
    const { dates, ...reading } = readingOf(active, engine, cells);
    const w = Math.max(280, Math.min(520, grid.container.clientWidth - 78));
    const size = { w, h: Math.round(w * 0.6) + 8 };
    const used = usedExtent(tab());
    const seen = { ...cells, r2: Math.max(cells.r1, Math.min(cells.r2, used.rows)), c2: Math.max(cells.c1, Math.min(cells.c2, used.cols)) };
    const id = addChart({ kind: dates ? 'line' : 'column', tab: tab().id, cells: rectAddr(cells), ...reading, ...charts!.spotFor(seen, size), ...size });
    if (!id) { chartSide.hidden = true; showSide(); return; }
    charts!.select(id, true);
    openChart(id);
    setStatus('Added a chart. It changes along with its cells.');
  };
  const duplicateChart = (id: string) => {
    const chart = charts!.chart(id);
    if (!chart || !mayChart()) return;
    const at = grid.cornerOf(chart);
    const made = addChart({ ...chart, ...grid.cellAt(at.left + chart.x + 28, at.top + chart.y + 28) });
    if (made) charts!.select(made, true);
  };
  charts = new ChartLayer(grid, {
    workbook: () => workbook, tabIndex: () => active, engine: () => engine,
    edit: {
      allowed: mayChart, change: changeChart, remove: removeChart, open: openChart,
      selected: (id) => {
        if (id && editing) finishEdit(true);
        if (!id && !chartSide.hidden) { chartSide.hidden = true; showSide(); }
        drawSoon();
      },
      menu: (event, id) => showContextMenu(event.clientX, event.clientY, [
        { id: 'edit', label: 'Edit chart' }, { id: 'duplicate', label: 'Duplicate' }, 'separator', { id: 'delete', label: 'Delete chart' },
      ], {
        state: () => ({ enabled: mayChart() }),
        run: (what) => { if (what === 'edit') openChart(id); else if (what === 'duplicate') duplicateChart(id); else { removeChart(id); grid.container.focus({ preventScroll: true }); } },
      }),
      leave: () => grid.container.focus({ preventScroll: true }),
      key: (event, id) => {
        const key = event.key.toLowerCase();
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
        if (key === 'd') duplicateChart(id);
        else if (key === 'z') run(event.shiftKey ? 'redo' : 'undo');
        else if (key === 'y') run('redo');
        else return false;
        return true;
      },
    },
  });
  chartPanel = createChartPanel({
    panel: chartSide,
    workbook: () => workbook, engine: () => engine,
    chart: () => charts!.chart(), data: () => charts!.data(),
    here: () => tab().id, picked: () => grid.range(),
    change: (parts) => { const id = charts!.selected; charts!.preview(); if (id) changeChart(id, parts); },
    preview: (parts) => charts!.preview(parts),
    remove: () => { const id = charts!.selected; if (id) removeChart(id); grid.container.focus({ preventScroll: true }); },
    close: () => { chartSide.hidden = true; showSide(); const id = charts!.selected; if (id) charts!.select(id, true); },
  });
  const markCharted = () => { const chart = charts!.chart(); charted = chart?.tab === tab().id ? chartRect(chart) : undefined; };
  // Clicking the cells lets go of a chart, unless it's being given other cells.
  grid.container.addEventListener('mousedown', (event) => { if (charts!.selected && chartSide.hidden && !(event.target as Element).closest('.sheet-chart')) charts!.select(undefined); });

  // --- Context menu ---
  const showCellMenu = (x: number, y: number) => {
    const r = grid.range();
    const rows = seenIn(r).length;
    const cols = r.c2 - r.c1 + 1;
    showContextMenu(x, y, [
      { id: 'cut', label: 'Cut' }, { id: 'copy', label: 'Copy' }, { id: 'paste', label: 'Paste' },
      'separator',
      ...(mergingOn && (rows > 1 || cols > 1) && !selectionIsOneMerge() ? [{ id: 'mergeCells', label: 'Merge cells' }] : []),
      ...(selectionMerged() ? [{ id: 'unmergeCells', label: 'Unmerge cells' }] : []),
      ...((mergingOn && (rows > 1 || cols > 1) && !selectionIsOneMerge()) || selectionMerged() ? ['separator' as const] : []),
      { id: 'rowAbove', label: `Insert ${rows > 1 ? `${rows} rows` : 'row'} above` }, { id: 'rowBelow', label: `Insert ${rows > 1 ? `${rows} rows` : 'row'} below` },
      { id: 'colLeft', label: `Insert ${cols > 1 ? `${cols} columns` : 'column'} left` }, { id: 'colRight', label: `Insert ${cols > 1 ? `${cols} columns` : 'column'} right` },
      'separator',
      { id: 'deleteRows', label: rows < r.r2 - r.r1 + 1 ? `Delete the ${rows} row${rows === 1 ? '' : 's'} that show` : rows > 1 ? `Delete rows ${r.r1 + 1}–${r.r2 + 1}` : `Delete row ${r.r1 + 1}` },
      { id: 'deleteCols', label: cols > 1 ? `Delete columns ${colName(r.c1)}–${colName(r.c2)}` : `Delete column ${colName(r.c1)}` },
      { id: 'clear', label: 'Delete values' },
      'separator',
      { id: 'sortAsc', label: 'Sort A → Z' }, { id: 'sortDesc', label: 'Sort Z → A' }, { id: 'filter', label: 'Filter' }, { id: 'list', label: 'Dropdown list…' },
      { id: 'insertChart', label: 'Insert a chart' },
      ...(comments?.has(grid.active.row, grid.active.col) ? [{ id: 'showComments', label: 'Show comments' }] : []),
      ...(mayProtect ? ['separator' as const, { id: 'protectCells', label: `Protect ${rows > 1 || cols > 1 ? 'these cells' : 'this cell'}` }] : []),
    ], handlers);
  };

  // --- Protected cells ---
  // Only whoever shared the file, or made the group, sets them and changes
  // what's in them. Everyone's page holds to that (changes.ts).
  const protectedCells = () => { const r = grid.range(); return lockRects(tab()).some((lock) => rectsOverlap(lock, r)); };
  const protectCells = () => {
    const r = grid.range();
    const on = !protectedCells();
    if (!change(() => { tab().locks = on ? cleanLocks([...(tab().locks ?? []), rectAddr(r)]) : locksWithout(tab(), r); })) return;
    setStatus(on ? `Protected ${rangeLabel()}. Only you can change ${r.r1 === r.r2 && r.c1 === r.c2 ? 'it' : 'those cells'}.` : 'Everyone who can edit can change those cells again.');
  };
  const protectTab = (id: string) => {
    let on = false;
    if (!change(() => { const t = workbook.tabs[placeOf(id)]; on = !t.locked; if (on) t.locked = true; else delete t.locked; })) return;
    setStatus(on ? 'Protected this sheet. Only you can change it.' : 'Everyone who can edit can change this sheet again.');
  };

  // --- Actions ---
  const versionsOpen = () => !$('[data-version-viewer]').hidden;
  const clipboardAction = async (id: 'cut' | 'copy' | 'paste' | 'pasteValues') => {
    try {
      if (id === 'paste' || id === 'pasteValues') { pasteText(await navigator.clipboard.readText(), id === 'pasteValues'); return; }
      const { text } = copySelection(id === 'cut');
      await navigator.clipboard.writeText(text);
    } catch {
      setStatus(`Your browser didn't allow that from the menu. Use ${keyLabel(`Mod+${id === 'cut' ? 'X' : id === 'copy' ? 'C' : id === 'paste' ? 'V' : 'Shift+V'}`)} instead.`);
    }
  };
  const freeze = (key: 'frozenRows' | 'frozenCols', count: number) => {
    // A merge can't straddle the line, so freezing there would break it.
    const cuts = grid.merges().some((m) => (key === 'frozenRows' ? m.r1 < count && m.r2 >= count : m.c1 < count && m.c2 >= count));
    if (count > 0 && cuts) { setStatus('Can\u2019t freeze there: it would cut through merged cells. Unmerge them first.'); return; }
    return change(() => {
      if (count > 0) tab()[key] = Math.min(count, key === 'frozenRows' ? 20 : 10);
      else delete tab()[key];
    });
  };
  // --- Filter ---
  const setFilter = (cells: string | undefined, cols?: Record<string, ColumnFilter>) => {
    engine.kept.delete(tab().id);
    return change(() => { const next = cells && cleanFilter({ cells, cols }); if (next) tab().filter = next; else delete tab().filter; });
  };
  const toggleFilter = () => {
    closeFilterMenu();
    if (tab().filter) { if (setFilter(undefined)) setStatus('Removed the filter. All the rows show.'); return; }
    const picked = grid.range();
    const used = usedExtent(tab());
    const one = picked.r1 === picked.r2 && picked.c1 === picked.c2;
    const around = one || selectionIsOneMerge() ? blockAround(tab(), picked.r1, picked.c1) : picked;
    const cells = around && { ...around, r2: Math.min(around.r2, used.rows), c2: Math.min(around.c2, Math.max(around.c1, used.cols)) };
    if (!cells || cells.r2 <= cells.r1) { setStatus('A filter needs a row of headings with rows under it. Select them first.'); return; }
    const blocked = filterBlocker(tab(), cells);
    if (blocked) { setStatus(blocked); return; }
    if (setFilter(rectAddr(cells))) setStatus('Added a filter. Use the buttons on the headings to choose which rows show.');
  };
  const filterColumn = (col: number, at: DOMRect) => {
    if (editing) finishEdit(true);
    const { filter, id } = tab();
    const rect = filter && parseRange(filter.cells);
    if (!rect || versionsOpen() || shut() || state.moving) return;
    if (group && !mayProtect && tab().locked) { setStatus(protectedText()); return; }
    const others = engine.hiddenBut(active, col);
    const cells = [];
    for (let row = rect.r1 + 1; row <= rect.r2; row += 1) if (!others.has(row)) cells.push({ result: engine.result(active, row, col), cell: tab().cells[addr(row, col)] });
    const name = colName(col);
    openFilterMenu({
      at, heading: displayOf(engine.result(active, rect.r1, col), tab().cells[addr(rect.r1, col)]?.s).text || `column ${name}`,
      now: filter!.cols?.[name] ?? {}, values: valuesIn(cells),
      typed: (text) => withDate(text, undefined, dateOrder()).v,
      sort: (ascending) => { if (tab().id === id && tab().filter) sortRows({ ...rect, r1: rect.r1 + 1 }, col, ascending); },
      apply: (column) => {
        const now = tab().id === id ? tab().filter : undefined;
        if (!now) return;
        const { [name]: _was, ...rest } = now.cols ?? {};
        setFilter(now.cells, column ? { ...rest, [name]: column } : rest);
      },
      closed: () => grid.container.focus({ preventScroll: true }),
    });
  };
  // By the keyboard, from anywhere in the filter.
  const filterHere = (): boolean => {
    const rect = tab().filter && parseRange(tab().filter!.cells);
    const { row, col } = grid.active;
    if (!rect || row !== rect.r1 || col < rect.c1 || col > rect.c2) return false;
    const at = grid.cellElement({ row, col })?.getBoundingClientRect();
    if (at) filterColumn(col, at);
    return true;
  };

  // --- Lists and colors by rule ---
  // The cell a list is open for, and what's in the list.
  let picking: { tab: string; row: number; col: number; items: string } | undefined;
  const itemsAt = ({ row, col }: Point) => JSON.stringify(rulesFor(workbook, active, engine).list(row, col)?.items());
  const pickHere = (at: Point): boolean => {
    if (editing) finishEdit(true);
    const list = rulesFor(workbook, active, engine).list(at.row, at.col);
    if (!list) return false;
    if (versionsOpen() || shut() || state.moving) return true;
    if (group && !mayProtect && isLocked(tab(), at.row, at.col)) { setStatus(protectedText()); return true; }
    const box = grid.cellElement(at)?.getBoundingClientRect();
    const { id } = tab();
    if (!box) return true;
    openPickMenu({
      at: box, items: list.items(), now: rawAt(at),
      pick: (item) => { if (tab().id === id) change(() => setCell(tab(), at.row, at.col, { v: item?.v ?? '', s: styleAt(at) })); },
      edit: () => run('list'), closed: () => { picking = undefined; grid.container.focus({ preventScroll: true }); },
    });
    picking = { tab: id, row: at.row, col: at.col, items: itemsAt(at) };
    return true;
  };
  const rulesHost = (): RulesHost => {
    const r = grid.range();
    const { id } = tab();
    // A column by its heading, without the word at the top of it.
    const head = wholeColumns(r) && typeof engine.value(active, 0, r.c1) === 'string' && usedExtent(tab()).rows > 0 ? 1 : 0;
    const host: RulesHost = {
      // As it is by then: others can be changing it too.
      get workbook() { return workbook; }, get tabIndex() { return Math.max(0, placeOf(id)); }, engine, at: { row: Math.max(r.r1, head), col: r.c1 }, picked: rangesText([rectAddr(wholeColumns(r) ? { ...r, r1: head, r2: MAX_ROWS - 1 } : r)]),
      typed: (text) => withDate(text, undefined, dateOrder()).v,
      save: (key, rule) => {
        const index = placeOf(id);
        if (index < 0) return false;
        const done = change(() => {
          const on = workbook.tabs[index];
          const { [key]: _was, ...others } = on.rules ?? {};
          // A cell has one list, so others make way.
          const left = Object.entries(others).map(([other, one]): [string, Rule | undefined] => {
            if (rule?.t !== 'list' || one.t !== 'list') return [other, one];
            const cells = rule.cells.reduce((rects, text) => without(rects, parseRange(text)!), one.cells.map((text) => parseRange(text)!));
            return [other, cells.length ? { ...one, cells: cells.map(rectAddr) } : undefined];
          });
          setRules(on, rule ? [...left, [key, rule]] : left);
        });
        return done || JSON.stringify(workbook.tabs[placeOf(id)]?.rules?.[key] ?? null) === JSON.stringify(rule);
      },
      closed: () => grid.container.focus({ preventScroll: true }),
    };
    return host;
  };

  const sortRows = (range: Range, col: number, ascending: boolean) => {
    const blocked = sortBlocker(tab(), range);
    if (blocked) { setStatus(blocked); return; }
    const rows = sortOrder(active, range, col, ascending, engine);
    const { c1, c2 } = normalize(range);
    if (!change(() => moveRows(tab(), rows, c1, c2), [{ t: 'sort', tab: tab().id, rows, c1, c2 }]) && workbook.tabs.some((t) => t.locked || t.locks)) return;
    setStatus(`Sorted ${range.r2 - range.r1 + 1} rows by column ${colName(col)}.`);
  };
  const sort = (ascending: boolean, skipHeader = false) => {
    const r = grid.range();
    const used = usedExtent(tab());
    if (used.rows < 0) return;
    // Inside a filter it's the rows under its headings, hidden ones too.
    const filter = tab().filter && parseRange(tab().filter!.cells);
    if (filter && rectsOverlap(filter, r) && grid.active.col >= filter.c1 && grid.active.col <= filter.c2) {
      if (filter.r2 > filter.r1 + 1) sortRows({ ...filter, r1: filter.r1 + 1 }, grid.active.col, ascending);
      return;
    }
    // One cell (or one row) selected, or a column by its heading: sort the whole
    // sheet by that column, so its rows stay together.
    const single = r.r1 === r.r2 || wholeColumns(r);
    const range = single ? { r1: skipHeader || tab().frozenRows ? Math.max(tab().frozenRows || 0, skipHeader ? 1 : 0) : 0, c1: 0, r2: used.rows, c2: used.cols }
      : { ...r, r1: r.r1 + (skipHeader ? 1 : 0), r2: Math.min(r.r2, used.rows), c2: Math.min(r.c2, Math.max(r.c1, used.cols)) };
    if (range.r2 <= range.r1) return;
    sortRows(range, grid.active.col, ascending);
  };
  const structuralChange = (kind: string) => {
    const r = grid.range();
    const axis = kind === 'rowAbove' || kind === 'rowBelow' || kind === 'deleteRows' ? 'row' : 'col';
    const at = kind === 'rowBelow' ? r.r2 + 1 : kind === 'colRight' ? r.c2 + 1 : axis === 'row' ? r.r1 : r.c1;
    const rows = seenIn(r);
    if (kind === 'deleteRows' && rows.length < r.r2 - r.r1 + 1) {
      // Only those that show, from the last up so the others keep their place.
      const ops: Extract<Op, { t: 'shift' }>[] = [];
      for (let i = rows.length - 1; i >= 0; i -= 1) { let first = i; while (first > 0 && rows[first - 1] === rows[first] - 1) first -= 1; ops.push({ t: 'shift', tab: tab().id, name: tab().name, axis, at: rows[first], count: first - i - 1 }); i = first; }
      if (change(() => { for (const op of ops) structural(workbook, active, axis, op.at, op.count); }, ops)) setStatus(`Deleted ${rows.length} row${rows.length === 1 ? '' : 's'}. Those the filter hides are still there.`);
      return;
    }
    const count = (axis === 'row' ? rows.length : r.c2 - r.c1 + 1) * (kind.startsWith('delete') ? -1 : 1);
    if (!change(() => structural(workbook, active, axis, at, count), [{ t: 'shift', tab: tab().id, name: tab().name, axis, at, count }])) return;
    if (kind === 'rowBelow') grid.select({ row: r.r2 + 1, col: r.c1 });
    if (kind === 'colRight') grid.select({ row: r.r1, col: r.c2 + 1 });
  };

  const handlers: MenuHandlers = {
    run: (id) => run(id),
    state: (id) => {
      const style = styleAt(grid.active);
      const checked = (on: boolean) => ({ enabled: true, checked: on });
      switch (id) {
        case 'undo': return { enabled: canUndo() };
        case 'redo': return { enabled: canRedo() };
        case 'nextBlank': return { enabled: blankCells().length > 0 };
        case 'bold': return checked(Boolean(style?.b));
        case 'italic': return checked(Boolean(style?.i));
        case 'underline': return checked(Boolean(style?.u));
        case 'strike': return checked(Boolean(style?.s));
        case 'alignLeft': return checked(style?.align === 'left');
        case 'alignCenter': return checked(style?.align === 'center');
        case 'alignRight': return checked(style?.align === 'right');
        case 'alignTop': return checked(style?.va === 'top');
        case 'alignMiddle': return checked(style?.va === 'middle');
        case 'alignBottom': return checked(!style?.va);
        case 'wrap': return checked(Boolean(style?.wrap));
        case 'filter': return checked(Boolean(tab().filter));
        case 'filterAgain': case 'filterClear': return { enabled: Boolean(tab().filter?.cols) };
        case 'fmtAuto': return checked(!style?.fmt);
        case 'fmtNumber': return checked(style?.fmt === 'number');
        case 'fmtCurrency': return checked(style?.fmt === 'currency' && !style.cur);
        case 'fmtPound': case 'fmtEuro': case 'fmtYen': return checked(style?.fmt === 'currency' && style.cur === CURRENCIES[id]);
        case 'fmtPercent': return checked(style?.fmt === 'percent');
        case 'fmtDate': return checked(style?.fmt === 'date' && !style.date);
        case 'fmtDateDmy': case 'fmtDateMdy': case 'fmtDateLong': return checked(style?.fmt === 'date' && style.date === DATE_ACTIONS[id]);
        case 'fmtTime': return checked(style?.fmt === 'time');
        case 'typeDmy': case 'typeMdy': return checked(dateOrder() === (id === 'typeDmy' ? 'dmy' : 'mdy'));
        case 'fmtDatetime': return checked(style?.fmt === 'datetime');
        case 'fmtText': return checked(style?.fmt === 'text');
        case 'showFormulas': return checked(state.showFormulas);
        case 'freezeRows0': return checked(!tab().frozenRows);
        case 'freezeRows1': return checked(tab().frozenRows === 1);
        case 'freezeRows2': return checked(tab().frozenRows === 2);
        case 'freezeCols0': return checked(!tab().frozenCols);
        case 'freezeCols1': return checked(tab().frozenCols === 1);
        case 'versionHistory': return checked(!versionsPanel.hidden);
        case 'mergeCells': { const r = grid.range(); return { enabled: (r.r1 !== r.r2 || r.c1 !== r.c2) && !selectionIsOneMerge() }; }
        case 'unmergeCells': return { enabled: selectionMerged() };
        case 'deleteRows': case 'deleteCols': return { enabled: true };
        case 'protectCells': return { enabled: !tab().locked, checked: !tab().locked && protectedCells() };
        case 'protectTab': return checked(Boolean(tab().locked));
        default: return { enabled: true };
      }
    },
  };

  function run(id: string) {
    if (!loaded) return;
    if (editing && !['save', 'share', 'versionHistory', 'shortcuts'].includes(id)) finishEdit(true);
    const r = grid.range();
    switch (id) {
      case 'undo': undo(); break;
      case 'redo': redo(); break;
      case 'cut': case 'copy': case 'paste': case 'pasteValues': void clipboardAction(id); break;
      case 'fillDown': change(() => fill(tab(), r.r1 === r.r2 ? { ...r, r1: Math.max(0, grid.step({ row: r.r1, col: r.c1 }, -1, 0).row) } : r, 'down', hiddenRows())); break;
      case 'fillRight': change(() => fill(tab(), r.c1 === r.c2 ? { ...r, c1: Math.max(0, r.c1 - 1) } : r, 'right', hiddenRows())); break;
      case 'clear': change(() => {
        const hidden = hiddenRows();
        for (const key of Object.keys(tab().cells)) {
          const p = parseAddr(key)!;
          if (p.row >= r.r1 && p.row <= r.r2 && p.col >= r.c1 && p.col <= r.c2 && !hidden.has(p.row)) setCell(tab(), p.row, p.col, { v: '', s: withoutIcon(tab().cells[key].s ?? {}) });
        }
      }); break;
      case 'selectAll': grid.select({ row: 0, col: 0 }, { row: Math.max(grid.rowCount - 1, usedExtent(tab()).rows), col: grid.colCount - 1 }, false); break;
      case 'find': openFind(); break;
      case 'nextBlank': goToBlank(); break;
      case 'bold': toggle('b'); break;
      case 'italic': toggle('i'); break;
      case 'underline': toggle('u'); break;
      case 'strike': toggle('s'); break;
      case 'alignLeft': applyStyle((s) => ({ ...s, align: s.align === 'left' ? undefined : 'left' })); break;
      case 'alignCenter': applyStyle((s) => ({ ...s, align: s.align === 'center' ? undefined : 'center' })); break;
      case 'alignRight': applyStyle((s) => ({ ...s, align: s.align === 'right' ? undefined : 'right' })); break;
      case 'alignTop': applyStyle((s) => ({ ...s, va: 'top' })); break;
      case 'alignMiddle': applyStyle((s) => ({ ...s, va: 'middle' })); break;
      case 'alignBottom': applyStyle((s) => ({ ...s, va: undefined })); break;
      case 'wrap': { const wrap = !styleAt(grid.active)?.wrap; applyStyle((s) => ({ ...s, wrap })); break; }
      case 'borders': openBorderMenu({ at: toolbar.querySelector('[data-action="borders"]')!.getBoundingClientRect(), apply: drawBorders, closed: () => { if (!editing) grid.container.focus({ preventScroll: true }); } }); break;
      case 'borderOuter': drawBorders('outer', borderLine()); break;
      case 'borderNone': drawBorders('none', ''); break;
      case 'fmtAuto': setFormat('auto'); break;
      case 'fmtNumber': setFormat('number'); break;
      case 'fmtCurrency': { const now = styleAt(grid.active); setFormat(now?.fmt === 'currency' && !now.cur ? 'auto' : 'currency'); break; }
      case 'fmtPound': case 'fmtEuro': case 'fmtYen': setFormat('currency', CURRENCIES[id]); break;
      case 'fmtPercent': setFormat(styleAt(grid.active)?.fmt === 'percent' ? 'auto' : 'percent'); break;
      case 'fmtDate': setFormat('date'); break;
      case 'fmtDateDmy': case 'fmtDateMdy': case 'fmtDateLong': setFormat('date', undefined, DATE_ACTIONS[id]); break;
      case 'fmtTime': setFormat('time'); break;
      case 'typeDmy': case 'typeMdy': {
        const order = id === 'typeDmy' ? 'dmy' : 'mdy';
        void setDateOrder(personal, order).then(() => setStatus(`From now on, 5/3 is ${order === 'dmy' ? '5 March' : 'May 3'} when you type it. Dates already here stay as they are.`), (error) => setStatus(`That\u2019s only for now, as it couldn\u2019t be saved: ${errorMessage(error)}`));
        break;
      }
      case 'fmtDatetime': setFormat('datetime'); break;
      case 'fmtText': setFormat('text'); break;
      case 'decimalsMore': shiftDecimals(1); break;
      case 'decimalsLess': shiftDecimals(-1); break;
      case 'sizeDown': setSize(activeSize() - 1); break;
      case 'sizeUp': setSize(activeSize() + 1); break;
      case 'googleFonts': fontPicker.openSearch(); break;
      case 'textColor': pickColor(colorInput); break;
      case 'fillColor': pickColor(fillInput); break;
      case 'resetColors': applyStyle((s) => ({ ...s, color: undefined, fill: undefined })); break;
      // An icon is part of what's in the cell, so Delete takes it away.
      case 'clearFormat': applyStyle(({ icon, iconColor }) => ({ icon, iconColor })); break;
      case 'colWidth': {
        const current = tab().cols?.[colName(r.c1)] ?? 100;
        void (async () => {
          const input = await promptDialog('Width in pixels, from 24 to 1000.', String(current), {
            title: `Width of column${r.c1 === r.c2 ? ` ${colName(r.c1)}` : `s ${colName(r.c1)}–${colName(r.c2)}`}`,
            confirmLabel: 'Set width',
            inputMode: 'numeric',
          });
          const width = Math.round(Number(input));
          if (!input || !Number.isFinite(width)) return;
          const now = grid.range();
          change(() => {
            const cols = { ...(tab().cols || {}) };
            for (let c = now.c1; c <= now.c2; c += 1) cols[colName(c)] = Math.max(24, Math.min(1000, width));
            tab().cols = cols;
          });
        })();
        break;
      }
      case 'mergeCells': void mergeSelection(); break;
      case 'unmergeCells': unmergeSelection(); break;
      case 'toggleMerge': if (selectionMerged()) unmergeSelection(); else void mergeSelection(); break;
      case 'freezeRow': freeze('frozenRows', tab().frozenRows ? 0 : Math.max(1, grid.active.row + 1)); break;
      case 'freezeRows0': freeze('frozenRows', 0); break;
      case 'freezeRows1': freeze('frozenRows', 1); break;
      case 'freezeRows2': freeze('frozenRows', 2); break;
      case 'freezeRowsHere': freeze('frozenRows', grid.active.row + 1); break;
      case 'freezeCols0': freeze('frozenCols', 0); break;
      case 'freezeCols1': freeze('frozenCols', 1); break;
      case 'freezeColsHere': freeze('frozenCols', grid.active.col + 1); break;
      case 'showFormulas': state.showFormulas = !state.showFormulas; grid.render(); updateToolbar(); break;
      case 'rowAbove': case 'rowBelow': case 'colLeft': case 'colRight': case 'deleteRows': case 'deleteCols': structuralChange(id); break;
      case 'addTab': {
        let at = 0;
        if (change(() => { workbook.tabs.splice(active + 1, 0, emptyTab(nextTabName(workbook))); at = active + 1; })) switchTab(at);
        break;
      }
      case 'insertChart': insertChart(); break;
      case 'icon': pickIcon(); break;
      case 'insertSum': insertFunction('SUM'); break;
      case 'insertAverage': insertFunction('AVERAGE'); break;
      case 'insertCount': insertFunction('COUNT'); break;
      case 'insertMax': insertFunction('MAX'); break;
      case 'insertMin': insertFunction('MIN'); break;
      case 'functions': functionsSearch.value = ''; renderFunctions(); functionsDialog.showModal(); functionsSearch.focus(); break;
      case 'insertDate': {
        const now = new Date();
        const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        change(() => setCell(tab(), grid.active.row, grid.active.col, { v: iso, s: styleAt(grid.active) }));
        break;
      }
      case 'sortAsc': sort(true); break;
      case 'sortDesc': sort(false); break;
      case 'sortAscHeader': sort(true, true); break;
      case 'sortDescHeader': sort(false, true); break;
      case 'filter': toggleFilter(); break;
      case 'list': if (!versionsOpen() && !shut()) openListDialog(rulesHost()); break;
      case 'colors': if (!versionsOpen() && !shut()) openColorsDialog(rulesHost()); break;
      case 'filterAgain': engine.kept.delete(tab().id); afterChange(); break;
      case 'filterClear': if (tab().filter) setFilter(tab().filter!.cells); break;
      case 'protectCells': protectCells(); break;
      case 'protectTab': protectTab(tab().id); break;
      case 'share': share.open(); break;
      case 'moveToFolder': void openFolderPicker(); break;
      case 'tags': void openTagPicker(); break;
      case 'save':
        if (!state.exists) markDirty();
        void sync(true).catch(() => { /* the status line says why */ });
        break;
      case 'saveVersion': {
        void (async () => {
          const name = await promptDialog('Leave it empty to save it without a name.', '', { title: 'Name this version', confirmLabel: 'Save version' });
          if (name === null) return;
          try {
            if (unsaved() || !state.exists) await sync(true);
            await versions.save('manual', name.trim() || undefined);
            setStatus(`Saved the version${name.trim() ? ` “${name.trim()}”` : ''}.`);
            closeChartPanel();
            commentsSide.hidden = true;
            versions.openPanel();
            showSide();
          } catch (error) { setStatus(`Could not save the version: ${errorMessage(error)}`); }
        })();
        break;
      }
      case 'comments': case 'showComments': {
        const show = id === 'showComments' || commentsSide.hidden;
        if (show) { closeChartPanel(); if (!versionsPanel.hidden) versions.togglePanel(); }
        if (show && commentsSide.hidden) void comments!.load();
        commentsSide.hidden = !show;
        showSide();
        if (show) comments!.selected(grid.active.row, grid.active.col);
        break;
      }
      case 'versionHistory': {
        closeChartPanel();
        commentsSide.hidden = true;
        versions.togglePanel();
        showSide();
        break;
      }
      case 'newSheet': life.go(sheetPath(createTid())); break;
      case 'makeCopy': void makeCopy(); break;
      case 'saveAsTemplate': void saveSheetAsTemplate(); break;
      case 'templateDone': void leaveTemplate(); break;
      case 'openSheets': life.go(SHEETS_PATH); break;
      case 'import': importInput.click(); break;
      case 'downloadXlsx': void downloadXlsx(); break;
      case 'downloadCsv': downloadCsv(); break;
      case 'print': void iconsForPrinting(tab()).then(() => window.print()); break;
      case 'rename': titleInput.focus(); titleInput.select(); break;
      case 'delete': void deleteSheet(); break;
      case 'shortcuts': $<HTMLDialogElement>('[data-shortcuts-dialog]').showModal(); break;
      default: break;
    }
    if (!editing && !['find', 'functions', 'rename', 'shortcuts', 'share', 'moveToFolder', 'tags', 'textColor', 'fillColor', 'googleFonts', 'saveAsTemplate', 'templateDone', 'insertChart', 'icon', 'borders', 'list', 'colors'].includes(id)) {
      grid.container.focus({ preventScroll: true });
    }
  }

  // With merging off (app.config.json), its menu items are gone.
  // Merges a sheet already has still show, and can still be unmerged from the
  // toolbar and the right-click menu.
  const menus = mergingOn ? MENUS : MENUS.map((menu) => ({ ...menu, items: menu.items.filter((item) => item === 'separator' || (item.id !== 'mergeCells' && item.id !== 'unmergeCells')) }))
    .map((menu) => ({ ...menu, items: menu.items.filter((item, i, all) => !(item === 'separator' && all[i - 1] === 'separator')) }));
  const ownMenus = templatesOn ? menus : withoutMenuItem(menus, 'saveAsTemplate');
  const iconsOn = featureOn('icons');
  toolbar.querySelector<HTMLElement>('[data-action="icon"]')!.hidden = !iconsOn;
  const left = [...(iconsOn ? [] : ['icon']), ...(group ? hiddenActions(group) : []), ...(mayProtect ? [] : ['protectCells', 'protectTab'])].reduce((kept, id) => withoutMenuItem(kept, id), ownMenus);
  buildMenubar($('[data-doc-menubar]'), handlers, isTemplate ? templateMenus(left) : left);
  toolbar.addEventListener('mousedown', (event) => { if ((event.target as HTMLElement).closest('button')) event.preventDefault(); });
  toolbar.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');
    if (button && toolbar.contains(button)) run(button.dataset.action || '');
  });
  toolbar.querySelectorAll<HTMLElement>('[data-shortcut]').forEach((button) => {
    button.title = `${button.title} (${keyLabel(button.dataset.shortcut || '')})`;
  });
  page.querySelectorAll<HTMLButtonElement>('.doc-bar [data-action], .doc-side [data-action], .sheet-tabs [data-action]').forEach((button) => {
    button.addEventListener('click', () => run(button.dataset.action || ''));
  });
  // Shortcuts that work wherever focus is (but not while typing in a field).
  onPage(document, 'keydown', (event) => {
    if (!(event.metaKey || event.ctrlKey)) return;
    const key = event.key.toLowerCase();
    const id = key === 's' && !event.shiftKey ? 'save'
      : key === '/' ? 'shortcuts'
        : key === 'h' && event.altKey && event.shiftKey ? 'versionHistory'
          : key === 'f' && !event.shiftKey ? 'find'
            : undefined;
    if (!id || (isTemplate && id === 'versionHistory')) return;
    event.preventDefault();
    if (id === 'find' && findBar.contains(event.target as Node)) { findInput.select(); return; }
    run(id);
  });

  // --- Load ---
  const hydrate = (value: Record<string, unknown>) => {
    if (typeof value.createdAt === 'string' && !state.createdAt) state.createdAt = value.createdAt;
    state.title = sheetTitleOf(value);
    workbook = workbookFrom(value.workbook);
    large = isPacked(value.workbook);
    if (isTemplate) { state.template = templateFrom('sheet', value); return; }
    if (!shared) { state.folder = docFolder(value); state.tags = docTags(value); }
    state.form = typeof value.form === 'string' && value.form ? value.form : undefined;
  };
  let restoredFromBackup = false;
  let setAside: Record<string, unknown> | undefined;
  let savedStamp = '';
  try {
    setStatus('Opening your private space…');
    const [saved, moved] = await Promise.all([
      together ? together.record : isTemplate ? store.getTemplate('sheet', rkey) : store.getSheet(rkey),
      // One you've shared with people has moved: its old address still finds it.
      group || isTemplate ? undefined : movedTo(store, rkey).catch((error: unknown) => (error instanceof PermissionError ? undefined : new Error(errorMessage(error)))),
    ]);
    let remote = saved;
    if (typeof moved === 'string') { life.replace(moved); return; }
    // Not a new spreadsheet, perhaps, and a blank one would take its place.
    if (moved && !remote) throw moved;
    savedStamp = String(remote?.updatedAt ?? '');
    // A spreadsheet linked to a form gets its new responses first.
    // Changes still waiting to be saved go in first: responses wait.
    const waiting = !isTemplate && remote && loadBackup()?.base === remote.updatedAt;
    // Open on two devices, one of them adds them (addResponses).
    if (remote && !isTemplate && !group && !live && !waiting && typeof remote.form === 'string') {
      setStatus('Adding new form responses…');
      try {
        const { syncSheetForForm } = await import('../forms/linked.ts');
        remote = await syncSheetForForm(store, rkey, remote);
      } catch (error) {
        toast(`New form responses weren't added: ${errorMessage(error)}`);
      }
    }
    elsewhere?.opened(remote);
    const backup = loadBackup();
    if (live) {
      // What's in this browser is looked at once the spreadsheet is on screen.
      state.exists = Boolean(remote);
      if (remote) hydrate(remote);
      workbook = side!.sheet;
      state.title = side!.sheet.title;
    } else if (remote) {
      state.exists = true;
      state.createdAt = typeof remote.createdAt === 'string' ? remote.createdAt : undefined;
      // Unsaved changes only go back onto the version they were made on, or
      // they'd undo what was added since.
      const what = backup && (elsewhere ? elsewhere.decide(backup, remote, Boolean(remote.form))
        : backup.base === remote.updatedAt || backup.bases?.includes(String(remote.updatedAt)) ? 'restore' : 'aside');
      if (backup && what === 'restore') { restoredFromBackup = true; hydrate(backup.record); } else {
        hydrate(remote);
        if (backup && what === 'aside') {
          setAside = backup.record;
          putAside(backupKey, setAside);
        }
        if (backup) clearBackup();
      }
    } else if (backup) {
      restoredFromBackup = true;
      hydrate(backup.record);
    } else if (isTemplate) {
      // Templates are only made by saving a spreadsheet as one.
      throw new Error('it may have been deleted, or it belongs to another account.');
    } else {
      state.folder = takeNewDocumentFolder(rkey);
    }
  } catch (error) {
    setStatus(errorMessage(error));
    const gate = $('[data-doc-gate]');
    gate.hidden = false;
    if (isTemplate) gate.querySelector('h2')!.textContent = 'This template couldn\'t be opened';
    $('[data-doc-gate-message]').textContent = error instanceof PermissionError ? error.message : `Could not open this ${isTemplate ? 'template' : 'spreadsheet'}: ${errorMessage(error)}`;
    return;
  }
  engine.reset(workbook);
  void ensureFonts(workbook);

  const versions = createVersionHistory({
    store,
    documentRkey: rkey,
    // One is kept for each version saved while this is open.
    currentDocument: () => packedWorkbook(JSON.parse(JSON.stringify(contents())) as Record<string, unknown>),
    restore: (content) => {
      const restored = workbookFrom(content);
      const before = JSON.stringify(workbook.tabs);
      if (!change(() => { workbook.tabs = restored.tabs; active = Math.min(active, workbook.tabs.length - 1); }) && before !== JSON.stringify(restored.tabs)) throw new Error(statusEl.textContent || 'Could not restore that version.');
      grid.resetSize();
    },
    blobUrl: () => Promise.resolve(undefined),
    setStatus,
    panel: versionsPanel,
    viewer: $('[data-version-viewer]'),
    onViewerToggle: (open) => {
      page.classList.toggle('is-viewing-version', open);
      if (!open) grid.container.focus({ preventScroll: true });
    },
    versions: {
      put: (key, record) => store.putSheetVersion(key, record),
      list: (cursor) => store.listSheetVersions(cursor),
      pages: 20,
      owner: 'sheet',
      title: () => state.title || 'Untitled spreadsheet',
      render: (body, content) => { mountReadOnlyWorkbook(body, workbookFrom(content)); },
    },
    empty: 'No versions yet. One is saved every minute while you work, or every 10 minutes in a large spreadsheet.',
  });
  versionsPanel.querySelector('[data-version-close]')?.addEventListener('click', () => {
    showSide();
  });

  const visibility = $('[data-doc-visibility]');
  const shareIcon = $('[data-doc-share-icon]');
  // Adding the first person moves the spreadsheet (groups/shareDocument.ts), so
  // everything is saved first and nothing here writes to it from then on.
  const shareWith = async (did: string, role: Access, say: (text: string) => void): Promise<never> => {
    finishEdit(true);
    try {
      if (!state.exists) state.version += 1;
      while (unsaved()) await sync(true);
      state.moving = true;
      while (inFlight || versions.saving) await new Promise((resolve) => { window.setTimeout(resolve, 50); });
      if (backupTimer) window.clearTimeout(backupTimer);
      const path = await shareDocument(store, rkey, { did, role }, say, 'sheet');
      live?.deleted();
      clearBackup();
      life.go(path);
      return await new Promise<never>(() => {});
    } catch (error) {
      state.moving = false;
      throw error;
    }
  };
  const people = isTemplate || (group && !shared?.mine) ? undefined : {
    list: shared ? shared.people(hold) : {
      members: async () => [], add: shareWith,
      setRole: async () => {}, remove: async () => {},
    },
    mayAdd: maySharePeople(),
    warning: () => (state.form ? FORM_WARNING : ''),
  };
  // --- Comments ---
  // Those on the public copy, for whoever shared it. They're written on the
  // shared page (sharedComments.ts).
  const commentsButton = $('[data-doc-comments-button]');
  const publicStore = shared?.mine ? personal : store;
  comments = createSheetComments({
    box: commentsSide, did: publicStore.did, rkey, session: publicStore.oauthSession, isOwner: true,
    hidden: () => share.hiddenComments,
    hide: (uri) => share.hideComment(uri),
    workbook: () => workbook,
    activeTab: () => active,
    draw: () => grid.render(),
    goTo: ({ tab: index, row, col }) => { if (editing) finishEdit(true); switchTab(index); grid.select({ row, col }); },
    onCount: (count) => {
      const badge = $('[data-doc-comments-count]');
      badge.textContent = String(count);
      badge.hidden = count === 0;
    },
  });
  commentsSide.querySelector('[data-comments-close]')!.addEventListener('click', () => { commentsSide.hidden = true; showSide(); });
  commentsSide.querySelector('[data-comments-reload]')!.addEventListener('click', () => void comments!.load());

  const share = createShare({
    kind: 'sheet',
    store: publicStore,
    people,
    rkey,
    page,
    avatarUrl,
    accountLabel,
    title: () => state.title || 'Untitled spreadsheet',
    currentDocument: contents,
    flush: async () => {
      if (!state.exists) markDirty();
      if (unsaved()) await sync(true);
    },
    onCommentsChange: (allowed) => {
      commentsButton.hidden = !allowed;
      if (allowed) { void comments!.load(); return; }
      comments!.clear();
      commentsSide.hidden = true;
      showSide();
    },
    onSharedChange: (isPublic) => {
      shareIcon.setAttribute('class', `fa-solid ${isPublic ? 'fa-earth-americas' : isPublic === undefined ? 'fa-circle-question' : shared ? 'fa-user-group' : 'fa-lock'}`);
      visibility.innerHTML = isPublic
        ? '<i class="fa-solid fa-earth-americas" aria-hidden="true"></i> Shared via link'
        : isPublic === undefined
          ? '<i class="fa-solid fa-circle-question" aria-hidden="true"></i> Sharing unknown'
          : shared
            ? '<i class="fa-solid fa-user-group" aria-hidden="true"></i> Shared with people'
            : '<i class="fa-solid fa-lock" aria-hidden="true"></i> Private';
      visibility.title = isPublic
        ? 'Anyone with the link can see this spreadsheet. Its public copy is a record on your account.'
        : isPublic === undefined
          ? 'Couldn\'t check whether this spreadsheet is shared. Saving checks again; open Share to see.'
          : shared
            ? 'Only the people it\'s shared with can open this spreadsheet.'
            : 'Only you can read this spreadsheet. It is stored in a private space on your account.';
      visibility.classList.toggle('is-shared', isPublic === true);
    },
  });
  if (isTemplate) {
    visibility.innerHTML = '<i class="fa-solid fa-shapes" aria-hidden="true"></i> Template';
    visibility.title = 'You are editing a template. If it is public, the public copy changes only when you update it from the template\'s page.';
  } else {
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
    const offerCopy = (message: string, record: Record<string, unknown>) => toast(message, { label: 'Save as a copy', run: () => { void openCopy(record); } });

    // Goes to where someone is.
    const goTo = (who: string, name: string) => {
      const at = others!.where(who);
      const index = at ? placeOf(at.tab) : -1;
      if (!at || index < 0) { setStatus(`${name} hasn't clicked anywhere yet.`); return; }
      if (editing) finishEdit(true);
      switchTab(index);
      grid.select({ row: at.a[0], col: at.a[1] });
      others!.point(who);
    };

    session.attach({
      show: changedByOthers,
      selected: () => (loaded ? { tab: tab().id, a: [grid.anchor.row, grid.anchor.col], h: [grid.focus.row, grid.focus.col], mouse: mouseIn!() } : undefined),
      dropped: () => setStatus('Those cells were just protected, so your change there wasn\u2019t kept.'),
      save: () => { if (unsaved()) void sync(); },
      saved: (_at, mine) => {
        state.exists = true;
        if (!mine && !own) void publishShared();
        if (session.unsaved) return;
        state.savedVersion = state.version;
        clearBackup();
        if (!mine) setStatus(`Saved at ${timeNow()}`);
      },
      people: () => {
        if (own) showDevices(faces, session.people.length - 1); else void showPeople(faces, session.people, did, goTo);
        others!.keep(session.people);
        pointers!.keep(session.people.map(({ id }) => id));
      },
      note: ({ folder, tags: chosen, answers }) => {
        // Opened on another device: it wants the form's new answers.
        if (answers) { askedForms = 0; void addResponses(); return; }
        state.folder = docFolder({ folder });
        state.tags = docTags({ tags: chosen });
        renderOrganize();
        elsewhere?.justSet('folder', 'tags');
        void saveFiled();
      },
      cursor: (cursor) => {
        const here = () => session.people.some((p) => p.id === cursor.id);
        if (here()) pointers!.show(cursor);
        void others!.moved(cursor, here);
      },
      connection: (up) => {
        faces.classList.toggle('is-away', !up);
        if (!up) pointers!.keep([]);
        setStatus(up ? 'Connected again' : 'Not connected. Your changes are sent once you\'re back online.');
      },
      stopping: () => {
        finishEdit(true);
        closing = true;
        page.classList.add('is-ended');
        setStatus('Editing together is stopping. Saving…');
      },
      ended: (why, unsent) => {
        if (editing) dropEdit();
        page.classList.add('is-ended');
        // What was sent stays with the others, unless it stopped for everyone.
        const lost = unsent || (session.unsaved && (why === 'cap' || why === 'withdrawn' || why === 'broken'));
        writeBackup();
        const last = packedRecord(sheetRecord(new Date().toISOString()));
        if (own) {
          void ownEnded({
            why, lost, unsaved: session.unsaved, page, noun: 'spreadsheet', back: SHEETS_PATH, copy: async () => { life.go(await saveAsOwnCopy(last), true); },
            stillThere: async () => Boolean(await store.getSheet(rkey) ?? await movedTo(store, rkey)),
            aside: () => { clearBackup(); putAside(backupKey, last); }, leaving: () => { state.savedVersion = state.version; },
          });
          return;
        }
        // Opened again, changes kept in this browser go back in if they still fit.
        if (why === 'changed') { life.reload(); return; }
        faces.hidden = true;
        others!.keep([]);
        pointers!.keep([]);
        const record = sheetRecord(new Date().toISOString());
        endedNotice(page, why, { unsaved: lost, back: group!.back, copy: () => openCopy(record), shared: Boolean(shared), noun: 'spreadsheet' });
        setStatus('Editing has stopped here');
      },
    });

    if (together!.leftBehind) {
      const { title, tabs } = together!.leftBehind;
      offerCopy('Changes from an earlier session weren\'t saved, and the spreadsheet has changed since.', { title, workbook: { tabs } });
    }
    const backup = loadBackup();
    if (!backup) return;
    const mine = sheetFrom({ title: sheetTitleOf(backup.record), ...workbookFrom(backup.record.workbook) });
    if (!diff(side!.sheet, mine).length) { clearBackup(); return; }
    // Only onto what they were made on. Otherwise they'd undo someone's work.
    const stamp = String(together!.record?.updatedAt);
    const fits = backup.epoch === session.info!.epoch ? backup.seq === session.seq : session.seq === 0 && (backup.base === stamp || Boolean(backup.bases?.includes(stamp)));
    if (fits && change(() => { state.title = mine.title; workbook.tabs = mine.tabs; })) {
      showTitle();
      setStatus('Restored unsaved changes from this browser — saving…');
    } else {
      clearBackup();
      offerCopy('Changes made in this browser never reached the others, and the spreadsheet has changed since.', backup.record);
    }
  };

  // --- Responses, once it's shared with people ---
  // Before that they're added as it opens (forms/linked.ts). From here others
  // can be writing too, and only its owner can read them, so the first page its
  // owner has open adds them, and goes on doing so.
  const RESPONSES_MS = 2 * 60_000;
  let askedForms = 0;
  let adding = false;
  const mayAdd = () => Boolean((shared?.mine || own?.live) && state.form && !state.deleted && !state.moving && !shut()
    && (!live || (live.connected && live.people.find((p) => p.did === did && p.role === 'editor')?.id === live.tab)));
  const addResponses = async () => {
    if (adding || !mayAdd()) return;
    adding = true;
    askedForms = Date.now();
    try {
      const { responsesFor } = await import('../forms/linked.ts');
      const found = await responsesFor(personal, rkey, state.form!);
      if (!found) return;
      while (editing) await new Promise((resolve) => { window.setTimeout(resolve, 500); });
      await live?.settle();
      if (!mayAdd()) return;
      let result: ReturnType<typeof found.fill> | undefined;
      // Not to be undone: they'd be taken for rows you deleted, and never come back.
      const changed = change(() => { result = found.fill({ tabs: workbook.tabs }); workbook.tabs = result.workbook.tabs; }, [], false);
      if (!result || (!changed && (result.added || result.updated))) return;
      // The form only hears about them once they're saved.
      await live?.settle();
      const seq = live?.seq ?? 0;
      if (unsaved()) await sync(true);
      if (live ? live.info!.savedSeq < seq : unsaved()) return;
      await found.done(result);
      if (result.added) setStatus(`Added ${result.added} new response${result.added === 1 ? '' : 's'}`);
    } catch (error) { setStatus(`New form responses weren't added: ${errorMessage(error)}`); } finally { adding = false; }
  };
  if (shared?.mine || own?.live) {
    // Also while it's hidden: of the tabs its owner has open, that can be the one.
    everyOnPage(() => void addResponses(), RESPONSES_MS);
    onPage(document, 'visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - askedForms > 20_000) void addResponses(); });
  }

  onPage(window, 'beforeunload', (event) => {
    // Together, what the others have is kept, and saved by one of them.
    if (live && !editing && (live.ended || (!live.unsent && !(live.leading && live.alone)))) return;
    if ((unsaved() || editing) && !state.syncing && !state.deleted) { event.preventDefault(); event.returnValue = ''; }
  });
  // Together, live/session.ts says when.
  if (!live) everyOnPage(() => { if (unsaved()) void sync(); }, SYNC_INTERVAL_MS);
  else onPage(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden' && live.leading && unsaved()) void sync(); });
  let versionAt = Date.now();
  everyOnPage(() => {
    if (large && Date.now() - versionAt < LARGE_VERSION_MS) return;
    versionAt = Date.now();
    if (!isTemplate && state.exists && !state.deleted && !state.moving && !versions.saving && (!live || (live.leading && live.connected))) void versions.save('auto');
  }, VERSION_INTERVAL_MS);
  onPage(window, 'pagehide', () => { if (unsaved() && !state.deleted) writeBackup(); });
  try { versions.markSaved(packedWorkbook(JSON.parse(JSON.stringify(contents())) as Record<string, unknown>)); } catch { /* the first auto version captures it */ }

  loaded = true;
  showTitle();
  renderTabs();
  workspace.hidden = false;
  footer.hidden = false;
  grid.render();
  grid.select({ row: 0, col: 0 });
  updateToolbar();
  void offerAside({ key: backupKey, saveCopy: isTemplate ? (record) => saveTemplateCopy(store, 'sheet', record) : saveAsOwnCopy, setStatus, leaving: () => { state.savedVersion = state.version; clearBackup(); } }, setAside);
  if (restoredFromBackup || !state.exists) {
    markDirty();
    void sync();
  } else {
    state.savedVersion = state.version;
  }
  setStatus(restoredFromBackup
    ? 'Restored unsaved changes from this browser — saving…'
    : state.exists ? 'All changes saved' : 'New spreadsheet — it saves automatically');
  if (live) goLive();
  const going = {
    ready: () => !state.deleted && !state.moving && !elsewhere?.stale,
    leaving: () => { if (editing) finishEdit(true); if (unsaved()) writeBackup(); state.savedVersion = state.version; },
  };
  const save = async () => { if (editing) finishEdit(true); if (unsaved()) await sync(true); };
  if (own?.watch) joinWhenOpened(own.watch, { ...going, save });
  // Together or in a group, whatever holds the file does this.
  if (!group && !own?.live) life.saveFirst(async () => { if (state.deleted || state.moving) return; if (elsewhere?.stale && unsaved()) throw elsewhere.error(); await save(); });
  if (own?.live) leaveWhenAlone(own.live.session, going);
  if (!state.exists && !state.title && !importFile) { titleInput.focus(); } else grid.container.focus({ preventScroll: true });
  if (shouldFill(rkey)) goToBlank(false, { tab: 0, row: 0, col: -1 });
  if (importFile) await importInto(importFile).catch((error) => setStatus(`Could not import ${importFile.name}: ${errorMessage(error)}`));
  if (shared?.added) share.open();
  if (own?.live && state.form && !mayAdd()) void own.live.session.tell({ answers: true });
  void addResponses();
}
