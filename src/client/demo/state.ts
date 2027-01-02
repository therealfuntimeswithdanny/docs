// Whether this page is a demo (demo/index.ts): an editor with a sample in it,
// for someone who hasn't signed in. Kept apart from the rest of the demo so
// that editors can ask without loading it.

let on = false;
export const inDemo = () => on;
export const startDemo = () => { on = true; };

// What needs an account, or leads to a list of files there isn't one of.
export const DEMO_HIDDEN = [
  'share', 'publish', 'send', 'people', 'moveToFolder', 'tags', 'comments', 'makeCopy', 'saveAsTemplate', 'delete',
  'newDocument', 'openDocuments', 'newSheet', 'openSheets', 'newDeck', 'openDecks',
];

// The editors say when they've saved, which in a demo isn't so: the pill beside
// the name says what happens to changes instead.
export const saidInDemo = (text: string) => (/^(Saved|Saving|All changes saved|Opening your private|Unsaved|New document)/.test(text) ? '' : text);
