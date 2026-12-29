import { confirmSignOut } from './dialog.ts';
import { wireAccountMenu } from './accountMenu.ts';
import { featureOn } from './features.ts';
import type { FeatureId } from '../shared/features.ts';
import { deckPath, documentPath, formPath, sheetPath } from './routes.ts';
import { mountBell } from './notices/bell.ts';
import { createTid, type DocsStore } from './store.ts';

// The New page (/new): choose what to make, then open a new, empty one. Each
// choice opens a fresh address, as the New button on the home page does. Nothing
// is written until the editor has something to save.
//
// The number keys pick the choice that shows the same number (1 Document,
// 2 Spreadsheet, 3 Form, 4 Presentation). All but documents are only offered
// while their alpha or beta switch is on.

type Kind = 'document' | 'sheet' | 'form' | 'deck';

const PATH: Record<Kind, (rkey: string) => string> = { document: documentPath, sheet: sheetPath, form: formPath, deck: deckPath };

type NewPageOptions = {
  root: HTMLElement;
  store: DocsStore;
  avatarUrl?: string;
  accountLabel?: string;
  onSignOut: () => void;
};

export function mountNewPage({ root, store, avatarUrl, accountLabel, onSignOut }: NewPageOptions) {
  // The markup is the page's own HTML file (public/app/new.html); this fills in
  // what depends on who is signed in and which features are on.
  root.querySelectorAll<HTMLElement>('[data-feature]').forEach((element) => {
    element.hidden = !featureOn(element.dataset.feature as FeatureId);
  });
  // Set once the choices are settled, so a test or screenshot can wait for it.
  root.querySelector<HTMLElement>('.new-page')!.dataset.ready = '';
  if (avatarUrl) {
    const avatar = document.createElement('img');
    avatar.src = avatarUrl;
    avatar.alt = '';
    root.querySelector('[data-new-account]')!.replaceChildren(avatar);
  }
  mountBell(root.querySelector<HTMLElement>('[data-new-account]')!, store.oauthSession);
  wireAccountMenu(root.querySelector('[data-new-account]')!, {
    accountLabel,
    onSignOut: () => { void confirmSignOut(accountLabel).then((ok) => { if (ok) onSignOut(); }); },
  });

  // Once one choice is taken, the page stays put so a second press can't
  // open another file.
  let leaving = false;
  const choose = (kind: Kind) => {
    if (leaving) return;
    leaving = true;
    window.location.assign(PATH[kind](createTid()));
  };

  const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-new-kind]')];
  buttons.forEach((button) => {
    button.addEventListener('click', () => choose(button.dataset.newKind as Kind));
  });

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    // A choice that is switched off is hidden with its wrapper, so skip it.
    const button = buttons.find((item) => item.dataset.newKey === event.key && !item.closest('[hidden]'));
    if (!button) return;
    event.preventDefault();
    choose(button.dataset.newKind as Kind);
  });
}
