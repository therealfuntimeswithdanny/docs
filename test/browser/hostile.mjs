// Files someone else wrote by hand, with values no editor would save: whatever
// is in them, none of it becomes part of the page.

import { ALICE, BOB, db, finish, key, ok, open, origin, step } from './harness.mjs';
import { sampleDeck } from '../deck-sample.ts';
import { sampleDocument } from '../document-sample.ts';
import { HOSTILE } from '../hostile.ts';

const N = 'cc.coffeencode.docs.', V = 'cc.coffeencode.drive.', now = '2026-12-20T10:00:00.000Z';
const ID = '3laaaaaaaaaaa';
const ROUNDS = 7;

const workbook = {
  tabs: [{
    id: 'a', name: 'Costs', colWidths: { A: 120 }, rowHeights: { 1: 30 }, frozenRows: 1, frozenCols: 1, merges: ['A3:B4'],
    cells: {
      A1: { v: 'Item', s: { b: true, color: '#ff0000', bg: '#ffffff', align: 'center', font: 'Lora', size: 14 } }, B1: { v: 'Cost' },
      A2: { v: 'Tea', s: { icon: 'mug-saucer', iconStyle: 'solid', iconColor: '#ff0000' } }, B2: { v: '3', s: { format: 'currency' } }, A3: { v: '=SUM(B2:B2)' },
    },
    charts: { c: { x: 10, y: 10, w: 400, h: 300, kind: 'column', range: 'A1:B2', title: 'Costs', colors: ['#ff0000'], legend: 'right' } },
    rules: [{ id: 'r', range: 'A1:B2', type: 'text', value: 'Tea', style: { bg: '#ffff00' } }],
  }],
};
const form = {
  title: 'Party', description: 'Come along',
  items: [
    { id: 'q1', type: 'short', title: 'Your name', description: 'All of it', required: true, icon: { name: 'star', style: 'solid', color: '#ff0000' } },
    { id: 'q2', type: 'choice', title: 'Coming?', options: ['Yes', 'No'], optionIds: ['y', 'n'], other: true },
    { id: 'q3', type: 'dropdown', title: 'Meal', options: ['Bread', 'Soup'] },
    { id: 'im', type: 'image', title: 'Map', image: { $type: 'blob', ref: { $link: 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku' }, mimeType: 'image/png', size: 70 }, alt: 'A map' },
    { id: 'sc', type: 'score', title: 'Total', score: 'pts' },
    { id: 's', type: 'section', title: 'More', description: 'Another page' },
    { id: 'q4', type: 'paragraph', title: 'Anything else?' },
  ],
  settings: {
    accepting: true, submitLabel: 'Send', confirmation: 'Thanks', closedMessage: 'Shut', icon: { name: 'star', style: 'solid' },
    look: { theme: 'ocean', accent: '#0b6e99', page: '#eef6fa', headingFont: 'Lora', font: 'Inter', cover: { art: 'waves' }, logo: { emoji: '🌱' }, brand: { name: 'Acme', url: 'https://example.com', links: [{ label: 'Site', url: 'https://example.com' }], footer: 'Bye' } },
    scores: [{ id: 'pts', name: 'Points', before: '$', parts: [{ question: 'q2', points: { y: '1' } }] }],
    endings: [{ id: '@default', heading: 'Done', scores: ['pts'], button: { label: 'Go', url: 'https://example.com' } }],
  },
};

// The same ones each time, so a failure can be found again.
let seed = 20261229;
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
// The first round ends all the words with it, so everything that shows is hostile.
const spoil = (value, share, name = '') => {
  // A picture that isn't one stops the whole form; test/preview.test.ts has those.
  if (name === '$type' || name === 'type' || value?.$type === 'blob') return value;
  if (value && typeof value === 'object') {
    if (share < 1 && random() < share / 6) return HOSTILE;
    return Array.isArray(value) ? value.map((one) => spoil(one, share)) : Object.fromEntries(Object.entries(value).map(([k, one]) => [k, spoil(one, share, k)]));
  }
  if (share === 1) return typeof value === 'string' && !['id', '$link'].includes(name) ? `${value}${HOSTILE}` : value;
  if (random() > share) return value;
  return random() < 0.5 ? HOSTILE : `${value}${HOSTILE}`;
};

const stored = (contents) => ({ title: 'Theirs', createdAt: now, updatedAt: now, description: 'About it', ...contents });
const KINDS = [
  { name: 'documents', path: `/app/document/${ALICE}/${ID}`, collection: `${N}share`, record: stored({ document: sampleDocument, allowComments: true }) },
  { name: 'spreadsheets', path: `/app/sheets/${ALICE}/${ID}`, collection: `${N}sheetShare`, record: stored({ workbook, allowComments: true }) },
  { name: 'presentations', path: `/app/decks/${ALICE}/${ID}`, collection: `${V}deckShare`, record: stored({ deck: JSON.parse(JSON.stringify(sampleDeck())), allowComments: true }) },
  { name: 'document templates', path: `/app/document/template/${ALICE}/${ID}`, collection: `${N}templateShare`, record: stored({ document: sampleDocument }) },
  { name: 'spreadsheet templates', path: `/app/sheet/template/${ALICE}/${ID}`, collection: `${N}sheetTemplateShare`, record: stored({ workbook }) },
  { name: 'form templates', path: `/app/form/template/${ALICE}/${ID}`, collection: `${V}formTemplateShare`, record: stored({ form }) },
  { name: 'presentation templates', path: `/app/deck/template/${ALICE}/${ID}`, collection: `${V}deckTemplateShare`, record: stored({ deck: JSON.parse(JSON.stringify(sampleDeck())) }) },
  { name: 'forms', path: `/app/forms/${ALICE}/${ID}`, questions: true, record: { ...form, updatedAt: now } },
];

const visitKind = async ({ name, path, collection, record, questions }) => {
  await step(name, async () => {
    const page = await open(BOB);
    const got = [], seen = [];
    for (let round = -1; round < ROUNDS; round += 1) {
      const given = round < 0 ? record : { ...spoil(record, round ? 0.12 : 1), createdAt: now, updatedAt: now };
      if (questions) db.questions.set(ID, { $type: `${V}formQuestions`, ...given }); else db.repo.set(key(ALICE, collection, ID), { $type: collection, ...given });
      await page.goto(origin + path);
      await page.waitForSelector(questions ? '[data-fill-form], .form-empty, [data-respond-message], .form-card' : '[data-shared-ready], [data-shared-part="error"]:not([hidden])', { timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(350);
      if (await page.locator('[data-hostile]').count()) got.push(round);
      seen.push((await page.innerText('body')).includes('<b data-hostile>'));
    }
    ok(!got.length, name + ': none of it is part of the page', `in rounds ${got}`);
    // Otherwise it could be passing on a page that shows nothing.
    ok(!seen[0] && seen[1], name + ': it’s there as plain words', seen);
    await page.context().close();
  });
};
for (let i = 0; i < KINDS.length; i += 3) await Promise.all(KINDS.slice(i, i + 3).map(visitKind));
await finish();
