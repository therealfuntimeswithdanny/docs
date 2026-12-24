// The editor page's static markup. The editor fills it in by data attributes.
import { commentsPanelMarkup } from './comments.ts';
import { shareDialogMarkup } from './share.ts';
import { DOCS_PATH } from '../routes.ts';

export const editorMarkup = `
<section class="doc-editor" data-doc-editor aria-labelledby="doc-editor-title">
  <h1 id="doc-editor-title" class="visually-hidden">Edit document</h1>
  <header class="doc-bar">
    <a class="doc-bar__home" href="${DOCS_PATH}" title="All documents" aria-label="All documents"><i class="fa-solid fa-file-lines" aria-hidden="true"></i></a>
    <div class="doc-bar__main">
      <div class="doc-bar__title-row">
        <input class="doc-bar__title" data-doc-bar-title type="text" placeholder="Untitled document" aria-label="Document title" autocomplete="off" spellcheck="false">
        <button type="button" class="doc-bar__folder" data-action="moveToFolder" data-doc-folder aria-haspopup="dialog" title="Move to folder" aria-label="Move to folder"><i class="fa-regular fa-folder" aria-hidden="true"></i><span data-doc-folder-name hidden></span></button>
        <span class="doc-bar__tags" data-doc-tags></span>
        <button type="button" class="doc-bar__tag-add" data-action="tags" data-doc-tag-button aria-haspopup="dialog" title="Tags" aria-label="Tags"><i class="fa-solid fa-tag" aria-hidden="true"></i></button>
        <span class="doc-bar__private" data-doc-visibility title="Only you can read this document. It is stored in a private space on your own PDS."><i class="fa-solid fa-lock" aria-hidden="true"></i> Private</span>
        <span class="doc-bar__status" data-doc-status role="status" aria-live="polite">Loading…</span>
      </div>
      <nav class="doc-menubar" data-doc-menubar aria-label="Editor menus"></nav>
    </div>
    <div class="doc-bar__actions">
      <button type="button" class="doc-bar__icon" data-action="versionHistory" aria-pressed="false" title="Version history" aria-label="Version history"><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i></button>
      <button type="button" class="doc-bar__icon" data-action="preview" aria-pressed="false" title="Preview" aria-label="Preview"><i class="fa-solid fa-eye" aria-hidden="true"></i></button>
      <button type="button" class="doc-bar__icon doc-bar__comments" data-action="comments" data-doc-comments-button hidden aria-pressed="false" title="Comments" aria-label="Comments"><i class="fa-regular fa-comment" aria-hidden="true"></i><span class="doc-bar__badge" data-doc-comments-count hidden></span></button>
      <button type="button" class="doc-bar__share" data-action="share" title="Share" aria-haspopup="dialog"><i class="fa-solid fa-lock" data-doc-share-icon aria-hidden="true"></i> Share</button>
      <button type="button" class="doc-bar__share" data-action="templateDone" data-doc-template-done title="Save and go back to the template" hidden><i class="fa-solid fa-check" aria-hidden="true"></i> Done</button>
      <button type="button" class="doc-bar__avatar" data-doc-account aria-label="Account"><img data-doc-avatar alt="" hidden><i class="fa-solid fa-circle-user" data-doc-avatar-placeholder aria-hidden="true"></i></button>
    </div>
  </header>
  <div class="doc-toolbar-wrap">
    <div class="doc-toolbar" role="toolbar" aria-label="Formatting" data-doc-toolbar>
      <button type="button" data-action="undo" data-shortcut="Mod+Z" title="Undo" aria-label="Undo"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i></button>
      <button type="button" data-action="redo" data-shortcut="Mod+Y" title="Redo" aria-label="Redo"><i class="fa-solid fa-rotate-right" aria-hidden="true"></i></button>
      <button type="button" data-action="downloadPdf" data-shortcut="Mod+P" title="Print or save as PDF" aria-label="Print or save as PDF"><i class="fa-solid fa-print" aria-hidden="true"></i></button>
      <span class="doc-toolbar__sep" aria-hidden="true"></span>
      <select class="doc-toolbar__select" data-block-style aria-label="Text style" title="Text style">
        <option value="paragraph">Normal text</option>
        <option value="heading1">Heading 1</option>
        <option value="heading2">Heading 2</option>
        <option value="heading3">Heading 3</option>
        <option value="blockquote">Quote</option>
        <option value="code_block">Code block</option>
      </select>
      <span class="doc-toolbar__sep" aria-hidden="true"></span>
      <button type="button" data-action="bold" data-shortcut="Mod+B" aria-pressed="false" title="Bold" aria-label="Bold"><i class="fa-solid fa-bold" aria-hidden="true"></i></button>
      <button type="button" data-action="italic" data-shortcut="Mod+I" aria-pressed="false" title="Italic" aria-label="Italic"><i class="fa-solid fa-italic" aria-hidden="true"></i></button>
      <button type="button" data-action="underline" data-shortcut="Mod+U" aria-pressed="false" title="Underline" aria-label="Underline"><i class="fa-solid fa-underline" aria-hidden="true"></i></button>
      <button type="button" data-action="strike" data-shortcut="Mod+Shift+X" aria-pressed="false" title="Strikethrough" aria-label="Strikethrough"><i class="fa-solid fa-strikethrough" aria-hidden="true"></i></button>
      <button type="button" data-action="highlight" aria-pressed="false" title="Highlight" aria-label="Highlight"><i class="fa-solid fa-highlighter" aria-hidden="true"></i></button>
      <button type="button" data-action="code" data-shortcut="Mod+Shift+M" aria-pressed="false" title="Inline code" aria-label="Inline code"><i class="fa-solid fa-code" aria-hidden="true"></i></button>
      <button type="button" data-action="link" data-shortcut="Mod+K" aria-pressed="false" title="Link" aria-label="Link"><i class="fa-solid fa-link" aria-hidden="true"></i></button>
      <span class="doc-toolbar__sep" aria-hidden="true"></span>
      <button type="button" data-action="alignLeft" data-shortcut="Mod+Shift+L" aria-pressed="false" title="Align left" aria-label="Align left"><i class="fa-solid fa-align-left" aria-hidden="true"></i></button>
      <button type="button" data-action="alignCenter" data-shortcut="Mod+Shift+E" aria-pressed="false" title="Align center" aria-label="Align center"><i class="fa-solid fa-align-center" aria-hidden="true"></i></button>
      <button type="button" data-action="alignRight" data-shortcut="Mod+Shift+R" aria-pressed="false" title="Align right" aria-label="Align right"><i class="fa-solid fa-align-right" aria-hidden="true"></i></button>
      <button type="button" data-action="alignJustify" data-shortcut="Mod+Shift+J" aria-pressed="false" title="Justify" aria-label="Justify"><i class="fa-solid fa-align-justify" aria-hidden="true"></i></button>
      <span class="doc-toolbar__sep" aria-hidden="true"></span>
      <button type="button" data-action="bulletList" data-shortcut="Mod+Shift+8" aria-pressed="false" title="Bulleted list" aria-label="Bulleted list"><i class="fa-solid fa-list-ul" aria-hidden="true"></i></button>
      <button type="button" data-action="orderedList" data-shortcut="Mod+Shift+7" aria-pressed="false" title="Numbered list" aria-label="Numbered list"><i class="fa-solid fa-list-ol" aria-hidden="true"></i></button>
      <button type="button" data-action="outdent" data-shortcut="Shift+Tab" title="Decrease indent" aria-label="Decrease indent"><i class="fa-solid fa-outdent" aria-hidden="true"></i></button>
      <button type="button" data-action="indent" data-shortcut="Tab" title="Increase indent" aria-label="Increase indent"><i class="fa-solid fa-indent" aria-hidden="true"></i></button>
      <span class="doc-toolbar__sep" aria-hidden="true"></span>
      <button type="button" data-action="image" title="Insert image" aria-label="Insert image"><i class="fa-solid fa-image" aria-hidden="true"></i></button>
      <button type="button" data-action="video" title="Insert video" aria-label="Insert video"><i class="fa-solid fa-film" aria-hidden="true"></i></button>
      <button type="button" data-action="table" title="Insert table" aria-label="Insert table"><i class="fa-solid fa-table" aria-hidden="true"></i></button>
      <button type="button" data-action="divider" title="Divider" aria-label="Divider"><i class="fa-solid fa-minus" aria-hidden="true"></i></button>
      <button type="button" data-action="embed" title="Website embed" aria-label="Website embed"><i class="fa-solid fa-window-restore" aria-hidden="true"></i></button>
      <button type="button" data-action="linkCard" title="Link card" aria-label="Link card"><i class="fa-solid fa-globe" aria-hidden="true"></i></button>
      <button type="button" data-action="button" title="Button" aria-label="Button"><i class="fa-solid fa-square-check" aria-hidden="true"></i></button>
      <button type="button" data-action="bskyPost" title="Bluesky post" aria-label="Bluesky post"><i class="fa-brands fa-bluesky" aria-hidden="true"></i></button>
      <button type="button" data-action="math" title="Math" aria-label="Math"><i class="fa-solid fa-square-root-variable" aria-hidden="true"></i></button>
      <button type="button" data-action="icon" title="Icon" aria-label="Insert icon" hidden><i class="fa-brands fa-font-awesome" aria-hidden="true"></i></button>
      <span class="doc-toolbar__sep" aria-hidden="true"></span>
      <button type="button" data-action="clear" data-shortcut="Mod+\\" title="Clear formatting" aria-label="Clear formatting"><i class="fa-solid fa-text-slash" aria-hidden="true"></i></button>
      <button type="button" data-action="spellcheck" aria-pressed="true" title="Spelling and grammar" aria-label="Spelling and grammar"><i class="fa-solid fa-spell-check" aria-hidden="true"></i></button>
      <span class="doc-toolbar__group" data-table-only hidden>
        <span class="doc-toolbar__sep" aria-hidden="true"></span>
        <button type="button" data-action="rowAbove" title="Insert row above" aria-label="Insert row above"><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></button>
        <button type="button" data-action="rowBelow" title="Insert row below" aria-label="Insert row below"><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></button>
        <button type="button" data-action="colLeft" title="Insert column left" aria-label="Insert column left"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button>
        <button type="button" data-action="colRight" title="Insert column right" aria-label="Insert column right"><i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button>
        <button type="button" data-action="deleteRow" title="Delete row" aria-label="Delete row"><i class="fa-solid fa-grip-lines" aria-hidden="true"></i><i class="fa-solid fa-xmark doc-toolbar__badge" aria-hidden="true"></i></button>
        <button type="button" data-action="deleteCol" title="Delete column" aria-label="Delete column"><i class="fa-solid fa-grip-lines-vertical" aria-hidden="true"></i><i class="fa-solid fa-xmark doc-toolbar__badge" aria-hidden="true"></i></button>
        <button type="button" data-action="deleteTable" title="Delete table" aria-label="Delete table"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>
      </span>
      <span class="doc-toolbar__spacer" aria-hidden="true"></span>
      <button type="button" data-action="outline" title="Outline" aria-label="Show outline"><i class="fa-solid fa-list" aria-hidden="true"></i></button>
      <button type="button" data-action="shortcuts" data-shortcut="Mod+/" title="Keyboard shortcuts" aria-label="Keyboard shortcuts"><i class="fa-regular fa-keyboard" aria-hidden="true"></i></button>
    </div>
  </div>
  <div class="doc-find" data-find-bar hidden role="search" aria-label="Find and replace">
    <div class="doc-find__row">
      <input type="search" data-find-input placeholder="Find in document" aria-label="Find" autocomplete="off">
      <span class="doc-find__count" data-find-count aria-live="polite"></span>
      <button type="button" data-find-prev title="Previous match" aria-label="Previous match"><i class="fa-solid fa-chevron-up" aria-hidden="true"></i></button>
      <button type="button" data-find-next title="Next match" aria-label="Next match"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button>
      <button type="button" data-find-close title="Close" aria-label="Close find"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
    </div>
    <div class="doc-find__row" data-replace-row hidden>
      <input type="text" data-replace-input placeholder="Replace with" aria-label="Replace with" autocomplete="off">
      <button type="button" class="doc-find__text" data-replace-one>Replace</button>
      <button type="button" class="doc-find__text" data-replace-all>All</button>
    </div>
    <label class="doc-find__case"><input type="checkbox" data-find-case> Match case</label>
  </div>
  <div class="doc-workspace" data-doc-workspace hidden>
    <aside class="doc-outline" data-doc-outline hidden aria-label="Outline">
      <div class="doc-outline__header"><h2>Outline</h2><button type="button" data-action="outline" title="Hide outline" aria-label="Hide outline"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
      <div class="doc-outline__list" data-outline-list></div>
    </aside>
    <div class="doc-canvas">
      <div class="doc-page" data-editor-mount></div>
    </div>
    <article class="doc-preview draft-preview" data-doc-preview hidden aria-label="Document preview"></article>
    <div class="doc-version-viewer" data-version-viewer hidden>
      <div class="doc-version-viewer__bar">
        <span class="doc-version-viewer__title" data-version-viewer-title></span>
        <button type="button" class="doc-bar__primary" data-version-restore><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i> Restore this version</button>
        <button type="button" class="doc-bar__icon" data-version-viewer-close title="Back to editing" aria-label="Back to editing"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
      </div>
      <article class="doc-page doc-version-viewer__page draft-preview" data-version-viewer-body></article>
    </div>
    <aside class="doc-side doc-versions" data-doc-versions hidden aria-labelledby="doc-versions-title">
      <div class="doc-side__header"><h2 id="doc-versions-title">Version history</h2><button type="button" class="doc-bar__icon" data-version-close title="Close" aria-label="Close version history"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
      <button type="button" class="button doc-versions__save" data-action="saveVersion"><i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Save a named version</button>
      <p class="doc-side__hint">A version is saved about every minute while you write. Versions are private, like the document.</p>
      <p class="doc-side__hint" data-version-status role="status" aria-live="polite"></p>
      <div class="doc-versions__list" data-version-list></div>
    </aside>
${commentsPanelMarkup}
    <button type="button" class="doc-wordcount" data-doc-wordcount title="Word count" aria-label="Word count">0 words</button>
  </div>
  <section class="doc-gate" data-doc-gate hidden aria-labelledby="doc-gate-title">
    <h2 id="doc-gate-title">This document couldn't be opened</h2>
    <p data-doc-gate-message></p>
    <p><a class="button" href="/app">Back to your documents</a></p>
  </section>
  <article class="doc-print" data-doc-print aria-hidden="true"></article>
  <input type="file" data-doc-import-file accept=".md,.markdown,.mdx,.docx,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden>
${shareDialogMarkup}
  <dialog class="doc-dialog" data-shortcuts-dialog aria-labelledby="doc-shortcuts-title">
    <div class="doc-dialog__card">
      <h1 id="doc-shortcuts-title">Keyboard shortcuts</h1>
      <dl class="doc-dialog__list" data-shortcut-list></dl>
      <div class="doc-dialog__actions"><button type="button" class="button" data-dialog-close>Close</button></div>
    </div>
  </dialog>
  <dialog class="doc-dialog" data-wordcount-dialog aria-labelledby="doc-wordcount-title">
    <div class="doc-dialog__card">
      <h1 id="doc-wordcount-title">Word count</h1>
      <dl class="doc-dialog__list" data-wordcount-body></dl>
      <div class="doc-dialog__actions"><button type="button" class="button" data-dialog-close>Close</button></div>
    </div>
  </dialog>
</section>`;
