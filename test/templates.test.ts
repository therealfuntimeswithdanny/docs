import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { docFromLeaflet, docTitle, leafletBlocksFromDoc } from '../src/client/editor/leaflet.ts';
import { STARTERS } from '../src/client/templates/starters.ts';
import {
  changedSincePublished, documentFromTemplate, fetchSharedTemplate, newTemplateRecord, parseTemplateUri, publicTemplateRecord,
  renamedTemplateRecord, SHARED_TEMPLATE_ROUTE, sharedTemplatePath, templateFrom, templateShareDescription,
} from '../src/shared/templates.ts';
import { previewImagePrefix, previewTags } from '../src/worker/share.ts';

const ME = 'did:plc:me';
const THEM = 'did:plc:them';
const NOW = '2026-12-21T12:00:00.000Z';
const LATER = '2026-12-22T12:00:00.000Z';
const SOURCE = `at://${THEM}/cc.coffeencode.docs.templateShare/3lsource`;
const blocks = [{ block: { $type: 'pub.leaflet.blocks.text', plaintext: 'Agenda' } }];
const body = { $type: 'pub.leaflet.document', author: THEM, title: 'Weekly sync', pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks }], extra: 'x' };
// A private record with everything that must never leave it.
const privateRecord = {
  $type: 'cc.coffeencode.docs.template', createdAt: NOW, updatedAt: NOW, title: 'Weekly sync', description: 'For Mondays', document: body,
  editorHistory: { v: 1, events: ['a deleted secret'] }, folder: 'work', tags: ['private-tag'], source: SOURCE, note: 'unknown field',
};

test('publishing copies only the name, description and body', () => {
  const record = publicTemplateRecord(privateRecord, ME, LATER);
  assert.deepEqual(Object.keys(record).sort(), ['createdAt', 'description', 'document', 'title', 'updatedAt']);
  assert.deepEqual(record.document, { $type: 'pub.leaflet.document', author: ME, title: 'Weekly sync', pages: body.pages });
  assert.ok(!/secret|private-tag|work|3lsource|unknown/.test(JSON.stringify(record)));
});

test('a public copy keeps its first date and knows when the template has changed', () => {
  const first = publicTemplateRecord(privateRecord, ME, NOW);
  assert.equal(changedSincePublished(privateRecord, first), false);
  const edited = { ...privateRecord, updatedAt: LATER };
  assert.equal(changedSincePublished(edited, first), true);
  const second = publicTemplateRecord(edited, ME, LATER, first);
  assert.equal(second.createdAt, NOW);
  assert.equal(changedSincePublished(edited, second), false);
});

test('a new document takes the template\'s name and body, and nothing else', () => {
  const record = documentFromTemplate(templateFrom(privateRecord), ME, LATER);
  assert.deepEqual(record, {
    createdAt: LATER, updatedAt: LATER, title: 'Weekly sync',
    document: { $type: 'pub.leaflet.document', author: ME, title: 'Weekly sync', pages: body.pages },
  });
});

test('saving a document as a template uses the name given, in both places', () => {
  const record = newTemplateRecord({ title: '  Standup\n notes ', description: ' ', document: body }, ME, NOW);
  assert.equal(record.title, 'Standup notes');
  assert.equal((record.document as { title: string }).title, 'Standup notes');
  assert.ok(!('description' in record) && !('source' in record));
  assert.equal(newTemplateRecord({ title: '', document: body }, ME, NOW).title, 'Untitled template');
});

test('a template saved from someone else\'s remembers which, through a rename', () => {
  const saved = newTemplateRecord({ title: 'Weekly sync', description: 'For Mondays', document: body, source: SOURCE }, ME, NOW);
  assert.deepEqual(parseTemplateUri(saved.source), { did: THEM, rkey: '3lsource' });
  const renamed = renamedTemplateRecord({ ...saved, editorHistory: {} }, { title: 'Sync', description: '' }, LATER);
  assert.equal(renamed.source, SOURCE);
  assert.equal(renamed.title, 'Sync');
  assert.equal((renamed.document as { title: string }).title, 'Sync');
  assert.ok(!('description' in renamed) && !('editorHistory' in renamed));
  assert.equal(parseTemplateUri('https://example.com'), undefined);
  assert.equal(parseTemplateUri(`at://${THEM}/app.bsky.feed.post/3l`), undefined);
});

test('names and descriptions fit the lexicon, without splitting a character', () => {
  const record = newTemplateRecord({ title: '🌱'.repeat(600), description: 'é'.repeat(400), document: body }, ME, NOW);
  assert.equal([...(record.title as string)].length, 500);
  assert.ok((record.title as string).endsWith('🌱'));
  assert.equal([...(record.description as string)].length, 300);
});

test('starters open and save in the editor without losing anything', () => {
  assert.deepEqual(STARTERS.map((starter) => starter.id).sort(), ['letter', 'meeting-notes', 'project-plan', 'resume']);
  for (const starter of STARTERS) {
    const doc = docFromLeaflet(starter.document);
    const original = (starter.document.pages as Array<{ blocks: Array<{ block: Record<string, unknown> }> }>)[0].blocks;
    assert.equal(docTitle(doc), starter.title);
    assert.deepEqual(leafletBlocksFromDoc(doc).map(({ block }) => block), original.map(({ block }) => block), starter.id);
    assert.ok(starter.description.length <= 300);
    assert.ok(!/^[a-z2-7]{13}$/.test(starter.id), 'a starter id can\'t be mistaken for a record key');
  }
});

test('public template links have a DID and an rkey', () => {
  const path = sharedTemplatePath(THEM, '3lxyz');
  assert.deepEqual([...path.match(SHARED_TEMPLATE_ROUTE)!].slice(1), [THEM, '3lxyz']);
  assert.equal('/app/templates/3lxyz/edit'.match(SHARED_TEMPLATE_ROUTE), null);
});

test('a public template is read from its author\'s PDS and described by its description', async () => {
  const asked: string[] = [];
  const fetcher = (async (input: string) => {
    asked.push(String(input));
    return Response.json(String(input).startsWith('https://plc.directory')
      ? { service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example' }] }
      : { cid: 'bafyreiabcdefghijklmnop', value: publicTemplateRecord(privateRecord, THEM, NOW) });
  }) as unknown as typeof fetch;
  const shared = (await fetchSharedTemplate(THEM, '3lxyz', fetcher))!;
  assert.match(asked[1], /collection=cc\.coffeencode\.docs\.templateShare&rkey=3lxyz/);
  assert.equal(shared.title, 'Weekly sync');
  assert.equal(templateShareDescription(shared), 'For Mondays');
  assert.equal(templateShareDescription({ ...shared, description: '' }), 'Agenda');
  const html = previewTags(shared, 'https://docs.example', 'template');
  assert.match(html, /content="https:\/\/docs\.example\/og\/template\/did:plc:them\/3lxyz\.png\?v=/);
  assert.match(html, /<link rel="canonical" href="https:\/\/docs\.example\/app\/templates\/did:plc:them\/3lxyz">/);
  assert.equal(previewImagePrefix(new URL('https://docs.example/x'), THEM, '3lxyz', 'template'), 'sessions/docs.example/app/templates/did:plc:them/3lxyz/');
});

test('sign-in asks for both template records', async () => {
  const json = async (path: string) => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), 'utf8'));
  const space = await json('lexicons/cc/coffeencode/docs/space.json');
  assert.ok(space.defs.main.collections.includes('cc.coffeencode.docs.template'));
  assert.ok(!space.defs.main.collections.includes('cc.coffeencode.docs.templateShare'));
  const config = await json('app.config.json');
  assert.ok(config.scope.split(' ').includes('repo:cc.coffeencode.docs.templateShare'));
  const { RESPONDENT_SCOPE } = await import('../src/client/config.ts');
  assert.ok(!RESPONDENT_SCOPE.includes('template'));
});
