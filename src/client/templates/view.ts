import { deckPath, DECKS_PATH, DOCS_PATH, documentPath, formPath, FORMS_PATH, sheetPath, SHEETS_PATH } from '../routes.ts';
import type { DocsStore } from '../store.ts';
import type { FeatureId, HideTemplates } from '../../shared/features.ts';
import type { Template, TemplateKind } from '../../shared/templates.ts';

// What differs between templates of documents, spreadsheets, forms and presentations in the
// browser. How each kind looks is in its own module, loaded when it's needed,
// so the Documents tab never loads the spreadsheet code, say.

// `feature` is one it needs, besides its kind's own.
export type Starter = Pick<Template, 'title' | 'description' | 'body'> & { id: string; feature?: FeatureId };

// Where a picture or video in a template can be loaded from.
export type BlobUrl = (cid: string, type: 'image' | 'file') => Promise<string | undefined>;

export type TemplateView = {
  // The ones that come with the app. Their ids aren't 13 letters and digits,
  // so they can't be mistaken for record keys.
  starters: Starter[];
  // The small picture on a card. Only the template's own images are loaded,
  // never anything embedded from another site.
  thumb: (template: Pick<Template, 'title' | 'body'>, url: BlobUrl) => HTMLElement;
  // Fills the template's page. Resolves once it looks finished, which the
  // link preview screenshot waits for.
  show: (container: HTMLElement, template: Pick<Template, 'title' | 'body'>, url: BlobUrl) => Promise<void>;
};

type FileInfo = {
  // The tab its files are listed on, and which setting closes the row there.
  home: string;
  hide: HideTemplates;
  // The feature the files need, besides Templates.
  feature?: FeatureId;
  path: (rkey: string) => string;
  put: (store: DocsStore, rkey: string, record: Record<string, unknown>) => Promise<unknown>;
  view: () => Promise<TemplateView>;
};

export const TEMPLATE_FILES: Record<TemplateKind, FileInfo> = {
  document: {
    home: DOCS_PATH, hide: 'hideTemplates', path: documentPath,
    put: (store, rkey, record) => store.putDocument(rkey, record),
    view: async () => (await import('./documentView.ts')).documentView,
  },
  sheet: {
    home: SHEETS_PATH, hide: 'hideSheetTemplates', feature: 'sheets', path: sheetPath,
    put: (store, rkey, record) => store.putSheet(rkey, record),
    view: async () => (await import('./sheetView.ts')).sheetView,
  },
  form: {
    home: FORMS_PATH, hide: 'hideFormTemplates', feature: 'forms', path: formPath,
    put: (store, rkey, record) => store.putForm(rkey, record),
    view: async () => (await import('./formView.ts')).formView,
  },
  deck: {
    home: DECKS_PATH, hide: 'hideDeckTemplates', feature: 'decks', path: deckPath,
    put: (store, rkey, record) => store.putDeck(rkey, record),
    view: async () => (await import('./deckView.ts')).deckView,
  },
};

// The empty picture of a card: decoration, since the card says its name.
export function emptyThumb(kind: TemplateKind): HTMLElement {
  const thumb = document.createElement('span');
  thumb.className = `template-thumb template-thumb--${kind}`;
  thumb.setAttribute('aria-hidden', 'true');
  thumb.inert = true;
  return thumb;
}
