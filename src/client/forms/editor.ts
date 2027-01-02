import { alertDialog, confirmDialog, confirmSignOut, promptDialog, toast } from '../dialog.ts';
import { wireAccountMenu } from '../accountMenu.ts';
import { inDemo, saidInDemo } from '../demo/state.ts';
import { loadProfile } from '../auth.ts';
import { APP_NAME } from '../config.ts';
import { buildMenubar, type Menu, templateMenus, withoutMenuItem } from '../editor/chrome.ts';
import { createVersionHistory, VERSION_INTERVAL_MS } from '../editor/versions.ts';
import { featureOn, stageTag } from '../features.ts';
import { formSharing, groupReviewers, reviewerSharing } from '../groups/formFile.ts';
import { type GroupFile, groupChrome, type Hold } from '../groups/chrome.ts';
import { type Access, peopleDialog } from '../groups/peopleList.ts';
import { fileRef, movedTo } from '../groups/refs.ts';
import { maySharePeople, shareDocument } from '../groups/shareDocument.ts';
import { ChangedError, type GroupStore } from '../groups/store.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { endedNotice } from '../live/notice.ts';
import { joinWhenOpened, leaveWhenAlone, ownEnded, type OwnFile, showDevices } from '../live/own.ts';
import { offerAside, setAside as putAside } from '../elsewhere.ts';
import { showPeople } from '../live/presence.ts';
import {
  createFolder, createTag, docFolder, docTags, folderAncestors, folderFrom, nextTagColor, showFolderPicker, showTagPicker, tagChip, tagFrom,
  type Folder, type Tag,
} from '../organize.ts';
import { formPath, FORMS_PATH, respondPath, takeNewDocumentFolder } from '../routes.ts';
import { createTid, errorMessage, PermissionError, RECORD_BYTE_BUDGET, type DocsStore } from '../store.ts';
import { type Group, blobsIn, writtenAt } from '../../shared/groups.ts';
import { deleteTemplate, leaveDeleted, saveAsTemplate, templateBackupKey } from '../templates/actions.ts';
import { createFillBar, forgetFill, shouldFill } from '../templates/fill.ts';
import { findBlanks, nextBlank } from '../../shared/blanks.ts';
import { editedTemplateRecord, type Template, templateFrom, templatePath } from '../../shared/templates.ts';
import { blobCid, blobsOf } from './blobRef.ts';
import { contentsOf, type LiveContents, merge, sorted, type Tree, treeOf } from './changes.ts';
import { defaultEndingCard, type EndingsEditor, mountEndings } from './endingsEditor.ts';
import { checkedResponses, serverNow } from './formLogClient.ts';
import { hidesScores } from './hidden.ts';
import { mountDrag } from './drag.ts';
import { keepFocus, setText } from './fields.ts';
import { mountFill } from './fill.ts';
import { showIcon, wireIcon } from './icons.ts';
import { onKitUpdate } from './kitForms.ts';
import { applyKit, kitFrom } from './kits.ts';
import { anonymousStatus } from './guest.ts';
import { type FormShape } from './live.ts';
import { DEFAULT_ENDING, LOGIC_MAX, type Target } from './logic.ts';
import type { LogicPanel } from './logicPanel.ts';
import type { FormLook } from './look.ts';
import { applyLook, showFooter, showHeader } from './lookView.ts';
import {
  addOption, copyOfForm, DEFAULT_SETTINGS, FILE_KINDS, hasClosed, hasOptions, isHidden, isQuestion, itemsFrom, MAX_FILES, MAX_ITEMS, MAX_OPTIONS, MAX_SUBMIT_LABEL, MAX_THANKS_HEADING, newItem, newItemId, optionIdsOf, optionProblems, questionsRecord, QUESTION_TYPES,
  removeOption, settingsFrom, settingsNeedingSignIn, SIGN_IN_SETTINGS, storedItems, takesAnonymous, typeLabel, type FileKind, type FormItem, type FormSettings, type ItemType, type QuestionType,
} from './model.ts';
import { picturesOf } from './pictures.ts';
import { FormMoved } from './place.ts';
import { mountPointers, type Pointers } from './pointers.ts';
import { cursorsButton } from '../live/cursors.ts';
import type { SharedForm } from './shared.ts';
import { createDomainPicker } from '../domains/picker.ts';
import { mountResults, type ResultsHandle } from './results.ts';
import { FormPermissionError } from './spaces.ts';
import { ownerSpelling } from './spelling.ts';
import { openedOrClosed, whatChanges } from './updates.ts';
import { restoredForm, versionOf } from './versions.ts';
import { mountFormViewer } from './viewer.ts';
import { endingName, itemName, logicPages, pageName, type Plan, planOf, questionsAsked, ruleText, scoreName } from './walk.ts';
import { everyOnPage, onPage, pageLife } from '../pageLife.ts';

// The form editor at /app/forms/{rkey}: Questions, Responses and Settings
// tabs beside the File menu. The form lives in a cc.coffeencode.drive.form record
// in the owner's private space and saves a moment after each change. Once
// published (Send), every save also updates the questions people see, except
// after an earlier version was restored, until its owner says so (versions.ts). The
// Design panel (design.ts), opened by Theme, sits beside the Questions tab, which shows the look,
// and so does the Logic panel (logicPanel.ts). Logic has a feature flag: turned
// off, its controls are gone, except on a form that already has some.
//
// It also edits templates, at /app/form/template/{rkey}/edit. Those can't be
// sent, and have no responses, folder or tags.
//
// A form in a group, or shared with people, is opened by groups/file.ts. It's
// saved in the space they share, by whoever is saving for everyone. Its link
// and answers are its maker's (shared.ts), and what's changed reaches people
// answering when the maker presses Update. Edited together (live.ts), what
// others do is put into the page as it is, around whoever is typing.

export type FormGroup = GroupFile<FormShape> & {
  form: SharedForm;
  // Who is in the group, for one that's in a group.
  people?: () => Promise<Group>;
};
export type FormEditorOptions = {
  root: HTMLElement;
  store: DocsStore;
  rkey: string;
  avatarUrl?: string;
  accountLabel?: string;
  onSignOut: () => void;
  // The record is a template (cc.coffeencode.drive.formTemplate).
  template?: boolean;
  group?: FormGroup;
  // One of your own, which may be open on another of your devices (live/own.ts).
  own?: OwnFile<FormShape>;
};

const SAVE_DELAY_MS = 800;
// Every save of a shared one is copied to everyone's list of versions to read.
const SHARED_SAVE_DELAY_MS = 3000;
const LIVE_CHECK_MS = 60_000;
type Tab = 'questions' | 'responses' | 'settings';

export async function mountFormEditor({ root, store, rkey, avatarUrl, accountLabel, onSignOut, template: isTemplate = false, group, own }: FormEditorOptions) {
  const life = pageLife();
  const templatesOn = !isTemplate && !group && featureOn('templates');
  document.title = `AT Forms — ${APP_NAME}`;
  root.innerHTML = `
    <div class="form-editor">
      <header class="doc-bar">
        <a class="doc-bar__home" href="${FORMS_PATH}" title="All forms" aria-label="All forms"><i class="fa-solid fa-clipboard-list" aria-hidden="true"></i></a>
        <div class="doc-bar__main">
          <div class="doc-bar__title-row">
            <input class="doc-bar__title" data-form-title type="text" placeholder="Untitled form" aria-label="Form title" autocomplete="off" spellcheck="false">
            <button type="button" class="doc-bar__folder" data-form-folder aria-haspopup="dialog" title="Move to folder" aria-label="Move to folder"><i class="fa-regular fa-folder" aria-hidden="true"></i><span data-form-folder-name hidden></span></button>
            <span class="doc-bar__tags" data-form-tags></span>
            <button type="button" class="doc-bar__tag-add" data-form-tag-button aria-haspopup="dialog" title="Tags" aria-label="Tags"><i class="fa-solid fa-tag" aria-hidden="true"></i></button>
            <span class="doc-bar__private" data-form-visibility><i class="fa-solid fa-lock" aria-hidden="true"></i> Private</span>
            <span class="doc-bar__status" data-form-status role="status" aria-live="polite">Loading…</span>
          </div>
          <div class="doc-bar__nav">
            <nav class="doc-menubar" data-form-menubar aria-label="Form menus"></nav>
            <div class="form-tabs" aria-label="Form views" role="tablist">
              <button type="button" role="tab" class="form-tabs__tab" data-form-tab="questions" aria-selected="true">Questions</button>
              <button type="button" role="tab" class="form-tabs__tab" data-form-tab="responses" aria-selected="false">Responses <span class="form-tabs__count" data-form-count hidden></span></button>
              <button type="button" role="tab" class="form-tabs__tab" data-form-tab="settings" aria-selected="false">Settings</button>
            </div>
            <button type="button" class="form-tabs__tab" data-form-logic aria-pressed="false" aria-controls="form-logic" hidden>Logic</button>
            <button type="button" class="form-tabs__tab" data-form-design aria-pressed="false" aria-controls="form-design">Theme</button>
          </div>
        </div>
        <div class="doc-bar__actions">
          <button type="button" class="doc-bar__icon" data-action="versionHistory" aria-pressed="false" title="Version history" aria-label="Version history"><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i></button>
          <button type="button" class="doc-bar__icon" data-form-preview title="Preview" aria-label="Preview"><i class="fa-solid fa-eye" aria-hidden="true"></i></button>
          <button type="button" class="doc-bar__share" data-form-template-done title="Save and go back to the template" hidden><i class="fa-solid fa-check" aria-hidden="true"></i> Done</button>
          <button type="button" class="doc-bar__icon" data-form-people title="Share with people" aria-label="Share with people" aria-haspopup="dialog" hidden><i class="fa-solid fa-user-plus" aria-hidden="true"></i></button>
          <button type="button" class="doc-bar__share" data-form-send title="Send" aria-label="Send" aria-haspopup="dialog"><i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Send</button>
          <button type="button" class="doc-bar__avatar" data-form-account aria-label="Account">${avatarUrl ? `<img src="${esc(avatarUrl)}" alt="">` : '<i class="fa-solid fa-circle-user" aria-hidden="true"></i>'}</button>
        </div>
      </header>
      <div class="form-conflict" data-form-conflict role="alert" hidden>
        <p data-conflict-text></p>
        <button type="button" class="button button--primary" data-conflict-load>Load the latest</button>
        <button type="button" class="button" data-conflict-keep>Save mine over it</button>
      </div>
      <div class="form-conflict form-update" data-form-update role="status" hidden>
        <p data-update-text></p>
        <button type="button" class="button button--primary" data-update-now>Update the live form</button>
      </div>
      <main class="form-main">
        <div class="form-gate" data-form-gate hidden><p data-form-gate-message></p><a class="button" href="${FORMS_PATH}">Back to your forms</a></div>
        <section class="form-panel" data-form-panel="questions" role="tabpanel">
          <div class="form-card form-card--head form-card--editing" data-block="head" data-form-head>
            <div class="form-edit__name"><button type="button" class="form-icon-button" data-form-icon></button><input class="form-edit__title" data-form-heading type="text" placeholder="Form title" aria-label="Form title"></div>
            <textarea class="form-edit__description" data-form-description rows="1" placeholder="Form description" aria-label="Form description"></textarea>
          </div>
          <ol class="form-items" data-form-items></ol>
          <div class="form-add" data-block="add" role="toolbar" aria-label="Add to the form">
            <button type="button" class="form-add__button" data-add="choice"><i class="fa-solid fa-circle-plus" aria-hidden="true"></i> Question</button>
            <button type="button" class="form-add__button" data-add="text" aria-label="Title and description"><i class="fa-solid fa-heading" aria-hidden="true"></i> <span class="form-add__long">Title and description</span><span class="form-add__short" aria-hidden="true">Text</span></button>
            <button type="button" class="form-add__button" data-add="image"><i class="fa-regular fa-image" aria-hidden="true"></i> Image</button>
            <button type="button" class="form-add__button" data-add="section"><i class="fa-regular fa-file" aria-hidden="true"></i> Page</button>
            <button type="button" class="form-add__button" data-add="score" title="Show a score as people answer" hidden><i class="fa-solid fa-calculator" aria-hidden="true"></i> Score</button>
          </div>
          <section class="form-endings" data-form-endings aria-label="Endings">
            ${defaultEndingCard(MAX_THANKS_HEADING)}
            <div data-endings-list></div>
            <p class="form-endings__add"><button type="button" class="button" data-ending-add hidden><i class="fa-solid fa-plus" aria-hidden="true"></i> Add ending</button></p>
          </section>
          <div data-form-foot hidden></div>
          <input type="file" accept="image/*" data-form-image-file hidden>
        </section>
        <section class="form-panel" data-form-panel="responses" role="tabpanel" hidden></section>
        <section class="form-panel" data-form-panel="settings" role="tabpanel" hidden>
          <div class="form-card" data-block="responses">
            <h2 class="form-settings__heading">Responses</h2>
            <label class="form-switch"><input type="checkbox" data-setting="accepting"><span class="form-switch__text"><strong>Accepting responses</strong><small>When this is off, the form shows the message below instead of its questions.</small></span></label>
            <label class="form-settings__field" data-closed-message-field><span>Message for respondents when the form is closed</span><textarea class="form-field form-field--area" rows="2" data-setting-text="closedMessage"></textarea></label>
            <label class="form-settings__field" data-closes-field><span>Stop taking responses at <small>optional, in your time zone</small></span><input type="datetime-local" class="form-field" data-closes-at></label>
            <p class="form-settings__closes" data-closes-note role="status" hidden></p>
            <label class="form-switch" data-sign-in-row hidden><input type="checkbox" data-require-sign-in><span class="form-switch__text"><strong>Require sign in</strong><small data-sign-in-note></small></span></label>
            <label class="form-switch"><input type="checkbox" data-setting="limitOne"><span class="form-switch__text"><strong>Limit to 1 response</strong><small>Each account can answer once. Turn off to let people send more than one response.</small></span></label>
            <label class="form-switch"><input type="checkbox" data-setting="allowEdit"><span class="form-switch__text"><strong>Allow response editing</strong><small>People can change their answers after sending them, while the form is open.</small></span></label>
            <label class="form-switch" data-hide-scores hidden><input type="checkbox" data-setting="hideScores"><span class="form-switch__text"><strong>Hide scores until the form closes</strong> ${stageTag('hiddenScores')}<small>People see no score, and if a score picks the ending everyone gets the usual one, so change any wording that promises a score. AT Forms keeps a copy of each response on its server, so you can tell if one was changed. Not exam-proof: someone using browser developer tools can read the points.</small></span></label>
            <label class="form-switch" data-email-copy hidden><input type="checkbox" data-setting="emailCopy"><span class="form-switch__text"><strong>Offer an email copy</strong> ${stageTag('responseCopy')}<small>People can tick “Send a copy of my responses to my email” before they submit. It goes to the address on their account.</small></span></label>
          </div>
          <div class="form-card" data-block="presentation">
            <h2 class="form-settings__heading">Presentation</h2>
            <label class="form-switch"><input type="checkbox" data-setting="progressBar"><span class="form-switch__text"><strong>Show a progress bar</strong><small>For forms with more than one page.</small></span></label>
            <label class="form-switch"><input type="checkbox" data-setting="numbers"><span class="form-switch__text"><strong>Number the questions</strong><small>Each question's number is shown before it.</small></span></label>
            <label class="form-settings__field form-settings__field--flush"><span>Submit button</span><input type="text" class="form-field" data-setting-text="submitLabel" maxlength="${MAX_SUBMIT_LABEL}" placeholder="Submit"></label>
            <p class="form-settings__more"><button type="button" class="button" data-open-design><i class="fa-solid fa-palette" aria-hidden="true"></i> Logo, colors, banner and fonts</button> <button type="button" class="button" data-open-ending><i class="fa-solid fa-flag-checkered" aria-hidden="true"></i> Message after answering</button></p>
          </div>
          <div class="form-card form-settings__about" data-block="about">
            <h2 class="form-settings__heading"><i class="fa-solid fa-lock" aria-hidden="true"></i> Who can see what</h2>
            <ul>
              <li><strong>Questions:</strong> anyone you send the link to, <span data-signed-only>once they sign in with an Atmosphere account</span><span data-guests hidden>whether or not they sign in</span>. The questions are kept in their own space on your account. They are never public records, so nobody can find them without the link.</li>
              <li><strong>Answers:</strong> each person's answers are saved to their own account, in this form's response space. <span data-who-reads>Only you</span> can read them there, and nobody can change anyone else's.<span data-guests hidden> Answers from people who don't sign in are saved on an account AT Forms runs, in the same space, until you delete the form.</span><span data-log-privacy hidden> Because this form hides scores, the AT Docs server also keeps a copy of each response until you delete the form.</span></li>
              <li><strong>Who answered:</strong> <span data-signed-only>people sign in to answer, so you see each respondent's handle.</span><span data-guests hidden>you see the handle of anyone who signs in. Everyone else shows as Anonymous.</span></li>
              <li><strong>Closing the form</strong> (by hand or at a set time) and the one-response limit are applied by AT Forms when people open and send the form.</li>
            </ul>
          </div>
        </section>
      </main>
      <div class="doc-version-viewer form-version-viewer" data-version-viewer hidden>
        <div class="doc-version-viewer__bar">
          <span class="doc-version-viewer__title" data-version-viewer-title></span>
          <button type="button" class="doc-bar__primary" data-version-restore><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i> Restore this version</button>
          <button type="button" class="doc-bar__icon" data-version-viewer-close title="Back to editing" aria-label="Back to editing"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </div>
        <div data-version-viewer-body></div>
      </div>
      <aside class="doc-side doc-versions" data-form-versions hidden aria-labelledby="form-versions-title">
        <div class="doc-side__header"><h2 id="form-versions-title">Version history</h2><button type="button" class="doc-bar__icon" data-version-close title="Close" aria-label="Close version history"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
        <button type="button" class="button doc-versions__save" data-version-save><i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> Save a named version</button>
        <p class="doc-side__hint">A version is saved about every minute while you work. ${group ? `Everyone ${group.document ? 'the form is shared with' : 'in the group'} can see them.` : 'Only you can see them.'} Answers are never part of one.</p>
        <p class="doc-side__hint" data-version-status role="status" aria-live="polite"></p>
        <div class="doc-versions__list" data-version-list></div>
      </aside>
      <aside class="doc-side form-design" id="form-design" data-form-design-panel hidden></aside>
      <aside class="doc-side form-design form-logic" id="form-logic" data-form-logic-panel hidden></aside>
      <dialog class="doc-dialog form-send" data-form-send-dialog aria-labelledby="form-send-title">
        <div class="doc-dialog__card">
          <h1 id="form-send-title">Send form</h1>
          <div class="form-send__problems" data-send-problems hidden></div>
          <div data-send-unpublished>
            <p>Sending makes a link to this form. Anyone you give the link to can <span data-signed-only>sign in with an Atmosphere account, such as their Bluesky account, and answer it.</span><span data-guests hidden>answer it. They don't have to sign in.</span></p>
            <ul class="form-send__points">
              <li><i class="fa-solid fa-link" aria-hidden="true"></i> Only people with the link can see the questions.</li>
              <li><i class="fa-solid fa-lock" aria-hidden="true"></i> <span data-who-reads>Only you</span> can read the answers.</li>
              <li><i class="fa-solid fa-user" aria-hidden="true"></i> <span data-signed-only>You'll see the handle of each person who answers.</span><span data-guests hidden>You'll see the handle of anyone who signs in. Everyone else shows as Anonymous.</span></li>
            </ul>
            <p class="form-send__footer"><button type="button" class="button" data-send-close>Cancel</button><button type="button" class="button button--primary" data-send-publish><i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Get link</button></p>
          </div>
          <div data-send-others hidden><p></p><p class="form-send__footer"><button type="button" class="button button--primary" data-send-close>Close</button></p></div>
          <div data-send-published hidden>
            <fieldset class="form-send__values" data-send-values hidden></fieldset>
            <label class="form-send__label" for="form-send-link">Link</label>
            <div class="form-send__link"><input id="form-send-link" type="text" readonly data-send-link><button type="button" class="button button--primary" data-send-copy><i class="fa-regular fa-copy" aria-hidden="true"></i> Copy</button></div>
            <p class="form-send__note">Anyone with this link can <span data-signed-only>sign in and answer.</span><span data-guests hidden>answer, without signing in.</span> <span data-who-reads>Only you</span> can read the answers.</p>
            <div class="domain-pick" data-send-domain hidden></div>
            <div class="share-dialog__qr" data-send-qr hidden><div data-send-qr-code></div><p>Scan to open the form</p></div>
            <p class="form-send__footer">
              <button type="button" class="button" data-send-qr-toggle aria-pressed="false"><i class="fa-solid fa-qrcode" aria-hidden="true"></i> QR code</button>
              <a class="button" data-send-open target="_blank" rel="noopener"><i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i> Open</a>
              <button type="button" class="button button--primary" data-send-close>Done</button>
            </p>
          </div>
          <p class="share-dialog__status" data-send-status role="status"></p>
        </div>
      </dialog>
      <div class="form-preview" data-form-preview-layer hidden>
        <div class="form-preview__bar"><span><i class="fa-regular fa-eye" aria-hidden="true"></i> Preview: answers aren't sent</span><button type="button" class="button" data-preview-close>Close preview</button></div>
        <div class="form-preview__canvas" data-preview-canvas><div class="form-page" data-preview-body></div></div>
      </div>
    </div>`;

  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const statusEl = $('[data-form-status]');
  const setStatus = (said: string) => { const text = inDemo() ? saidInDemo(said) : said; statusEl.textContent = text; statusEl.title = text; };
  const titleInput = $<HTMLInputElement>('[data-form-title]');
  const headingInput = $<HTMLInputElement>('[data-form-heading]');
  const iconButton = $('[data-form-icon]');
  const descriptionInput = $<HTMLTextAreaElement>('[data-form-description]');
  const list = $('[data-form-items]');
  const imageFile = $<HTMLInputElement>('[data-form-image-file]');
  const page = $('.form-editor');
  if (group) groupChrome(page, group);
  // Set when it's shared: what only its maker does with it, and your own space,
  // which has your folders, tags, kits and the answers.
  const form = group?.form;
  const shared = group?.document;
  const personal = form?.personal ?? store;
  // Set when others can edit it at the same time (live/session.ts).
  const together = group?.live ?? own?.live;
  const live = together?.session;
  const side = live?.makeDoc();

  const state = {
    exists: false,
    createdAt: undefined as string | undefined,
    title: '',
    description: '',
    items: [] as FormItem[],
    settings: { ...DEFAULT_SETTINGS } as FormSettings,
    published: false,
    // Saves stay out of the live form until its owner updates it (versions.ts).
    // Only for one of your own: one that's shared always waits.
    held: false,
    hiddenResponses: [] as string[],
    sheet: undefined as unknown,
    folder: undefined as string | undefined,
    tags: [] as string[],
    // The brand kit applied last. It's only here, not in what people read.
    brandKit: undefined as string | undefined,
    deleted: false,
    // On its way to a space of its own, to be shared.
    moving: false,
    // The template as it was opened: every save keeps what isn't shown here.
    template: undefined as Template | undefined,
  };
  let loaded = false;
  // Images picked in this visit, shown from the file until saved: those of
  // items by the item's id, and those of the design in `pictures`.
  const localImages = new Map<string, string>();
  const pictures = picturesOf(store);
  // One from a brand kit of yours isn't with the form until it's saved.
  const blobUrl = async (blob: unknown) => await pictures.url(blob) ?? (group ? picturesOf(personal).url(blob) : undefined);
  const spelling = ownerSpelling(personal);
  let focusIndex = -1;

  // --- Saving ---
  const contentsNow = (): LiveContents => ({ title: state.title, description: state.description, items: state.items, settings: state.settings, brandKit: state.brandKit, published: state.published, held: state.held });
  const sharedRecord = (now: string, { title, description, items, settings, brandKit, published }: LiveContents): Record<string, unknown> => ({
    createdAt: state.createdAt || now, updatedAt: now, title, description, items: storedItems(items), settings: settingsFrom(settings),
    ...(brandKit ? { brandKit } : {}), ...(published ? { published } : {}), owner: form!.maker,
  });
  const contents = () => ({ description: state.description, items: storedItems(state.items), settings: settingsFrom(state.settings) });
  // As everyone in it has it: `contents` is what's being typed here, or that.
  const ownRecord = (now: string, { title, description, items, settings, brandKit, published, held }: LiveContents): Record<string, unknown> => {
    const { brandKit: _kit, published: _published, held: _held, ...rest } = record(now);
    return { ...rest, title, description, items: storedItems(items), settings: settingsFrom(settings), ...(brandKit ? { brandKit } : {}), ...(published ? { published } : {}), ...(published && held ? { held } : {}) };
  };
  const record = (now: string): Record<string, unknown> => {
    if (state.template) return editedTemplateRecord('form', state.template, { title: state.title, body: contents() }, store.did, now);
    if (group) return sharedRecord(now, contentsNow());
    const r: Record<string, unknown> = {
      createdAt: state.createdAt || now,
      updatedAt: now,
      title: state.title,
      ...contents(),
    };
    if (state.published) r.published = true;
    if (state.published && state.held) r.held = true;
    if (state.hiddenResponses.length) r.hiddenResponses = state.hiddenResponses;
    if (state.sheet) r.sheet = state.sheet;
    if (state.folder) r.folder = state.folder;
    if (state.tags.length) r.tags = state.tags;
    if (state.brandKit) r.brandKit = state.brandKit;
    return r;
  };

  let version = 0;
  let savedVersion = 0;
  const unsaved = () => (live ? live.unsaved : version !== savedVersion);
  let saving: Promise<void> = Promise.resolve();
  let timer: number | undefined;
  // The form as this tab last read or wrote it, and every time it has tried to
  // write it. A save that finds anything else was made somewhere else, and is
  // never written over without asking.
  let base: Record<string, unknown> | undefined;
  const written = new Set<string>();
  // The stored version this tab's changes were made to, kept with the backup.
  let basedOn: string | undefined;
  let conflict = false;
  let failures = 0;
  let retry: number | undefined;
  const CHANGED_ELSEWHERE = 'This form was changed in another tab or on another device.';
  // What other pages change on a form: taken over, unless it was changed here too.
  const OUTSIDE = ['sheet', 'folder', 'tags', 'hiddenResponses'] as const;
  const same = (a: unknown, b: unknown) => JSON.stringify(a?.valueOf?.() ?? null) === JSON.stringify(b?.valueOf?.() ?? null);
  const listOr = (value: unknown) => (Array.isArray(value) ? value as string[] : []);
  const outsideValue = (key: (typeof OUTSIDE)[number], source: Record<string, unknown>) =>
    (key === 'tags' || key === 'hiddenResponses' ? listOr(source[key]) : source[key]);
  const readStored = () => (isTemplate ? store.getTemplate('form', rkey) : store.getForm(rkey));
  const checkElsewhere = async () => {
    if (!base) return;
    let remote: Record<string, unknown> | undefined;
    try { remote = await readStored(); } catch (error) {
      // Shared with people meanwhile, from another tab or device.
      if (error instanceof FormMoved) goTo(error.path);
      throw error;
    }
    if (!remote || (remote.updatedAt !== base.updatedAt && !written.has(String(remote.updatedAt)) && !live?.times.has(writtenAt(remote)))) {
      // Opened again on both, as it is now.
      if (live) throw Object.assign(new ChangedError(CHANGED_ELSEWHERE), { gone: !remote });
      conflict = true;
      showConflict(!remote);
      throw new Error(remote ? CHANGED_ELSEWHERE : 'This form was deleted somewhere else.');
    }
    if (isTemplate || justSet) return;
    for (const key of OUTSIDE) {
      const theirs = outsideValue(key, remote);
      const known = outsideValue(key, base);
      if (same(theirs, known) || !same(outsideValue(key, state as unknown as Record<string, unknown>), known)) continue;
      (state as unknown as Record<string, unknown>)[key] = theirs;
      if (key === 'folder' || key === 'tags') renderOrganize();
    }
  };
  const backupKey = isTemplate ? templateBackupKey(store.did, rkey) : `docs:form-backup:${store.did}:${rkey}`;
  const keepAside = (value: Record<string, unknown>) => putAside(backupKey, value);
  // What your other devices aren't sent with the form itself.
  let outside = '';
  // They were just set, here or there, so what's stored doesn't count.
  let justSet = false;
  const outsideNow = () => ({ sheet: state.sheet ?? null, folder: state.folder ?? null, tags: state.tags, hiddenResponses: state.hiddenResponses });
  const tellOutside = () => {
    if (!live || !own) return;
    const next = JSON.stringify(outsideNow());
    if (next === outside) return;
    outside = next;
    justSet = true;
    void live.tell(outsideNow());
    if (live.leading) saveQuietly();
  };
  const markDirty = () => {
    if (!loaded || shut()) return;
    tellOutside();
    version += 1;
    showFill();
    setStatus(live && !live.connected ? OFFLINE : 'Unsaved changes');
    sendChanges();
    keepBackup();
    updateSoon();
    window.clearTimeout(timer);
    // Together, live/session.ts says when.
    timer = life.later(live ? keepBackup : saveQuietly, live ? 1000 : group ? SHARED_SAVE_DELAY_MS : SAVE_DELAY_MS);
  };
  // What isn't saved yet, what it was changed from, and the saves tried since:
  // enough to tell, next time, whether anyone else has written in between.
  function keepBackup() {
    if (state.deleted || state.moving) return;
    // What the others have too isn't lost with this browser.
    if (live && !live.unsent && !busy.size) { dropBackup(); return; }
    if (group || live) {
      try {
        localStorage.setItem(backupKey, JSON.stringify({
          savedAt: Date.now(), record: record(new Date().toISOString()), from: group ? group.base() : basedOn,
          ...(live ? { tried: live.stamps(), epoch: live.info?.epoch, seq: live.seq } : {}),
        }));
      } catch { /* full */ }
      return;
    }
    try { localStorage.setItem(backupKey, JSON.stringify({ savedAt: Date.now(), record: record(new Date().toISOString()), from: basedOn, tried: [...written].slice(-20) })); } catch { /* full */ }
  }
  const dropBackup = () => { try { localStorage.removeItem(backupKey); } catch { /* best effort */ } };
  // This form is somewhere else now. What isn't saved is offered there.
  const goTo = (path: string) => {
    if (version !== savedVersion) keepBackup();
    leaving = true;
    state.deleted = true;
    life.replace(path);
  };
  // The status line says why a save failed.
  const saveQuietly = () => { void save(false).catch(() => {}); };
  const tooLarge = (next: Record<string, unknown>) => {
    if (new TextEncoder().encode(JSON.stringify(next)).length <= RECORD_BYTE_BUDGET) return false;
    setStatus('This form is too large to save. Remove some questions or options.');
    return true;
  };
  // What people answering get with this save, if anything. Decided along with the
  // record: what's restored while it's on its way isn't for them.
  const questionsOf = (next: Record<string, unknown>, form: LiveContents, now: string) =>
    (!isTemplate && next.published === true && next.held !== true ? JSON.parse(JSON.stringify(questionsRecord(form, now))) as Record<string, unknown> : undefined);
  // One that's shared is saved for everyone, by one of the people editing it.
  // `asked`: someone wants to know that it's saved.
  const saveShared = async (asked: boolean) => {
    if (state.deleted || state.moving || live?.ended) return;
    if (conflict) throw new Error(SOMEONE_CHANGED);
    if (live && !live.leading) {
      if (!asked) return;
      setStatus('Saving…');
      try { await live.savedByLead(); } catch (error) { if (live.leading) await saveShared(asked); else { setStatus(errorMessage(error)); throw error; } }
      savedNow();
      return;
    }
    const target = version;
    try {
      if (live) { setStatus('Saving…'); await live.settle(); live.mark(); } else if (version === savedVersion) return;
      const now = new Date().toISOString();
      if (own) await checkElsewhere();
      const next = own ? ownRecord(now, side!.contents) : sharedRecord(now, side ? side.contents : contentsNow());
      const questions = own ? questionsOf(next, side!.contents, now) : undefined;
      if (tooLarge(next)) { live?.saveFailed(); return; }
      setStatus('Saving…');
      if (own) await live!.beforeSave(writtenAt(next));
      await store.putForm(rkey, next);
      if (own) {
        justSet = false;
        base = next;
        basedOn = now;
        await live!.afterSave(writtenAt(next));
        if (questions) await store.formSpaces().putQuestions(rkey, questions);
      }
      state.exists = true;
      state.createdAt ||= now;
      savedVersion = Math.max(savedVersion, target);
      failures = 0;
      together?.uploads.saved(new Set(blobsIn(next).keys()));
      savedNow();
    } catch (error) {
      keepBackup();
      live?.saveFailed();
      if (error instanceof ChangedError) {
        // Opened again, it goes on from the newer copy, and offers what this one had.
        if (live && own) {
          const gone = 'gone' in error && error.gone === true;
          if (live.unsaved && !gone) { dropBackup(); keepAside(record(new Date().toISOString())); }
          live.outside(gone);
        } else if (live) live.stop();
        else { conflict = true; showConflict(false); }
      }
      if (live) setStatus(`Not saved: ${errorMessage(error)}`); else failed(error);
      throw error;
    }
  };
  const OFFLINE = 'Not connected. Your changes are sent once you\'re back online.';
  const savedText = () => (state.published && !group && !state.held ? 'Saved · Live' : 'Saved');
  const savedNow = () => {
    if (unsaved()) { setStatus('Unsaved changes'); return; }
    savedVersion = version;
    dropBackup();
    setStatus(savedText());
  };
  const save = (asked = true): Promise<void> => {
    if (!live) window.clearTimeout(timer);
    window.clearTimeout(retry);
    saving = saving.catch(() => {}).then(async () => {
      if (group || live) return saveShared(asked);
      if (state.deleted || state.moving || version === savedVersion) return;
      if (conflict) throw new Error(CHANGED_ELSEWHERE);
      try {
        await checkElsewhere();
      } catch (error) {
        failed(error);
        throw error;
      }
      const target = version;
      const now = new Date().toISOString();
      const next = record(now);
      const questions = questionsOf(next, contentsNow(), now);
      if (tooLarge(next)) return;
      setStatus('Saving…');
      try {
        written.add(now);
        keepBackup();
        await (isTemplate ? store.putTemplate('form', rkey, next) : store.putForm(rkey, next));
        base = next;
        basedOn = now;
        state.exists = true;
        state.createdAt ||= now;
        if (questions) await store.formSpaces().putQuestions(rkey, questions);
        savedVersion = Math.max(savedVersion, target);
        failures = 0;
        dropBackup();
        setStatus(version === savedVersion ? savedText() : 'Unsaved changes');
      } catch (error) {
        failed(error);
        throw error;
      }
    });
    return saving;
  };
  // A save that didn't work is tried again, further apart each time.
  function failed(error: unknown) {
    setStatus(`Not saved: ${errorMessage(error)}`);
    if (conflict) return;
    retry = life.later(saveQuietly, [5_000, 20_000, 60_000][Math.min(failures, 2)]);
    failures += 1;
  }
  onPage(window, 'online', () => { if (!live && version !== savedVersion) saveQuietly(); });
  // Something that writes to the form itself, with this page's saves waiting.
  const hold: Hold = (work) => {
    saving = saving.catch(() => {}).then(async () => {
      if (unsaved()) await saveShared(true).catch(() => { /* the others have it, or the backup does */ });
      return work();
    });
    return saving;
  };
  (group ? group.saveWith : own?.live?.hold)?.(async () => {
    if (state.deleted || live?.ended) return;
    // Someone else saves, or takes over saving, so the others having it is enough.
    if (live && !(live.leading && live.unsaved)) { await live.settle(); return; }
    if (unsaved()) await save();
  });

  let leaving = false;
  const SOMEONE_CHANGED = 'Someone else changed this form while you were away.';
  function showConflict(deleted: boolean) {
    const box = $('[data-form-conflict]');
    box.hidden = false;
    if (group) {
      box.querySelector('[data-conflict-text]')!.textContent = `${SOMEONE_CHANGED} Your latest changes haven’t been saved.`;
      box.querySelector('[data-conflict-keep]')!.textContent = 'Save mine as a copy';
      return;
    }
    box.querySelector('[data-conflict-text]')!.textContent = deleted
      ? 'This form was deleted somewhere else. Your changes here haven’t been saved.'
      : `${CHANGED_ELSEWHERE} Your changes here haven’t been saved.`;
    box.querySelector<HTMLElement>('[data-conflict-keep]')!.hidden = deleted;
  }
  onPage(window, 'beforeunload', (event) => {
    if (live) {
      // What the others have is kept, and saved by one of them.
      if (live.ended || leaving || state.deleted || !unsaved() || (!live.unsent && !(live.leading && live.alone))) return;
      saveQuietly();
      event.preventDefault();
      return;
    }
    if (version !== savedVersion && !state.deleted && !leaving) { saveQuietly(); event.preventDefault(); }
  });

  // Saves everything, or throws saying why not. (save() itself only shows it
  // when a form is too large.) A picture still uploading is waited for.
  const saveAll = async () => {
    await uploading;
    await save();
    if (unsaved()) await save();
    if (unsaved()) throw new Error(statusEl.textContent || 'The form could not be saved.');
  };

  $('[data-conflict-load]').addEventListener('click', () => {
    leaving = true;
    dropBackup();
    life.reload();
  });
  // One of your own, that nobody else has and that hasn't been sent.
  const saveCopy = async (value: Record<string, unknown>) => {
    const now = new Date().toISOString();
    const title = typeof value.title === 'string' && value.title.trim() ? value.title : 'Untitled form';
    const copy = copyOfForm(value, now, `Copy of ${title}`);
    if (group) return formPath(await group.saveMine(copy));
    const key = createTid();
    await store.putForm(key, copy);
    return formPath(key);
  };
  const openCopy = async (value: Record<string, unknown>) => {
    setStatus('Making a copy…');
    try {
      const path = await saveCopy(value);
      leaving = true;
      life.go(path, true);
    } catch (error) { setStatus(`Could not make a copy: ${errorMessage(error)}`); }
  };
  $('[data-conflict-keep]').addEventListener('click', () => {
    if (group) { dropBackup(); void openCopy(record(new Date().toISOString())); return; }
    void readStored().then((remote) => {
      if (!remote) { showConflict(true); return; }
      base = remote;
      basedOn = String(remote.updatedAt);
      conflict = false;
      // An earlier version was restored there, and what's live left alone.
      if (remote.held === true && state.published) { state.held = true; void loadHeld(); }
      // Count it as unsaved, so there is something to write.
      version += 1;
      $('[data-form-conflict]').hidden = true;
      saveQuietly();
    }, (error) => setStatus(`Not saved: ${errorMessage(error)}`));
  });

  // --- Together: what's changed here goes out, what others change comes in ---
  let closing = false;
  const shut = () => closing || Boolean(live?.ended);
  let pointers: Pointers | undefined;
  // The form as it was last on screen for everyone's sake. While something here
  // can't be interrupted ("busy": text being composed, a block being dragged,
  // a picture on its way), what others do waits, and is put in after.
  let seen: Tree | undefined;
  let behind = false;
  const busy = new Set<'compose' | 'drag' | 'files'>();
  // Pictures the others can already see.
  const files = new Set<string>();
  const sendChanges = () => {
    if (!side || busy.size || !loaded) return;
    const fresh = [...blobsOf(contentsNow())].filter(([cid]) => !files.has(cid));
    if (fresh.length) {
      busy.add('files');
      void track(Promise.all(fresh.map(([cid, blob]) => together!.uploads.add(blob).catch(() => { /* they see it once it's saved */ }).then(() => files.add(cid)))).then(() => rest('files')));
      return;
    }
    if (behind) {
      behind = false;
      side.edit(contentsOf(merge(seen!, treeOf(contentsNow()), side.form)));
      takeIn();
    } else side.edit(contentsNow());
    seen = side.form;
    live!.changed();
  };
  const rest = (what: 'compose' | 'drag' | 'files') => { if (busy.delete(what) && !busy.size) sendChanges(); };
  if (side) {
    let composing = false;
    root.addEventListener('compositionstart', () => { composing = true; busy.add('compose'); });
    // Its last word is typed around now, and another one may begin at once.
    root.addEventListener('compositionend', () => { composing = false; window.setTimeout(() => { if (!composing) rest('compose'); }, 0); });
  }

  const alike = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
  // The same item goes on being that item, as its card and its fields hold on
  // to it, and to its list of options.
  const takeItem = (item: FormItem, next: FormItem) => {
    if (blobCid(item.image) !== blobCid(next.image)) localImages.delete(item.id);
    const [mine, theirs] = [item, next] as unknown as Array<Record<string, unknown>>;
    for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      if (alike(mine[key], theirs[key])) continue;
      if (theirs[key] === undefined) delete mine[key];
      else if (Array.isArray(mine[key]) && Array.isArray(theirs[key])) mine[key].splice(0, Infinity, ...theirs[key]);
      else mine[key] = theirs[key];
    }
    return item;
  };
  // What's typed in a card that stays.
  const fillCard = (li: HTMLElement, item: FormItem) => {
    setText(li.querySelector<HTMLInputElement>('[data-field="title"]')!, item.title);
    const icon = li.querySelector<HTMLElement>('[data-item-icon]');
    if (icon) showIcon(icon, item.icon);
    const description = li.querySelector<HTMLTextAreaElement>('[data-field="description"]');
    if (description && description.value !== (item.description ?? '')) { setText(description, item.description ?? ''); autosize(description); }
    const alt = li.querySelector<HTMLInputElement>('[data-alt]');
    if (alt) setText(alt, item.alt ?? '');
    li.querySelectorAll<HTMLInputElement>('.form-edit-option__input').forEach((input, i) => setText(input, item.options?.[i] ?? ''));
  };
  // What you're looking at stays where it is while things change above it.
  const holdStill = (work: () => void) => {
    const top = page.querySelector('.doc-bar')!.getBoundingClientRect().bottom;
    const card = document.activeElement?.closest<HTMLElement>('[data-item], [data-ending]');
    const inView = (box: DOMRect) => box.bottom > top && box.top < window.innerHeight;
    const still = [...(card ? [card] : []), ...root.querySelectorAll<HTMLElement>('[data-item], [data-ending]')].find((element) => element.offsetParent && inView(element.getBoundingClientRect()));
    const [attribute, before] = still ? [still.dataset.item ? `[data-item="${still.dataset.item}"]` : `[data-ending="${still.dataset.ending}"]`, still.getBoundingClientRect().top] : ['', 0];
    work();
    const after = attribute ? root.querySelector<HTMLElement>(attribute) : undefined;
    if (after?.offsetParent) window.scrollBy({ top: after.getBoundingClientRect().top - before, behavior: 'instant' });
  };
  // Puts the form on screen in step with this one, around whoever is typing.
  const takeOn = (next: LiveContents) => {
    const near = state.items[focusIndex]?.id;
    const had = new Map(state.items.map((item) => [item.id, item]));
    const changed = new Set<string>();
    if (state.brandKit !== next.brandKit) changed.add('look');
    Object.assign(state, {
      title: next.title, description: next.description, brandKit: next.brandKit, published: next.published === true, held: next.held === true,
      items: next.items.map((item) => (had.has(item.id) ? takeItem(had.get(item.id)!, item) : item)),
    });
    focusIndex = near ? state.items.findIndex((item) => item.id === near) : -1;
    const [mine, theirs] = [state.settings, next.settings] as unknown as Array<Record<string, unknown>>;
    for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      if (alike(mine[key], theirs[key])) continue;
      changed.add(key);
      if (theirs[key] === undefined) delete mine[key]; else mine[key] = theirs[key];
    }
    holdStill(() => keepFocus(root, () => {
      setText(titleInput, state.title);
      setText(headingInput, state.title);
      if (changed.has('icon')) showIcon(iconButton, state.settings.icon);
      if (descriptionInput.value !== state.description) { setText(descriptionInput, state.description); autosize(descriptionInput); }
      for (const item of state.items) { const card = cards.get(item.id); if (card?.drawn === shapeOf(item)) fillCard(card.li, item); }
      renderItems();
      if (changed.has('endings') || changed.has('scores')) endings?.render();
      if (changed.has('scores')) renderScoreItems();
      if (!logicPanel.hidden) logicMade?.refresh();
      renderSettings();
      if (changed.has('look')) { renderLook(); void design?.then((panel) => panel.sync(true), () => {}); }
    }));
    showPageTitle();
    renderVisibility();
    if (state.held) { if (!heldLive) void loadHeld(); } else if (heldLive) { heldLive = undefined; renderUpdate(); }
    results?.refreshHeader();
    updateSoon();
    pointers?.place();
  };

  // What people answering have, while the draft is held back from them.
  let heldLive: Record<string, unknown> | undefined;
  const liveQuestions = () => personal.formSpaces().getQuestions(store.did, rkey);
  const loadHeld = async () => {
    if (form || !state.held) return;
    try {
      const live = await liveQuestions();
      if (!state.held) return;
      const first = !heldLive;
      heldLive = live;
      shareChanged();
      if (first && shownTab === 'responses') results?.reload();
    } catch { /* asked for again when it's needed */ }
  };

  // What everyone has, with pictures that are there for all of them.
  const takeIn = () => {
    for (const cid of blobsOf(side!.contents).keys()) files.add(cid);
    takeOn(side!.contents);
  };

  // --- Title, description ---
  const showPageTitle = () => { document.title = `${state.title.trim() || (isTemplate ? 'Untitled template' : 'Untitled form')} — AT Forms`; };
  const setTitle = (value: string, from: HTMLInputElement) => {
    state.title = value;
    if (from !== titleInput) titleInput.value = value;
    if (from !== headingInput) headingInput.value = value;
    showPageTitle();
    markDirty();
  };
  titleInput.addEventListener('input', () => setTitle(titleInput.value, titleInput));
  titleInput.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); titleInput.blur(); } });
  headingInput.addEventListener('input', () => setTitle(headingInput.value, headingInput));
  const autosize = (area: HTMLTextAreaElement) => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight}px`; };
  descriptionInput.addEventListener('input', () => { state.description = descriptionInput.value; autosize(descriptionInput); markDirty(); });

  // --- Items ---
  const optionIcon = (type: ItemType) => (type === 'checkboxes' ? 'fa-regular fa-square' : type === 'dropdown' ? 'fa-solid fa-list-ol' : 'fa-regular fa-circle');
  const typeOptions = QUESTION_TYPES.map((q) => `<option value="${q.type}">${esc(q.label)}</option>`).join('');

  const itemCard = (item: FormItem): HTMLLIElement => {
    const li = document.createElement('li');
    li.className = `form-card form-card--editing form-item form-item--${item.type}`;
    li.dataset.item = item.id;
    const question = isQuestion(item);
    const placeholder = question ? 'Question' : item.type === 'section' ? 'Page title' : item.type === 'score' ? 'Label, such as Total so far' : item.type === 'image' ? 'Image title (optional)' : 'Title';
    li.innerHTML = `
      <button type="button" class="form-item__drag" data-drag title="Drag to move" aria-hidden="true" tabindex="-1"><i class="fa-solid fa-grip" aria-hidden="true"></i></button>
      ${item.type === 'section' ? '<div class="form-item__section-label" data-page-number></div>' : ''}
      <div class="form-item__row">
        <div class="form-item__name">
          ${item.type === 'image' || !(featureOn('icons') || item.icon) ? '' : '<button type="button" class="form-icon-button" data-item-icon></button>'}
          <input class="form-item__title" data-field="title" type="text" placeholder="${placeholder}" aria-label="${placeholder}">
        </div>
        ${question
          ? `<select class="form-item__type" data-field="type" aria-label="Question type">${typeOptions}</select>`
          : `<span class="form-item__kind"><i class="fa-solid ${item.type === 'image' ? 'fa-image' : item.type === 'section' ? 'fa-file' : item.type === 'score' ? 'fa-calculator' : 'fa-heading'}" aria-hidden="true"></i> ${esc(typeLabel(item.type))}</span>`}
      </div>
      ${item.type === 'image' ? '' : `<textarea class="form-item__description" data-field="description" rows="1" placeholder="${item.type === 'text' || item.type === 'section' ? 'Description (optional)' : 'Description or help text (optional)'}" aria-label="Description"></textarea>`}
      <div class="form-item__body" data-body></div>
      <ul class="form-item__rules" data-item-rules hidden></ul>
      <div class="form-item__foot">
        <button type="button" class="form-icon-button" data-move="-1" title="Move up" aria-label="Move up"><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></button>
        <button type="button" class="form-icon-button" data-move="1" title="Move down" aria-label="Move down"><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></button>
        <span class="form-item__spacer"></span>
        ${question ? '<button type="button" class="form-item__logic" data-item-logic hidden><i class="fa-solid fa-code-branch" aria-hidden="true"></i> Logic</button>' : ''}
        <button type="button" class="form-icon-button" data-duplicate title="Duplicate" aria-label="Duplicate"><i class="fa-regular fa-copy" aria-hidden="true"></i></button>
        <button type="button" class="form-icon-button" data-remove title="Delete" aria-label="Delete"><i class="fa-regular fa-trash-can" aria-hidden="true"></i></button>
        ${question ? '<span class="form-item__divider" aria-hidden="true"></span><label class="form-switch form-switch--small"><input type="checkbox" data-field="required"><span class="form-switch__text">Required</span></label>' : ''}
      </div>`;

    const title = li.querySelector<HTMLInputElement>('[data-field="title"]')!;
    title.value = item.title;
    title.addEventListener('input', () => { item.title = title.value; itemsChanged(); });
    const icon = li.querySelector<HTMLElement>('[data-item-icon]');
    if (icon) wireIcon(icon, () => item.icon, (next) => { if (next) item.icon = next; else delete item.icon; markDirty(); });
    li.querySelector('[data-item-logic]')?.addEventListener('click', () => void openLogic((panel) => panel.start(item.id)));
    const description = li.querySelector<HTMLTextAreaElement>('[data-field="description"]');
    if (description) {
      description.value = item.description || '';
      requestAnimationFrame(() => autosize(description));
      description.addEventListener('input', () => { item.description = description.value || undefined; autosize(description); markDirty(); });
    }
    const type = li.querySelector<HTMLSelectElement>('[data-field="type"]');
    if (type) {
      type.value = item.type;
      type.addEventListener('change', () => { changeType(item, type.value as QuestionType); renderItems(`[data-item="${item.id}"] [data-field="type"]`); markDirty(); });
    }
    const required = li.querySelector<HTMLInputElement>('[data-field="required"]');
    if (required) {
      required.checked = Boolean(item.required);
      required.addEventListener('change', () => { item.required = required.checked || undefined; markDirty(); });
    }
    li.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((button) => button.addEventListener('click', () => {
      const at = state.items.indexOf(item);
      if (moveItem(item, at + Number(button.dataset.move))) list.querySelector<HTMLElement>(`[data-item="${item.id}"] [data-move="${button.dataset.move}"]`)?.focus();
    }));
    li.querySelector('[data-duplicate]')!.addEventListener('click', () => {
      if (state.items.length >= MAX_ITEMS) return;
      const copy: FormItem = JSON.parse(JSON.stringify(item));
      copy.id = newItemId();
      state.items.splice(state.items.indexOf(item) + 1, 0, copy);
      renderItems(`[data-item="${copy.id}"] [data-field="title"]`);
      markDirty();
    });
    li.querySelector('[data-remove]')!.addEventListener('click', () => void removeItem(item));
    li.addEventListener('focusin', () => { focusIndex = state.items.indexOf(item); });
    li.querySelector('[data-body]')!.replaceWith(itemBody(item));
    return li;
  };

  const moveItem = (item: FormItem, to: number): boolean => {
    const at = state.items.indexOf(item);
    if (at < 0 || to < 0 || to >= state.items.length || to === at) return false;
    state.items.splice(at, 1);
    state.items.splice(to, 0, item);
    renderItems();
    markDirty();
    return true;
  };

  // On a form people can already answer, deleting a question takes its answers
  // out of Responses, so it's asked about first. Undo puts the same item back,
  // with its id, which is what answers and rules go by.
  const removeItem = async (item: FormItem) => {
    if (state.published && isQuestion(item) && !await confirmDialog('The form is live: people will stop seeing this question, and the answers to it will no longer show in Responses.', { title: 'Delete this question?', confirmLabel: 'Delete', danger: true })) return;
    // Someone else may have deleted it while this asked.
    const at = state.items.indexOf(item);
    if (at < 0) return;
    state.items.splice(at, 1);
    const next = state.items[Math.min(at, state.items.length - 1)];
    renderItems(next ? `[data-item="${next.id}"] [data-field="title"]` : undefined);
    markDirty();
    toast(isQuestion(item) ? 'Question deleted' : 'Deleted', { label: 'Undo', run: () => {
      if (state.items.includes(item) || state.items.length >= MAX_ITEMS) return;
      state.items.splice(Math.min(at, state.items.length), 0, item);
      keepSignIn();
      renderItems(`[data-item="${item.id}"] [data-field="title"]`);
      markDirty();
    } });
  };

  const changeType = (item: FormItem, type: QuestionType) => {
    const hadOptions = hasOptions(item.type);
    item.type = type;
    if (hasOptions(type) && !hadOptions) item.options = ['Option 1'];
    if (!hasOptions(type)) { delete item.options; delete item.optionIds; delete item.other; }
    if (type === 'dropdown') delete item.other;
    if (type !== 'short' && type !== 'paragraph') delete item.validation;
    if (type === 'paragraph' && item.validation) delete item.validation.format;
    if (type === 'file') item.files ??= { types: ['image', 'video', 'document'], max: 1 };
    else delete item.files;
    keepSignIn();
  };

  const fillScorePick = (pick: HTMLSelectElement, item: FormItem) => {
    const scores = state.settings.scores ?? [];
    const known = scores.some((score) => score.id === item.score);
    pick.replaceChildren(...(known ? [] : [new Option('Choose a score', '', true, true)]), ...scores.map((score) => new Option(scoreName(score), score.id, false, score.id === item.score)));
  };
  // The scores were renamed, added or deleted in the Logic panel.
  const renderScoreItems = () => {
    for (const pick of list.querySelectorAll<HTMLSelectElement>('[data-score-pick]')) {
      const item = state.items.find((entry) => entry.id === pick.closest<HTMLElement>('[data-item]')!.dataset.item);
      if (item) fillScorePick(pick, item);
    }
  };

  const itemBody = (item: FormItem): HTMLElement => {
    const body = document.createElement('div');
    body.className = 'form-item__body';
    if (hasOptions(item.type)) {
      const options = item.options || [];
      const ul = document.createElement('ul');
      ul.className = 'form-edit-options';
      options.forEach((option, i) => {
        const row = document.createElement('li');
        row.className = 'form-edit-option';
        if (item.optionIds?.[i]) row.dataset.option = item.optionIds[i];
        row.innerHTML = `${item.type === 'dropdown' ? `<span class="form-edit-option__number">${i + 1}.</span>` : `<i class="${optionIcon(item.type)}" aria-hidden="true"></i>`}
          <input type="text" class="form-edit-option__input" aria-label="Option ${i + 1}">
          <button type="button" class="form-icon-button" title="Remove option" aria-label="Remove option ${i + 1}"${options.length === 1 ? ' disabled' : ''}><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`;
        const input = row.querySelector('input')!;
        input.value = option;
        input.addEventListener('input', () => { options[i] = input.value; itemsChanged(); });
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && options.length < MAX_OPTIONS) {
            event.preventDefault();
            addOption(item, `Option ${options.length + 1}`, i + 1);
            renderItems(`[data-item="${item.id}"] .form-edit-option:nth-child(${i + 2}) input`, true);
            markDirty();
          }
        });
        row.querySelector('button')!.addEventListener('click', () => {
          removeOption(item, i);
          renderItems(`[data-item="${item.id}"] .form-edit-option:nth-child(${Math.max(1, i)}) input`);
          markDirty();
        });
        ul.append(row);
      });
      if (item.other) {
        const row = document.createElement('li');
        row.className = 'form-edit-option form-edit-option--other';
        row.innerHTML = `<i class="${optionIcon(item.type)}" aria-hidden="true"></i><span class="form-edit-option__other">Other…</span><button type="button" class="form-icon-button" title="Remove Other" aria-label="Remove Other"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`;
        row.querySelector('button')!.addEventListener('click', () => { delete item.other; renderItems(); markDirty(); });
        ul.append(row);
      }
      const add = document.createElement('li');
      add.className = 'form-edit-option form-edit-option--add';
      add.innerHTML = `<i class="${optionIcon(item.type)}" aria-hidden="true"></i><button type="button" class="form-link-button" data-add-option>Add option</button>${item.type !== 'dropdown' && !item.other ? ' <span class="form-edit-option__or">or</span> <button type="button" class="form-link-button" data-add-other>add “Other”</button>' : ''}`;
      add.querySelector('[data-add-option]')!.addEventListener('click', () => {
        if (options.length >= MAX_OPTIONS) return;
        addOption(item, `Option ${options.length + 1}`);
        renderItems(`[data-item="${item.id}"] .form-edit-option:nth-child(${options.length}) input`, true);
        markDirty();
      });
      add.querySelector('[data-add-other]')?.addEventListener('click', () => { item.other = true; renderItems(); markDirty(); });
      ul.append(add);
      body.append(ul);
      const problem = document.createElement('div');
      problem.dataset.optionProblem = '';
      body.append(problem);
    } else if (item.type === 'short' || item.type === 'paragraph') {
      body.innerHTML = `
        <div class="form-edit-sample">${item.type === 'short' ? 'Short answer text' : 'Long answer text'}</div>
        <div class="form-edit-rules">
          ${item.type === 'short' ? `<label>Answer must be <select data-format><option value="">any text</option><option value="email">an email address</option><option value="url">a link</option><option value="number">a number</option></select></label>` : ''}
          <label>Maximum length <input type="number" min="1" max="20000" step="1" placeholder="none" data-max></label>
        </div>`;
      const format = body.querySelector<HTMLSelectElement>('[data-format]');
      if (format) {
        format.value = item.validation?.format || '';
        format.addEventListener('change', () => {
          item.validation = { ...item.validation, format: (format.value || undefined) as never };
          if (!item.validation.format) delete item.validation.format;
          // What a rule can ask about it depends on this.
          itemsChanged();
        });
      }
      const max = body.querySelector<HTMLInputElement>('[data-max]')!;
      max.value = item.validation?.maxLength ? String(item.validation.maxLength) : '';
      max.addEventListener('input', () => {
        const n = Number(max.value);
        item.validation = { ...item.validation };
        if (Number.isInteger(n) && n >= 1 && n <= 20000) item.validation.maxLength = n; else delete item.validation.maxLength;
        markDirty();
      });
    } else if (item.type === 'date' || item.type === 'time') {
      body.innerHTML = `<div class="form-edit-sample"><i class="fa-regular fa-${item.type === 'date' ? 'calendar' : 'clock'}" aria-hidden="true"></i> ${item.type === 'date' ? 'Month, day, year' : 'Time'}</div>`;
    } else if (item.type === 'file') {
      const files = item.files ??= { types: ['image', 'video', 'document'], max: 1 };
      body.innerHTML = `
        <div class="form-edit-rules form-edit-rules--files">
          <fieldset><legend>Allowed files</legend>${FILE_KINDS.map((k) => `<label><input type="checkbox" value="${k.kind}"> ${k.label}</label>`).join('')}</fieldset>
          <label>Maximum number of files <select data-max-files>${Array.from({ length: MAX_FILES }, (_v, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select></label>
          <p class="form-edit-note"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> Files are uploaded to the account of the person answering, so the largest file size is whatever their account's host allows.</p>
        </div>`;
      body.querySelectorAll<HTMLInputElement>('fieldset input').forEach((box) => {
        box.checked = files.types.includes(box.value as FileKind);
        box.addEventListener('change', () => {
          const next = FILE_KINDS.map((k) => k.kind).filter((kind) => body.querySelector<HTMLInputElement>(`fieldset input[value="${kind}"]`)!.checked);
          if (!next.length) { box.checked = true; return; }
          files.types = next;
          markDirty();
        });
      });
      const maxFiles = body.querySelector<HTMLSelectElement>('[data-max-files]')!;
      maxFiles.value = String(files.max);
      maxFiles.addEventListener('change', () => { files.max = Number(maxFiles.value); markDirty(); });
    } else if (item.type === 'score') {
      body.innerHTML = '<label class="form-item__score">Shows <select data-score-pick></select></label><p class="form-send__note">It changes as people answer, unless scores are hidden (see Settings).</p><div data-item-problem></div>';
      const pick = body.querySelector('select')!;
      fillScorePick(pick, item);
      pick.addEventListener('change', () => { item.score = pick.value; itemsChanged(); });
    } else if (item.type === 'image') {
      body.innerHTML = `
        <figure class="form-image form-image--edit" data-image></figure>
        <div class="form-edit-rules">
          <button type="button" class="button" data-image-pick><i class="fa-solid fa-upload" aria-hidden="true"></i> ${item.image ? 'Replace image' : 'Upload image'}</button>
          <label class="form-edit-rules__grow">Alt text <input type="text" class="form-field" data-alt placeholder="Describe the image for people who can't see it"></label>
        </div>`;
      const figure = body.querySelector<HTMLElement>('[data-image]')!;
      const showImage = async () => {
        const cid = blobCid(item.image);
        const url = localImages.get(item.id) || (cid ? await store.blobUrl(cid) : undefined);
        if (url) { const img = document.createElement('img'); img.src = url; img.alt = item.alt || ''; figure.replaceChildren(img); } else figure.innerHTML = `<span class="form-image__missing">${item.image ? 'This image could not be loaded.' : 'No image yet.'}</span>`;
      };
      void showImage();
      body.querySelector('[data-image-pick]')!.addEventListener('click', () => { pickImageFor = item; imageFile.click(); });
      const alt = body.querySelector<HTMLInputElement>('[data-alt]')!;
      alt.value = item.alt || '';
      alt.addEventListener('input', () => { item.alt = alt.value || undefined; markDirty(); });
    }
    return body;
  };

  let pickImageFor: FormItem | undefined;
  let uploading: Promise<unknown> = Promise.resolve();
  // saveAll waits for every upload that has started, not only the latest.
  const track = <T>(upload: Promise<T>) => { uploading = Promise.all([uploading, upload]); return upload; };
  imageFile.addEventListener('change', () => {
    const file = imageFile.files?.[0];
    imageFile.value = '';
    const item = pickImageFor;
    pickImageFor = undefined;
    if (!file || !item) return;
    if (!file.type.startsWith('image/')) { setStatus('Choose an image file.'); return; }
    setStatus('Uploading image…');
    void track(store.uploadBlob(file).then((blob) => {
      // Deleted while it uploaded: nothing to put it on.
      if (!state.items.includes(item)) return;
      item.image = blob;
      localImages.set(item.id, URL.createObjectURL(file));
      renderItems();
      markDirty();
    }, (error) => setStatus(`Image not uploaded: ${errorMessage(error)}`)));
  });

  // Each item's card, and what it was drawn for. A card stays while that's the
  // same, so one that's being typed in isn't lost when another changes.
  const cards = new Map<string, { li: HTMLLIElement; item: FormItem; drawn: string }>();
  // Everything about an item that a card is built around: not what's typed, or
  // its icon.
  const shapeOf = ({ title: _title, description: _description, alt: _alt, icon: _icon, options, ...item }: FormItem) =>
    JSON.stringify([item, options?.length, localImages.get(item.id)]);
  const empty = document.createElement('li');
  empty.className = 'form-items__empty';
  empty.textContent = 'This form has no questions yet. Add one below.';

  const renderItems = (focus?: string, select = false) => {
    // Given out now, so a card isn't drawn again when it's sent.
    if (side) for (const item of state.items) if (item.options) optionIdsOf(item);
    const wanted = state.items.map((item) => {
      const card = cards.get(item.id);
      const drawn = shapeOf(item);
      if (card?.item === item && card.drawn === drawn) return card.li;
      const li = itemCard(item);
      // Building it can fill in what was left out of the item.
      cards.set(item.id, { li, item, drawn: shapeOf(item) });
      return li;
    });
    for (const id of cards.keys()) if (!state.items.some((item) => item.id === id)) cards.delete(id);
    placeCards(wanted.length ? wanted : [empty]);
    pageEnds();
    itemsChanged(false);
    if (focus) {
      const el = root.querySelector<HTMLInputElement>(focus);
      el?.focus();
      if (select) el?.select();
    }
  };

  // Puts the cards in order. The one with the cursor in it stays where it is and
  // the others move around it: taken out of the page, it would lose the cursor.
  const placeCards = (wanted: HTMLElement[]) => {
    list.querySelectorAll('.form-page-end').forEach((end) => end.remove());
    for (const child of [...list.children]) if (!wanted.includes(child as HTMLElement)) child.remove();
    const still = wanted.find((li) => li.contains(document.activeElement)) ?? wanted[0];
    const at = wanted.indexOf(still);
    if (still.parentElement !== list) list.append(still);
    let before: Element = still;
    for (const li of wanted.slice(0, at).reverse()) { if (before.previousElementSibling !== li) before.before(li); before = li; }
    let after: Element = still;
    for (const li of wanted.slice(at + 1)) { if (after.nextElementSibling !== li) after.after(li); after = li; }
    const numbers = new Map(logicPages(state.items).map((page) => [page.id, page.number]));
    wanted.forEach((li, index) => {
      const number = li.querySelector('[data-page-number]');
      if (number) number.textContent = `Page ${numbers.get(li.dataset.item!)}`;
      for (const button of li.querySelectorAll<HTMLButtonElement>('[data-move]')) button.disabled = button.dataset.move === '-1' ? index === 0 : index === wanted.length - 1;
    });
  };
  mountDrag({
    list, scroller: document.scrollingElement as HTMLElement,
    label: (id) => { const item = state.items.find((entry) => entry.id === id); return item ? itemName(item) : ''; },
    drop: (id, to) => { const item = state.items.find((entry) => entry.id === id); if (item) moveItem(item, to); },
    dragging: (id) => { pointers?.dragging(id); if (id) busy.add('drag'); else rest('drag'); },
  });

  const addItem = (type: ItemType) => {
    if (state.items.length >= MAX_ITEMS) { setStatus(`A form can have up to ${MAX_ITEMS} items.`); return; }
    const item = newItem(type);
    if (type === 'score') item.score = state.settings.scores?.[0]?.id;
    const at = focusIndex >= 0 && focusIndex < state.items.length ? focusIndex + 1 : state.items.length;
    state.items.splice(at, 0, item);
    focusIndex = at;
    renderItems(`[data-item="${item.id}"] [data-field="title"]`);
    root.querySelector(`[data-item="${item.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    markDirty();
    if (type === 'image') { pickImageFor = item; imageFile.click(); }
  };
  root.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((button) => {
    button.addEventListener('click', () => addItem(button.dataset.add as ItemType));
  });

  // --- Logic ---
  // Off, its controls are gone, but not from a form that has logic already.
  const logicOn = () => featureOn('formLogic') || Boolean(state.settings.logic || state.settings.endings || state.settings.scores || state.settings.linkValues);
  const plan = (): Plan => planOf({ items: state.items, settings: state.settings });
  const logicPanel = $('[data-form-logic-panel]');
  const logicButton = $<HTMLButtonElement>('[data-form-logic]');
  let logic: Promise<LogicPanel> | undefined;
  let logicMade: LogicPanel | undefined;
  let endings: EndingsEditor | undefined;

  const problemNote = (message: string) => `<p class="logic-problem"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> <span>${esc(message)}</span></p>`;
  // Where each page leads, after the last thing on it.
  const pageEnds = () => {
    list.querySelectorAll('.form-page-end').forEach((end) => end.remove());
    const { pages, endings: all } = plan();
    if (!logicOn() || !state.items.length || (pages.length < 2 && all.length < 2)) return;
    pages.forEach((page, index) => {
      const li = document.createElement('li');
      li.className = 'form-page-end';
      li.dataset.pageEnd = page.id;
      const isLast = index === pages.length - 1;
      li.innerHTML = `<label><i class="fa-solid fa-arrow-turn-down" aria-hidden="true"></i> After page ${page.number} <select data-page-after></select></label><div data-page-problem></div>`;
      const select = li.querySelector('select')!;
      const fill = () => {
        const now = plan();
        const stored = state.settings.logic?.after.find((entry) => entry.from === page.id);
        const choices: Array<[string, string]> = isLast ? [] : [['', 'Go to the next page'], ...now.pages.slice(index + 2).map((other): [string, string] => [`p:${other.id}`, `Go to ${pageName(other)}`])];
        choices.push([isLast ? '' : `e:${DEFAULT_ENDING}`, 'Finish the form'], ...now.endings.slice(1).map((ending): [string, string] => [`e:${ending.id}`, `Finish with “${endingName(now.endings, ending.id)}”`]));
        const value = !stored ? '' : stored.page ? (stored.page === now.pages[index + 1]?.id ? '' : `p:${stored.page}`) : isLast && stored.ending === DEFAULT_ENDING ? '' : `e:${stored.ending}`;
        if (!choices.some(([key]) => key === value)) choices.unshift([value, 'Choose where']);
        select.replaceChildren(...choices.map(([key, text]) => new Option(text, key, key === value, key === value)));
      };
      fill();
      // The names of pages and endings change as they're typed.
      select.addEventListener('focus', fill);
      select.addEventListener('change', () => {
        const target: Target = select.value.startsWith('p:') ? { page: select.value.slice(2) } : { ending: select.value.slice(2) };
        const rest = (state.settings.logic?.after ?? []).filter((entry) => entry.from !== page.id);
        state.settings.logic = { rules: state.settings.logic?.rules ?? [], after: select.value ? [...rest, { from: page.id, ...target }] : rest };
        logicChanged();
        markDirty();
      });
      const last = page.items.at(-1) ?? page.section;
      list.querySelector(`[data-item="${CSS.escape(last?.id ?? '')}"]`)?.after(li);
    });
  };

  // Shows the rules on the questions they're about or change, and what's wrong.
  const logicChanged = () => {
    const on = logicOn();
    logicButton.hidden = !on;
    $('[data-add="score"]').hidden = !state.settings.scores;
    const now = plan();
    const rules = state.settings.logic?.rules ?? [];
    const cardProblems = new Map(now.problems.flatMap((problem) => (problem.item ? [[problem.item, problem.message]] : [])));
    const broken = new Map(now.problems.flatMap((problem) => (problem.rule ? [[problem.rule, problem.message]] : [])));
    list.querySelectorAll<HTMLElement>('[data-item]').forEach((li) => {
      const id = li.dataset.item!;
      const about = rules.filter((rule) => questionsAsked(rule, now.scores).includes(id) || rule.items?.includes(id));
      const counted = (state.settings.scores ?? []).filter((score) => score.parts.some((part) => part.question === id || part.times === id));
      const button = li.querySelector<HTMLElement>('[data-item-logic]');
      if (button) button.hidden = !on;
      const options = li.querySelector('[data-option-problem]');
      if (options) options.innerHTML = optionProblems(state.items.find((item) => item.id === id)!).map(problemNote).join('');
      const note = li.querySelector('[data-item-problem]');
      if (note) note.innerHTML = cardProblems.has(id) ? problemNote(cardProblems.get(id)!) : '';
      const box = li.querySelector<HTMLElement>('[data-item-rules]')!;
      box.hidden = !about.length && !counted.length;
      box.replaceChildren(...about.map((rule) => {
        const row = document.createElement('li');
        row.innerHTML = `<button type="button"${broken.has(rule.id) ? ' class="is-broken"' : ''}><i class="fa-solid ${broken.has(rule.id) ? 'fa-triangle-exclamation' : 'fa-code-branch'}" aria-hidden="true"></i> <span></span></button>`;
        row.querySelector('span')!.textContent = ruleText(rule, now);
        const open = row.querySelector('button')!;
        open.title = broken.get(rule.id) ?? 'Change this rule';
        open.addEventListener('click', () => void openLogic((panel) => panel.open(rule.id)));
        return row;
      }), ...counted.map((score) => {
        const row = document.createElement('li');
        row.innerHTML = '<button type="button" title="Change this score"><i class="fa-solid fa-calculator" aria-hidden="true"></i> <span></span></button>';
        row.querySelector('span')!.textContent = `Counts toward “${scoreName(score)}”`;
        row.querySelector('button')!.addEventListener('click', () => void openLogic((panel) => panel.openScore(score.id)));
        return row;
      }));
    });
    list.querySelectorAll<HTMLElement>('[data-page-end]').forEach((end) => {
      end.querySelector('[data-page-problem]')!.innerHTML = now.problems.filter((problem) => problem.page === end.dataset.pageEnd).map((problem) => problemNote(problem.message)).join('');
    });
    endings?.notes();
  };
  // Something about the questions changed: rules name them and depend on them.
  let logicFrame = 0;
  const itemsChanged = (dirty = true) => {
    if (dirty) markDirty();
    if (logicFrame) return;
    logicFrame = requestAnimationFrame(() => {
      logicFrame = 0;
      logicChanged();
      if (!logicPanel.hidden) keepFocus(logicPanel, () => logicMade?.refresh());
    });
  };

  const closeLogic = (focus = true) => {
    if (logicPanel.hidden) return;
    logicPanel.hidden = true;
    logicButton.setAttribute('aria-pressed', 'false');
    void logic?.then((panel) => { panel.tidy(); logicChanged(); }, () => {});
    if (focus) logicButton.focus();
  };
  const openLogic = async (then?: (panel: LogicPanel) => void) => {
    showTab('questions');
    closeDesign(false);
    closeVersions(false);
    logicPanel.hidden = false;
    logicButton.setAttribute('aria-pressed', 'true');
    try {
      logic ??= import('./logicPanel.ts').then(({ mountLogicPanel }) => mountLogicPanel({
        panel: logicPanel,
        items: () => state.items,
        settings: () => state.settings,
        changed: (scores) => {
          logicChanged();
          // Endings and score items offer the scores by name.
          if (scores) { endings?.render(); renderScoreItems(); renderSettings(); }
          markDirty();
        },
        newEnding: () => endings?.add(),
        onClose: closeLogic,
      }));
      const panel = logicMade = await logic;
      panel.refresh();
      if (then) then(panel); else logicPanel.querySelector<HTMLElement>('[data-logic-close]')?.focus({ preventScroll: true });
    } catch (error) {
      logic = undefined;
      closeLogic();
      setStatus(`The Logic panel didn't load: ${errorMessage(error)}`);
    }
  };
  logicButton.addEventListener('click', () => { if (logicPanel.hidden) void openLogic(); else closeLogic(); });

  // --- Design ---
  const questionsPanel = $('[data-form-panel="questions"]');
  const designPanel = $('[data-form-design-panel]');
  const designButton = $<HTMLButtonElement>('[data-form-design]');
  const renderLook = () => {
    applyLook(questionsPanel, state.settings.look, blobUrl);
    showFooter($('[data-form-foot]'), state.settings.look);
    showHeader($('[data-form-head]'), state.settings.look, blobUrl);
  };
  const uploadForDesign = async (file: File) => {
    const blob = await pictures.upload(file, setStatus);
    if (blob) setStatus(unsaved() ? 'Unsaved changes' : savedText());
    return blob;
  };
  let design: Promise<{ sync: (theirs?: boolean) => void; loadKits: () => Promise<void> }> | undefined;
  const closeDesign = (focus = true) => {
    if (designPanel.hidden) return;
    designPanel.hidden = true;
    designButton.setAttribute('aria-pressed', 'false');
    if (focus) designButton.focus();
  };
  const openDesign = async () => {
    showTab('questions');
    closeLogic(false);
    closeVersions(false);
    designPanel.hidden = false;
    designButton.setAttribute('aria-pressed', 'true');
    try {
      design ??= import('./design.ts').then(({ mountDesign }) => mountDesign({
        panel: designPanel,
        look: () => state.settings.look,
        onChange: (look: FormLook | undefined, kit: string | undefined) => { state.settings.look = look; state.brandKit = kit; renderLook(); markDirty(); },
        kits: {
          current: () => state.brandKit,
          // In a group, its own too.
          list: async () => [...await personal.listBrandKits(), ...(group && !shared ? await store.listBrandKits() : [])].map(({ rkey: key, value }) => kitFrom(key, value)),
          create: async () => (await import('./kitEditor.ts')).openKitEditor({ store: personal, look: state.settings.look, name: state.settings.look?.brand?.name }),
        },
        upload: (file) => track(uploadForDesign(file)),
        imageUrl: blobUrl,
        onClose: closeDesign,
      }));
      const panel = await design;
      panel.sync();
      void panel.loadKits();
      designPanel.querySelector<HTMLElement>('[data-design-close]')?.focus({ preventScroll: true });
    } catch (error) {
      design = undefined;
      closeDesign();
      setStatus(`The Design panel didn't load: ${errorMessage(error)}`);
    }
  };
  // Kits are managed in Settings, often in another tab.
  if (!isTemplate && !group) {
    onKitUpdate(store.did, rkey, (kit) => {
      if (!loaded) return;
      // Already saved by the other tab.
      state.settings.look = applyKit(state.settings.look, kit);
      state.brandKit = kit.rkey;
      renderLook();
      void loadHeld();
      void design?.then((panel) => { panel.sync(); void panel.loadKits(); }, () => {});
    });
  }
  onPage(document, 'visibilitychange', () => {
    if (!document.hidden && !designPanel.hidden) void design?.then((panel) => panel.loadKits(), () => {});
  });
  designButton.addEventListener('click', () => { if (designPanel.hidden) void openDesign(); else closeDesign(); });
  $('[data-open-design]').addEventListener('click', () => void openDesign());

  // --- Version history ---
  const versionsPanel = $('[data-form-versions]');
  const versionsButton = $<HTMLButtonElement>('[data-action="versionHistory"]');
  // What's live stays as it is (versions.ts), whoever made the form.
  const restoreVersion = async (content: Record<string, unknown>) => {
    if (shut()) throw new Error('Editing has stopped here, so nothing was restored.');
    await uploading;
    const holds = !form && state.published;
    let live: Record<string, unknown> | undefined;
    if (holds) {
      // Changes from before this were on their way to people, and still go.
      if (unsaved()) await saveAll();
      live = await liveQuestions();
    }
    const next = restoredForm(content, contentsNow());
    if (holds) {
      heldLive = live;
      next.held = state.held || whatChanges(live!, next).length > 0;
    }
    takeOn(contentsOf(treeOf(next)));
    markDirty();
    renderUpdate();
    const waits = holds ? state.held : Boolean(form?.live && form.waiting(contentsNow()).length);
    toast(`Version restored. What you had before is in the version history.${waits ? ' People answering still have the form as it was, until it\'s updated.' : ''}`);
  };
  const versions = isTemplate ? undefined : createVersionHistory({
    store, documentRkey: rkey, currentDocument: () => versionOf(contentsNow()),
    restore: restoreVersion, noUndo: true,
    blobUrl: () => Promise.resolve(undefined), setStatus, panel: versionsPanel, viewer: $('[data-version-viewer]'),
    // Behind it, the form can't be reached with the keyboard either.
    onViewerToggle: (open) => { $('.form-main').inert = open || page.classList.contains('is-ended'); },
    versions: {
      put: (key, value) => store.putFormVersion(key, value), list: (cursor) => store.listFormVersions(cursor),
      owner: 'form', title: () => state.title.trim() || 'Untitled form',
      render: (body, content) => mountFormViewer(body, blobUrl).update(restoredForm(content, contentsNow())),
    },
    empty: 'No versions yet. One is saved every minute while you work.',
  });
  function closeVersions(focus = true) {
    if (versionsPanel.hidden) return;
    versions?.closePanel();
    versionsButton.setAttribute('aria-pressed', 'false');
    if (focus) versionsButton.focus();
  }
  const openVersions = () => {
    if (!versions) return;
    showTab('questions');
    closeDesign(false);
    closeLogic(false);
    versions.openPanel();
    versionsButton.setAttribute('aria-pressed', 'true');
  };
  const toggleVersions = () => { if (versionsPanel.hidden) openVersions(); else closeVersions(); };
  versionsButton.hidden = isTemplate;
  versionsButton.addEventListener('click', toggleVersions);
  versionsPanel.querySelector('[data-version-close]')!.addEventListener('click', () => { versionsButton.setAttribute('aria-pressed', 'false'); versionsButton.focus(); });
  const saveVersion = async () => {
    const name = await promptDialog('Leave it empty to save it without a name.', '', { title: 'Name this version', confirmLabel: 'Save version' });
    if (name === null || !versions || shut()) return;
    try {
      if (!state.exists) version += 1;
      if (unsaved()) await saveAll();
      if (!await versions.save('manual', name.trim() || undefined)) throw new Error('version history needs permission. Sign out and in again to turn it on.');
      setStatus(`Saved the version${name.trim() ? ` “${name.trim()}”` : ''}.`);
      if (versionsPanel.hidden) openVersions();
    } catch (error) { setStatus(`Could not save the version: ${errorMessage(error)}`); }
  };
  versionsPanel.querySelector('[data-version-save]')!.addEventListener('click', () => void saveVersion());
  everyOnPage(() => {
    if (loaded && state.exists && !state.deleted && !state.moving && !conflict && !shut() && versions && !versions.saving && (!live || (live.leading && live.connected))) void versions.save('auto');
  }, VERSION_INTERVAL_MS);

  // --- Endings ---
  endings = mountEndings({
    box: $('[data-form-endings]'),
    settings: () => state.settings,
    on: logicOn,
    plan,
    changed: (structure) => { if (structure) { pageEnds(); logicChanged(); if (!logicPanel.hidden) itemsChanged(false); } markDirty(); },
    upload: (file) => track(uploadForDesign(file)),
    imageUrl: blobUrl,
  });
  $('[data-open-ending]').addEventListener('click', () => {
    showTab('questions');
    $(`[data-ending="${DEFAULT_ENDING}"]`).scrollIntoView({ block: 'center' });
    $('[data-setting-text="thanksHeading"]').focus({ preventScroll: true });
  });

  // --- Settings ---
  const closedField = $('[data-closed-message-field]');
  // Whether this server can take answers from people who aren't signed in.
  let takesGuests = false;
  const signInBox = $<HTMLInputElement>('[data-require-sign-in]');
  const renderSignIn = () => {
    const guests = takesAnonymous(state.settings, state.items);
    $('[data-sign-in-row]').hidden = !takesGuests && state.settings.requireSignIn !== false;
    signInBox.checked = !guests;
    $('[data-sign-in-note]').textContent = guests
      ? 'Anyone with the link can answer. AT Forms saves the answers of people who don\'t sign in, and you see them as Anonymous.'
      : `People answer with an Atmosphere account, and you see their handle. It's needed for one response each, editing, ${featureOn('responseCopy') || state.settings.emailCopy ? 'email copies, ' : ''}hidden scores and file questions.`;
    root.querySelectorAll<HTMLElement>('[data-guests]').forEach((part) => { part.hidden = !guests; });
    root.querySelectorAll<HTMLElement>('[data-signed-only]').forEach((part) => { part.hidden = guests; });
  };
  const requireSignIn = () => {
    delete state.settings.requireSignIn;
    state.settings.hadAnonymous = true;
  };
  // Something that needs an account was switched on, or a file question added.
  const keepSignIn = () => {
    if (state.settings.requireSignIn === false && !takesAnonymous(state.settings, state.items)) {
      requireSignIn();
      toast('“Require sign in” is on again, because this needs it');
    }
    renderSignIn();
  };
  signInBox.addEventListener('change', () => void (async () => {
    if (signInBox.checked) requireSignIn();
    else {
      // Until they've said so, it's as it was.
      signInBox.checked = true;
      const file = state.items.find((item) => item.type === 'file');
      if (file) {
        await alertDialog(`A file someone adds is saved to their own account, so a form that asks for one needs people to sign in. Delete “${file.title.trim() || 'Untitled question'}” or change its type first${state.items.filter((item) => item.type === 'file').length > 1 ? ', and any other file questions' : ''}.`, { title: 'This form asks for a file' });
        return;
      }
      const lost = settingsNeedingSignIn(state.settings);
      if (lost.length && !await confirmDialog(`These need an account, so they'll be turned off:\n${lost.map((key) => `• ${SIGN_IN_SETTINGS[key]}`).join('\n')}`, { title: 'Let people answer without signing in?', confirmLabel: lost.length > 1 ? 'Turn them off' : 'Turn it off' })) return;
      for (const key of settingsNeedingSignIn(state.settings)) state.settings[key] = false;
      if (!state.settings.hideScores) delete state.settings.hideScores;
      state.settings.requireSignIn = false;
      state.settings.hadAnonymous = true;
    }
    renderSettings();
    results?.refreshHeader();
    markDirty();
  })());
  void anonymousStatus().then((status) => { takesGuests = Boolean(status?.available); renderSignIn(); });

  const renderSettings = () => {
    renderSignIn();
    root.querySelectorAll<HTMLInputElement>('[data-setting]').forEach((box) => { box.checked = Boolean(state.settings[box.dataset.setting as 'accepting']); });
    root.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('[data-setting-text]').forEach((area) => setText(area, String(state.settings[area.dataset.settingText as 'confirmation'] ?? '')));
    closedField.hidden = state.settings.accepting && !state.settings.closesAt;
    $('[data-hide-scores]').hidden = !state.settings.scores || !(featureOn('hiddenScores') || state.settings.hideScores);
    $('[data-email-copy]').hidden = !(featureOn('responseCopy') || state.settings.emailCopy !== undefined);
    $('[data-log-privacy]').hidden = !hidesScores(state.settings);
    const at = state.settings.closesAt;
    // Not while it's being typed in.
    if (document.activeElement !== closesInput) closesInput.value = at ? localInput(at) : '';
    const note = $('[data-closes-note]');
    note.hidden = !hasClosed(state.settings);
    note.textContent = note.hidden ? '' : 'That time has passed, so the form is closed. Clear it, or pick a later one, to take responses again.';
  };
  // When it was switched off is what responses are checked against.
  const noteClosing = (accepting: boolean) => {
    if (form) {
      // Its maker closes it for everyone at once. From anyone else it's a change
      // like any other, and the time is noted once it goes live (shared.ts).
      if (form.mine && form.live) void form.setAccepting(accepting).then(shareChanged, (error) => { state.settings.accepting = !accepting; renderSettings(); results?.refreshHeader(); markDirty(); setStatus(`Not ${accepting ? 'opened' : 'closed'}: ${errorMessage(error)}`); });
      return;
    }
    if (state.held) {
      // The rest of the draft waits, but this is for everyone at once.
      const { closedAt } = state.settings;
      saving = saving.catch(() => {}).then(async () => {
        if (!state.held) return;
        const next = openedOrClosed(await liveQuestions(), accepting, await serverNow() ?? Date.now());
        await store.formSpaces().putQuestions(rkey, next);
        heldLive = next;
        shareChanged();
      }).catch((error) => {
        state.settings.accepting = !accepting;
        if (closedAt) state.settings.closedAt = closedAt; else delete state.settings.closedAt;
        renderSettings();
        results?.refreshHeader();
        markDirty();
        setStatus(`Not ${accepting ? 'opened' : 'closed'}: ${errorMessage(error)}`);
      });
    }
    if (accepting) {
      if ((state.settings.closedAt || hasClosed(state.settings)) && hidesScores(state.settings)) toast('People may already have seen their scores.');
      delete state.settings.closedAt;
      return;
    }
    const at = new Date().toISOString();
    state.settings.closedAt = at;
    void serverNow().then((time) => {
      if (time === undefined || state.settings.closedAt !== at) return;
      // The server says only the second: the end of it, so an answer sent
      // just before closing doesn't count as late.
      state.settings.closedAt = new Date(time + 999).toISOString();
      markDirty();
    });
  };
  const closesInput = $<HTMLInputElement>('[data-closes-at]');
  // A datetime-local input takes local time, without a zone.
  const localInput = (iso: string) => new Date(Date.parse(iso) - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  closesInput.addEventListener('change', () => {
    const time = Date.parse(closesInput.value);
    const wasClosed = hasClosed(state.settings);
    if (Number.isFinite(time)) state.settings.closesAt = new Date(time).toISOString();
    else delete state.settings.closesAt;
    if (wasClosed && !hasClosed(state.settings) && hidesScores(state.settings)) toast('People may already have seen their scores.');
    renderSettings();
    results?.refreshHeader();
    markDirty();
  });
  root.querySelectorAll<HTMLInputElement>('[data-setting]').forEach((box) => box.addEventListener('change', () => {
    (state.settings as Record<string, unknown>)[box.dataset.setting!] = box.checked;
    if (box.dataset.setting === 'accepting') noteClosing(box.checked);
    if (box.dataset.setting === 'hideScores' && box.checked) state.settings.hadLog = true;
    keepSignIn();
    renderSettings();
    results?.refreshHeader();
    markDirty();
  }));
  root.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('[data-setting-text]').forEach((area) => area.addEventListener('input', () => {
    (state.settings as Record<string, unknown>)[area.dataset.settingText!] = area.value;
    markDirty();
  }));

  // --- Tabs ---
  let results: ResultsHandle | undefined;
  const showNoAnswers = () => {
    const panel = $('[data-form-panel="responses"]');
    panel.innerHTML = '<div class="form-card form-empty" data-no-answers><i class="fa-solid fa-lock form-empty__icon" aria-hidden="true"></i><h3></h3><p></p></div>';
    panel.querySelector('h3')!.textContent = `Only ${makerName} and the people they choose can read the answers`;
    panel.querySelector('p')!.textContent = 'If they\'ve made you a reviewer, sign out and in again: reading answers needs a permission that sign-ins from before didn\'t ask for.';
  };
  let shownTab: Tab = 'questions';
  const showTab = (next: Tab) => {
    shownTab = next;
    pointers?.place();
    live?.moved();
    root.querySelectorAll<HTMLElement>('[data-form-tab]').forEach((button) => button.setAttribute('aria-selected', String(button.dataset.formTab === next)));
    root.querySelectorAll<HTMLElement>('[data-form-panel]').forEach((panel) => { panel.hidden = panel.dataset.formPanel !== next; });
    if (next !== 'questions') { closeDesign(false); closeLogic(false); closeVersions(false); }
    if (next === 'responses') {
      if (form && !form.canRead) { showNoAnswers(); return; }
      if (!results && form) {
        results = mountResults($('[data-form-panel="responses"]'), {
          store: personal, rkey,
          reviewing: form.mine ? undefined : { maker: form.maker, name: makerName },
          state: () => {
            const answered = form.answered();
            // What's live can't be read just now: as the form is here, then.
            return { items: form.live ? itemsFrom(answered.items) : state.items, published: Boolean(form.live) || form.sent, hidden: form.hidden, sheet: form.sheet, settings: settingsFrom(answered.settings), title: String(answered.title ?? state.title), folder: state.folder };
          },
          record: () => ({ ...form.answered(), ...(state.folder ? { folder: state.folder } : {}) }),
          setHidden: (hidden) => { form.setHidden(hidden).catch((error) => setStatus(`Not saved: ${errorMessage(error)}`)); },
          setSheet: (sheet) => { form.setSheet(sheet).catch((error) => setStatus(`Not saved: ${errorMessage(error)}`)); },
          setAccepting: (accepting) => {
            state.settings.accepting = accepting;
            if (accepting && hasClosed(state.settings)) delete state.settings.closesAt;
            noteClosing(accepting);
            renderSettings();
            markDirty();
          },
          onCount: showCount,
          onSend: () => openSend(),
          flush: () => form.settled(),
        });
      } else if (!results) {
        results = mountResults($('[data-form-panel="responses"]'), {
          store, rkey,
          // Answers belong to the form people had, which a held draft isn't.
          state: () => ({
            published: state.published, hidden: state.hiddenResponses, sheet: state.sheet, folder: state.folder,
            ...(heldLive ? { items: itemsFrom(heldLive.items), settings: settingsFrom(heldLive.settings), title: String(heldLive.title ?? '') }
              : { items: state.items, settings: state.settings, title: state.title }),
          }),
          record: () => {
            const now = record(new Date().toISOString());
            if (!state.held) return now;
            if (!heldLive) { void loadHeld(); throw new Error('the form people are answering couldn\'t be read. Try again in a moment.'); }
            const { title, description, items, settings } = heldLive;
            return { ...now, title, description, items, settings };
          },
          setHidden: (hidden) => { state.hiddenResponses = hidden; markDirty(); },
          setSheet: (sheet) => { state.sheet = sheet; markDirty(); },
          setAccepting: (accepting) => {
            state.settings.accepting = accepting;
            noteClosing(accepting);
            // Opening again after the closing time means taking that off.
            if (accepting && hasClosed(state.settings)) delete state.settings.closesAt;
            renderSettings();
            markDirty();
          },
          onCount: showCount,
          onSend: () => openSend(),
          flush: () => save(),
        });
      } else results.reload();
    }
  };
  root.querySelectorAll<HTMLButtonElement>('[data-form-tab]').forEach((button) => button.addEventListener('click', () => showTab(button.dataset.formTab as Tab)));
  const countBadge = $('[data-form-count]');
  const showCount = (count: number | undefined) => { countBadge.hidden = !count; countBadge.textContent = String(count ?? ''); };

  // --- Folder and tags ---
  const folders = new Map<string, Folder>();
  const tags = new Map<string, Tag>();
  const folderButton = $<HTMLButtonElement>('[data-form-folder]');
  // Where you keep a shared one is only yours: the form is the same for everyone.
  let filing: Promise<unknown> = Promise.resolve();
  const organized = () => {
    renderOrganize();
    if (!shared) { markDirty(); return; }
    const { folder, tags: chosen } = state;
    filing = filing.then(async () => {
      const entry = await shared.entry;
      if (entry) await fileRef(personal, entry.rkey, { folder, tags: chosen });
    }).catch((error) => setStatus(`Could not save its folder and tags: ${errorMessage(error)}`));
  };
  const renderOrganize = () => {
    const folder = state.folder ? folders.get(state.folder) : undefined;
    const name = $('[data-form-folder-name]');
    name.hidden = !folder;
    name.textContent = folder?.name || '';
    folderButton.title = folder ? `In ${folderAncestors(folders, folder.rkey).map((f) => f.name).join(' › ')}` : 'Move to folder';
    const box = $('[data-form-tags]');
    box.replaceChildren(...state.tags.flatMap((key) => {
      const tag = tags.get(key);
      return tag ? [tagChip(tag, { onRemove: () => { state.tags = state.tags.filter((t) => t !== key); organized(); } })] : [];
    }));
  };
  folderButton.addEventListener('click', () => {
    showFolderPicker(folderButton, {
      folders, current: state.folder,
      onPick: (folder) => { state.folder = folder; organized(); },
      onCreate: async (name) => { const folder = await createFolder(personal, name); folders.set(folder.rkey, folder); return folder; },
      onError: (error) => setStatus(errorMessage(error)),
    });
  });
  const tagButton = $<HTMLButtonElement>('[data-form-tag-button]');
  tagButton.addEventListener('click', () => {
    showTagPicker(tagButton, {
      tags: () => [...tags.values()],
      selected: () => new Set(state.tags),
      onToggle: (key, on) => { state.tags = on ? [...state.tags.filter((t) => t !== key), key] : state.tags.filter((t) => t !== key); organized(); },
      onCreate: async (name) => { const tag = await createTag(personal, name, nextTagColor([...tags.values()])); tags.set(tag.rkey, tag); return tag; },
      onError: (error) => setStatus(errorMessage(error)),
    });
  });

  // --- Private / shared badge ---
  // A form is private until it is sent: then anyone with the link can see its
  // questions (never the answers).
  const visibility = $('[data-form-visibility]');
  let makerName = 'whoever made it';
  const whoReads = () => {
    if (form && !form.mine) return `Only ${makerName} and the people they choose`;
    const others = form?.reviewers.length ?? 0;
    return !others ? 'Only you' : `You and ${others === 1 ? 'your reviewer' : `your ${others} reviewers`}`;
  };
  const renderVisibility = () => {
    if (isTemplate) return;
    root.querySelectorAll('[data-who-reads]').forEach((element) => { element.textContent = whoReads(); });
    if (group) {
      visibility.innerHTML = `<i class="fa-solid ${shared ? 'fa-user-group' : 'fa-users'}" aria-hidden="true"></i> ${shared ? 'Shared with people' : 'In a group'}${state.published ? ' · Live' : ''}`;
      visibility.title = state.published ? `Anyone with the link can see the questions and answer. ${whoReads()} can read the answers.`
        : `Only ${shared ? 'the people it\'s shared with' : 'people in the group'} can open this form. It hasn't been sent yet.`;
      return;
    }
    visibility.innerHTML = state.published
      ? '<i class="fa-solid fa-earth-americas" aria-hidden="true"></i> Shared via link'
      : '<i class="fa-solid fa-lock" aria-hidden="true"></i> Private';
    visibility.title = state.published
      ? 'Anyone with the link can see the questions and answer. Only you can read the answers.'
      : 'Only you can see this form. Send it to get a link people can answer.';
    visibility.classList.toggle('is-shared', state.published);
  };
  renderVisibility();

  // --- Shared: people, and what the people answering have ---
  const shareChanged = () => { renderVisibility(); renderUpdate(); results?.refreshHeader(); };
  let updateTimer: number | undefined;
  function updateSoon() {
    if (!(form || state.held) || updateTimer) return;
    updateTimer = window.setTimeout(() => { updateTimer = undefined; renderUpdate(); }, 400);
  }
  const updateButton = $<HTMLButtonElement>('[data-update-now]');
  const waitingNow = () => (form ? form.live ? form.waiting(contentsNow()) : [] : state.held && heldLive ? whatChanges(heldLive, contentsNow()) : []);
  const renderUpdate = () => {
    const box = $('[data-form-update]');
    const waiting = shut() ? [] : waitingNow();
    if (box.hidden !== !waiting.length) holdStill(() => { box.hidden = !waiting.length; });
    if (!waiting.length) return;
    const listed = new Intl.ListFormat('en').format(waiting.map((text) => text[0].toLowerCase() + text.slice(1)));
    box.querySelector('[data-update-text]')!.textContent = `Not live yet: ${listed}.${!form || form.mine ? '' : ` Only ${makerName} can put this live.`}`;
    updateButton.hidden = Boolean(form && !form.mine);
  };
  // The form as everyone has it, saved, with every picture on your own account:
  // that's where the people answering get it from.
  const readyToSend = async () => {
    await saveAll();
    const ready = side ? side.contents : contentsNow();
    await (store as GroupStore).keepFiles({ items: storedItems(ready.items), settings: ready.settings });
    return ready;
  };
  // For one of your own: from here every save goes out again, and this one first.
  const letGo = async () => {
    const was = heldLive;
    state.held = false;
    heldLive = undefined;
    markDirty();
    try { await saveAll(); } catch (error) {
      state.held = true;
      heldLive = was;
      markDirty();
      throw error;
    }
  };
  updateButton.addEventListener('click', async () => {
    const gone = waitingNow().find((text) => / deleted$/.test(text) && text.includes('question'));
    if (gone && !await confirmDialog(`${gone}: people will stop seeing ${gone.startsWith('1 ') ? 'it' : 'them'}, and the answers to ${gone.startsWith('1 ') ? 'it' : 'them'} will no longer show in Responses.`, { title: 'Update the live form?', confirmLabel: 'Update' })) return;
    updateButton.disabled = true;
    updateButton.textContent = 'Updating…';
    try {
      if (form) await form.update(await readyToSend()); else await letGo();
      toast('The live form is up to date.');
      if (results && shownTab === 'responses') results.reload();
    } catch (error) { setStatus(`The live form wasn't updated: ${errorMessage(error)}`); } finally {
      updateButton.disabled = false;
      updateButton.textContent = 'Update the live form';
      shareChanged();
    }
  });

  // Adding the first person moves the form (groups/shareDocument.ts), so
  // everything is saved first and nothing here writes to it from then on.
  const shareWith = async (did: string, role: Access, say: (text: string) => void): Promise<never> => {
    try {
      if (!state.exists) version += 1;
      await saveAll();
      state.moving = true;
      await saving.catch(() => {});
      while (versions?.saving) await new Promise((resolve) => { window.setTimeout(resolve, 50); });
      const path = await shareDocument(store, rkey, { did, role }, say, 'form');
      live?.deleted();
      leaving = true;
      dropBackup();
      life.go(path, true);
      return await new Promise<never>(() => {});
    } catch (error) {
      state.moving = false;
      throw error;
    }
  };
  const peopleButton = $<HTMLButtonElement>('[data-form-people]');
  const peopleLabel = !group ? 'Share with people' : shared ? 'People with access' : 'Who can read the answers';
  peopleButton.hidden = isTemplate || (group ? !(shared ? shared.mine : form!.mine) : !maySharePeople());
  peopleButton.title = peopleLabel;
  peopleButton.setAttribute('aria-label', peopleLabel);
  const openPeople = () => {
    const name = state.title.trim() || 'Untitled form';
    const sent = () => state.published;
    if (form && !shared) peopleDialog(name, groupReviewers(form, group!.people!), true, reviewerSharing(sent), { heading: peopleLabel, closed: shareChanged });
    else peopleDialog(name, shared?.people(hold) ?? { members: async () => [], add: shareWith, setRole: async () => {}, remove: async () => {} }, maySharePeople(), formSharing(sent), { closed: shareChanged });
  };
  peopleButton.addEventListener('click', openPeople);

  const deleteShared = async () => {
    const answers = state.published ? ' Its link stops working, and you can no longer see the answers here.' : '';
    if (!await confirmDialog(`This deletes the form for everyone ${shared ? 'it\'s shared with' : 'in the group'}.${answers} This cannot be undone.`, { title: 'Delete this form?', confirmLabel: 'Delete', danger: true })) return;
    state.deleted = true;
    window.clearTimeout(timer);
    window.clearTimeout(retry);
    setStatus('Deleting…');
    try {
      await saving.catch(() => {});
      if (shared) { live?.leave(); await shared.remove(); } else {
        // What's left of it in your own space goes last, so this can be tried again.
        await form!.erase();
        if (state.exists || live) await store.deleteForm(rkey);
        live?.deleted();
        await personal.removeOwnForm(rkey);
      }
      dropBackup();
      life.go(group!.back, true);
    } catch (error) {
      await alertDialog(errorMessage(error), { title: 'The form couldn\'t be deleted' });
      life.reload();
    }
  };

  // --- Templates ---
  // Saves this form, then a private template with its questions and settings.
  // The form and its responses stay as they are.
  const saveFormAsTemplate = () => saveAsTemplate(store, 'form', {
    title: state.title.trim(),
    note: 'Responses aren\'t part of it, and new forms made from it start open and unsent.',
    save: saveAll,
    body: async () => contents(),
    setStatus,
    saved: savedText,
  });

  // Filling in the blanks of a template, in any title, description or option.
  // While it's on, Tab in a blank goes to the next one. In any other field Tab
  // moves to the next field, as always.
  type Field = HTMLInputElement | HTMLTextAreaElement;
  let filling = false;
  // The field with the blank chosen last, which may be typed over by now.
  let fillingAt: Field | undefined;
  const blankSpots = () => [...questionsPanel.querySelectorAll<Field>('input[type="text"], textarea')]
    .flatMap((field) => findBlanks(field.value).map((blank) => ({ field, ...blank })));
  const stopFill = () => { filling = false; fillingAt = undefined; forgetFill(); showFill(); };
  const goToBlank = (back = false) => {
    showTab('questions');
    const here = document.activeElement as Field | null;
    const spot = nextBlank(blankSpots(), ({ field, from, to }) => {
      if (field !== here) return !here || here.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1;
      return to <= (field.selectionStart ?? 0) ? -1 : from >= (field.selectionEnd ?? 0) ? 1 : 0;
    }, back);
    filling = true;
    spot?.field.focus();
    spot?.field.setSelectionRange(spot.from, spot.to);
    fillingAt = spot?.field;
    showFill();
  };
  const fillBar = createFillBar($('.form-editor'), { hint: 'Tab for the next, Esc to stop', next: () => goToBlank(), stop: stopFill });
  onPage(document, 'focusin', (event) => { if (event.target !== fillingAt) fillingAt = undefined; });
  questionsPanel.addEventListener('keydown', (event) => {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape' && filling) { event.preventDefault(); stopFill(); return; }
    const field = event.target as Field;
    if (event.key !== 'Tab' || !(field === fillingAt || (filling && blankSpots().some((spot) => spot.field === field)))) return;
    // Out of the last one, this Tab only finishes: going on would select the
    // next field, and typing would replace what's in it.
    event.preventDefault();
    if (blankSpots().length) goToBlank(event.shiftKey); else stopFill();
  });
  function showFill() {
    const left = filling ? blankSpots().length : 0;
    if (filling && !left) { filling = false; forgetFill(); }
    fillBar.show(left);
  }

  // Done, when editing a template: saves it and goes back to its page.
  const leaveTemplate = async () => {
    try {
      await saveAll();
      life.go(templatePath('form', rkey));
    } catch { /* the status line says why it couldn't be saved */ }
  };

  const removeTemplate = async () => {
    try {
      const deleted = await deleteTemplate(store, 'form', rkey, state.title.trim() || 'Untitled template', async () => {
        // Nothing may save it back.
        state.deleted = true;
        window.clearTimeout(timer);
        setStatus('Deleting…');
        await saving.catch(() => {});
      });
      if (deleted) leaveDeleted(FORMS_PATH, life);
    } catch (error) {
      state.deleted = false;
      setStatus(errorMessage(error));
    }
  };
  if (isTemplate) {
    for (const element of [folderButton, tagButton, $('[data-form-tags]'), $('[data-form-send]'), $('[data-form-tab="responses"]'), $('[data-setting="accepting"]').closest('label')!, $('[data-closes-field]')]) element.hidden = true;
    const done = $('[data-form-template-done]');
    done.hidden = false;
    done.addEventListener('click', () => void leaveTemplate());
    titleInput.placeholder = 'Untitled template';
    titleInput.setAttribute('aria-label', 'Template name');
    visibility.innerHTML = '<i class="fa-solid fa-shapes" aria-hidden="true"></i> Template';
    visibility.title = 'You are editing a template. If it is public, the public copy changes only when you update it from the template\'s page.';
  }

  // --- Menus ---
  const MENUS: Menu[] = [
    { id: 'file', label: 'File', items: [
      { id: 'send', label: 'Send…', icon: 'fa-solid fa-paper-plane' },
      ...(peopleButton.hidden ? [] : [{ id: 'people', label: `${peopleLabel}…`, icon: 'fa-solid fa-user-plus' }]),
      { id: 'preview', label: 'Preview', icon: 'fa-solid fa-eye' },
      'separator',
      { id: 'moveToFolder', label: 'Move to folder…', icon: 'fa-solid fa-folder-tree' },
      { id: 'tags', label: 'Tags…', icon: 'fa-solid fa-tag' },
      'separator',
      { id: 'spellcheck', label: 'Spelling and grammar check', icon: 'fa-solid fa-spell-check' },
      'separator',
      { id: 'saveVersion', label: 'Name this version…', icon: 'fa-solid fa-bookmark' },
      { id: 'versionHistory', label: 'Version history', shortcut: 'Mod+Alt+Shift+H', icon: 'fa-solid fa-clock-rotate-left' },
      { id: 'save', label: 'Save now', shortcut: 'Mod+S', icon: 'fa-solid fa-floppy-disk' },
      { id: 'saveAsTemplate', label: 'Save as template…', icon: 'fa-solid fa-shapes' },
      ...(group ? [{ id: 'makeCopy', label: 'Make a copy of your own', icon: 'fa-solid fa-copy' }] : []),
      ...(isTemplate || form?.mine ? ['separator' as const, { id: 'delete', label: isTemplate ? 'Delete' : 'Delete form', icon: 'fa-solid fa-trash' }] : []),
    ] },
  ];
  buildMenubar($('[data-form-menubar]'), {
    state: (id) => (id === 'spellcheck' ? { enabled: true, checked: spelling.enabled() } : { enabled: true }),
    run: (id) => {
      if (id === 'send') openSend();
      else if (id === 'preview') $('[data-form-preview]').click();
      else if (id === 'spellcheck') spelling.setEnabled(!spelling.enabled());
      else if (id === 'moveToFolder') folderButton.click();
      else if (id === 'tags') tagButton.click();
      else if (id === 'saveVersion') void saveVersion();
      else if (id === 'versionHistory') toggleVersions();
      else if (id === 'save') void save().catch(() => {});
      else if (id === 'saveAsTemplate') void saveFormAsTemplate();
      else if (id === 'people') openPeople();
      else if (id === 'makeCopy') void uploading.then(() => openCopy(record(new Date().toISOString())));
      else if (id === 'delete') void (isTemplate ? removeTemplate() : deleteShared());
    },
  }, isTemplate ? withoutMenuItem(templateMenus(MENUS), 'send')
    : [...(templatesOn ? [] : ['saveAsTemplate']), ...(group && !shared ? ['moveToFolder', 'tags'] : [])].reduce(withoutMenuItem, MENUS));
  onPage(document, 'keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void save().catch(() => {});
    }
    if ((event.metaKey || event.ctrlKey) && event.altKey && event.shiftKey && event.code === 'KeyH' && versions && !shut()) {
      event.preventDefault();
      toggleVersions();
    }
  });

  // --- Send ---
  const dialog = $<HTMLDialogElement>('[data-form-send-dialog]');
  const sendStatus = $('[data-send-status]');
  // Typed in Send to make a link that carries them. They're only in the link.
  const carried = new Map<string, string>();
  let domain: ReturnType<typeof createDomainPicker> | undefined;
  const linkQuery = () => {
    const query = new URLSearchParams((state.settings.linkValues ?? []).flatMap((name) => { const value = carried.get(name)?.trim(); return value ? [[name, value]] : []; })).toString();
    return query ? `?${query}` : '';
  };
  const link = () => `${domain?.url() ?? `${window.location.origin}${respondPath(form?.maker ?? store.did, rkey)}`}${linkQuery()}`;
  const showQr = async () => {
    const { qrSvg } = await import('./qr.ts');
    $('[data-send-qr-code]').innerHTML = await qrSvg(link(), state.settings.look, blobUrl);
  };
  const renderSendLink = () => {
    $<HTMLInputElement>('[data-send-link]').value = link();
    $<HTMLAnchorElement>('[data-send-open]').href = link();
    if (!$('[data-send-qr]').hidden) void showQr();
  };
  const renderSendValues = () => {
    const names = state.settings.linkValues ?? [];
    const box = $('[data-send-values]');
    box.hidden = !names.length;
    box.innerHTML = '<legend>Values in the link <small>optional</small></legend><p class="form-send__note">Saved with each response that comes from this link. People see that they\'re sent.</p>';
    for (const name of names) {
      const label = document.createElement('label');
      label.innerHTML = `<span>${esc(name)}</span><input type="text" class="form-field" maxlength="${LOGIC_MAX.link}" autocomplete="off">`;
      const input = label.querySelector('input')!;
      input.value = carried.get(name) ?? '';
      input.addEventListener('input', () => { carried.set(name, input.value); renderSendLink(); });
      box.append(label);
    }
  };
  const renderSend = () => {
    renderVisibility();
    const maySend = !form || form.mine;
    $('[data-send-unpublished]').hidden = state.published || !maySend;
    $('[data-send-others]').hidden = state.published || maySend;
    $('[data-send-others] p').textContent = `${makerName[0].toUpperCase()}${makerName.slice(1)} made this form, so only they can send it. The answers go to their account.`;
    $('[data-send-published]').hidden = !state.published;
    renderSendValues();
    renderSendLink();
  };
  // Logic that doesn't work is left out for people answering, so it's only
  // pointed out here.
  const renderSendProblems = () => {
    const box = $('[data-send-problems]');
    const problems = plan().problems.map((problem) => {
      const rule = state.settings.logic?.rules.find((entry) => entry.id === problem.rule);
      const score = state.settings.scores?.find((entry) => entry.id === problem.score);
      const item = state.items.find((entry) => entry.id === problem.item);
      const where = item ? `“${itemName(item)}”` : rule ? `${ruleText(rule, plan())}.` : score ? `Score “${scoreName(score)}”` : problem.page ? pageName(logicPages(state.items).find((page) => page.id === problem.page)!) : `Ending “${endingName(plan().endings, problem.ending!)}”`;
      return `<li>${esc(where)}<br><strong>${esc(problem.message)}</strong></li>`;
    });
    for (const item of state.items) {
      for (const problem of optionProblems(item)) problems.push(`<li>${esc(itemName(item))}<br><strong>${esc(problem)}</strong></li>`);
    }
    box.hidden = !problems.length;
    const more = problems.length - 5;
    box.innerHTML = problems.length ? `<p><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> <strong>${problems.length === 1 ? 'One thing' : `${problems.length} things`} to check in this form.</strong> People can still answer it; rules that don't work are skipped.</p>
      <ul>${problems.slice(0, 5).join('')}${more > 0 ? `<li>and ${more} more</li>` : ''}</ul>${logicOn() && plan().problems.length ? '<button type="button" class="form-link-button" data-send-logic>Open Logic</button>' : ''}` : '';
    box.querySelector('[data-send-logic]')?.addEventListener('click', () => { dialog.close(); void openLogic(); });
  };
  // Templates aren't sent, and an unpublished form has no link to move.
  const loadDomain = () => {
    if (!state.published || !featureOn('customDomains') || (form && !form.mine)) return;
    domain ??= createDomainPicker({ session: personal.oauthSession, kind: 'form', rkey, box: $('[data-send-domain]'), onChange: renderSendLink });
    void domain.load();
  };
  const openSend = () => {
    loadDomain();
    renderSendProblems();
    sendStatus.textContent = '';
    sendStatus.classList.remove('is-error');
    renderSend();
    dialog.showModal();
  };
  $('[data-form-send]').addEventListener('click', openSend);
  dialog.querySelectorAll('[data-send-close]').forEach((button) => button.addEventListener('click', () => dialog.close()));
  $('[data-send-publish]').addEventListener('click', async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    button.disabled = true;
    sendStatus.classList.remove('is-error');
    sendStatus.textContent = 'Making the form\'s spaces on your account…';
    try {
      // Save first, so the questions people see are the latest.
      if (!state.exists) version += 1;
      if (form) {
        await form.send(await readyToSend());
        state.published = true;
        markDirty();
      } else {
        await save();
        await store.formSpaces().publish(rkey, questionsRecord(state, new Date().toISOString()));
        state.published = true;
        if (live) markDirty(); else version += 1;
      }
      await save();
      if (form) shareChanged();
      sendStatus.textContent = '';
      renderSend();
      loadDomain();
      results?.reload();
      $<HTMLInputElement>('[data-send-link]').select();
    } catch (error) {
      sendStatus.classList.add('is-error');
      sendStatus.textContent = error instanceof FormPermissionError || error instanceof PermissionError
        ? 'AT Forms needs new permissions to publish forms. Sign out, then sign in again and approve them.'
        : `The form couldn't be published: ${errorMessage(error)}`;
    } finally {
      button.disabled = false;
    }
  });
  $('[data-send-copy]').addEventListener('click', () => {
    void navigator.clipboard.writeText(link()).then(
      () => { sendStatus.textContent = 'Link copied.'; },
      () => { $<HTMLInputElement>('[data-send-link]').select(); sendStatus.textContent = 'Press Ctrl+C to copy the link.'; },
    );
  });
  const qrToggle = $<HTMLButtonElement>('[data-send-qr-toggle]');
  qrToggle.addEventListener('click', async () => {
    const box = $('[data-send-qr]');
    const show = box.hidden;
    qrToggle.setAttribute('aria-pressed', String(show));
    if (show) await showQr();
    box.hidden = !show;
  });

  // --- Preview ---
  const previewLayer = $('[data-form-preview-layer]');
  $('[data-form-preview]').addEventListener('click', () => {
    previewLayer.hidden = false;
    document.body.classList.add('is-previewing');
    const settings = settingsFrom(state.settings);
    applyLook($('[data-preview-canvas]'), settings.look, blobUrl);
    mountFill($('[data-preview-body]'), {
      title: state.title,
      description: state.description,
      items: itemsFrom(storedItems(state.items)),
      settings,
      imageUrl: async (blob) => {
        const item = state.items.find((i) => i.image === blob);
        return (item && localImages.get(item.id)) || blobUrl(blob);
      },
      tryOut: 'This is a preview, so nothing was sent.',
      explain: true,
    });
    previewLayer.scrollTop = 0;
  });
  $('[data-preview-close]').addEventListener('click', () => { previewLayer.hidden = true; document.body.classList.remove('is-previewing'); });

  // --- Account ---
  wireAccountMenu($('[data-form-account]'), {
    accountLabel,
    onSignOut: async () => {
      if (!await confirmSignOut(accountLabel)) return;
      void save().finally(onSignOut);
    },
  });

  // --- Load ---
  const hydrate = (value: Record<string, unknown>) => {
    if (isTemplate) {
      state.template = templateFrom('form', value);
      state.title = typeof value.title === 'string' ? value.title : '';
      state.description = String(state.template.body.description);
      state.items = itemsFrom(state.template.body.items);
      state.settings = settingsFrom(state.template.body.settings);
      return;
    }
    state.title = typeof value.title === 'string' ? value.title : '';
    state.description = typeof value.description === 'string' ? value.description : '';
    state.items = itemsFrom(value.items);
    state.settings = settingsFrom(value.settings);
    state.published = value.published === true;
    state.held = state.published && value.held === true;
    state.hiddenResponses = Array.isArray(value.hiddenResponses) ? value.hiddenResponses.filter((k): k is string => typeof k === 'string') : [];
    state.sheet = value.sheet && typeof value.sheet === 'object' ? value.sheet : undefined;
    state.folder = docFolder(value);
    state.tags = docTags(value);
    state.brandKit = typeof value.brandKit === 'string' ? value.brandKit : undefined;
    if (typeof value.createdAt === 'string') state.createdAt = value.createdAt;
  };
  type Backup = { savedAt: number; record: Record<string, unknown>; from?: string; tried?: string[]; epoch?: string; seq?: number };
  const loadBackup = (): Backup | undefined => {
    try {
      const kept = JSON.parse(localStorage.getItem(backupKey) || 'null') as Backup | null;
      return kept && typeof kept.record === 'object' && kept.record ? kept : undefined;
    } catch { return undefined; }
  };
  // Only onto what it was made on. Otherwise it'd undo someone's work.
  const fitsOn = (backup: Backup, { updatedAt }: Record<string, unknown>) => backup.from === updatedAt || Boolean(backup.tried?.includes(String(updatedAt)));
  // Changes that don't fit any more, to offer as a form of their own.
  let setAside: Record<string, unknown> | undefined;
  const offerCopy = (message: string, value: Record<string, unknown>) => toast(message, { label: 'Save as a copy', run: () => { dropBackup(); void openCopy(value); } });
  // Whether a save from last time never finished.
  let restored = false;
  let clash = false;

  const startShared = (what: SharedForm) => {
    if (setAside) offerCopy('Changes made in this browser weren\'t saved, and the form has changed since.', setAside);
    // It was sent, but the copy everyone has doesn't say so yet.
    if (what.mine && what.sent && !state.published) { state.published = true; window.setTimeout(markDirty, 0); }
    if (shared) void shared.entry.then((entry) => { state.folder = entry?.folder; state.tags = entry?.tags ?? []; renderOrganize(); });
    if (!what.mine) {
      void loadProfile(what.maker).then(({ handle }) => {
        if (!handle) return;
        makerName = `@${handle}`;
        shareChanged();
        if (shownTab === 'responses') showTab('responses');
      }).catch(() => { /* as it was */ });
    }
    shareChanged();
    // Its maker may put something live, or make someone a reviewer.
    let asked = Date.now();
    const check = async () => {
      if (document.hidden || state.deleted || Date.now() - asked < 5000) return;
      asked = Date.now();
      await what.load(state.published || what.sent).then(shareChanged, () => { /* next time */ });
    };
    everyOnPage(() => void check(), LIVE_CHECK_MS);
    onPage(document, 'visibilitychange', () => void check());
    if (shared?.added) openPeople();
  };

  // --- Editing together ---
  const goLive = () => {
    const session = live!;
    seen = side!.form;
    for (const cid of blobsOf(side!.contents).keys()) files.add(cid);
    // The page is kept still by hand (holdStill).
    document.documentElement.style.overflowAnchor = 'none';
    const faces = document.createElement('span');
    faces.className = 'live-people';
    faces.dataset.livePeople = '';
    faces.setAttribute('role', 'group');
    faces.hidden = true;
    $('.doc-bar__actions').prepend(faces, cursorsButton({ store: personal, mine: true, viewers: group?.viewers }));
    pointers = mountPointers({
      main: $('.form-main'), tab: () => shownTab, moved: () => session.moved(),
      label: (id) => { const item = state.items.find((entry) => entry.id === id); return item ? itemName(item) : ''; },
    });
    // Goes to where someone is.
    const jumpTo = (who: string, name: string) => {
      const at = pointers!.where(who);
      if (!at) { setStatus(`${name} hasn't pointed at anything yet.`); return; }
      if (at.tab === 'responses') { setStatus(`${name} is looking at the responses.`); return; }
      if (at.tab !== shownTab && (at.tab === 'questions' || at.tab === 'settings')) showTab(at.tab);
      if (!pointers!.goTo(who)) setStatus(`${name}'s mouse isn't on the form right now.`);
    };

    session.attach({
      show: () => { if (busy.size) { behind = true; return; } takeIn(); seen = side!.form; },
      selected: () => pointers!.mine(),
      save: () => { if (session.unsaved) saveQuietly(); },
      saved: (_at, mine) => {
        state.exists = true;
        if (!mine && !session.unsaved) savedNow();
      },
      people: () => {
        if (own) showDevices(faces, session.people.length - 1); else void showPeople(faces, session.people, store.did, jumpTo);
        pointers!.keep(session.people.map(({ id }) => id));
      },
      note: ({ sheet, folder, tags: chosen, hiddenResponses }) => {
        Object.assign(state, { sheet: sheet ?? undefined, folder: docFolder({ folder }), tags: docTags({ tags: chosen }), hiddenResponses: listOr(hiddenResponses) });
        outside = JSON.stringify(outsideNow());
        justSet = true;
        renderOrganize();
        results?.refreshHeader();
        if (session.leading) saveQuietly();
      },
      cursor: (cursor) => { if (session.people.some(({ id }) => id === cursor.id)) pointers!.show(cursor); },
      connection: (up) => {
        faces.classList.toggle('is-away', !up);
        if (!up) pointers!.keep([]);
        setStatus(up ? 'Connected again' : OFFLINE);
      },
      stopping: () => {
        // What's being typed or moved goes in first.
        busy.clear();
        sendChanges();
        closing = true;
        stopEditing();
        setStatus('Editing together is stopping. Saving…');
      },
      ended: (why, unsent) => {
        // What was sent stays with the others, unless it stopped for everyone.
        const lost = unsent || (session.unsaved && (why === 'cap' || why === 'withdrawn' || why === 'broken'));
        const last = record(new Date().toISOString());
        keepBackup();
        if (own) {
          void ownEnded({
            why, lost, unsaved: session.unsaved, page, noun: 'form', back: FORMS_PATH, copy: () => openCopy(last),
            stillThere: async () => Boolean(await store.getOwnForm(rkey)),
            aside: () => { dropBackup(); keepAside(last); }, leaving: () => { leaving = true; },
          });
          return;
        }
        // Opened again, changes kept in this browser go back in if they still fit.
        if (why === 'changed') { leaving = true; life.reload(); return; }
        faces.hidden = true;
        pointers!.keep([]);
        stopEditing();
        endedNotice(page, why, { unsaved: lost, back: group!.back, copy: () => openCopy(last), shared: Boolean(shared), noun: 'form' });
        setStatus('Editing has stopped here');
      },
    });

    if (together!.leftBehind) {
      const { items, settings, ...rest } = contentsOf(together!.leftBehind.tree);
      offerCopy('Changes from an earlier session weren\'t saved, and the form has changed since.', { ...rest, items: storedItems(items), settings });
    }
    const backup = loadBackup();
    if (!backup) return;
    const kept = backup.record;
    const mine: LiveContents = {
      title: String(kept.title ?? ''), description: String(kept.description ?? ''), items: itemsFrom(kept.items), settings: settingsFrom(kept.settings),
      ...(typeof kept.brandKit === 'string' ? { brandKit: kept.brandKit } : {}), published: state.published, held: state.held || kept.held === true,
    };
    if (alike(contentsOf(treeOf(mine)), side!.contents)) { dropBackup(); return; }
    const fits = backup.epoch === session.info!.epoch ? backup.seq === session.seq : session.seq === 0 && Boolean(together!.record) && fitsOn(backup, together!.record!);
    if (fits) {
      takeOn(contentsOf(treeOf(mine)));
      markDirty();
      setStatus('Restored unsaved changes from this browser — saving…');
    } else {
      dropBackup();
      offerCopy('Changes made in this browser never reached the others, and the form has changed since.', kept);
    }
  };
  // Nothing changes from here on, but it can still be read.
  const stopEditing = () => {
    page.classList.add('is-ended');
    closeVersions(false);
    for (const part of [$('.form-main'), designPanel, logicPanel, versionsPanel, $('[data-version-viewer]'), versionsButton, $('.doc-bar__title-row'), $('[data-form-send]'), peopleButton]) part.inert = true;
    renderUpdate();
  };
  try {
    setStatus('Opening your private space…');
    const [remote, folderRecords, tagRecords, moved] = await Promise.all([
      together ? together.record : isTemplate ? store.getTemplate('form', rkey) : store.getForm(rkey),
      isTemplate || (group && !shared) ? [] : personal.listFolders().catch(() => []),
      isTemplate || (group && !shared) ? [] : personal.listTags().catch(() => []),
      // One that's still here can have been shared all the same, if that was cut short.
      isTemplate || group ? undefined : movedTo(store, rkey).catch(() => undefined),
    ]);
    if (moved) { life.replace(moved); return; }
    for (const folder of folderRecords.map(folderFrom)) folders.set(folder.rkey, folder);
    for (const tag of tagRecords.map(tagFrom)) tags.set(tag.rkey, tag);
    let backup = loadBackup();
    if (own?.live && remote) { hydrate(remote); base = remote; basedOn = String(remote.updatedAt); }
    if (group || live) {
      state.exists = Boolean(remote);
      if (own?.live) outside = JSON.stringify(outsideNow());
      else if (remote) hydrate(remote); else state.items = [newItem('choice')];
      // What's in this browser is looked at once the form is on screen.
      if (side) { const { items, settings, ...rest } = side.contents; Object.assign(state, { items, settings, title: rest.title, description: rest.description, brandKit: rest.brandKit, published: rest.published === true, held: rest.held === true }); }
      else if (backup) {
        restored = remote ? fitsOn(backup, remote) : true;
        if (restored) hydrate({ ...backup.record, published: remote?.published }); else setAside = backup.record;
        backup = undefined;
      }
    } else if (remote) {
      state.exists = true;
      const remoteAt = Date.parse(typeof remote.updatedAt === 'string' ? remote.updatedAt : '') || 0;
      // A newer local backup (from a save that didn't make it) wins, except
      // for what other pages change: the response list and the sheet link.
      base = remote;
      basedOn = String(remote.updatedAt);
      // A backup is only dropped once a save has finished, so one left behind
      // means the record or the questions people see may not have been written.
      // It is only written by itself over a version it knows about.
      const known = backup && (isTemplate ? backup.savedAt > remoteAt
        : backup.from === remote.updatedAt || Boolean(backup.tried?.includes(String(remote.updatedAt))));
      // Changed by someone else since: both are kept until the owner chooses.
      // (A backup from before this was noted is only asked about if it's newer.)
      clash = Boolean(backup && !known && !isTemplate && (backup.from || backup.tried?.length || backup.savedAt > remoteAt));
      if (backup && (clash || backup.savedAt > remoteAt)) hydrate({ ...backup.record, published: remote.published, held: remote.held === true || backup.record.held === true, hiddenResponses: remote.hiddenResponses, sheet: remote.sheet });
      else hydrate(remote);
      if (clash) basedOn = backup!.from;
      restored = Boolean(known);
    } else if (backup) {
      hydrate(backup.record);
    } else if (isTemplate) {
      // Templates are only made by saving a form as one.
      throw new Error('it may have been deleted, or it belongs to another account.');
    } else {
      // A new form starts with one multiple choice question, like Google Forms.
      state.items = [newItem('choice')];
      state.folder = takeNewDocumentFolder(rkey);
    }
  } catch (error) {
    if (error instanceof FormMoved) { life.replace(error.path); return; }
    setStatus('');
    $('[data-form-gate]').hidden = false;
    $('[data-form-gate-message]').textContent = error instanceof PermissionError ? error.message : `Could not open this ${isTemplate ? 'template' : 'form'}: ${errorMessage(error)}`;
    root.querySelectorAll<HTMLElement>('[data-form-panel], .form-tabs, [data-form-logic], [data-form-design]').forEach((el) => { el.hidden = true; });
    return;
  }

  titleInput.value = state.title;
  headingInput.value = state.title;
  iconButton.hidden = !(featureOn('icons') || state.settings.icon);
  wireIcon(iconButton, () => state.settings.icon, (icon) => { if (icon) state.settings.icon = icon; else delete state.settings.icon; markDirty(); });
  descriptionInput.value = state.description;
  requestAnimationFrame(() => autosize(descriptionInput));
  showPageTitle();
  renderItems();
  renderLook();
  renderSettings();
  endings.render();
  renderOrganize();
  renderVisibility();
  // What people read, and the preview, as they'd type in it. Rules look for
  // words the way people type them, so the Logic panel isn't checked.
  for (const part of [questionsPanel, $('[data-form-panel="settings"]'), designPanel, $('[data-preview-body]')]) spelling.watch(part);
  loaded = true;
  versions?.markSaved(versionOf(contentsNow()));
  setStatus(state.exists ? savedText() : 'New form');
  if (form) startShared(form);
  if (live) goLive();
  if (!group && !isTemplate) void offerAside({ key: backupKey, saveCopy, setStatus, leaving: () => { leaving = true; } });
  const going = {
    ready: () => !state.deleted && !state.moving && !conflict && !busy.size,
    leaving: () => { if (unsaved()) keepBackup(); leaving = true; },
  };
  const saveRest = async () => { if (unsaved()) await saveAll(); };
  if (own?.watch) joinWhenOpened(own.watch, { ...going, save: saveRest });
  // Together or in a group, whatever holds the file does this.
  if (!group && !own?.live) life.saveFirst(async () => { if (state.deleted || state.moving || leaving) return; if (conflict && unsaved()) throw new Error(CHANGED_ELSEWHERE); await uploading; await saveRest(); });
  if (own?.live) leaveWhenAlone(own.live.session, going);
  if (!state.exists) { version += 1; saveQuietly(); headingInput.focus(); }
  else if (clash) { conflict = true; version += 1; showConflict(false); setStatus(`Not saved: ${CHANGED_ELSEWHERE}`); }
  else if (restored) { version += 1; setStatus('Saving the changes from last time…'); saveQuietly(); }
  if (form ? form.live && form.canRead : state.published) {
    // The response count, in the background.
    void loadHeld().then(() => checkedResponses(personal.formSpaces(), rkey, form ? form.answered() : heldLive ?? { items: storedItems(state.items), settings: state.settings }, form?.maker)).then(({ responses }) => {
      const hidden = new Set(form ? form.hidden : state.hiddenResponses);
      showCount(responses.filter((r) => !isHidden(hidden, r)).length);
    }, () => {});
  }
  if (new URLSearchParams(window.location.search).get('tab') === 'responses' && !isTemplate) showTab('responses');
  else if (shouldFill(rkey)) goToBlank();
}
