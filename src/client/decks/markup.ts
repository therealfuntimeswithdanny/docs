import { isMac, type Menu } from '../editor/chrome.ts';
import { DECKS_PATH } from '../routes.ts';
import { deckCommentsMarkup } from './comments.ts';

// The presentation editor's fixed parts: its menus, and markup. It uses the
// document editor's bar, toolbar, side panel and dialogs, so all look alike.

const FA = 'fa-solid ';
export const DECK_MENUS: Menu[] = [
  { id: 'file', label: 'File', items: [
    { id: 'share', label: 'Share…', icon: `${FA}fa-user-plus` },
    'separator',
    { id: 'moveToFolder', label: 'Move to folder…', icon: `${FA}fa-folder-tree` },
    { id: 'tags', label: 'Tags…', icon: `${FA}fa-tag` },
    'separator',
    { id: 'save', label: 'Save now', shortcut: 'Mod+S', icon: `${FA}fa-floppy-disk` },
    { id: 'saveVersion', label: 'Name this version…', icon: `${FA}fa-bookmark` },
    { id: 'versionHistory', label: 'Version history', shortcut: 'Mod+Alt+Shift+H', icon: `${FA}fa-clock-rotate-left` },
    'separator',
    { id: 'newDeck', label: 'New presentation', icon: `${FA}fa-file-circle-plus` },
    { id: 'makeCopy', label: 'Make a copy', icon: `${FA}fa-copy` },
    { id: 'saveAsTemplate', label: 'Save as template…', icon: `${FA}fa-shapes` },
    { id: 'openDecks', label: 'Open all presentations', icon: `${FA}fa-folder-open` },
    'separator',
    { id: 'import', label: 'Import slides from PowerPoint…', icon: `${FA}fa-file-import` },
    { id: 'download', label: 'Download…', icon: `${FA}fa-download` },
    { id: 'print', label: 'Print…', shortcut: 'Mod+P', icon: `${FA}fa-print` },
    'separator',
    { id: 'pageSetup', label: 'Page size…', icon: `${FA}fa-up-right-and-down-left-from-center` },
    { id: 'rename', label: 'Rename', icon: `${FA}fa-i-cursor` },
    { id: 'delete', label: 'Delete presentation', icon: `${FA}fa-trash` },
  ] },
  { id: 'edit', label: 'Edit', items: [
    { id: 'undo', label: 'Undo', shortcut: 'Mod+Z', icon: `${FA}fa-rotate-left` },
    { id: 'redo', label: 'Redo', shortcut: isMac ? 'Mod+Shift+Z' : 'Mod+Y', icon: `${FA}fa-rotate-right` },
    'separator',
    { id: 'cut', label: 'Cut', shortcut: 'Mod+X', icon: `${FA}fa-scissors` },
    { id: 'copy', label: 'Copy', shortcut: 'Mod+C', icon: `${FA}fa-copy` },
    { id: 'paste', label: 'Paste', shortcut: 'Mod+V', icon: `${FA}fa-paste` },
    { id: 'duplicate', label: 'Duplicate', shortcut: 'Mod+D', icon: `${FA}fa-clone` },
    { id: 'remove', label: 'Delete', shortcut: 'Delete', icon: `${FA}fa-trash` },
    'separator',
    { id: 'copyLook', label: 'Copy how it looks', shortcut: 'Mod+Alt+C', icon: `${FA}fa-paint-roller` },
    { id: 'pasteLook', label: 'Paste how it looks', shortcut: 'Mod+Alt+V' },
    'separator',
    { id: 'selectAll', label: 'Select all', shortcut: 'Mod+A' },
    { id: 'find', label: 'Find and replace', shortcut: 'Mod+F', icon: `${FA}fa-magnifying-glass` },
    { id: 'nextBlank', label: 'Next [blank]', icon: `${FA}fa-pen` },
  ] },
  { id: 'view', label: 'View', items: [
    { id: 'present', label: 'Present from the start', shortcut: 'Mod+Shift+F5', icon: `${FA}fa-play` },
    { id: 'presentHere', label: 'Present from this slide', shortcut: 'Mod+F5' },
    { id: 'presenter', label: 'Presenter view', icon: `${FA}fa-person-chalkboard` },
    'separator',
    { id: 'zoomFit', label: 'Fit the slide', shortcut: 'Mod+0', icon: `${FA}fa-expand` },
    { id: 'zoomIn', label: 'Zoom in', shortcut: 'Mod+=' },
    { id: 'zoomOut', label: 'Zoom out', shortcut: 'Mod+-' },
    'separator',
    { id: 'notes', label: 'Speaker notes' },
    { id: 'rulers', label: 'Rulers' },
    { id: 'guides', label: 'Guides' },
    { id: 'grid', label: 'Grid' },
    { id: 'clearGuides', label: 'Remove all guides' },
    'separator',
    { id: 'panel:layers', label: 'On this slide', icon: `${FA}fa-layer-group` },
    { id: 'master', label: 'Master and layouts', icon: `${FA}fa-object-group` },
  ] },
  { id: 'insert', label: 'Insert', items: [
    { id: 'textBox', label: 'Text box', shortcut: 'T', icon: `${FA}fa-font` },
    { id: 'image', label: 'Picture…', icon: `${FA}fa-image` },
    { id: 'shape', label: 'Shape…', icon: `${FA}fa-shapes` },
    { id: 'icon', label: 'Icon…', icon: 'fa-brands fa-font-awesome' },
    { id: 'line', label: 'Line', shortcut: 'L', icon: `${FA}fa-slash` },
    { id: 'arrow', label: 'Arrow', icon: `${FA}fa-arrow-right-long` },
    { id: 'elbow', label: 'Connector with corners', icon: `${FA}fa-turn-up` },
    { id: 'curve', label: 'Curved connector', icon: `${FA}fa-bezier-curve` },
    'separator',
    { id: 'table', label: 'Table…', icon: `${FA}fa-table` },
    { id: 'chart', label: 'Chart…', icon: `${FA}fa-chart-column` },
    { id: 'sheetChart', label: 'Chart from AT Sheets…', icon: `${FA}fa-table-list` },
    { id: 'diagram', label: 'Diagram…', icon: `${FA}fa-diagram-project` },
    'separator',
    { id: 'video', label: 'Video…', icon: `${FA}fa-film` },
    { id: 'audio', label: 'Sound…', icon: `${FA}fa-volume-high` },
    { id: 'youtube', label: 'YouTube video…', icon: 'fa-brands fa-youtube' },
    'separator',
    { id: 'pen', label: 'Draw with a pen', shortcut: 'P', icon: `${FA}fa-pen` },
    { id: 'marker', label: 'Highlighter', icon: `${FA}fa-highlighter` },
    { id: 'polygon', label: 'Shape from corners', icon: `${FA}fa-draw-polygon` },
    'separator',
    { id: 'link', label: 'Link…', shortcut: 'Mod+K', icon: `${FA}fa-link` },
    { id: 'newSlide', label: 'New slide', shortcut: 'Ctrl+M', icon: `${FA}fa-plus` },
  ] },
  { id: 'format', label: 'Format', items: [
    { id: 'panel:format', label: 'Format options', icon: `${FA}fa-sliders` },
    { id: 'panel:design', label: 'Theme and background', icon: `${FA}fa-palette` },
    'separator',
    { id: 'bold', label: 'Bold', shortcut: 'Mod+B', icon: `${FA}fa-bold` },
    { id: 'italic', label: 'Italic', shortcut: 'Mod+I', icon: `${FA}fa-italic` },
    { id: 'underline', label: 'Underline', shortcut: 'Mod+U', icon: `${FA}fa-underline` },
    { id: 'strike', label: 'Strikethrough', shortcut: 'Mod+Shift+X', icon: `${FA}fa-strikethrough` },
    { id: 'sup', label: 'Superscript', shortcut: 'Mod+.', icon: `${FA}fa-superscript` },
    { id: 'sub', label: 'Subscript', shortcut: 'Mod+,', icon: `${FA}fa-subscript` },
    'separator',
    { id: 'alignLeft', label: 'Align left', shortcut: 'Mod+Shift+L', icon: `${FA}fa-align-left` },
    { id: 'alignCenter', label: 'Center', shortcut: 'Mod+Shift+E', icon: `${FA}fa-align-center` },
    { id: 'alignRight', label: 'Align right', shortcut: 'Mod+Shift+R', icon: `${FA}fa-align-right` },
    { id: 'alignJustify', label: 'Justify', shortcut: 'Mod+Shift+J', icon: `${FA}fa-align-justify` },
    'separator',
    { id: 'bullets', label: 'Bulleted list', shortcut: 'Mod+Shift+8', icon: `${FA}fa-list-ul` },
    { id: 'numbers', label: 'Numbered list', shortcut: 'Mod+Shift+7', icon: `${FA}fa-list-ol` },
    { id: 'indent', label: 'Increase indent', shortcut: 'Mod+]', icon: `${FA}fa-indent` },
    { id: 'outdent', label: 'Decrease indent', shortcut: 'Mod+[', icon: `${FA}fa-outdent` },
    'separator',
    { id: 'clearFormat', label: 'Clear formatting', shortcut: 'Mod+\\', icon: `${FA}fa-text-slash` },
  ] },
  { id: 'slide', label: 'Slide', items: [
    { id: 'newSlide', label: 'New slide', shortcut: 'Ctrl+M', icon: `${FA}fa-plus` },
    { id: 'newSlideLayout', label: 'New slide with layout…' },
    { id: 'duplicateSlide', label: 'Duplicate slide', icon: `${FA}fa-clone` },
    { id: 'deleteSlide', label: 'Delete slide', icon: `${FA}fa-trash` },
    { id: 'skipSlide', label: 'Skip slide', icon: `${FA}fa-eye-slash` },
    'separator',
    { id: 'slideUp', label: 'Move slide up', shortcut: 'Mod+↑' },
    { id: 'slideDown', label: 'Move slide down', shortcut: 'Mod+↓' },
    { id: 'slideFirst', label: 'Move slide to the beginning' },
    { id: 'slideLast', label: 'Move slide to the end' },
    'separator',
    { id: 'layout', label: 'Change layout…', icon: `${FA}fa-table-columns` },
    { id: 'resetSlide', label: 'Reset to the layout', icon: `${FA}fa-arrow-rotate-left` },
    { id: 'panel:design', label: 'Theme and background', icon: `${FA}fa-palette` },
    { id: 'panel:animate', label: 'Transition', icon: `${FA}fa-wand-magic-sparkles` },
    { id: 'loop', label: 'Repeat the presentation' },
  ] },
  { id: 'arrange', label: 'Arrange', items: [
    { id: 'front', label: 'Bring to front', shortcut: 'Mod+Shift+↑' },
    { id: 'forward', label: 'Bring forward' },
    { id: 'backward', label: 'Send backward' },
    { id: 'back', label: 'Send to back', shortcut: 'Mod+Shift+↓' },
    'separator',
    { id: 'left', label: 'Line up left edges', icon: `${FA}fa-align-left` },
    { id: 'center', label: 'Line up centers' },
    { id: 'right', label: 'Line up right edges', icon: `${FA}fa-align-right` },
    { id: 'top', label: 'Line up tops' },
    { id: 'middle', label: 'Line up middles' },
    { id: 'bottom', label: 'Line up bottoms' },
    { id: 'spreadX', label: 'Space out across' },
    { id: 'spreadY', label: 'Space out down' },
    { id: 'centerX', label: 'Center on the slide, across' },
    { id: 'centerY', label: 'Center on the slide, down' },
    'separator',
    { id: 'turnRight', label: 'Turn right 90°', icon: `${FA}fa-rotate-right` },
    { id: 'turnLeft', label: 'Turn left 90°', icon: `${FA}fa-rotate-left` },
    { id: 'flipX', label: 'Flip left to right' },
    { id: 'flipY', label: 'Flip top to bottom' },
    'separator',
    { id: 'group', label: 'Group', shortcut: 'Mod+Alt+G', icon: `${FA}fa-object-group` },
    { id: 'ungroup', label: 'Ungroup', shortcut: 'Mod+Alt+Shift+G', icon: `${FA}fa-object-ungroup` },
    { id: 'lock', label: 'Lock', icon: `${FA}fa-lock` },
    { id: 'panel:animate', label: 'Animate', icon: `${FA}fa-wand-magic-sparkles` },
  ] },
  { id: 'tools', label: 'Tools', items: [
    { id: 'spelling', label: 'Check spelling and grammar', icon: `${FA}fa-spell-check` },
    { id: 'spellNext', label: 'Next spelling problem', shortcut: 'F7' },
    'separator',
    { id: 'updateCharts', label: 'Update charts from AT Sheets', icon: `${FA}fa-rotate` },
    'separator',
    { id: 'shortcuts', label: 'Keyboard shortcuts', shortcut: 'Mod+/', icon: 'fa-regular fa-keyboard' },
  ] },
];

export const DECK_SHORTCUTS: Array<[string, string]> = [
  ['New slide', 'Ctrl+M'], ['Duplicate', 'Mod+D'], ['Delete', 'Delete'], ['Undo / redo', `Mod+Z / ${isMac ? 'Mod+Shift+Z' : 'Mod+Y'}`], ['Cut / copy / paste', 'Mod+X / Mod+C / Mod+V'], ['Copy / paste how it looks', 'Mod+Alt+C / Mod+Alt+V'],
  ['Select everything on the slide', 'Mod+A'], ['Next / previous thing on the slide', 'Tab / Shift+Tab'], ['Type in what’s selected', 'Enter / F2'], ['Stop typing, then deselect', 'Esc'],
  ['Move / move a little', '↑↓←→ / Shift+↑↓←→'], ['Keep the shape while resizing', 'Shift+drag'], ['Resize from the middle', 'Alt+drag'], ['Copy by dragging', 'Alt+drag'], ['Don’t snap while dragging', isMac ? 'Mod+drag' : 'Ctrl+drag'],
  ['Bring to front / send to back', 'Mod+Shift+↑ / Mod+Shift+↓'], ['Group / ungroup', 'Mod+Alt+G / Mod+Alt+Shift+G'], ['Text box / line / pen', 'T / L / P'], ['Rectangle / oval', 'R / O'], ['Bold / italic / underline', 'Mod+B / Mod+I / Mod+U'],
  ['Larger / smaller text', 'Mod+Shift+> / Mod+Shift+<'], ['Bulleted / numbered list', 'Mod+Shift+8 / Mod+Shift+7'], ['Link', 'Mod+K'], ['Previous / next slide', 'PageUp / PageDown'], ['Move slide up / down', 'Mod+↑ / Mod+↓'],
  ['Zoom in / out / fit', 'Mod+= / Mod+- / Mod+0'], ['Find and replace', 'Mod+F'], ['Present from the start / from here', 'Mod+Shift+F5 / Mod+F5'], ['While presenting: laser / pen / all slides', 'L / D / G'], ['While presenting: black / white screen', 'B / W'],
  ['Save now', 'Mod+S'], ['Version history', 'Mod+Alt+Shift+H'], ['Keyboard shortcuts', 'Mod+/'],
];

const tool = (action: string, icon: string, label: string, extra = '') => `<button type="button" data-action="${action}" title="${label}" aria-label="${label}"${extra}><i class="${icon.includes(' ') ? icon : `fa-solid ${icon}`}" aria-hidden="true"></i></button>`;
const sep = '<span class="doc-toolbar__sep" aria-hidden="true"></span>';
const pressed = ' aria-pressed="false"';
const SIZES = [8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 60, 72, 96, 120, 160];

export const deckMarkup = (shareDialog: string) => `
<section class="doc-editor deck-editor" data-doc-editor aria-labelledby="deck-editor-title">
  <h1 id="deck-editor-title" class="visually-hidden">Edit presentation</h1>
  <header class="doc-bar">
    <a class="doc-bar__home" href="${DECKS_PATH}" title="All presentations" aria-label="All presentations"><i class="fa-solid fa-person-chalkboard" aria-hidden="true"></i></a>
    <div class="doc-bar__main">
      <div class="doc-bar__title-row">
        <input class="doc-bar__title" data-deck-title type="text" placeholder="Untitled presentation" aria-label="Presentation title" autocomplete="off" spellcheck="false">
        <button type="button" class="doc-bar__folder" data-action="moveToFolder" data-doc-folder aria-haspopup="dialog" title="Move to folder" aria-label="Move to folder"><i class="fa-regular fa-folder" aria-hidden="true"></i><span data-doc-folder-name hidden></span></button>
        <span class="doc-bar__tags" data-doc-tags></span>
        <button type="button" class="doc-bar__tag-add" data-action="tags" data-doc-tag-button aria-haspopup="dialog" title="Tags" aria-label="Tags"><i class="fa-solid fa-tag" aria-hidden="true"></i></button>
        <span class="doc-bar__private" data-doc-visibility title="Only you can open this presentation. It is stored in a private space on your account."><i class="fa-solid fa-lock" aria-hidden="true"></i> Private</span>
        <span class="doc-bar__status" data-doc-status role="status" aria-live="polite">Loading…</span>
      </div>
      <nav class="doc-menubar" data-doc-menubar aria-label="Presentation menus"></nav>
    </div>
    <div class="doc-bar__actions">
      <button type="button" class="doc-bar__icon" data-action="versionHistory" aria-pressed="false" title="Version history" aria-label="Version history"><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i></button>
      <span class="deck-present" data-deck-present><button type="button" class="deck-present__main" data-action="presentHere" title="Present from this slide"><i class="fa-solid fa-play" aria-hidden="true"></i> <span>Present</span></button><button type="button" class="deck-present__more" data-action="presentMenu" aria-haspopup="menu" title="More ways to present" aria-label="More ways to present"><i class="fa-solid fa-caret-down" aria-hidden="true"></i></button></span>
      <button type="button" class="doc-bar__share" data-action="templateDone" data-deck-template-done title="Save and go back to the template" hidden><i class="fa-solid fa-check" aria-hidden="true"></i> Done</button>
      <button type="button" class="doc-bar__icon doc-bar__comments" data-action="comments" data-doc-comments-button hidden aria-pressed="false" title="Comments" aria-label="Comments"><i class="fa-regular fa-comment" aria-hidden="true"></i><span class="doc-bar__badge" data-doc-comments-count hidden></span></button>
      <button type="button" class="doc-bar__share" data-action="share" title="Share" aria-haspopup="dialog"><i class="fa-solid fa-lock" data-doc-share-icon aria-hidden="true"></i> Share</button>
      <button type="button" class="doc-bar__avatar" data-doc-account aria-label="Account"><img data-doc-avatar alt="" hidden><i class="fa-solid fa-circle-user" data-doc-avatar-placeholder aria-hidden="true"></i></button>
    </div>
  </header>
  <div class="doc-toolbar-wrap">
    <div class="doc-toolbar" role="toolbar" aria-label="Slide tools" data-doc-toolbar>
      ${tool('newSlide', 'fa-plus', 'New slide', ' data-shortcut="Ctrl+M"')}${tool('newSlideLayout', 'fa-caret-down', 'New slide with layout', ' class="deck-tool--narrow" aria-haspopup="dialog"')}
      ${sep}
      ${tool('undo', 'fa-rotate-left', 'Undo', ' data-shortcut="Mod+Z"')}
      ${tool('redo', 'fa-rotate-right', 'Redo', ' data-shortcut="Mod+Y"')}
      ${tool('copyLook', 'fa-paint-roller', 'Copy how it looks, then click something to use it there', pressed)}
      <select class="doc-toolbar__select deck-tool--zoom" data-deck-zoom aria-label="Zoom" title="Zoom"><option value="fit">Fit</option>${[25, 50, 75, 100, 150, 200].map((z) => `<option value="${z}">${z}%</option>`).join('')}<option value="now" hidden></option></select>
      ${sep}
      ${tool('select', 'fa-arrow-pointer', 'Select', ' aria-pressed="true"')}
      ${tool('textBox', 'fa-font', 'Text box', `${pressed} data-shortcut="T"`)}
      ${tool('image', 'fa-image', 'Picture')}
      ${tool('shape', 'fa-shapes', 'Shape', `${pressed} aria-haspopup="dialog"`)}
      ${tool('icon', 'fa-brands fa-font-awesome', 'Icon', ' aria-haspopup="dialog"')}
      ${tool('lines', 'fa-slash', 'Lines and connectors', `${pressed} aria-haspopup="dialog"`)}
      ${tool('draw', 'fa-pen', 'Draw', `${pressed} aria-haspopup="dialog" data-shortcut="P"`)}
      ${tool('table', 'fa-table', 'Table', ' aria-haspopup="dialog"')}
      ${tool('chart', 'fa-chart-column', 'Chart', ' aria-haspopup="dialog"')}
      ${tool('diagram', 'fa-diagram-project', 'Diagram', ' aria-haspopup="dialog"')}
      ${tool('media', 'fa-film', 'Video and sound', ' aria-haspopup="menu"')}
      <span class="doc-toolbar__group" data-for="look" hidden>${sep}
        <button type="button" class="sheet-color" data-action="fillColor" title="Fill color" aria-label="Fill color" aria-haspopup="dialog"><i class="fa-solid fa-fill-drip" aria-hidden="true"></i><span class="sheet-color__bar" data-deck-fill-bar></span></button>
        <button type="button" class="sheet-color" data-action="lineColor" title="Outline color" aria-label="Outline color" aria-haspopup="dialog"><i class="fa-solid fa-pen-ruler" aria-hidden="true"></i><span class="sheet-color__bar" data-deck-line-bar></span></button>
      </span>
      <span class="doc-toolbar__group" data-for="text" hidden>${sep}
        <button type="button" class="sheet-font-button" data-deck-font aria-haspopup="listbox" aria-expanded="false" title="Font"><span data-deck-font-name>Lato</span><i class="fa-solid fa-caret-down" aria-hidden="true"></i></button>
        ${tool('googleFonts', 'fa-brands fa-google', 'Search Google Fonts')}
        <span class="sheet-size" role="group" aria-label="Text size">${tool('sizeDown', 'fa-minus', 'Smaller text', ' data-shortcut="Mod+Shift+<"')}<input class="sheet-size__select deck-size" data-deck-size list="deck-sizes" inputmode="decimal" aria-label="Text size" title="Text size"><datalist id="deck-sizes">${SIZES.map((s) => `<option value="${s}"></option>`).join('')}</datalist>${tool('sizeUp', 'fa-plus', 'Larger text', ' data-shortcut="Mod+Shift+>"')}</span>
        ${tool('bold', 'fa-bold', 'Bold', `${pressed} data-shortcut="Mod+B"`)}${tool('italic', 'fa-italic', 'Italic', `${pressed} data-shortcut="Mod+I"`)}${tool('underline', 'fa-underline', 'Underline', `${pressed} data-shortcut="Mod+U"`)}
        <button type="button" class="sheet-color" data-action="textColor" title="Text color" aria-label="Text color" aria-haspopup="dialog"><i class="fa-solid fa-font" aria-hidden="true"></i><span class="sheet-color__bar" data-deck-text-bar></span></button>
        <button type="button" class="sheet-color" data-action="highlight" title="Highlight color" aria-label="Highlight color" aria-haspopup="dialog"><i class="fa-solid fa-highlighter" aria-hidden="true"></i><span class="sheet-color__bar" data-deck-hl-bar></span></button>
        ${tool('link', 'fa-link', 'Link', ' data-shortcut="Mod+K"')}
        ${tool('alignLeft', 'fa-align-left', 'Align left', pressed)}${tool('alignCenter', 'fa-align-center', 'Center', pressed)}${tool('alignRight', 'fa-align-right', 'Align right', pressed)}
        ${tool('bullets', 'fa-list-ul', 'Bulleted list', pressed)}${tool('numbers', 'fa-list-ol', 'Numbered list', pressed)}
      </span>
      <span class="doc-toolbar__spacer" aria-hidden="true"></span>
      <button type="button" class="deck-tool--words" data-action="layout" aria-haspopup="dialog" title="Change layout"><i class="fa-solid fa-table-columns" aria-hidden="true"></i><span>Layout</span></button>
      <button type="button" class="deck-tool--words" data-action="panel:design" aria-pressed="false" title="Theme and background"><i class="fa-solid fa-palette" aria-hidden="true"></i><span>Theme</span></button>
      <button type="button" class="deck-tool--words" data-action="panel:animate" aria-pressed="false" title="Transition and animations"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i><span>Animate</span></button>
      <button type="button" class="deck-tool--words" data-action="panel:format" aria-pressed="false" title="Format options"><i class="fa-solid fa-sliders" aria-hidden="true"></i><span>Format</span></button>
    </div>
  </div>
  <div class="doc-find deck-find" data-find-bar hidden role="search" aria-label="Find in presentation">
    <div class="doc-find__row">
      <input type="search" data-find-input placeholder="Find in slides and notes" aria-label="Find" autocomplete="off">
      <span class="doc-find__count" data-find-count aria-live="polite"></span>
      <button type="button" data-find-prev title="Previous match" aria-label="Previous match"><i class="fa-solid fa-chevron-up" aria-hidden="true"></i></button>
      <button type="button" data-find-next title="Next match" aria-label="Next match"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button>
      <button type="button" data-find-close title="Close" aria-label="Close find"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
    </div>
    <div class="doc-find__row"><input type="text" data-replace-input placeholder="Replace with" aria-label="Replace with" autocomplete="off"><button type="button" class="doc-find__text" data-replace-one>Replace</button><button type="button" class="doc-find__text" data-replace-all>All</button></div>
    <label class="doc-find__case"><input type="checkbox" data-find-case> Match case</label>
  </div>
  <div class="deck-body" data-doc-workspace hidden>
    <div class="deck-master-bar" data-deck-master-bar hidden><span>You’re editing the master and layouts. What you change here shows on every slide that uses them.</span><button type="button" class="button" data-action="newLayout"><i class="fa-solid fa-plus" aria-hidden="true"></i> New layout</button><button type="button" class="button button--primary" data-action="masterDone">Back to slides</button></div>
    <div class="deck-film" data-deck-film role="listbox" aria-label="Slides" aria-multiselectable="true" tabindex="0"></div>
    <div class="deck-stage-area">
      <div class="deck-main" data-deck-canvas tabindex="0" role="application" aria-label="Slide. Tab goes from one thing to the next, the arrow keys move it, and Enter types in it."></div>
      <div class="deck-notes" data-deck-notes><div class="deck-notes__grip" data-deck-notes-grip role="separator" aria-orientation="horizontal" aria-label="Notes height" tabindex="0"></div><textarea data-deck-notes-text placeholder="Click to add speaker notes" aria-label="Speaker notes" maxlength="50000"></textarea></div>
    </div>
    <div class="doc-version-viewer deck-version-viewer" data-version-viewer hidden>
      <div class="doc-version-viewer__bar"><span class="doc-version-viewer__title" data-version-viewer-title></span><button type="button" class="doc-bar__primary" data-version-restore><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i> Restore this version</button><button type="button" class="doc-bar__icon" data-version-viewer-close title="Back to editing" aria-label="Back to editing"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
      <div class="deck-version-viewer__body" data-version-viewer-body></div>
    </div>
    <aside class="doc-side deck-panel" data-deck-panel hidden aria-label="Options"></aside>
    <aside class="doc-side doc-versions" data-doc-versions hidden aria-labelledby="doc-versions-title">
      <div class="doc-side__header"><h2 id="doc-versions-title">Version history</h2><button type="button" class="doc-bar__icon" data-version-close title="Close" aria-label="Close version history"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
      <button type="button" class="button doc-versions__save" data-action="saveVersion"><i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Save a named version</button>
      <p class="doc-side__hint">A version is saved about every minute while you work. Versions are private, like the presentation.</p>
      <p class="doc-side__hint" data-version-status role="status" aria-live="polite"></p>
      <div class="doc-versions__list" data-version-list></div>
    </aside>
  </div>${deckCommentsMarkup}
  <div class="deck-small" data-deck-small hidden></div>
  <section class="doc-gate" data-doc-gate hidden aria-labelledby="doc-gate-title"><h2 id="doc-gate-title">This presentation couldn’t be opened</h2><p data-doc-gate-message></p><p><a class="button" href="${DECKS_PATH}">Back to your presentations</a></p></section>
  <input type="file" data-deck-import accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation" hidden>
  <input type="file" data-deck-image accept="image/*" multiple hidden>
  <input type="file" data-deck-media hidden>
${shareDialog}
  <dialog class="doc-dialog" data-shortcuts-dialog aria-labelledby="deck-shortcuts-title"><div class="doc-dialog__card"><h1 id="deck-shortcuts-title">Keyboard shortcuts</h1><dl class="doc-dialog__list" data-shortcut-list></dl><div class="doc-dialog__actions"><button type="button" class="button" data-dialog-close>Close</button></div></div></dialog>
  <dialog class="doc-dialog sheet-functions sheet-fonts" data-fonts-dialog aria-labelledby="deck-fonts-title"><div class="doc-dialog__card"><h1 id="deck-fonts-title">Google Fonts</h1><input type="search" class="sheet-functions__search" data-fonts-search placeholder="Search fonts" aria-label="Search fonts" autocomplete="off"><p class="doc-side__hint" data-fonts-status role="status"></p><ul class="sheet-functions__list" data-fonts-list></ul><p class="doc-side__hint">Previews and the fonts you use load from Google Fonts.</p><div class="doc-dialog__actions"><button type="button" class="button" data-dialog-close>Close</button></div></div></dialog>
</section>`;
