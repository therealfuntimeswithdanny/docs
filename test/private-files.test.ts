import assert from 'node:assert/strict';
import { test } from 'node:test';
import { partSize, type Picked } from '../src/client/images/files.ts';
import { addedBy, type Method, METHODS, privateFileFrom, withoutLitter } from '../src/client/privateFiles/files.ts';
import { lockFrom, newFileKey, openPart, sealPart, unlock } from '../src/client/privateFiles/seal.ts';

const blob = { $type: 'blob', ref: { $link: 'bafkrei' }, mimeType: 'application/octet-stream', size: 1 };
const methods = Object.keys(METHODS) as Method[];
const other = (method: Method) => methods.find((one) => one !== method)!;
const bytes = new TextEncoder().encode('nobody else should read this');

for (const method of methods) {
  test(`${method}: the password opens a file, and nothing else does`, async () => {
    // The lowest cost a record may have, to be quick.
    const lock = await lockFrom('caf\u00e9 lamp river', method, 15);
    const { own, fields } = await newFileKey(lock);
    const file = privateFileFrom({ name: 'a.txt', size: bytes.length, ...fields, parts: [blob, blob] })!;
    const sealed = await sealPart(method, own, 0, 2, bytes);
    assert.equal(sealed.length, bytes.length + addedBy(method));
    assert.ok(!Buffer.from(sealed).includes('nobody'));

    // The é typed as two characters is the same password.
    const opened = await unlock(file, 'cafe\u0301 lamp river');
    assert.deepEqual(opened, own);
    assert.deepEqual(await openPart(method, opened!, 0, 2, sealed), bytes);
    assert.equal(await unlock(file, 'cafe lamp river'), undefined);
    assert.equal(await unlock({ ...file, method: other(method) }, 'caf\u00e9 lamp river'), undefined);

    await assert.rejects(openPart(method, own, 1, 2, sealed));
    await assert.rejects(openPart(method, own, 0, 1, sealed));
    const changed = sealed.slice();
    changed[changed.length - 1] ^= 1;
    await assert.rejects(openPart(method, own, 0, 2, changed));

    // Neither the password's key nor the file's is in the record.
    for (const key of [lock.key, own]) assert.ok(!JSON.stringify(fields).includes(Buffer.from(key).toString('base64url')));
    const second = await newFileKey(lock);
    assert.notDeepEqual(second.own, own, 'each file has a key of its own');
  });

  test(`${method}: a sealed part fits the host's limit, and the record fits its lexicon`, async () => {
    const { own, fields } = await newFileKey(await lockFrom('password', method, 15));
    assert.equal((await sealPart(method, own, 0, 1, new Uint8Array(partSize(1000, addedBy(method))))).length, 1000);
    assert.ok(fields.key.length >= 80 && fields.key.length <= 128 && fields.salt.length === 22);
  });
}

// From a file locked by another program (Python's hashlib.scrypt and
// cryptography), following only what the lexicon says.
const VECTOR = {
  password: 'three odd words',
  fields: { method: 'aes-256-gcm', salt: 'U9G9Nppju3HjyQ2G0b49Zg', cost: 15, key: 'nY1mFNeNCx0L1ybn_oM2VO5kMbOHralXrY0wCKnXvNvoYj5kZo9AncvCLr0TIY8_tiNKabMV5P_GNbEb' },
  part: '3pmLVgipbo3NPmFS8-9j1zxWl50htr18yeU2qEgoJt8N',
};
test('a file locked by another program opens', async () => {
  const file = privateFileFrom({ name: 'x', size: 5, ...VECTOR.fields, parts: [blob] })!;
  const own = await unlock(file, VECTOR.password);
  assert.ok(own);
  assert.equal(new TextDecoder().decode(await openPart('aes-256-gcm', own, 0, 1, new Uint8Array(Buffer.from(VECTOR.part, 'base64url')))), 'hello');
});

test('a new file is as hard to guess as it should be', async () => {
  assert.equal((await lockFrom('password', 'aes-256-gcm')).cost, 17);
});

test('damaged records, and methods from later, are refused', () => {
  const good = { name: 'a', size: 1, method: 'aes-256-gcm', salt: 's', cost: 17, key: 'k', parts: [blob] };
  assert.ok(privateFileFrom(good));
  for (const wrong of [{ method: 'rot13' }, { method: 'toString' }, { cost: 30 }, { cost: 1 }, { cost: 16.5 }, { parts: [] }, { parts: [{}] }, { key: undefined }]) {
    assert.equal(privateFileFrom({ ...good, ...wrong }), undefined, JSON.stringify(wrong));
  }
});

test('hidden files can be locked, but not what a computer leaves in folders', () => {
  const at = (name: string): Picked => ({ file: new File(['x'], name), path: ['Folder'] });
  assert.deepEqual(withoutLitter(['.env', '.DS_Store', '._a.txt', 'Thumbs.db', 'a.zip'].map(at)).map(({ file }) => file.name), ['.env', 'a.zip']);
});
