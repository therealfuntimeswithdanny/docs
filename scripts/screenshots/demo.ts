// Screenshot harness: runs the real editor against an in-memory store filled
// with demo documents, so landing-page screenshots need no sign-in. Built and
// driven by scripts/screenshots.mjs; never part of the deployed app.
//
// Query parameters: ?doc=<rkey> picks the demo document; for the Bluesky
// demo, &post=<at-uri>&cid=<cid>&handle=<handle>&did=<did> fill in the post
// and mention. ?home=<path> shows the home page at that path instead (for
// example /app or /app/folders/garden).
import { DOMParser } from 'prosemirror-model';
import { schema } from '../../src/client/editor/schema.ts';
import { leafletBlocksFromDoc } from '../../src/client/editor/leaflet.ts';
import type { DocsStore, ListPage, StoredRecord } from '../../src/client/store.ts';

const params = new URLSearchParams(window.location.search);
const DID = 'did:plc:demo';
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

const shares = new Map<string, Record<string, unknown>>();
const store = {
  did: DID,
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
  async blobUrl() { return undefined; },
} as unknown as DocsStore;

const root = document.getElementById('app')!;
const home = params.get('home');
if (home) {
  window.history.replaceState(null, '', home);
  const { mountHome } = await import('../../src/client/home.ts');
  await mountHome({ root, store, accountLabel: '@demo', onSignOut: () => {}, onImport: () => {} });
} else {
  document.body.classList.add('is-editor');
  const { mountEditor } = await import('../../src/client/editor/index.ts');
  await mountEditor({ root, store, rkey: params.get('doc') || 'field-notes', accountLabel: '@demo', onSignOut: () => {} });
}
document.body.dataset.ready = 'true';
