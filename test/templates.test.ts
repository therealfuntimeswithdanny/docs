import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { docFromLeaflet, docTitle, leafletBlocksFromDoc } from '../src/client/editor/leaflet.ts';
import { itemsFrom, settingsFrom, storedItems } from '../src/client/forms/model.ts';
import { planOf } from '../src/client/forms/walk.ts';
import { syncResponses } from '../src/client/forms/sheetLink.ts';
import { CellError, Engine } from '../src/client/sheets/engine.ts';
import { parseAddr, workbookFrom, type Workbook } from '../src/client/sheets/model.ts';
import { hasResponses, withoutNumbers, withoutResponses } from '../src/client/sheets/template.ts';
import { FORM_STARTERS } from '../src/client/templates/formStarters.ts';
import { SHEET_STARTERS } from '../src/client/templates/sheetStarters.ts';
import { STARTERS } from '../src/client/templates/starters.ts';
import {
  changedSincePublished, editedTemplateRecord, fetchSharedTemplate, fileFromTemplate, newTemplateRecord, parseTemplateUri, publicTemplateRecord,
  renamedTemplateRecord, sharedTemplatePath, TEMPLATE_KIND_IDS, TEMPLATE_KINDS, templateEditPath, templateFrom, templatePath, templateRoute, templateShareDescription, templateShareUri,
  fileBody,
} from '../src/shared/templates.ts';
import { cleanTags, listingFrom } from '../src/shared/listing.ts';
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
  const record = publicTemplateRecord('document', privateRecord, ME, LATER);
  assert.deepEqual(Object.keys(record).sort(), ['createdAt', 'description', 'document', 'title', 'updatedAt']);
  assert.deepEqual(record.document, { $type: 'pub.leaflet.document', author: ME, title: 'Weekly sync', pages: body.pages });
  assert.ok(!/secret|private-tag|work|3lsource|unknown/.test(JSON.stringify(record)));
});

test('a public copy keeps its first date and knows when the template has changed', () => {
  const first = publicTemplateRecord('document', privateRecord, ME, NOW);
  assert.equal(changedSincePublished(privateRecord, first), false);
  const edited = { ...privateRecord, updatedAt: LATER };
  assert.equal(changedSincePublished(edited, first), true);
  const second = publicTemplateRecord('document', edited, ME, LATER, first);
  assert.equal(second.createdAt, NOW);
  assert.equal(changedSincePublished(edited, second), false);
});

test('a new document takes the template\'s name and body, and nothing else', () => {
  const record = fileFromTemplate('document', templateFrom('document', privateRecord), ME, LATER);
  assert.deepEqual(record, {
    createdAt: LATER, updatedAt: LATER, title: 'Weekly sync',
    document: { $type: 'pub.leaflet.document', author: ME, title: 'Weekly sync', pages: body.pages },
  });
});

test('saving a document as a template uses the name given, in both places', () => {
  const record = newTemplateRecord('document', { title: '  Standup\n notes ', description: ' ', body }, ME, NOW);
  assert.equal(record.title, 'Standup notes');
  assert.equal((record.document as { title: string }).title, 'Standup notes');
  assert.ok(!('description' in record) && !('source' in record));
  assert.equal(newTemplateRecord('document', { title: '', body }, ME, NOW).title, 'Untitled template');
});

test('a template saved from someone else\'s remembers which, through a rename', () => {
  const saved = newTemplateRecord('document', { title: 'Weekly sync', description: 'For Mondays', body, source: SOURCE }, ME, NOW);
  assert.deepEqual(parseTemplateUri('document', saved.source), { did: THEM, rkey: '3lsource' });
  const renamed = renamedTemplateRecord('document', { ...saved, editorHistory: {} }, { title: 'Sync', description: '' }, LATER);
  assert.equal(renamed.source, SOURCE);
  assert.equal(renamed.title, 'Sync');
  assert.equal((renamed.document as { title: string }).title, 'Sync');
  assert.ok(!('description' in renamed) && !('editorHistory' in renamed));
  assert.equal(parseTemplateUri('document', 'https://example.com'), undefined);
  assert.equal(parseTemplateUri('document', `at://${THEM}/app.bsky.feed.post/3l`), undefined);
});

test('names and descriptions fit the lexicon, without splitting a character', () => {
  const record = newTemplateRecord('document', { title: '🌱'.repeat(600), description: 'é'.repeat(400), body }, ME, NOW);
  assert.equal([...(record.title as string)].length, 500);
  assert.ok((record.title as string).endsWith('🌱'));
  assert.equal([...(record.description as string)].length, 300);
});

test('starters open and save in the editor without losing anything', () => {
  assert.deepEqual(STARTERS.map((starter) => starter.id).sort(), ['letter', 'meeting-notes', 'project-plan', 'resume']);
  for (const starter of STARTERS) {
    const doc = docFromLeaflet(starter.body);
    const original = (starter.body.pages as Array<{ blocks: Array<{ block: Record<string, unknown> }> }>)[0].blocks;
    assert.equal(docTitle(doc), starter.title);
    assert.deepEqual(leafletBlocksFromDoc(doc).map(({ block }) => block), original.map(({ block }) => block), starter.id);
    assert.ok(starter.description.length <= 300);
    assert.ok(!/^[a-z2-7]{13}$/.test(starter.id), 'a starter id can\'t be mistaken for a record key');
  }
});

test('public template links have a DID and an rkey', () => {
  for (const kind of TEMPLATE_KIND_IDS) {
    assert.deepEqual(templateRoute(sharedTemplatePath(kind, THEM, '3lxyz')), { kind, view: 'shared', did: THEM, rkey: '3lxyz' });
    assert.deepEqual(templateRoute(templatePath(kind, '3lxyz')), { kind, view: 'own', rkey: '3lxyz' });
    assert.deepEqual(templateRoute(templateEditPath(kind, '3lxyz')), { kind, view: 'edit', rkey: '3lxyz' });
    assert.equal(templateRoute(TEMPLATE_KINDS[kind].path), undefined);
    assert.equal(templateRoute(`${TEMPLATE_KINDS[kind].path}/${THEM}/3lxyz/edit`), undefined);
  }
});

test('a public template is read from its author\'s PDS and described by its description', async () => {
  const asked: string[] = [];
  const fetcher = (async (input: string) => {
    asked.push(String(input));
    return Response.json(String(input).startsWith('https://plc.directory')
      ? { service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example' }] }
      : { cid: 'bafyreiabcdefghijklmnop', value: publicTemplateRecord('document', privateRecord, THEM, NOW) });
  }) as unknown as typeof fetch;
  const shared = (await fetchSharedTemplate('document', THEM, '3lxyz', fetcher))!;
  assert.match(asked[1], /collection=cc\.coffeencode\.docs\.templateShare&rkey=3lxyz/);
  assert.equal(shared.title, 'Weekly sync');
  assert.equal(templateShareDescription('document', shared), 'For Mondays');
  assert.equal(templateShareDescription('document', { ...shared, description: '' }), 'Agenda');
  const html = previewTags(shared, 'https://docs.example', 'template');
  assert.match(html, /content="https:\/\/docs\.example\/og\/template\/did:plc:them\/3lxyz\.png\?v=/);
  assert.match(html, /<link rel="canonical" href="https:\/\/docs\.example\/app\/document\/template\/did:plc:them\/3lxyz">/);
  assert.equal(previewImagePrefix(new URL('https://docs.example/x'), THEM, '3lxyz', 'template'), 'sessions/docs.example/app/templates/did:plc:them/3lxyz/');
});

const numbers: Workbook = { tabs: [{
  id: 'a', name: 'Costs', frozenRows: 1, cells: {
    A1: { v: 'Item', s: { b: true } }, B1: { v: 'Cost' }, A2: { v: 'Rent' }, B2: { v: '$1,200' }, B3: { v: '15%' }, B4: { v: '42' },
    B5: { v: '7', s: { fmt: 'currency', fill: '#ffeeaa' } }, B6: { v: '=SUM(B2:B5)' }, B7: { v: "'42" }, B8: { v: '007', s: { fmt: 'text' } }, B9: { v: '2026-01-31' }, B10: { v: 'TRUE' },
  },
}] };

test('clearing the numbers keeps labels, formulas, text and how cells are formatted', () => {
  const before = JSON.stringify(numbers);
  const { tabs: [tab] } = withoutNumbers(numbers);
  assert.equal(JSON.stringify(numbers), before);
  assert.deepEqual(Object.entries(tab.cells).filter(([, cell]) => cell.v).map(([key]) => key), ['A1', 'B1', 'A2', 'B6', 'B7', 'B8', 'B10']);
  // A format that came from how it was typed is kept as the cell's own.
  assert.equal(tab.cells.B2.s?.fmt, 'currency');
  assert.equal(tab.cells.B3.s?.fmt, 'percent');
  assert.equal(tab.cells.B9.s?.fmt, 'date');
  assert.deepEqual(tab.cells.B5, { v: '', s: { fmt: 'currency', fill: '#ffeeaa' } });
  assert.equal(tab.cells.B4, undefined);
  assert.deepEqual(workbookFrom({ tabs: [tab] }).tabs[0], tab);
});

test('a template never has a form\'s answers in it, however the spreadsheet came by them', () => {
  const items = itemsFrom([{ id: 'q', type: 'short', title: 'Your name' }]);
  const settings = settingsFrom({ logic: { rules: [], after: [{ from: '@start', ending: 'e' }] }, scores: [{ id: 's', name: 'Points', parts: [] }], linkValues: ['source'] });
  const response = { did: THEM, rkey: 'r', key: `${THEM} r`, createdAt: NOW, updatedAt: NOW, answers: new Map([['q', { question: 'q', value: 'Priya' }]]), outcome: { ending: 'priya', path: ['priya'], seen: ['q'], scores: [{ id: 's', value: '77.125' }] }, linkValues: [{ name: 'source', value: 'priya' }] };
  const { workbook, link } = syncResponses({ tabs: [{ id: 'mine', name: 'Totals', cells: { A1: { v: '=COUNTA(A2:A9)' } } }] },
    { rkey: 's', tab: '', columns: [], rows: [] }, items, [response], () => '@priya.example', new Set(), NOW, settings);
  assert.match(JSON.stringify(workbook), /Priya.*|@priya/);
  const responses = workbook.tabs.find((tab) => tab.id === link.tab)!;
  // The same tab under another name (duplicated, or in a copy with no link).
  const copied: Workbook = { tabs: [...workbook.tabs, { ...responses, id: 'copy', name: 'Copy', merges: ['A1:B1', 'A2:B2'] }] };
  // With other headings, only the link says which tab it is.
  const renamed: Workbook = { tabs: [{ ...responses, cells: { ...responses.cells, A1: { v: 'When' } } }] };
  for (const [book, tab] of [[workbook, link.tab], [copied, undefined], [renamed, link.tab]] as Array<[Workbook, string | undefined]>) {
    const clean = withoutResponses(book, tab);
    assert.ok(!/priya|77\.125/i.test(JSON.stringify(clean)));
    assert.match(JSON.stringify(clean), /Your name.*Ending.*Path.*Points.*source/);
    assert.ok(!/Deleted ending|deleted page/.test(JSON.stringify(clean)));
  }
  assert.deepEqual(withoutResponses(copied).tabs.at(-1)!.merges, ['A1:B1']);
  assert.deepEqual(withoutResponses(copied).tabs[0], copied.tabs[0]);
  assert.ok(hasResponses(copied) && !hasResponses(renamed) && !hasResponses(numbers));
});

test('a spreadsheet template keeps only its cells, private and public', () => {
  const sheet = { ...numbers, form: 'secret-form', folder: 'secret-folder' } as unknown as Record<string, unknown>;
  const record = newTemplateRecord('sheet', { title: 'Costs', description: 'Mine', body: sheet }, ME, NOW);
  assert.deepEqual(Object.keys(record).sort(), ['createdAt', 'description', 'title', 'updatedAt', 'workbook']);
  assert.deepEqual(record.workbook, numbers);
  const published = publicTemplateRecord('sheet', { ...record, source: 'secret', folder: 'secret', editorHistory: 'secret' }, ME, LATER);
  assert.deepEqual(Object.keys(published).sort(), ['createdAt', 'description', 'title', 'updatedAt', 'workbook']);
  assert.ok(!JSON.stringify([record, published]).includes('secret'));
  assert.deepEqual(fileFromTemplate('sheet', templateFrom('sheet', published), ME, LATER), { createdAt: LATER, updatedAt: LATER, title: 'Costs', workbook: numbers });
});

const form = {
  title: 'Signup', description: 'What respondents read', published: true, hiddenResponses: ['secret'], sheet: { rkey: 'secret' }, folder: 'secret', tags: ['secret'],
  items: [{ id: 'q', type: 'short', title: 'Your name', required: true, answer: 'secret' }],
  settings: { accepting: false, limitOne: false, allowEdit: false, closedMessage: 'Closed', confirmation: 'Thanks' },
};

test('a form template keeps the questions and settings, and what it makes is an open draft', () => {
  const record = newTemplateRecord('form', { title: 'Signup', description: 'For clubs', body: form }, ME, NOW);
  assert.ok(!JSON.stringify([record, publicTemplateRecord('form', record, ME, NOW)]).includes('secret'));
  // The template's description and the form's own are different things.
  assert.equal(record.description, 'For clubs');
  assert.equal((record.form as { description: string }).description, 'What respondents read');
  assert.deepEqual(fileFromTemplate('form', templateFrom('form', record), ME, LATER), {
    createdAt: LATER, updatedAt: LATER, title: 'Signup', description: 'What respondents read',
    items: [{ id: 'q', type: 'short', title: 'Your name', required: true }],
    settings: { ...form.settings, accepting: true },
  });
});

test('editing a spreadsheet or form template keeps its description and where it came from', () => {
  for (const [kind, contents] of [['sheet', numbers], ['form', form]] as const) {
    const source = templateShareUri(kind, THEM, '3lsource');
    const saved = newTemplateRecord(kind, { title: 'Before', description: 'About it', body: contents as Record<string, unknown>, source }, ME, NOW);
    const edited = editedTemplateRecord(kind, templateFrom(kind, saved), { title: 'After', body: contents as Record<string, unknown> }, ME, LATER);
    assert.deepEqual(edited, { ...saved, title: 'After', updatedAt: LATER });
    // A template only credits a template of its own kind.
    assert.equal(parseTemplateUri('document', source), undefined);
  }
});

test('spreadsheet starters are stored as they are written, and their formulas work', () => {
  assert.deepEqual(SHEET_STARTERS.map(({ id }) => id), ['monthly-budget', 'expense-tracker', 'schedule-to-do', 'simple-invoice']);
  for (const { id, body: contents, description } of SHEET_STARTERS) {
    const workbook = contents as unknown as Workbook;
    assert.deepEqual(workbookFrom(contents), workbook, id);
    assert.ok(description.length <= 300);
    const engine = new Engine(workbook);
    workbook.tabs.forEach((tab, index) => {
      for (const key of Object.keys(tab.cells)) {
        const { row, col } = parseAddr(key)!;
        assert.ok(!(engine.result(index, row, col).value instanceof CellError), `${id} ${tab.name}!${key}`);
      }
    });
  }
  const value = (id: string, cell: string) => {
    const workbook = SHEET_STARTERS.find((starter) => starter.id === id)!.body as unknown as Workbook;
    const { row, col } = parseAddr(cell)!;
    return new Engine(workbook).result(0, row, col).value;
  };
  assert.equal(value('monthly-budget', 'B11'), 3450);
  assert.equal(value('monthly-budget', 'B25'), 3045);
  assert.equal(value('monthly-budget', 'B5'), 405);
  assert.equal(value('expense-tracker', 'G2'), 54.2);
  assert.equal(value('expense-tracker', 'G8'), 84.2);
  assert.equal(value('schedule-to-do', 'B4'), 1);
  assert.equal(value('schedule-to-do', 'D4'), 3);
  assert.equal(value('simple-invoice', 'D23'), 100);
});

test('form starters are stored as they are written, and are open', () => {
  assert.deepEqual(FORM_STARTERS.map(({ id }) => id), ['feedback-survey', 'event-rsvp', 'contact-form', 'event-paths', 'quiz', 'price-quote']);
  assert.deepEqual(FORM_STARTERS.filter(({ feature }) => feature).map(({ id }) => id), ['event-paths', 'quiz', 'price-quote']);
  for (const { id, body: contents } of FORM_STARTERS) {
    assert.deepEqual(storedItems(itemsFrom(contents.items)), contents.items, id);
    assert.deepEqual(settingsFrom(contents.settings), contents.settings, id);
    assert.deepEqual(planOf({ items: itemsFrom(contents.items), settings: settingsFrom(contents.settings) }).problems, [], id);
    assert.equal((contents.settings as { accepting: boolean }).accepting, true);
  }
});

test('starter ids can\'t be mistaken for record keys or each other', () => {
  const ids = [...STARTERS, ...SHEET_STARTERS, ...FORM_STARTERS].map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => !/^[a-z2-7]{13}$/.test(id)));
});

test('link previews describe spreadsheet and form templates', () => {
  const shared = (body: Record<string, unknown>, description = '') => ({ body, description });
  assert.match(templateShareDescription('sheet', shared(numbers as unknown as Record<string, unknown>)), /Item · Cost/);
  assert.equal(templateShareDescription('form', shared(form)), 'What respondents read');
  assert.equal(templateShareDescription('form', shared({ ...form, description: '' })), 'Your name');
  assert.equal(templateShareDescription('form', shared(form, 'For clubs')), 'For clubs');
});

test('sign-in asks for every template record', async () => {
  const json = async (path: string) => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), 'utf8'));
  const space = await json('lexicons/cc/coffeencode/docs/space.json');
  const config = await json('app.config.json');
  for (const { collection, shareCollection, field } of Object.values(TEMPLATE_KINDS)) {
    assert.ok(space.defs.main.collections.includes(collection));
    assert.ok(!space.defs.main.collections.includes(shareCollection));
    assert.ok(config.scope.split(' ').includes(`repo:${shareCollection}`));
    for (const id of [collection, shareCollection]) {
      const lexicon = await json(`lexicons/${id.replaceAll('.', '/')}.json`);
      assert.equal(lexicon.id, id);
      assert.deepEqual(lexicon.defs.main.record.required, ['createdAt', 'updatedAt', 'title', field]);
    }
  }
  const { RESPONDENT_SCOPE } = await import('../src/client/config.ts');
  assert.ok(!/template/i.test(RESPONDENT_SCOPE));
});

test('a file of one’s own is read as a template’s contents, for its picture', () => {
  assert.equal((fileBody('document', { document: { pages: [1] } }).pages as unknown[]).length, 1);
  assert.deepEqual(fileBody('document', { document: 'nonsense' }), {});
  assert.ok((fileBody('sheet', {}).tabs as unknown[]).length >= 1);
  const form = fileBody('form', { description: 'Friday', items: [{ id: 'q1', type: 'short', title: 'Name' }] });
  assert.equal(form.description, 'Friday');
  assert.equal((form.items as unknown[]).length, 1);
  assert.deepEqual(fileBody('form', { items: 'nonsense', settings: 4 }).items, []);
});

test('how a public template is listed stays when its contents are updated', () => {
  const plain = publicTemplateRecord('document', privateRecord, ME, NOW);
  assert.deepEqual(listingFrom(plain), { listed: true, category: '', tags: [] });
  const listed = publicTemplateRecord('document', privateRecord, ME, NOW, undefined, { listed: false, category: 'work', tags: ['Team'] });
  assert.deepEqual([listed.unlisted, listed.category, listed.tags], [true, 'work', ['team']]);
  const updated = publicTemplateRecord('document', { ...privateRecord, title: 'New' }, ME, LATER, listed);
  assert.deepEqual([updated.title, updated.unlisted, updated.category, updated.tags], ['New', true, 'work', ['team']]);
  const back = publicTemplateRecord('document', privateRecord, ME, LATER, updated, { listed: true, category: 'nonsense', tags: [] });
  assert.ok(!['unlisted', 'category', 'tags'].some((key) => key in back));
});

test('tags are tidied', () => {
  assert.deepEqual(cleanTags(['#Home', ' home ', '', 3, 'two  words', 'x'.repeat(50), 'a', 'b', 'c']), ['home', 'two words', 'x'.repeat(30), 'a', 'b']);
  assert.deepEqual(cleanTags('home'), []);
});
