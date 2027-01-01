// Screenshot harness: runs the real editor against an in-memory store filled
// with demo documents, so landing-page screenshots need no sign-in. Built and
// driven by scripts/screenshots.mjs; never part of the deployed app.
//
// Query parameters: ?doc=<rkey> picks the demo document; for the Bluesky
// demo, &post=<at-uri>&cid=<cid>&handle=<handle>&did=<did> fill in the post
// and mention. ?home=<path> shows the home page at that path instead (for
// example /app or /app/folders/garden). ?sheet=<rkey> opens a demo spreadsheet,
// ?form=<rkey> a demo form and ?deck=<rkey> a demo presentation.
// Every alpha and beta feature is on unless ?features=<comma list> names the
// ones to turn on (empty for none); ?settings shows the Settings page.
// ?shared=<rkey> starts with that document shared.
import { DOMParser } from 'prosemirror-model';
import { schema } from '../../src/client/editor/schema.ts';
import { leafletBlocksFromDoc } from '../../src/client/editor/leaflet.ts';
import { demoDeck } from '../../src/client/demo/deck.ts';
import type { DocsStore, ListPage, StoredRecord } from '../../src/client/store.ts';
import type { TemplateKind } from '../../src/shared/templates.ts';

const params = new URLSearchParams(window.location.search);
const DID = 'did:plc:demo';
const home = params.get('home');
const esc = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const atomHtml = (name: string, attrs: Record<string, unknown>) => `<div data-pm-node="${name}" data-attrs="${esc(JSON.stringify(attrs))}"></div>`;

const leaflet = (html: string) => {
  const container = document.createElement('div');
  container.innerHTML = html;
  const doc = DOMParser.fromSchema(schema).parse(container);
  const title = doc.firstChild?.textContent || 'Untitled';
  return { $type: 'pub.leaflet.document', author: DID, title, pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: leafletBlocksFromDoc(doc) }] };
};

const fieldNotes = (extra = '') => `
<h1 class="editor-title">Field notes</h1>
<p>Notes from three days on the coast, written up while they were still fresh. The tide tables were <em>wrong twice</em>, which turned out to be the best part.</p>
<h2>What to bring next time</h2>
<ul><li><p>Waterproof boots, not the trail runners</p></li><li><p>A paper map of the headland paths</p></li><li><p>Twice as much coffee as seems reasonable</p></li></ul>
<h2>Tide log</h2>
<table><tr><th>Day</th><th>Low tide</th><th>Notes</th></tr>
<tr><td>Friday</td><td>06:42</td><td>Rock pools by the north steps</td></tr>
<tr><td>Saturday</td><td>07:31</td><td>Fog until ten, seals at the point</td></tr>
<tr><td>Sunday</td><td>08:15</td><td>Southern cove, best of the trip</td></tr></table>
${extra}`;

const proposal = (stage: number) => `
<h1 class="editor-title">Community garden proposal</h1>
<p>We'd like to turn the empty lot on Alder Street into a shared garden${stage > 0 ? ' with twelve raised beds, a tool shed and a rain barrel' : ''}.</p>
<h2>Why here</h2>
<p>The lot gets full sun from mid-morning, it's a five-minute walk from the school, and the city has already offered a water hookup.${stage > 1 ? ' Neighbors on both sides have signed on to help.' : ''}</p>
${stage > 1 ? '<h2>Budget</h2><table><tr><th>Item</th><th>Cost</th></tr><tr><td>Lumber for beds</td><td>$1,200</td></tr><tr><td>Soil and compost</td><td>$800</td></tr><tr><td>Tool shed</td><td>$650</td></tr></table>' : ''}
${stage > 2 ? '<h2>Next steps</h2><ol><li><p>Present to the neighborhood council on the 9th</p></li><li><p>Apply for the city greening grant</p></li><li><p>Build day in early spring</p></li></ol>' : ''}`;

const handle = params.get('handle') || 'you.bsky.social';
const mentionDid = params.get('did') || DID;
const postUri = params.get('post') || '';
const postCid = params.get('cid') || '';
const mention = `<a data-mention-did="${esc(mentionDid)}" data-mention-handle="${esc(handle)}">@${esc(handle)}</a>`;
const atmosphere = `
<h1 class="editor-title">Notes from the meetup</h1>
<p>Thanks to ${mention} for hosting, and to everyone who brought a laptop and a question. Here's what we covered.</p>
<h2>The thread that started it</h2>
${postUri ? atomHtml('bsky_post', { url: `https://bsky.app/profile/${handle}`, uri: postUri, cid: postCid }) : ''}
<h2>Further reading</h2>
${atomHtml('link_card', { url: 'https://atproto.com/guides/spaces', title: 'Spaces', description: 'Private, permissioned data on AT Protocol.' })}
<p>Next meetup is the second Thursday of the month. Bring a friend.</p>`;

const spelling = `
<h1 class="editor-title">Choosing a PDS</h1>
<p>Most people start on Bluesky's own servers, but you can move your account to a community host like Eurosky or Blacksky whenever you like.</p>
<p>Your posts, your follows and your documents come with you, because they live in your repo, not in the app.</p>`;

const simple = (title: string, body: string) => leaflet(`<h1 class="editor-title">${esc(title)}</h1><p>${esc(body)}</p>`);

const now = Date.now();
const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
const documents = new Map<string, Record<string, unknown>>([
  ['field-notes', { createdAt: iso(4000), updatedAt: iso(2), title: 'Field notes', document: leaflet(fieldNotes()), folder: 'travel', tags: ['t-ideas'] }],
  ['proposal', { createdAt: iso(3000), updatedAt: iso(1), title: 'Community garden proposal', document: leaflet(proposal(3)), folder: 'garden', tags: ['t-draft', 't-council'] }],
  ['meetup', { createdAt: iso(2000), updatedAt: iso(3), title: 'Notes from the meetup', document: leaflet(atmosphere), tags: ['t-shared'] }],
  ['spelling', { createdAt: iso(1800), updatedAt: iso(40), title: 'Choosing a PDS', document: leaflet(spelling), tags: ['t-ideas'] }],
  ['budget', { createdAt: iso(2900), updatedAt: iso(180), title: 'Garden budget', document: simple('Garden budget', 'Lumber, soil, the shed and a rain barrel.'), folder: 'garden', tags: ['t-council'] }],
  ['planting', { createdAt: iso(2800), updatedAt: iso(1500), title: 'Planting calendar', document: simple('Planting calendar', 'What goes in the beds each month.'), folder: 'garden-plans' }],
  ['packing', { createdAt: iso(5000), updatedAt: iso(4300), title: 'Packing list', document: simple('Packing list', 'Boots, maps, coffee.'), folder: 'travel' }],
]);
const folders: StoredRecord[] = [
  { rkey: 'garden', value: { name: 'Garden project', createdAt: iso(3100) } },
  { rkey: 'garden-plans', value: { name: 'Plans', parent: 'garden', createdAt: iso(3050) } },
  { rkey: 'travel', value: { name: 'Travel', createdAt: iso(5100) } },
  { rkey: 'work', value: { name: 'Work', createdAt: iso(6000) } },
];
const tags: StoredRecord[] = [
  { rkey: 't-draft', value: { name: 'Draft', color: 'orange', createdAt: iso(6000) } },
  { rkey: 't-council', value: { name: 'Council', color: 'green', createdAt: iso(6000) } },
  { rkey: 't-ideas', value: { name: 'Ideas', color: 'blue', createdAt: iso(6000) } },
  { rkey: 't-shared', value: { name: 'Shared', color: 'purple', createdAt: iso(6000) } },
];
const templates: StoredRecord[] = [
  { rkey: 'council-update', value: { createdAt: iso(900), updatedAt: iso(20), title: 'Council update', description: 'Monthly progress for the neighborhood council.', document: leaflet(`
<h1 class="editor-title">Council update</h1>
<p>What the garden group did this month, and what we need from the council.</p>
<h2>Progress</h2><ul><li><p>Beds built</p></li><li><p>Volunteers signed up</p></li><li><p>Money raised</p></li></ul>
<h2>Spending</h2><table><tr><th>Item</th><th>Budget</th><th>Spent</th></tr><tr><td>Lumber</td><td></td><td></td></tr><tr><td>Soil</td><td></td><td></td></tr><tr><td>Tools</td><td></td><td></td></tr></table>
<h2>What we need</h2><ol><li><p>Decisions</p></li><li><p>Permits</p></li></ol>`) } },
  { rkey: 'trip-journal', value: { createdAt: iso(5000), updatedAt: iso(4000), title: 'Trip journal', description: 'One page for each day away.', document: leaflet(`
<h1 class="editor-title">Trip journal</h1>
<p><strong>Where:</strong> </p><p><strong>Weather:</strong> </p>
<h2>Today</h2><p>The route, the people and the best thing we ate.</p>
<h2>Worth remembering</h2><ul><li><p>Seen</p></li><li><p>Heard</p></li><li><p>Learned</p></li></ul>
<h2>Tomorrow</h2><p>Where to start, and when to set the alarm.</p>`) } },
];
const version = (minutesAgo: number, stage: number, kind: string, name?: string): StoredRecord => ({
  rkey: `v${minutesAgo}`,
  value: { document: 'proposal', createdAt: iso(minutesAgo), kind, title: 'Community garden proposal', content: leaflet(proposal(stage)), ...(name ? { name } : {}) },
});
const versions: StoredRecord[] = [
  version(4, 3, 'manual', 'Sent to the council'),
  version(38, 2, 'auto'),
  version(52, 2, 'auto'),
  version(95, 1, 'manual', 'First full draft'),
  version(1500, 0, 'auto'),
];

// --- Spreadsheets ---
type DemoCell = { v: string; s?: Record<string, unknown> };
const head = { b: true, fill: '#ceead6', color: '#1f1f1f' };
const money = { fmt: 'currency', dp: 2 };
const budgetCells = (stage: number): Record<string, DemoCell> => {
  const cells: Record<string, DemoCell> = {};
  const header = ['Item', 'Category', 'Qty', 'Unit cost', 'Total'];
  header.forEach((text, i) => { cells[`${'ABCDE'[i]}1`] = { v: text, s: { ...head, ...(i > 1 ? { align: 'right' } : {}) } }; });
  const lines: Array<[string, string, string, string]> = [
    ['Lumber for beds', 'Build', '12', '48'], ['Soil and compost', 'Build', '30', '26.5'], ['Tool shed', 'Build', '1', '650'],
    ['Rain barrel', 'Water', '2', '85'], ['Seed starter kit', 'Plants', '6', '19.99'], ['Gloves and tools', 'Plants', '10', '14.25'],
    ['Signs and paint', 'Community', '1', '120'],
  ].slice(0, stage > 0 ? 7 : 4) as Array<[string, string, string, string]>;
  lines.forEach(([item, cat, qty, cost], i) => {
    const row = i + 2;
    cells[`A${row}`] = { v: item };
    cells[`B${row}`] = { v: cat };
    cells[`C${row}`] = { v: qty };
    cells[`D${row}`] = { v: cost, s: money };
    cells[`E${row}`] = { v: `=C${row}*D${row}`, s: money };
  });
  const last = lines.length + 1;
  const total = last + 1;
  cells[`A${total}`] = { v: 'Total', s: { b: true } };
  cells[`E${total}`] = { v: `=SUM(E2:E${last})`, s: { ...money, b: true, fill: '#e6f4ea', color: '#1f1f1f' } };
  cells[`A${total + 1}`] = { v: 'Grant covers', s: { i: true } };
  cells[`E${total + 1}`] = { v: '2500', s: { ...money, i: true } };
  cells[`A${total + 2}`] = { v: 'Still to raise', s: { b: true } };
  cells[`E${total + 2}`] = { v: `=MAX(0,E${total}-E${total + 1})`, s: { ...money, b: true, color: '#a63d2a' } };
  return cells;
};
const workbookOf = (stage: number) => ({ tabs: [
  { id: 'budget', name: 'Budget', cells: budgetCells(stage), cols: { A: 190, B: 120, C: 70, D: 110, E: 120 }, frozenRows: 1 },
  { id: 'schedule', name: 'Schedule', cells: { A1: { v: 'Task', s: head }, B1: { v: 'Due', s: head }, A2: { v: 'Council meeting' }, B2: { v: '2027-03-09' } } },
] });
const sheets = new Map<string, Record<string, unknown>>([
  ['garden-budget', { createdAt: iso(2600), updatedAt: iso(2), title: 'Garden budget', workbook: workbookOf(2), folder: 'garden', tags: ['t-council'] }],
  ['volunteers', { createdAt: iso(2400), updatedAt: iso(300), title: 'Volunteer roster', workbook: { tabs: [{ id: 'v', name: 'Roster', cells: { A1: { v: 'Name', s: head } } }] }, folder: 'garden', tags: ['t-draft'] }],
  ['trip-costs', { createdAt: iso(5200), updatedAt: iso(4000), title: 'Trip costs', workbook: { tabs: [{ id: 't', name: 'Costs', cells: { A1: { v: 'Item', s: head } } }] }, folder: 'travel' }],
]);
// --- Presentations ---
const decks = new Map<string, Record<string, unknown>>([
  ['cleanup', { title: 'Coast cleanup day', createdAt: iso(3000), updatedAt: iso(3), deck: demoDeck }],
  ['garden-pitch', { title: 'Garden pitch to the council', createdAt: iso(2900), updatedAt: iso(35), deck: demoDeck, folder: 'garden', tags: ['t-council'] }],
  ['build-day', { title: 'Build day briefing', createdAt: iso(2700), updatedAt: iso(180), deck: demoDeck, folder: 'garden', tags: ['t-council', 't-draft'] }],
  ['seed-swap', { title: 'Seed swap talk', createdAt: iso(4200), updatedAt: iso(1600), deck: demoDeck, folder: 'garden', tags: ['t-ideas'] }],
  ['trip-photos', { title: 'Three days on the coast', createdAt: iso(5200), updatedAt: iso(4100), deck: demoDeck, folder: 'travel', tags: ['t-shared'] }],
]);
// The cleanup presentation as it was: fewer slides the further back it goes.
const deckVersion = (minutesAgo: number, slides: number, kind: string, name?: string): StoredRecord => ({
  rkey: `kv${minutesAgo}`,
  value: { deck: 'cleanup', createdAt: iso(minutesAgo), kind, title: 'Coast cleanup day', content: { ...demoDeck, slides: (demoDeck.slides as unknown[]).slice(0, slides) }, ...(name ? { name } : {}) },
});
const deckVersions: StoredRecord[] = [
  deckVersion(6, 6, 'manual', 'Sent to the volunteers'),
  deckVersion(38, 5, 'auto'),
  deckVersion(115, 4, 'manual', 'Before the map'),
  deckVersion(1500, 2, 'auto'),
];

const sheetVersion = (minutesAgo: number, stage: number, kind: string, name?: string): StoredRecord => ({
  rkey: `sv${minutesAgo}`,
  value: { sheet: 'garden-budget', createdAt: iso(minutesAgo), kind, title: 'Garden budget', content: workbookOf(stage), ...(name ? { name } : {}) },
});
const sheetVersions: StoredRecord[] = [
  sheetVersion(5, 2, 'manual', 'Sent to the council'),
  sheetVersion(41, 2, 'auto'),
  sheetVersion(120, 1, 'manual', 'Added the shed'),
  sheetVersion(1500, 0, 'auto'),
];

const sheetTemplates: StoredRecord[] = [
  { rkey: 'season-budget', value: { createdAt: iso(900), updatedAt: iso(20), title: 'Garden season budget', description: 'What each season needs, and what it costs.', workbook: workbookOf(2) } },
];
const signUp = {
  description: 'Pick the days that suit you. No experience needed.',
  items: [
    { id: 'days', type: 'checkboxes', title: 'Which days can you help?', required: true, options: ['Weekday evenings', 'Saturday', 'Sunday'] },
    { id: 'jobs', type: 'choice', title: 'What would you like to do?', options: ['Build beds', 'Plant', 'Water', 'Anything'] },
    { id: 'notes', type: 'paragraph', title: 'Anything we should know?' },
  ],
  settings: {},
};
const formTemplates: StoredRecord[] = [
  { rkey: 'volunteer-sign-up', value: { createdAt: iso(900), updatedAt: iso(20), title: 'Volunteer sign-up', description: 'Who can help, and on which days.', form: signUp } },
];
// --- Forms' branding ---
// Drawn here, since the demo has no PDS to keep pictures on.
const sprout = (leaf: string, ground: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="192" height="192"><circle cx="48" cy="48" r="46" fill="${ground}"/><path d="M48 78V44" stroke="${leaf}" stroke-width="6" stroke-linecap="round"/><path d="M48 50C48 32 36 24 20 24c0 18 10 28 28 26ZM48 42c0-14 9-22 26-22 0 16-9 24-26 22Z" fill="${leaf}"/></svg>`;
const pictures: Record<string, string> = { 'demo-logo': sprout('#ffffff', '#2f6b3c'), 'demo-logo-dark': sprout('#163a20', '#a9d8b2') };
const picture = (cid: string) => ({ $type: 'blob', ref: { $link: cid }, mimeType: 'image/svg+xml', size: pictures[cid].length });
const brandKits: StoredRecord[] = [
  { rkey: 'maple-street', value: { createdAt: iso(900), updatedAt: iso(20), name: 'Maple Street Garden', include: ['background'], look: {
    accent: '#2f6b3c', background: '#eef3e8', headingFont: 'Bricolage Grotesque', bodyFont: 'Work Sans',
    logo: { image: picture('demo-logo'), dark: picture('demo-logo-dark'), alt: 'A sprout' },
    brand: { name: 'Maple Street Garden', tagline: 'Growing food with our neighbors', url: 'https://maplestreet.example/', footer: 'Questions? Come by on Saturdays, 9 to 12.',
      links: [{ label: 'Website', url: 'https://maplestreet.example/' }, { label: 'Email us', url: 'mailto:hello@maplestreet.example' }] },
  } } },
  { rkey: 'supper-club', value: { createdAt: iso(800), updatedAt: iso(30), name: 'Supper club', include: [], look: {
    accent: '#c2410c', headingFont: 'Lora', bodyFont: 'Lora', logo: { emoji: '🍲' }, brand: { name: 'Supper club' },
  } } },
];
const potluck = {
  description: 'Join us for food and games. Let us know you are coming by Friday.',
  items: [
    { id: 'name', type: 'short', title: 'Your name', required: true },
    { id: 'night', type: 'choice', title: 'Which night works best?', required: true, options: ['Friday', 'Saturday', 'Sunday'] },
    { id: 'bring', type: 'short', title: 'What will you bring?' },
  ],
  settings: { look: { cover: { art: 'hills' }, logo: { emoji: '🍲' } } },
};
const forms: StoredRecord[] = [
  { rkey: 'spring-volunteers', value: { createdAt: iso(800), updatedAt: iso(15), title: 'Spring volunteers', ...signUp, folder: 'garden', tags: ['t-council'] } },
  { rkey: 'potluck', value: { createdAt: iso(2600), updatedAt: iso(300), title: 'Winter potluck RSVP', ...potluck, tags: ['t-shared'] } },
];

const shares = new Map<string, Record<string, unknown>>();
if (params.get('shared')) shares.set(params.get('shared')!, { title: 'Shared', document: {}, access: 'reader', updatedAt: iso(1) });
let settings: Record<string, unknown> | undefined = {
  theme: params.get('theme') || 'system',
  features: (params.get('features') ?? 'docSharing,sheets,forms').split(',').filter(Boolean),
  updatedAt: iso(0),
};
const store = {
  did: DID,
  async getSettings() { return settings; },
  async putSettings(record: Record<string, unknown>) { settings = record; },
  async getShare(rkey: string) { return shares.get(rkey); },
  async putShare(rkey: string, record: Record<string, unknown>) { shares.set(rkey, record); },
  async deleteShare(rkey: string) { shares.delete(rkey); },
  async listDocuments() { return [...documents].map(([rkey, value]) => ({ rkey, value })); },
  async getDocument(rkey: string) { return documents.get(rkey); },
  async putDocument(rkey: string, record: Record<string, unknown>) { documents.set(rkey, record); },
  async patchDocument(rkey: string, patch: Record<string, unknown>) {
    const record = { ...documents.get(rkey) };
    for (const [key, value] of Object.entries(patch)) { if (value === undefined) delete record[key]; else record[key] = value; }
    documents.set(rkey, record);
    return record;
  },
  async listSheets() { return [...sheets].map(([rkey, value]) => ({ rkey, value })); },
  async getSheet(rkey: string) { return sheets.get(rkey); },
  async putSheet(rkey: string, record: Record<string, unknown>) { sheets.set(rkey, record); },
  async patchSheet(rkey: string, patch: Record<string, unknown>) {
    const record = { ...sheets.get(rkey), ...patch };
    sheets.set(rkey, record);
    return record;
  },
  async deleteSheet(rkey: string) { sheets.delete(rkey); },
  async listSheetVersions(): Promise<ListPage> { return { records: sheetVersions }; },
  async putSheetVersion() { /* demo: keep the seeded list stable */ },
  async listDecks() { return [...decks].map(([rkey, value]) => ({ rkey, value })); },
  async getDeck(rkey: string) { return decks.get(rkey); },
  async putDeck(rkey: string, record: Record<string, unknown>) { decks.set(rkey, record); },
  async patchDeck(rkey: string, patch: Record<string, unknown>) {
    const record = { ...decks.get(rkey), ...patch };
    decks.set(rkey, record);
    return record;
  },
  async listDeckVersions(): Promise<ListPage> { return { records: deckVersions }; },
  async putDeckVersion() { /* demo */ },
  async listFormVersions(): Promise<ListPage> { return { records: [] }; },
  async putFormVersion() { /* demo */ },
  async listForms() { return home === '/app/forms' ? forms : []; },
  async listOwnForms() { return this.listForms(); },
  async listImages() { return []; },
  async listPrivateFiles() { return []; },
  async listGroupRefs() { return []; },
  async getForm(rkey: string) { return forms.find((form) => form.rkey === rkey)?.value; },
  async putForm() { /* demo */ },
  async listBrandKits() { return brandKits; },
  async putBrandKit() { /* demo */ },
  async listTemplates(kind: TemplateKind) { return { document: templates, sheet: sheetTemplates, form: formTemplates, deck: [] }[kind]; },
  async listShares() { return new Map(); },
  async listFolders() { return folders; },
  async putFolder() { /* demo */ },
  async deleteFolder() { /* demo */ },
  async listTags() { return tags; },
  async putTag() { /* demo */ },
  async deleteTag() { /* demo */ },
  async deleteDocument(rkey: string) { documents.delete(rkey); },
  async listVersions(): Promise<ListPage> { return { records: versions }; },
  async putVersion() { /* demo: keep the seeded list stable */ },
  async getDictionary() { return { words: ['PDS'], ignored: [] }; },
  async updateDictionary() { /* demo */ },
  async uploadBlob() { throw new Error('Uploads are off in the demo.'); },
  async blobUrl(cid: string) { return pictures[cid] && `data:image/svg+xml,${encodeURIComponent(pictures[cid])}`; },
  async imageUrl() { return undefined; },
} as unknown as DocsStore;

const root = document.getElementById('app')!;
const { loadSettings } = await import('../../src/client/features.ts');
await loadSettings(store);
if (params.has('settings')) {
  window.history.replaceState(null, '', '/app/settings');
  const { mountSettings } = await import('../../src/client/settings.ts');
  mountSettings({ root, store, accountLabel: '@demo', handle: 'demo.bsky.social', onSignOut: () => {} });
} else if (home) {
  window.history.replaceState(null, '', home);
  const { mountHome } = await import('../../src/client/home.ts');
  await mountHome({ root, store, accountLabel: '@demo', onSignOut: () => {}, onImport: () => {}, onImportSheet: () => {}, onImportDeck: () => {}, onMount: () => {} });
} else if (params.get('form')) {
  document.body.classList.add('is-form');
  const { mountFormEditor } = await import('../../src/client/forms/editor.ts');
  await mountFormEditor({ root, store, rkey: params.get('form')!, accountLabel: '@demo', onSignOut: () => {} });
} else if (params.get('deck')) {
  document.body.classList.add('is-editor', 'is-deck');
  const { mountDeckEditor } = await import('../../src/client/decks/editor.ts');
  await mountDeckEditor({ root, store, rkey: params.get('deck')!, accountLabel: '@demo', onSignOut: () => {} });
} else if (params.get('sheet')) {
  document.body.classList.add('is-editor', 'is-sheet');
  const { mountSheetEditor } = await import('../../src/client/sheets/editor.ts');
  await mountSheetEditor({ root, store, rkey: params.get('sheet')!, accountLabel: '@demo', onSignOut: () => {} });
} else {
  document.body.classList.add('is-editor');
  const { mountEditor } = await import('../../src/client/editor/index.ts');
  await mountEditor({ root, store, rkey: params.get('doc') || 'field-notes', accountLabel: '@demo', onSignOut: () => {} });
}
document.body.dataset.ready = 'true';
