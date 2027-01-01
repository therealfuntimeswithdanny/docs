// The form the videos on /forms are about: Maya's sign-up for a cleanup along
// the same coast as in the ones on /docs, for a group called Coast Watch. Nobody
// in it is real, and handles end in .example, which nobody can register.

import { browser } from '../../test/browser/harness.mjs';
import { ALICE, begin as start, BOB, db, key, minutesAgo, PEOPLE, steady, upload, visit as open } from './app.mjs';
import { dataUrl, face, WARDEN } from './coast.mjs';
import { PHONE, Take, WINDOW } from './film.mjs';
import { Mate, share, together } from './mates.mjs';

export { ALICE, BOB, db, key, minutesAgo };
const F = 'cc.coffeencode.drive.';
export const KINDS = { form: `${F}form`, questions: `${F}formQuestions`, response: `${F}formResponse`, kit: `${F}brandKit`, template: `${F}formTemplate`, version: `${F}formVersion` };
export const CLEANUP = '3lcoastcleanu';
export const QUIZ = '3ltidequizaaa';
export const CARET = '#7248b9';

// The others who answer.
const OTHERS = [
  ['Ines Duarte', '#f7c6c7', '#d9a07a', '#2b1d18', '#7b2cbf', 'long'], ['Tom Birch', '#cfe3ff', '#f0c8a4', '#a5642c', '#2f6f4e', 'short'],
  ['Priya Nair', '#ffe3a3', '#a86b45', '#1c1512', '#c2255c', 'long'], ['Leo Hart', '#d8f0d2', '#e8b98f', '#5b3a22', '#1864ab', 'short'],
  ['Aiko Mori', '#e6dcff', '#f1cda8', '#1a1a22', '#e8590c', 'long'], ['Ben Clarke', '#ffd6c2', '#8d5a3a', '#221815', '#0b7285', 'short'],
  ['Zoe Lind', '#c9f0ee', '#f4d3b5', '#c98a3b', '#5f3dc4', 'long'], ['Omar Haddad', '#f3e2c7', '#c08a5e', '#241a15', '#2b8a3e', 'short'],
  ['Ruth Adler', '#d9e2ec', '#efc7a6', '#8a8f98', '#a61e4d', 'long'],
].map(([displayName, ...looks], index) => ({ did: `did:plc:${'cdefghjkm'[index].repeat(24)}`, handle: `${displayName.split(' ')[0].toLowerCase()}.example`, displayName, avatar: dataUrl(face(...looks)) }));
export const EVERYONE = { ...PEOPLE, ...Object.fromEntries(OTHERS.map((one) => [one.did, one])) };
export const HELPERS = [BOB, ...OTHERS.map(({ did }) => did)];

const LIGHTHOUSE = decodeURIComponent(WARDEN.avatar.slice(WARDEN.avatar.indexOf(',') + 1));

// --- The form ---
export const TITLE = 'Coast cleanup day';
export const ABOUT = 'Saturday, from the north steps to the southern cove. Low tide is at 7:31.';
export const Q = {
  help: { id: 'help', type: 'choice', title: 'How would you like to help?', required: true, options: ['Pick up litter', 'Sort and weigh it', 'Donate instead'], optionIds: ['pick', 'sort', 'give'] },
  shift: { id: 'shift', type: 'choice', title: 'Which shift?', options: ['Early, 7:30', 'Late, 10:00'], optionIds: ['early', 'late'] },
  bring: { id: 'bring', type: 'checkboxes', title: 'What can you bring?', options: ['Gloves', 'Buckets', 'A litter picker', 'Coffee'], optionIds: ['gloves', 'buckets', 'picker', 'coffee'] },
  note: { id: 'note', type: 'paragraph', title: 'Anything we should know?' },
};
// How Coast Watch's forms look, once someone has made them so.
export const lookOf = (blobs, more = {}) => ({
  accent: '#0b7285', cover: { image: blobs.cove, height: 'short', alt: 'The southern cove at sunset' },
  logo: { image: blobs.logo, alt: 'A lighthouse' }, brand: { name: 'Coast Watch' }, ...more,
});
export const SETTINGS = { accepting: true, limitOne: true, allowEdit: true, closedMessage: 'Sign-up has closed. Thank you, everyone!', confirmation: 'Meet at the north steps, and wear boots.', thanksHeading: 'See you on Saturday!' };

export const put = (kind, rkey, record, did = ALICE) => db.space.set(key(did, KINDS[kind], rkey), { $type: KINDS[kind], createdAt: minutesAgo(3000), updatedAt: minutesAgo(5), ...record });
// A form, and what people with its link can read once it's been sent.
export function putForm(rkey, { title = TITLE, description = ABOUT, items, settings, published = true, ...more }) {
  const asked = structuredClone({ title, description, items, settings: { ...SETTINGS, ...settings } });
  put('form', rkey, { ...asked, published, ...more });
  if (published) db.questions.set(rkey, { $type: KINDS.questions, updatedAt: minutesAgo(5), ...asked });
}
export const putResponse = (did, answers, more = {}, minutes = 60) => db.space.set(key(did, KINDS.response, 'self'), { $type: KINDS.response, createdAt: minutesAgo(minutes), updatedAt: minutesAgo(minutes), answers, ...more });
// What each of the ten answered.
export const putAnswers = (dids = HELPERS) => dids.map((did) => [did, HELPERS.indexOf(did)]).forEach(([did, index]) => putResponse(did, [
  { question: 'help', value: Q.help.options[[0, 0, 1, 0, 2, 0, 1, 0, 2, 0][index]] },
  { question: 'shift', value: Q.shift.options[[0, 1, 0, 0, 1, 0, 1, 0, 0, 0][index]] },
  { question: 'bring', values: [[0, 3], [0], [1, 2], [0, 3], [3], [0, 2], [1], [0, 1, 3], [0], [0, 3]][index].map((at) => Q.bring.options[at]) },
  { question: 'note', value: ['I have a van, if that helps.', 'Bringing my two kids.', 'I can stay until noon.', 'First time, very excited!', 'Away that weekend, good luck!', 'I know the cove path well.', 'Happy to weigh and write.', 'I’ll bring the big thermos.', 'Thanks for doing this.', 'See you there!'][index] },
], {}, 30 + index * 47));

const FEATURES = ['forms', 'formLogic', 'templates', 'sheets'];
export async function begin(scheme, features = FEATURES) {
  const blobs = await start(browser, scheme, features);
  blobs.logo = await upload(browser, LIGHTHOUSE.replace(/width="96" height="96" fill="#1d4a78"/, 'width="96" height="96" rx="22" fill="#1d4a78"'), 4);
  return blobs;
}

// --- Opening it ---
export const visit = (did, path, scheme, options = {}) => open(did, path, scheme, { people: EVERYONE, caret: CARET, ...options });
export const editor = async (scheme, rkey = CLEANUP, options) => {
  const page = await visit(ALICE, `/app/forms/${rkey}`, scheme, options);
  page.on('dialog', (dialog) => dialog.accept());
  await page.waitForSelector('[data-form-status]:has-text("Saved")').catch(() => {});
  await page.waitForTimeout(800);
  return page;
};
export const answering = async (did, scheme, rkey = CLEANUP, options) => {
  const page = await visit(did, `/app/forms/${ALICE}/${rkey}`, scheme, { size: PHONE, ...options });
  await page.waitForSelector(did ? '.form-fill' : '#signin-handle');
  await page.waitForTimeout(800);
  return page;
};
export { PHONE, steady, WINDOW };

// --- With Sam in it too ---
export const ready = async (page) => { await page.waitForSelector('.form-editor .form-items > li', { timeout: 20000 }); await steady(page); await page.waitForTimeout(700); };
// Whether two people have the same questions.
const seen = (page) => page.evaluate(() => JSON.stringify([...document.querySelectorAll('.form-items > li')].map((li) => [...li.querySelectorAll('[data-field="title"], .form-edit-option__input')].map(({ value }) => value))));
export const alike = async (one, other) => { const [a, b] = await Promise.all([one, other].map(seen)); return a === b; };
// `into` is a film that has begun already, and `before` what Sam does first.
export async function withSam(scheme, form, { rkey = CLEANUP, into, before, ...options } = {}) {
  putForm(rkey, { published: false, ...form });
  const page = await editor(scheme, rkey, options);
  const take = into ?? new Take(page, 0);
  const sam = await join(page, scheme, take, before);
  take.page = page;
  return { page, take, sam };
}
// Shares what's open in `page` with Sam, who comes in.
export async function join(page, scheme, take, before) {
  const address = await share(page, ['sam.example'], ready);
  const theirs = await visit(BOB, address, scheme, { sharp: 1 });
  await ready(theirs);
  await together([page, theirs]);
  await before?.(theirs);
  await page.waitForTimeout(500);
  return new Mate(theirs, take, { same: alike });
}
