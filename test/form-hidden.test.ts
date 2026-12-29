import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Secp256k1Keypair, P256Keypair } from '@atproto/crypto';
import { lexParse, lexStringify } from '@atproto/lex-json';
import config from '../app.config.json' with { type: 'json' };
import { endingFor, hidesScores, keptUnsaved, closedTime, reconcile, rescore, type Logged } from '../src/client/forms/hidden.ts';
import { responsesCsv } from '../src/client/forms/csvExport.ts';
import { UNLISTED } from '../src/client/forms/outcomes.ts';
import { syncResponses } from '../src/client/forms/sheetLink.ts';
import { endingsOf, outcomeFrom } from '../src/client/forms/logic.ts';
import { itemsFrom, responseFrom, settingsFrom } from '../src/client/forms/model.ts';
import { outcomeOf, planOf, walk } from '../src/client/forms/walk.ts';
import { LOG_MANAGE, LOG_SEND, logAudience, logPath } from '../src/shared/formLog.ts';
import { formLog } from '../src/worker/formLog.ts';

const items = itemsFrom([
  { id: 'q', type: 'choice', title: 'Closest planet?', options: ['Venus', 'Mercury'], optionIds: ['v', 'm'] },
  { id: 'p', type: 'section', title: 'Total' },
  { id: 's', type: 'score', score: 'total' },
]);
const quiz = (extra: Record<string, unknown> = {}) => settingsFrom({
  hideScores: true,
  scores: [{ id: 'total', name: 'Score', parts: [{ question: 'q', points: { m: '1' } }] }],
  endings: [{ id: '@default', scores: ['total'] }, { id: 'full', heading: 'Full marks!', scores: ['total'], confetti: true }, { id: 'out', unsaved: true }],
  logic: { rules: [{ id: 'r', match: 'all', when: [{ score: 'total', op: 'eq', value: '1' }], then: 'ending', ending: 'full' }], after: [] },
  ...extra,
});
const byId = (settings: ReturnType<typeof quiz>, id: string) => endingsOf(settings).find((ending) => ending.id === id)!;

test('respondents see no score, and no ending a score picked, until the form closes', () => {
  const settings = quiz();
  const shown = endingFor(settings, byId(settings, 'full'));
  assert.equal(shown.id, '@default');
  assert.equal(shown.scores, undefined);
  assert.equal(shown.confetti, undefined);
  assert.equal(endingFor(settings, byId(settings, 'full'), true).id, 'full');
  const off = quiz({ hideScores: false });
  assert.equal(endingFor(off, byId(off, 'full')).id, 'full');
  assert.equal(hidesScores(off), false);
});

test('a turn-away ending picked by a score sends like any other; one picked by an answer does not', () => {
  const answers = quiz();
  assert.equal(keptUnsaved(answers, byId(answers, 'out')), true);
  const scored = quiz({ logic: { rules: [{ id: 'r', match: 'all', when: [{ score: 'total', op: 'eq', value: '0' }], then: 'ending', ending: 'out' }], after: [] } });
  assert.equal(keptUnsaved(scored, byId(scored, 'out')), false);
  assert.equal(endingFor(scored, byId(scored, 'out')).id, '@default');
});

test('a page holding only a hidden score is passed over', () => {
  assert.deepEqual(walk(planOf({ items, settings: quiz() }), () => undefined).path, [0]);
  assert.deepEqual(walk(planOf({ items, settings: quiz({ hideScores: false }) }), (item) => (item.id === 'q' ? { question: 'q', value: 'Mercury' } : undefined)).path, [0, 1]);
});

test('a form closes at the earlier of its closing time and being switched off', () => {
  const now = Date.parse('2026-12-26T12:00:00Z');
  assert.equal(closedTime(quiz(), now), undefined);
  assert.equal(closedTime(quiz({ closesAt: '2026-12-27T00:00:00Z' }), now), undefined);
  assert.equal(closedTime(quiz({ accepting: false, closedAt: '2026-12-26T10:00:00Z', closesAt: '2026-12-26T11:00:00Z' }), now), Date.parse('2026-12-26T10:00:00Z'));
});

// --- The log ---

const OWNER = `did:plc:${'o'.repeat(24)}`;
const STUDENT = `did:plc:${'s'.repeat(24)}`;
const FORM = '3lform';

function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_form_log.sql', import.meta.url), 'utf8'));
  return {
    prepare(sql: string) {
      let args: Array<string | number> = [];
      const statement = {
        bind: (...values: Array<string | number>) => { args = values; return statement; },
        first: async () => db.prepare(sql).get(...args) ?? null,
        run: async () => db.prepare(sql).run(...args),
        all: async () => ({ results: db.prepare(sql).all(...args) }),
      };
      return statement;
    },
  };
}

const keys = { [OWNER]: await P256Keypair.create(), [STUDENT]: await Secp256k1Keypair.create() };
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
async function token(iss: string, lxm: string, claims: Record<string, unknown> = {}, signer = keys[iss]) {
  const body = `${encode({ typ: 'JWT', alg: signer.jwtAlg })}.${encode({ iss, lxm, aud: logAudience(config.origin), exp: Math.floor(Date.now() / 1000) + 60, ...claims })}`;
  return `Bearer ${body}.${Buffer.from(await signer.sign(Buffer.from(body))).toString('base64url')}`;
}
globalThis.fetch = (async (input: string | URL | Request) => {
  const did = String(input).replace('https://plc.directory/', '');
  return Response.json({ id: did, verificationMethod: [{ id: `${did}#atproto`, type: 'Multikey', publicKeyMultibase: keys[did].did().slice('did:key:'.length) }] });
}) as typeof fetch;

const blob = { $type: 'blob', ref: { $link: 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku' }, mimeType: 'image/png', size: 3 };
const record = (value: string) => lexParse(JSON.stringify({
  $type: 'cc.coffeencode.drive.formResponse', createdAt: '2026-12-26T09:00:00Z', updatedAt: '2026-12-26T09:00:00Z',
  answers: [{ question: 'q', value }, { question: 'f', files: [{ file: blob, name: 'a.png' }] }],
})) as Record<string, unknown>;

const env = () => ({ FORM_LOG: database() as unknown as D1Database });
const send = async (bindings: ReturnType<typeof env>, value: string, authorization?: string) => formLog.request(logPath(OWNER, FORM), {
  method: 'POST', body: lexStringify({ response: 'self', record: record(value) } as Parameters<typeof lexStringify>[0]),
  headers: { Authorization: authorization ?? await token(STUDENT, LOG_SEND) },
}, bindings);
const read = async (bindings: ReturnType<typeof env>, who = OWNER): Promise<Logged[] | number> => {
  const res = await formLog.request(logPath(OWNER, FORM), { headers: { Authorization: await token(who, LOG_MANAGE) } }, bindings);
  if (!res.ok) return res.status;
  return ((await res.json()) as { entries: Array<Omit<Logged, 'record'> & { record: string }> }).entries.map((entry) => ({ ...entry, record: lexParse(entry.record) }));
};

test('the log takes only tokens signed by the sender, for this service and method', async () => {
  const bindings = env();
  const refused = [
    'Bearer nonsense.a.b',
    await token(STUDENT, LOG_MANAGE),
    await token(STUDENT, LOG_SEND, { aud: 'did:web:example.com#docs_forms' }),
    await token(STUDENT, LOG_SEND, { exp: Math.floor(Date.now() / 1000) - 1 }),
    // Someone else's name, signed with your own key.
    await token(STUDENT, LOG_SEND, {}, keys[OWNER]),
  ];
  for (const authorization of refused) assert.equal((await send(bindings, 'Venus', authorization)).status, 401);
  assert.deepEqual(await read(bindings), []);
  assert.equal((await send(bindings, 'Venus')).status, 200);
  assert.equal(await read(bindings, STUDENT), 401);
});

test('without a database, the log says so', async () => {
  assert.equal((await formLog.request(logPath(OWNER, FORM), {}, {})).status, 503);
});

test('the owner sees what was sent when an answer is changed or deleted after closing', async () => {
  const bindings = env();
  await send(bindings, 'Venus');
  await send(bindings, 'Venus'); // unchanged: one entry
  const log = await read(bindings) as Logged[];
  assert.equal(log.length, 1);
  assert.equal(log[0].respondent, STUDENT);

  const at = log[0].at;
  const closed = quiz({ accepting: false, closedAt: new Date(at + 1000).toISOString() });
  const mine = (value: string) => ({ ...responseFrom(STUDENT, 'self', record(value)), record: record(value) });
  const late: Logged = { ...log[0], cid: 'other', record: record('Mercury'), at: at + 5000 };

  const [same] = await reconcile(items, closed, [mine('Venus')], log, [], at + 9000);
  assert.equal(same.check, 'verified');
  // Changed afterwards, and logged again: what counts is still the first.
  const [changed] = await reconcile(items, closed, [mine('Mercury')], [...log, late], [], at + 9000);
  assert.equal(changed.check, 'changed');
  assert.equal(changed.answers.get('q')?.value, 'Venus');
  assert.equal(changed.outcome?.scores?.[0].value, '0');
  const [gone] = await reconcile(items, closed, [], log, [], at + 9000);
  assert.equal(gone.check, 'deleted');
  assert.deepEqual(await reconcile(items, closed, [], log, [STUDENT], at + 9000), []);
  const [after] = await reconcile(items, closed, [mine('Mercury')], [late], [], at + 9000);
  assert.equal(after.check, 'late');
  const [never] = await reconcile(items, closed, [mine('Venus')], [], [], at + 9000);
  assert.equal(never.check, 'unlogged');
});

test('a score written by the respondent is worked out again, always', async () => {
  const forge = (value: string, optionIds?: string[]) => {
    const made = { ...record(value), answers: [{ question: 'q', value, ...(optionIds ? { optionIds } : {}) }] };
    return { ...responseFrom(STUDENT, 'self', made), record: made, outcome: { ending: 'full', path: [], seen: ['q'], scores: [{ id: 'total', value: '99' }] } };
  };
  const check = async (response: ReturnType<typeof forge>, questions = items) => {
    const [checked] = await reconcile(questions, quiz(), [response], []);
    return [checked.outcome?.scores?.[0].value, checked.unlisted];
  };
  const full = (await check(forge('Mercury')))[0];
  assert.notEqual(full, '0');
  assert.deepEqual(await check(forge('Venus')), ['0', undefined]);
  assert.deepEqual(await check(forge('not a choice')), ['0', true], 'one that was never a choice counts as nothing, and says so');
  assert.deepEqual(await check(forge('not a choice', ['nor', 'this'])), ['0', true]);
  // Its owner corrects a choice after people have picked it.
  const reworded = itemsFrom([{ id: 'q', type: 'choice', title: 'Closest planet?', options: ['Venus', 'Mercury (corrected)'], optionIds: ['v', 'm'] }]);
  assert.deepEqual(await check(forge('Mercury', ['m']), reworded), [full, undefined]);
  assert.deepEqual(await check(forge('Mercury'), reworded), ['0', true], 'from before ids were kept');

  const [bad] = await reconcile(items, quiz(), [forge('not a choice')], []);
  assert.match(responsesCsv(items, quiz(), [bad], (did) => did), /Score check[\s\S]*isn’t one of the choices/);
  const { workbook } = syncResponses({ tabs: [] }, { rkey: 's', tab: '', columns: [], rows: [] }, items, [bad], (did) => did, new Set(), new Date().toISOString(), quiz());
  assert.ok(Object.values(workbook.tabs[0].cells).some(({ v }) => v === UNLISTED));
});

test('rules about today go by the respondent’s date, if it can be one', async () => {
  const questions = itemsFrom([...items, { id: 'd', type: 'date', title: 'Day' }]);
  const settings = quiz({ endings: [{ id: 'late', heading: 'Late' }], logic: { rules: [{ id: 'r', match: 'all', when: [{ question: 'd', op: 'lt', value: 'today' }], then: 'ending', ending: 'late' }], after: [] } });
  const answers = [{ question: 'd', value: '2026-12-29' }];
  const at = Date.parse('2026-12-29T23:00:00Z');
  const plan = planOf({ items: questions, settings });
  const given = responseFrom(STUDENT, 'self', { createdAt: new Date(at).toISOString(), updatedAt: new Date(at).toISOString(), answers });
  // In Tokyo it's the 30th already.
  const theirs = outcomeOf(plan, walk(plan, (item) => given.answers.get(item.id), '2026-12-30'), '2026-12-30');
  assert.deepEqual([theirs.ending, theirs.today, outcomeFrom(theirs)?.today], ['late', '2026-12-30', '2026-12-30']);
  assert.equal(rescore(questions, settings, { ...given, outcome: theirs }, at).outcome?.ending, 'late');
  assert.notEqual(rescore(questions, settings, { ...given, outcome: { ...theirs, today: '2030-01-01' } }, at).outcome?.today, '2030-01-01');
  assert.ok(!('today' in outcomeOf(planOf({ items, settings: quiz() }), walk(planOf({ items, settings: quiz() }), () => undefined), '2026-12-30')), 'kept only when a rule asks');
});

test('the log is read in parts that stay small, and one account can only fill so much', async () => {
  const bindings = env();
  const huge = 'x'.repeat(1_000_000);
  for (let i = 0; i < 7; i += 1) assert.equal((await send(bindings, `${huge}${i}`)).status, 200);
  const ids: number[] = [];
  let reads = 0;
  for (let after = 0, more = true; more; reads += 1) {
    const page = await (await formLog.request(`${logPath(OWNER, FORM)}?after=${after}`, { headers: { Authorization: await token(OWNER, LOG_MANAGE) } }, bindings)).json() as { entries: Array<{ id: number; record: string }>; more: boolean };
    assert.ok(page.entries.reduce((sum, { record }) => sum + record.length, 0) < 6_000_000);
    ids.push(...page.entries.map(({ id }) => id));
    after = ids.at(-1)!;
    more = page.more;
  }
  assert.deepEqual([ids.length, new Set(ids).size, reads], [7, 7, 2]);
  const statuses = [];
  for (let i = 0; i < 15; i += 1) statuses.push((await send(bindings, `${huge}again${i}`)).status);
  assert.ok(statuses.includes(200) && statuses.at(-1) === 429, String(statuses));
});

test('only the owner can erase a form’s log', async () => {
  const bindings = env();
  await send(bindings, 'Venus');
  const erase = async (who: string) => (await formLog.request(logPath(OWNER, FORM), { method: 'DELETE', headers: { Authorization: await token(who, LOG_MANAGE) } }, bindings)).status;
  assert.equal(await erase(STUDENT), 401);
  assert.equal(await erase(OWNER), 200);
  assert.deepEqual(await read(bindings), []);
});
