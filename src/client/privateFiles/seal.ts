import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { scryptAsync } from '@noble/hashes/scrypt';
import { type Method, METHODS, type PrivateFile } from './files.ts';

// Encrypting private files. Each has a random key of its own, and the record
// keeps that key encrypted with another made from the password (by scrypt,
// which is slow on purpose, so guessing passwords is too). The password and
// what's made from it never leave this page.

type Bytes = Uint8Array<ArrayBuffer>;
// scrypt's N is 2 to this power: 128 MB of memory for every guess.
const COST = 17;

const toText = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromText = (text: string): Bytes => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const random = (length: number): Bytes => crypto.getRandomValues(new Uint8Array(length));
const importAes = (key: Bytes) => crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt']);

// A nonce, then the ciphertext. `about` is checked when it's opened.
async function seal(method: Method, key: Bytes, about: string, bytes: Bytes): Promise<Bytes> {
  const nonce = random(METHODS[method].nonce), additionalData = new TextEncoder().encode(about);
  const sealed = method === 'aes-256-gcm'
    ? new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData }, await importAes(key), bytes))
    : xchacha20poly1305(key, nonce, additionalData).encrypt(bytes);
  const all = new Uint8Array(nonce.length + sealed.length);
  all.set(nonce);
  all.set(sealed, nonce.length);
  return all;
}

// Throws if the key is wrong, or anything was changed.
async function open(method: Method, key: Bytes, about: string, all: Bytes): Promise<Bytes> {
  const nonce = all.subarray(0, METHODS[method].nonce), sealed = all.subarray(METHODS[method].nonce);
  const additionalData = new TextEncoder().encode(about);
  return method === 'aes-256-gcm'
    ? new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData }, await importAes(key), sealed))
    : xchacha20poly1305(key, nonce, additionalData).decrypt(sealed) as Bytes;
}

// The same password can be typed as different characters on different devices
// (an é in one piece or two), so it's put in one form first.
const keyFrom = async (password: string, salt: Bytes, cost: number) =>
  await scryptAsync(new TextEncoder().encode(password.normalize('NFKC')), salt, { N: 2 ** cost, r: 8, p: 1, dkLen: 32 }) as Bytes;

// --- Locking ---
// What a password makes, once for everything uploaded together.
export type Lock = { method: Method; salt: string; cost: number; key: Bytes };
export async function lockFrom(password: string, method: Method, cost = COST): Promise<Lock> {
  const salt = random(16);
  return { method, salt: toText(salt), cost, key: await keyFrom(password, salt, cost) };
}

const aboutKey = (method: Method) => `key ${method}`;
// Bound to each part, so parts can't be swapped or dropped.
const aboutPart = (method: Method, index: number, count: number) => `file ${method} ${index} ${count}`;

// A new file's own key, and what its record says about it.
export async function newFileKey({ method, salt, cost, key }: Lock) {
  const own = random(32);
  return { own, fields: { method, salt, cost, key: toText(await seal(method, key, aboutKey(method), own)) } };
}
export const sealPart = (method: Method, own: Bytes, index: number, count: number, bytes: Bytes) => seal(method, own, aboutPart(method, index, count), bytes);

// --- Opening ---
// The file's own key, or undefined if the password isn't the one.
export async function unlock(file: PrivateFile, password: string): Promise<Bytes | undefined> {
  return reopen(file, { key: await keyFrom(password, fromText(file.salt), file.cost) });
}
// The same, with what the password made.
export async function reopen(file: PrivateFile, { key }: Pick<Lock, 'key'>): Promise<Bytes | undefined> {
  try { return await open(file.method, key, aboutKey(file.method), fromText(file.key)); } catch { return undefined; }
}
export const openPart = (method: Method, own: Bytes, index: number, count: number, sealed: Bytes) => open(method, own, aboutPart(method, index, count), sealed);
