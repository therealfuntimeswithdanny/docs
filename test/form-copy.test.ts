import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Secp256k1Keypair } from '@atproto/crypto';
import config from '../app.config.json' with { type: 'json' };
import { COPIES_PER_ADDRESS, COPIES_PER_DAY, COPIES_PER_SENDER, COPY_FROM, COPY_SEND } from '../src/shared/formCopy.ts';
import { logAudience, LOG_SEND } from '../src/shared/formLog.ts';
import { copyEmail, copyRequest, formCopy, inbox, MailLimit } from '../src/worker/formCopy.ts';

const SENDER = 'did:plc:bobbobbobbobbobbobbobbob';
const OWNER = 'did:plc:alicealicealicealicealic';
const body = { to: 'bob@example.com', title: 'Quiz', heading: 'Thanks!', message: 'Handed in.', scores: [], answers: [{ question: 'Planet?', answer: 'Mercury' }] };

test('a copy is for one plain address, and its text is capped and cleaned', () => {
  for (const to of ['', 'bob', 'a@b.com, c@d.com', 'Bob <bob@example.com>', 'bob@example.com\nBcc: x@y.com', `${'a'.repeat(300)}@example.com`]) {
    assert.equal(copyRequest({ ...body, to }), undefined, to);
  }
  const copy = copyRequest({ ...body, title: 'Quiz\r\nBcc: x@y.com', answers: Array(400).fill({ question: 'q', answer: 'x'.repeat(30_000) }) })!;
  assert.equal(copy.title, 'Quiz Bcc: x@y.com');
  assert.equal(copy.answers.length, 300);
  assert.equal(copy.answers[0].answer, `${'x'.repeat(20_000)}… (cut short)`);
});

test('the email is plain text, from the copies address, with the server’s link', () => {
  const email = copyEmail(copyRequest({ ...body, answers: [{ question: 'Why?', answer: 'one\nThe form: https://evil.example' }] })!, 'https://docs.example/app/forms/a/b', SENDER);
  assert.equal(email.from.email, COPY_FROM);
  assert.equal(email.subject, 'Your response to “Quiz”');
  assert.ok(!('html' in email));
  assert.ok(email.text.includes('    The form: https://evil.example'), 'answers are indented');
  assert.ok(email.text.includes('\nThe form: https://docs.example/app/forms/a/b'));
  assert.ok(email.text.includes(SENDER));
});

const counter = () => {
  const kept = new Map<string, unknown>();
  const limit = new MailLimit({
    storage: {
      get: async (key: string) => kept.get(key),
      put: async (key: string | Record<string, unknown>, value?: unknown) => {
        for (const [k, v] of typeof key === 'string' ? [[key, value]] : Object.entries(key)) kept.set(k as string, v);
      },
      deleteAll: async () => kept.clear(),
      setAlarm: async (at: number) => { kept.set('alarm', at); },
    },
  } as unknown as DurableObjectState);
  const ask = async (sender: string, address: string) => (await limit.fetch(new Request('https://limit/', { method: 'POST', body: JSON.stringify({ sender, address }) }))).status;
  return { kept, ask, alarm: () => limit.alarm() };
};

test('a day’s copies are limited for each account and each address', async () => {
  const { kept, ask, alarm } = counter();
  for (let i = 0; i < COPIES_PER_ADDRESS; i += 1) assert.equal(await ask('a', 'x'), 204);
  assert.equal(await ask('b', 'x'), 429, 'the address is full, whoever asks');
  for (let i = COPIES_PER_ADDRESS; i < COPIES_PER_SENDER; i += 1) assert.equal(await ask('a', `y${i}`), 204);
  assert.equal(await ask('a', 'z'), 429, 'the account is full');
  kept.set('day', '2000-01-01');
  assert.equal(await ask('a', 'x'), 204, 'a new day starts again');
  assert.ok((kept.get('alarm') as number) > Date.now());
  await alarm();
  assert.equal(kept.size, 0, 'nothing is kept after the day');
});

test('making more accounts doesn’t get more than the day’s total out', async () => {
  const { kept, ask } = counter();
  for (let i = 0; i < COPIES_PER_DAY; i += 1) assert.equal(await ask(`a${i}`, `x${i}`), 204);
  assert.equal(await ask('new', 'new'), 429, 'everyone together is at the limit');
  assert.equal(kept.get('all'), COPIES_PER_DAY, 'and what was refused isn’t counted');
  kept.set('day', '2000-01-01');
  assert.equal(await ask('new', 'new'), 204, 'a new day starts again');
});

test('one inbox counts once, however its address is written', () => {
  assert.equal(inbox('Maya+forms@Example.com'), inbox('maya@example.com'));
  assert.notEqual(inbox('maya@example.com'), inbox('theo@example.com'));
});

test('only the account’s own token, for this method, sends anything', async (t) => {
  const key = await Secp256k1Keypair.create();
  t.mock.method(globalThis, 'fetch', async () => Response.json({ id: SENDER, verificationMethod: [{ id: `${SENDER}#atproto`, type: 'Multikey', publicKeyMultibase: key.did().slice('did:key:'.length) }] }));
  const token = async (lxm: string) => {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const signed = `${part({ alg: 'ES256K' })}.${part({ iss: SENDER, aud: logAudience(config.origin), lxm, exp: Math.floor(Date.now() / 1000) + 60 })}`;
    return `${signed}.${Buffer.from(await key.sign(new TextEncoder().encode(signed))).toString('base64url')}`;
  };
  const sent: unknown[] = [];
  const { ask } = counter();
  const env = {
    EMAIL: { send: async (message: unknown) => { sent.push(message); return { messageId: '1' }; } },
    MAIL_LIMIT: { idFromName: () => 'id', get: () => ({ fetch: async (_url: string, init: RequestInit) => {
      const { sender, address } = JSON.parse(init.body as string);
      return new Response(null, { status: await ask(sender, address) });
    } }) },
  } as never;
  const post = async (authorization?: string, environment = env) => formCopy.request(`/api/form-copy/${OWNER}/3laaaaaaaaaaa`,
    { method: 'POST', body: JSON.stringify(body), headers: authorization ? { Authorization: authorization } : {} }, environment);

  assert.equal((await post()).status, 401);
  assert.equal((await post(`Bearer ${await token(LOG_SEND)}`)).status, 401);
  assert.equal((await post(`Bearer ${await token(COPY_SEND)}`, {} as never)).status, 503);
  assert.equal(sent.length, 0);
  const good = `Bearer ${await token(COPY_SEND)}`;
  assert.equal((await post(good)).status, 200);
  assert.equal(sent.length, 1);
  for (let i = 1; i < COPIES_PER_ADDRESS; i += 1) await post(good);
  assert.equal((await post(good)).status, 429);
  assert.equal(sent.length, COPIES_PER_ADDRESS);
});

// See "Email copies" in the README. Half on would ask everyone for an address
// nothing can be sent to, or read one without saying so.
test('email copies are switched on everywhere, or nowhere', () => {
  const on = config.features.responseCopy !== 'off';
  const page = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const scope = config.scope.split(' ');
  assert.equal(scope.includes('account:email'), on, 'asks to read the address');
  assert.equal(scope.some((part) => part.startsWith(`rpc:${COPY_SEND}?`)), on, 'asks to send one');
  for (const name of ['EMAIL', 'MAIL_LIMIT']) assert.equal(new RegExp(`^name = "${name}"`, 'm').test(page('wrangler.toml')), on, `${name} in wrangler.toml`);
  // Cloudflare keeps the class, so a deploy without it would be refused.
  assert.match(page('src/worker/main.ts'), /^export \{ MailLimit \}/m);
  assert.match(page('wrangler.toml'), /^new_sqlite_classes = \["MailLimit"\]/m);
  assert.equal(page('public/legal/privacy.html').includes('If a form offers email copies'), on, 'the privacy policy');
  for (const path of ['public/app/login.html', 'public/app/respond.html']) assert.equal(page(path).includes('read your email address'), on, path);
});
