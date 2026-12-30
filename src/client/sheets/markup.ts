// The spreadsheet editor's static markup. It reuses the document editor's
// bar, toolbar, side panel and dialogs, so the two look and work alike.
import { shareDialogFor } from '../editor/share.ts';
import { chartPanelMarkup } from './chartPanel.ts';
import { sheetCommentsMarkup } from './comments.ts';
import { FONT_SIZES } from './model.ts';
import { SHEETS_PATH } from '../routes.ts';

const button = (action: string, icon: string, label: string, extra = '') =>
  `<button type="button" data-action="${action}" title="${label}" aria-label="${label}"${extra}><i class="${icon}" aria-hidden="true"></i></button>`;

export const sheetMarkup = `
<section class="doc-editor sheet-editor" data-doc-editor aria-labelledby="sheet-editor-title">
  <h1 id="sheet-editor-title" class="visually-hidden">Edit spreadsheet</h1>
  <header class="doc-bar">
    <a class="doc-bar__home" href="${SHEETS_PATH}" title="All spreadsheets" aria-label="All spreadsheets"><i class="fa-solid fa-table" aria-hidden="true"></i></a>
    <div class="doc-bar__main">
      <div class="doc-bar__title-row">
        <input class="doc-bar__title" data-sheet-title type="text" placeholder="Untitled spreadsheet" aria-label="Spreadsheet title" autocomplete="off" spellcheck="false">
        <button type="button" class="doc-bar__folder" data-action="moveToFolder" data-doc-folder aria-haspopup="dialog" title="Move to folder" aria-label="Move to folder"><i class="fa-regular fa-folder" aria-hidden="true"></i><span data-doc-folder-name hidden></span></button>
        <span class="doc-bar__tags" data-doc-tags></span>
        <button type="button" class="doc-bar__tag-add" data-action="tags" data-doc-tag-button aria-haspopup="dialog" title="Tags" aria-label="Tags"><i class="fa-solid fa-tag" aria-hidden="true"></i></button>
        <span class="doc-bar__private" data-doc-visibility title="Only you can read this spreadsheet. It is stored in a private space on your account."><i class="fa-solid fa-lock" aria-hidden="true"></i> Private</span>
        <span class="doc-bar__status" data-doc-status role="status" aria-live="polite">Loading…</span>
      </div>
      <nav class="doc-menubar" data-doc-menubar aria-label="Spreadsheet menus"></nav>
    </div>
    <div class="doc-bar__actions">
      <button type="button" class="doc-bar__icon" data-action="versionHistory" aria-pressed="false" title="Version history" aria-label="Version history"><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i></button>
      <button type="button" class="doc-bar__share" data-action="templateDone" data-sheet-template-done title="Save and go back to the template" hidden><i class="fa-solid fa-check" aria-hidden="true"></i> Done</button>
      <button type="button" class="doc-bar__icon doc-bar__comments" data-action="comments" data-doc-comments-button hidden aria-pressed="false" title="Comments" aria-label="Comments"><i class="fa-regular fa-comment" aria-hidden="true"></i><span class="doc-bar__badge" data-doc-comments-count hidden></span></button>
      <button type="button" class="doc-bar__share" data-action="share" title="Share" aria-haspopup="dialog"><i class="fa-solid fa-lock" data-doc-share-icon aria-hidden="true"></i> Share</button>
      <button type="button" class="doc-bar__avatar" data-doc-account aria-label="Account"><img data-doc-avatar alt="" hidden><i class="fa-solid fa-circle-user" data-doc-avatar-placeholder aria-hidden="true"></i></button>
    </div>
  </header>
  <div class="doc-toolbar-wrap">
    <div class="doc-toolbar" role="toolbar" aria-label="Formatting" data-doc-toolbar>
      ${button('undo', 'fa-solid fa-rotate-left', 'Undo', ' data-shortcut="Mod+Z"')}
      ${button('redo', 'fa-solid fa-rotate-right', 'Redo', ' data-shortcut="Mod+Y"')}
      <span class="doc-toolbar__sep" aria-hidden="true"></span>
      ${button('fmtCurrency', 'fa-solid fa-dollar-sign', 'Format as currency', ' aria-pressed="false" data-shortcut="Mod+Shift+4"')}
      ${button('fmtPercent', 'fa-solid fa-percent', 'Format as percent', ' aria-pressed="false" data-shortcut="Mod+Shift+5"')}
      <button type="button" data-action="decimalsLess" title="Fewer decimal places" aria-label="Fewer decimal places" class="sheet-toolbar__text">.0<i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button>
      <button type="button" data-action="decimalsMore" title="More decimal places" aria-label="More decimal places" class="sheet-toolbar__text">.00<i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button>
      <select class="doc-toolbar__select sheet-toolbar__format" data-sheet-format aria-label="Number format" title="Number format">
        <option value="auto">Automatic</option>
        <option value="number">Number</option>
        <option value="currency">Currency</option>
        <option value="percent">Percent</option>
        <option value="date">Date</option>
        <option value="datetime">Date and time</option>
        <option value="time">Time</option>
        <option value="text">Plain text</option>
      </select>
      <span class="doc-toolbar__sep" aria-hidden="true"></span>
      <button type="button" class="sheet-font-button" data-sheet-font aria-haspopup="listbox" aria-expanded="false" title="Font"><span data-sheet-font-name>Arial</span><i class="fa-solid fa-caret-down" aria-hidden="true"></i></button>
      ${button('googleFonts', 'fa-brands fa-google', 'Search Google Fonts')}
      <span class="doc-toolbar__sep" aria-hidden="true"></span>
      <span class="sheet-size" role="group" aria-label="Font size">
        ${button('sizeDown', 'fa-solid fa-minus', 'Decrease font size')}
        <select class="sheet-size__select" data-sheet-size aria-label="Font size" title="Font size">
          ${FONT_SIZES.map((size) => `<option${size === 10 ? ' selected' : ''}>${size}</option>`).join('')}
        </select>
        ${button('sizeUp', 'fa-solid fa-plus', 'Increase font size')}
      </span>
      <span class="doc-toolbar__sep" aria-hidden="true"></span>
      ${button('bold', 'fa-solid fa-bold', 'Bold', ' aria-pressed="false" data-shortcut="Mod+B"')}
      ${button('italic', 'fa-solid fa-italic', 'Italic', ' aria-pressed="false" data-shortcut="Mod+I"')}
      ${button('underline', 'fa-solid fa-underline', 'Underline', ' aria-pressed="false" data-shortcut="Mod+U"')}
      ${button('strike', 'fa-solid fa-strikethrough', 'Strikethrough', ' aria-pressed="false" data-shortcut="Mod+Shift+X"')}
      <label class="sheet-color" title="Text color"><i class="fa-solid fa-font" aria-hidden="true"></i><span class="sheet-color__bar" data-sheet-color-bar></span><input type="color" data-sheet-color value="#000000" aria-label="Text color"></label>
      <label class="sheet-color" title="Fill color"><i class="fa-solid fa-fill-drip" aria-hidden="true"></i><span class="sheet-color__bar" data-sheet-fill-bar></span><input type="color" data-sheet-fill value="#fff2a8" aria-label="Fill color"></label>
      <span class="doc-toolbar__sep" aria-hidden="true"></span>
      ${button('alignLeft', 'fa-solid fa-align-left', 'Align left', ' aria-pressed="false"')}
      ${button('alignCenter', 'fa-solid fa-align-center', 'Align center', ' aria-pressed="false"')}
      ${button('alignRight', 'fa-solid fa-align-right', 'Align right', ' aria-pressed="false"')}
      ${button('wrap', 'fa-solid fa-arrow-turn-down', 'Wrap text to the width of its column', ' aria-pressed="false"')}
      ${button('borders', 'fa-solid fa-border-all', 'Borders', ' aria-haspopup="dialog"')}
      ${button('toggleMerge', 'fa-solid fa-arrows-left-right-to-line', 'Merge or unmerge cells', ' aria-pressed="false" hidden data-shortcut="Mod+Alt+Shift+M"')}
      <span class="doc-toolbar__sep" aria-hidden="true"></span>
      ${button('freezeRow', 'fa-solid fa-snowflake', 'Freeze rows up to the selected row (again to unfreeze)', ' aria-pressed="false"')}
      ${button('sortAsc', 'fa-solid fa-arrow-down-a-z', 'Sort by this column, A to Z')}
      ${button('sortDesc', 'fa-solid fa-arrow-down-z-a', 'Sort by this column, Z to A')}
      ${button('filter', 'fa-solid fa-filter', 'Filter rows by their columns', ' aria-pressed="false" data-shortcut="Mod+Shift+L"')}
      ${button('icon', 'fa-brands fa-font-awesome', 'Put an icon in the cell')}
      ${button('insertChart', 'fa-solid fa-chart-column', 'Insert a chart')}
      ${button('functions', 'fa-solid fa-square-root-variable', 'Insert a function')}
      ${button('clearFormat', 'fa-solid fa-text-slash', 'Clear formatting', ' data-shortcut="Mod+\\\\"')}
      <span class="doc-toolbar__spacer" aria-hidden="true"></span>
      ${button('showFormulas', 'fa-solid fa-code', 'Show formulas', ' aria-pressed="false" data-shortcut="Mod+`"')}
      ${button('shortcuts', 'fa-regular fa-keyboard', 'Keyboard shortcuts', ' data-shortcut="Mod+/"')}
    </div>
  </div>
  <div class="sheet-formula" data-sheet-formula-row>
    <input class="sheet-formula__name" data-sheet-name-box aria-label="Selected cell (type a cell or range, like B4 or A1:C10, to go there)" title="Selected cell. Type a cell or range to go there." autocomplete="off" spellcheck="false">
    <span class="sheet-formula__fx" aria-hidden="true"><i>fx</i></span>
    <textarea class="sheet-formula__input" data-sheet-formula rows="1" aria-label="Cell contents" autocomplete="off" spellcheck="false"></textarea>
  </div>
  <div class="doc-find sheet-find" data-find-bar hidden role="search" aria-label="Find in sheet">
    <div class="doc-find__row">
      <input type="search" data-find-input placeholder="Find in this sheet" aria-label="Find" autocomplete="off">
      <span class="doc-find__count" data-find-count aria-live="polite"></span>
      <button type="button" data-find-prev title="Previous match" aria-label="Previous match"><i class="fa-solid fa-chevron-up" aria-hidden="true"></i></button>
      <button type="button" data-find-next title="Next match" aria-label="Next match"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button>
      <button type="button" data-find-close title="Close" aria-label="Close find"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
    </div>
    <div class="doc-find__row">
      <input type="text" data-replace-input placeholder="Replace with" aria-label="Replace with" autocomplete="off">
      <button type="button" class="doc-find__text" data-replace-one>Replace</button>
      <button type="button" class="doc-find__text" data-replace-all>All</button>
    </div>
    <label class="doc-find__case"><input type="checkbox" data-find-case> Match case</label>
  </div>
  <div class="sheet-body doc-workspace" data-doc-workspace hidden>
    <div class="sheet-grid-box" data-sheet-grid aria-label="Cells"></div>
    <ul class="sheet-suggest" data-sheet-suggest role="listbox" hidden></ul>
    <div class="doc-version-viewer sheet-version-viewer" data-version-viewer hidden>
      <div class="doc-version-viewer__bar">
        <span class="doc-version-viewer__title" data-version-viewer-title></span>
        <button type="button" class="doc-bar__primary" data-version-restore><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i> Restore this version</button>
        <button type="button" class="doc-bar__icon" data-version-viewer-close title="Back to editing" aria-label="Back to editing"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
      </div>
      <div class="sheet-version-viewer__body" data-version-viewer-body></div>
    </div>
    <aside class="doc-side doc-versions" data-doc-versions hidden aria-labelledby="doc-versions-title">
      <div class="doc-side__header"><h2 id="doc-versions-title">Version history</h2><button type="button" class="doc-bar__icon" data-version-close title="Close" aria-label="Close version history"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
      <button type="button" class="button doc-versions__save" data-action="saveVersion"><i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Save a named version</button>
      <p class="doc-side__hint">A version is saved about every minute while you work, or every 10 minutes in a large spreadsheet. Versions are private, like the spreadsheet.</p>
      <p class="doc-side__hint" data-version-status role="status" aria-live="polite"></p>
      <div class="doc-versions__list" data-version-list></div>
    </aside>${chartPanelMarkup}${sheetCommentsMarkup}
  </div>
  <footer class="sheet-tabs" data-sheet-footer hidden>
    <button type="button" class="sheet-tabs__add" data-action="addTab" title="Add a sheet" aria-label="Add a sheet"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>
    <div class="sheet-tabs__list" data-sheet-tabs role="tablist" aria-label="Sheets"></div>
    <span class="sheet-tabs__summary" data-sheet-summary aria-live="polite"></span>
  </footer>
  <section class="doc-gate" data-doc-gate hidden aria-labelledby="doc-gate-title">
    <h2 id="doc-gate-title">This spreadsheet couldn't be opened</h2>
    <p data-doc-gate-message></p>
    <p><a class="button" href="${SHEETS_PATH}">Back to your spreadsheets</a></p>
  </section>
  <input type="file" data-sheet-import-file accept=".csv,.tsv,.txt,.xlsx,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden>
${shareDialogFor('sheet')}
  <dialog class="doc-dialog" data-shortcuts-dialog aria-labelledby="sheet-shortcuts-title">
    <div class="doc-dialog__card">
      <h1 id="sheet-shortcuts-title">Keyboard shortcuts</h1>
      <dl class="doc-dialog__list" data-shortcut-list></dl>
      <div class="doc-dialog__actions"><button type="button" class="button" data-dialog-close>Close</button></div>
    </div>
  </dialog>
  <dialog class="doc-dialog sheet-functions sheet-fonts" data-fonts-dialog aria-labelledby="sheet-fonts-title">
    <div class="doc-dialog__card">
      <h1 id="sheet-fonts-title">Google Fonts</h1>
      <input type="search" class="sheet-functions__search" data-fonts-search placeholder="Search fonts" aria-label="Search fonts" autocomplete="off">
      <p class="doc-side__hint" data-fonts-status role="status"></p>
      <ul class="sheet-functions__list" data-fonts-list></ul>
      <p class="doc-side__hint">Previews and the fonts you use load from Google Fonts.</p>
      <div class="doc-dialog__actions"><button type="button" class="button" data-dialog-close>Close</button></div>
    </div>
  </dialog>
  <dialog class="doc-dialog sheet-functions" data-functions-dialog aria-labelledby="sheet-functions-title">
    <div class="doc-dialog__card">
      <h1 id="sheet-functions-title">Insert a function</h1>
      <input type="search" class="sheet-functions__search" data-functions-search placeholder="Search functions" aria-label="Search functions" autocomplete="off">
      <ul class="sheet-functions__list" data-functions-list></ul>
      <div class="doc-dialog__actions"><button type="button" class="button" data-dialog-close>Close</button></div>
    </div>
  </dialog>
</section>`;
